#!/usr/bin/env bash
# Build release ed4-stats-1 (decision stats-release-ed4-stats-1): the ASGS Edition 3 to Edition 4
# crosswalk for Mesh Blocks to GCCSA, ABS and AIHW statistics with the classification text they
# count by, the Queensland Heritage Register, and SAL and LGA geometry for the features index.
# Every transform is a sqlib etl job; pattern/stats/README.md lists them.
#
#   pattern/stats/build.sh                               all steps
#   STEPS="jobs prov rdf verify" pattern/stats/build.sh   only the steps named
#
# `just pattern::stats` runs it in the tool image. Settings (environment): DATA (default
# ~/stats-data), PATTERN_REL (the ed4-pattern-1 release directory), RELEASE (ed4-stats-1), SQLIB (a
# built sqlib checkout), DAY (the raw blob date, default today, UTC). The upload step needs
# ASGS_BLOB_ACCOUNT, ASGS_BLOB_RAW_SAS and ASGS_BLOB_DERIVED_SAS.
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../.." && pwd)
DATA=${DATA:-$HOME/stats-data}
RELEASE=${RELEASE:-ed4-stats-1}
PATTERN_REL=${PATTERN_REL:-$HOME/pattern-data/release/ed4-pattern-1}
SQLIB=$(cd "${SQLIB:-$REPO/../sqlib}" && pwd)
DAY=${DAY:-$(date -u +%Y-%m-%d)}
SRC=$DATA/sources
W=$DATA/work
REL=$DATA/release/$RELEASE
GRAPH=https://example.org/asgs/ed4/graph
STEPS=${STEPS:-sources setup jobs prov rdf display verify upload}

UA='Mozilla/5.0 (X11; Linux x86_64) asgs-rdf-build'
ABS=https://www.abs.gov.au
ASGS=$ABS/statistics/standards/australian-statistical-geography-standard-asgs/edition-4-july-2026-june-2031/access-and-downloads
ASGS3=$ABS/statistics/standards/australian-statistical-geography-standard-asgs-edition-3/jul2021-jun2026/access-and-downloads
GCP=$ABS/census/find-census-data/datapacks/download
SEIFA=$ABS/statistics/people/people-and-communities/socio-economic-indexes-areas-seifa-australia/2021
CABEE=$ABS/statistics/economy/business-indicators/counts-australian-businesses-including-entries-and-exits/jul2021-jun2025
ERP=$ABS/statistics/people/population/regional-population/2024-25
BA=$ABS/statistics/industry/building-and-construction/building-approvals-australia/sep-2026
OSCA=$ABS/statistics/classifications/osca-occupation-standard-classification-australia/2024-version-1-0/data-downloads
ANZSIC=$ABS/statistics/classifications/australian-and-new-zealand-standard-industrial-classification-anzsic/2006-revision-2-0
AIHW=https://www.aihw.gov.au/getmedia
QHR=https://data.des.qld.gov.au/__data/assets/xml_file/0024/404970/heritage-register-2025.xml

# Job groups, in run order. Each job is jobs/<job>.json with its SQL and CONSTRUCT template.
CROSSWALK_JOBS=(cg-mb cg-sa1 cg-sa2 cg-sa3 cg-sa4 cg-gccsa ed3-hierarchy)
STAT_JOBS=(gcp-occupation gcp-industry gcp-language gcp-language-english gcp-health-conditions gcp-ancestry gcp-age gcp-assistance gcp-totals mb-counts cabee seifa erp building mort)
CLASS_JOBS=(class-anzsco class-anzsic class-gcp class-cause class-building occurs)
QHR_JOBS=(qhr-places)
GEOM_JOBS=(sal-geometry lga-geometry)

