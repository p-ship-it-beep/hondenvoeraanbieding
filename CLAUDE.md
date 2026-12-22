# HondenvoerDeal.nl

## Deployment

This repo is connected to GitHub (`p-ship-it-beep/hondenvoeraanbieding`, branch `main`), which is linked to Netlify for auto-deploy on push.

- After making changes, always commit and push to `main` automatically — do not ask for confirmation before pushing. The user has explicitly authorized this.
- Write clear, concise commit messages describing the change.

## Architecture

- Feeds are fetched at **build time**, not per visitor. `scripts/build-data.js` runs on every Netlify build, uses `lib/feeds.js` to download and parse all affiliate feeds (env vars `FEED_*`), and writes static files to `data/` (gitignored):
  - `data/merken.json`, `data/merk/<slug>.json`, `data/top-deals.json`, `data/build-rapport.json` (per-feed status + most common unknown brands).
  - It also fills the marked blocks (`<!--NAME:START-->…<!--NAME:END-->`) in `index.html` and `subpage.html` with the brands that currently have products. Only brands with products appear.
- If no feed returns any product the build fails on purpose, so Netlify keeps the previous deploy live.
- `netlify/functions/dagelijkse-update.js` is a scheduled function (05:00 UTC) that POSTs to `BUILD_HOOK_URL` to refresh prices daily.
- `netlify/functions/deals.js` is only a live diagnostic (`?debug=1`); pages do not use it.
- Shops without an affiliate feed are crawled separately: `scripts/crawl-winkel.js <winkel>` (configs for huisdierenbazaar and pharmapets) runs nightly as a GitHub Action (`.github/workflows/crawl-winkels.yml`, 03:00 UTC, matrix per shop, respecting each shop's robots.txt crawl-delay) and commits `extern/<winkel>.json`. `lib/feeds.js` reads these as `bestand` feeds, takes brands from the file (`merkenUitFeed`) and adds UTM tags. If `FEED_<WINKEL>` is set (affiliate feed approved), that feed is used instead and the crawl file is ignored.
- Amazon.nl has no product feed; product data is only available through the Creators API, which requires 10 qualifying sales in the last 30 days. Until then: if `AMAZON_TAG` is set, the build fills the `AMAZON` blocks in the footers with the required disclosure and a `data-amazon-tag` attribute, and the brand and product pages show an Amazon search link with that tag. Never show Amazon prices that do not come from the API, and never crawl Amazon.
- Product linking (same product at several shops → one product with a price comparison): `lib/producten.js`, using `lib/verpakking.js` to read the pack from the name ("4 trays (48 x 410 g)" → `48x410`). Rules: same brand and same pack; characteristic words (flavour, texture, life stage, breed size, diet, line variants like "Special", Hill's codes like "c/d") must match, with synonyms; other words are weighted by rarity within the brand; at most one listing per shop per product (same shop only for duplicate listings); prices must be close. Equal EAN relaxes the word rules but never allows contradictions or mixing a mix pack with a single flavour. If one name's words are a subset of the other's, the extra words may be description but not a variant; a listing that fits two different products equally well is not linked. After changing either file, run `node scripts/test-koppeling.js`: it checks real cases from the feeds plus `test/koppeling-goud.json`, an answer key of 3,000+ offers judged by two independent reviewers (must stay at 0 wrong merges and ≥97% of duplicates found). Add a case for every new duplicate or wrong merge you fix.
- Zooplus quirks filtered in `lib/feeds.js` (`VOER_UITSLUIT`): "Bestel ook …" cross-sell listings (the item is the suggested product, not the named food) and the €2.29 can lid sold under the food's name ("Om luchtdicht af te sluiten").
- Analytics: every page loads `js/meten.js` in `<head>` (add it to new pages too). It loads Umami Cloud (cookieless, only counts on hondenvoerdeal.nl) and sends a `doorklik` event for every click on a link to another site, with `winkel` (from `data-winkel`, else the hostname), `pagina` and `merk` (from `data-merk` or the URL). All tracking goes through `meet()` in that file, so Google Analytics can be added there later.
- Brand recognition: `MERK_MAP` / `MERK_NAMEN` / `POPULARITEIT` in `lib/feeds.js`. Logos live in `logos/<slug>.(svg|png|webp)`; brands without a logo get a text tile. `logos/achtergrond.json` sets a background colour for logos with white lettering.
