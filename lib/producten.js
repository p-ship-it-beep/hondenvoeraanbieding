// Herkent hetzelfde product bij verschillende winkels, zodat het één keer op de site staat
// met een prijsvergelijking. Eerst op EAN (barcode), anders op een genormaliseerde naam:
//   Zooplus "15kg Maxi met Rund Bonzo Hondenvoer"  en
//   Brekz   "Bonzo Maxi met rund hondenvoer 15 kg"  →  sleutel "bonzo|15000g maxi rund"

// Woorden die niets over het product zelf zeggen (winkels voegen ze verschillend toe)
const VULWOORDEN = new Set([
  "met", "en", "in", "de", "het", "van", "voor", "een", "&", "+", "-", "x",
  "hond", "honden", "hondenvoer", "hondenvoeding", "hondenbrokken", "dog", "dogs", "food", "voer",
  "droogvoer", "droog", "natvoer", "nat", "hondensnack", "hondensnacks", "snack", "snacks",
  "verpakking", "verpakkingen", "zak", "zakken", "stuk", "stuks", "pak", "dubbelpak", "voordeelpak",
  "nieuw", "new", "neu",
]);

function zonderAccenten(s) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ø/g, "o").replace(/ß/g, "ss");
}

const naarGram = (getal, eenheid) => {
  const n = parseFloat(getal.replace(",", "."));
  return Math.round(/^k/.test(eenheid) ? n * 1000 : n);
};

// Gewichten en aantallen in één vorm: "2 x 15 kg" → "2x15000g", "1,5kg" → "1500g", "12 x 400 g" → "12x400g"
function normaliseerGewichten(t) {
  t = t.replace(/(\d+)\s*x\s*(\d+(?:[.,]\d+)?)\s*(kg|kilo|g|gr|gram)\b/g, (_, n, w, e) => ` ${n}x${naarGram(w, e)}g `);
  t = t.replace(/(\d+(?:[.,]\d+)?)\s*(kg|kilo|g|gr|gram)\b/g, (_, w, e) => ` ${naarGram(w, e)}g `);
  return t;
}

