#!/usr/bin/env bash
# Download ASGS Edition 4, convert it to RDF with the sqlib CLI, and build the
# provenance graph from the run reports. Run from the repository root.
#   SQLIB=/path/to/sqlib scripts/pipeline.sh
# GEOMETRY_LEVELS (default AUS to SA2) names the levels that get a geometry
# graph; set it empty to skip geometry. VIEWERS=0 skips step 7.
set -euo pipefail

SQLIB=${SQLIB:-../sqlib}
sqlib() { node "$SQLIB/packages/cli/dist/cli.js" "$@"; }
BASE_URL=https://www.abs.gov.au/statistics/standards/australian-statistical-geography-standard-asgs/edition-4-july-2026-june-2031/access-and-downloads/allocation-files
LEVELS=(aus ste gccsa sa4 sa3 sa2 sa1)
GRAPH=https://example.org/asgs/ed4/graph
read -ra GEOMETRY_LEVELS <<< "${GEOMETRY_LEVELS-aus ste gccsa sa4 sa3 sa2}"
BOUNDARY_ZIP=ASGS_2026_MAIN_STRUCTURE_GPKG_GDA2020.zip
BOUNDARY_URL=https://www.abs.gov.au/statistics/standards/australian-statistical-geography-standard-asgs/edition-4-july-2026-june-2031/access-and-downloads/digital-boundary-files/$BOUNDARY_ZIP
GPKG=data/boundaries/ASGS_Ed4_2026_Main_Structure_GDA2020.gpkg

export SQLIB_COMMIT=$(git -C "$SQLIB" rev-parse HEAD)
export PIPELINE_COMMIT=$(git rev-parse HEAD 2>/dev/null || echo uncommitted)
export PIPELINE_REPO=$(git remote get-url origin 2>/dev/null || echo local)
RUN_ID=$(date -u +%Y%m%dT%H%M%SZ)

