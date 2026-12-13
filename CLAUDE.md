# Rewind

Private analytics for a user's Spotify streaming history export. No accounts: each browser
gets an anonymous session id (`X-Session` header, stored in localStorage). All sessions share
one DuckDB file; sessions not visited for 30 days are deleted (checked daily).

## Stack

- **Backend** (`Backend/`): Python 3.13, FastAPI, DuckDB, httpx, orjson, pydantic-settings,
  managed with **uv**. Tooling: ruff, pytest.
- **Frontend** (`Frontend/`): React 19 + TypeScript (strict), TanStack Start / Router (file-based
  routes) / Query, Tailwind v4, shadcn/Radix UI (`src/components/ui/`), Recharts, Motion.
  Tooling: ESLint (with Prettier plugin), Prettier, Vitest + Testing Library.
- **Data**: `Backend/data/wrapped.duckdb` holds every session's plays plus shared enrichment
  caches (`track_meta`, `artist_meta`, `image_cache`).
- **Enrichment** (background, free public APIs, no keys): ReccoBeats (audio features,
  popularity, ISRC), Deezer (release dates, BPM, previews), MusicBrainz (genres).
- **Images**: `/api/img/{track,artist,album}` resolves art lazily, caches it and 302-redirects;
  `?raw=1` proxies the bytes so share cards can export to PNG.

User-facing overview and feature list: [README.md](README.md). Route conventions:
[Frontend/src/routes/README.md](Frontend/src/routes/README.md).

## Running

```bash
./dev.sh                                               # API on :8000 + web on :3000. Ctrl-C stops both.
cd Backend  && uv run uvicorn app.main:app --port 8000 --reload   # API alone
cd Frontend && npm run dev                             # web alone (proxies /api to :8000)
cd Backend  && uv run pytest && uv run ruff check app tests && uv run ruff format --check app tests
cd Frontend && npm test && npm run lint && npx tsc --noEmit
cd Frontend && npm run format                          # Prettier
```

- The web app proxies `/api/*` to `API_PROXY_TARGET` (default `http://127.0.0.1:8000`). It is
  baked in at build time.
- Run the API on **one worker** only: DuckDB is single-writer.
- Backend settings are `WRAPPED_*` env vars (`Backend/.env.example`, `app/config.py`). Set
  `WRAPPED_ENRICH_ENABLED=false` for offline/hermetic runs (the tests already do).
- Backend tests use a small generated history. To also hit every endpoint with a real export:
  `WRAPPED_TEST_EXPORT=/path/to/export-folder uv run pytest`.
- When a dev server is already running, inspect the DB on a **copy** of `data/wrapped.duckdb`
  (and its `.wal`) rather than opening the live file.

There is no CI. Run the backend and frontend checks above before calling work done.

## Parallel agents (worktrees)

Two long-lived worktrees let two agents work at the same time. The user's first prompt names
the tree (`tweaks` or `features`). Switch into it with `EnterWorktree` (`path`) before anything
else and do all work there. Don't create another worktree, and don't edit the other tree or the
main checkout (fast-forwarding `main` is the one exception).

| Tree | Path | Branch | For | API / web |
|---|---|---|---|---|
| tweaks | `.claude/worktrees/tweaks` | `worktree-tweaks` | small frontend tweaks, quick backend analysis | 8001 / 3001 |
| features | `.claude/worktrees/features` | `worktree-features` | new features | 8002 / 3002 |
| main checkout | `/home/kala/wrapped` | `main` | the user's own `./dev.sh` | 8000 / 3000 |

- **Start of a task:** the tree must be clean. Run `git rebase main` so you build on what the
  other agent already landed.
- **Run the app on your tree's ports, never `./dev.sh`** (it takes 8000/3000), e.g. for tweaks:
  `cd Backend && uv run uvicorn app.main:app --port 8001 --reload` and
  `cd Frontend && API_PROXY_TARGET=http://127.0.0.1:8001 npm run dev -- --port 3001`.
- Each tree has its own gitignored `Backend/data/` holding a copy of the main DB, plus its own
  `node_modules` and `.venv` (run `npm install` / `uv sync` if missing). Never point
  `WRAPPED_DATA_DIR` at another tree's DB: DuckDB is single-writer. To refresh the copy, stop
  your server and copy `/home/kala/wrapped/Backend/data/wrapped.duckdb*` over it.
- **Landing work:** commit, `git rebase main`, rerun the checks, then `ExitWorktree` (`keep`)
  and from the main checkout run `git merge --ff-only worktree-<tree>` (the harness refuses
  `git -C` into the main checkout from inside a worktree). If that refuses, `main` moved: re-enter,
  rebase again. Re-enter the tree with `EnterWorktree` (`path`) for the next task. Don't push
  unless asked. Keep the tree and branch afterwards.
