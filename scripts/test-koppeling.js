// Test voor de productkoppeling (lib/verpakking.js en lib/producten.js).
// Gebruik: node scripts/test-koppeling.js   (stopt met foutcode als een geval niet klopt)
// De gevallen komen uit echte feeds: winkels die hetzelfde product anders noemen, en producten die op
// elkaar lijken maar verschillen.

const { verpakking } = require("../lib/verpakking");
const { koppelProducten } = require("../lib/producten");

let fouten = 0;
const meld = (ok, tekst) => { if (!ok) fouten++; console.log(`${ok ? "ok  " : "FOUT"} ${tekst}`); };

// ── Verpakking ──
const VERPAKKING = [
  ["Royal Canin Veterinary Cardiac natvoer hond (paté) 4 trays (48 x 410 g)", "48x410"],
  ["48x 410g Royal Canin Veterinary Canine Cardiac Mousse nat hondenvoer", "48x410"],
  ["48xx370 Hill's Prescription Diet u/d Urinary Care natvoer voor honden", "48x370"],
  ["24x370 Hill's Prescription Diet u/d Urinary Care natvoer voor honden", "24x370"],
  ["6kg (4x1,5kg) Frolic Mini Gevogelte droog hondenvoer", "4x1500"],
  ["Royal Canin Mini Adult 8 kg (2 x 4 kg)", "2x4000"],
  ["Bonzo Maxi met rund hondenvoer 15 kg", "1x15000"],
  ["Royal Canin Maxi Adult 15 kg + 3 kg gratis", "1x15000+1x3000"],
  ["Pedigree Dentastix Medium 4 x 7 stuks", "28st"],
  ["12 blikken à 400 gram Rocco Classic", "12x400"],
  ["2 x 12 x 85 g Royal Canin Mini Adult in saus", "24x85"],
  ["Vitakraft Treaties Bits hondensnack Kip", ""],
  ["Greenies Original Regular 340 g (12 stuks)", "1x340"],
  ["Natural Trainer Volwassen Medium/Maxi 6 x 400 g - 400 g Kalfsvlees", "1x400"],
  ["Natural Trainer Volwassen Medium/Maxi 6 x 400 g - 6 x 400 g Kip", "6x400"],
  ["Vitakraft Treaties Bits hondensnack Kip - per 3", "3x?"],
  ["8in1 Triple Flavour ribs hondensnacks 3 verpakkingen", "3x?"],
  ["Hill's Science Plan - Adult 1-6 - Kip - 14 kg", "1x14000"],
  ["Pedigree Dentastix Large hondensnack vanaf 25 kg 2 x 42 stuks", "84st"],
  ["Farm Food Rawhide Dental Munchie Natural - 35 stuks 5 Zakken", "5x35st"],
  ["Larsson Farm Zigy kauwkaas met dille - Voordeelpakket: 6 x Maat S (ca. 9 - 11 cm / 30 - 50 g)", "6x?"],
  ["Voordeelpakket Rocco Chings Strings - 4 x Zalm 150 g", "4x150"],
  ["Trixie PREMIO hond 110 g - Voordeelpakket: 3 x Bacon Creme", "3x110"],
  ["2 stuks Vis Bot Kauwbot 2 x 12 cm Braaaf Hondensnacks", "2x2st"],
  ["Edgard & Cooper Doggy Dental Munt & aardbei voor middelgrote honden (10 - 25 kg, 21 sticks) Hondensnacks", "21st"],
  ["voor kleine honden (tot 10 kg) Boxby Cheese Bar Hondensnacks", ""],
  ["Dubbelpak Concept for Life: 2 x Grootverpakking Hondenvoer Medium Light (2 x 12 kg)", "2x12000"],
  ["4x Bonzo Hondenvoer Nat Reepjes in Saus Kip, Kalkoen & Eend 12x85 gr", "48x85"],
  ["Bonzo Hondenvoer Nat Reepjes in Saus Kip, Kalkoen & Eend 12x85 gr", "12x85"],
  ["2x Royal Canin Maxi Adult 2x15 kg", "2x15000"],
  ["Voordeelpakket: 2 zakken Hill's Science Plan Adult Adult 1-6 Small & Mini met Kip (2 x 6 kg)", "2x6000"],
  ["2x3kgEukanuba Premium Nutrition Adult Kleine rassen Kip Hondenvoer droog", "2x3000"],
  ["7,5kgEukanuba Premium Nutrition Adult Kleine rassen Kip Hondenvoer droog", "1x7500"],
  ["Pedigree Jumbone Maxi met rund en gevogeltesmaak (180 gr) 4 x 180 g", "4x180"],
];
for (const [naam, verwacht] of VERPAKKING) {
  const { sig } = verpakking(naam);
  meld(sig === verwacht, `verpakking ${JSON.stringify(sig)} (verwacht ${JSON.stringify(verwacht)}): ${naam}`);
}

