#!/usr/bin/env bash
# Start the WrappedLab API (port 8000) and web app (port 3000) together. Ctrl+C stops both.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"

command -v uv >/dev/null || { echo "uv is required: https://docs.astral.sh/uv/"; exit 1; }
command -v npm >/dev/null || { echo "Node.js / npm is required"; exit 1; }

[ -d "$ROOT/Frontend/node_modules" ] || (cd "$ROOT/Frontend" && npm install)
(cd "$ROOT/Backend" && uv sync -q)

trap 'kill 0' EXIT INT TERM
(cd "$ROOT/Backend" && uv run uvicorn app.main:app --port 8000 --reload) &
(cd "$ROOT/Frontend" && npm run dev) &
echo
echo "  WrappedLab →  http://localhost:3000   (API: http://localhost:8000/docs)"
echo
wait
