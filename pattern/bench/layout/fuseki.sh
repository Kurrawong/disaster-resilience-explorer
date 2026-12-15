#!/usr/bin/env bash
# The index-layout benchmark's Fuseki (README.md in this directory).
#
#   fuseki.sh index b   build layout B's (or C's) Lucene indexes in volume kg-idxbench
#   fuseki.sh start a   serve layout A, B or C as container idx-bench-fuseki
#   fuseki.sh stop      remove the container
#
# Volume kg-idxbench is a copy of kg-fuseki, so the KG plane's own Fuseki keeps running. All
# layouts read the same TDB2 directory; each has its own Lucene directories. One container runs
# at a time, with the same CPU, memory and heap limits for both.
set -euo pipefail
cd "$(dirname "$0")"
IMG=${FUSEKI_IMAGE:-ghcr.io/kurrawong/fuseki-lucene-shacl:sha-ff15690}
NAME=idx-bench-fuseki
CPUS=${BENCH_CPUS:-6}

case "${1:-}" in
index)
  layout=${2:?layout a, b or c}
  t0=$SECONDS
  docker run --rm --cpus "$CPUS" --memory 8g -e JAVA_TOOL_OPTIONS=-Xmx4g \
    -v kg-idxbench:/data -v "$PWD/config-$layout.ttl:/config.ttl:ro" --entrypoint java "$IMG" \
    -cp /fuseki/jena-fuseki-server.jar org.apache.jena.query.text.cmd.shacltextindexer --desc=/config.ttl 2>&1 \
    | grep -E "complete|ERROR|Exception" || true
  echo "indexer seconds: $((SECONDS - t0))"
  docker run --rm -v kg-idxbench:/data alpine:3.22 sh -c 'du -sb /data/Lucene-* /data/Taxonomy-*'
  ;;
start)
  layout=${2:?layout a, b or c}
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  docker run -d --name "$NAME" --network kg-pattern_default --cpus "$CPUS" --memory 10g \
    -e JAVA_TOOL_OPTIONS=-Xmx6g -v kg-idxbench:/data -v "$PWD/config-$layout.ttl:/config.ttl:ro" \
    -p 127.0.0.1:3340:3030 "$IMG" >/dev/null
  for _ in $(seq 120); do
    curl -fs -o /dev/null 'http://127.0.0.1:3340/pattern/sparql?query=ASK%7B%7D' && { echo "layout $layout up"; exit 0; }
    sleep 1
  done
  echo "layout $layout did not start" >&2; docker logs --tail 30 "$NAME" >&2; exit 1
  ;;
stop)
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  ;;
*)
  echo "usage: $0 index a|b|c | start a|b|c | stop" >&2; exit 2 ;;
esac
