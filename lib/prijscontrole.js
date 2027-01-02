// Controleert de prijzen uit de feeds voordat ze op de site komen. Aanleiding: op 1 januari 2027 stond Green
// Petfood 13 kg bij Zooplus voor €62,49 met een van-prijs van €1062,49 (-94%). Die van-prijs stond zo in de
// feed (rrp_price); onze verwerking nam hem zonder controle over.
//
// Twee soorten controles, met de drempels uit config/prijscontrole.json:
// - Van-prijs: een geldig getal, hoger dan de huidige prijs, geen korting boven maxKortingPct, niet veel hoger
//   dan wat andere winkels nu voor hetzelfde product en gewicht vragen, en een geloofwaardige kiloprijs.
//   Verdacht: de van-prijs en de korting vallen weg, de huidige prijs blijft staan.
// - Huidige prijs: binnen de onder- en bovengrens, een kiloprijs die past bij het merk en de soort, en niet
//   veel lager dan bij andere winkels voor hetzelfde product en gewicht. Verdacht: de prijs blijft zichtbaar
//   met een waarschuwing (prijsVerdacht), maar telt niet mee voor "Beste prijs" en de uitgelichte aanbiedingen.
// - Kiloprijs veel hoger dan gewoon voor het merk en de soort: dan klopt meestal het gewicht in de naam niet.
//   We tonen geen kiloprijs (kiloprijsVerdacht) en het aanbod telt niet mee voor "Beste prijs".
// Elk afgevangen geval komt in het logboek dat controleerPrijzen teruggeeft.

const STANDAARD = require("../config/prijscontrole.json");
const { verpakking, gewichtGram } = require("./verpakking");

function mediaan(lijst) {
  const s = [...lijst].sort((a, b) => a - b);
  const n = s.length;
  if (!n) return null;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
}

const euro = n => "€" + Number(n).toFixed(2).replace(".", ",");
const pct = n => `${Math.round(n * 100)}%`;
const getal = v => (v === null || v === undefined || v === "" ? NaN : Number(v));

// Verpakking die we zeker weten: een gewicht of een aantal stuks, zonder "?"
function bekendeVerpakking(naam) {
  const { sig } = verpakking(naam);
  return sig && !sig.includes("?") ? sig : null;
}