mkdir -p data out reports dist/reports
rm -f reports/*.json

# 1. Sources: download each file once and record its URL, size and SHA-256.
if [[ ! -f data/sources.json || ${REFRESH:-0} == 1 ]]; then
  echo '{"edition":"ASGS Edition 4 (July 2026 - June 2031)","files":[' > data/sources.json.tmp
  sep=''
  for level in "${LEVELS[@]}"; do
    file=$(echo "$level" | tr a-z A-Z)_2026_AUST.xlsx
    curl -fsSL -o "data/$file" "$BASE_URL/$file"
    sha=$(sha256sum "data/$file" | cut -d' ' -f1)
    printf '%s{"level":"%s","file":"%s","url":"%s/%s","sha256":"%s","bytes":%s,"retrievedAt":"%s"}\n' \
      "$sep" "$level" "$file" "$BASE_URL" "$file" "$sha" "$(stat -c %s "data/$file")" \
      "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >> data/sources.json.tmp
    sep=','
  done
  echo ']}' >> data/sources.json.tmp
  mv data/sources.json.tmp data/sources.json
else
  # A fresh clone has sources.json but no workbooks: fetch the missing ones.
  # enrich-report.mjs stops the run if a hash differs from the record.
  for level in "${LEVELS[@]}"; do
    file=$(echo "$level" | tr a-z A-Z)_2026_AUST.xlsx
    [[ -f data/$file ]] || curl -fsSL -o "data/$file" "$BASE_URL/$file"
  done
fi

# 1b. Boundaries (dec-geom-source-gpkg): one GeoPackage for every level.
if (( ${#GEOMETRY_LEVELS[@]} )); then
  if [[ ! -f $GPKG || ${REFRESH:-0} == 1 ]]; then
    mkdir -p data/boundaries
    curl -fsSL -o "data/boundaries/$BOUNDARY_ZIP" "$BOUNDARY_URL"
    unzip -o -q "data/boundaries/$BOUNDARY_ZIP" -d data/boundaries
  fi
  node scripts/add-source.mjs "$GPKG" "$BOUNDARY_URL" geometry
fi

# 2. Install DuckDB's excel and spatial extensions once; the level jobs only LOAD it.
sqlib etl run --job jobs/setup.json --allow-extension-install --allow-http --out /dev/null

# 3. One ETL job per level.
for level in "${LEVELS[@]}"; do
  file=$(echo "$level" | tr a-z A-Z)_2026_AUST.xlsx
  sqlib etl run --job "jobs/$level.json" --out "out/$level.nt" --report "reports/$level.json"
  node scripts/enrich-report.mjs "reports/$level.json" "$level" "$RUN_ID" "data/$file"
done

# 3b. One geometry job per level (dec-geom-graph-from-gpkg), then the lines
#     in code order with their offset index (dec-geom-files-per-level).
mkdir -p out/geometry
for level in "${GEOMETRY_LEVELS[@]}"; do
  sqlib etl run --job "jobs/geom-$level.json" --out "out/geom-$level.nt" --report "reports/geom-$level.json"
  node scripts/enrich-report.mjs "reports/geom-$level.json" "geom-$level" "$RUN_ID" "$GPKG"
  python3 -I scripts/index-lines.py "$level" "out/geom-$level.nt" "out/geometry/$level.nt"
done

# 4. Provenance from the reports, by the same tool.
sqlib etl run --job jobs/prov.json --out out/prov.nt --report reports/prov.json
node scripts/enrich-report.mjs reports/prov.json prov "$RUN_ID"

# 5. One N-Quads file: data, vocabulary and provenance in their own graphs.
sqlib query --file queries/all.rq --data vocab/asgs.ttl --format n-triples > out/vocab.nt
{
  for level in "${LEVELS[@]}"; do sed "s#\\.\$#<$GRAPH/data> .#" "out/$level.nt"; done
  sed "s#\\.\$#<$GRAPH/vocab> .#" out/vocab.nt
  sed "s#\\.\$#<$GRAPH/prov> .#" out/prov.nt
} > out/asgs-ed4.nq
echo "out/asgs-ed4.nq: $(wc -l < out/asgs-ed4.nq) quads" >&2
# The geometry graph is its own file, so the viewers stay small.
for level in "${GEOMETRY_LEVELS[@]}"; do sed "s#\\.\$#<$GRAPH/geometry> .#" "out/geometry/$level.nt"; done > out/asgs-ed4-geometry.nq

# 6. Checks: the RDF against the source rows, the hierarchy and the provenance.
python3 -I scripts/count-source-rows.py > out/source-rows.json
for q in check-counts check-parents check-prov check-predicates viewer-regions viewer-prov; do
  sqlib query --file "queries/$q.rq" --data out/asgs-ed4.nq --data-format nq > "out/$q.json"
done
GEOMETRY_JOBS=${#GEOMETRY_LEVELS[@]} node scripts/check.mjs
[[ ${VIEWERS:-1} == 1 ]] || exit 0

# 7. The viewers (dec-two-viewer-options). Both need a wrybill checkout beside
#    this repository with pnpm install run in it (dec-viewer-vite-wrybill).
WRYBILL=${WRYBILL:-../wrybill}
vite() { VITE_CONFIG_NATIVE_IGNORE_WARNING=true "$WRYBILL/node_modules/.bin/vite" "$@"; }
sqlib query --file queries/skos-scheme.rq --data out/asgs-ed4.nq --data-format nq --format turtle > out/asgs-ed4-skos.ttl
grep -v '^<https://example.org/asgs/ed4/sa1/' out/asgs-ed4.nq > out/asgs-ed4-core.nq
mkdir -p web/public-sparql/data
gzip -9 -c out/asgs-ed4-core.nq | base64 -w 0 > web/public-sparql/data/asgs-ed4-core.nq.gz.b64.txt
gzip -9 -c out/asgs-ed4.nq | base64 -w 0 > web/public-sparql/data/asgs-ed4.nq.gz.b64.txt
vite build --mode canvas --config web/vite.config.ts
vite build --mode sparql --config web/vite.config.ts
# Option A: one file.
node scripts/build-viewer.mjs
gzip -9 -c out/asgs-ed4.nq > dist/asgs-ed4.nq.gz
cp out/viewer.html dist/viewer.html
cp reports/*.json dist/reports/
# Option B: the page and the files beside it.
rm -rf dist/sparql && cp -r web/dist-sparql dist/sparql
