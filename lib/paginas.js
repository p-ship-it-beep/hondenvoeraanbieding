// Vaste stukken die op meerdere pagina's staan en door de build worden ingevuld: de footer (met de centrale
// winkellijst en de gegevens van de eigenaar), het blok "Gegevens" op Over ons en de tabellen op
// Zo vergelijken wij. Zo staat overal hetzelfde.

const esc = s => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const euro = n => "€" + Number(n).toFixed(2).replace(".", ",");
const opNaam = (a, b) => a.localeCompare(b, "nl");

const TODO = /\bTODO\b/;

// Btw-identificatienummer: NL, 9 cijfers, B, 2 cijfers. Het omzetbelastingnummer (zonder NL, bij een
// eenmanszaak met het BSN) mag er nooit staan.
function controleerEigenaar(e) {
  const fouten = [];
  for (const veld of ["naam", "kvk", "email", "vestigingsadres", "btwId"]) if (!e[veld]) fouten.push(`${veld} ontbreekt`);
  if (e.kvk && !/^\d{8}$/.test(e.kvk)) fouten.push("kvk moet 8 cijfers zijn");
  if (e.btwId && !TODO.test(e.btwId) && !/^NL\d{9}B\d{2}$/.test(e.btwId.replace(/[\s.]/g, "")))
    fouten.push("btwId moet een btw-identificatienummer zijn: NL, 9 cijfers, B, 2 cijfers (nooit het omzetbelastingnummer)");
  return fouten;
}

const stijlKlein = "margin-top:10px;font-size:11px";
const stijlLink = "color:rgba(255,255,255,.85)";

function eigenaarRegels(e) {
  return [
    `HondenvoerDeal.nl is een website van ${esc(e.naam)}, KvK ${esc(e.kvk)}. Contact: <a href="mailto:${esc(e.email)}" style="${stijlLink}">${esc(e.email)}</a>`,
    `Vestigingsadres: ${esc(e.vestigingsadres)} · Btw-identificatienummer: ${esc(e.btwId)}`,
  ];
}

// Footer voor elke pagina. winkels: namen van de winkels waarvan nu prijzen op de site staan.
function footerHtml({ winkels, eigenaar, amazonBlok = "" }) {
  const lijst = [...winkels].sort(opNaam);
  const nav = [["/", "Home"], ["/blog.html", "Blog"], ["/over-ons.html", "Over ons"], ["/zo-vergelijken-wij", "Zo vergelijken wij"]]
    .map(([href, tekst]) => `<a href="${href}" style="color:rgba(255,255,255,.8);text-decoration:none">${tekst}</a>`).join("\n    ");
  const [eigenaar1, eigenaar2] = eigenaarRegels(eigenaar);
  return [
    `  <p><strong style="color:#fff">HondenvoerDeal.nl</strong> · Prijzen van hondenvoer vergelijken</p>`,
    `  <p>We vergelijken een selectie van webwinkels, niet de hele markt: ${esc(lijst.join(" · "))}</p>`,
    `  <nav style="margin-top:14px;display:flex;justify-content:center;gap:20px;flex-wrap:wrap">\n    ${nav}\n  </nav>`,
    `  <p style="${stijlKlein}">Deze site bevat affiliate links. Bestel je via zo'n link, dan krijgt HondenvoerDeal.nl een commissie van de winkel. Je betaalt geen extra kosten door via onze link te bestellen. De prijs in de winkel is leidend. Commissie bepaalt de volgorde niet.</p>`,
    `  <p style="${stijlKlein}">${eigenaar1}</p>`,
    `  <p style="margin-top:2px;font-size:11px">${eigenaar2}</p>`,
    amazonBlok,
  ].filter(Boolean).join("\n");
}

// Blok "Gegevens" op Over ons
function eigenaarBlok(e) {
  const [r1, r2] = eigenaarRegels(e).map(r => r.replace(` style="${stijlLink}"`, ""));
  return `    <p>${r1}</p>\n    <p>${r2}</p>`;
}

