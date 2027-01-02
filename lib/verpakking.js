// Haalt de verpakking uit een productnaam, zodat alleen gelijke verpakkingen gekoppeld worden:
//   "4 trays (48 x 410 g)" → "48x410"     "6kg (4x1,5kg)" → "4x1500"     "Dentastix 28 stuks" → "28st"
//   "15 kg + 3 kg gratis"  → "1x15000+1x3000"     "per 3" (gewicht onbekend) → "3x?"
// Lege string als de naam geen gewicht of aantal noemt.

const zonderAccenten = s => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ø/g, "o").replace(/ß/g, "ss");

const R = String.raw;
const EENHEID = R`(kg|kilo|kilogram|g|gr|gram|grams|ml|l|ltr|liter)`;
const GETAL = R`(\d+(?:\.\d+)?)`;
const VERPAKWOORD = R`(?:blik(?:ken|jes)?|zakjes?|trays?|pouch(?:es)?|kuipjes?|bakjes?|potjes?|sachets?|portions?|porties?)`;
const STUKWOORD = R`(?:stuks?|st|stk|` + VERPAKWOORD.slice(3);
const RE_DRIE = new RegExp(R`(\d+)\s*x\s*(\d+)\s*x\s*` + GETAL + R`\s*` + EENHEID + R`(?![a-z])`, "g");
// "12 blikken 400 g" is 12 x 400 g, maar "30 stuks 300 gr" is samen 300 g: na "stuks" alleen met "x", "a" (à) of "van"
const RE_TWEE = new RegExp(R`(\d+)\s*(?:x|` + VERPAKWOORD + R`\s*(?:x|a|van|of)?|(?:stuks?|st|stk)\s*(?:x|a|van))\s*` + GETAL + R`\s*` + EENHEID + R`(?![a-z])`, "g");
const RE_OMGEKEERD = new RegExp(GETAL + R`\s*` + EENHEID + R`\s*x\s*(\d+)(?![\d.]|\s*` + EENHEID + R`)`, "g"); // "400 g x 12"
const RE_ZONDER_EENHEID = /(\d+)\s*x\s*(\d{2,4})(?![\d.]|\s*(?:x|cm|mm|m\b|st|stuks|stk))/g;       // zooplus "24x370"
const RE_LOS = new RegExp(GETAL + R`\s*` + EENHEID + R`(?![a-z])`, "g");
const RE_STUKS_DUBBEL = /(\d+)\s*x\s*(\d+)\s*(?:stuks?|st|stk|sticks?|pcs|pieces|treats|rolletjes|staafjes|kauwstaven)(?![a-z])/g;
const RE_STUKS = /(\d+)\s*(?:stuks?|st|stk|sticks?|pcs|pieces|treats|rolletjes|staafjes|kauwstaven)(?![a-z])/g;
const RE_LOS_AANTAL = new RegExp(R`\b\d+\s*` + STUKWOORD + R`\b`, "g");
// Keuzelijsten van maten zijn geen verpakking: "universeel blikdeksel (400 g en 800 g)"
const RE_KEUZELIJST = /\(?\b\d+(?:\.\d+)?\s*(?:g|gr|gram|kg)\s*(?:en|of|\/|,|&)\s*\d+(?:\.\d+)?\s*(?:g|gr|gram|kg)\b\)?/g;
// Het gewicht van de hond is geen verpakking: "voor kleine honden (tot 10 kg)", "Dentastix Large vanaf 25 kg",
// "(10 - 25 kg, 21 sticks)". Ook andere bereiken ("ca. 9 - 11 cm / 30 - 50 g") zeggen niets over de verpakking.
const RE_HONDGEWICHT = /(?:\b(?:vanaf|tot|boven|onder|max|maximaal|min|minimaal)\.?\s*(?:ca\.?\s*)?|[<>]\s*)\d+(?:\.\d+)?\s*kg\b/g;
const RE_BEREIK = /\b\d+(?:\.\d+)?\s*(?:-|–|tot)\s*\d+(?:\.\d+)?\s*(?:kg|g|gr|gram|cm|mm)\b/g;
// Vermenigvuldigers: "4 x Zalm 150 g", "6 x Maat S", "35 stuks 5 Zakken", "2 stuks Kauwbot 2 x 12 cm"
const RE_KEER_MAAT = /\b(\d+)\s*x\s*\d+(?:\.\d+)?\s*(?:cm|mm)\b/g;
const RE_KEER_WOORD = /\b(\d+)\s*x\s+(?=[a-z]|\d+in1\b)/g;     // ook "8x 8in1 ..."
const RE_KEER_ZAK = /\b(\d+)\s*(?:zakken|zak|dozen|doos|emmers|emmer)\b/g;
// "4x Bonzo Reepjes in Saus 12x85 gr" (petgamma, plein): het aantal vooraan telt ook bij een multipack
const RE_KEER_VOORAAN = /^\s*(\d+)\s*x\s+(?=[a-z]|\d+in1\b)/;

