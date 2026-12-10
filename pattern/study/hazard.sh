#!/usr/bin/env bash
# A cyclone hazard area (package dr-demo-hazard-area): run the sqlib etl job jobs/cyclone-area.json
# on one cyclone of the BoM Tropical Cyclone Database, buffered by a distance.
#
#   pattern/study/hazard.sh <disturbance id> <km> <name> <out stem>
#
# Writes <out stem>.geojson (the polygon, with name and hazard IRI) and <out stem>.nt (the hazard as a
# prov:Entity with its track). The database (8 MB) is fetched once to $STATS/sources/bom-tc/.
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../.." && pwd)
STATS=${STATS:-$HOME/stats-data}
SQLIB=$(cd "${SQLIB:-$REPO/../sqlib}" && pwd)
BOM=http://www.bom.gov.au/clim_data/IDCKMSTM0S.csv
OUT=$(cd "$(dirname "$4")" && pwd)/$(basename "$4")

sqlib() { node "$SQLIB/packages/cli/dist/cli.js" "$@"; }
export SQLIB_COMMIT=${SQLIB_COMMIT:-$(git -C "$SQLIB" rev-parse HEAD)}
export PIPELINE_COMMIT=${PIPELINE_COMMIT:-$(git -C "$REPO" rev-parse HEAD)}

mkdir -p "$STATS/sources/bom-tc"
CSV=$STATS/sources/bom-tc/IDCKMSTM0S.csv
# The BoM server refuses requests without a browser user agent.
[[ -f $CSV ]] || curl -fsSL -A 'Mozilla/5.0' -o "$CSV" "$BOM"

W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
mkdir -p "$W/data" "$W/out"
ln -s "$CSV" "$W/data/bom-tc.csv"
printf 'disturbance,km,name\n%s,%s,"%s"\n' "$1" "$2" "$3" > "$W/data/spec.csv"
cd "$W"
sqlib etl run --job "$HERE/jobs/cyclone-area.json" --out "$OUT.nt"
cp out/area.geojson "$OUT.geojson"
echo "$OUT.geojson: $(wc -c < "$OUT.geojson") bytes" >&2
node "$HERE/areas-index.mjs" "$(dirname "$OUT")"
