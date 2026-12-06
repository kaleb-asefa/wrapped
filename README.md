# Rewind

Your whole Spotify history, decoded. Upload a Spotify **Extended Streaming History** export and get
charts, rank races, moods, genres, habits and a story-mode Wrapped for any period.

```
Frontend/   React 19 · TanStack Start/Router/Query · Tailwind 4 · Recharts · Motion
Backend/    Python 3.13 · FastAPI · DuckDB · httpx (uv-managed)
```

## Quick start

Requirements: [uv](https://docs.astral.sh/uv/) and Node.js 20+.

```bash
./dev.sh            # installs deps on first run, starts API :8000 + web :3000
```

Open http://localhost:3000, then upload your export (the `.zip` or the
`Streaming_History_Audio_*.json` files).

Run them separately if you prefer:

```bash
cd Backend  && uv run uvicorn app.main:app --port 8000 --reload
cd Frontend && npm run dev
```

The web app proxies `/api/*` to the API (`API_PROXY_TARGET`, default `http://127.0.0.1:8000`).
Interactive API docs: http://localhost:8000/docs

## Features

| Page | What's in it |
| --- | --- |
| **Overview** | Hours, streams, unique tracks/artists, active days with % change vs. the previous period · top artist / track / album / genre · calendar heatmap per year · monthly trend · hour & weekday charts · biggest day, longest streak, most-skipped artist & track · fun facts |
| **Charts** | Top artists, tracks, albums and genres by minutes or streams · Top 10/20/50/100/All list sizes (All streams in as you scroll) · ▲▼ rank moves and NEW badges · Raw / Weighted ranking · podium · search & paging · share-card PNG · CSV export · 8 superlatives (obsession of the day, binges, most / never skipped, late-night anthems, day starters, one-song wonders, weekend mode) |
| **Played** | Picked vs Played: what you started yourself next to what played (shuffle and autoplay count less, skips not at all) · most played vs most chosen · raw → weighted slope chart · songs carried by shuffle and your real go-tos · genres, sound, era, mainstream and time of day both ways |
| **Explore** | 10 chapters (each loads only when scrolled to): animated rank-velocity race with a sliding camera & smoothly eased bar race · listening clock, chronotype, streaks · mood map, pace & vibe · genres, mainstream score, taste range, release decades, hidden gems · shuffle/skip personality, sessions, on repeat, why tracks start/end · discovery, comebacks, trending up, always on rotation · year cards, music age, time machine · genre mix, mood drift, day vs night · tempo, keys, danceable/energetic/happy/sad · inner circle, album commitment, deepest cuts |
| **Wrapped** | Story-mode slides with listening personality (5 spectrums + archetype), downloadable summary card |
| **Artist / Album / Track** | Rank, share, first/last play, monthly timeline, hour & weekday patterns, top tracks/albums, genres, audio features, 30s preview |
| **Compare** | Any two periods side by side: totals with deltas, top 10s, listening clock, overlap |
| **Search** | ⌘K / `/` command palette across your whole library |

Every page respects the period picker: all time, last 30/90/180/365 days, or any year.

## How it works

* **Import:** `Backend/app/ingest.py` reads extended (`Streaming_History_Audio_*`, `endsong_*`) and
  account-data (`StreamingHistory_music_*`, `..._podcast_*`) formats, from loose files or a zip.
  Video files are skipped, timestamps are converted to the uploader's timezone, and duplicates are
  ignored so re-uploading is safe.
* **Storage:** one DuckDB file (`Backend/data/wrapped.duckdb`). Each browser gets an anonymous
  session id (`X-Session` header); sessions idle for 30 days are deleted at startup.
* **Enrichment** (background, free, no API keys): ReccoBeats → audio features + popularity,
  Deezer → release dates, BPM, artwork, previews, MusicBrainz → genres. Results are cached and
  shared across sessions. The header shows progress; Sound/Taste chapters fill in automatically.
* **Images:** `/api/img/{track,artist,album}` resolves art (Spotify oEmbed / Deezer), caches it and
  redirects; `?raw=1` proxies bytes so share cards can be exported as PNG.

## Production

To run it on a server (Azure VM, any Ubuntu VPS), follow [deploy/README.md](deploy/README.md).
By hand:

```bash
cd Backend  && uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1
cd Frontend && VITE_SITE_URL=https://your.domain API_PROXY_TARGET=http://127.0.0.1:8000 npm run build && PORT=3000 node .output/server/index.mjs
```

`API_PROXY_TARGET` and `VITE_SITE_URL` are baked in at build time. `VITE_SITE_URL` is the public
address; link previews (WhatsApp, X, Discord, iMessage) need it to show the `og.jpg` card. Keep the API on a single worker (DuckDB is single-writer). Settings: see `Backend/.env.example`.

## Development

```bash
cd Backend  && uv run pytest && uv run ruff check app tests
cd Frontend && npm test && npm run lint && npx tsc --noEmit
```

Tests use a small generated history. To also run every endpoint against a real export:
`WRAPPED_TEST_EXPORT=/path/to/export-folder uv run pytest`. Keep personal exports out of git
(`Data_Spotify/` is ignored).