// Winkels als tegels (Over ons en Zo vergelijken wij). winkels: [{ naam, bron, laatsteSucces }]
function winkelTegels(winkels, metDetails) {
  return [...winkels].sort((a, b) => opNaam(a.naam, b.naam)).map(w => metDetails
    ? `      <div class="winkel-chip">${esc(w.naam)}<span class="winkel-sub">${esc(w.bron)}</span></div>`
    : `      <div class="winkel-chip">${esc(w.naam)}</div>`).join("\n");
}

// Tabel met verzendkosten per winkel, uit config/verzending.json
function verzendTabel(config, slugs) {
  const rijen = slugs.map(s => [s, config.winkels[s]]).filter(([, w]) => w).sort((a, b) => opNaam(a[1].naam, b[1].naam));
  const datum = iso => new Date(iso + "T12:00:00Z").toLocaleDateString("nl-NL", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Amsterdam" });
  return `    <div class="tabel-wrap"><table class="tabel">
      <thead><tr><th>Winkel</th><th>Verzendkosten</th><th>Gratis</th><th>Let op</th><th>Bron</th></tr></thead>
      <tbody>
${rijen.map(([, w]) => `        <tr><td>${esc(w.naam)}</td><td>${esc(w.tarief)}</td><td>${esc(w.gratisTekst)}</td><td>${w.uitzonderingen.map(esc).join("<br>") || "-"}</td><td><a href="${esc(w.bron)}" rel="nofollow noopener" target="_blank">verzendpagina</a><br><span class="klein">gecontroleerd ${datum(w.gecontroleerd)}</span></td></tr>`).join("\n")}
      </tbody>
    </table></div>`;
}

// De drempels van de prijscontrole, uit config/prijscontrole.json, zodat de uitleg en de code gelijk blijven
function drempelLijst(c) {
  const f = n => String(n).replace(".", ",");
  return `    <ul>
      <li>Een van-prijs moet een geldig getal zijn en hoger dan de prijs. Is de korting hoger dan ${c.vanPrijs.maxKortingPct}%, is de van-prijs meer dan ${f(c.vanPrijs.maxTovAndereWinkels)} keer de hoogste prijs bij andere winkels voor hetzelfde product en gewicht, of hoort er een onmogelijke kiloprijs bij (meer dan ${c.vanPrijs.maxKiloprijsTovMediaan} keer de gewone kiloprijs van dat merk en die soort voer), dan tonen we alleen de huidige prijs, zonder van-prijs en korting.</li>
      <li>Een prijs onder ${euro(c.huidigePrijs.min)} of boven ${euro(c.huidigePrijs.max)}, een prijs onder de helft van wat andere winkels voor hetzelfde product vragen (grens: ${f(c.huidigePrijs.minTovAndereWinkels)} keer), of een kiloprijs onder ${f(c.kiloprijs.minTovMediaan)} keer de gewone kiloprijs: die prijs krijgt een markering en telt niet mee voor de beste prijs of de hoogste kortingen.</li>
      <li>Een kiloprijs die meer dan ${c.kiloprijs.maxTovMediaan} keer de gewone kiloprijs is, wijst op een fout gewicht in de naam. Dan tonen we geen kiloprijs en telt de aanbieding niet mee voor de beste prijs.</li>
      <li>Prijzen ouder dan ${c.actualiteit.maxLeeftijdUur} uur krijgen een markering en tellen niet mee voor de beste prijs. Na ${c.actualiteit.wegNaDagen} dagen tonen we ze niet meer.</li>
    </ul>`;
}

// Bestanden met TODO: zolang die er zijn, mag de site niet live
function vindTodo(bestanden, lees) {
  return bestanden.filter(f => TODO.test(lees(f)));
}

module.exports = { controleerEigenaar, footerHtml, eigenaarBlok, winkelTegels, verzendTabel, drempelLijst, vindTodo, esc };