// ── Koppeling ──
// Elk geval: aanbiedingen van één merk, en welke samen moeten (zelfde letter) of apart (andere letter).
const d = (winkel, naam, prijs, ean, groep) => ({ winkel, naam, prijs, ean, groep });
const GEVALLEN = [
  { merk: "royal-canin", merkNaam: "Royal Canin", titel: "Cardiac: mousse en paté, zelfde verpakking", deals: [
    d("zooplus", "48x 410g Royal Canin Veterinary Canine Cardiac Mousse nat hondenvoer", 224.99, "9003579024478", "A"),
    d("brekz", "Royal Canin Veterinary Cardiac natvoer hond (paté) 4 trays (48 x 410 g)", 227.49, "9003579114896", "A"),
    d("zooplus", "24x 410g Royal Canin Veterinary Canine Cardiac Mousse nat hondenvoer", 112.99, "9003579024478", "B"),
    d("brekz", "Royal Canin Veterinary Cardiac natvoer hond (paté) 2 trays (24 x 410 g)", 116.69, "9003579114896", "B"),
  ] },
  { merk: "royal-canin", merkNaam: "Royal Canin", titel: "Renal en Renal Special blijven apart", deals: [
    d("zooplus", "2kg Renal Royal Canin Veterinary Hondenvoer", 24.99, "", "A"),
    d("brekz", "Royal Canin Veterinary Renal Special hondenvoer 2 kg", 25.49, "", "B"),
  ] },
  { merk: "royal-canin", merkNaam: "Royal Canin", titel: "Mini Adult en Mini Adult 8+ blijven apart", deals: [
    d("zooplus", "8kg Mini Adult Royal Canin Hondenvoer", 49.99, "", "A"),
    d("brekz", "Royal Canin Mini Adult 8+ hondenvoer 8 kg", 52.99, "", "B"),
  ] },
  { merk: "hills", merkNaam: "Hill's", titel: "Zooplus noemt kip en lam allebei '18 kg Puppy'; EAN beslist", deals: [
    d("zooplus", "18 kg Puppy", 65.51, "0052742025582", "A"),
    d("zooplus", "18 kg Puppy", 66.99, "0052742025643", "B"),
    d("brekz", "Hill's Puppy Medium met kip hondenvoer 18 kg", 87.79, "0052742025582", "A"),
    d("brekz", "Hill's Puppy Medium met lam & rijst hondenvoer 18 kg", 90.99, "0052742025643", "B"),
  ] },
  { merk: "hills", merkNaam: "Hill's", titel: "i/d en i/d Low Fat blijven apart", deals: [
    d("zooplus", "12x360g i/d Digestive Care Hill's Prescription Diet Hondenvoer", 39.99, "", "A"),
    d("brekz", "Hill's Prescription Diet I/D Low Fat Digestive Care hondenvoer 12 x 360 g", 41.99, "", "B"),
  ] },
  { merk: "hills", merkNaam: "Hill's", titel: "Zelfde EAN: j/d 'Joint Care' = 'Mobility'", deals: [
    d("zooplus", "12kg J/D Joint Care Kip Hill's Prescription Diet Hondenvoer", 80.99, "0052742918303", "A"),
    d("brekz", "Hill's Prescription Diet J/D Mobility hondenvoer 12 kg", 85.75, "0052742918303", "A"),
  ] },
  { merk: "hills", merkNaam: "Hill's", titel: "Zooplus zet hetzelfde product twee keer in de feed", deals: [
    d("zooplus", "2x6kg Adult 1-6 Small & Mini met Kip Hill's Science Plan Hondenvoer", 59.34, "0052742024769", "A"),
    d("zooplus", "Voordeelpakket: 2 zakken Hill's Science Plan Adult Adult 1-6 Small & Mini met Kip (2 x 6 kg)", 59.34, "0052742024769", "A"),
    d("brekz", "Hill's Adult Small & Mini met kip hondenvoer 2 x 6 kg", 71.49, "0052742024769", "A"),
  ] },
  { merk: "advance", merkNaam: "Advance", titel: "Zelfde EAN, één winkel laat 'zalm' weg", deals: [
    d("brekz", "Advance Puppy Sensitive met zalm hondenvoer 12 kg", 55.99, "8410650009353", "A"),
    d("zooplus", "12kg Puppy Sensitive Advance hondenvoer", 56.99, "8410650009353", "A"),
  ] },
  { merk: "bonzo", merkNaam: "Bonzo", titel: "Bonzo Maxi rund samen, kip apart", deals: [
    d("zooplus", "15kg Maxi met Rund Bonzo Hondenvoer", 36.99, "", "A"),
    d("brekz", "Bonzo Maxi met rund hondenvoer 15 kg", 35.99, "", "A"),
    d("brekz", "Bonzo Maxi met kip hondenvoer 15 kg", 35.99, "", "B"),
  ] },
  { merk: "bosch", merkNaam: "Bosch", titel: "Mixpakket met dezelfde EAN als één smaak blijft apart", deals: [
    d("zooplus", "2x15kg bosch Adult Zalm & Aardappel Hondenvoer", 104.99, "4015598013314", "A"),
    d("zooplus", "2x15kg bosch Adult Mix Pakketten Vis & Aardappel / Zalm & Aardappel Hondenvoer", 104.99, "4015598013314", "B"),
    d("brekz", "Bosch Adult met zalm & aardappel hondenvoer 2 x 15 kg", 104.95, "4015598013314", "A"),
  ] },
  { merk: "farm-food", merkNaam: "Farm Food", titel: "5 zakken en 1 zak blijven apart", deals: [
    d("brekz", "Farm Food Rawhide Dental Munchie Natural - 35 stuks 5 Zakken", 26.85, "8714857155036", "A"),
    d("brekz", "Farm Food Rawhide Dental Munchie Natural - 35 stuks 1 Zak", 5.65, "8714857155036", "B"),
  ] },
  { merk: "pedigree", merkNaam: "Pedigree", titel: "Dentastix 'vanaf 25 kg': 42 en 2 x 42 stuks apart", deals: [
    d("brekz", "Pedigree Dentastix Large hondensnack vanaf 25 kg 2 x 42 stuks", 42.65, "5998749145746", "A"),
    d("brekz", "Pedigree Dentastix Large hondensnack vanaf 25 kg 42 stuks", 21.75, "5998749145746", "B"),
  ] },
  { merk: "natural-trainer", merkNaam: "Natural Trainer", titel: "Zooplus-variant na het streepje telt", deals: [
    d("zooplus", "Natural Trainer Volwassen Medium/Maxi 6 x 400 g - 400 g Kip", 3.49, "", "A"),
    d("zooplus", "Natural Trainer Volwassen Medium/Maxi 6 x 400 g - 6 x 400 g Kip", 19.99, "", "B"),
  ] },
  { merk: "rinti", merkNaam: "Rinti", titel: "Mixpakketten met andere inhoud blijven apart, ook met zelfde EAN", deals: [
    d("zooplus", "Voordeelverpakking RINTI Kennerfleisch 24 x 400 g - Mix: Gevogeltehart, rund, lam, kalfsvlees", 52.49, "4000158910400", "A"),
    d("zooplus", "Voordeelverpakking RINTI Kennerfleisch 24 x 400 g - Mix kip, kalf", 53.49, "4000158910400", "B"),
  ] },
  { merk: "edgard-cooper", merkNaam: "Edgard & Cooper", titel: "Engelse smaaknamen: Strawberry/Mint = Munt & aardbei", deals: [
    d("zooplus", "Edgard & Cooper Doggy Dental Munt & aardbei voor middelgrote honden (10 - 25 kg, 7 sticks) Hondensnacks", 4.99, "5407007142194", "A"),
    d("huisdierenbazaar", "Edgard & Cooper Doggy Dental Strawberry/Mint 7 stuks Medium", 4.99, "", "A"),
    d("huisdierenbazaar", "Edgard & Cooper Doggy Dental Strawberry/Mint 7 stuks Large", 5.99, "", "B"),
  ] },
  { merk: "eukanuba", merkNaam: "Eukanuba", titel: "Zooplus zet hetzelfde product twee keer in de feed, één keer afgeprijsd", deals: [
    d("zooplus", "12kg Joint Mobility Eukanuba Veterinary Diets Hondenvoer", 39.58, "8710255129754", "A"),
    d("zooplus", "12kg Joint Mobility Eukanuba Veterinary Diets Hondenvoer", 49.99, "8710255129754", "A"),
    d("brekz", "Eukanuba Veterinary Diets Joint Mobility hondenvoer 12 kg", 52.25, "8710255129754", "A"),
  ] },
];

