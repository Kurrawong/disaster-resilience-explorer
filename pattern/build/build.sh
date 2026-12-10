#!/usr/bin/env bash
# Build release ed4-pattern-1 of the spatial KG pattern: ASGS Edition 4, AUS to Mesh Block,
# as RDF (sqlib) plus SOP files, cell overviews and a cover table. Package asgs-pattern-build.
#
#   pattern/build/build.sh            all steps
#   STEPS="cells cover" pattern/build/build.sh   only the steps named
#
# Settings (environment): DATA (default $PATTERN_DATA, else ~/pattern-data), RELEASE (ed4-pattern-1),
# SQLIB (a built sqlib checkout at b9608ea or later; default ../sqlib beside this repository),
# SOP (Esri sop binary at 800b247), SOP_PATCHED
# (the same with the validator's vertex lookup patched, used only where validate times out).
# The work directory is $DATA/work; the release is $DATA/release/$RELEASE.
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../.." && pwd)
DATA=${DATA:-${PATTERN_DATA:-$HOME/pattern-data}}
RELEASE=${RELEASE:-ed4-pattern-1}
SQLIB=$(cd "${SQLIB:-$REPO/../sqlib}" && pwd)
SOP=${SOP:-$DATA/tools/sop-800b247}
SOP_PATCHED=${SOP_PATCHED:-$DATA/tools/sop-800b247-validate-hashset}
W=$DATA/work
REL=$DATA/release/$RELEASE
STAGE=$DATA/stage/$RELEASE-sa2
GRAPH=https://example.org/asgs/ed4/graph
ALLOC=https://www.abs.gov.au/statistics/standards/australian-statistical-geography-standard-asgs/edition-4-july-2026-june-2031/access-and-downloads/allocation-files
GPKG_ZIP=ASGS_2026_MAIN_STRUCTURE_GPKG_GDA2020.zip
GPKG_URL=https://www.abs.gov.au/statistics/standards/australian-statistical-geography-standard-asgs/edition-4-july-2026-june-2031/access-and-downloads/digital-boundary-files/$GPKG_ZIP
GPKG=data/boundaries/ASGS_Ed4_2026_Main_Structure_GDA2020.gpkg
UPPER=(aus ste gccsa sa4 sa3 sa2)
LOWER=(sa1 mb)
ALL=("${UPPER[@]}" "${LOWER[@]}")
STEPS=${STEPS:-sources setup upper sop-upper ready-sa2 lower sop-lower downloads cells cover rdf manifest verify}

sqlib() { node "$SQLIB/packages/cli/dist/cli.js" "$@"; }
# The tool image has no .git for sqlib; it sets SQLIB_COMMIT and writes $SQLIB/COMMIT.
export SQLIB_COMMIT=${SQLIB_COMMIT:-$(git -C "$SQLIB" rev-parse HEAD 2>/dev/null || cat "$SQLIB/COMMIT")}
export PIPELINE_COMMIT=$(git -C "$REPO" rev-parse HEAD)
export PIPELINE_REPO=$(git -C "$REPO" remote get-url origin)
RUN_ID=${RUN_ID:-$(date -u +%Y%m%dT%H%M%SZ)}

mkdir -p "$W/data/boundaries" "$W/out/pattern" "$W/out/sop-in" "$W/out/rdf" "$W/reports" "$REL" "$DATA/sources/boundaries"
cd "$W"

# Run one step, time it, and mark it done in the release directory.
step() {
  local name=$1; shift
  [[ " $STEPS " == *" $name "* ]] || return 0
  local t0; t0=$(date -u +%Y-%m-%dT%H:%M:%SZ); local s0=$SECONDS
  echo "== $name" >&2
  "$@"
  printf '{"step":"%s","started":"%s","ended":"%s","seconds":%s}\n' \
    "$name" "$t0" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" $((SECONDS - s0)) >> out/steps.jsonl
  date -u +%Y-%m-%dT%H:%M:%SZ > "$REL/PARTIAL-$name"
}

do_sources() {
  local level f
  for level in "${ALL[@]}"; do
    f=$(echo "$level" | tr a-z A-Z)_2026_AUST.xlsx
    [[ -f $DATA/sources/$f ]] || curl -fsSL -o "$DATA/sources/$f" "$ALLOC/$f"
    ln -sf "$DATA/sources/$f" "data/$f"
  done
  if [[ ! -f $DATA/sources/boundaries/ASGS_Ed4_2026_Main_Structure_GDA2020.gpkg ]]; then
    curl -fsSL -o "$DATA/sources/boundaries/$GPKG_ZIP" "$GPKG_URL"
    unzip -o -q "$DATA/sources/boundaries/$GPKG_ZIP" -d "$DATA/sources/boundaries"
  fi
  ln -sf "$DATA/sources/boundaries/ASGS_Ed4_2026_Main_Structure_GDA2020.gpkg" "$GPKG"
  python3 -I "$HERE/scripts/sources.py" "$W" "$ALLOC" "$GPKG_URL"
}

do_setup() {
  sqlib etl run --job "$REPO/jobs/setup.json" --allow-extension-install --allow-http --out /dev/null
}

# One sqlib run with its enriched report: run <job.json> <job name> <kind> <source>
run() {
  local job=$1 name=$2 kind=$3 src=$4
  sqlib etl run --job "$job" --memory-limit 4GB --out "out/rdf/$name.nt" --report "reports/$name.json"
  node "$HERE/scripts/enrich.mjs" "reports/$name.json" "$name" "$RUN_ID" "$kind" "$src"
}

