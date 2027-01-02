// Haalt hondenvoer op van winkels zonder affiliate feed, via hun openbare sitemap en productpagina's.
// Gebruik: node scripts/crawl-winkel.js <winkel>     (huisdierenbazaar | pharmapets)
// Draait elke nacht als GitHub Action (.github/workflows/crawl-winkels.yml) en schrijft
// extern/<winkel>.json, dat lib/feeds.js als feed inleest.
//
// Beleefd crawlen: we volgen de Crawl-delay uit robots.txt (met marge), halen maximaal
// MAX_PAGINAS pagina's per run op (nieuwe eerst, daarna de oudste), alleen toegestane
// pagina's (sitemap + productpagina's), en identificeren ons met een eigen User-Agent.

const fs = require("fs");
const path = require("path");
const { isHondenvoer, isKattenproduct } = require("../lib/feeds");

const UA = "HondenvoerDealBot/1.0 (+https://hondenvoerdeal.nl/over-ons.html)";
const wacht = ms => new Promise(r => setTimeout(r, ms));

// ── Hulpfuncties ──

async function haal(url, timeoutMs = 30000) {
  const res = await fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "nl-NL" }, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

const ontsmet = s => s.replace(/&amp;/g, "&").replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">");

// XML-entiteiten in de sitemap ombuigen ("kip-&amp;-lam" → "kip-&-lam"), anders 404
const locs = xml => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => ontsmet(m[1].trim()));

const meta = (html, prop) => {
  const m = html.match(new RegExp(`<meta[^>]*(?:property|name)="${prop}"[^>]*content="([^"]*)"`, "i"))
         || html.match(new RegExp(`<meta[^>]*content="([^"]*)"[^>]*(?:property|name)="${prop}"`, "i"));
  return m ? ontsmet(m[1]).trim() : "";
};

// Prijs en voorraad van Huisdierenbazaar. "product:price:amount" is de normale prijs; bij een actie staat de
// prijs die je betaalt in het Offer-blok (microdata itemprop="price"). De normale prijs wordt dan de van-prijs.
// Uitverkochte producten (availability OutOfStock) nemen we niet op.
function leesAanbod(html) {
  const regulier = meta(html, "product:price:amount");
  const i = html.search(/itemprop="offers"/i);
  const blok = i === -1 ? "" : html.slice(i, html.indexOf("</div>", i) === -1 ? i + 2000 : html.indexOf("</div>", i));
  const veld = naam => (blok.match(new RegExp(`itemprop="${naam}"[^>]*content="([^"]*)"`, "i"))
                      || blok.match(new RegExp(`content="([^"]*)"[^>]*itemprop="${naam}"`, "i")) || [])[1] || "";
  const actie = veld("price");
  const prijs = actie || regulier;
  const prijsOud = actie && regulier && +regulier > +actie ? regulier : "";
  const uitverkocht = /OutOfStock|SoldOut|Discontinued/i.test(veld("availability"));
  return { prijs, prijsOud, uitverkocht };
}

function jsonLd(html, type) {
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const d = JSON.parse(m[1]);
      for (const item of Array.isArray(d) ? d : [d]) if (item && item["@type"] === type) return item;
    } catch { /* ongeldige JSON-LD overslaan */ }
  }
  return null;
}

// Voorselectie op URL, zodat we geen halsbanden en manden ophalen
const WEL = /hond|puppy|dog/;
const VOER = /voer|snack|brok|kauw|treat|pens|vlees|kip|zalm|lam|rund|eend|kalkoen|vis|gram|kg|\d+-?g(-|$|\.)|pouch|blik|kluif|bot|dental|stick|koek|biscuit|adult|junior|senior|breed/;
const NIET = /kat|kitten|konijn|knaagdier|vogel|paard|halsband|riem|tuig|bench|kennel|mand|kussen|speel|bal-|lijn|jas|kleding|drinkfles|deken|borstel|shampoo|poep|fluit|kam-|deur|hek|voerbak|bak-|standaard|houder|automaat|ton|schep|opberg|pipet|spot-on|vlooi|teek|teken|worm|tablet/;
const isKandidaat = slug => WEL.test(slug) && VOER.test(slug) && !NIET.test(slug);

