// Tests voor de echte updatetijd: per winkel de laatste geslaagde feed, "Dagelijks bijgewerkt" alleen als dat
// klopt, en prijzen ouder dan 48 uur tellen niet mee voor "Beste prijs".
// Draaien: node --test test/

const test = require("node:test");
const assert = require("node:assert");
const { isDagelijks, winkelStatus, maakStatus } = require("../lib/status");
const Vergelijk = require("../js/vergelijk");
const config = require("../config/prijscontrole.json");
const verzending = require("../config/verzending.json").winkels;

const UUR = 3600e3;
const NU = Date.parse("2027-01-02T05:02:00Z");
const iso = t => new Date(t).toISOString();
// Elke ochtend om 05:01 UTC een build, n dagen terug
const dagelijkseBuilds = n => Array.from({ length: n }, (_, i) => iso(NU - 60e3 - i * 24 * UUR));

test("48 uur in js/vergelijk.js is gelijk aan de config", () => {
  assert.strictEqual(Vergelijk.MAX_LEEFTIJD_UUR, config.actualiteit.maxLeeftijdUur);
});

test("dagelijks: 8 builds op 8 dagen na elkaar", () => {
  assert.strictEqual(isDagelijks(dagelijkseBuilds(8), NU), true);
});

test("niet dagelijks: te weinig geschiedenis (eerste build na livegang)", () => {
  assert.strictEqual(isDagelijks([iso(NU)], NU), false);
  assert.strictEqual(isDagelijks(dagelijkseBuilds(3), NU), false);
});

test("niet dagelijks: een dag overgeslagen (zoals toen de Netlify-credits op waren)", () => {
  const builds = dagelijkseBuilds(9).filter((_, i) => i !== 4);
  assert.strictEqual(isDagelijks(builds, NU), false);
});

test("niet dagelijks: laatste build te lang geleden", () => {
  const builds = dagelijkseBuilds(10).slice(2);
  assert.strictEqual(isDagelijks(builds, NU), false);
});

test("mislukte feed krijgt geen nieuwe datum", () => {
  const vorige = { winkels: { brekz: { laatsteSucces: "2026-12-31T05:01:00Z" } } };
  const feeds = [
    { slug: "zooplus", winkel: "Zooplus", url: "ingesteld", geslaagd: true, tijd: iso(NU), deals: 7702 },
    { slug: "brekz", winkel: "Brekz", url: "ingesteld", geslaagd: false, status: 500, deals: 0 },
    { slug: "bol", winkel: "Bol.com", url: "ontbreekt", geslaagd: false, deals: 0 },
  ];
  const w = winkelStatus(feeds, vorige, NU);
  assert.strictEqual(w.zooplus.status, "ok");
  assert.strictEqual(w.zooplus.laatsteSucces, iso(NU));
  assert.strictEqual(w.brekz.status, "mislukt");
  assert.strictEqual(w.brekz.laatsteSucces, "2026-12-31T05:01:00Z");
  assert.match(w.brekz.fout, /500/);
  assert.ok(!("bol" in w), "winkel zonder feed hoort niet in de status");
});

test("mislukte feed: de site is die dag niet 'dagelijks bijgewerkt'", () => {
  const vorige = { builds: dagelijkseBuilds(8).slice(1), winkels: { brekz: { laatsteSucces: iso(NU - 24 * UUR) } } };
  const goed = [{ slug: "zooplus", winkel: "Zooplus", url: "ingesteld", geslaagd: true, tijd: iso(NU), deals: 1 }];
  assert.strictEqual(maakStatus(goed, vorige, NU).dagelijks, true);
  const fout = [...goed, { slug: "brekz", winkel: "Brekz", url: "ingesteld", geslaagd: false, deals: 0 }];
  assert.strictEqual(maakStatus(fout, vorige, NU).dagelijks, false);
});

test("updatetekst: 'Dagelijks bijgewerkt' alleen als het klopt, anders de datum", () => {
  const bijgewerkt = iso(NU);
  assert.strictEqual(Vergelijk.updateTekst({ bijgewerkt, dagelijks: true }, NU + UUR), "Dagelijks bijgewerkt");
  assert.match(Vergelijk.updateTekst({ bijgewerkt, dagelijks: false }, NU + UUR), /^Prijzen van 2 jan\.? 2027/);
  // De builds zijn gestopt: de pagina toont na een dag vanzelf de datum, na 48 uur met een waarschuwing
  assert.match(Vergelijk.updateTekst({ bijgewerkt, dagelijks: true }, NU + 30 * UUR), /^Prijzen van/);
  assert.match(Vergelijk.updateTekst({ bijgewerkt, dagelijks: true }, NU + 50 * UUR), /ouder dan 48 uur/);
});

test("prijs ouder dan 48 uur telt niet mee voor Beste prijs", () => {
  const winkelTijden = { zooplus: iso(NU - 2 * UUR), huisdierenbazaar: iso(NU - 2 * UUR) };
  const deals = [
    { winkel: "huisdierenbazaar", winkelnaam: "Huisdierenbazaar", prijs: 19.99, bijgewerkt: iso(NU - 60 * UUR) },
    { winkel: "zooplus", winkelnaam: "Zooplus", prijs: 23.99 },
  ];
  const { rijen, beste } = Vergelijk.rangschik(deals, { nu: NU, winkelTijden, verzending });
  assert.strictEqual(beste.deal.winkel, "zooplus");
  assert.deepStrictEqual(rijen.map(r => r.deal.winkel), ["zooplus", "huisdierenbazaar"]);
  assert.strictEqual(rijen[1].oud, true);
});

test("alle prijzen te oud: geen Beste prijs", () => {
  const deals = [{ winkel: "brekz", winkelnaam: "Brekz", prijs: 10 }];
  const { beste } = Vergelijk.rangschik(deals, { nu: NU, winkelTijden: { brekz: iso(NU - 72 * UUR) }, verzending });
  assert.strictEqual(beste, null);
});

test("verdachte prijs telt niet mee voor Beste prijs", () => {
  const t = { zooplus: iso(NU), brekz: iso(NU) };
  const deals = [
    { winkel: "zooplus", winkelnaam: "Zooplus", prijs: 7.9, prijsVerdacht: true },
    { winkel: "brekz", winkelnaam: "Brekz", prijs: 19.5 },
  ];
  assert.strictEqual(Vergelijk.rangschik(deals, { nu: NU, winkelTijden: t, verzending }).beste.deal.winkel, "brekz");
});
