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
  const rond = n => Math.round(n * 100) / 100;
  // "€23,99"
  const euro = n => "€" + Number(n).toFixed(2).replace(".", ",");

  // Verzendkosten voor een bestelling van alleen dit product, volgens de regels uit config/verzending.json
  // (de build zet ze als "verzending" in elk merkbestand). status: "bekend", "onbekend" of "minimum"
  // (het product kan niet los besteld worden).
  function verzendkosten(d, regels) {
    const r = regels && regels[d.winkel];
    const prijs = Number(d.prijs);
    if (!r || !Array.isArray(r.schijven)) return { kosten: null, status: "onbekend", reden: "geen verzendgegevens van deze winkel" };
    if (r.minBestelwaarde && prijs < r.minBestelwaarde)
      return { kosten: null, status: "minimum", reden: `minimaal bestelbedrag ${euro(r.minBestelwaarde)}` };
    if (r.maxGram && d.gram && d.gram > r.maxGram)
      return { kosten: null, status: "onbekend", reden: `zwaarder dan ${r.maxGram / 1000} kg, mogelijk extra pakketkosten` };
    if (r.gratisVanaf != null && prijs >= r.gratisVanaf) return { kosten: 0, status: "bekend", maximaal: false };
    let schijf = null;
    for (const sch of r.schijven) if (prijs >= sch.vanaf && (!schijf || sch.vanaf >= schijf.vanaf)) schijf = sch;
    if (!schijf) return { kosten: null, status: "onbekend", reden: "geen tarief voor dit bedrag op de verzendpagina" };
    return { kosten: schijf.kosten, status: "bekend", maximaal: !!r.maximaal };
  }

  // Kiloprijs op basis van de productprijs, zonder verzendkosten. Alleen met een bevestigd gewicht (d.gram komt
  // uit de build) en niet als de prijscontrole de kiloprijs onmogelijk vond.
  function kiloprijs(d) {
    if (!d.gram || d.kiloprijsVerdacht) return null;
    return Number(d.prijs) / (d.gram / 1000);
  }

  // Volgorde van de aanbiedingen van één product. Alleen de prijs en vaste regels tellen. Commissie, netwerk of
  // winkel spelen geen rol: die gegevens komen deze functie niet eens in. Groepen, in deze volgorde:
  //   0  actueel, prijs niet verdacht, verzendkosten bekend: op totaal (product plus verzending)
  //   1  actueel, maar verzendkosten onbekend of niet los te bestellen: op productprijs
  //   2  prijs ouder dan 48 uur of verdacht: op productprijs
  //   3  gewicht of aantal niet bevestigd (niet in de naam): niet vergeleken, apart getoond, op productprijs
  // Bij een gelijk bedrag beslist de productprijs en daarna de winkelnaam (alfabetisch), nooit de feedvolgorde.
  // beste: de eerste uit groep 0. zeker: er viel iets te vergelijken en geen winkel met onbekende verzendkosten
  // kan goedkoper zijn; alleen dan mag er "Beste prijs inclusief verzending" staan.
  function rangschik(aanbiedingen, opties) {
    const o = opties || {};
    const nu = o.nu ?? Date.now();
    const rijen = aanbiedingen.map(d => {
      const tijd = prijsTijd(d, o.winkelTijden, o.bijgewerkt);
      const oud = isOud(tijd, nu);
      const prijs = Number(d.prijs);
      const verzending = verzendkosten(d, o.verzending);
      const totaal = verzending.status === "bekend" ? rond(prijs + verzending.kosten) : null;
      const redenen = [];
      if (oud) redenen.push("oud");
      if (d.prijsVerdacht) redenen.push("verdacht");
      const groep = d.maatOnbekend ? 3 : redenen.length ? 2 : totaal == null ? 1 : 0;
      if (d.maatOnbekend) redenen.push("maat");
      return { deal: d, tijd, oud, prijs, verzending, totaal, kiloprijs: kiloprijs(d), groep, telt: groep === 0, redenen };
    });
    const bedrag = r => (r.groep === 0 ? r.totaal : r.prijs);
    rijen.sort((a, b) => a.groep - b.groep || bedrag(a) - bedrag(b) || a.prijs - b.prijs || opWinkelnaam(a.deal, b.deal));
    const beste = rijen.find(r => r.groep === 0) || null;
    const actueel = rijen.filter(r => r.groep < 2);
    const zeker = !!beste && actueel.length >= 2 && !actueel.some(r => r.groep === 1 && r.prijs < beste.totaal);
    return { rijen, beste, zeker };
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

  return {
    MAX_LEEFTIJD_UUR, DAGELIJKS_MAX_UUR, datumTijd, leeftijdUur, isOud, prijsTijd, euro,
    verzendkosten, kiloprijs, rangschik, updateTekst, zetUpdateTeksten,
  };
});
