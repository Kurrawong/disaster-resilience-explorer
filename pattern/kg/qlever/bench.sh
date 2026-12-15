#!/usr/bin/env bash
# Benchmark Fuseki and QLever on visitor sessions with distinct arguments (pool.py), one store at a
# time, each held to the site VM's CPUs and memory. Decision bench-warm-disjoint-mixed-warmup in the
# pm project spatial-kg-pattern. pool.py writes three sets of sessions that share no call:
#   A  warm-up traffic, never measured;
#   B  the measured calls;
#   C  throughput traffic.
# Every load starts from a restarted store and an empty OS page cache, so a store's caches hold only
# what that load's own calls put there:
#   cold        every call of B once, in a random order.
#   warm        every session of set A replayed from WARMUP_CLIENTS clients, so both stores get the
#               same warm-up traffic (WARMUP_SECONDS, default 0, can cap it), then every call of B
#               once, in a random order. No measured call ran before,
#               except calls every session makes (the statistics list, place types, labels of codes),
#               which pool.py marks "shared" and the summary reports apart.
#   hot         after warm, HOT_CALLS calls of B once unmeasured and 5 times measured, back to back.
#   throughput  the warm-up again, then set C as whole sessions from 1, 4 and 16 clients, STREAM_SECONDS
#               each, each run taking the sessions after the last; `exhausted` says C ran out.
#
#   pattern/kg/qlever/bench.sh QLEVER_DIR FUSEKI_VOLUME SETS_DIR OUT
#
# SETS_DIR is pool.py's OUT_DIR. OUT gets {A,B,C}.dump.json (each call's text for each store),
# cold-, warm-, hot-STORE.json (each call's time), warmup.jsonl, throughput.jsonl and summary.json.
# Each store gets BENCH_CPUS (2) and BENCH_MEMORY (16g), its page cache included, as on the site VM
# (Standard_L2as_v4). Fuseki has FUSEKI_HEAP (6g), as on the site VM, and no result cache. QLever
# has QLEVER_QUERY_MEMORY (12G) and keeps its own result cache, which shares that memory
# (QLEVER_CACHE, default "default"). The QLever queries use sqlib constant parameters (?000w1), which
# need a sqlib build that has them (SQLIB_BENCH_IMAGE). Dropping the page cache runs a privileged
# container, and affects the whole machine.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
idx=$(cd "$1" && pwd); vol=$2; sets=$(cd "$3" && pwd); out=$(mkdir -p "$4" && cd "$4" && pwd)
cpus=${BENCH_CPUS:-2} mem=${BENCH_MEMORY:-16g}
warm_s=${WARMUP_SECONDS:-0} warm_c=${WARMUP_CLIENTS:-$cpus} stream_s=${STREAM_SECONDS:-60} hot_n=${HOT_CALLS:-100}
fuseki_image=${FUSEKI_IMAGE:-ghcr.io/kurrawong/fuseki-lucene-shacl:sha-ff15690}
sqlib_image=${SQLIB_BENCH_IMAGE:-ghcr.io/recalcitrantsupplant/sqlib:sha-e1045605e569}
node() { docker run --rm --network host -e OUT -e DUMP -e DRY -e START -e REPS -e WARMUP_RUNS -e LIMIT -e SHUFFLE \
  -v "$here/..:/kg:ro" -v "$sets:/sets:ro" -v "$out:/out" -w /kg/qlever node:22-alpine node "$@"; }

