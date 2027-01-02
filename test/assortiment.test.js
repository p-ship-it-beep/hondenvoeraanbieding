// Tests voor het assortiment en de koppeling: geen accessoires of supplementen, de juiste soort voer, en alleen
// hetzelfde product met hetzelfde gewicht of aantal vergelijken.
// Draaien: node --test test/

const test = require("node:test");
const assert = require("node:assert");
const { isGeenVoer, detectTextuur, parseCSV } = require("../lib/feeds");
const { koppelProducten } = require("../lib/producten");
const { controleerPrijzen } = require("../lib/prijscontrole");
const Vergelijk = require("../js/vergelijk");
const verzending = require("../config/verzending.json").winkels;

test("geen voer of snack: accessoires, verzorging en supplementen vallen af", () => {
  for (const naam of [
    "TIAKI interactieve traktatie dispenser ca.L18xB16xH20cm hond",
    "TIAKI 3 L - 1,3 KG droogvoer Voer- Waterdispenser",
    "Beeztees Voerautomaat Onni Wit 1,2 liter",
    "Trixie Voerton tot 25kg droogvoer Zwart",
    "Trixie tandpasta rund 100g voor honden",
    "Braaaf Zalmolie - 500 ml",
    "500 g Grau Groenlipmosselpoeder aanvullend voer voor honden",
    "30g Fortiflora Canine Probiotic Purina Pro Plan Hondenvoer",
    "Brit Vitamins Calm - 150 g",
    "Royal Canin Supplement Joint & Ageing 240 gr",
    "Smoothiedog - Lickball",
    "TIAKI Siliconen snackzak 12x10,6x4,6cm hond",
    "TIAKI Treat Hip Bag Allrounder, verstelbare heupomtrek 90-130cm hond",
    "-  Ø 20 x H 24 cm - Trixie Dog Activity Memory Trainer 3.0",
  ]) assert.strictEqual(isGeenVoer(naam), true, naam);
});

test("voer en snacks blijven staan, ook met een twijfelwoord in de naam", () => {
  for (const naam of [
    "Farm Food HE met Schotse Zalmolie hondenvoer 15 kg",
    "4kg Supreme Sensible Nieuw-Zeeland Lam & Groenlipmossel Happy Dog Hondenvoer",
    "12kg Original Rund, Tuingroenten en Vitaminen Beneful Hondenvoer",
    "12 kg Wolf of Wilderness + Nomad Tales deken voor een speciale prijs! - Blue River - Zalm",
    "Whimzees Tandenborstel L 6 stuks",
    "300g Vitakraft Lekkere Kauwtabletten Kip S Hondensnacks",
    "BF Petfood Schapenvet Bonbons Zalm 40 stuks",
  ]) assert.strictEqual(isGeenVoer(naam), false, naam);
});

test("soort voer: Royal Canin Dental Hond 13 kg is droogvoer, geen snack", () => {
  assert.strictEqual(detectTextuur("Royal Canin Dental Hond - 13 kg"), "droogvoer");
  assert.strictEqual(detectTextuur("13kg Dental Royal Canin Veterinary Hondenvoer"), "droogvoer");
  assert.strictEqual(detectTextuur("Hill's Prescription Diet T/D Dental Care hondenvoer met kip 2 x 4 kg"), "droogvoer");
  assert.strictEqual(detectTextuur("56 Stuks Voor Grote Honden (>25kg) Pedigree Dentastix"), "snacks");
  assert.strictEqual(detectTextuur("Brit Dental Stick Immuno met probiotica & kaneel 251g (7st)"), "snacks");
  assert.strictEqual(detectTextuur("Pedigree Jumbone Medium Rund & Gevogelte 200 gr"), "snacks");
  assert.strictEqual(detectTextuur("Whimzees Tandenborstel L 6 stuks"), "snacks");
});

test("soort voer: natvoer herkennen, ook zonder het woord natvoer", () => {
  assert.strictEqual(detectTextuur("Almo Nature HFC Hondenvoer Nat Rund & Bonen 85 gr"), "natvoer"); // "bonen" is geen "bone"
  assert.strictEqual(detectTextuur("Cesar Alu Kalkoen - Lam - Sperziebonen 150 gr"), "natvoer");
  assert.strictEqual(detectTextuur("animonda Integra Protect Intestinal Schaaltje 12 x 150 g Hondenvoer - Kalkoen"), "natvoer");
  assert.strictEqual(detectTextuur("Taste of the Wild - Wetlands Canine Hondenvoer - 12 x 390 g"), "natvoer");
  assert.strictEqual(detectTextuur("12,7kg Taste of the Wild - Ancient Wetlands droogvoer voor honden"), "droogvoer");
});

