// Herkent hetzelfde product bij verschillende winkels, zodat het één keer op de site staat met een
// prijsvergelijking. Winkels noemen hetzelfde product heel verschillend:
//   zooplus "48x 410g Royal Canin Veterinary Canine Cardiac Mousse nat hondenvoer"
//   brekz   "Royal Canin Veterinary Cardiac natvoer hond (paté) 4 trays (48 x 410 g)"
//
// Werkwijze, per merk:
// 1. De verpakking moet gelijk zijn (lib/verpakking.js): 48 x 410 g koppelt nooit met 24 x 410 g.
// 2. Kenmerkende woorden moeten gelijk zijn: smaak, textuur, levensfase, rasgrootte, dieet en varianten,
//    met synoniemen (mousse = paté = loaf, chicken = kip). Zo blijven "Renal" en "Renal Special" apart.
// 3. De overige woorden wegen naar zeldzaamheid binnen het merk: "cardiac" telt zwaar, "veterinary" licht.
// 4. Staan alle woorden van de ene naam ook in de andere, dan zijn de extra woorden omschrijving
//    ("Hill's Adult kip" = "Hill's Science Plan Adult kip"), zolang ze geen variant aanduiden.
// 5. Per winkel hoogstens één aanbieding per product, de prijzen moeten in de buurt liggen, en past een
//    aanbieding even goed bij twee verschillende producten, dan koppelen we niet (twijfel).
// Gelijke EAN maakt de woordregels soepeler, maar tegenspraak (kip tegenover lam) blijft verboden.
// Test: node scripts/test-koppeling.js

const { verpakking, zonderAccenten } = require("./verpakking");

// Woorden die alleen de stijl van een winkel zijn
const RUIS = new Set(`met en in de het van voor een op of a x & + - a la uit
  hond honden hondje hondjes hondenvoer hondenvoeding hondenbrokken hondenbrok dog dogs canine canin chien hund hunde
  food voer voeding brok brokken brokjes stukjes chunks droogvoer droog natvoer nat wet dry huisdiervoer volledig
  hondensnack hondensnacks snack snacks verpakking verpakkingen zak zakken stuk stuks pak dubbelpak voordeelpak
  voordeelpakket multipack tray trays blik blikken blikje blikjes pouch pouches zakje zakjes maaltijdzakje maaltijdzakjes
  kuipje kuipjes bakje bakjes schaaltje schaaltjes sachet sachets cup cups diet vet ras rassen breed breeds fok
  premium nutrition life care recipe recept formula complete compleet original originals hobbyfirst smaak snackjes
  nieuw new neu extra voordelig voordeel aanbieding actie gratis bonus`.split(/\s+/).filter(Boolean));

