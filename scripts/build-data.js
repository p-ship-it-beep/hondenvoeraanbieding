// Draait bij elke Netlify-build (en dagelijks via de build hook).
// Haalt alle feeds één keer op en schrijft kleine statische bestanden, zodat bezoekers
// nooit op de feeds hoeven te wachten:
//   data/merken.json          overzicht van merken met producten (voorpagina, menu's)
//   data/merk/<slug>.json     alle producten van één merk (subpagina's, productpagina's)
//   data/top-deals.json       hoogste kortingen
//   data/build-rapport.json   per feed: status, regels, deals; plus onbekende merken
//   data/prijscontrole.json   elke prijs en van-prijs die de prijscontrole heeft afgevangen (lib/prijscontrole.js)
//   data/status.json          per winkel de laatste geslaagde feedupdate, de laatste builds en of dat dagelijks was
//   sitemap.xml               alle merk-, soort- en productpagina's voor Google
// En vult de voorpagina (index.html) en het merkmenu (subpage.html) met de merken die nu producten hebben,
// en zet de Amazon-partnertag (AMAZON_TAG) in de footer van index.html, subpage.html en product.html.

const fs = require("fs");
const path = require("path");
const { haalAlleDeals, FEEDS, MERK_NAMEN, POPULARITEIT } = require("../lib/feeds");
const { koppelProducten } = require("../lib/producten");
const { koppelAmazon } = require("../lib/amazon");
const { controleerPrijzen, STANDAARD: PRIJSCONTROLE } = require("../lib/prijscontrole");
const { maakStatus, vorigeStatus, herstelWinkels } = require("../lib/status");
const Vergelijk = require("../js/vergelijk");
const VERZENDING = require("../config/verzending.json");
const { kiesTopDeals } = require("../lib/topdeals");
const Paginas = require("../lib/paginas");
const EIGENAAR = require("../config/eigenaar.json");

// De vorige stand (data/status.json) en bij een mislukte feed de vorige aanbiedingen komen van de live site.
// STATUS_BASIS="" zet dat uit.
const STATUS_BASIS = process.env.STATUS_BASIS ?? "https://hondenvoerdeal.nl";
const UUR = 3600e3;

const ROOT = path.join(__dirname, "..");
const DATA = path.join(ROOT, "data");

const esc = s => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// Tekens die in de bloghtml al als entiteit staan (zoals &#x27; voor een apostrof) eerst terugzetten, anders worden ze dubbel omgezet
const ontEsc = s => String(s ?? "").replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const euro = n => "€" + Number(n).toFixed(2).replace(".", ",");

function logoPad(slug) {
  for (const ext of ["svg", "png", "webp"]) {
    if (fs.existsSync(path.join(ROOT, "logos", `${slug}.${ext}`))) return `/logos/${slug}.${ext}`;
  }
  return null;
}

// Alleen velden die de pagina's gebruiken, om de bestanden klein te houden
const slim = d => ({
  winkel: d.winkel, winkelnaam: d.winkelnaam, naam: d.naam, merk: d.merk, merkNaam: d.merkNaam,
  textuur: d.textuur, fase: d.fase, graanvrij: d.graanvrij, biologisch: d.biologisch,
  prijs: d.prijs, prijsOud: d.prijsOud, korting: d.korting, besparing: d.besparing,
  afbeelding: d.afbeelding, url: d.url, gratis_verzending: d.gratis_verzending,
  product: d.product, productNaam: d.productNaam,
  ...(d.bijgewerkt ? { bijgewerkt: d.bijgewerkt } : {}),                     // eigen tijd (crawler of vorige build)
  ...(d.hersteld ? { hersteld: true } : {}),                                 // feed mislukt: uit de vorige build
  ...(d.gram ? { gram: d.gram } : {}),
  // Geen gewicht of aantal in de naam: telt niet mee in de vergelijking (DierenwinkelXL noemt vaak geen maat)
  ...(d.maatOnbekend ? { maatOnbekend: true } : {}),                                       // totaalgewicht uit de naam (kiloprijs)
  ...(d.prijsVerdacht ? { prijsVerdacht: d.prijsVerdacht } : {}),           // telt niet mee voor "Beste prijs"
  ...(d.kiloprijsVerdacht ? { kiloprijsVerdacht: d.kiloprijsVerdacht } : {}), // geen kiloprijs tonen
  ...(d.ean ? { ean: d.ean } : {}), // om de productkoppeling te kunnen controleren
  ...(d.amazon ? { amazon: d.amazon } : {}),            // directe Amazon-link (lib/amazon.js)
  ...(d.alleenAmazon ? { alleenAmazon: true } : {}),    // product alleen bij Amazon, zonder prijs
});

