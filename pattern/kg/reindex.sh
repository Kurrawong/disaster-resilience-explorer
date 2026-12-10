#!/usr/bin/env bash
# Rebuild only the Lucene index from the loaded TDB2 (after a config.ttl
# change), with Fuseki stopped. Prints the seconds and the index size.
set -euo pipefail
cd "$(dirname "$0")"
IMG=${FUSEKI_IMAGE:-ghcr.io/kurrawong/fuseki-lucene-shacl:sha-ff15690}
docker compose stop fuseki >/dev/null
docker run --rm -v kg-fuseki:/data alpine:3.22 sh -c 'rm -rf /data/Lucene-features /data/Taxonomy-features /data/Lucene-documents /data/Taxonomy-documents /data/Lucene-addresses /data/Taxonomy-addresses'
t0=$SECONDS
docker run --rm -e JAVA_TOOL_OPTIONS="${LOAD_JAVA_OPTS:--Xmx4g}" -v kg-fuseki:/data -v "$PWD/config.ttl:/config.ttl:ro" --entrypoint java "$IMG" \
  -cp /fuseki/jena-fuseki-server.jar org.apache.jena.query.text.cmd.shacltextindexer --desc=/config.ttl 2>&1 | grep -E "complete|ERROR|Exception" || true
t1=$SECONDS
echo "indexer seconds: $((t1 - t0))"
docker run --rm -v kg-fuseki:/data alpine:3.22 du -sb /data/Lucene-features /data/Taxonomy-features /data/Lucene-documents /data/Taxonomy-documents /data/Lucene-addresses /data/Taxonomy-addresses
docker compose start fuseki >/dev/null
