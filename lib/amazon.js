// Amazon.nl-producten uit amazon/producten.json (ASIN + naam) koppelen aan de producten van de site.
// Er is geen Amazon-feed en crawlen mag niet; Amazon-prijzen mogen alleen uit de Amazon-API komen
// (Creators API, pas na 10 verkopen in 30 dagen). Daarom tonen we Amazon zonder prijs:
// - Bestaat hetzelfde product al bij andere winkels, dan krijgt de productpagina een directe Amazon-link.
// - Staat het alleen bij Amazon, dan komt het zonder prijs op de merkpagina, met een link naar Amazon.

const fs = require("fs");
const path = require("path");
const { detectMerk, detectTextuur, detectFase, detectBijzonder } = require("./feeds");
const { koppelProducten, slugify } = require("./producten");

const BESTAND = path.join(__dirname, "..", "amazon", "producten.json");

function leesAmazonProducten(bestand = BESTAND) {
  if (!fs.existsSync(bestand)) return [];
  const lijst = JSON.parse(fs.readFileSync(bestand, "utf8")).producten || [];
  const gezien = new Set();
  return lijst.filter(p => {
    if (!/^[A-Z0-9]{10}$/.test(p.asin || "") || !p.naam || gezien.has(p.asin)) return false;
    gezien.add(p.asin);
    return true;
  });
}

const amazonUrl = (asin, tag) => `https://www.amazon.nl/dp/${asin}?tag=${encodeURIComponent(tag)}`;

// Amazon-namen zeggen vaak "Nat" of "in saus" waar winkels "natvoer" schrijven
function textuurVan(naam) {
  const t = detectTextuur(naam);
  return t === "droogvoer" && /\bnat\b|\bin (?:saus|gelei|jus)\b|\breepjes\b|\bmaaltijdzakjes\b/i.test(naam) ? "natvoer" : t;
}

// perMerk: Map merk-slug → deals (al gekoppeld, met d.product). Zet d.amazon op de deals van gevonden
// producten en geeft per merk de producten die alleen bij Amazon staan, plus een rapport.
function koppelAmazon(perMerk, tag, producten = leesAmazonProducten()) {
  const rapport = { gekoppeld: [], alleenAmazon: [], overgeslagen: [] };
  const extra = new Map();
  if (!tag || !producten.length) return { extra, rapport };

  const perMerkAmazon = new Map();
  for (const p of producten) {
    const merk = detectMerk(p.naam).slug;
    if (merk === "overig" || !perMerk.has(merk)) { rapport.overgeslagen.push({ naam: p.naam, reden: merk === "overig" ? "merk onbekend" : "merk staat niet op de site" }); continue; }
    if (!perMerkAmazon.has(merk)) perMerkAmazon.set(merk, []);
    perMerkAmazon.get(merk).push(p);
  }

  for (const [merk, lijst] of perMerkAmazon) {
    const deals = perMerk.get(merk);
    const slugs = new Set(deals.map(d => d.product));
    const merkNaam = deals[0].merkNaam;
    // Koppelen met dezelfde regels als tussen winkels, op kopieën, zodat de bestaande productnamen blijven
    const kopie = deals.map(d => ({ naam: d.naam, merk, merkNaam, winkel: d.winkel, prijs: d.prijs, ean: d.ean || "", oud: d.product }));
    const amazon = lijst.map(p => ({ naam: p.naam, merk, merkNaam, winkel: "amazon", prijs: "", ean: "", bron: p }));
    koppelProducten([...kopie, ...amazon]);

    for (const a of amazon) {
      const p = a.bron;
      let doel = p.product && slugs.has(p.product) ? p.product : null;
      if (!doel) {
        const kandidaten = new Set(kopie.filter(k => k.product === a.product).map(k => k.oud));
        if (kandidaten.size === 1) doel = [...kandidaten][0];
      }
      const url = amazonUrl(p.asin, tag);
      if (doel) {
        for (const d of deals) if (d.product === doel && !d.amazon) d.amazon = url;
        rapport.gekoppeld.push({ naam: p.naam, product: doel });
      } else {
        const bijzonder = detectBijzonder(p.naam);
        if (!extra.has(merk)) extra.set(merk, []);
        extra.get(merk).push({
          winkel: "amazon", winkelnaam: "Amazon.nl", naam: p.naam, merk, merkNaam,
          textuur: textuurVan(p.naam), fase: detectFase(p.naam), graanvrij: bijzonder.graanvrij, biologisch: bijzonder.biologisch,
          prijs: null, prijsOud: null, korting: 0, besparing: null, afbeelding: "", url,
          product: `amazon-${slugify(p.naam)}`, productNaam: p.naam, alleenAmazon: true,
        });
        rapport.alleenAmazon.push({ naam: p.naam });
      }
    }
  }
  return { extra, rapport };
}

module.exports = { koppelAmazon, leesAmazonProducten, amazonUrl };
