// Tests voor prijs inclusief verzending: verzendkosten per winkel (config/verzending.json), sorteren op het
// totaal, "Beste prijs inclusief verzending" alleen als het klopt, en de kiloprijs op één vaste basis.
// Draaien: node --test test/

const test = require("node:test");
const assert = require("node:assert");
const Vergelijk = require("../js/vergelijk");
const config = require("../config/verzending.json");
const { FEEDS } = require("../lib/feeds");

const verzending = config.winkels;
const NU = Date.parse("2027-01-02T12:00:00Z");
const vers = new Date(NU - 3600e3).toISOString();
const winkelTijden = Object.fromEntries(Object.keys(verzending).concat("onbekend").map(w => [w, vers]));
const rangschik = deals => Vergelijk.rangschik(deals, { nu: NU, winkelTijden, verzending });
const aanbod = (winkel, prijs, extra) => ({ winkel, winkelnaam: (verzending[winkel] || {}).naam || winkel, prijs, gram: 4000, ...extra });
const kosten = (winkel, prijs, extra) => Vergelijk.verzendkosten(aanbod(winkel, prijs, extra), verzending);

test("elke winkel in de config heeft tarief, drempel, bron en controledatum", () => {
  const feedWinkels = new Set(FEEDS.map(f => f.winkel));
  for (const [slug, w] of Object.entries(verzending)) {
    assert.ok(feedWinkels.has(slug), `${slug} staat niet in lib/feeds.js`);
    assert.match(w.bron, /^https:\/\//, `${slug}: bron`);
    assert.match(w.gecontroleerd, /^\d{4}-\d{2}-\d{2}$/, `${slug}: gecontroleerd`);
    assert.ok(Array.isArray(w.schijven) && w.schijven.length, `${slug}: schijven`);
    for (const s of w.schijven) assert.ok(typeof s.vanaf === "number" && typeof s.kosten === "number", `${slug}: schijf`);
    assert.ok(typeof w.gratisVanaf === "number", `${slug}: gratisVanaf`);
    assert.ok(w.tarief && w.gratisTekst && Array.isArray(w.uitzonderingen), `${slug}: tekst en uitzonderingen`);
  }
});

test("Royal Canin Mini Puppy 4 kg: €23,99 bij Zooplus wordt €26,98 inclusief verzending", () => {
  const { rijen, beste, zeker } = rangschik([
    aanbod("zooplus", 23.99),
    aanbod("brekz", 23.49),     // lagere productprijs, maar €4,99 verzending
    aanbod("plein", 24.49),
  ]);
  assert.strictEqual(rijen[0].deal.winkel, "zooplus");
  assert.strictEqual(rijen[0].verzending.kosten, 2.99);
  assert.strictEqual(rijen[0].totaal, 26.98);
  assert.deepStrictEqual(rijen.map(r => [r.deal.winkel, r.totaal]), [["zooplus", 26.98], ["plein", 28.39], ["brekz", 28.48]]);
  assert.strictEqual(beste.deal.winkel, "zooplus");
  assert.strictEqual(zeker, true);
});

test("sorteren op het totaal, niet op de productprijs", () => {
  const { rijen } = rangschik([aanbod("zooplus", 17.99), aanbod("plein", 19.0)]);
  // Zooplus 17,99 + 4,99 = 22,98; Plein 19,00 + 3,90 = 22,90
  assert.deepStrictEqual(rijen.map(r => r.deal.winkel), ["plein", "zooplus"]);
});

test("drempels voor gratis verzending", () => {
  assert.strictEqual(kosten("zooplus", 29.0).kosten, 2.99);
  assert.strictEqual(kosten("zooplus", 29.01).kosten, 0);
  assert.strictEqual(kosten("zooplus", 18.99).kosten, 4.99);
  assert.strictEqual(kosten("brekz", 39.89).kosten, 4.99);
  assert.strictEqual(kosten("brekz", 39.9).kosten, 0);
  assert.strictEqual(kosten("medpets", 68.99).kosten, 4.95);
  assert.strictEqual(kosten("medpets", 69).kosten, 0);
  assert.strictEqual(kosten("petgamma", 49.99).kosten, 4.95);
  assert.strictEqual(kosten("plein", 14.99).kosten, 6.95);
  assert.strictEqual(kosten("plein", 35).kosten, 0);
  assert.strictEqual(kosten("dierenwinkelxl", 38.99).kosten, 4.95);
  assert.strictEqual(kosten("joybuy", 28.99).kosten, 3.99);
  assert.strictEqual(kosten("huisdierenbazaar", 49.0).kosten, 3.95);
  assert.strictEqual(kosten("huisdierenbazaar", 49.0).maximaal, true);
  assert.strictEqual(kosten("huisdierenbazaar", 49.01).kosten, 0);
});

test("onder de eerste schijf, onder het minimum of te zwaar: geen totaal", () => {
  assert.strictEqual(kosten("zooplus", 8.99).status, "onbekend");
  assert.strictEqual(kosten("zooplus", 45, { gram: 40000 }).status, "onbekend");
  assert.strictEqual(kosten("brekz", 14.99).status, "minimum");
  assert.strictEqual(kosten("medpets", 14.94).status, "minimum");
  assert.strictEqual(kosten("petgamma", 12).status, "minimum");
  assert.strictEqual(kosten("onbekend", 20).status, "onbekend");
});

test("verzendkosten onbekend: geen 'Beste prijs inclusief verzending' als die winkel goedkoper kan zijn", () => {
  const { rijen, beste, zeker } = rangschik([aanbod("zooplus", 23.99), aanbod("onbekend", 21.5)]);
  assert.strictEqual(beste.deal.winkel, "zooplus");
  assert.strictEqual(zeker, false);
  assert.strictEqual(rijen[1].deal.winkel, "onbekend");
  assert.strictEqual(rijen[1].totaal, null);
});

test("verzendkosten onbekend, maar de productprijs alleen is al hoger: de beste prijs staat vast", () => {
  const { beste, zeker } = rangschik([aanbod("zooplus", 23.99), aanbod("brekz", 24.99), aanbod("onbekend", 27.5)]);
  assert.strictEqual(beste.deal.winkel, "zooplus");
  assert.strictEqual(zeker, true);
});

test("één winkel: niets te vergelijken, dus geen 'Beste prijs'", () => {
  const { beste, zeker } = rangschik([aanbod("zooplus", 23.99)]);
  assert.strictEqual(beste.deal.winkel, "zooplus");
  assert.strictEqual(zeker, false);
});

test("kiloprijs op de productprijs, zonder verzending, en alleen met bevestigd gewicht", () => {
  const { rijen } = rangschik([aanbod("zooplus", 23.99), aanbod("plein", 24.49, { gram: undefined })]);
  const zp = rijen.find(r => r.deal.winkel === "zooplus");
  assert.strictEqual(Math.round(zp.kiloprijs * 100) / 100, 6.0);
  assert.strictEqual(rijen.find(r => r.deal.winkel === "plein").kiloprijs, null);
  assert.strictEqual(Vergelijk.kiloprijs({ prijs: 5, gram: 14, kiloprijsVerdacht: true }), null);
});