// DierenwinkelXL (alleenEan): één aanbieding voor meerdere maten, naam zonder gewicht
GEVALLEN.push(
  { merk: "royal-canin", merkNaam: "Royal Canin", titel: "alleenEan: zelfde EAN koppelt", deals: [
    { ...d("dierenwinkelxl", "Royal Canin - Medium Puppy 32", 31.99, "3182550708180", "A"), alleenEan: true },
    d("zooplus", "4 kg Medium Puppy Royal Canin Hondenvoer", 29.49, "3182550708180", "A"),
    d("brekz", "Royal Canin Medium Puppy hondenvoer 15 kg", 79.99, "3182550708197", "B"),
  ] },
  { merk: "royal-canin", merkNaam: "Royal Canin", titel: "alleenEan: zonder EAN niet koppelen, maat onbekend", deals: [
    { ...d("dierenwinkelxl", "Royal Canin - Maxi Ageing 8+", 26.99, "maxi ageing 8+ 15kg", "A"), alleenEan: true, onzeker: true },
    d("brekz", "Royal Canin Maxi Ageing 8+ hondenvoer 3 kg", 24.85, "3182550803106", "B"),
    d("brekz", "Royal Canin Maxi Ageing 8+ hondenvoer 15 kg", 69.99, "3182550803113", "C"),
  ] },
  { merk: "carnilove", merkNaam: "Carnilove", titel: "alleenEan: product dat alleen daar staat blijft", deals: [
    { ...d("dierenwinkelxl", "Carnilove - Pouch Kwartel met gele wortel", 3.95, "8595602529032", "A"), alleenEan: true, onzeker: false },
    d("zooplus", "12kg Carnilove Salmon & Turkey Large Breed Puppy", 69.99, "8595602508846", "B"),
  ] },
);