function woordenVan(deal) {
  let t = zonderAccenten((deal.naam || "").toLowerCase()).replace(/[’´`‘]/g, "'");
  t = normaliseerGewichten(t);
  t = t.replace(/[()\[\],;:!?*"/|]/g, " ").replace(/'s\b/g, "s").replace(/'/g, "");
  // Merknaam weghalen: die staat bij de ene winkel vooraan, bij de andere achteraan
  const merkWoorden = new Set(zonderAccenten(`${deal.merkNaam || ""} ${(deal.merk || "").replace(/-/g, " ")}`.toLowerCase())
    .replace(/[’'´]/g, "").split(/[\s&]+/).filter(Boolean));
  return [...new Set(t.split(/\s+/).filter(w => w && !VULWOORDEN.has(w) && !merkWoorden.has(w)))].sort();
}

function productSleutel(deal) {
  const woorden = woordenVan(deal);
  return woorden.length ? `${deal.merk}|${woorden.join(" ")}` : null;
}

// Voor koppelen op naam moet de naam specifiek genoeg zijn: minstens twee beschrijvende woorden
// naast gewicht en aantallen. Zooplus noemt producten soms alleen "18kg Puppy".
function naamSleutel(deal) {
  const woorden = woordenVan(deal);
  if (woorden.filter(w => !/^\d/.test(w)).length < 2) return null;
  return `${deal.merk}|${woorden.join(" ")}`;
}

// EAN alleen samen met gewicht en aantallen: winkels geven een multipack ("2 x 15 kg")
// vaak dezelfde EAN als de losse zak. Zonder gewicht in de naam koppelen we niet op EAN.
function eanSleutel(deal) {
  const ean = normaliseerEan(deal.ean);
  if (!ean) return null;
  const getallen = woordenVan(deal).filter(w => /^\d/.test(w));
  if (!getallen.some(w => /\d+g$/.test(w))) return null;
  return `${deal.merk}|${ean}|${getallen.join(" ")}`;
}

function normaliseerEan(ean) {
  const d = String(ean || "").replace(/\D/g, "");
  if (d.length < 8 || /^0+$/.test(d)) return null;
  return d.replace(/^0+/, "").padStart(13, "0");
}

function slugify(str) {
  return zonderAccenten((str || "").toLowerCase())
    .replace(/&/g, "en").replace(/[^a-z0-9\s-]/g, "").trim()
    .replace(/\s+/g, "-").replace(/-+/g, "-").replace(/^-+|-+$/g, "");
}

// Kiest de leesbaarste naam: begint met het merk, zo kort mogelijk
function besteNaam(groep) {
  const merk = zonderAccenten((groep[0].merkNaam || "").toLowerCase());
  return [...groep].sort((a, b) => {
    const am = zonderAccenten(a.naam.toLowerCase()).startsWith(merk) ? 0 : 1;
    const bm = zonderAccenten(b.naam.toLowerCase()).startsWith(merk) ? 0 : 1;
    return am - bm || a.naam.length - b.naam.length;
  })[0].naam;
}

// Geeft elke deal een veld `product` (slug), gelijk voor hetzelfde product bij verschillende winkels.
function koppelProducten(deals) {
  const ouder = deals.map((_, i) => i);
  const vind = i => (ouder[i] === i ? i : (ouder[i] = vind(ouder[i])));
  const verbind = (a, b) => { const ra = vind(a), rb = vind(b); if (ra !== rb) ouder[rb] = ra; };

  const perEan = new Map(), perSleutel = new Map();
  deals.forEach((d, i) => {
    const k = eanSleutel(d);
    if (k) { if (!perEan.has(k)) perEan.set(k, []); perEan.get(k).push(i); }
    const s = naamSleutel(d);
    if (s) { perSleutel.has(s) ? verbind(perSleutel.get(s), i) : perSleutel.set(s, i); }
  });
  // EAN alleen gebruiken als hij eenduidig is: Zooplus geeft varianten in actiepakketten soms
  // dezelfde EAN ("Kip & Rijst" en "Lam & Rijst"). Komt een EAN bij één winkel onder
  // verschillende namen voor, dan koppelen we er niet op.
  for (const idx of perEan.values()) {
    if (idx.length < 2) continue;
    const namenPerWinkel = new Map();
    for (const i of idx) {
      const w = deals[i].winkel;
      if (!namenPerWinkel.has(w)) namenPerWinkel.set(w, new Set());
      namenPerWinkel.get(w).add(productSleutel(deals[i]));
    }
    if ([...namenPerWinkel.values()].some(namen => namen.size > 1)) continue;
    for (const i of idx.slice(1)) verbind(idx[0], i);
  }

  const groepen = new Map();
  deals.forEach((d, i) => { const r = vind(i); if (!groepen.has(r)) groepen.set(r, []); groepen.get(r).push(d); });

  const gebruikt = new Set();
  let samengevoegd = 0;
  for (const groep of groepen.values()) {
    // Binnen één winkel twee keer hetzelfde? Dan alleen de goedkoopste houden in de vergelijking.
    const naam = besteNaam(groep);
    let slug = slugify(naam) || "product";
    if (gebruikt.has(`${groep[0].merk}/${slug}`)) { let n = 2; while (gebruikt.has(`${groep[0].merk}/${slug}-${n}`)) n++; slug = `${slug}-${n}`; }
    gebruikt.add(`${groep[0].merk}/${slug}`);
    if (new Set(groep.map(d => d.winkel)).size > 1) samengevoegd++;
    for (const d of groep) { d.product = slug; d.productNaam = naam; }
  }
  return { groepen: groepen.size, samengevoegd };
}

module.exports = { productSleutel, koppelProducten, normaliseerEan, slugify };