const naarGram = (n, e) => { const v = parseFloat(n); return Math.round(/^(k|l)/.test(e) ? v * 1000 : v); };

function voorbewerk(naam) {
  // "2x3kgEukanuba" (zooplus, zonder spatie): eenheid en merk losmaken vóór het naar kleine letters gaat
  const los = String(naam || "").replace(/(\d)\s*(kg|g)(?=[A-Z])/g, "$1$2 ");
  return zonderAccenten(los.toLowerCase())
    .replace(/×/g, "x").replace(/(\d)\s*,\s*(\d)/g, "$1.$2")
    .replace(/(\d)\s*x{2,}\s*(\d)/g, "$1x$2")        // typefout "48xx370"
    .replace(/(\d)\s*x\s*,\s*(\d)/g, "$1x$2")       // zooplus "Voordeelpakket: 48x,156g" en "2x,10kg"
    .replace(/(\d)\.(\d{3})(?=\s*(?:g|gr|gram)(?![a-z]))/g, "$1$2"); // "(1.380g)" is 1380 gram
}

function ontleed(t) {
  let factor = 0; // vermenigvuldiger zonder gewicht erbij
  // "25 x 10 cm" en "42x5cm" tellen stuks, geen verpakkingen: een gewicht erbij ("42x5cm 504g") is het totaal
  let factorMaat = 0;
  t = t.replace(RE_KEER_MAAT, (_, n) => { factorMaat += +n; return " "; });
  const multi = new Map(); // eenheidsgewicht → aantal
  const voegToe = (aantal, gram) => { if (gram > 0 && aantal > 0) multi.set(gram, (multi.get(gram) || 0) + aantal); };
  t = t.replace(RE_DRIE, (_, a, b, w, e) => { voegToe(+a * +b, naarGram(w, e)); return " "; });
  t = t.replace(RE_TWEE, (_, n, w, e) => { voegToe(+n, naarGram(w, e)); return " "; });
  t = t.replace(RE_OMGEKEERD, (_, w, e, n) => { voegToe(+n, naarGram(w, e)); return " "; });
  t = t.replace(RE_ZONDER_EENHEID, (m, n, w) => { if (+w >= 20 && +n <= 200) { voegToe(+n, +w); return " "; } return m; });
  const los = [];
  t = t.replace(RE_LOS, (_, w, e) => { los.push(naarGram(w, e)); return " "; });
  const totaal = [...multi.entries()].reduce((s, [g, n]) => s + g * n, 0);
  // Losse gewichten die alleen het totaal of het eenheidsgewicht van een multipack noemen tellen niet mee:
  // "6kg (4x1,5kg)", "Jumbone Maxi (180 gr) 4 x 180 g"
  for (const g of los) {
    if (multi.size && (g === totaal || multi.has(g) || [...multi.entries()].some(([w, n]) => w * n === g))) continue;
    voegToe(1, g);
  }
  let sig = [...multi.entries()].sort((a, b) => b[0] - a[0]).map(([g, n]) => `${n}x${g}`).join("+");
  // Geen gewicht: dan het aantal stuks (snacks), bijv. "4 x 7 stuks" → "28st"
  let stuks = 0;
  t = t.replace(RE_STUKS_DUBBEL, (_, a, b) => { stuks += +a * +b; return " "; });
  t = t.replace(RE_STUKS, (_, n) => { stuks += +n; return " "; });
  if (!sig && stuks) sig = `${stuks}st`;
  // Aantal verpakkingen zonder eigen gewicht: "4 x Zalm 150 g", "35 stuks 5 Zakken", brekz "per 3" en "3 verpakkingen"
  t = t.replace(RE_KEER_WOORD, (_, n) => { factor += +n; return " "; });
  t = t.replace(RE_KEER_ZAK, (_, n) => { factor += +n; return " "; });
  t = t.replace(/\bper\s+(\d+)\b/g, (_, n) => { factor += +n; return " "; });
  t = t.replace(/\b(\d+)\s*(?:verpakkingen|verpakking|pakken|pakjes)\b/g, (_, n) => { factor += +n; return " "; });
  // Alleen toepassen als de naam nog geen multipack noemt ("2 x Grootverpakking (2 x 12 kg)" blijft 2x12000)
  const isMultipack = multi.size > 1 || [...multi.values()].some(n => n > 1);
  const f = /^1x\d+$/.test(sig) ? factor : factor + factorMaat;
  if (f > 1 && !isMultipack) {
    if (/^1x\d+$/.test(sig)) sig = sig.replace(/^1x/, `${f}x`);
    else if (/^\d+st$/.test(sig)) sig = `${f}x${sig}`;
    else if (!sig) sig = `${f}x?`;
  }
  // Losse aantallen bij verpakkingswoorden ("4 trays", "1 tray") horen niet bij de productnaam
  t = t.replace(RE_LOS_AANTAL, " ");
  return { sig, rest: t };
}

