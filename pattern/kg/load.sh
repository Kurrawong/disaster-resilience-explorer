#!/usr/bin/env bash
# Load one or more N-Quads releases into the kg-fuseki volume and build the
# Lucene indexes (features, documents) offline, with Fuseki stopped. Prints and
# writes the timings and sizes to measurements/load.json. Run from pattern/kg/.
#   ./load.sh ~/pattern-data/release/ed4-pattern-1/asgs-pattern.nq.gz [~/text-data/release/ed4-text-1/asgs-text.nq.gz]
# KG_VOLUME (default kg-fuseki) is the Docker volume to build. Another name builds beside the running
# store, without stopping Fuseki; swap-volume.sh then moves it into kg-fuseki.
# FUSEKI_IMAGE overrides the image (build-fuseki-image.sh builds one from Kurrawong main).
# LOADER=xloader uses Jena's xloader (xload.sh) in place of tdb2.tdbloader's phased loader. On
# 16.7M quads and 4 cores it took 523 s against 150 s, and wrote 4.4 GB of TDB2 against 6.8 GB.
# Its sorts run outside Java, so XLOADER_JAVA_OPTS (default -Xmx2g) is lower than the phased heap.
set -euo pipefail
IMG=${FUSEKI_IMAGE:-ghcr.io/kurrawong/fuseki-lucene-shacl:sha-ff15690}
MOUNTS=() FILES=() BYTES=0 QUADS=0
# Each file mounts under its position, as two files can share a name (every study's area.nq.gz).
i=0
for f in "$@"; do
  abs=$(cd "$(dirname "$f")" && pwd)/$(basename "$f")
  i=$((i + 1))
  MOUNTS+=(-v "$abs:/load/$i-$(basename "$f"):ro"); FILES+=("/load/$i-$(basename "$f")")
  BYTES=$((BYTES + $(wc -c < "$abs"))); QUADS=$((QUADS + $(gzip -dc "$abs" | wc -l)))
done
# The heap must fit in Docker's memory: Docker Desktop on a Mac gave 6.2 GB, and -Xmx8g was killed (137).
JOPTS=${LOAD_JAVA_OPTS:--Xmx4g}
VOL=${KG_VOLUME:-kg-fuseki}
LIVE=$([[ $VOL == kg-fuseki ]] && echo 1 || echo 0)
OUT=measurements/load.json
mkdir -p measurements
docker volume create "$VOL" >/dev/null
[[ $LIVE == 1 ]] && { docker compose stop fuseki 2>/dev/null || true; }
docker run --rm -v "$VOL":/data alpine:3.22 sh -c 'rm -rf /data/DB /data/xload-tmp /data/Lucene-features /data/Taxonomy-features /data/Lucene-documents /data/Taxonomy-documents /data/Lucene-addresses /data/Taxonomy-addresses'
LOADER=${LOADER:-phased}
# Each loader and indexer container is held to 8 GiB with no swap and 4 CPUs (LOAD_LIMITS), so a run
# beside the live store cannot take the machine's memory.
read -r -a LIM <<< "${LOAD_LIMITS:---memory 8g --memory-swap 8g --cpus 4}"
t0=$(date +%s)
if [[ $LOADER == xloader ]]; then
  docker run --rm "${LIM[@]}" -e JAVA_TOOL_OPTIONS="${XLOADER_JAVA_OPTS:--Xmx2g}" -e THREADS="${XLOADER_THREADS:-2}" \
    -v "$VOL":/data -v "$PWD/xload.sh:/xload.sh:ro" "${MOUNTS[@]}" --entrypoint sh "$IMG" /xload.sh "${FILES[@]}"
else
  docker run --rm "${LIM[@]}" -e JAVA_TOOL_OPTIONS="$JOPTS" -v "$VOL":/data "${MOUNTS[@]}" --entrypoint java "$IMG" \
    -cp /fuseki/jena-fuseki-server.jar tdb2.tdbloader --loader="$LOADER" --loc /data/DB "${FILES[@]}"
fi
t1=$(date +%s)
docker run --rm "${LIM[@]}" -e JAVA_TOOL_OPTIONS="$JOPTS" -v "$VOL":/data -v "$PWD/config.ttl:/config.ttl:ro" --entrypoint java "$IMG" \
  -cp /fuseki/jena-fuseki-server.jar org.apache.jena.query.text.cmd.shacltextindexer --desc=/config.ttl
t2=$(date +%s)
read -r db luc tax dluc dtax aluc atax < <(docker run --rm -v "$VOL":/data alpine:3.22 sh -c 'du -sb /data/DB /data/Lucene-features /data/Taxonomy-features /data/Lucene-documents /data/Taxonomy-documents /data/Lucene-addresses /data/Taxonomy-addresses 2>/dev/null' | awk '{print $1}' | paste -sd' ' -)
printf '{\n  "at": "%s",\n  "image": "%s",\n  "loader": "%s",\n  "input": "%s",\n  "inputBytes": %s,\n  "quads": %s,\n  "tdbloaderSeconds": %s,\n  "indexerSeconds": %s,\n  "tdb2Bytes": %s,\n  "luceneBytes": %s,\n  "taxonomyBytes": %s,\n  "documentsLuceneBytes": %s,\n  "documentsTaxonomyBytes": %s,\n  "addressesLuceneBytes": %s,\n  "addressesTaxonomyBytes": %s\n}\n' \
  "$(date -u +%Y-%m-%dT%H:%M:%S+00:00)" "$IMG" "$LOADER" "$*" "$BYTES" "$QUADS" $((t1 - t0)) $((t2 - t1)) "$db" "$luc" "$tax" "${dluc:-0}" "${dtax:-0}" "${aluc:-0}" "${atax:-0}" | tee "$OUT"
[[ $LIVE == 1 ]] && docker compose up -d fuseki
true
