#!/usr/bin/env bash
# Benchmark Fuseki and QLever on the same recorded app calls, and write the results to OUT:
#   cold.json        each call once, after both stores start with an empty page cache
#   warm.json        each call 5 more times straight after
#   throughput.jsonl calls per second and latency with 1, 4 and 16 clients, 60 s each, per store
#   summary.json     p50 and p95 of the cold and warm times, and the throughput lines
#
#   sudo pattern/kg/qlever/bench.sh QLEVER_DIR FUSEKI_VOLUME CALLS.json OUT
#
# Run as root: it drops the page cache. Each store gets BENCH_CPUS (4) and BENCH_MEMORY (16g);
# Fuseki has a 6 GB heap, as on the site VM, and QLever 12 GB of query memory. QLever runs with its
# result cache off (QLEVER_CACHE 0 B): with it on, a warm call that repeats a query is answered from
# the cache, which measures repetition, and an app rarely sends the same query twice in a row.
# Fuseki has no result cache. Warm here means the page cache holds what the cold run read. The QLever queries use
# sqlib constant parameters (?000w1), which need a sqlib build that has them (SQLIB_BENCH_IMAGE).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
idx=$(cd "$1" && pwd); vol=$2; calls=$(cd "$(dirname "$3")" && pwd)/$(basename "$3"); out=$(mkdir -p "$4" && cd "$4" && pwd)
cpus=${BENCH_CPUS:-4} mem=${BENCH_MEMORY:-16g}
fuseki_image=${FUSEKI_IMAGE:-ghcr.io/kurrawong/fuseki-lucene-shacl:sha-ff15690}
sqlib_image=${SQLIB_BENCH_IMAGE:-ghcr.io/recalcitrantsupplant/sqlib:sha-f9d30542a076}
node() { docker run --rm --network host -e OUT -e DUMP -v "$here/..:/kg:ro" -v "$calls:/calls.json:ro" -v "$out:/out" -w /kg/qlever node:22-alpine node "$@"; }

stop() { docker rm -f drx-fuseki drx-qlever drx-sqlib-bench >/dev/null 2>&1 || true; }
start() {
  stop
  sync; echo 3 > /proc/sys/vm/drop_caches
  docker run -d --name drx-sqlib-bench --network host -e HTTP_PORT=3046 -e HTTP_HOST=127.0.0.1 -e SQLIB_AUTH_MODE=disabled "$sqlib_image" >/dev/null
  docker run -d --name drx-fuseki -p 127.0.0.1:3331:3030 --memory "$mem" --cpus "$cpus" -e JAVA_TOOL_OPTIONS=-Xmx6g \
    -v "$vol:/data" -v "$here/../config.ttl:/config.ttl:ro" "$fuseki_image" >/dev/null
  QLEVER_CPUS=$cpus QLEVER_MEMORY=$mem QLEVER_QUERY_MEMORY=${QLEVER_QUERY_MEMORY:-12G} \
    QLEVER_CACHE=${QLEVER_CACHE:-0 B} "$here/serve.sh" "$idx" 7401
  for _ in $(seq 1 300); do
    curl -sf -m 2 http://127.0.0.1:3331/pattern/sparql --data-urlencode 'query=ASK{}' >/dev/null &&
      curl -sf -m 2 http://127.0.0.1:3046/health >/dev/null && return 0
    sleep 1
  done
  echo "the stores did not start" >&2; docker logs --tail 30 drx-fuseki >&2; exit 1
}

start
OUT=/out/cold.json DUMP=/out/queries.json node compare.mjs /calls.json 1 > "$out/cold.log"
OUT=/out/warm.json node compare.mjs /calls.json 5 > "$out/warm.log"
: > "$out/throughput.jsonl"
for store in fuseki qlever; do
  for c in 1 4 16; do node throughput.mjs /out/queries.json "$store" "$c" 60 >> "$out/throughput.jsonl"; done
done
stop
python3 - "$out" <<'PY'
import json, sys, statistics
out = sys.argv[1]
def pct(xs, p): xs = sorted(xs); return round(xs[min(len(xs) - 1, int(p * len(xs)))]) if xs else None
s = {}
for kind in ('cold', 'warm'):
    rows = [r for r in json.load(open(f'{out}/{kind}.json')) if 'error' not in r]
    for store in ('fuseki', 'qlever'):
        ms = [m for r in rows for m in r[f'{store}Ms']]
        s[f'{kind}-{store}'] = {'calls': len(ms), 'p50': pct(ms, .5), 'p95': pct(ms, .95), 'mean': round(statistics.mean(ms)) if ms else None}
    s[f'{kind}-errors'] = sum(1 for r in json.load(open(f'{out}/{kind}.json')) if 'error' in r)
s['throughput'] = [json.loads(l) for l in open(f'{out}/throughput.jsonl')]
json.dump(s, open(f'{out}/summary.json', 'w'), indent=1)
print(json.dumps(s, indent=1))
PY