for (const geval of GEVALLEN) {
  const deals = geval.deals.map(x => ({ ...x, prijs: String(x.prijs), merk: geval.merk, merkNaam: geval.merkNaam }));
  koppelProducten(deals);
  let ok = true;
  for (let i = 0; i < deals.length; i++) for (let j = i + 1; j < deals.length; j++) {
    const moetSamen = deals[i].groep === deals[j].groep, isSamen = deals[i].product === deals[j].product;
    if (moetSamen !== isSamen) {
      ok = false;
      console.log(`     ${moetSamen ? "moet samen" : "moet apart"}: "${deals[i].naam}" / "${deals[j].naam}"`);
    }
  }
  for (const d of deals) if (d.onzeker !== undefined && !!d.onzekereMaat !== d.onzeker) {
    ok = false;
    console.log(`     ${d.onzeker ? "moet weg (maat onbekend)" : "moet blijven"}: "${d.naam}"`);
  }
  meld(ok, `koppeling: ${geval.titel}`);
}

// ── Feedfilter: listings die niet het genoemde voer zijn ──
const { isHondenvoer } = require("../lib/feeds");
for (const naam of [
  "Rocco Junior 6 x 400 g Hondenvoer Bestel ook snacks: Rocco Chings Kipfilet in Repen 250 g",
  "Almo Nature Adult Kip & Rijst Large Hondenvoer Bestel ook natvoer: 6 x 280 g Almo Nature HFC Kipfilet",
  "Wolf of Wilderness Junior 6 x 400 g Hondenvoer Om luchtdicht af te sluiten: universeel blikdeksel (400 g en 800 g)",
]) meld(!isHondenvoer(naam, ""), `feed: niet als hondenvoer: ${naam}`);
meld(isHondenvoer("Rocco Junior 6 x 400 g Hondenvoer", ""), "feed: gewoon voer blijft staan");