// Geeft { sig, rest }: rest is de naam zonder de verpakkingsdelen (voor de woordvergelijking).
// Zooplus zet de gekozen variant achter " - " ("... 6 x 400 g - 400 g Kip"): dan telt dat deel.
function verpakking(naam) {
  // Bereiken eerst weg: het streepje in "10 - 25 kg" is geen variantstreepje
  const t = voorbewerk(naam).replace(RE_KEUZELIJST, " ").replace(RE_HONDGEWICHT, " ").replace(RE_BEREIK, " ");
  const geheel = ontleed(t);
  const i = t.lastIndexOf(" - ");
  if (i !== -1) {
    const staart = ontleed(t.slice(i + 3));
    if (staart.sig && !staart.sig.includes("?")) return metAantalVooraan(t, { sig: staart.sig, rest: geheel.rest });
  }
  return metAantalVooraan(t, geheel);
}

// ontleed() telt een vermenigvuldiger niet mee als de naam al een multipack noemt, vanwege
// "2 x Grootverpakking (2 x 12 kg)". Een ander aantal vooraan de naam vermenigvuldigt wel:
// "4x Bonzo ... 12x85 gr" → "48x85". Is het aantal gelijk, dan blijft het één multipack.
// Ook als het gewicht uit het deel na " - " komt: "10x Edgard & Cooper Adult Strips Kalkoen - Kip 75 gr" → "10x75".
function metAantalVooraan(t, r) {
  const voor = t.match(RE_KEER_VOORAAN);
  const m = r.sig.match(/^(\d+)x(\d+)$/);
  if (!voor || !m) return r;
  const aantal = +voor[1], n = +m[1];
  if (aantal > 1 && n > 1 && aantal !== n) return { ...r, sig: `${aantal * n}x${m[2]}` };
  if (aantal > 1 && n === 1) return { ...r, sig: `${aantal}x${m[2]}` };
  return r;
}

// Totaalgewicht in gram, alleen als de naam een echt gewicht noemt: "2 x 8 kg" → 16000, "48 x 85 g" → 4080,
// "15 kg + 3 kg gratis" → 18000. Geen gewicht bij stuks ("28 stuks"), een onbekend aantal ("per 3") of een
// vloeistof ("250 ml"): dan null, en dan tonen we ook geen kiloprijs.
function gewichtGram(naam) {
  const t = voorbewerk(naam);
  if (/\d\s*(?:ml|l|ltr|liter)(?![a-z])/.test(t)) return null;
  const { sig } = verpakking(naam);
  if (!sig || /\?|st/.test(sig)) return null;
  let gram = 0;
  for (const deel of sig.split("+")) {
    const m = deel.match(/^(\d+)x(\d+)$/);
    if (!m) return null;
    gram += +m[1] * +m[2];
  }
  return gram > 0 ? gram : null;
}

module.exports = { verpakking, gewichtGram, zonderAccenten };
