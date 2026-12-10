#!/usr/bin/env bash
# The property damage of the ACT's 18 January 2003 fires, matched to today's addresses: run the sqlib
# etl job jobs/fire-damage.json on the block polygons of the ACT Government's 2003_Bushfire_Data
# (data.act.gov.au dataset sksx-b49e, CC BY 4.0).
#
#   pattern/study/fire-damage.sh <out dir> <map file>
#
# Writes <out dir>/damage.nq.gz, the blocks in the graph
# https://example.org/asgs/hazard/act-bushfire/2003-01-18/damage for `just pattern::index`, and
# <map file>, the polygons with status and address count that the Area Brief draws. The polygons
# (about 640 KB) are fetched once to $STATS/sources/act-bushfire-2003/. Settings: PATTERN_REL (for
# mb.parquet), GNAF (the G-NAF slice release directory, with the ACT), STATS, SQLIB.
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../.." && pwd)
STATS=${STATS:-$HOME/stats-data}
PATTERN_REL=${PATTERN_REL:-$HOME/pattern-data/release/ed4-pattern-1}
GNAF=${GNAF:-$HOME/gnaf-qld/release/ed4-gnaf-1-act-qld}
SQLIB=$(cd "${SQLIB:-$REPO/../sqlib}" && pwd)
HAZARD=https://example.org/asgs/hazard/act-bushfire/2003-01-18
PAGE=https://www.data.act.gov.au/d/sksx-b49e
URL='https://www.data.act.gov.au/resource/sksx-b49e.geojson?$limit=5000&$where=POLY_DESC!=%27total%20burn%20area%27'
OUT=$1 MAP=$(cd "$(dirname "$2")" && pwd)/$(basename "$2")

sqlib() { node "$SQLIB/packages/cli/dist/cli.js" "$@"; }
export SQLIB_COMMIT=${SQLIB_COMMIT:-$(git -C "$SQLIB" rev-parse HEAD)}
export PIPELINE_COMMIT=${PIPELINE_COMMIT:-$(git -C "$REPO" rev-parse HEAD)}

mkdir -p "$STATS/sources/act-bushfire-2003" "$OUT"
SRC=$STATS/sources/act-bushfire-2003/damage.geojson
[[ -f $SRC ]] || curl -fsSL -o "$SRC" "$URL"

W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
mkdir -p "$W/data" "$W/out"
ln -s "$SRC" "$W/data/damage.geojson"
ln -s "$GNAF/gnaf.parquet" "$W/data/gnaf.parquet"
ln -s "$PATTERN_REL/mb.parquet" "$W/data/mb.parquet"
printf 'hazard,source\n%s,%s\n' "$HAZARD" "$PAGE" > "$W/data/spec.csv"
cd "$W"
sqlib etl run --job "$HERE/jobs/fire-damage.json" --memory-limit 4GB --out out/damage.nt --report "$OUT/damage-report.json"
sed "s| \.\$| <$HAZARD/damage> .|" out/damage.nt | gzip > "$OUT/damage.nq.gz"
cp out/damage.geojson "$MAP"
echo "$OUT/damage.nq.gz: $(wc -l < out/damage.nt) triples; $MAP: $(wc -c < "$MAP") bytes" >&2
node "$HERE/areas-index.mjs" "$HERE/areas"
