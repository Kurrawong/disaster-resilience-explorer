#!/usr/bin/env bash
# Weights for one study area (package dr-polygon-mesh-block-weights): run the sqlib etl job
# jobs/area-weights.json on a GeoJSON polygon, and write the SA1 shares as RDF and Parquet.
#
#   pattern/study/study.sh <area.geojson> [<out dir>]
#
# `just pattern::study-area <file>` runs it in the tool image. Settings (environment): PATTERN_REL
# (the ed4-pattern-1 release directory, for mb.parquet), STATS (the ed4-stats-1 data directory, for
# the Mesh Block counts, the Mesh Block correspondence and the Ed3 allocation file MB_2021_AUST.xlsx,
# which pattern/stats/build.sh fetches), GNAF (G-NAF release directories whose gnaf.parquet weights
# edge Mesh Blocks; space-separated, may be empty), SQLIB (a built sqlib checkout).
#
# Writes <out dir>/area.nt (the study area and one study:RegionShare per Ed3 SA1), sa1-shares.parquet,
# mb-weights.parquet and report.json, and for a hazard area area.nq.gz (the KG's copy, in the area's
# named graph). The default out dir is $PATTERN_REL/../../study/<file stem>.
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../.." && pwd)
AREA=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
PATTERN_REL=${PATTERN_REL:-$HOME/pattern-data/release/ed4-pattern-1}
STATS=${STATS:-$HOME/stats-data}
GNAF=${GNAF:-}
SQLIB=$(cd "${SQLIB:-$REPO/../sqlib}" && pwd)
OUT=${2:-$(dirname "$(dirname "$PATTERN_REL")")/study/$(basename "$AREA" .geojson)}

sqlib() { node "$SQLIB/packages/cli/dist/cli.js" "$@"; }
export SQLIB_COMMIT=${SQLIB_COMMIT:-$(git -C "$SQLIB" rev-parse HEAD)}
export PIPELINE_COMMIT=${PIPELINE_COMMIT:-$(git -C "$REPO" rev-parse HEAD)}

W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
mkdir -p "$W/data/gnaf" "$W/out" "$OUT"
ln -s "$AREA" "$W/data/area.geojson"
ln -s "$PATTERN_REL/mb.parquet" "$W/data/mb.parquet"
ln -s "$STATS/work/out/long/mb-counts.parquet" "$W/data/mb-counts.parquet"
ln -s "$STATS/sources/CG_MB_2021_MB_2026.csv" "$W/data/cg-mb.csv"
ln -s "$STATS/sources/MB_2021_AUST.xlsx" "$W/data/mb-2021.xlsx"
# An empty file with the address columns, so the job reads data/gnaf/ when no G-NAF is given.
cp "$HERE/data/gnaf-none.parquet" "$W/data/gnaf/"
for g in $GNAF; do ln -s "$g/gnaf.parquet" "$W/data/gnaf/$(basename "$g").parquet"; done

cd "$W"
# Reading the 35 MB allocation workbook takes about 3 s, so it is converted to Parquet once.
ALLOC=$STATS/work/out/mb-2021.parquet
if [[ ! -f $ALLOC ]]; then
  sqlib etl run --job "$HERE/jobs/mb-2021.json" --out /dev/null
  cp out/mb-2021.parquet "$ALLOC"
fi
ln -sf "$ALLOC" data/mb-2021.parquet
s0=$SECONDS
started=$(date -u +%Y-%m-%dT%H:%M:%SZ)
sqlib etl run --job "$HERE/jobs/area-weights.json" --memory-limit 4GB --out "$OUT/area.nt" --report "$OUT/report.json"
cp out/sa1-shares.parquet out/mb-weights.parquet "$OUT/"
echo "$OUT: $(wc -l < "$OUT/area.nt") triples in $((SECONDS - s0)) s" >&2
# A hazard area (its feature names a hazard) is stored in the KG: area.nq.gz, for `just pattern::index`.
node "$HERE/store-area.mjs" "$AREA" "$OUT/area.nt" "$OUT/report.json" "$started" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  "$PIPELINE_COMMIT" "$OUT/area.nq.gz"
