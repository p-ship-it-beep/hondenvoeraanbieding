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
- Brand recognition: `MERK_MAP` / `MERK_NAMEN` / `POPULARITEIT` in `lib/feeds.js`. Logos live in `logos/<slug>.(svg|png|webp)`; brands without a logo get a text tile. `logos/achtergrond.json` sets a background colour for logos with white lettering.
