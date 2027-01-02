# Maakt de blogberichten van HondenvoerDeal.nl uit inhoud_*.py, in de opmaak van de bestaande berichten.
# Gebruik, vanuit de repo: python scripts/blog/maak_blog.py .  Schrijft blog/<slug>.html en scripts/blog/kaarten.json (voor de kaarten in blog.html).
import html, json, re, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from bronnen import B
from inhoud_1 import ARTIKELEN as A1
from inhoud_2 import ARTIKELEN as A2
from inhoud_3 import ARTIKELEN as A3

REPO = sys.argv[1]
SITE = "https://hondenvoerdeal.nl"
MAANDEN = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"]

def datum_nl(iso):
    j, m, d = iso.split("-")
    return f"{int(d)} {MAANDEN[int(m) - 1]} {j}"

def foto(fid, w, h, q):
    return f"https://images.unsplash.com/photo-{fid}?w={w}&h={h}&fit=crop&auto=format&q={q}"

CSS = """    :root{--groen:#2d5a27;--groen-mid:#4a7c3f;--groen-licht:#7ab369;--groen-pale:#e8f5e3;--groen-ultra:#f3faf0;--wit:#ffffff;--tekst:#1a2e17;--grijs:#6b7c6a;--rand:#d4e8ce}
    *,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
    body{font-family:'DM Sans',sans-serif;background:var(--groen-ultra);color:var(--tekst);min-height:100vh}
    header{background:var(--groen);padding:0 20px;position:sticky;top:0;z-index:100;box-shadow:0 2px 20px rgba(0,0,0,.2)}
    .header-inner{max-width:1100px;margin:0 auto;display:flex;align-items:center;justify-content:space-between;height:64px}
    .logo{display:flex;align-items:center;gap:10px;text-decoration:none}
    .logo-paw{font-size:24px}
    .logo-hondenvoer{font-size:18px;font-weight:800;color:#fff}
    .logo-deal{font-size:18px;font-weight:900;color:var(--groen-licht)}
    .logo-nl{font-size:12px;color:rgba(255,255,255,.55);align-self:flex-end;margin-bottom:1px;margin-left:1px}
    nav a{color:rgba(255,255,255,.8);text-decoration:none;font-size:14px;font-weight:500;padding:6px 12px;border-radius:20px;transition:background .2s;margin-left:4px}
    nav a:hover{background:rgba(255,255,255,.15);color:#fff}
    .artikel-wrap{max-width:760px;margin:0 auto;padding:40px 20px 80px}
    .artikel-hero{border-radius:20px;overflow:hidden;margin-bottom:36px;height:340px}
    .artikel-hero img{width:100%;height:100%;object-fit:cover}
    .artikel-tag{display:inline-block;background:var(--groen-pale);color:var(--groen-mid);font-size:11px;font-weight:700;padding:4px 12px;border-radius:12px;letter-spacing:.5px;text-transform:uppercase;margin-bottom:14px}
    .artikel-wrap h1{font-size:clamp(24px,4vw,36px);font-weight:900;color:var(--tekst);line-height:1.2;margin-bottom:12px;letter-spacing:-0.5px}
    .artikel-datum{font-size:13px;color:var(--grijs);margin-bottom:22px}
    .artikel-intro{font-size:18px;color:var(--grijs);line-height:1.7;margin-bottom:32px;padding-bottom:24px;border-bottom:2px solid var(--rand)}
    .artikel-wrap h2{font-size:22px;font-weight:800;color:var(--tekst);margin:32px 0 12px}
    .artikel-wrap p{font-size:16px;line-height:1.8;color:#3a4a38;margin-bottom:16px}
    .artikel-wrap ul,.artikel-wrap ol{padding-left:20px;margin-bottom:16px}
    .artikel-wrap li{font-size:16px;line-height:1.8;color:#3a4a38;margin-bottom:6px}
    .artikel-wrap a{color:var(--groen-mid)}
    .tabel-wrap{overflow-x:auto;margin:20px 0 24px}
    .artikel-wrap table{width:100%;border-collapse:collapse;font-size:15px;background:var(--wit);border-radius:12px;overflow:hidden;box-shadow:0 2px 12px rgba(45,90,39,.08)}
    .artikel-wrap th,.artikel-wrap td{padding:10px 12px;text-align:left;border-bottom:1px solid var(--rand);vertical-align:top;line-height:1.5}
    .artikel-wrap th{background:var(--groen-pale);color:var(--groen);font-weight:700}
    .artikel-wrap tr:last-child td{border-bottom:none}
    .klein{font-size:13px !important;color:var(--grijs) !important}
    .tip-box{background:var(--groen-pale);border-left:4px solid var(--groen-mid);border-radius:0 12px 12px 0;padding:16px 20px;margin:24px 0}
    .tip-box strong{color:var(--groen);display:block;margin-bottom:4px}
    .tip-box p{margin-bottom:0;font-size:15px}
    .cta-box{background:var(--groen);border-radius:16px;padding:28px;text-align:center;margin:32px 0}
    .cta-box p{color:rgba(255,255,255,.9);margin-bottom:16px}
    .cta-btn{display:inline-block;background:#fff;color:var(--groen) !important;font-weight:800;padding:12px 28px;border-radius:12px;text-decoration:none;font-size:15px}
    .bronnen{margin-top:40px;padding-top:20px;border-top:2px solid var(--rand)}
    .bronnen h2{font-size:18px;margin-top:0}
    .bronnen li{font-size:14px;line-height:1.6;margin-bottom:6px}
    .cijfers th,.cijfers td{white-space:nowrap}
    @media(max-width:480px){.logo-paw{font-size:20px}.logo-hondenvoer,.logo-deal{font-size:16px}.logo-nl{display:none}header nav{white-space:nowrap}header nav a{padding:6px 8px;margin-left:0;font-size:13px}.artikel-wrap th,.artikel-wrap td{padding:8px;font-size:14px}}
    footer{background:var(--groen);color:rgba(255,255,255,.7);text-align:center;padding:28px 20px;font-size:13px;line-height:1.8}
    footer nav{display:flex;justify-content:center;gap:20px;margin-top:10px;flex-wrap:wrap}
    footer nav a{color:rgba(255,255,255,.75);text-decoration:none}
    @media(max-width:560px){header nav .nav-home{display:none}.header-inner{flex-wrap:wrap;height:auto;padding:10px 0;row-gap:6px}header nav{gap:4px}header nav a{padding:6px 10px;font-size:13px}}"""

