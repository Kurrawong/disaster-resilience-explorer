#!/usr/bin/env bash
# One PMTiles file for the release, one layer per level, properties code and
# label only (dec-geom-pmtiles-tippecanoe). SA1 starts at z8 and MB at z11, so
# low-zoom tiles stay small. Usage: scripts/tiles.sh <level>...
set -euo pipefail
layers=()
for level in "$@"; do layers+=(-L "$level:out/geometry/$level.geojsonl"); done
tippecanoe -q -f -o out/geometry/asgs-ed4.pmtiles \
  -n "ASGS Edition 4" -A "Australian Bureau of Statistics, ASGS Edition 4, CC BY 4.0" \
  -Z0 -z12 -y code -y label \
  -j '{"sa1": [">=", "$zoom", 8], "mb": [">=", "$zoom", 11]}' \
  --detect-shared-borders --no-feature-limit --no-tile-size-limit --hilbert \
  "${layers[@]}" 2> >(grep -v "Can't represent non-numeric feature ID" >&2)
ls -l out/geometry/asgs-ed4.pmtiles >&2