// ── Feed zonder categorie (Medpets, Awin): dier uit de winkellink en de omschrijving ──
{
  const { parseCSV } = require("../lib/feeds");
  const kop = "aw_deep_link,product_name,merchant_image_url,description,merchant_category,search_price,delivery_cost,merchant_deep_link,product_price_old,ean";
  const rij = (naam, omschrijving, slug, prijs, oud = prijs) =>
    `https://www.awin1.com/pclick.php?p=1,"${naam}",https://img/x.jpg,"${omschrijving}",,${prijs},4.95,https://www.medpets.nl/${slug}?sku=MP1,${oud},123`;
  const csv = [kop,
    rij("Royal Canin Indoor 27 - 2 kg", "Voor katten die binnen leven.", "royal-canin-indoor-27-kattenvoer", "31.95"),
    rij("Royal Canin FHN Sensory Taste In Gravy - 12 x 85 g", "Natvoer met een rijke smaak.", "royal-canin-fhn-sensory-taste-sauce", "16.95"),
    rij("Acana Pacifica Dog Regionals - 6 kg", "Droogvoer met vis uit de Stille Oceaan.", "acana-pacifica-dog-regionals", "64.95"),
    rij("Trixie Slow Feeding voerbak - RVS - 0,6 l", "Voerbak voor honden die te snel eten.", "trixie-slow-feeding-voerbak-hond", "14.95"),
    rij("Specific Adult All Breeds CXW - 6 x 300 g", "Natvoer voor volwassen honden.", "specific-adult-cxw", "21.95"),
    rij("Royal Canin Satiety Hond - 6 kg", "Dieetvoeding voor honden met overgewicht.", "royal-canin-satiety-hond", "49.15", "54.95"),
  ].join("\n");
  const deals = parseCSV(csv, { winkel: "medpets", naam: "Medpets", dierUitTekst: true, minKorting: 0 }, null, { onbekend: {} });
  const naam = n => deals.find(d => d.naam.startsWith(n));
  meld(!naam("Royal Canin Indoor 27"), "feed zonder categorie: kattenvoer volgens de winkellink valt af");
  meld(!naam("Royal Canin FHN"), "feed zonder categorie: 'Royal Canin' alleen is geen bewijs voor hondenvoer");
  meld(naam("Acana Pacifica")?.merk === "acana", "feed zonder categorie: hondenvoer zonder voedingswoord in de naam");
  meld(!naam("Trixie Slow"), "feed zonder categorie: voerbak is geen voer");
  meld(naam("Specific Adult")?.merk === "specific", "feed zonder categorie: Specific als merk vooraan de naam");
  meld(naam("Royal Canin Satiety")?.korting === 11, "feed: oude prijs uit product_price_old (Awin)");
  const { detectMerk } = require("../lib/feeds");
  meld(detectMerk("Eukanuba Breed Specific Boxer Hondenvoer - 12 kg").slug === "eukanuba", "merk: 'Specific' midden in de naam is geen merk");
  meld(detectMerk("BF®Petfood Meat Bars - Lam").slug === "bf-petfood", "merk: ®-teken in de merknaam");
  meld(detectMerk("Riverwood hondensnack Butchers Beef Lips 150 gram").slug === "riverwood", "merk: Riverwood Butchers is Riverwood, niet Butcher's");
  meld(detectMerk("Riverwood Butcher's Best - Hert & Everzwijn - 200 gr").slug === "riverwood", "merk: Riverwood Butcher's Best (even lange merknamen)");
}