TRADETRACKER = """<!-- Begin TradeTracker SuperTag Code -->
<script type="text/javascript">

    var _TradeTrackerTagOptions = {
        t: 'a',
        s: '511916',
        chk: '7a6390617dbd18b48127403ce497bff4',
        overrideOptions: {}
    };

    (function() {var tt = document.createElement('script'), s = document.getElementsByTagName('script')[0]; tt.setAttribute('type', 'text/javascript'); tt.setAttribute('src', (document.location.protocol == 'https:' ? 'https' : 'http') + '://tm.tradetracker.net/tag?t=' + _TradeTrackerTagOptions.t + '&s=' + _TradeTrackerTagOptions.s + '&chk=' + _TradeTrackerTagOptions.chk); s.parentNode.insertBefore(tt, s);})();
</script>
<!-- End TradeTracker SuperTag Code -->"""

def render(a):
    url = f"{SITE}/blog/{a['slug']}.html"
    e = html.escape
    ld = {"@context": "https://schema.org", "@type": "Article", "headline": a["titel"], "description": a["beschrijving"],
          "image": foto(a["foto"], 1200, 630, 80), "datePublished": a["gepubliceerd"], "dateModified": a["bijgewerkt"],
          "author": {"@type": "Organization", "name": "HondenvoerDeal.nl", "url": SITE},
          "publisher": {"@type": "Organization", "name": "HondenvoerDeal.nl", "url": SITE},
          "mainEntityOfPage": url, "inLanguage": "nl-NL"}
    if a["gepubliceerd"] == a["bijgewerkt"]:
        datumregel = f"Gepubliceerd op {datum_nl(a['gepubliceerd'])}"
    else:
        datumregel = f"Bijgewerkt op {datum_nl(a['bijgewerkt'])}. Alle feiten nagekeken bij de bronnen onderaan."
    bronnen = "\n".join(f'    <li><a href="{e(B[k][0])}" rel="noopener" target="_blank">{e(B[k][1])}</a></li>' for k in a["bronnen"])
    eigen = ('\n    <li>Prijzen: eigen prijsvergelijking van HondenvoerDeal.nl, stand van 29 december 2026. Prijzen veranderen elke dag.</li>'
             if a.get("eigen_data") else "")
    return f"""<!DOCTYPE html>
<html lang="nl">
<head>
  <meta charset="UTF-8" />
  <link rel="icon" href="/favicon.svg" type="image/svg+xml"/>
  <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
  <title>{e(a['titel'])} | HondenvoerDeal.nl</title>
  <meta name="description" content="{e(a['beschrijving'])}"/>
  <link rel="canonical" href="{url}"/>
  <meta property="og:type" content="article"/>
  <meta property="og:title" content="{e(a['titel'])}"/>
  <meta property="og:description" content="{e(a['beschrijving'])}"/>
  <meta property="og:url" content="{url}"/>
  <meta property="og:image" content="{foto(a['foto'], 1200, 630, 80).replace('&auto=format', '')}"/>
  <script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script>
  <link rel="preconnect" href="https://fonts.googleapis.com"/>
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@300;400;500;600;700;800;900&display=swap" rel="stylesheet"/>
  <style>
{CSS}
  </style>
  <script defer src="/js/meten.js"></script>
</head>
<body>
<header>
  <div class="header-inner">
    <a class="logo" href="/"><span class="logo-paw">🐾</span><span style="display:flex;align-items:baseline"><span class="logo-hondenvoer">Hondenvoer</span><span style="color:var(--groen-licht);font-weight:900">.</span><span class="logo-deal">Deal</span><span class="logo-nl">.nl</span></span></a>
    <nav><a href="/" class="nav-home">Home</a><a href="/blog.html">Blog</a><a href="/over-ons.html">Over ons</a><a href="/zo-vergelijken-wij">Zo vergelijken wij</a></nav>
  </div>
</header>

<article class="artikel-wrap">
  <span class="artikel-tag">{e(a['tag'])}</span>
  <h1>{e(a['titel'])}</h1>
  <p class="artikel-datum">{datumregel}</p>

  <div class="artikel-hero">
    <img src="{foto(a['foto'], 800, 340, 80)}" alt="{e(a['alt'])}" width="800" height="340" loading="eager"/>
  </div>

  <p class="artikel-intro">{a['intro']}</p>
{a['inhoud'].rstrip()}

  <section class="bronnen">
    <h2>Bronnen</h2>
    <ul>
{bronnen}{eigen}
    </ul>
  </section>
</article>

<footer>
<!--FOOTER:START-->
<!-- De build (scripts/build-data.js, lib/paginas.js) vult hier de centrale footer in -->
<!--FOOTER:END-->
</footer>
{TRADETRACKER}
</body>
</html>
"""

