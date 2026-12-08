#!/usr/bin/env bash
# Print systemd drop-ins that size Rewind's memory limits to this machine. deploy.sh runs it on
# the server each deploy, so resizing the VM only needs a redeploy.
# Usage: limits.sh <api|web> [mem_total_mb] [cpus]   (defaults: this machine)
set -euo pipefail

unit=${1:?usage: limits.sh <api|web> [mem_total_mb] [cpus]}
mem_mb=${2:-$(awk '/^MemTotal:/ {print int($2 / 1024)}' /proc/meminfo)}
cpus=${3:-$(nproc)}

# On a 1 GB VM a 350 MB DuckDB cap held a heavy 10-year history (API peak ~430 MB) with room for
# Node and the OS. With more RAM, give DuckDB 40% and keep the rest for Python, Node and cache.
if [ "$mem_mb" -lt 2048 ]; then
  duck_mb=350
  node_mb=192
else
  duck_mb=$((mem_mb * 40 / 100))
  node_mb=512
fi

echo "# Written by deploy/limits.sh for ${mem_mb} MB RAM, ${cpus} CPUs. Redeploy after resizing."
echo "[Service]"
case "$unit" in
  api)
    echo "Environment=WRAPPED_DUCKDB_MEMORY_LIMIT=${duck_mb}MB"
    echo "Environment=WRAPPED_DUCKDB_THREADS=${cpus}"
    ;;
  web)
    echo "Environment=NODE_OPTIONS=--max-old-space-size=${node_mb}"
    ;;
  *)
    echo "unknown unit: $unit" >&2
    exit 1
    ;;
esac
