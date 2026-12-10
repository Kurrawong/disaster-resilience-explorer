#!/usr/bin/env bash
# Build release ed4-places-1: packages P6 (2,429 Victorian Heritage Register places) and P5 (673 AIDR
# disaster events) of the plan https://claude.ai/artifact/5uw2nH4cAtxqcgRqKEdsEY, decision
# dec-places-release, and package dr-facilities-history-data (WP5 of pattern/disaster-planning.md:
# aged care services, Queensland schools and DRFA activations, decision dr-wp5-licences). Every transform is a sqlib etl job; the point of each item is linked to the
# Mesh Block of release ed4-pattern-1 that contains it.
#
#   pattern/text/places.sh                          all steps
#   STEPS="jobs prov rdf verify" pattern/text/places.sh   only the steps named
#
# `just pattern::places` runs it in the tool image. Settings (environment): DATA (default
# ~/places-data), PATTERN_REL (the ed4-pattern-1 release directory), RELEASE (ed4-places-1), SQLIB (a
# built sqlib checkout), DAY (the raw blob date, default today, UTC). The upload step needs
# ASGS_BLOB_ACCOUNT, ASGS_BLOB_RAW_SAS and ASGS_BLOB_DERIVED_SAS.
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../.." && pwd)
DATA=${DATA:-$HOME/places-data}
RELEASE=${RELEASE:-ed4-places-1}
PATTERN_REL=${PATTERN_REL:-$HOME/pattern-data/release/ed4-pattern-1}
SQLIB=$(cd "${SQLIB:-$REPO/../sqlib}" && pwd)
DAY=${DAY:-$(date -u +%Y-%m-%d)}
SRC=$DATA/sources
W=$DATA/work
REL=$DATA/release/$RELEASE
GRAPH=https://example.org/asgs/ed4/graph
AIDR=https://data.gov.au/data/dataset/26e2ebff-6cd5-4631-9653-18b56526e354/resource/ad5c6594-571e-4874-994c-a9f964d789df/download/aemkhdisastereventextractreportforopendatasharing1.csv
VHD=https://api.heritagecouncil.vic.gov.au/v1/places
P6_JOBS=(vhr-places vhr-terms)
P5_JOBS=(aidr-events aidr-impacts)
AGED=https://www.gen-agedcaredata.gov.au/getContentAsset/2599a590-3c5f-4227-aac3-f0a3a8aa84e4/dfc3d011-8f63-43f6-9ed8-4b444333a1d0/service-list-2025-australia_300126.xlsx?language=en-AU
QLDSCH=https://www.data.qld.gov.au/dataset/0d7eee4a-2990-4195-9d3b-89f4af818e32/resource/5b39065c-df32-415c-994c-5ff12f8de997/download/centredetails_may_2020.csv
DRFA=https://data.gov.au/data/dataset/10ba7303-e3af-41b4-98b5-e04db77caea8/resource/ada7908b-afe6-48f3-966b-789aa26c1391/download/drfa_activation_history_by_location_2026_august_11.csv
ABS4=https://www.abs.gov.au/statistics/standards/australian-statistical-geography-standard-asgs/edition-4-july-2026-june-2031/access-and-downloads
WP5_JOBS=(aged-care qld-schools drfa-activations)
STEPS=${STEPS:-sources setup jobs prov rdf verify upload}

sqlib() { node "$SQLIB/packages/cli/dist/cli.js" "$@"; }
export SQLIB_COMMIT=${SQLIB_COMMIT:-$(git -C "$SQLIB" rev-parse HEAD)}
export PIPELINE_COMMIT=${PIPELINE_COMMIT:-$(git -C "$REPO" rev-parse HEAD)}
export PIPELINE_REPO=${PIPELINE_REPO:-$(git -C "$REPO" remote get-url origin)}
RUN_ID=${RUN_ID:-$(date -u +%Y%m%dT%H%M%SZ)}

