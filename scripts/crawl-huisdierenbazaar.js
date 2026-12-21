// Haalt hondenvoer van huisdierenbazaar.nl op via hun openbare sitemap en productpagina's.
// Draait dagelijks als GitHub Action (.github/workflows/huisdierenbazaar.yml) en schrijft
// extern/huisdierenbazaar.json, dat scripts/build-data.js als feed inleest.
//
// Beleefd crawlen: hun robots.txt vraagt Crawl-delay 1; wij wachten 2 s tussen verzoeken,
// halen maximaal MAX_PAGINAS pagina's per run op (nieuwe eerst, daarna de oudste) en
// identificeren ons met een eigen User-Agent. Alleen toegestane pagina's (sitemap + producten).

const fs = require("fs");
const path = require("path");
const { isHondenvoer, isKattenproduct } = require("../lib/feeds");

const BASIS = "https://huisdierenbazaar.nl";
const SITEMAP = `${BASIS}/sitemap.xml`;
const UIT = path.join(__dirname, "..", "extern", "huisdierenbazaar.json");
const UA = "HondenvoerDealBot/1.0 (+https://hondenvoerdeal.nl/over-ons.html)";
const MAX_PAGINAS = +process.env.MAX_PAGINAS || 400;
const MAX_MINUTEN = +process.env.MAX_MINUTEN || 50;
const PAUZE_MS = 2000;

// Voorselectie op URL, zodat we geen halsbanden en manden ophalen
const WEL = /hond|puppy|dog/;
const VOER = /voer|snack|brok|kauw|treat|pens|vlees|kip|zalm|lam|rund|eend|kalkoen|vis|gram|kg|\d+-?g(-|$)|pouch|blik|kluif|bot|dental|stick|koek|biscuit/;
const NIET = /kat|kitten|konijn|knaagdier|vogel|paard|halsband|riem|tuig|bench|kennel|mand|kussen|speel|bal-|lijn|jas|kleding|drinkfles|deken|borstel|shampoo|poep|fluit|kam-|deur|hek|voerbak|bak-|standaard|houder|automaat|ton|schep|opberg/;

const wacht = ms => new Promise(r => setTimeout(r, ms));

async function haal(url, timeoutMs = 30000) {
  const res = await fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "nl-NL" }, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

// XML-entiteiten in de sitemap ombuigen ("kip-&amp;-lam" → "kip-&-lam"), anders 404
const locs = xml => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1].trim()
  .replace(/&amp;/g, "&").replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">"));
const meta = (html, prop) => {
  const m = html.match(new RegExp(`<meta[^>]*(?:property|name)="${prop}"[^>]*content="([^"]*)"`, "i"))
         || html.match(new RegExp(`<meta[^>]*content="([^"]*)"[^>]*(?:property|name)="${prop}"`, "i"));
  return m ? m[1].replace(/&amp;/g, "&").replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').trim() : "";
};

// Kruimelpad, bijv. ["/hond", "/hond/hondenvoer", "/hond/hondenvoer/puppy-junior"]
function kruimelpad(html) {
  const i = html.indexOf("BreadcrumbList");
  if (i === -1) return [];
  const blok = html.slice(i, i + 4000);
  return [...blok.matchAll(/href="([^"]+)"[^>]*itemprop="item"/g)].map(m => m[1].replace(BASIS, "")).filter(h => h !== "/");
}

function merkUitTitel(titel, slug, merkSlugs) {
  // Langste merk-slug waarmee de product-slug begint, bijv. "natural-health-gestoomd-..." → "natural-health"
  const hit = merkSlugs.filter(m => slug === m || slug.startsWith(m + "-")).sort((a, b) => b.length - a.length)[0];
  if (!hit) return "";
  const n = hit.split("-").length;
  return titel.split(/\s+/).slice(0, n).join(" ");
}