// Woordgroepen eerst samenvoegen tot één woord
const WOORDGROEPEN = [
  [/\b(?:low[\s-]*fat|laag\s+vetgehalte|vetarm)\b/g, " lowfat "],
  [/\bhigh[\s-]*fib(?:re|er)\b/g, " highfibre "],
  [/\bgastro[\s-]*intestinal\b/g, " gastrointestinal "],
  [/\b(?:graine?[\s-]*free|zonder\s+granen)\b/g, " graanvrij "],    // ook zooplus-typefout "Graine Free"
  [/\bhighest\s+protein\b/g, " regionals "],                  // Acana noemt "Regionals" nu "Highest Protein"
  [/\bhobby\s*first\b/g, " hobbyfirst "],
  [/\b(?:puppy|pup)\s*(?:&|\/|-|en|and|\+)?\s*junior\b|\bjunior\s*(?:&|\/|-|en|and|\+)?\s*puppy\b/g, " puppy "],
  [/\b(?:liver)\s+care\b/g, " hepatic "],
  [/\bkidney\s+care\b/g, " renal "],
  [/\burinary\s+care\b/g, " urinary "],
  [/\bskin\s+care\b/g, " skin "],
  [/\bdigestive\s+care\b/g, " digestive "],
  [/\bdental\s+care\b/g, " dental "],
  [/\bjoint\s+care\b/g, " mobility "],
  [/\bdiabetes\s+care\b/g, " diabetic "],
  [/\bweight\s+(?:management|control|care)\b/g, " weight "],
  [/\bfood\s+sensitivit(?:y|ies)\b/g, " sensitive "],
  [/\b(?:x[\s-]*small|extra[\s-]*small)\b/g, " xsmall "],
  [/\bkleine?\s*(?:\/|&|en|-)\s*middelgrote?\b/g, " small medium "],
  [/\bmiddelgrote?\s*(?:\/|&|en|-)\s*grote?\b/g, " medium large "],
  [/\b(?:kleine?\s+rass?en|klein\s+ras|small\s+breeds?)\b/g, " small "],
  [/\b(?:middelgrote?\s+rass?en|middelgroot\s+ras|medium\s+breeds?)\b/g, " medium "],
  [/\b(?:grote?\s+rass?en|groot\s+ras|large\s+breeds?)\b/g, " large "],
  [/\breuzen\s*ras(?:sen)?\b|\breuzenras(?:sen)?\b|\bgiant\s+breeds?\b/g, " giant "],
  [/\bkleine\s+honden\b/g, " small "],
  [/\bmiddelgrote\s+honden\b/g, " medium "],
  [/\bgrote\s+honden\b/g, " large "],
  [/\b(?:steriliz?sed|sterilised|sterilized|gesteriliseerd|sterilisiert)\b/g, " sterilised "],
  [/\b(?:gecastreerd|castrated)\b/g, " neutered "],
  [/\bhypo[\s-]*allerge(?:nic|en|eens)\b/g, " hypoallergenic "],
  [/\b(pakket|mix|menu|nr)\.?\s*(\d+)\b/g, " $1$2 "],      // "Pakket 1" ≠ "Pakket 3"
  [/\b(\d+)\s*\+/g, " $1+ "],                              // "7 +" → "7+"
  [/\b([a-z])\s*\/\s*([a-z])\b/g, " $1$2 "],               // Hill's "c/d" → "cd", Royal Canin "s/o" → "so"
];

const SYNONIEM = {
  chicken: "kip", kippen: "kip", kipsmaak: "kip", poulet: "kip", huhn: "kip", huhnchen: "kip",
  poultry: "gevogelte", gevogeltesmaak: "gevogelte",
  lamb: "lam", lamsvlees: "lam", lamsmaak: "lam", lamm: "lam", beef: "rund", rundvlees: "rund", rundsmaak: "rund", rind: "rund",
  salmon: "zalm", zalmsmaak: "zalm", lachs: "zalm", duck: "eend", eendenvlees: "eend", eendsmaak: "eend", ente: "eend",
  turkey: "kalkoen", kalkoensmaak: "kalkoen", truthahn: "kalkoen",
  fish: "vis", vissmaak: "vis", zeevis: "vis", oceaanvis: "vis", rabbit: "konijn", kaninchen: "konijn",
  venison: "hert", hertenvlees: "hert", deer: "hert", horse: "paard", paardenvlees: "paard", goat: "geit",
  pork: "varken", varkensvlees: "varken", tuna: "tonijn", liver: "lever", leversmaak: "lever", tripe: "pens",
  trout: "forel", herring: "haring", cod: "kabeljauw", insects: "insect", insecten: "insect",
  ostrich: "struisvogel", kangaroo: "kangoeroe", boar: "everzwijn", quail: "kwartel", pheasant: "fazant", game: "wild",
  cheese: "kaas", veal: "kalf", kalfsvlees: "kalf",
  rice: "rijst", potato: "aardappel", potatoes: "aardappel", aardappelen: "aardappel", pumpkin: "pompoen",
  strawberry: "aardbei", aardbeien: "aardbei", mint: "munt", apple: "appel", blueberry: "bosbes", blueberries: "bosbes",
  carrot: "wortel", carrots: "wortel", wortelen: "wortel", spinach: "spinazie", pear: "peer", banana: "banaan",
  coconut: "kokos", peas: "erwten", pea: "erwten",
  organic: "bio", biologisch: "bio", biologische: "bio", grainfree: "graanvrij", graanvrije: "graanvrij",
  mousse: "pate", loaf: "pate", pastei: "pate", terrine: "pate", gravy: "saus", sauce: "saus", jus: "saus",
  jelly: "gelei", gelee: "gelei", aspic: "gelei",
  volwassen: "adult", adulte: "adult", adults: "adult", puppies: "puppy", pup: "puppy",
  // "Mini" en "kleine rassen" zijn bij vrijwel alle merken hetzelfde; "X-Small" blijft apart
  small: "mini", klein: "mini", kleine: "mini", middelgroot: "medium", middelgrote: "medium", groot: "large", grote: "large",
  maxi: "large", reuzen: "giant",
  sensitivity: "sensitive", sensitivities: "sensitive", gevoelig: "sensitive", gevoelige: "sensitive",
  sensivity: "sensitive", sensivities: "sensitive",                     // typefout bij zooplus
  joint: "mobility", gewrichten: "mobility",                            // Hill's j/d "Joint Care" = "Mobility"
  diabetes: "diabetic", kidney: "renal",
  russel: "russell", terrier: "terrier", terrir: "terrier",              // "Jack Russel" (DierenwinkelXL) = "Jack Russell"
  // Mix- en probeerpakketten
  gemengd: "mix", gemengde: "mix", mixed: "mix", mixpakket: "mix", mixpakketten: "mix", probeerpakket: "mix",
  probeerpakketten: "mix", proefpakket: "mix", proefpakketten: "mix", smaken: "mix", variety: "mix", assortiment: "mix",
};