stop() { docker rm -f drx-fuseki drx-qlever >/dev/null 2>&1 || true; }
drop() { sync; docker run --rm --privileged --user 0 --entrypoint sh node:22-alpine -c 'sync; echo 3 > /proc/sys/vm/drop_caches'; }
# start STORE: restart STORE alone, with an empty page cache.
start() {
  stop; drop
  case $1 in
    fuseki)
      docker run -d --name drx-fuseki -p 127.0.0.1:3331:3030 --memory "$mem" --memory-swap "$mem" --cpus "$cpus" \
        -e JAVA_TOOL_OPTIONS="-Xmx${FUSEKI_HEAP:-6g}" -v "$vol:/data" -v "$here/../config.ttl:/config.ttl:ro" "$fuseki_image" >/dev/null
      for _ in $(seq 1 300); do
        curl -sf -m 2 http://127.0.0.1:3331/pattern/sparql --data-urlencode 'query=ASK{}' >/dev/null && return 0
        sleep 1
      done
      echo "Fuseki did not start" >&2; docker logs --tail 30 drx-fuseki >&2; exit 1 ;;
    qlever)
      QLEVER_CPUS=$cpus QLEVER_MEMORY=$mem QLEVER_QUERY_MEMORY=${QLEVER_QUERY_MEMORY:-12G} QLEVER_CACHE=${QLEVER_CACHE:-default} \
        "$here/serve.sh" "$idx" 7401 >/dev/null ;;
  esac
}
warmup() { node drive.mjs stream "/out/A.dump.json" "$1" "$warm_c" "$warm_s" | sed "s/^{/{\"load\":\"$2\",/" >> "$out/warmup.jsonl"; }

# The query texts, through sqlib's /substitute, as in compare.mjs.
docker rm -f drx-sqlib-bench >/dev/null 2>&1 || true
docker run -d --name drx-sqlib-bench --network host -e HTTP_PORT=3046 -e HTTP_HOST=127.0.0.1 -e SQLIB_AUTH_MODE=disabled "$sqlib_image" >/dev/null
for _ in $(seq 1 60); do curl -sf -m 2 http://127.0.0.1:3046/health >/dev/null && break; sleep 1; done
for s in A B C; do DRY=1 DUMP=/out/$s.dump.json OUT=/dev/null node compare.mjs "/sets/$s.calls.json" 1 > /dev/null; done
docker rm -f drx-sqlib-bench >/dev/null

: > "$out/warmup.jsonl"; : > "$out/throughput.jsonl"
for store in fuseki qlever; do
  start $store
  node drive.mjs measure /out/B.dump.json $store "/out/cold-$store.json"
  start $store
  warmup $store warm
  node drive.mjs measure /out/B.dump.json $store "/out/warm-$store.json"
  LIMIT=$hot_n REPS=5 WARMUP_RUNS=1 node drive.mjs measure /out/B.dump.json $store "/out/hot-$store.json"
  start $store
  warmup $store throughput
  next=0
  for c in 1 4 16; do
    line=$(START=$next node drive.mjs stream /out/C.dump.json $store $c "$stream_s")
    echo "$line" >> "$out/throughput.jsonl"
    next=$(jq -r .next <<< "$line")
  done
done
stop

python3 - "$out" "$sets" <<'PY'
import json, sys, statistics
out, sets = sys.argv[1], sys.argv[2]
def pct(xs, p): xs = sorted(xs); return round(xs[min(len(xs) - 1, int(p * len(xs)))]) if xs else None
def stats(rows):
    ms = [m for r in rows if 'error' not in r for m in r['ms']]
    return {'calls': len(rows), 'errors': sum(1 for r in rows if 'error' in r), 'p50': pct(ms, .5), 'p95': pct(ms, .95),
            'max': round(max(ms)) if ms else None, 'mean': round(statistics.mean(ms)) if ms else None}
s = {'pool': json.load(open(f'{sets}/pool.json')), 'loads': {}, 'byKind': {}}
for load in ('cold', 'warm', 'hot'):
    for store in ('fuseki', 'qlever'):
        rows = json.load(open(f'{out}/{load}-{store}.json'))
        s['loads'][f'{load}-{store}'] = {'distinct': stats([r for r in rows if not r['repeat']]), 'shared': stats([r for r in rows if r['repeat']])}
        if load == 'warm':
            for k in sorted({r['name'] for r in rows}):
                s['byKind'].setdefault(k, {})[store] = stats([r for r in rows if r['name'] == k and not r['repeat']])
s['warmup'] = [json.loads(l) for l in open(f'{out}/warmup.jsonl')]
s['throughput'] = [json.loads(l) for l in open(f'{out}/throughput.jsonl')]
json.dump(s, open(f'{out}/summary.json', 'w'), indent=1)
print(json.dumps({k: v for k, v in s.items() if k != 'byKind'}, indent=1))
PY