async function main() {
  const t0 = Date.now();
  const vorige = fs.existsSync(UIT) ? JSON.parse(fs.readFileSync(UIT, "utf8")) : { producten: {} };
  const producten = vorige.producten || {};

  // Sitemaps: productpagina's en merken
  const index = locs(await haal(SITEMAP));
  let urls = [], merkSlugs = [];
  for (const sm of index.filter(s => /brands|magento|nederlands|product/.test(s))) {
    const xml = await haal(sm, 60000);
    if (/brands/.test(sm)) merkSlugs = locs(xml).map(u => u.replace(/.*\/merken\//, "").replace(/\/$/, ""));
    else if (/magento|nederlands|product/.test(sm)) urls.push(...locs(xml));
    await wacht(PAUZE_MS);
  }
  const kandidaten = urls.filter(u => {
    const slug = u.replace(BASIS + "/", "").toLowerCase();
    return !slug.includes("/") && WEL.test(slug) && VOER.test(slug) && !NIET.test(slug);
  });
  const bestaand = new Set(kandidaten);
  for (const u of Object.keys(producten)) if (!bestaand.has(u)) delete producten[u]; // uit assortiment
  console.log(`Sitemap: ${urls.length} pagina's, ${kandidaten.length} kandidaten, ${merkSlugs.length} merken`);

  // Nieuwe eerst, daarna de langst niet gecontroleerde. Pagina's die geen voer bleken pas na 30 dagen opnieuw.
  const maandGeleden = new Date(Date.now() - 30 * 864e5).toISOString();
  const volgorde = kandidaten.filter(u => !(producten[u]?.geenVoer && producten[u].gecontroleerd > maandGeleden)).sort((a, b) => (producten[a]?.gecontroleerd || "").localeCompare(producten[b]?.gecontroleerd || ""));
  let opgehaald = 0, fouten = 0;
  for (const url of volgorde) {
    if (opgehaald >= MAX_PAGINAS || Date.now() - t0 > MAX_MINUTEN * 60000) break;
    opgehaald++;
    try {
      const html = await haal(url);
      const naam = meta(html, "og:title").replace(/\.$/, "");
      const prijs = meta(html, "product:price:amount");
      const slug = url.replace(BASIS + "/", "");
      const nu = new Date().toISOString();
      const pad = kruimelpad(html);
      // Voer volgens hun eigen categorieën; zonder kruimelpad op naam beoordelen
      const isVoer = pad.length
        ? pad.some(h => /^\/hond\/(hondenvoer|snacks-en-botten)/.test(h))
        : isHondenvoer(naam, slug.replace(/-/g, " "));
      if (naam && prijs && isVoer && !isKattenproduct(naam)) {
        producten[url] = {
          naam, prijs, merk: merkUitTitel(naam, slug, merkSlugs),
          categorie: pad.map(h => h.split("/").pop().replace(/-/g, " ")).join(" > "),
          afbeelding: meta(html, "og:image"), gecontroleerd: nu,
        };
      } else {
        producten[url] = { geenVoer: true, gecontroleerd: nu }; // onthouden, zodat we hem niet steeds opnieuw ophalen
      }
    } catch (e) {
      fouten++;
      console.log(`  fout ${url}: ${e.message}`);
    }
    await wacht(PAUZE_MS);
  }

  const voer = Object.values(producten).filter(p => !p.geenVoer).length;
  fs.mkdirSync(path.dirname(UIT), { recursive: true });
  const gesorteerd = Object.fromEntries(Object.entries(producten).sort((a, b) => a[0].localeCompare(b[0])));
  fs.writeFileSync(UIT, JSON.stringify({ bijgewerkt: new Date().toISOString(), producten: gesorteerd }, null, 1));
  console.log(`Klaar: ${opgehaald} pagina's opgehaald (${fouten} fouten), ${voer} voerproducten in bestand, ${((Date.now() - t0) / 60000).toFixed(1)} min`);
}

main().catch(e => { console.error(e); process.exit(1); });
