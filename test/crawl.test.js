// Crawler van Huisdierenbazaar: actieprijs en voorraad uit de productpagina (controle van 2 januari 2027).
const test = require("node:test");
const assert = require("node:assert");
const { leesAanbod } = require("../scripts/crawl-winkel.js");

const pagina = ({ normaal, prijs, voorraad }) => `
<meta property="product:price:amount" content="${normaal}" />
<div itemtype="https://schema.org/Product" itemscope>
<div itemprop="offers" itemtype="https://schema.org/Offer" itemscope>
 <meta itemprop="availability" content="https://schema.org/${voorraad}" />
 <meta itemprop="priceCurrency" content="EUR" />
 <meta itemprop="price" content="${prijs}" />
</div>
<div class="related"><meta itemprop="price" content="1.00" /></div>`;

test("actie: de prijs uit het Offer-blok telt, de normale prijs wordt de van-prijs", () => {
  // Hill's Puppy Large Breed 12 kg: de site toonde 68,95, de winkel vraagt 59,95 (68,95 doorgestreept)
  const a = leesAanbod(pagina({ normaal: "68.95", prijs: "59.95", voorraad: "InStock" }));
  assert.deepStrictEqual(a, { prijs: "59.95", prijsOud: "68.95", uitverkocht: false });
});

test("geen actie: prijs gelijk aan de normale prijs, geen van-prijs", () => {
  const a = leesAanbod(pagina({ normaal: "22.99", prijs: "22.99", voorraad: "InStock" }));
  assert.deepStrictEqual(a, { prijs: "22.99", prijsOud: "", uitverkocht: false });
});

test("uitverkocht wordt herkend", () => {
  assert.strictEqual(leesAanbod(pagina({ normaal: "113.99", prijs: "104.99", voorraad: "OutOfStock" })).uitverkocht, true);
});

test("zonder Offer-blok valt de crawler terug op de normale prijs", () => {
  const a = leesAanbod(`<meta property="product:price:amount" content="4.99" />`);
  assert.deepStrictEqual(a, { prijs: "4.99", prijsOud: "", uitverkocht: false });
});