// Kenmerkende woorden per soort
const SOORTEN = {
  eiwit: `kip gevogelte lam rund zalm vis eend kalkoen konijn hert wild paard geit varken tonijn lever pens forel haring
    kabeljauw witvis sardine makreel struisvogel kangoeroe buffel bizon insect everzwijn fazant kwartel ansjovis kalf
    bacon ham spek worst leverworst kaas`,
  // Fruit en groenten die een recept onderscheiden (Farmina N&D "kabeljauw & sinaasappel" ≠ "kabeljauw & pompoen")
  bijsmaak: `sinaasappel pompoen granaatappel bosbes bosbessen blauwebes cranberry veenbes appel peer banaan mango kokos
    quinoa spirulina venkel zeewier`,
  textuur: "pate saus gelei",
  fase: "puppy junior senior mature ageing starter",
  grootte: "xsmall mini medium large giant toy",
  dieet: `light sterilised neutered renal cardiac hepatic urinary gastrointestinal hypoallergenic anallergenic sensitive
    skin derma derm dental mobility weight satiety obesity diabetic digestive struvite oxalate recovery convalescence
    allergy metabolic`,
};
// Varianten en productlijnen ("Renal" ≠ "Renal Special", Pedigree ≠ Pedigree Professional, Hill's codes).
// Zonder gelijke EAN precies gelijk; met gelijke EAN mag één winkel ze weglaten.
const STRIKT = new Set(`special select moderate calorie lowfat highfibre professional expert
  cd id kd zd rd wd jd ld ud td hd md so uc xd`.split(/\s+/).filter(Boolean));
const SOORT_VAN = new Map();
for (const [soort, woorden] of Object.entries(SOORTEN)) for (const w of woorden.split(/\s+/).filter(Boolean)) SOORT_VAN.set(w, soort);
const isLeeftijd = w => /^\d+\+$/.test(w);
// "altijd": mixpakketten en pakketnummers koppelen nooit met iets anders, ook niet op EAN
const soortVan = w => (w === "mix" || /^(?:pakket|mix|menu|nr)\d+$/.test(w) ? "altijd"
  : STRIKT.has(w) || isLeeftijd(w) ? "strikt" : SOORT_VAN.get(w));