function vervangBlok(html, naam, inhoud) {
  const re = new RegExp(`(<!--${naam}:START-->)[\\s\\S]*?(<!--${naam}:END-->)`);
  if (!re.test(html)) throw new Error(`Markering ${naam} niet gevonden`);
  return html.replace(re, `$1\n${inhoud}\n$2`);
}

// Amazon.nl Partnerprogramma. Met AMAZON_TAG (bijv. "hondenvoerdeal-21") krijgen de merk- en
// productpagina's een zoeklink naar Amazon, zonder prijs, en zet de footer de verplichte melding.
// De pagina's lezen de tag uit data-amazon-tag. Zonder tag: geen links en geen melding.
const AMAZON_TAG = (() => {
  const tag = (process.env.AMAZON_TAG || "").trim();
  if (tag && !/^[\w-]{3,40}$/.test(tag)) { console.warn(`AMAZON_TAG "${tag}" lijkt geen partnertag, Amazon-links staan uit`); return ""; }
  return tag;
})();
const AMAZON_BLOK = AMAZON_TAG
  ? `  <p class="amazon-melding" data-amazon-tag="${AMAZON_TAG}" style="font-size:11px">Als Amazon-partner verdien ik aan gekwalificeerde aankopen.</p>`
  : "";

// Logo's met witte letters krijgen een eigen achtergrondkleur (logos/achtergrond.json)
const LOGO_ACHTERGROND = (() => {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, "logos", "achtergrond.json"), "utf8")); } catch { return {}; }
})();

function merkKaart(m, i) {
  // De eerste rijen direct laden, de rest pas bij scrollen
  const laden = i < 10 ? (i < 5 ? `fetchpriority="high"` : "") : `loading="lazy"`;
  const beeld = m.logo
    ? `<img class="merk-logo" src="${m.logo}" alt="${esc(m.naam)} logo" ${laden} decoding="async">`
    : `<span class="merk-woordmerk">${esc(m.naam)}</span>`;
  const bg = LOGO_ACHTERGROND[m.slug];
  const korting = m.maxKorting > 0 ? `<span class="merk-korting">tot -${m.maxKorting}%</span>` : "";
  return `    <a class="merk-card" href="/${m.slug}/">
      ${korting}
      <span class="merk-beeld${bg ? " merk-beeld-vlak" : ""}"${bg ? ` style="background:${bg}"` : ""}>${beeld}</span>
      <span class="merk-naam">${esc(m.naam)}</span>
      <span class="merk-meta">${m.aantal} ${m.aantal === 1 ? "product" : "producten"} · vanaf ${euro(m.vanaf)}</span>
    </a>`;
}