test("Royal Canin Mini Puppy 4 kg: DierenwinkelXL zonder gewicht telt niet mee", () => {
  const nu = Date.parse("2027-01-02T12:00:00Z");
  const t = new Date(nu - 3600e3).toISOString();
  const deals = [
    { winkel: "zooplus", winkelnaam: "Zooplus", naam: "4 kg Mini Puppy Royal Canin Hondenvoer", prijs: "23.99", merk: "royal-canin", textuur: "droogvoer", product: "royal-canin-mini-puppy-4-kg" },
    { winkel: "medpets", winkelnaam: "Medpets", naam: "Royal Canin Mini Puppy - 4 kg", prijs: "30.30", merk: "royal-canin", textuur: "droogvoer", product: "royal-canin-mini-puppy-4-kg" },
    { winkel: "dierenwinkelxl", winkelnaam: "DierenwinkelXL", naam: "Royal Canin - Mini Puppy", prijs: "33.90", merk: "royal-canin", textuur: "droogvoer", product: "royal-canin-mini-puppy-4-kg" },
  ];
  controleerPrijzen(deals);
  assert.strictEqual(deals[2].maatOnbekend, true);
  assert.strictEqual(deals[2].gram, null, "geen gewicht, dus geen kiloprijs");
  assert.strictEqual(deals[0].maatOnbekend, false);
  const winkelTijden = { zooplus: t, medpets: t, dierenwinkelxl: t };
  const { rijen, beste, zeker } = Vergelijk.rangschik(deals, { nu, winkelTijden, verzending });
  assert.strictEqual(beste.deal.winkel, "zooplus");
  assert.strictEqual(zeker, true);
  const dxl = rijen.find(r => r.deal.winkel === "dierenwinkelxl");
  assert.strictEqual(dxl.groep, 3);
  assert.strictEqual(rijen[rijen.length - 1], dxl, "niet vergeleken staat achteraan");
});

test("multipack 2 x 8 kg is een ander product dan 8 kg en 16 kg", () => {
  const kop = "aw_deep_link,product_name,brand_name,search_price,rrp_price,merchant_image_url,category_name,ean,delivery_cost";
  const regel = (id, naam, prijs) => `https://example.com/${id},${naam},Royal Canin,${prijs},,https://example.com/${id}.jpg,Hondenvoer,,`;
  const csv = [kop,
    regel("a", "Royal Canin Mini Adult hondenvoer 8 kg", "52.99"),
    regel("b", "Royal Canin Mini Adult hondenvoer 2 x 8 kg", "99.99"),
    regel("c", "Royal Canin Mini Adult hondenvoer 16 kg", "95.99"),
  ].join("\n");
  const zp = parseCSV(csv, { winkel: "zooplus", naam: "Zooplus", minKorting: 0 }, null, { onbekend: {} });
  const bz = parseCSV(csv.replace(/example\.com/g, "example.org"), { winkel: "brekz", naam: "Brekz", minKorting: 0 }, null, { onbekend: {} });
  const deals = [...zp, ...bz];
  assert.strictEqual(deals.length, 6);
  koppelProducten(deals);
  controleerPrijzen(deals);
  const productVan = naam => new Set(deals.filter(d => d.naam === naam).map(d => d.product));
  const p8 = productVan("Royal Canin Mini Adult hondenvoer 8 kg"), p2x8 = productVan("Royal Canin Mini Adult hondenvoer 2 x 8 kg"), p16 = productVan("Royal Canin Mini Adult hondenvoer 16 kg");
  assert.strictEqual(p8.size, 1); assert.strictEqual(p2x8.size, 1); assert.strictEqual(p16.size, 1);
  assert.strictEqual(new Set([...p8, ...p2x8, ...p16]).size, 3, "drie verschillende producten");
  const mp = deals.find(d => d.naam.includes("2 x 8 kg"));
  assert.strictEqual(mp.gram, 16000, "kiloprijs over het hele multipack");
});