// ── Winkels ──

const WINKELS = {
  huisdierenbazaar: {
    basis: "https://huisdierenbazaar.nl",
    pauzeMs: 2000,          // robots.txt: Crawl-delay 1
    // Alle ongeveer 1.200 producten elke nacht, zodat elke prijs bij de build van 05:00 UTC jonger is dan
    // 48 uur (oudere prijzen tellen niet mee voor "Beste prijs"). Een pagina kost ongeveer 3 seconden.
    maxPaginas: 1250,
    async sitemaps() {
      const index = locs(await haal(`${this.basis}/sitemap.xml`));
      let urls = [], merkSlugs = [];
      for (const sm of index.filter(s => /brands|magento|nederlands|product/.test(s))) {
        const xml = await haal(sm, 60000);
        if (/brands/.test(sm)) merkSlugs = locs(xml).map(u => u.replace(/.*\/merken\//, "").replace(/\/$/, ""));
        else urls.push(...locs(xml));
        await wacht(this.pauzeMs);
      }
      this.merkSlugs = merkSlugs;
      return urls.filter(u => { const slug = u.replace(this.basis + "/", "").toLowerCase(); return !slug.includes("/") && isKandidaat(slug); });
    },
    lees(html, url) {
      const naam = meta(html, "og:title").replace(/\.$/, "");
      const slug = url.replace(this.basis + "/", "");
      // Kruimelpad (microdata), bijv. ["/hond", "/hond/hondenvoer", "/hond/hondenvoer/puppy-junior"]
      const i = html.indexOf("BreadcrumbList");
      const pad = i === -1 ? [] : [...html.slice(i, i + 4000).matchAll(/href="([^"]+)"[^>]*itemprop="item"/g)]
        .map(m => m[1].replace(this.basis, "")).filter(h => h !== "/");
      const isVoer = pad.length ? pad.some(h => /^\/hond\/(hondenvoer|snacks-en-botten)/.test(h)) : isHondenvoer(naam, slug.replace(/-/g, " "));
      // Merk: langste merk-slug waarmee de product-slug begint, bijv. "natural-health-..." → "Natural Health"
      const hit = (this.merkSlugs || []).filter(m => slug === m || slug.startsWith(m + "-")).sort((a, b) => b.length - a.length)[0];
      // EAN uit de specificatietabel ("EAN Code"), voor de productkoppeling met andere winkels
      const ean = (html.match(/EAN Code<\/dt>\s*<dd[^>]*>\s*(\d{8,14})\s*</i) || [])[1] || "";
      const aanbod = leesAanbod(html);
      return {
        naam, isVoer, ...aanbod, afbeelding: meta(html, "og:image"),
        merk: hit ? naam.split(/\s+/).slice(0, hit.split("-").length).join(" ") : "",
        categorie: pad.map(h => h.split("/").pop().replace(/-/g, " ")).join(" > "), ean,
      };
    },
  },

  pharmapets: {
    basis: "https://www.pharmapets.nl",
    pauzeMs: 10500,         // robots.txt: Crawl-Delay 10
    maxPaginas: 300,
    async sitemaps() {
      const urls = locs(await haal(`${this.basis}/media/sitemaps/pharmapets_nl/sitemap_product.xml`, 60000));
      return urls.filter(u => isKandidaat(u.replace(this.basis + "/", "").replace(/\.html$/, "").toLowerCase()));
    },
    lees(html, url) {
      const naam = meta(html, "og:title");
      const product = jsonLd(html, "Product") || {};
      const kruimels = (jsonLd(html, "BreadcrumbList")?.itemListElement || []).map(e => e.item?.name || e.name || "").filter(Boolean);
      const isVoer = kruimels.length
        ? kruimels.includes("Honden") && kruimels.some(k => /hondenvoer|snacks/i.test(k))
        : isHondenvoer(naam, url);
      const beschikbaar = !/OutOfStock|SoldOut|Discontinued/i.test(product.offers?.availability || "");
      return {
        naam, isVoer: isVoer && beschikbaar,
        prijs: meta(html, "product:price:amount") || String(product.offers?.price || ""),
        afbeelding: meta(html, "og:image") || product.image || "",
        merk: meta(html, "product:brand") || product.brand?.name || product.brand || "",
        categorie: kruimels.join(" > "),
      };
    },
  },
};

// ── Run ──

async function main() {
  const naam = process.argv[2];
  const w = WINKELS[naam];
  if (!w) { console.error(`Onbekende winkel "${naam}". Kies uit: ${Object.keys(WINKELS).join(", ")}`); process.exit(1); }
  const UIT = path.join(__dirname, "..", "extern", `${naam}.json`);
  const MAX_PAGINAS = +process.env.MAX_PAGINAS || w.maxPaginas;
  const MAX_MINUTEN = +process.env.MAX_MINUTEN || 55;
  const t0 = Date.now();

  const vorige = fs.existsSync(UIT) ? JSON.parse(fs.readFileSync(UIT, "utf8")) : { producten: {} };
  const producten = vorige.producten || {};

  const kandidaten = await w.sitemaps();
  const bestaand = new Set(kandidaten);
  for (const u of Object.keys(producten)) if (!bestaand.has(u)) delete producten[u]; // uit assortiment
  console.log(`${naam}: ${kandidaten.length} kandidaten in sitemap`);

  // Nieuwe eerst, daarna de langst niet gecontroleerde. Pagina's die geen voer bleken pas na 30 dagen opnieuw.
  const maandGeleden = new Date(Date.now() - 30 * 864e5).toISOString();
  const volgorde = kandidaten
    .filter(u => !(producten[u]?.geenVoer && producten[u].gecontroleerd > maandGeleden))
    .sort((a, b) => (producten[a]?.gecontroleerd || "").localeCompare(producten[b]?.gecontroleerd || ""));

  let opgehaald = 0, fouten = 0;
  for (const url of volgorde) {
    if (opgehaald >= MAX_PAGINAS || Date.now() - t0 > MAX_MINUTEN * 60000) break;
    opgehaald++;
    try {
      const p = w.lees(await haal(url), url);
      const nu = new Date().toISOString();
      if (p.naam && p.prijs && p.isVoer && !isKattenproduct(p.naam)) {
        producten[url] = {
          naam: p.naam, prijs: p.prijs, ...(p.prijsOud ? { prijsOud: p.prijsOud } : {}), merk: p.merk, categorie: p.categorie,
          afbeelding: p.afbeelding, ...(p.ean ? { ean: p.ean } : {}), ...(p.uitverkocht ? { uitverkocht: true } : {}), gecontroleerd: nu,
        };
      } else {
        producten[url] = { geenVoer: true, gecontroleerd: nu }; // onthouden, zodat we hem niet steeds opnieuw ophalen
      }
    } catch (e) {
      fouten++;
      console.log(`  fout ${url}: ${e.message}`);
    }
    await wacht(w.pauzeMs);
  }

  const voer = Object.values(producten).filter(p => !p.geenVoer && !p.uitverkocht).length;
  fs.mkdirSync(path.dirname(UIT), { recursive: true });
  const gesorteerd = Object.fromEntries(Object.entries(producten).sort((a, b) => a[0].localeCompare(b[0])));
  fs.writeFileSync(UIT, JSON.stringify({ bijgewerkt: new Date().toISOString(), producten: gesorteerd }, null, 1));
  console.log(`Klaar: ${opgehaald} pagina's opgehaald (${fouten} fouten), ${voer} voerproducten in bestand, ${((Date.now() - t0) / 60000).toFixed(1)} min`);
}

if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
module.exports = { WINKELS, leesAanbod };