sqlib() { node "$SQLIB/packages/cli/dist/cli.js" "$@"; }
export SQLIB_COMMIT=${SQLIB_COMMIT:-$(git -C "$SQLIB" rev-parse HEAD)}
export PIPELINE_COMMIT=${PIPELINE_COMMIT:-$(git -C "$REPO" rev-parse HEAD)}
export PIPELINE_REPO=${PIPELINE_REPO:-$(git -C "$REPO" remote get-url origin)}
RUN_ID=${RUN_ID:-$(date -u +%Y%m%dT%H%M%SZ)}

mkdir -p "$SRC" "$W/data" "$W/out/rdf" "$W/out/long" "$W/reports" "$REL"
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

# fetch <local file> <source> <url>: download once into sources/, link into data/, and note it for
# sources.py (<file>=<source>=<url>).
SOURCE_SPECS=()
fetch() {
  [[ -f $SRC/$1 ]] || { curl -fsSL -A "$UA" -o "$SRC/$1.tmp" "$3"; mv "$SRC/$1.tmp" "$SRC/$1"; }
  ln -sf "$SRC/$1" "data/$1"
  SOURCE_SPECS+=("$1=$2=$3")
}

do_sources() {
  local l f
  for l in MB SA1 SA2 SA3 SA4 GCCSA LGA; do
    f=CG_${l}_2021_${l}_2026.csv; fetch "$f" abs-asgs-ed4 "$ASGS/correspondences/$f"
  done
  for f in SAL_2026_AUST.xlsx LGA_2026_AUST.xlsx; do fetch "$f" abs-asgs-ed4 "$ASGS/allocation-files/$f"; done
  # The Ed3 allocation: the Ed3 hierarchy (job ed3-hierarchy) and the study-area weights (pattern/study).
  fetch MB_2021_AUST.xlsx abs-asgs-ed3 "$ASGS3/allocation-files/MB_2021_AUST.xlsx"
  for l in SA1 SA2 LGA; do
    f=2021_GCP_${l}_for_AUS_short-header.zip; fetch "$f" abs-census-2021 "$GCP/$f"
    # The jobs read the tables and the metadata from the zip, extracted as they are.
    rm -rf "data/gcp/$l"; mkdir -p "data/gcp/$l"
    unzip -qjo "$SRC/$f" '*G01_AUST_*.csv' '*G04[AB]_AUST_*.csv' '*G08_AUST_*.csv' '*G13[CDE]_AUST_*.csv' '*G18_AUST_*.csv' '*G19[BC]_AUST_*.csv' '*G54[CD]_AUST_*.csv' '*G60B_AUST_*.csv' -d "data/gcp/$l"
  done
  unzip -qjo "$SRC/2021_GCP_SA2_for_AUS_short-header.zip" 'Metadata/Metadata_2021_GCP_DataPack_R1_R2.xlsx' -d data/gcp
  ln -sf "$HERE/vocab/gcp-cells.csv" data/gcp-cells.csv
  fetch mb-counts-2021.xlsx abs-census-2021 "$ABS/census/guide-census-data/mesh-block-counts/2021/Mesh%20Block%20Counts%2C%202021.xlsx"
  fetch seifa-sa2-2021.xlsx abs-seifa-2021 "$SEIFA/Statistical%20Area%20Level%202%2C%20Indexes%2C%20SEIFA%202021.xlsx"
  fetch seifa-lga-2021.xlsx abs-seifa-2021 "$SEIFA/Local%20Government%20Area%2C%20Indexes%2C%20SEIFA%202021.xlsx"
  fetch 8165DC08.xlsx abs-cabee "$CABEE/8165DC08.xlsx"
  fetch 32180DS0001_2024-25.xlsx abs-erp "$ERP/32180DS0001_2024-25.xlsx"
  fetch ba-sa2-2025-26.zip abs-building-approvals "$BA/Statistical%20Area%202_Australia_2025-26.zip"
  unzip -qjo "$SRC/ba-sa2-2025-26.zip" -d data/ba
  fetch mort-sa3-2020-2024.xlsx aihw-mort "$AIHW/97ee0593-c7b6-4ba0-ac5b-9fc6a09025bd/AIHW-PHE-229-MORT_SA3_2020_2024.xlsx"
  fetch mort-lga-2020-2024.xlsx aihw-mort "$AIHW/1227624e-7232-424a-aa98-b87e5937f961/AIHW-PHE-229-MORT_LGA_2020_2024.xlsx"
  fetch osca-descriptions.xlsx abs-osca "$OSCA/OSCA%20Category%20Descriptions.xlsx"
  fetch osca-correspondence.xlsx abs-osca "$OSCA/OSCA%20correspondence%20tables%20v2.xlsx"
  fetch anzsic-division-definitions.html abs-anzsic "$ANZSIC/division-definitions"
  fetch qhr.xml qld-heritage-register "$QHR"
  # The HTML page and the XML export become JSON Lines, as read: anzsic.py and qhr.py change no text.
  python3 -I "$HERE/scripts/anzsic.py" data/anzsic-division-definitions.html data/anzsic-divisions.jsonl
  python3 -I "$HERE/scripts/qhr.py" data/qhr.xml data/qhr.jsonl
  # Mesh Block polygons come from release ed4-pattern-1, which is in derived already.
  ln -sf "$PATTERN_REL/mb.parquet" data/mb.parquet
  for l in sa1 sa2 sa3 sa4 ste; do ln -sf "$PATTERN_REL/$l.parquet" "data/ed4-$l.parquet"; done
  SOURCE_SPECS+=("mb.parquet=asgs-pattern=https://example.org/asgs/ed4/release/ed4-pattern-1/mb.parquet")
  python3 -I "$REPO/pattern/text/scripts/sources.py" "$W" "$DAY" "${SOURCE_SPECS[@]}"
}

