#!/usr/bin/env bash
# Build the extra files of the Area Brief map from a finished pattern release: the rHEALPix cell
# tiles and stacks.json. The boundaries are the release's SOP files. Runs in the stacks tool image
# (just pattern::stacks::build); REL and OUT override the paths, STEPS the steps, and
# ALLOW_PARTIAL=1 runs before the release has READY (manifest needs the release manifest.json).
#
#   tilesin   GeoJSONSeq of the cells and overviews (stacks.py)
#   tiles     cells.mvt.pmtiles (tippecanoe)
#   manifest  stacks.json
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
REL=${REL:-/data/release/ed4-pattern-1}
OUT=${OUT:-/data/stacks/ed4-pattern-1}
STEPS=${STEPS:-tilesin tiles manifest}
THREADS=${THREADS:-$(nproc)}
[[ -n ${ALLOW_PARTIAL:-} ]] || test -f "$REL/READY" || { echo "no finished release in $REL (READY missing)"; exit 1; }
mkdir -p "$OUT/tiles" "$OUT/work"
timings=$OUT/work/timings.json
[[ -f $timings ]] || echo '{}' > "$timings"
record() { python3 -c "import json,sys; p=sys.argv[1]; d=json.load(open(p)); d[sys.argv[2]]=float(sys.argv[3]); json.dump(d,open(p,'w'),indent=1)" "$timings" "$1" "$2"; }

for step in $STEPS; do
  t0=$(date +%s.%N)
  echo "== $step"
  case $step in
    tilesin|manifest)
      python3 -I "$here/stacks.py" "$REL" "$OUT" "$step" ;;
    tiles)
      tippecanoe -q -o "$OUT/tiles/cells.mvt.pmtiles.tmp.pmtiles" --force -Z0 -z10 -P \
        --no-feature-limit --no-tile-size-limit --no-simplification-of-shared-nodes --no-line-simplification \
        --name "rHEALPix cells" "$OUT/work/tiles-cells.geojsonl"
      mv "$OUT/tiles/cells.mvt.pmtiles.tmp.pmtiles" "$OUT/tiles/cells.mvt.pmtiles" ;;
    *) echo "unknown step $step"; exit 1 ;;
  esac
  record "$step" "$(python3 -c "print(round($(date +%s.%N) - $t0, 1))")"
done
