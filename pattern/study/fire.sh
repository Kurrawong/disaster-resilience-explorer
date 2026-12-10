#!/usr/bin/env bash
# A bushfire hazard area: run the sqlib etl job jobs/fire-area.json on the burn area of the ACT's
# 18 January 2003 fires, from the ACT Government's 2003_Bushfire_Data (data.act.gov.au dataset
# sksx-b49e, CC BY 4.0).
#
#   pattern/study/fire.sh <out stem>
#
# Writes <out stem>.geojson (the polygon, with name and hazard IRI) and <out stem>.nt (the hazard as a
# prov:Entity derived from the dataset). The polygon (about 110 KB) is fetched once to
# $STATS/sources/act-bushfire-2003/.
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../.." && pwd)
STATS=${STATS:-$HOME/stats-data}
SQLIB=$(cd "${SQLIB:-$REPO/../sqlib}" && pwd)
PAGE=https://www.data.act.gov.au/d/sksx-b49e
URL='https://www.data.act.gov.au/resource/sksx-b49e.geojson?POLY_DESC=total%20burn%20area'
OUT=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")

sqlib() { node "$SQLIB/packages/cli/dist/cli.js" "$@"; }
export SQLIB_COMMIT=${SQLIB_COMMIT:-$(git -C "$SQLIB" rev-parse HEAD)}
export PIPELINE_COMMIT=${PIPELINE_COMMIT:-$(git -C "$REPO" rev-parse HEAD)}

mkdir -p "$STATS/sources/act-bushfire-2003"
SRC=$STATS/sources/act-bushfire-2003/total-burn-area.geojson
[[ -f $SRC ]] || curl -fsSL -o "$SRC" "$URL"

W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
mkdir -p "$W/data" "$W/out"
ln -s "$SRC" "$W/data/burn.geojson"
printf 'hazard,name,date,source\n%s,"%s",%s,%s\n' \
  https://example.org/asgs/hazard/act-bushfire/2003-01-18 "Canberra bushfires 2003, burn area" 2003-01-18 "$PAGE" \
  > "$W/data/spec.csv"
cd "$W"
sqlib etl run --job "$HERE/jobs/fire-area.json" --out "$OUT.nt"
cp out/area.geojson "$OUT.geojson"
echo "$OUT.geojson: $(wc -c < "$OUT.geojson") bytes" >&2
node "$HERE/areas-index.mjs" "$(dirname "$OUT")"
