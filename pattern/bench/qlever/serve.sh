#!/usr/bin/env bash
# Serve the benchmark's QLever index on 127.0.0.1:7111 (container asgs-bench-qlever), with the
# text index and, unless --no-views is given, the materialized views preloaded.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
dir="${BENCH_DATA:-$HOME/pattern-data/bench}/qlever"
cpus="${BENCH_CPUS:-6}"
image="adfreiburg/qlever@sha256:7493ffcb541955d1b28149b84fdaff7f44a079544824203330e623e738cf6db9"
views=(-l $(python3 -I "$here/views.py" names))
[ "${1:-}" = "--no-views" ] && views=()
docker rm -f asgs-bench-qlever >/dev/null 2>&1 || true
docker run -d --name asgs-bench-qlever --user "$(id -u):$(id -g)" -v "$dir:/index" -w /index \
  -p 127.0.0.1:7111:7001 --network kg-pattern_default --network-alias asgs-bench-qlever --memory 12g --cpus "$cpus" --entrypoint qlever-server "$image" \
  -i index -p 7001 -j 8 -m 8G -c 2G -s 120s -a asgs_bench_local -t \
  --enable-materialized-view-query-rewrite false "${views[@]}" >/dev/null
for _ in $(seq 1 180); do
  curl -sf -m 2 "http://127.0.0.1:7111/?query=ASK%7B%7D" >/dev/null && exit 0
  sleep 1
done
echo "QLever did not start" >&2; docker logs --tail 30 asgs-bench-qlever >&2; exit 1
