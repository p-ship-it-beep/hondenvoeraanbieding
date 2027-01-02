// Per winkel het tijdstip van de laatste geslaagde feedupdate, en of de prijzen echt dagelijks worden bijgewerkt.
// De build bewaart niets tussen twee builds, dus hij leest de vorige stand van de live site (data/status.json)
// en schrijft een nieuwe. Een mislukte feed krijgt geen nieuwe datum: die houdt de laatste geslaagde tijd, en
// de aanbiedingen van die winkel komen uit de vorige build, met die oude tijd erbij.

const UUR = 3600e3;
const DAGELIJKS_DAGEN = 7;          // zo ver terug moet elke dag een build zijn geslaagd
const MAX_GAT_UUR = 26;             // grootste gat tussen twee geslaagde builds (05:00 UTC plus speling)
const BEWAAR_DAGEN = 10;            // zo lang blijven buildtijden in data/status.json

// Is de site de afgelopen dagen echt elke dag bijgewerkt? builds: tijden van geslaagde builds, inclusief deze.
function isDagelijks(builds, nu) {
  const t = [...new Set(builds)].map(Date.parse).filter(x => !isNaN(x) && x <= nu).sort((a, b) => b - a);
  if (!t.length || (nu - t[0]) / UUR > MAX_GAT_UUR) return false;
  const grens = nu - DAGELIJKS_DAGEN * 24 * UUR;
  const recent = t.filter(x => x >= grens - MAX_GAT_UUR * UUR);
  // De oudste build moet ver genoeg terug liggen, anders is "dagelijks" niet bewezen
  if (!recent.length || recent[recent.length - 1] > grens + MAX_GAT_UUR * UUR) return false;
  for (let i = 0; i < recent.length - 1; i++) if ((recent[i] - recent[i + 1]) / UUR > MAX_GAT_UUR) return false;
  return true;
}

// Nieuwe stand per winkel. feeds: debugInfo uit haalAlleDeals (slug, winkel, url, geslaagd, tijd, deals, fout).
function winkelStatus(feeds, vorige, nu) {
  const iso = new Date(nu).toISOString();
  const uit = {};
  for (const f of feeds) {
    if (f.url === "ontbreekt") continue;                       // geen feed ingesteld: geen winkel op de site
    const oud = (vorige && vorige.winkels && vorige.winkels[f.slug]) || {};
    uit[f.slug] = f.geslaagd
      ? { naam: f.winkel, status: "ok", laatsteSucces: f.tijd || iso, laatstePoging: iso, aantal: f.deals }
      : { naam: f.winkel, status: "mislukt", laatsteSucces: oud.laatsteSucces || null, laatstePoging: iso, aantal: 0,
          fout: f.fout || (f.status && f.status !== 200 ? `HTTP ${f.status}` : "geen aanbiedingen") };
  }
  return uit;
}

// Status voor data/status.json
function maakStatus(feeds, vorige, nu) {
  const winkels = winkelStatus(feeds, vorige, nu);
  const iso = new Date(nu).toISOString();
  const builds = [iso, ...((vorige && vorige.builds) || [])]
    .filter(b => nu - Date.parse(b) <= BEWAAR_DAGEN * 24 * UUR)
    .filter((b, i, a) => a.indexOf(b) === i)
    .sort().reverse();
  // Alle winkels met een feed moeten de laatste dag zijn gelukt, anders is het niet "dagelijks bijgewerkt"
  const winkelsActueel = Object.values(winkels).every(w => w.status === "ok" && w.laatsteSucces && (nu - Date.parse(w.laatsteSucces)) / UUR <= MAX_GAT_UUR);
  return { bijgewerkt: iso, dagelijks: isDagelijks(builds, nu) && winkelsActueel, builds, winkels };
}

async function haalJson(url, timeoutMs = 20000) {
  const res = await fetch(url, { headers: { "User-Agent": "HondenvoerDeal-build/1.0" }, signal: AbortSignal.timeout(timeoutMs) });
  // Onbekende paden geven bij Netlify een HTML-pagina (de regels in netlify.toml), geen 404
  if (!res.ok || !(res.headers.get("content-type") || "").includes("json")) return null;
  return res.json();
}

// Vorige stand van de live site. Lukt dat niet (eerste keer, of geen verbinding), dan beginnen we opnieuw.
async function vorigeStatus(basis) {
  if (!basis) return null;
  try { return await haalJson(`${basis}/data/status.json`); } catch { return null; }
}

// Aanbiedingen van winkels waarvan de feed nu mislukte, uit de vorige build van de live site, met de tijd van
// toen. mislukt: [{ slug, naam }]. Aanbiedingen ouder dan maxDagen komen niet terug.
async function herstelWinkels(mislukt, basis, nu, maxDagen) {
  if (!basis || !mislukt.length) return [];
  let merken;
  try { merken = await haalJson(`${basis}/data/merken.json`); } catch { return []; }
  if (!merken || !Array.isArray(merken.merken)) return [];
  const namen = new Set(mislukt.map(w => w.naam));
  const slugs = new Set(mislukt.map(w => w.slug));
  const lijst = merken.merken.filter(m => (m.winkels || []).some(n => namen.has(n))).map(m => m.slug);
  const uit = [];
  for (let i = 0; i < lijst.length; i += 8) {
    const delen = await Promise.all(lijst.slice(i, i + 8).map(s => haalJson(`${basis}/data/merk/${s}.json`).catch(() => null)));
    for (const data of delen) {
      if (!data || !Array.isArray(data.deals)) continue;
      for (const d of data.deals) {
        if (!slugs.has(d.winkel) || d.alleenAmazon) continue;
        const tijd = d.bijgewerkt || (data.winkels && data.winkels[d.winkel]) || data.bijgewerkt;
        if (!tijd || (nu - Date.parse(tijd)) / UUR > maxDagen * 24) continue;
        const { product, productNaam, prijsVerdacht, kiloprijsVerdacht, gram, verzendkosten, ...rest } = d;
        uit.push({ ...rest, id: `${d.winkel}-h${uit.length}`, bijgewerkt: tijd, hersteld: true });
      }
    }
  }
  return uit;
}

module.exports = { isDagelijks, winkelStatus, maakStatus, vorigeStatus, herstelWinkels, MAX_GAT_UUR, DAGELIJKS_DAGEN };