- **Avoid collisions:** before editing shared files (`kit.tsx`, `viz.tsx`, `DESIGN.md`,
  `analytics/common.py`, `api.ts`), check what the other tree has committed but not landed
  (`git log main..worktree-<other> --stat`) and don't overlap.
- **Features:** one feature at a time; agree on the design (plan mode) before building, then
  land it in self-contained commits.

## Code style

### General
- Comments explain **why** (a reason, trade-off or workaround), not what.
- Don't over-engineer: no options or abstractions for a single caller. Extract shared code
  once there are real duplicates.
- Every behaviour change ships with a test. Fixes get a regression test.
- Ties in any ranked list need a stable, deterministic tie-breaker.

### Backend
- ruff must pass (line length 110, rules `E F I B UP`; E501 is off, so long SQL strings may
  stay unwrapped).
- Layout: endpoints live in `app/main.py`; analytics SQL in `app/analytics/` (`overview.py`,
  `explore.py`, `extras.py`, shared helpers in `common.py`). Import in `ingest.py`, storage and
  periods in `db.py`, background enrichment in `enrich.py`, image lookup in `images.py`, HTTP
  client and per-host rate limiters in `net.py`.
- Analytics functions take a `Ctx` (`db.session_ctx`), which materialises two temp tables:
  `pa` (all music plays of the session) and `p` (plays in the requested period). Query those,
  not `plays`, so the session/period filter is never repeated.
- Endpoints are `async` and run DuckDB/file work inside `run_in_threadpool` (via `_run`).
  Responses are plain dicts serialized by the orjson `JSON` response class.
- SQL-first: let DuckDB aggregate; Python shapes the result.
- **Never interpolate user input into SQL.** Use bound parameters. Only validated values and
  internal literals may be inlined. Whitelist enum-like params (`Literal` types, explicit
  checks) and reject unknown ones.
- Join on ids, never on names. If a name must be the key, canonicalize it with
  `db.fold_sql(...)` (case/accents/whitespace) and pick the display spelling with `arg_max`.
  Spotify exports spell some artists several ways (e.g. "GIVĒON" / "Giveon").
- Errors use `HTTPException` with a string `detail` (`{"detail": "..."}`): 400 for a
  missing/invalid session, 404 for unknown entities/chapters. Empty data is not an error:
  return zeros, empty lists or `null`.
- External APIs go through `net.get_json` / `net.get_text` so rate limits and retries apply.
  Never trust the first hit of a fuzzy search (Deezer): check that the artist (and title)
  match with `enrich.fold`, or resolve from a Spotify track id the user actually played.
- Image cache keys carry a version (`a2:`, `al2:`) and the image URLs a `v=` param
  (`IMG_VERSION` in `analytics/common.py`). Bump both when the lookup logic changes, so stale
  server caches and browser-cached redirects are dropped.

### Frontend
- Prettier: semicolons, double quotes, width 100, trailing commas. ESLint must be clean.
- TypeScript is strict with `noUncheckedIndexedAccess`; no `any` escapes.
- Named exports (`export function Foo`), function components only. Import app code via the
  `@/` alias; siblings via `./`. Type-only imports use `import type`.
- Pages are file-based routes in `src/routes/` (TanStack Start, not Next.js conventions).
  Shared UI in `src/components/` (`kit.tsx` building blocks, `viz.tsx` charts, Explore
  chapters in `chapters-*.tsx`, shadcn primitives in `ui/`); helpers in `src/lib/`.
  Never hand-edit `src/routeTree.gen.ts`.
- All API calls go through `api` / `useApi` (`src/lib/api.ts`), which adds the `X-Session`
  header. Query keys carry all state (path, period, params).
- Images via `<Cover>` (`components/kit.tsx`) and `imgSrc()`, never ad-hoc fetches.
- No `dangerouslySetInnerHTML`.
- Empty states are honest: no fake or sample numbers.
- UI copy is short and factual, no hype, each fact in one place.
- Layout, colour and per-page structure follow [Frontend/DESIGN.md](Frontend/DESIGN.md).

### Changing the API contract
The frontend's response types are hand-written. When a response shape changes, update the
backend, its tests and the matching TypeScript types/usages together, and commit backend +
frontend in one change.

## Git rules

- **Do not add a `Co-Authored-By: Claude ...` trailer to commits**, and do not add a
  "Generated with Claude Code" line to PR descriptions. Commits are authored by the user only.
- Conventional Commits with a scope: `fix(images): ...`, `feat(frontend): ...`,
  `refactor(...)`, `test: ...`, `chore: ...`. Subject is lowercase, imperative, no period.
- For non-trivial changes, the body explains the root cause, what changed, and how it was
  verified.
- Commit as you go, without waiting to be asked. Each time a self-contained piece of work
  is done and passing lint and tests (a finished component, a working fix, a refactor that
  stands on its own), commit it. Prefer several small, focused commits over one big one at
  the end, and don't commit half-finished or broken work just to checkpoint.
- Never commit `data/`, `Data_Spotify/`, `.env`, or DuckDB files.