# The pattern fields and the RDF of each level given.
levels() {
  local level book
  python3 -I "$HERE/scripts/features.py" "$W" "$@"
  for level in "$@"; do
    book=data/$(echo "$level" | tr a-z A-Z)_2026_AUST.xlsx
    if [[ $level == mb ]]; then run "$HERE/jobs/mb.json" mb pattern "$book"
    else run "$REPO/jobs/$level.json" "$level" level "$book"; fi
    run "$REPO/jobs/geom-$level.json" "geom-$level" geometry "$GPKG"
    run "$HERE/jobs/pattern-$level.json" "pattern-$level" pattern "out/pattern/$level.parquet"
  done
}

sop() {
  local in=$1 out=$2; shift 2
  "$SOP" write "$in" -o "$out" --compression snappy --memory 4 --no-progress -w "$@"
}
# A fixed XZ extent for the cell files (dec-pattern-cells-xz-extent). With the default (the
# file's own extent) two small files failed sop validate with SOP-XZ-004.
CELL_EXTENT=(95.5 -46.5 170.5 -7.5)

# graph, graph_files_reset and graph_links.
source "$REPO/pattern/build/graph.sh"

# Provenance from every report so far. <out> gets the data, vocab, geometry and pattern graphs;
# the prov graph goes beside it, to <out without .nq.gz>-prov.nq.gz (the sidecar, for any
# store) and to prov.json (its rows by layer, read by the map popup)
# (dec-pattern-prov-sidecar).
assemble() {
  local out=$1; shift
  local dir; dir=$(dirname "$out")
  sqlib etl run --job "$REPO/jobs/prov.json" --out out/rdf/prov.nt --report out/prov-report.json
  sqlib query --file "$HERE/queries/prov-rows.rq" --data out/rdf/prov.nt > out/prov-rows.json
  python3 -I "$HERE/scripts/prov_json.py" out/prov-rows.json "$dir/prov.json" "$RELEASE"
  sqlib query --file "$REPO/queries/all.rq" --data "$REPO/vocab/asgs.ttl" --data "$HERE/vocab/pattern.ttl" \
    --format n-triples > out/rdf/vocab.nt
  local level
  graph_files_reset
  {
    for level in "$@"; do graph data "out/rdf/$level.nt"; done
    graph vocab < out/rdf/vocab.nt
    for level in "$@"; do graph geometry "out/rdf/geom-$level.nt"; done
    for level in "$@"; do graph pattern "out/rdf/pattern-$level.nt"; done
  } | pigz -6 > "$out.tmp"
  mv "$out.tmp" "$out"
  { cat out/rdf/prov.nt; graph_links; } | graph prov | pigz -6 > "${out%.nq.gz}-prov.nq.gz"
}

do_upper() { levels "${UPPER[@]}"; }
do_lower() { levels "${LOWER[@]}"; }
sops() { local level; for level in "$@"; do sop "out/sop-in/$level.parquet" "$REL/$level.sop.parquet"; done; }
do_sop_upper() { sops "${UPPER[@]}"; }
do_sop_lower() { sops "${LOWER[@]}"; }

# Early hand-over: the sa2 SOP file exists (do_upper); the RDF for AUS to SA2 goes to a
# stage directory, checked by the verifier, so the final asgs-pattern.nq.gz is never rewritten.
do_ready_sa2() {
  mkdir -p "$STAGE"
  assemble "$STAGE/asgs-pattern.nq.gz" "${UPPER[@]}"
  python3 -I "$HERE/verify/verify.py" --work "$W" --release "$REL" --nq "$STAGE/asgs-pattern.nq.gz" \
    --levels "${UPPER[*]}" --sop "$SOP" --sop-patched "$SOP_PATCHED" --no-cells --no-cover --no-manifest --no-bbox
  printf '{"rdf":"%s","sop":"%s","levels":"%s"}\n' "$STAGE/asgs-pattern.nq.gz" "$REL/sa2.sop.parquet" \
    "${UPPER[*]}" > "$REL/READY-sa2"
}

do_cells() {
  python3 -I "$HERE/scripts/cells.py" "$W" "${ALL[@]}"
  local f
  for f in out/sop-in/cells-*.parquet; do
    sop "$f" "$REL/$(basename "$f" .parquet).sop.parquet" --normalization-extent "${CELL_EXTENT[@]}"
  done
}

do_downloads() { python3 -I "$HERE/scripts/downloads.py" "$W" "$REL" "${ALL[@]}"; }
do_cover() { python3 -I "$HERE/scripts/cover.py" "$W" "$REL/cover-r6.parquet" "${ALL[@]}"; }
do_rdf() { assemble "$REL/asgs-pattern.nq.gz" "${ALL[@]}"; }

do_manifest() {
  python3 -I "$HERE/scripts/manifest.py" --work "$W" --release "$REL" --release-id "$RELEASE" \
    --sqlib "$SQLIB" --sop "$SOP" --sop-patched "$SOP_PATCHED" --repo "$REPO"
}

do_verify() {
  python3 -I "$HERE/verify/verify.py" --work "$W" --release "$REL" --nq "$REL/asgs-pattern.nq.gz" \
    --levels "${ALL[*]}" --sop "$SOP" --sop-patched "$SOP_PATCHED"
}

step sources do_sources
step setup do_setup
step upper do_upper
step sop-upper do_sop_upper
step ready-sa2 do_ready_sa2
step lower do_lower
step sop-lower do_sop_lower
step downloads do_downloads
step cells do_cells
step cover do_cover
step rdf do_rdf
step manifest do_manifest
step verify do_verify

# READY last: the checks passed, and the manifest carries the time of the verify step.
if [[ " $STEPS " == *" verify "* ]]; then
  python3 -I "$HERE/scripts/manifest.py" --work "$W" --release "$REL" --steps-only
  : > "$REL/READY"
  echo "READY: $REL" >&2
fi