do_setup() {
  sqlib etl run --job "$HERE/jobs/setup.json" --allow-http --allow-extension-install --out /dev/null
  sqlib etl run --job "$HERE/jobs/setup-spatial.json" --allow-extension-install --out /dev/null
}

# One sqlib run with its enriched report: run <job> <source file> [sqlib options]. ONLY (job names)
# limits the jobs step to those jobs.
run() {
  local job=$1 src=$2; shift 2
  [[ -z ${ONLY:-} || " $ONLY " == *" $job "* ]] || return 0
  sqlib etl run --job "$HERE/jobs/$job.json" --memory-limit 6GB "$@" \
    --out "out/rdf/$job.nt" --report "reports/$job.json"
  node "$HERE/scripts/enrich.mjs" "reports/$job.json" "$job" "$RUN_ID" "$src"
}

do_jobs() {
  local l
  for l in mb sa1 sa2 sa3 sa4 gccsa; do run "cg-$l" "data/CG_$(echo $l | tr a-z A-Z)_2021_$(echo $l | tr a-z A-Z)_2026.csv"; done
  run ed3-hierarchy data/MB_2021_AUST.xlsx
  for j in occupation industry language language-english health-conditions ancestry age assistance totals; do run "gcp-$j" data/2021_GCP_SA2_for_AUS_short-header.zip; done
  run mb-counts data/mb-counts-2021.xlsx
  run cabee data/8165DC08.xlsx
  run seifa data/seifa-sa2-2021.xlsx
  run erp data/32180DS0001_2024-25.xlsx
  run building data/ba-sa2-2025-26.zip
  run mort data/mort-sa3-2020-2024.xlsx
  run class-anzsco data/osca-descriptions.xlsx
  run class-anzsic data/anzsic-divisions.jsonl
  run class-gcp data/gcp-cells.csv
  run class-cause data/mort-sa3-2020-2024.xlsx
  run class-building data/ba-sa2-2025-26.zip
  run occurs data/CG_SA2_2021_SA2_2026.csv
  run qhr-places data/qhr.jsonl
  run sal-geometry data/mb.parquet
  run lga-geometry data/mb.parquet
}

