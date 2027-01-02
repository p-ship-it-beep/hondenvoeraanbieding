// Keuze van de aanbiedingen voor "Hoogste kortingen" op de voorpagina. Vaste regels, zonder commissie,
// netwerk of winkel: die gegevens worden hier niet gelezen. De volgorde van de feeds speelt ook geen rol.
//
// Een aanbieding komt alleen in aanmerking als:
//   - de winkel een van-prijs opgeeft die de prijscontrole heeft doorstaan (korting > 0),
//   - de prijs niet verdacht is en niet ouder dan 48 uur,
//   - er een productfoto is,
//   - het voor dat product ook de laagste prijs is, inclusief verzending voor zover bekend
//     (dezelfde regels als de productpagina, js/vergelijk.js). Anders zou een "korting" bovenaan staan terwijl
//     een andere winkel goedkoper is.
// Volgorde: hoogste korting, dan laagste prijs (totaal als de verzending bekend is), dan productnaam en
// winkelnaam op alfabet. Maximaal perMerk per merk en max in totaal.

const Vergelijk = require("../js/vergelijk");

const opNaam = (a, b) => String(a || "").localeCompare(String(b || ""), "nl");

function kiesTopDeals(deals, opties = {}) {
  const { nu = Date.now(), winkelTijden = {}, bijgewerkt = null, verzending = {}, max = 8, perMerk = 2 } = opties;
  const regels = { nu, winkelTijden, bijgewerkt, verzending };

  // Per product de volgorde van de productpagina; alleen de eerste kan een topdeal zijn
  const perProduct = new Map();
  for (const d of deals) {
    if (d.alleenAmazon) continue;
    const sleutel = d.product || `${d.winkel}|${d.naam}`;
    if (!perProduct.has(sleutel)) perProduct.set(sleutel, []);
    perProduct.get(sleutel).push(d);
  }

  const kandidaten = [];
  for (const lijst of perProduct.values()) {
    // Per winkel de goedkoopste, net als op de productpagina
    const perWinkel = new Map();
    for (const d of lijst) {
      const w = perWinkel.get(d.winkel);
      if (!w || Number(d.prijs) < Number(w.prijs) || (Number(d.prijs) === Number(w.prijs) && opNaam(d.naam, w.naam) < 0)) perWinkel.set(d.winkel, d);
    }
    const { rijen } = Vergelijk.rangschik([...perWinkel.values()], regels);
    const r = rijen[0];
    if (!r || r.groep > 1) continue;                  // ouder dan 48 uur of verdacht
    const d = r.deal;
    if (!(d.korting > 0) || !d.prijsOud || !d.afbeelding) continue;
    kandidaten.push({ d, bedrag: r.totaal ?? r.prijs });
  }

  kandidaten.sort((a, b) =>
    b.d.korting - a.d.korting || a.bedrag - b.bedrag ||
    opNaam(a.d.productNaam || a.d.naam, b.d.productNaam || b.d.naam) || opNaam(a.d.winkelnaam, b.d.winkelnaam));

  const teller = {};
  const uit = [];
  for (const { d } of kandidaten) {
    if ((teller[d.merk] = (teller[d.merk] || 0) + 1) > perMerk) continue;
    uit.push(d);
    if (uit.length >= max) break;
  }
  return uit;
}

module.exports = { kiesTopDeals };