// "Mature Adult" = "Mature Adult 7+": bij mature/senior aan beide kanten telt de leeftijd niet mee
const leeftijdTeltNiet = (a, b) => [a, b].every(x => /\b(?:mature|senior)\b/.test(x.kenmerkPerSoort.get("fase") || ""));
const zonderLeeftijd = k => k.split(" ").filter(w => !/^strikt:\d+\+$/.test(w) && !isLeeftijd(w)).join(" ");

// Passen de kenmerken? streng: gelijk. Met gelijke EAN: weglaten mag, tegenspreken niet, en dieetnamen
// mogen per winkel verschillen (Iams "Weight Control" = "Adult Light").
function kenmerkenPassen(a, b, streng) {
  if (a.kenmerk === b.kenmerk) return true;
  if (leeftijdTeltNiet(a, b) && zonderLeeftijd(a.kenmerk) === zonderLeeftijd(b.kenmerk)) return true;
  // Mixpakketten alleen bij precies dezelfde inhoud: zooplus geeft "Mix: rund, lam, kalf" en "Mix kip, kalf"
  // dezelfde EAN en bijna dezelfde prijs
  if (streng || a.kenmerkPerSoort.has("altijd") || b.kenmerkPerSoort.has("altijd")) return false;
  for (const soort of new Set([...a.kenmerkPerSoort.keys(), ...b.kenmerkPerSoort.keys()])) {
    const x = a.kenmerkPerSoort.get(soort), y = b.kenmerkPerSoort.get(soort);
    if (soort === "altijd") { if ((x || "") !== (y || "")) return false; continue; }
    if (!x || !y || soort === "dieet") continue;              // één kant noemt het niet: weggelaten
    const sx = new Set(x.split(" "));
    if (!y.split(" ").some(w => sx.has(w))) return false;     // geen overlap: tegenspraak
  }
  return true;
}

// Deelverzameling: alle woorden van `klein` staan ook in `groot`. De extra woorden mogen omschrijving zijn,
// maar geen variant, levensfase, rasgrootte of textuur. Een smaak of een dieetomschrijving ("Skin Care",
// "Digestive Care") mag alleen extra zijn als beide een productcode of productnaam delen:
//   Hill's "i/d Digestive Care" = "i/d Digestive Care met kalkoen", "Metabolic" = "Metabolic Weight Management".
// Toevoegingen die een ander product maken ("+ Mobility", "+ Metabolic") mogen nooit extra zijn.
const OMSCHRIJVING = new Set("skin sensitive digestive weight urinary hepatic renal diabetic dental".split(" "));
// "Large & Giant Breed" = "grote rassen" ("Small & Mini" is al één woord: mini)
const GROOTTE_ERBIJ = { giant: "large" };
function isDeelVan(klein, groot) {
  const leeftijdWeg = leeftijdTeltNiet(klein, groot);
  for (const w of klein.woorden) if (!groot.set.has(w) && !(leeftijdWeg && isLeeftijd(w))) return false;
  const extra = groot.woorden.filter(w => !klein.set.has(w) && !(leeftijdWeg && isLeeftijd(w)));
  if (!extra.length) return true;
  const anker = klein.woorden.some(w => STRIKT.has(w) || (SOORT_VAN.get(w) === "dieet" && !OMSCHRIJVING.has(w)));
  return extra.every(w => {
    const s = soortVan(w);
    if (!s || s === "bijsmaak") return true;
    if (s === "eiwit") return anker;
    if (s === "dieet") return anker && OMSCHRIJVING.has(w);
    if (s === "grootte") return klein.set.has(GROOTTE_ERBIJ[w]);
    return false;
  });
}

