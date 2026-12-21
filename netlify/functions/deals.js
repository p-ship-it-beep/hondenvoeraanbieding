// Diagnosefunctie: haalt alle feeds live op. De site zelf gebruikt deze functie niet meer,
// maar leest de statische bestanden in /data/ die scripts/build-data.js bij elke build maakt.
// Gebruik: /.netlify/functions/deals?debug=1  (traag: downloadt alle feeds)
const { haalAlleDeals } = require("../../lib/feeds");

exports.handler = async function (event) {
  const debug = event.queryStringParameters && event.queryStringParameters.debug === "1";
  try {
    const { deals, debugInfo, stats } = await haalAlleDeals({ timeoutMs: 20000 });
    const onbekend = Object.entries(stats.onbekend).sort((a, b) => b[1] - a[1]).slice(0, 50);
    return {
      statusCode: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
      },
      body: JSON.stringify({
        aantal: deals.length,
        bijgewerkt: new Date().toISOString(),
        ...(debug ? { debug: debugInfo, onbekendeMerken: onbekend } : { deals }),
      }),
    };
  } catch (err) {
    return { statusCode: 500, body: JSON.stringify({ error: err.message }) };
  }
};