mkdir -p "$SRC" "$W/data" "$W/out/rdf" "$W/reports" "$REL"
cd "$W"

step() {
  local name=$1; shift
  [[ " $STEPS " == *" $name "* ]] || return 0
  local t0; t0=$(date -u +%Y-%m-%dT%H:%M:%SZ); local s0=$SECONDS
  echo "== $name" >&2
  "$@"
  printf '{"step":"%s","run":"%s","started":"%s","ended":"%s","seconds":%s}\n' \
    "$name" "$RUN_ID" "$t0" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" $((SECONDS - s0)) >> out/steps.jsonl
}

do_sources() {
  [[ -f $SRC/aidr.csv ]] || curl -fsSL -o "$SRC/aidr.csv" "$AIDR"
  [[ -f $SRC/aged-care.xlsx ]] || curl -fsSL -o "$SRC/aged-care.xlsx" "$AGED"
  [[ -f $SRC/qld-schools.csv ]] || curl -fsSL -o "$SRC/qld-schools.csv" "$QLDSCH"
  [[ -f $SRC/drfa.csv ]] || curl -fsSL -o "$SRC/drfa.csv" "$DRFA"
  local abs
  for abs in allocation-files/LGA_2026_AUST.xlsx allocation-files/SAL_2026_AUST.xlsx \
      correspondences/CG_LGA_2021_LGA_2026.csv correspondences/CG_SAL_2021_SAL_2026.csv; do
    [[ -f $SRC/${abs#*/} ]] || curl -fsSL -o "$SRC/${abs#*/}" "$ABS4/$abs"
  done
  python3 -I "$HERE/scripts/vhd.py" "$SRC"
  local f
  for f in aidr.csv vhd-places.jsonl vhd-vhr-details.jsonl aged-care.xlsx qld-schools.csv drfa.csv \
      LGA_2026_AUST.xlsx SAL_2026_AUST.xlsx CG_LGA_2021_LGA_2026.csv CG_SAL_2021_SAL_2026.csv; do
    ln -sf "$SRC/$f" "data/$f"
  done
  # The Mesh Block and state polygons come from release ed4-pattern-1, which is in derived already;
  # sources.json cites them, and the upload step does not copy them to raw.
  for f in mb.parquet ste.parquet; do ln -sf "$PATTERN_REL/$f" "data/$f"; done
  python3 -I "$HERE/scripts/sources.py" "$W" "$DAY" \
    "aidr.csv=aidr-knowledge-hub=$AIDR" \
    "vhd-places.jsonl=heritage-council-victoria=$VHD?rpp=1000" \
    "vhd-vhr-details.jsonl=heritage-council-victoria=$VHD/" \
    "aged-care.xlsx=gen-aged-care-data=$AGED" \
    "qld-schools.csv=qld-department-of-education=$QLDSCH" \
    "drfa.csv=nema=$DRFA" \
    "LGA_2026_AUST.xlsx=abs-asgs-ed4=$ABS4/allocation-files/LGA_2026_AUST.xlsx" \
    "SAL_2026_AUST.xlsx=abs-asgs-ed4=$ABS4/allocation-files/SAL_2026_AUST.xlsx" \
    "CG_LGA_2021_LGA_2026.csv=abs-asgs-ed4=$ABS4/correspondences/CG_LGA_2021_LGA_2026.csv" \
    "CG_SAL_2021_SAL_2026.csv=abs-asgs-ed4=$ABS4/correspondences/CG_SAL_2021_SAL_2026.csv" \
    "mb.parquet=asgs-pattern=https://example.org/asgs/ed4/release/ed4-pattern-1/mb.parquet" \
    "ste.parquet=asgs-pattern=https://example.org/asgs/ed4/release/ed4-pattern-1/ste.parquet"
}

do_setup() {
  sqlib etl run --job "$HERE/jobs/setup.json" --allow-http --allow-extension-install --out /dev/null
  sqlib etl run --job "$HERE/jobs/setup-spatial.json" --allow-extension-install --out /dev/null
}

# One sqlib run with its enriched report: run <job> <source file> [sqlib options]
run() {
  local job=$1 src=$2; shift 2
  sqlib etl run --job "$HERE/jobs/$job.json" --memory-limit 4GB "$@" \
    --out "out/rdf/$job.nt" --report "reports/$job.json"
  node "$HERE/scripts/enrich.mjs" "reports/$job.json" "$job" "$RUN_ID" "$src"
}

do_jobs() {
  run vhr-places data/vhd-vhr-details.jsonl
  run vhr-terms data/vhd-vhr-details.jsonl
  run aidr-events data/aidr.csv
  run aidr-impacts data/aidr.csv
  run aged-care data/aged-care.xlsx
  run qld-schools data/qld-schools.csv
  run drfa-activations data/drfa.csv
}

do_prov() {
  printf '{"base":"https://%s.blob.core.windows.net/","release":"%s","extractRaw":""}\n' \
    "${ASGS_BLOB_ACCOUNT:-account}" "$RELEASE" > data/blob.json
  sqlib etl run --job "$REPO/jobs/prov.json" --out out/rdf/prov.nt --report out/prov-report.json
  sqlib etl run --job "$HERE/jobs/blob-prov.json" --out out/rdf/blob-prov.nt --report out/blob-prov-report.json
}

# graph, graph_files_reset and graph_links.
source "$REPO/pattern/build/graph.sh"

do_rdf() {
  graph_files_reset
  sqlib query --file "$REPO/queries/all.rq" --data "$HERE/vocab/places.ttl" --format n-triples > out/rdf/vocab-places.nt
  local job
  {
    for job in "${P6_JOBS[@]}"; do graph heritage "out/rdf/$job.nt"; done
    for job in "${P5_JOBS[@]}"; do graph disaster-events "out/rdf/$job.nt"; done
    for job in aged-care qld-schools; do graph facilities "out/rdf/$job.nt"; done
    graph drfa out/rdf/drfa-activations.nt
    graph vocab < out/rdf/vocab-places.nt
  } | gzip -6 > "$REL/asgs-places.nq.gz.tmp"
  mv "$REL/asgs-places.nq.gz.tmp" "$REL/asgs-places.nq.gz"
  { cat out/rdf/prov.nt out/rdf/blob-prov.nt; graph_links; } | graph prov | gzip -6 > "$REL/asgs-places-prov.nq.gz"
}

do_verify() { bash "$HERE/verify-places.sh" "$W" "$REL" "$SQLIB" "$HERE"; }

# Sources to raw (write once), then each job's output, report and job files, and the release, to derived.
do_upload() {
  local blob=$HERE/scripts/blob.sh f path job
  python3 -I -c 'import json,sys; [print(s["file"], s["blob"]) for s in json.load(open("data/sources.json"))["files"] if s["source"] != "asgs-pattern"]' |
    while read -r f path; do "$blob" put raw "${path#raw/}" "data/$f"; done
  for job in "${P6_JOBS[@]}" "${P5_JOBS[@]}" "${WP5_JOBS[@]}"; do
    local d=$RELEASE/$job/$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1])).asgs.runId)' "reports/$job.json")
    "$blob" put derived "$d/$job.nt" "out/rdf/$job.nt"
    "$blob" put derived "$d/report.json" "reports/$job.json"
    "$blob" put derived "$d/$job.json" "$HERE/jobs/$job.json"
    for f in $(node -p 'const j = require(process.argv[1]); j.sqlFile + " " + j.templateFile' "$HERE/jobs/$job.json"); do
      "$blob" put derived "$d/$f" "$HERE/jobs/$f"
    done
  done
  for f in "$REL"/*; do "$blob" put derived "$RELEASE/release/$RUN_ID/$(basename "$f")" "$f"; done
}

step sources do_sources
step setup do_setup
step jobs do_jobs
step prov do_prov
step rdf do_rdf
step verify do_verify
step upload do_upload