// ── Feedlinks: TradeTracker-links via de (weggehaalde) pagina /dieren/ van Brekz ──
const { tradeTrackerLink } = require("../lib/feeds");
meld(tradeTrackerLink("https://www.brekz.nl/dieren/?tt=9620_1161548_511916_&r=https%3A%2F%2Fwww.brekz.nl%2Fbonzo-hondenvoer%2Fbonzo-maxi-hondenvoer.html")
  === "https://tc.tradetracker.net/?c=9620&m=1161548&a=511916&r=&u=https%3A%2F%2Fwww.brekz.nl%2Fbonzo-hondenvoer%2Fbonzo-maxi-hondenvoer.html",
  "feed: Brekz-link wordt een TradeTracker-kliklink");
meld(tradeTrackerLink("https://www.awin1.com/pclick.php?p=1&a=2&m=3") === "https://www.awin1.com/pclick.php?p=1&a=2&m=3",
  "feed: andere links blijven ongewijzigd");

// ── Antwoordsleutel (test/koppeling-goud.json) ──
// Ruim 3.000 echte aanbiedingen, per merk en verpakking beoordeeld door twee onafhankelijke beoordelaars.
// Eis: geen enkele verkeerde koppeling, en minstens 97% van de echte dubbelingen gevonden.
const goud = require("../test/koppeling-goud.json");
let tp = 0, fp = 0, fn = 0;
const fpLijst = [], fnLijst = [];
for (const [merk, { merkNaam, deals: lijst }] of Object.entries(goud.merken)) {
  const deals = lijst.map(x => ({ winkel: x.w, naam: x.n, prijs: x.p, ean: x.e || "", merk, merkNaam, bakken: x.b, groep: x.g }));
  koppelProducten(deals);
  const perBak = new Map();
  deals.forEach((d, i) => d.bakken.forEach(b => { if (!perBak.has(b)) perBak.set(b, []); perBak.get(b).push(i); }));
  const gezien = new Set();
  for (const leden of perBak.values()) {
    for (let x = 0; x < leden.length; x++) for (let y = x + 1; y < leden.length; y++) {
      const sleutel = `${Math.min(leden[x], leden[y])}|${Math.max(leden[x], leden[y])}`;
      if (gezien.has(sleutel)) continue;
      gezien.add(sleutel);
      const a = deals[leden[x]], b = deals[leden[y]];
      const moet = a.groep === b.groep, is = a.product === b.product;
      const tekst = `${a.winkel}: ${a.naam}  /  ${b.winkel}: ${b.naam}`;
      if (moet && is) tp++;
      else if (!moet && is) { fp++; fpLijst.push(tekst); }
      else if (moet && !is) { fn++; fnLijst.push(tekst); }
    }
  }
}
const herkenning = tp / (tp + fn);
meld(fp === 0, `antwoordsleutel: geen verkeerde koppelingen (${fp} gevonden)`);
fpLijst.slice(0, 10).forEach(t => console.log(`     ten onrechte samen: ${t}`));
meld(herkenning >= 0.97, `antwoordsleutel: ${tp} van ${tp + fn} dubbelingen gevonden (${(herkenning * 100).toFixed(1)}%, minimaal 97%)`);
if (herkenning < 0.97) fnLijst.slice(0, 15).forEach(t => console.log(`     gemist: ${t}`));

console.log(fouten ? `\n${fouten} fout(en)` : "\nAlles goed");
process.exit(fouten ? 1 : 0);