def controleer(a):
    tekst = a["titel"] + a["beschrijving"] + a["intro"] + a["inhoud"]
    zichtbaar = re.sub(r"<[^>]+>", " ", tekst)
    for teken in ["—", "–"]:
        if teken in zichtbaar:
            raise SystemExit(f"{a['slug']}: gedachtestreepje gevonden: ...{zichtbaar[max(0, zichtbaar.find(teken) - 40):zichtbaar.find(teken) + 40]}...")
    for k in a["bronnen"]:
        if k not in B: raise SystemExit(f"{a['slug']}: onbekende bron {k}")
    for link in re.findall(r'href="(/[^"]*)"', a["inhoud"]):
        pad = link.split("#")[0]
        if pad.startswith("/blog/") and not os.path.exists(os.path.join(REPO, pad.lstrip("/"))) and pad[6:-5] not in SLUGS:
            raise SystemExit(f"{a['slug']}: link naar onbekend bericht {pad}")
    if len(a["beschrijving"]) > 170: print(f"  let op: beschrijving {a['slug']} is {len(a['beschrijving'])} tekens")

ARTIKELEN = A1 + A2 + A3
SLUGS = {a["slug"] for a in ARTIKELEN}
for a in ARTIKELEN:
    controleer(a)
    with open(os.path.join(REPO, "blog", a["slug"] + ".html"), "w", encoding="utf-8", newline="\n") as f:
        f.write(render(a))
    woorden = len(re.sub(r"<[^>]+>", " ", a["intro"] + a["inhoud"]).split())
    print(f"{a['slug']}: {woorden} woorden")
with open(os.path.join(os.path.dirname(__file__), "kaarten.json"), "w", encoding="utf-8") as f:
    json.dump([{k: a[k] for k in ("slug", "titel", "kaart", "tag", "foto", "alt", "gepubliceerd")} for a in ARTIKELEN], f, ensure_ascii=False, indent=1)