// Verzendregels per winkel (config/verzending.json), zoals de pagina's ze nodig hebben
let VERZENDREGELS = {};
function zetVerzendregels(winkelSlugs) {
  VERZENDREGELS = {};
  for (const slug of winkelSlugs) {
    const w = VERZENDING.winkels[slug];
    if (!w) { console.warn(`Let op: geen verzendkosten voor ${slug} in config/verzending.json, de site toont "verzendkosten onbekend"`); continue; }
    VERZENDREGELS[slug] = {
      schijven: w.schijven, gratisVanaf: w.gratisVanaf ?? null, minBestelwaarde: w.minBestelwaarde || null,
      maxGram: w.maxGram || null, maximaal: !!w.maximaal, bron: w.bron, gecontroleerd: w.gecontroleerd,
    };
  }
}
// Regel onder de prijs: wat de verzending kost bij een bestelling van alleen dit product
function verzendRegel(d) {
  const v = Vergelijk.verzendkosten(d, VERZENDREGELS);
  if (v.status !== "bekend") return v.status === "minimum" ? `incl. btw · ${v.reden}` : "incl. btw · verzendkosten onbekend";
  if (v.kosten === 0) return "incl. btw · gratis verzending";
  return `incl. btw · ${v.maximaal ? "max. " : ""}${euro(v.kosten)} verzending`;
}

function dealKaart(d) {
  return `    <a class="top-deal" href="${esc(d.url)}" data-winkel="${esc(d.winkelnaam)}" data-merk="${esc(d.merk)}" target="_blank" rel="noopener sponsored">
      <span class="top-deal-badge">-${d.korting}%</span>
      <span class="top-deal-foto">${d.afbeelding ? `<img src="${esc(d.afbeelding)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ""}</span>
      <span class="top-deal-merk">${esc(d.merkNaam)}</span>
      <span class="top-deal-naam">${esc(d.naam)}</span>
      <span class="top-deal-prijs"><strong>${euro(d.prijs)}</strong> <s>${euro(d.prijsOud)}</s></span>
      <span class="top-deal-verzend">${esc(verzendRegel(d))}</span>
      <span class="top-deal-winkel">bij ${esc(d.winkelnaam)}</span>
    </a>`;
}

// Blogberichten die op de voorpagina uitgelicht worden. Titel, intro, foto en leestijd komen
// uit het blogbestand zelf; hier alleen de keuze en het label.
const UITGELICHT = [
  { bestand: "besparen-op-hondenvoer.html", label: "Bespaartips" },
  { bestand: "welk-hondenvoer-is-het-beste.html", label: "Gids" },
  { bestand: "royal-canin-vs-hills.html", label: "Vergelijking" },
];

function blogTegel({ bestand, label }) {
  const html = fs.readFileSync(path.join(ROOT, "blog", bestand), "utf8");
  const metaInhoud = naam => ontEsc((html.match(new RegExp(`<meta[^>]*(?:name|property)="${naam}"[^>]*content="([^"]*)"`, "i")) || [])[1] || "");
  const titel = ontEsc((html.match(/<title>([^<]*)<\/title>/i) || [])[1] || "").replace(/\s*\|\s*HondenvoerDeal\.nl\s*$/i, "").trim();
  const intro = metaInhoud("description");
  // Unsplash-foto kleiner opvragen voor de tegel
  const foto = metaInhoud("og:image").replace(/([?&])w=\d+/, "$1w=640").replace(/([?&])h=\d+/, "$1h=360");
  const woorden = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length;
  const minuten = Math.max(2, Math.round(woorden / 200));
  return `    <a class="blog-tegel" href="/blog/${bestand}">
      <span class="blog-foto">${foto ? `<img src="${esc(foto)}" alt="" decoding="async" width="640" height="360">` : ""}<span class="blog-label">${esc(label)}</span></span>
      <span class="blog-tekst">
        <span class="blog-titel">${esc(titel)}</span>
        <span class="blog-intro">${esc(intro)}</span>
        <span class="blog-meta"><span>${minuten} min lezen</span><strong>Lees meer →</strong></span>
      </span>
    </a>`;
}

// sitemap.xml voor Google (robots.txt verwijst ernaar). Zonder dit bestand stuurde Netlify de merkpagina terug,
// en die is HTML. Erin staan de vaste pagina's, elke merkpagina, de soort- en fasepagina's met minstens
// MIN_PRODUCTEN producten en elke productpagina. Productkaarten openen met onclick, niet met een gewone link,
// dus Google vindt de productpagina's alleen via deze sitemap.
const SITE = "https://hondenvoerdeal.nl";
const SOORT_FASE = /^(droogvoer|natvoer|snacks)(\/(puppy|adult|senior))?$/; // dezelfde als SOORTEN en FASEN in subpage.html
const MIN_PRODUCTEN = 3;

