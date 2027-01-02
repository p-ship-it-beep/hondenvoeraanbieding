// Tests voor de vaste stukken op elke pagina: eigenaar, btw-nummer, centrale winkellijst en de TODO-blokkade.
// Draaien: node --test test/

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const Paginas = require("../lib/paginas");
const eigenaar = require("../config/eigenaar.json");

const ROOT = path.join(__dirname, "..");

test("eigenaar: naam, KvK en contact kloppen, zonder persoonsnaam", () => {
  assert.strictEqual(eigenaar.naam, "StudioPSJ");
  assert.strictEqual(eigenaar.kvk, "71984755");
  assert.strictEqual(eigenaar.email, "info@hondenvoerdeal.nl");
  const f = Paginas.footerHtml({ winkels: ["Zooplus"], eigenaar });
  assert.match(f, /HondenvoerDeal\.nl is een website van StudioPSJ, KvK 71984755\. Contact: <a href="mailto:info@hondenvoerdeal\.nl"/);
});

test("btw-nummer: alleen een btw-identificatienummer, nooit een omzetbelastingnummer", () => {
  const met = btwId => Paginas.controleerEigenaar({ ...eigenaar, vestigingsadres: "Straat 1, 1000 AA Plaats", btwId });
  assert.deepStrictEqual(met("NL123456789B01"), []);
  assert.deepStrictEqual(met("TODO btw-id"), []);
  assert.ok(met("123456789B01").length, "omzetbelastingnummer zonder NL moet worden geweigerd");
  assert.ok(met("NL12345678B01").length);
  assert.ok(met("NL123456789").length);
});

test("footer: een selectie, niet de hele markt, winkels op alfabet", () => {
  const f = Paginas.footerHtml({ winkels: ["Zooplus", "Brekz", "Plein.nl"], eigenaar });
  assert.match(f, /een selectie van webwinkels, niet de hele markt: Brekz · Plein\.nl · Zooplus/);
  assert.match(f, /Je betaalt geen extra kosten door via onze link te bestellen\. De prijs in de winkel is leidend\./);
  assert.match(f, /href="\/zo-vergelijken-wij"/);
});

test("elke pagina heeft de centrale footer en geen losse winkellijst meer", () => {
  const bestanden = ["index.html", "subpage.html", "product.html", "over-ons.html", "blog.html", "zo-vergelijken-wij.html",
    ...fs.readdirSync(path.join(ROOT, "blog")).filter(f => f.endsWith(".html")).map(f => `blog/${f}`)];
  for (const f of bestanden) {
    const html = fs.readFileSync(path.join(ROOT, f), "utf8");
    assert.match(html, /<!--FOOTER:START-->[\s\S]*<!--FOOTER:END-->/, `${f}: footerblok`);
    assert.doesNotMatch(html, /Petsplace · Bol\.com · Bitiba/, `${f}: oude winkellijst`);
    assert.doesNotMatch(html, /precies hetzelfde/, `${f}: oude affiliatetekst`);
    assert.doesNotMatch(html, /—/, `${f}: em-dash`);
  }
});

test("geen beweringen die de code niet bevestigt", () => {
  const verboden = [/100% onafhankelijk/i, /altijd de laagste prijs/i, /altijd de scherpste/i, /scherpste prijs/i,
    /wij zijn hondeneigenaren/i, /erkende .*merken/i, /grootste (nederlandse )?dierenwinkels/i, /sorteert op hoogste korting/i];
  for (const f of ["index.html", "subpage.html", "product.html", "over-ons.html", "zo-vergelijken-wij.html"]) {
    const html = fs.readFileSync(path.join(ROOT, f), "utf8");
    for (const re of verboden) assert.doesNotMatch(html, re, `${f}: ${re}`);
  }
});

test("TODO blokkeert livegang", () => {
  const html = { "a.html": "<p>Vestigingsadres: TODO vestigingsadres</p>", "b.html": "<p>klaar</p>" };
  assert.deepStrictEqual(Paginas.vindTodo(Object.keys(html), f => html[f]), ["a.html"]);
});