// deals: aanbiedingen na de productkoppeling (velden prijs, prijsOud, naam, merk, textuur, winkel, product).
// Past de deals aan en geeft het logboek terug: [{ soort, winkel, merk, product, naam, prijs, prijsOud, reden }].
function controleerPrijzen(deals, config = STANDAARD) {
  const { huidigePrijs: hp, kiloprijs: kc, vanPrijs: vp } = config;
  const logboek = [];
  const meld = (d, soort, redenen, prijsOud) => logboek.push({
    soort, winkel: d.winkel, merk: d.merk, product: d.product || null, naam: d.naam,
    prijs: getal(d.prijs), prijsOud: prijsOud ?? null, reden: redenen.join("; "),
  });

  for (const d of deals) {
    if (d.gram === undefined) d.gram = gewichtGram(d.naam);
    d.verpakkingSig = bekendeVerpakking(d.naam);
    // Geen gewicht of aantal in de naam: niet vergelijken (js/vergelijk.js zet die aanbieding apart)
    d.maatOnbekend = !d.verpakkingSig && !d.alleenAmazon;
  }

  // Mediane kiloprijs per merk en soort
  const kilo = new Map();
  for (const d of deals) {
    const p = getal(d.prijs);
    if (!d.gram || !(p > 0)) continue;
    const k = `${d.merk}|${d.textuur}`;
    if (!kilo.has(k)) kilo.set(k, []);
    kilo.get(k).push(p / d.gram * 1000);
  }
  const mediaanKilo = new Map([...kilo].map(([k, l]) => [k, l.length >= kc.minAantal ? mediaan(l) : null]));

  // Hetzelfde product met hetzelfde gewicht of aantal bij andere winkels
  const perProduct = new Map();
  for (const d of deals) {
    if (!d.product || !d.verpakkingSig) continue;
    const k = `${d.merk}/${d.product}/${d.verpakkingSig}`;
    if (!perProduct.has(k)) perProduct.set(k, []);
    perProduct.get(k).push(d);
  }
  const andereWinkels = d => (d.product && d.verpakkingSig
    ? (perProduct.get(`${d.merk}/${d.product}/${d.verpakkingSig}`) || []).filter(x => x.winkel !== d.winkel).map(x => getal(x.prijs)).filter(p => p > 0)
    : []);

  // 1. Huidige prijs
  for (const d of deals) {
    const p = getal(d.prijs);
    const redenen = [];
    if (!(p > 0)) redenen.push("geen geldige prijs");
    else {
      if (p < hp.min) redenen.push(`prijs ${euro(p)} is lager dan de ondergrens van ${euro(hp.min)}`);
      if (p > hp.max) redenen.push(`prijs ${euro(p)} is hoger dan de bovengrens van ${euro(hp.max)}`);
      const mk = mediaanKilo.get(`${d.merk}|${d.textuur}`);
      if (d.gram && mk) {
        const kp = p / d.gram * 1000;
        if (kp < mk * kc.minTovMediaan) redenen.push(`kiloprijs ${euro(kp)} is minder dan ${pct(kc.minTovMediaan)} van de mediaan ${euro(mk)} voor ${d.merk} ${d.textuur}`);
        if (kp > mk * kc.maxTovMediaan) {
          d.kiloprijsVerdacht = `kiloprijs ${euro(kp)} is meer dan ${kc.maxTovMediaan} keer de mediaan ${euro(mk)} voor ${d.merk} ${d.textuur}`;
          meld(d, "kiloprijs", [d.kiloprijsVerdacht]);
        }
      }
      const anderen = andereWinkels(d);
      if (anderen.length) {
        const m = mediaan(anderen);
        if (p < m * hp.minTovAndereWinkels) redenen.push(`prijs ${euro(p)} is minder dan ${pct(hp.minTovAndereWinkels)} van de mediaan ${euro(m)} bij andere winkels`);
      }
    }
    if (redenen.length) {
      d.prijsVerdacht = redenen[0];
      meld(d, "huidige prijs", redenen);
    }
  }

  // 2. Van-prijs
  for (const d of deals) {
    if (d.prijsOud === null || d.prijsOud === undefined || d.prijsOud === "") continue;
    const oud = getal(d.prijsOud), p = getal(d.prijs);
    const redenen = [];
    if (!Number.isFinite(oud) || oud <= 0) redenen.push("van-prijs is geen geldig getal");
    else if (!(oud > p)) redenen.push(`van-prijs ${euro(oud)} is niet hoger dan de prijs ${euro(p)}`);
    else {
      const korting = (oud - p) / oud * 100;
      if (korting > vp.maxKortingPct) redenen.push(`korting van ${Math.round(korting)}% is hoger dan ${vp.maxKortingPct}%`);
      const anderen = andereWinkels(d);
      if (anderen.length) {
        const hoogste = Math.max(...anderen);
        if (oud > hoogste * vp.maxTovAndereWinkels) redenen.push(`van-prijs ${euro(oud)} is meer dan ${vp.maxTovAndereWinkels} keer de hoogste prijs bij andere winkels (${euro(hoogste)})`);
      }
      const mk = mediaanKilo.get(`${d.merk}|${d.textuur}`);
      if (d.gram && mk) {
        const kp = oud / d.gram * 1000, grens = mk * vp.maxKiloprijsTovMediaan;
        if (kp > grens && p / d.gram * 1000 <= grens) redenen.push(`kiloprijs van de van-prijs ${euro(kp)} is meer dan ${vp.maxKiloprijsTovMediaan} keer de mediaan ${euro(mk)} voor ${d.merk} ${d.textuur}`);
      }
      if (d.prijsVerdacht) redenen.push("de huidige prijs is zelf verdacht");
    }
    if (redenen.length) {
      meld(d, "van-prijs", redenen, Number.isFinite(oud) ? oud : String(d.prijsOud));
      d.prijsOud = null;
      d.korting = 0;
      d.besparing = null;
    }
  }
  return logboek;
}

module.exports = { controleerPrijzen, mediaan, STANDAARD };