function schrijfSitemap(merken, perMerk, dag) {
  const urls = [{ pad: "/", lastmod: dag }, { pad: "/blog.html" }, { pad: "/over-ons.html" }, { pad: "/zo-vergelijken-wij" }];
  for (const f of fs.readdirSync(path.join(ROOT, "blog")).filter(f => f.endsWith(".html")).sort()) urls.push({ pad: `/blog/${f}` });
  for (const m of merken) {
    urls.push({ pad: `/${m.slug}/`, lastmod: dag });
    const lijst = perMerk.get(m.slug).filter(d => d.product);
    const perSoort = new Map(); // "droogvoer" en "droogvoer/puppy" → productslugs
    for (const d of lijst) for (const k of [d.textuur, `${d.textuur}/${d.fase}`]) {
      if (!SOORT_FASE.test(k)) continue;
      if (!perSoort.has(k)) perSoort.set(k, new Set());
      perSoort.get(k).add(d.product);
    }
    for (const [k, producten] of [...perSoort].sort()) if (producten.size >= MIN_PRODUCTEN) urls.push({ pad: `/${m.slug}/${k}/`, lastmod: dag });
    for (const p of [...new Set(lijst.map(d => d.product))].sort()) urls.push({ pad: `/${m.slug}/product/${p}/`, lastmod: dag });
  }
  // Google leest hooguit 50.000 adressen per sitemap; daarboven is een sitemap-index nodig
  if (urls.length > 50000) console.warn(`Sitemap: ${urls.length} adressen, meer dan 50.000. Splits de sitemap.`);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    urls.map(u => `<url><loc>${esc(SITE + encodeURI(u.pad))}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ""}</url>`).join("\n") +
    "\n</urlset>\n";
  fs.writeFileSync(path.join(ROOT, "sitemap.xml"), xml);
  console.log(`Sitemap: ${urls.length} adressen`);
}

// Updatemelding: de build zet de tijd en of het dagelijks is; js/vergelijk.js maakt daar in de browser de tekst
// van die op dat moment klopt (zo blijft er geen "Dagelijks bijgewerkt" staan als de builds stoppen)
function updateMelding(status, nu, klasse) {
  return `<span${klasse ? ` class="${klasse}"` : ""} data-update-bijgewerkt="${status.bijgewerkt}" data-update-dagelijks="${status.dagelijks ? 1 : 0}">${esc(Vergelijk.updateTekst(status, nu))}</span>`;
}

