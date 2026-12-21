// Geplande functie: start elke ochtend een nieuwe build, zodat de prijzen uit de feeds vers zijn.
// Vereist env var BUILD_HOOK_URL (Netlify: Site configuration → Build & deploy → Build hooks).
exports.handler = async function () {
  const url = process.env.BUILD_HOOK_URL;
  if (!url) {
    console.error("BUILD_HOOK_URL ontbreekt: maak een build hook aan en zet de URL als environment variable.");
    return { statusCode: 500 };
  }
  const res = await fetch(`${url}?trigger_title=${encodeURIComponent("Dagelijkse feed-update")}`, { method: "POST" });
  console.log("Build hook:", res.status);
  return { statusCode: res.ok ? 200 : 502 };
};
