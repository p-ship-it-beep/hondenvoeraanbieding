// Tests voor de prijscontrole (lib/prijscontrole.js). Draaien: node --test test/
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { controleerPrijzen } = require("../lib/prijscontrole");
const { parseCSV } = require("../lib/feeds");
const { koppelProducten } = require("../lib/producten");
const { gewichtGram } = require("../lib/verpakking");

const deal = (extra) => ({
  winkel: "zooplus", winkelnaam: "Zooplus", merk: "green-petfood", merkNaam: "Green Petfood", textuur: "droogvoer",
  korting: 0, prijsOud: null, besparing: null, ...extra,
});

test("Green Petfood 13 kg: van-prijs €1062,49 bij €62,49 (-94%) valt weg, de prijs blijft", () => {
  const d = deal({ naam: "Green Petfood InsectDog Hypoallergeen 13 kg", prijs: "62.49", prijsOud: "1062.49", korting: 94, besparing: "1000.00", product: "green-petfood-insectdog-hypoallergeen-13-kg" });
  const log = controleerPrijzen([d]);
  assert.equal(d.prijsOud, null);
  assert.equal(d.korting, 0);
  assert.equal(d.besparing, null);
  assert.equal(d.prijs, "62.49");
  assert.equal(d.prijsVerdacht, undefined, "de huidige prijs zelf is niet verdacht");
  assert.equal(log.length, 1);
  assert.equal(log[0].soort, "van-prijs");
  assert.equal(log[0].prijsOud, 1062.49);
  assert.match(log[0].reden, /korting van 94% is hoger dan 75%/);
});

test("Green Petfood uit een Zooplus-feedregel: van de feed tot de controle", () => {
  const csv = [
    "aw_deep_link,product_name,brand_name,search_price,rrp_price,merchant_image_url,category_name,ean,delivery_cost",
    "https://example.com/gp13,13kg Green Petfood InsectDog Hypoallergeen droog hondenvoer,Green Petfood,62.49,1062.49,https://example.com/a.jpg,Hondenvoer,4260000000001,0",
    "https://example.com/gp10,10kg Green Petfood VeggieDog met rode linzen droog hondenvoer,Green Petfood,49.49,,https://example.com/b.jpg,Hondenvoer,4260000000002,0",
  ].join("\n");
  const deals = parseCSV(csv, { winkel: "zooplus", naam: "Zooplus", minKorting: 0 }, null, { onbekend: {} });
  assert.equal(deals.length, 2);
  const gp = deals.find(d => /InsectDog/.test(d.naam));
  assert.equal(gp.prijsOud, "1062.49", "de feed levert de foute van-prijs echt zo aan");
  assert.equal(gp.korting, 94);
  koppelProducten(deals);
  const log = controleerPrijzen(deals);
  assert.equal(gp.prijsOud, null);
  assert.equal(gp.korting, 0);
  assert.equal(log.filter(l => l.soort === "van-prijs").length, 1);
});

test("een gewone korting blijft staan", () => {
  const d = deal({ naam: "Green Petfood Sensitive 10 kg", prijs: "45.00", prijsOud: "50.00", korting: 10, product: "gp-sens-10" });
  const log = controleerPrijzen([d]);
  assert.equal(d.prijsOud, "50.00");
  assert.equal(d.korting, 10);
  assert.equal(log.length, 0);
});

test("van-prijs die geen getal is of niet hoger dan de prijs valt weg", () => {
  const a = deal({ naam: "Green Petfood A 10 kg", prijs: "45.00", prijsOud: "abc", korting: 0, product: "a" });
  const b = deal({ naam: "Green Petfood B 10 kg", prijs: "45.00", prijsOud: "40.00", korting: 0, product: "b" });
  const log = controleerPrijzen([a, b]);
  assert.equal(a.prijsOud, null);
  assert.equal(b.prijsOud, null);
  assert.equal(log.length, 2);
  assert.match(log[0].reden, /geen geldig getal/);
  assert.match(log[1].reden, /niet hoger dan de prijs/);
});

test("van-prijs veel hoger dan wat andere winkels nu vragen valt weg", () => {
  const p = "royal-canin-mini-adult-800-g";
  const petgamma = deal({ winkel: "petgamma", merk: "royal-canin", naam: "Royal Canin Mini Adult 800 gr", prijs: "7.09", prijsOud: "13.45", korting: 47, product: p });
  const brekz = deal({ winkel: "brekz", merk: "royal-canin", naam: "Royal Canin Mini Adult hondenvoer 800 g", prijs: "8.50", product: p });
  const log = controleerPrijzen([petgamma, brekz]);
  assert.equal(petgamma.prijsOud, null);
  assert.match(log[0].reden, /meer dan 1.5 keer de hoogste prijs bij andere winkels/);
});

