#!/usr/bin/env bash
# Benchmark Fuseki and QLever on the same recorded app calls (CALLS.json, capture.cjs), each distinct
# call counted once, under three loads, as defined in the ts-benchmarking repository:
#   cold  both stores restarted with an empty OS page cache, then every call once, in session order.
#         The first calls find nothing cached; later ones find what earlier calls read.
#   warm  the load that stands for a running service. Both stores restarted, then for each store
#         alone: every file of its data read once into the page cache, every call varied (other
#         search words, boxes moved 0.013°) run 5 times so the JIT and the caches of shared parts
#         are warm, then every call once in a random order. No measured call has run before, so
#         QLever's result cache cannot answer one from its own earlier result.
#   hot   after warm, every call once unmeasured and 5 times measured, back to back: a repeated query,
#         which QLever answers from its result cache.
# and throughput: calls per second with 1, 4 and 16 clients, 60 s each, per store, over the calls
# in queries.json. They repeat, so QLever runs it with its result cache off (QLEVER_CACHE 0 B).
#
#   sudo pattern/kg/qlever/bench.sh QLEVER_DIR FUSEKI_VOLUME CALLS.json OUT
#
# OUT gets cold.json, warm-STORE.json, hot-STORE.json, queries.json, throughput.jsonl and
# summary.json (p50, p95 and mean per load and store). Run as root: it drops the page cache. Each
# store gets BENCH_CPUS (4) and BENCH_MEMORY (16g). Fuseki has a 6 GB heap, as on the site VM, and
# no result cache. QLever has 12 GB of query memory and a 2 GB result cache. The QLever queries use
# sqlib constant parameters (?000w1), which need a sqlib build that has them (SQLIB_BENCH_IMAGE).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
idx=$(cd "$1" && pwd); vol=$2; calls=$(cd "$(dirname "$3")" && pwd)/$(basename "$3"); out=$(mkdir -p "$4" && cd "$4" && pwd)
cpus=${BENCH_CPUS:-4} mem=${BENCH_MEMORY:-16g}
fuseki_image=${FUSEKI_IMAGE:-ghcr.io/kurrawong/fuseki-lucene-shacl:sha-ff15690}
sqlib_image=${SQLIB_BENCH_IMAGE:-ghcr.io/recalcitrantsupplant/sqlib:sha-f9d30542a076}
node() { docker run --rm --network host -e OUT -e DUMP -v "$here/..:/kg:ro" -v "$calls:/calls.json:ro" -v "$out:/out" -w /kg/qlever node:22-alpine node "$@"; }

stop() { docker rm -f drx-fuseki drx-qlever drx-sqlib-bench >/dev/null 2>&1 || true; }
# start [drop] [QLever cache]: start the three containers, with an empty page cache if "drop".
start() {
  stop
  if [[ ${1:-} == drop ]]; then sync; echo 3 > /proc/sys/vm/drop_caches; fi
  docker run -d --name drx-sqlib-bench --network host -e HTTP_PORT=3046 -e HTTP_HOST=127.0.0.1 -e SQLIB_AUTH_MODE=disabled "$sqlib_image" >/dev/null
  docker run -d --name drx-fuseki -p 127.0.0.1:3331:3030 --memory "$mem" --cpus "$cpus" -e JAVA_TOOL_OPTIONS=-Xmx6g \
    -v "$vol:/data" -v "$here/../config.ttl:/config.ttl:ro" "$fuseki_image" >/dev/null
  QLEVER_CPUS=$cpus QLEVER_MEMORY=$mem QLEVER_QUERY_MEMORY=${QLEVER_QUERY_MEMORY:-12G} QLEVER_CACHE=${2:-2G} "$here/serve.sh" "$idx" 7401
  for _ in $(seq 1 300); do
    curl -sf -m 2 http://127.0.0.1:3331/pattern/sparql --data-urlencode 'query=ASK{}' >/dev/null &&
      curl -sf -m 2 http://127.0.0.1:3046/health >/dev/null && return 0
    sleep 1
  done
  echo "the stores did not start" >&2; docker logs --tail 30 drx-fuseki >&2; exit 1
}
files() { case $1 in fuseki) docker volume inspect -f '{{.Mountpoint}}' "$vol" ;; qlever) echo "$idx" ;; esac; }

start drop
DISTINCT=1 OUT=/out/cold.json DUMP=/out/queries.json node compare.mjs /calls.json 1 > "$out/cold.log"
start
for store in fuseki qlever; do
  find "$(files $store)" -type f -exec cat {} + > /dev/null
  STORES=$store DISTINCT=1 VARIANT=1 OUT=/out/warmup-$store.json node compare.mjs /calls.json 5 > /dev/null
  STORES=$store DISTINCT=1 SHUFFLE=1 OUT=/out/warm-$store.json node compare.mjs /calls.json 1 > "$out/warm-$store.log"
  STORES=$store DISTINCT=1 WARMUP_RUNS=1 OUT=/out/hot-$store.json node compare.mjs /calls.json 5 > "$out/hot-$store.log"
done
start keep "0 B"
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
for load in ('cold', 'warm', 'hot'):
    for store in ('fuseki', 'qlever'):
        rows = json.load(open(f'{out}/{load}.json' if load == 'cold' else f'{out}/{load}-{store}.json'))
        ms = [m for r in rows if 'error' not in r for m in r[f'{store}Ms']]
        s[f'{load}-{store}'] = {'calls': len(ms), 'errors': sum(1 for r in rows if 'error' in r),
                                'p50': pct(ms, .5), 'p95': pct(ms, .95), 'mean': round(statistics.mean(ms)) if ms else None}
s['throughput'] = [json.loads(l) for l in open(f'{out}/throughput.jsonl')]
json.dump(s, open(f'{out}/summary.json', 'w'), indent=1)
print(json.dumps(s, indent=1))
PY