do_prov() {
  printf '{"base":"https://%s.blob.core.windows.net/","release":"%s","extractRaw":""}\n' \
    "${ASGS_BLOB_ACCOUNT:-account}" "$RELEASE" > data/blob.json
  sqlib etl run --job "$REPO/jobs/prov.json" --memory-limit 4GB --out out/rdf/prov.nt --report out/prov-report.json
  sqlib etl run --job "$REPO/pattern/text/jobs/blob-prov.json" --memory-limit 4GB --out out/rdf/blob-prov.nt --report out/blob-prov-report.json
}

# graph, graph_files_reset and graph_links.
source "$REPO/pattern/build/graph.sh"

do_rdf() {
  graph_files_reset
  sqlib query --file "$REPO/queries/all.rq" --data "$HERE/vocab/stats.ttl" --format n-triples > out/rdf/vocab-stats.nt
  local job
  {
    for job in "${CROSSWALK_JOBS[@]}"; do graph crosswalk "out/rdf/$job.nt"; done
    for job in "${STAT_JOBS[@]}"; do graph statistics "out/rdf/$job.nt"; done
    for job in "${CLASS_JOBS[@]}"; do graph classifications "out/rdf/$job.nt"; done
    for job in "${QHR_JOBS[@]}"; do graph qld-heritage "out/rdf/$job.nt"; done
    for job in "${GEOM_JOBS[@]}"; do graph sal-lga-geometry "out/rdf/$job.nt"; done
    graph vocab < out/rdf/vocab-stats.nt
  } | gzip -6 > "$REL/asgs-stats.nq.gz.tmp"
  mv "$REL/asgs-stats.nq.gz.tmp" "$REL/asgs-stats.nq.gz"
  { cat out/rdf/prov.nt out/rdf/blob-prov.nt; [[ -f out/rdf/display.nt ]] && cat out/rdf/display.nt; graph_links; } | graph prov | gzip -6 > "$REL/asgs-stats-prov.nq.gz"
}

# Display files for the statistics map (decision stats-display-parquet), after rdf: the job reads
# the vocabulary's measure kinds from out/rdf/vocab-stats.nt. To the release, and beside the stack
# files that the Area Brief server serves (STACKS_OUT, default the ed4-pattern-1 stacks directory).
do_display() {
  rm -rf out/display; mkdir -p out/display
  sqlib etl run --job "$HERE/jobs/display.json" --memory-limit 12GB --out out/rdf/display.nt --report reports/display.json
  node "$HERE/scripts/enrich.mjs" reports/display.json display "$RUN_ID" out/long/gcp-totals.parquet
  rm -rf "$REL/display"; cp -r out/display "$REL/display"
  local stacks=${STACKS_OUT:-$(dirname "$(dirname "$PATTERN_REL")")/stacks/$(basename "$PATTERN_REL")}
  if [[ -d $stacks ]]; then rm -rf "$stacks/stats"; cp -r out/display "$stacks/stats"; fi
}

do_verify() { bash "$HERE/verify.sh" "$W" "$REL" "$SQLIB" "$HERE"; }

# Sources to raw (write once), then each job's output, report and job files, and the release, to derived.
do_upload() {
  local blob=$REPO/pattern/text/scripts/blob.sh f path job
  python3 -I -c 'import json,sys; [print(s["file"], s["blob"]) for s in json.load(open("data/sources.json"))["files"] if s["source"] != "asgs-pattern"]' |
    while read -r f path; do "$blob" put raw "${path#raw/}" "data/$f"; done
  for job in "${CROSSWALK_JOBS[@]}" "${STAT_JOBS[@]}" "${CLASS_JOBS[@]}" "${QHR_JOBS[@]}" "${GEOM_JOBS[@]}"; do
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
step display do_display
step verify do_verify
step upload do_upload