async function main() {
  const t0 = Date.now();
  // Gegevens van de eigenaar eerst controleren: een verkeerd btw-nummer mag nooit op de site komen
  const eigenaarFouten = Paginas.controleerEigenaar(EIGENAAR);
  if (eigenaarFouten.length) { console.error("config/eigenaar.json: " + eigenaarFouten.join("; ")); process.exit(1); }
  const nu = Date.now();
  const vorige = await vorigeStatus(STATUS_BASIS);
  const { deals, debugInfo, stats } = await haalAlleDeals({ timeoutMs: 180000 });
  for (const f of debugInfo) console.log(`  ${f.winkel.padEnd(13)} ${f.url.padEnd(10)} ${String(f.status ?? "").padEnd(4)} regels=${f.aantalRegels ?? "-"} deals=${f.deals} ${f.seconden}s${f.fout ? " FOUT: " + f.fout : ""}${f.url !== "ontbreekt" && !f.geslaagd ? " MISLUKT" : ""}`);

  if (deals.length === 0) {
    // Build laten mislukken: Netlify houdt dan de vorige, werkende versie online.
    console.error("Geen enkele deal uit de feeds. Build gestopt, de vorige versie blijft online.");
    process.exit(1);
  }

  // Mislukte feeds krijgen geen nieuwe datum. Hun aanbiedingen komen uit de vorige build, met de oude tijd; na
  // 48 uur krijgen ze een markering en na wegNaDagen verdwijnen ze.
  const wegNa = PRIJSCONTROLE.actualiteit.wegNaDagen;
  const mislukt = debugInfo.filter(f => f.url !== "ontbreekt" && !f.geslaagd).map(f => ({ slug: f.slug, naam: f.winkel }));
  if (mislukt.length) {
    const hersteld = await herstelWinkels(mislukt, STATUS_BASIS, nu, wegNa);
    const alleenEan = new Set(FEEDS.filter(f => f.alleenEan).map(f => f.winkel));
    for (const d of hersteld) { if (alleenEan.has(d.winkel)) d.alleenEan = true; deals.push(d); }
    console.log(`Mislukte feeds: ${mislukt.map(w => w.naam).join(", ")}. Uit de vorige build teruggezet: ${hersteld.length} aanbiedingen (met hun oude tijd)`);
  }
  // Crawlprijzen die al wegNaDagen niet zijn gecontroleerd niet meer tonen
  const teOud = d => d.bijgewerkt && (nu - Date.parse(d.bijgewerkt)) / UUR > wegNa * 24;
  const aantalTeOud = deals.filter(teOud).length;
  if (aantalTeOud) {
    for (let i = deals.length - 1; i >= 0; i--) if (teOud(deals[i])) deals.splice(i, 1);
    console.log(`Weggelaten omdat de prijs ouder is dan ${wegNa} dagen: ${aantalTeOud}`);
  }
  const status = maakStatus(debugInfo, vorige, nu);
  const winkelTijd = Object.fromEntries(Object.entries(status.winkels).filter(([, w]) => w.laatsteSucces).map(([s, w]) => [s, w.laatsteSucces]));
  zetVerzendregels(Object.keys(winkelTijd));
  console.log(`Status: ${status.dagelijks ? "dagelijks bijgewerkt" : "niet aantoonbaar dagelijks"} (${status.builds.length} builds in de laatste dagen)`);

  // Groeperen per merk, en per merk hetzelfde product bij verschillende winkels koppelen
  const perMerk = new Map();
  for (const d of deals) {
    if (!perMerk.has(d.merk)) perMerk.set(d.merk, []);
    perMerk.get(d.merk).push(d);
  }
  let productenTotaal = 0, inMeerdereWinkels = 0;
  for (const lijst of perMerk.values()) {
    const r = koppelProducten(lijst);
    productenTotaal += r.groepen; inMeerdereWinkels += r.samengevoegd;
  }
  // Aanbiedingen zonder bekende maat die op een product van een andere winkel lijken (lib/producten.js,
  // onzekereMaat): weglaten, anders staat hetzelfde product er twee keer in zonder gewicht
  const onzeker = deals.filter(d => d.onzekereMaat);
  if (onzeker.length) {
    for (let i = deals.length - 1; i >= 0; i--) if (deals[i].onzekereMaat) deals.splice(i, 1);
    for (const [slug, lijst] of perMerk) {
      const rest = lijst.filter(d => !d.onzekereMaat);
      if (rest.length) perMerk.set(slug, rest); else perMerk.delete(slug);
    }
    productenTotaal -= onzeker.length;
    console.log(`Weggelaten zonder bekende maat: ${onzeker.length} (${[...new Set(onzeker.map(d => d.winkelnaam))].join(", ")})`);
  }
  console.log(`Productkoppeling: ${deals.length} aanbiedingen → ${productenTotaal} producten, ${inMeerdereWinkels} bij meerdere winkels`);

  // Prijscontrole (config/prijscontrole.json): verdachte van-prijzen weg, verdachte prijzen en kiloprijzen markeren.
  // Elk geval in het buildlog en in data/prijscontrole.json.
  const prijsLog = controleerPrijzen(deals);
  const perSoort = {};
  for (const l of prijsLog) perSoort[l.soort] = (perSoort[l.soort] || 0) + 1;
  console.log(`Prijscontrole: ${prijsLog.length} gevallen afgevangen${prijsLog.length ? ` (${Object.entries(perSoort).map(([k, n]) => `${k}: ${n}`).join(", ")})` : ""}`);
  for (const l of prijsLog) console.log(`  [${l.soort}] ${l.winkel}: ${l.naam} · ${euro(l.prijs)}${typeof l.prijsOud === "number" ? ` (van ${euro(l.prijsOud)})` : ""} · ${l.reden}`);

  // Amazon-producten uit amazon/producten.json: directe link bij bestaande producten, en producten die alleen
  // bij Amazon staan zonder prijs op de merkpagina (alleen in data/merk, niet in de tellingen of topdeals)
  const { extra: alleenAmazon, rapport: amazonRapport } = koppelAmazon(perMerk, AMAZON_TAG);
  if (AMAZON_TAG) console.log(`Amazon-producten: ${amazonRapport.gekoppeld.length} gekoppeld, ${amazonRapport.alleenAmazon.length} alleen bij Amazon, ${amazonRapport.overgeslagen.length} overgeslagen`);

  fs.rmSync(DATA, { recursive: true, force: true });
  fs.mkdirSync(path.join(DATA, "merk"), { recursive: true });
  const bijgewerkt = status.bijgewerkt;
  fs.writeFileSync(path.join(DATA, "status.json"), JSON.stringify(status, null, 1));

  const rang = slug => { const i = POPULARITEIT.indexOf(slug); return i === -1 ? 999 : i; };
  const merken = [...perMerk.entries()].map(([slug, lijst]) => ({
    slug,
    naam: MERK_NAMEN[slug] || lijst[0].merkNaam || slug,
    aantal: new Set(lijst.map(d => d.product)).size,
    maxKorting: Math.max(...lijst.map(d => d.korting)),
    // "vanaf" op basis van voer; alleen snacks als het merk niets anders heeft
    vanaf: Math.min(...(lijst.some(d => d.textuur !== "snacks") ? lijst.filter(d => d.textuur !== "snacks") : lijst).map(d => +d.prijs)),
    winkels: [...new Set(lijst.map(d => d.winkelnaam))],
    logo: logoPad(slug),
  })).sort((a, b) => rang(a.slug) - rang(b.slug) || b.aantal - a.aantal);

  for (const [slug, lijst] of perMerk) {
    // Amazon-productfoto's mogen alleen uit de Amazon-API komen: bij producten die alleen bij Amazon staan het merklogo
    const alle = [...lijst, ...(alleenAmazon.get(slug) || []).map(d => ({ ...d, afbeelding: logoPad(slug) || "" }))];
    fs.writeFileSync(path.join(DATA, "merk", `${slug}.json`),
      JSON.stringify({ merk: slug, naam: MERK_NAMEN[slug] || lijst[0].merkNaam || slug, bijgewerkt, winkels: winkelTijd, verzending: VERZENDREGELS, deals: alle.map(slim) }));
  }
  fs.writeFileSync(path.join(DATA, "merken.json"), JSON.stringify({ bijgewerkt, merken }));

  // Topdeals: hoogste korting, maximaal 2 per merk voor variatie
  // Hoogste kortingen: vaste regels zonder commissie of winkel, en alleen als het ook de laagste prijs is (lib/topdeals.js)
  const topDeals = kiesTopDeals(deals, { nu, winkelTijden: winkelTijd, bijgewerkt, verzending: VERZENDREGELS }).map(slim);
  console.log(`Hoogste kortingen: ${topDeals.map(d => `${d.winkelnaam} -${d.korting}%`).join(", ")}`);
  fs.writeFileSync(path.join(DATA, "top-deals.json"), JSON.stringify({ bijgewerkt, deals: topDeals }));

  fs.writeFileSync(path.join(DATA, "prijscontrole.json"), JSON.stringify({ bijgewerkt, drempels: PRIJSCONTROLE, gevallen: prijsLog }, null, 1));

  const onbekend = Object.entries(stats.onbekend).sort((a, b) => b[1] - a[1]).slice(0, 100);
  fs.writeFileSync(path.join(DATA, "build-rapport.json"), JSON.stringify({ bijgewerkt, feeds: debugInfo, onbekendeMerken: onbekend, amazon: amazonRapport }, null, 1));

  schrijfSitemap(merken, perMerk, bijgewerkt.slice(0, 10));

  // ── Voorpagina en merkmenu vullen ──
  const winkels = [...new Set(deals.map(d => d.winkelnaam))];
  let index = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  // De 30 populairste merken als kaart, de rest als compacte lijst (A-Z)
  const KAARTEN = 30;
  const opNaam = [...merken].sort((a, b) => a.naam.localeCompare(b.naam, "nl"));
  index = vervangBlok(index, "MERKEN", merken.slice(0, KAARTEN).map((m, i) => merkKaart(m, i)).join("\n"));
  const rest = merken.slice(KAARTEN).sort((a, b) => a.naam.localeCompare(b.naam, "nl"));
  index = vervangBlok(index, "MEERMERKEN", rest.length
    ? `  <p class="sectie-titel meer-titel">Nog ${rest.length} merken</p>\n  <div class="merken-rest">\n${rest.map(m =>
        `    <a href="/${m.slug}/">${esc(m.naam)} <span>${m.aantal}</span></a>`).join("\n")}\n  </div>`
    : "");
  index = vervangBlok(index, "TOPDEALS", topDeals.length
    ? `  <section class="topdeals-sectie">\n  <p class="sectie-titel">Hoogste kortingen volgens de winkels</p>\n  <p class="topdeals-uitleg">Korting ten opzichte van de van-prijs die de winkel zelf opgeeft. Alleen aanbiedingen die voor dat product ook de laagste prijs hebben, inclusief verzending voor zover bekend. Commissie bepaalt de volgorde niet. <a href="/zo-vergelijken-wij">Zo vergelijken wij</a></p>\n  <div class="topdeals-grid">\n${topDeals.map(dealKaart).join("\n")}\n  </div>\n  </section>`
    : "");
  index = vervangBlok(index, "OPTIES", opNaam.map(m => `        <option value="${m.slug}">${esc(m.naam)}</option>`).join("\n"));
  index = vervangBlok(index, "STATS", `    <div class="stat"><span class="stat-num">${productenTotaal.toLocaleString("nl-NL")}</span><span class="stat-label">Producten</span></div>
    <div class="stat"><span class="stat-num">${merken.length}</span><span class="stat-label">Merken</span></div>
    <div class="stat"><span class="stat-num">${winkels.length}</span><span class="stat-label">${winkels.length === 1 ? "Winkel" : "Winkels"}</span></div>`);
  index = vervangBlok(index, "BLOG", UITGELICHT.map(blogTegel).join("\n"));
  index = vervangBlok(index, "UPDATE", updateMelding(status, nu, ""));
  fs.writeFileSync(path.join(ROOT, "index.html"), index);

  let sub = fs.readFileSync(path.join(ROOT, "subpage.html"), "utf8");
  // Op alfabet, zodat geen winkel vooraan staat omdat zijn feed eerder komt
  const winkelSlugs = [...new Map(deals.map(d => [d.winkel, d.winkelnaam])).entries()].sort((a, b) => a[1].localeCompare(b[1], "nl"));
  sub = vervangBlok(sub, "WINKELFILTER", winkelSlugs.map(([slug, naam]) =>
    `      <button class="fbtn" data-winkel="${slug}">${esc(naam)}</button>`).join("\n"));
  sub = vervangBlok(sub, "OPTIES", opNaam.map(m => `          <option value="${m.slug}">${esc(m.naam)}</option>`).join("\n"));
  sub = vervangBlok(sub, "UPDATE", updateMelding(status, nu, "header-badge"));
  fs.writeFileSync(path.join(ROOT, "subpage.html"), sub);

  const productPagina = path.join(ROOT, "product.html");
  let prod = vervangBlok(fs.readFileSync(productPagina, "utf8"), "UPDATE", updateMelding(status, nu, "header-badge"));
  fs.writeFileSync(productPagina, prod);
  console.log(AMAZON_TAG ? `Amazon: zoeklinks aan met tag ${AMAZON_TAG}` : "Amazon: uit (geen AMAZON_TAG)");

  // ── Centrale winkellijst, footer en uitlegpagina's ──
  // Eén lijst: de winkels waarvan nu prijzen op de site staan (geslaagde feeds, en mislukte feeds waarvan de
  // prijzen uit de vorige build nog getoond worden)
  const opSite = winkelSlugs.map(([slug, naam]) => {
    const feed = FEEDS.find(f => f.winkel === slug) || {};
    const w = status.winkels[slug] || {};
    const bron = `${feed.type === "bestand" ? "productpagina's" : "productfeed"}${w.laatsteSucces ? ` · bijgewerkt ${Vergelijk.datumTijd(w.laatsteSucces)}` : ""}${w.status === "mislukt" ? " · laatste poging mislukt" : ""}`;
    return { slug, naam, bron };
  });
  const footer = Paginas.footerHtml({ winkels: opSite.map(w => w.naam), eigenaar: EIGENAAR, amazonBlok: AMAZON_BLOK });
  const htmlBestanden = ["index.html", "subpage.html", "product.html", "over-ons.html", "blog.html", "zo-vergelijken-wij.html",
    ...fs.readdirSync(path.join(ROOT, "blog")).filter(f => f.endsWith(".html")).map(f => `blog/${f}`)];
  for (const f of htmlBestanden) {
    const pad = path.join(ROOT, f);
    let html = vervangBlok(fs.readFileSync(pad, "utf8"), "FOOTER", footer);
    if (f === "over-ons.html") {
      html = vervangBlok(html, "WINKELTEGELS", Paginas.winkelTegels(opSite, false));
      html = vervangBlok(html, "EIGENAAR", Paginas.eigenaarBlok(EIGENAAR));
    }
    if (f === "zo-vergelijken-wij.html") {
      html = vervangBlok(html, "WINKELLIJST", Paginas.winkelTegels(opSite, true));
      html = vervangBlok(html, "UPDATE", updateMelding(status, nu, ""));
      html = vervangBlok(html, "VERZENDTABEL", Paginas.verzendTabel(VERZENDING, opSite.map(w => w.slug)));
      html = vervangBlok(html, "DREMPELS", Paginas.drempelLijst(PRIJSCONTROLE));
    }
    fs.writeFileSync(pad, html);
  }

  // Zolang er ergens TODO staat (vestigingsadres of btw-nummer), gaat de site niet live. Op Netlify is
  // CONTEXT=production bij de echte site: dan stopt de build en blijft de vorige versie online.
  const metTodo = Paginas.vindTodo(htmlBestanden, f => fs.readFileSync(path.join(ROOT, f), "utf8"));
  if (metTodo.length) {
    const melding = `TODO op ${metTodo.length} pagina's (${metTodo.slice(0, 5).join(", ")}${metTodo.length > 5 ? ", …" : ""}). Vul config/eigenaar.json aan.`;
    if (process.env.CONTEXT === "production") { console.error(`Livegang geblokkeerd: ${melding}`); process.exit(1); }
    console.warn(`Let op: ${melding} Een productiebuild stopt hierop.`);
  }

  console.log(`Klaar: ${deals.length} aanbiedingen, ${merken.length} merken, ${winkels.length} winkels in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  if (onbekend.length) console.log("Meest voorkomende onbekende merken:", onbekend.slice(0, 15).map(([k, n]) => `${k} (${n})`).join(", "));
}

main().catch(err => { console.error(err); process.exit(1); });
