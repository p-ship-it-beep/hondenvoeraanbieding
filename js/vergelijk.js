// Gedeelde regels voor de prijsvergelijking. Werkt in de browser (window.Vergelijk) en in de build en de tests
// (require), zodat de site en de tests precies dezelfde regels gebruiken.
(function (root, maak) {
  if (typeof module === "object" && module.exports) module.exports = maak();
  else root.Vergelijk = maak();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // Gelijk aan actualiteit.maxLeeftijdUur in config/prijscontrole.json (een test bewaakt dat)
  const MAX_LEEFTIJD_UUR = 48;
  // "Dagelijks bijgewerkt" alleen als de laatste build niet ouder is dan dit
  const DAGELIJKS_MAX_UUR = 26;
  const UUR = 3600e3;

  // "2 jan 2027, 06:01" in Nederlandse tijd
  function datumTijd(iso) {
    const t = new Date(iso);
    if (isNaN(t)) return "onbekend";
    return t.toLocaleString("nl-NL", {
      timeZone: "Europe/Amsterdam", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
    });
  }

  function leeftijdUur(iso, nu) {
    const t = Date.parse(iso);
    return isNaN(t) ? Infinity : ((nu ?? Date.now()) - t) / UUR;
  }

  // Ouder dan 48 uur (of onbekend): markeren en niet meetellen voor "Beste prijs"
  const isOud = (iso, nu) => leeftijdUur(iso, nu) > MAX_LEEFTIJD_UUR;

  // Tijd van een prijs: de eigen tijd (crawler, of teruggezet uit een vorige build), anders die van de winkelfeed
  function prijsTijd(d, winkelTijden, standaard) {
    return d.bijgewerkt || (winkelTijden && winkelTijden[d.winkel]) || standaard || null;
  }

  const opWinkelnaam = (a, b) =>
    String(a.winkelnaam || a.winkel || "").localeCompare(String(b.winkelnaam || b.winkel || ""), "nl");

  // Volgorde van de aanbiedingen van één product. Alleen de prijs en vaste regels tellen. Commissie, netwerk of
  // winkel spelen geen rol: die gegevens komen deze functie niet eens in. Bij een gelijke prijs beslist de
  // winkelnaam (alfabetisch), zodat de volgorde niet van de feed afhangt.
  // Een aanbieding telt niet mee voor "Beste prijs" als de prijs ouder is dan 48 uur of verdacht is.
  // Geeft { rijen: [{ deal, tijd, oud, prijs, telt, redenen }], beste } terug; beste is null als niets meetelt.
  function rangschik(aanbiedingen, opties) {
    const o = opties || {};
    const nu = o.nu ?? Date.now();
    const rijen = aanbiedingen.map(d => {
      const tijd = prijsTijd(d, o.winkelTijden, o.bijgewerkt);
      const oud = isOud(tijd, nu);
      const redenen = [];
      if (oud) redenen.push("oud");
      if (d.prijsVerdacht) redenen.push("verdacht");
      return { deal: d, tijd, oud, prijs: Number(d.prijs), telt: redenen.length === 0, redenen };
    });
    rijen.sort((a, b) => (a.telt === b.telt ? 0 : a.telt ? -1 : 1) || a.prijs - b.prijs || opWinkelnaam(a.deal, b.deal));
    return { rijen, beste: rijen.find(r => r.telt) || null };
  }

  // Tekst voor de updatemelding. "Dagelijks bijgewerkt" alleen als de build dat heeft vastgesteld (de laatste
  // builds kwamen elke dag) én de prijzen op dit moment niet ouder zijn dan een dag. Anders de echte datum.
  function updateTekst(status, nu) {
    if (status.dagelijks && leeftijdUur(status.bijgewerkt, nu) <= DAGELIJKS_MAX_UUR) return "Dagelijks bijgewerkt";
    const oud = isOud(status.bijgewerkt, nu) ? " (ouder dan 48 uur)" : "";
    return `Prijzen van ${datumTijd(status.bijgewerkt)}${oud}`;
  }

  // Elementen met data-update-bijgewerkt krijgen de tekst die nu klopt
  function zetUpdateTeksten(doc, nu) {
    doc.querySelectorAll("[data-update-bijgewerkt]").forEach(el => {
      el.textContent = updateTekst({ bijgewerkt: el.dataset.updateBijgewerkt, dagelijks: el.dataset.updateDagelijks === "1" }, nu);
    });
  }
  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => zetUpdateTeksten(document));
    else zetUpdateTeksten(document);
  }

  return { MAX_LEEFTIJD_UUR, DAGELIJKS_MAX_UUR, datumTijd, leeftijdUur, isOud, prijsTijd, rangschik, updateTekst, zetUpdateTeksten };
});