const DREMPEL = 0.5;               // minimale gewogen overeenkomst van de woorden
const DREMPEL_ONBEKEND = 0.8;      // strenger als de verpakking niet in de naam staat
const DREMPEL_LIJKT = 0.6;         // alleenEan-winkels: vanaf hier "lijkt op een product van een andere winkel"
const TWIJFEL = 0.05;              // twee kandidaten die minder schelen dan dit: niet koppelen
const MAX_PRIJSVERSCHIL = 2;       // duurste / goedkoopste
const MAX_PRIJSVERSCHIL_EAN = 3;   // met gelijke EAN mag een uitverkoopprijs verder afwijken
const MAX_PRIJSVERSCHIL_ONBEKEND = 1.6;
const MAX_PRIJSVERSCHIL_WINKEL = 1.15; // dezelfde aanbieding twee keer bij één winkel kost (bijna) hetzelfde
const MAX_PRIJSVERSCHIL_WINKEL_EAN = 1.35; // zelfde naam én EAN: één van de twee is soms afgeprijsd

// Bundel met iets gratis erbij: "Eukanuba ... 15 kg + 8in1 Delights chicken bones XS (1x7 st)"
const RE_BUNDEL = /\s\+\s+(?![\d.,]+\s*(?:kg|g|gr|gram)\b)(.*)$/i;
const isGratisExtra = s => /\(\s*\d+\s*x\s*\d+\s*(?:st|stuks)\s*\)|\bgratis\b|\bcadeau\b|\bkado\b|\bt\.?\s?w\.?\s?v\b/i.test(s);