test("een prijs ver onder die van andere winkels voor hetzelfde product is verdacht", () => {
  const p = "royal-canin-mini-puppy-2-kg";
  const lijst = [
    deal({ winkel: "zooplus", merk: "royal-canin", naam: "2kg Mini Puppy Royal Canin Hondenvoer", prijs: "7.90", product: p }),
    deal({ winkel: "brekz", merk: "royal-canin", naam: "Royal Canin Mini Puppy hondenvoer 2 kg", prijs: "18.79", product: p }),
    deal({ winkel: "medpets", merk: "royal-canin", naam: "Royal Canin Mini Puppy - 2 kg", prijs: "19.10", product: p }),
  ];
  const log = controleerPrijzen(lijst);
  assert.match(lijst[0].prijsVerdacht, /minder dan 50% van de mediaan/);
  assert.equal(lijst[1].prijsVerdacht, undefined);
  assert.equal(log.filter(l => l.soort === "huidige prijs").length, 1);
});

test("prijs onder de ondergrens is verdacht, en dan valt ook de van-prijs weg", () => {
  const d = deal({ naam: "Purizon Snack Rund & Kip - 5 g", textuur: "snacks", prijs: "0.29", prijsOud: "0.59", korting: 51, product: "x" });
  controleerPrijzen([d]);
  assert.match(d.prijsVerdacht, /lager dan de ondergrens/);
  assert.equal(d.prijsOud, null);
});

test("Happy Dog Puur 400 g: van-prijs €20,94 bij €5,99 heeft een onmogelijke kiloprijs", () => {
  const lijst = [deal({ merk: "happy-dog", naam: "Happy Dog Puur 1 x 400 g - Kalkoen Puur", prijs: "5.99", prijsOud: "20.94", korting: 71, product: "hd-puur" })];
  // Andere Happy Dog-producten voor de mediane kiloprijs (rond €6,50 per kg)
  for (let i = 0; i < 9; i++) lijst.push(deal({ merk: "happy-dog", naam: `Happy Dog Supreme ${i} 4 kg`, prijs: String(24 + i), product: `hd-${i}` }));
  const log = controleerPrijzen(lijst);
  assert.equal(lijst[0].prijsOud, null);
  assert.match(log.find(l => l.soort === "van-prijs").reden, /kiloprijs van de van-prijs/);
});

test("kiloprijs die niet kan (gewicht in de naam klopt niet): geen kiloprijs, wel gelogd", () => {
  const lijst = [deal({ merk: "briantos", naam: "14g Briantos Essentials Adult met gevogelte droog hondenvoer", prijs: "18.99", product: "b14" })];
  for (let i = 0; i < 9; i++) lijst.push(deal({ merk: "briantos", naam: `Briantos Adult ${i} 12 kg`, prijs: String(36 + i), product: `b-${i}` }));
  const log = controleerPrijzen(lijst);
  assert.match(lijst[0].kiloprijsVerdacht, /meer dan 10 keer de mediaan/);
  assert.equal(log.filter(l => l.soort === "kiloprijs").length, 1);
});

test("gewicht uit de naam, ook bij multipacks", () => {
  assert.equal(gewichtGram("Green Petfood met rode linzen - Dubbelpak: 2 x 10 kg"), 20000);
  assert.equal(gewichtGram("Royal Canin Maxi Adult 2 x 8 kg"), 16000);
  assert.equal(gewichtGram("4x Bonzo Reepjes in Saus 12x85 gr"), 4080);
  assert.equal(gewichtGram("Voordeelpak: 2x,10kg Wellness Core Dog Large Original"), 20000);
  assert.equal(gewichtGram("Braaaf Hondensnack Roll Sticks Chicken 12 cm 30 stuks 300 gr"), 300);
  assert.equal(gewichtGram("10x Edgard & Cooper Adult Strips Kalkoen - Kip 75 gr"), 750);
  assert.equal(gewichtGram("Pedigree Dentastix Medium 4 x 7 stuks"), null);
  assert.equal(gewichtGram("BF Petfood Zalmolie 500 ml"), null);
  assert.equal(gewichtGram("Royal Canin - Mini Puppy"), null);
});
