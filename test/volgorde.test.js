// Tests voor een neutrale volgorde: commissie, netwerk en de volgorde van de feeds mogen de volgorde, de
// keuze van de topdeals en de beste prijs niet veranderen. Bij een gelijke prijs beslist een vaste regel.
// Draaien: node --test test/

const test = require("node:test");
const assert = require("node:assert");
const Vergelijk = require("../js/vergelijk");
const { kiesTopDeals } = require("../lib/topdeals");
const verzending = require("../config/verzending.json").winkels;

const NU = Date.parse("2027-01-02T12:00:00Z");
const vers = new Date(NU - 3600e3).toISOString();
const winkelTijden = Object.fromEntries(Object.keys(verzending).map(w => [w, vers]));
const regels = { nu: NU, winkelTijden, verzending };

const naamVan = slug => verzending[slug].naam;
const aanbod = (winkel, prijs, extra = {}) => ({ winkel, winkelnaam: naamVan(winkel), prijs, gram: 4000, ...extra });
// Zelfde aanbiedingen, andere commissie en ander netwerk
const metCommissie = (lijst, f) => lijst.map((d, i) => ({ ...d, commissie: f(i), netwerk: ["awin", "tradetracker", "daisycon"][i % 3] }));
const schud = lijst => [...lijst].reverse();

test("andere commissie, zelfde volgorde op de productpagina", () => {
  const basis = [aanbod("zooplus", 23.99), aanbod("brekz", 24.49), aanbod("plein", 24.99), aanbod("medpets", 30.3), aanbod("petgamma", 30.89)];
  const volgorde = l => Vergelijk.rangschik(l, regels).rijen.map(r => r.deal.winkel);
  const verwacht = volgorde(basis);
  assert.deepStrictEqual(volgorde(metCommissie(basis, i => i * 5)), verwacht);
  assert.deepStrictEqual(volgorde(metCommissie(basis, i => 50 - i * 10)), verwacht);
  assert.deepStrictEqual(volgorde(schud(metCommissie(basis, () => 99))), verwacht);
});

test("gelijk totaal: vaste regel (productprijs, dan winkelnaam op alfabet), niet de feedvolgorde", () => {
  // Plein 30,00 + 3,90 = 33,90 en Zooplus 33,90 gratis: gelijk totaal, de lagere productprijs gaat voor
  const l = [aanbod("zooplus", 33.9), aanbod("plein", 30.0)];
  assert.deepStrictEqual(Vergelijk.rangschik(l, regels).rijen.map(r => r.deal.winkel), ["plein", "zooplus"]);
  // €75: bij alle drie gratis verzending, dus precies hetzelfde totaal
  const gelijk = [aanbod("zooplus", 75), aanbod("petgamma", 75), aanbod("brekz", 75)];
  const v1 = Vergelijk.rangschik(gelijk, regels).rijen.map(r => r.deal.winkelnaam);
  const v2 = Vergelijk.rangschik(schud(gelijk), regels).rijen.map(r => r.deal.winkelnaam);
  assert.deepStrictEqual(v1, ["Brekz", "Petgamma", "Zooplus"]);
  assert.deepStrictEqual(v2, v1);
});

// Een paar producten met korting bij verschillende winkels
function voorbeeldDeals() {
  const p = (product, merk, winkel, prijs, prijsOud, extra = {}) => ({
    product, productNaam: product, naam: product, merk, winkel, winkelnaam: naamVan(winkel), prijs, prijsOud,
    korting: Math.round((1 - prijs / prijsOud) * 100), afbeelding: "https://img/x.jpg", gram: 4000, ...extra,
  });
  return [
    p("a-4kg", "royal-canin", "zooplus", 23.99, 29.99),
    p("a-4kg", "royal-canin", "brekz", 32.29, 35.0),
    p("b-12kg", "hills", "petgamma", 40.0, 75.0),       // 47%
    p("c-12kg", "acana", "zooplus", 50.0, 94.0),        // 47%, zelfde korting, hoger bedrag
    p("d-2kg", "josera", "plein", 12.0, 30.0),          // 60%, maar bij Zooplus goedkoper
    p("d-2kg", "josera", "zooplus", 10.0, 0, { korting: 0, prijsOud: null }),
    p("e-1kg", "brit", "medpets", 18.0, 30.0, { prijsVerdacht: true }),
  ];
}

test("andere commissie en andere feedvolgorde, zelfde topdeals", () => {
  const basis = voorbeeldDeals();
  const kies = l => kiesTopDeals(l, regels).map(d => `${d.product}@${d.winkel}`);
  const verwacht = kies(basis);
  assert.deepStrictEqual(kies(metCommissie(basis, i => i * 3)), verwacht);
  assert.deepStrictEqual(kies(metCommissie(schud(basis), i => 100 - i)), verwacht);
});

test("topdeals: alleen als het ook de laagste prijs is, gelijke korting op bedrag", () => {
  const top = kiesTopDeals(voorbeeldDeals(), regels).map(d => `${d.product}@${d.winkel}`);
  // d-2kg bij Plein (-60%) valt af: Zooplus is goedkoper. e-1kg valt af: verdachte prijs.
  // b en c hebben allebei 47%: het laagste bedrag eerst (Petgamma €40 vóór Zooplus €50).
  assert.deepStrictEqual(top, ["b-12kg@petgamma", "c-12kg@zooplus", "a-4kg@zooplus"]);
});