function woordenVan(deal) {
  let naam = String(deal.naam || "");
  const bundel = naam.match(RE_BUNDEL);
  if (bundel && isGratisExtra(bundel[1])) naam = naam.slice(0, bundel.index);
  const { sig, rest } = verpakking(naam);
  let t = rest.replace(/[’´`‘]/g, "'");
  for (const [re, door] of WOORDGROEPEN) t = t.replace(re, door);
  t = t.replace(/[()[\],;:!?*"/|.]/g, " ").replace(/'s\b/g, "s").replace(/'/g, "");
  // Merknaam weghalen: die staat bij de ene winkel vooraan, bij de andere achteraan
  const merk = new Set(zonderAccenten(`${deal.merkNaam || ""} ${(deal.merk || "").replace(/-/g, " ")}`.toLowerCase())
    .replace(/['’]/g, "").split(/[\s&]+/).filter(Boolean));
  const woorden = new Set();
  for (let w of t.split(/\s+/)) {
    w = w.replace(/^-+|-+$/g, "");
    if (!w || RUIS.has(w) || merk.has(w) || /^\d+$/.test(w)) continue;
    w = SYNONIEM[w] || w;
    // "biokalkoen" → "bio" + "kalkoen"
    const rest = w.startsWith("bio") && w.length > 5 ? (SYNONIEM[w.slice(3)] || w.slice(3)) : null;
    if (rest && SOORT_VAN.get(rest) === "eiwit") { woorden.add("bio"); woorden.add(rest); continue; }
    woorden.add(w);
  }
  const lijst = [...woorden].sort();
  const kenmerkPerSoort = new Map();
  for (const w of lijst) {
    const soort = soortVan(w);
    if (soort) kenmerkPerSoort.set(soort, kenmerkPerSoort.has(soort) ? `${kenmerkPerSoort.get(soort)} ${w}` : w);
  }
  const kenmerk = [...kenmerkPerSoort.entries()].sort().map(([s, w]) => `${s}:${w}`).join(" ");
  return { sig, woorden: lijst, set: woorden, kenmerk, kenmerkPerSoort, sleutel: `${sig}|${lijst.join(" ")}` };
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
// Naam voor het product: eerst een naam waarin de verpakking staat (DierenwinkelXL noemt geen maat:
// "Royal Canin - Mini Puppy"), dan een naam die met het merk begint, dan de kortste
function besteNaam(groep) {
  const merk = zonderAccenten((groep[0].merkNaam || "").toLowerCase());
  const score = d => [
    onbekend(verpakking(d.naam).sig) ? 1 : 0,
    zonderAccenten(d.naam.toLowerCase()).startsWith(merk) ? 0 : 1,
    d.naam.length,
  ];
  return groep.map(d => ({ d, s: score(d) }))
    .sort((a, b) => a.s[0] - b.s[0] || a.s[1] - b.s[1] || a.s[2] - b.s[2])[0].d.naam;
}

const onbekend = sig => !sig || sig.includes("?");

// Mag een product zonder bekend gewicht bij deze verpakking horen? "3x?" past bij "3x120", "" bij een losse zak.
// Met gelijke EAN ook bij stuks: "3 verpakkingen" = "3 x 6 stuks" (18st), "1 verpakking" = "6 stuks".
function verpakkingPast(sigOnbekend, sig, zelfdeEan) {
  if (sigOnbekend === sig) return true;
  const aantal = sigOnbekend ? +sigOnbekend.replace("x?", "") : 1;
  if (new RegExp(`^${aantal}x\\d+$`).test(sig)) return true;
  if (!zelfdeEan) return false;
  if (sig === "" || sig === "1x?") return aantal === 1;
  const st = sig.match(/^(?:(\d+)x)?(\d+)st$/);
  if (st) return st[1] ? +st[1] === aantal : +st[2] % aantal === 0;
  return false;
}

// Geeft elke deal een veld `product` (slug), gelijk voor hetzelfde product bij verschillende winkels.
function koppelProducten(deals) {
  const info = deals.map(d => ({ ...woordenVan(d), ean: normaliseerEan(d.ean), prijs: +d.prijs || 0, winkel: d.winkel, alleenEan: !!d.alleenEan }));

  // Zeldzaamheid van elk woord binnen het merk
  const df = new Map();
  for (const i of info) for (const w of i.woorden) df.set(w, (df.get(w) || 0) + 1);
  const gewicht = w => Math.log(1 + deals.length / (df.get(w) || 1));
  function overeenkomst(a, b) {
    let doorsnede = 0, unie = 0;
    for (const w of a.woorden) { const g = gewicht(w); unie += g; if (b.set.has(w)) doorsnede += g; }
    for (const w of b.woorden) if (!a.set.has(w)) unie += gewicht(w);
    return unie ? doorsnede / unie : 0;
  }
  const prijsPast = (a, b, max) => !a.prijs || !b.prijs || Math.max(a.prijs, b.prijs) / Math.min(a.prijs, b.prijs) <= max;

  // Groepen bijhouden, met per winkel welke productsleutels, EAN's en prijzen erin zitten
  const ouder = deals.map((_, i) => i);
  const vind = i => (ouder[i] === i ? i : (ouder[i] = vind(ouder[i])));
  const winkelsIn = info.map(i => new Map([[i.winkel, {
    sleutels: new Set([i.sleutel]), eans: new Set(i.ean ? [i.ean] : []), min: i.prijs, max: i.prijs,
  }]]));
  const zelfdeSet = (x, y) => x.size === y.size && [...x].every(s => y.has(s));
  function verbind(a, b) {
    let ra = vind(a), rb = vind(b);
    if (ra === rb) return true;
    // Een groep mag per winkel maar één product bevatten. Dezelfde aanbieding twee keer mag (zelfde naam, of
    // zelfde EAN), maar niet met verschillende EAN's (zooplus noemt "18 kg Puppy" met kip én met lam zo)
    // en niet met een heel andere prijs.
    for (const [w, x] of winkelsIn[rb]) {
      const y = winkelsIn[ra].get(w);
      if (!y) continue;
      const eanBeide = x.eans.size && y.eans.size;
      if (eanBeide && !zelfdeSet(x.eans, y.eans)) return false;
      const zelfdeNaam = zelfdeSet(x.sleutels, y.sleutels);
      if (!zelfdeNaam && !eanBeide) return false;
      const min = Math.min(x.min, y.min), max = Math.max(x.max, y.max);
      if (min && max / min > (zelfdeNaam && eanBeide ? MAX_PRIJSVERSCHIL_WINKEL_EAN : MAX_PRIJSVERSCHIL_WINKEL)) return false;
    }
    if (winkelsIn[ra].size < winkelsIn[rb].size) [ra, rb] = [rb, ra];
    for (const [w, x] of winkelsIn[rb]) {
      if (!winkelsIn[ra].has(w)) winkelsIn[ra].set(w, { sleutels: new Set(), eans: new Set(), min: x.min, max: x.max });
      const y = winkelsIn[ra].get(w);
      x.sleutels.forEach(s => y.sleutels.add(s));
      x.eans.forEach(e => y.eans.add(e));
      y.min = Math.min(y.min, x.min); y.max = Math.max(y.max, x.max);
    }
    ouder[rb] = ra;
    return true;
  }

  // 1. Kandidaatparen binnen dezelfde verpakking
  const perSig = new Map();
  info.forEach((x, i) => { if (!onbekend(x.sig)) { if (!perSig.has(x.sig)) perSig.set(x.sig, []); perSig.get(x.sig).push(i); } });
  const zeker = [], opNaam = [], deel = [];   // [score, i, j]
  for (const idx of perSig.values()) {
    for (let p = 0; p < idx.length; p++) for (let q = p + 1; q < idx.length; q++) {
      const i = idx[p], j = idx[q], a = info[i], b = info[j];
      const zelfdeEan = a.ean && a.ean === b.ean;
      if (a.winkel === b.winkel) {
        // Dezelfde aanbieding twee keer bij één winkel: zelfde naam (bijv. met "Voordeelpakket" ervoor),
        // of zelfde EAN en prijs onder een sterk gelijkende naam
        if (a.sleutel === b.sleutel && (!a.ean || !b.ean || zelfdeEan)
            && prijsPast(a, b, zelfdeEan ? MAX_PRIJSVERSCHIL_WINKEL_EAN : MAX_PRIJSVERSCHIL_WINKEL)) zeker.push([2, i, j]);
        else if (zelfdeEan && prijsPast(a, b, 1.02) && kenmerkenPassen(a, b, false) && overeenkomst(a, b) >= DREMPEL) zeker.push([1.5, i, j]);
        continue;
      }
      if (zelfdeEan) {
        if (prijsPast(a, b, MAX_PRIJSVERSCHIL_EAN) && kenmerkenPassen(a, b, false)) zeker.push([Math.max(overeenkomst(a, b), 0.95), i, j]);
        continue;
      }
      if (!prijsPast(a, b, MAX_PRIJSVERSCHIL)) continue;
      if (kenmerkenPassen(a, b, true)) {
        if (a.sleutel === b.sleutel) { opNaam.push([1, i, j]); continue; }
        // Met maar één beschrijvend woord ("18 kg Puppy") alleen bij precies dezelfde woorden
        if (Math.min(a.woorden.length, b.woorden.length) >= 2) {
          const s = overeenkomst(a, b);
          if (s >= DREMPEL) { opNaam.push([s, i, j]); continue; }
        }
      }
      const [klein, groot] = a.woorden.length <= b.woorden.length ? [a, b] : [b, a];
      if (klein.woorden.length && isDeelVan(klein, groot)) deel.push([overeenkomst(a, b), i, j]);
    }
  }

  // Twijfel: past een aanbieding (bijna) even goed bij twee verschillende producten van één andere winkel,
  // dan geen van beide koppelen
  function zonderTwijfel(paren) {
    const besten = new Map();   // "i|winkel van j" → kandidaten
    for (const paar of paren) {
      const [, i, j] = paar;
      for (const [x, y] of [[i, j], [j, i]]) {
        const k = `${x}|${info[y].winkel}`;
        if (!besten.has(k)) besten.set(k, []);
        besten.get(k).push({ paar, ander: y });
      }
    }
    const weg = new Set();
    for (const lijst of besten.values()) {
      if (lijst.length < 2) continue;
      lijst.sort((x, y) => y.paar[0] - x.paar[0]);
      const top = lijst[0];
      for (const k of lijst.slice(1)) {
        if (top.paar[0] - k.paar[0] >= TWIJFEL) break;
        if (info[k.ander].sleutel === info[top.ander].sleutel) continue; // dezelfde aanbieding twee keer
        weg.add(top.paar); weg.add(k.paar);
      }
    }
    return paren.filter(p => !weg.has(p));
  }

  zeker.sort((x, y) => y[0] - x[0]);
  for (const [, i, j] of zeker) verbind(i, j);
  for (const lijst of [zonderTwijfel(opNaam), zonderTwijfel(deel)]) {
    lijst.sort((x, y) => y[0] - x[0]);
    for (const [, i, j] of lijst) verbind(i, j);
  }

  // 2. Producten zonder gewicht in de naam: alleen bij één duidelijke kandidaat met passende verpakking.
  // Winkels met alleenEan (één aanbieding voor meerdere maten, zoals DierenwinkelXL) koppelen we dan alleen
  // op EAN. Lijkt zo'n aanbieding wel op een product van een andere winkel, dan weten we de maat niet:
  // die krijgt onzekereMaat en de build laat hem weg (anders staat hetzelfde product er twee keer in).
  info.forEach((u, i) => {
    if (!onbekend(u.sig)) return;
    const kandidaten = new Set();
    let lijktOpAnder = false;
    info.forEach((x, j) => {
      if (j === i) return;
      const zelfdeEan = u.ean && u.ean === x.ean;
      const zelfdeWinkel = x.winkel === u.winkel;
      if (u.alleenEan && !zelfdeEan) {
        // Ruim: een kenmerk weglaten mag ("Eukanuba Adult Medium" zonder "kip"), tegenspreken niet
        if (!zelfdeWinkel && !x.alleenEan && kenmerkenPassen(u, x, false)
            && (overeenkomst(u, x) >= DREMPEL_LIJKT || u.woorden.every(w => x.set.has(w)))) lijktOpAnder = true;
        return;
      }
      if (zelfdeWinkel && !(zelfdeEan && prijsPast(u, x, 1.02))) return;
      if (!verpakkingPast(u.sig, x.sig, zelfdeEan)) return;
      if (zelfdeEan) {
        // Bij dezelfde winkel met dezelfde EAN en prijs is het dezelfde aanbieding onder een andere naam
        if (kenmerkenPassen(u, x, false) && prijsPast(u, x, MAX_PRIJSVERSCHIL_ONBEKEND)
            && (zelfdeWinkel || overeenkomst(u, x) >= DREMPEL)) kandidaten.add(vind(j));
      } else if (u.woorden.length >= 2 && kenmerkenPassen(u, x, true) && prijsPast(u, x, MAX_PRIJSVERSCHIL_ONBEKEND)
                 && overeenkomst(u, x) >= DREMPEL_ONBEKEND) {
        kandidaten.add(vind(j));
      }
    });
    if (kandidaten.size === 1 && verbind(i, [...kandidaten][0])) return;
    if (u.alleenEan && lijktOpAnder && vind(i) === i && deals.every((d, j) => j === i || vind(j) !== i)) deals[i].onzekereMaat = true;
  });

  const groepen = new Map();
  deals.forEach((d, i) => { const r = vind(i); if (!groepen.has(r)) groepen.set(r, []); groepen.get(r).push(d); });

  const gebruikt = new Set();
  let samengevoegd = 0;
  for (const groep of groepen.values()) {
    const naam = besteNaam(groep);
    let slug = slugify(naam) || "product";
    if (gebruikt.has(`${groep[0].merk}/${slug}`)) { let n = 2; while (gebruikt.has(`${groep[0].merk}/${slug}-${n}`)) n++; slug = `${slug}-${n}`; }
    gebruikt.add(`${groep[0].merk}/${slug}`);
    if (new Set(groep.map(d => d.winkel)).size > 1) samengevoegd++;
    for (const d of groep) { d.product = slug; d.productNaam = naam; }
  }
  return { groepen: groepen.size, samengevoegd };
}

module.exports = { koppelProducten, woordenVan, normaliseerEan, slugify };
