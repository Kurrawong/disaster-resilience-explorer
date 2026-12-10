#!/usr/bin/env bash
# Load asgs-ed4.nq into the Fuseki volume and build the Lucene index offline
# (dec-fuseki-lucene-image). Stops Fuseki while it runs. Run from deploy/.
#   ./load-fuseki.sh ../out/asgs-ed4.nq
set -euo pipefail
NQ=$(realpath "${1:-../out/asgs-ed4.nq}")
IMG=ghcr.io/kurrawong/fuseki-lucene-shacl:sha-e2f4b0d
docker volume create asgs-fuseki >/dev/null
docker compose stop fuseki 2>/dev/null || true
docker run --rm -v asgs-fuseki:/data alpine sh -c 'rm -rf /data/DB /data/Lucene-regions /data/Taxonomy-regions'
docker run --rm -v asgs-fuseki:/data -v "$NQ:/load/data.nq:ro" --entrypoint java "$IMG" \
  -cp /fuseki/jena-fuseki-server.jar tdb2.tdbloader --loc /data/DB /load/data.nq
docker run --rm -v asgs-fuseki:/data -v "$PWD/fuseki/config.ttl:/config.ttl:ro" --entrypoint java "$IMG" \
  -cp /fuseki/jena-fuseki-server.jar org.apache.jena.query.text.cmd.shacltextindexer --desc=/config.ttl
docker compose up -d fuseki
