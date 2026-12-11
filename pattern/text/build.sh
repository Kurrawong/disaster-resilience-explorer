#!/usr/bin/env bash
# Build release ed4-text-1: packages P1 (SAL and LGA regions, Mesh Block overlaps, Ed3 to Ed4
# correspondence) and P2 (12,459 Wikipedia articles chosen through Wikidata P10112) of the plan
# https://claude.ai/artifact/5uw2nH4cAtxqcgRqKEdsEY. Every transform is a sqlib etl job.
#
#   pattern/text/build.sh                      all steps
#   STEPS="wiki prov rdf verify" pattern/text/build.sh   only the steps named
#
# Settings (environment): DATA (default ~/text-data), RELEASE (ed4-text-1), SQLIB (a built sqlib
# checkout, default ../sqlib beside this repository), DAY (the raw blob date, default today, UTC).
# The upload step needs ASGS_BLOB_ACCOUNT, ASGS_BLOB_RAW_SAS and ASGS_BLOB_DERIVED_SAS.
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../.." && pwd)
DATA=${DATA:-$HOME/text-data}
RELEASE=${RELEASE:-ed4-text-1}
SQLIB=$(cd "${SQLIB:-$REPO/../sqlib}" && pwd)
DAY=${DAY:-$(date -u +%Y-%m-%d)}
SRC=$DATA/sources
W=$DATA/work
REL=$DATA/release/$RELEASE
GRAPH=https://example.org/asgs/ed4/graph
HF_REV=417c267bb457fa645c22eb3b5c77764963194c70
ABS=https://www.abs.gov.au/statistics/standards/australian-statistical-geography-standard-asgs/edition-4-july-2026-june-2031/access-and-downloads
WIKIDATA=https://query.wikidata.org/sparql
# The selected rows of the 86 shards, kept in raw as the culled original (dec-text-blob-two-containers).
EXTRACT_RAW=huggingface-structured-wikipedia/$DAY/enwiki-asgs-selected.parquet
P1_JOBS=(sal lga sal-mb lga-mb sal-overlap lga-overlap sal-corr lga-corr)
P2_JOBS=(wiki-articles wiki-sections wiki-regions wiki-mentions)
STEPS=${STEPS:-sources setup p1 extract wiki prov rdf verify upload}

sqlib() { node "$SQLIB/packages/cli/dist/cli.js" "$@"; }
export SQLIB_COMMIT=${SQLIB_COMMIT:-$(git -C "$SQLIB" rev-parse HEAD)}
export PIPELINE_COMMIT=$(git -C "$REPO" rev-parse HEAD)
export PIPELINE_REPO=$(git -C "$REPO" remote get-url origin)
RUN_ID=${RUN_ID:-$(date -u +%Y%m%dT%H%M%SZ)}

mkdir -p "$SRC" "$W/data" "$W/out/rdf" "$W/out/wiki" "$W/reports" "$REL"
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

fetch() { [[ -f $SRC/$1 ]] || curl -fsSL -o "$SRC/$1" "$2"; ln -sf "$SRC/$1" "data/$1"; }

# Each file as <file>=<source>=<url>, for sources.py.
SOURCE_SPECS=()
do_sources() {
  local f
  for f in SAL_2026_AUST.xlsx LGA_2026_AUST.xlsx MB_2026_AUST.xlsx; do
    fetch "$f" "$ABS/allocation-files/$f"; SOURCE_SPECS+=("$f=abs-asgs-ed4=$ABS/allocation-files/$f")
  done
  for f in CG_SAL_2021_SAL_2026.csv CG_LGA_2021_LGA_2026.csv; do
    fetch "$f" "$ABS/correspondences/$f"; SOURCE_SPECS+=("$f=abs-asgs-ed4=$ABS/correspondences/$f")
  done
  # The selection is a snapshot of Wikidata: it is queried once and kept (dec-text-wikidata-p10112).
  f=wikidata-asgs-articles.srj
  if [[ ! -f $SRC/$f ]]; then
    node --import "$HERE/scripts/user-agent.mjs" "$SQLIB/packages/cli/dist/cli.js" query \
      --file "$HERE/queries/wikidata-asgs-articles.rq" --endpoint "$WIKIDATA" --out "$SRC/$f.tmp"
    mv "$SRC/$f.tmp" "$SRC/$f"
  fi
  ln -sf "$SRC/$f" "data/$f"
  SOURCE_SPECS+=("$f=wikidata=$WIKIDATA?query=queries/wikidata-asgs-articles.rq")
  f=hf-structured-wikipedia-enwiki-shards.json
  [[ -f $SRC/$f ]] || python3 -I "$HERE/scripts/hf-shards.py" "$HF_REV" "$SRC/$f"
  ln -sf "$SRC/$f" "data/$f"
  SOURCE_SPECS+=("$f=huggingface-structured-wikipedia=https://huggingface.co/datasets/wikimedia/structured-wikipedia/tree/$HF_REV/enwiki/data")
  python3 -I "$HERE/scripts/sources.py" "$W" "$DAY" "${SOURCE_SPECS[@]}"
}

do_setup() {
  sqlib etl run --job "$HERE/jobs/setup.json" --allow-http --allow-extension-install --out /dev/null
}

# One sqlib run with its enriched report: run <job> <source file> [sqlib options]
run() {
  local job=$1 src=$2; shift 2
  sqlib etl run --job "$HERE/jobs/$job.json" --memory-limit 4GB "$@" \
    --out "out/rdf/$job.nt" --report "reports/$job.json"
  node "$HERE/scripts/enrich.mjs" "reports/$job.json" "$job" "$RUN_ID" "$src"
}

do_p1() {
  local t
  for t in sal lga; do
    local book=data/$(echo "$t" | tr a-z A-Z)_2026_AUST.xlsx
    run "$t" "$book"
    run "$t-mb" "$book"
    run "$t-overlap" "$book"
    run "$t-corr" "data/CG_$(echo "$t" | tr a-z A-Z)_2021_$(echo "$t" | tr a-z A-Z)_2026.csv"
  done
}

# About 37 GB read over HTTP; 12,459 rows kept in out/wiki/articles.parquet.
do_extract() {
  rm -f out/wiki/articles.parquet
  # The shards (37 GB), one at a time, resuming and retrying: a burst of range requests gets 429.
  mkdir -p data/hf
  python3 -I -c 'import json,sys; [print(s["url"]) for s in json.load(open(sys.argv[1]))["shards"]]' \
    data/hf-structured-wikipedia-enwiki-shards.json | while read -r u; do
    curl -fsSL --retry 10 --retry-delay 30 --retry-all-errors -C - -o "data/hf/$(basename "$u")" "$u"
  done
  run wiki-extract data/hf-structured-wikipedia-enwiki-shards.json \
    --allow-http --allow-extension-install --query-timeout 0 --memory-limit 8GB
}

do_wiki() {
  local job
  for job in "${P2_JOBS[@]}"; do run "$job" out/wiki/articles.parquet; done
}

do_prov() {
  printf '{"base":"https://%s.blob.core.windows.net/","release":"%s","extractRaw":"%s"}\n' \
    "${ASGS_BLOB_ACCOUNT:-account}" "$RELEASE" "raw/$EXTRACT_RAW" > data/blob.json
  sqlib etl run --job "$REPO/jobs/prov.json" --out out/rdf/prov.nt --report out/prov-report.json
  sqlib etl run --job "$HERE/jobs/blob-prov.json" --out out/rdf/blob-prov.nt --report out/blob-prov-report.json
}

# graph, graph_files_reset and graph_links.
source "$REPO/pattern/build/graph.sh"

do_rdf() {
  graph_files_reset
  sqlib query --file "$REPO/queries/all.rq" --data "$HERE/vocab/text.ttl" --format n-triples > out/rdf/vocab-text.nt
  local job
  {
    for job in sal lga sal-mb lga-mb sal-overlap lga-overlap; do graph sal-lga "out/rdf/$job.nt"; done
    for job in sal-corr lga-corr; do graph correspondence "out/rdf/$job.nt"; done
    for job in "${P2_JOBS[@]}"; do graph wikipedia "out/rdf/$job.nt"; done
    graph vocab < out/rdf/vocab-text.nt
  } | gzip -6 > "$REL/asgs-text.nq.gz.tmp"
  mv "$REL/asgs-text.nq.gz.tmp" "$REL/asgs-text.nq.gz"
  { cat out/rdf/prov.nt out/rdf/blob-prov.nt out/rdf/wiki-extract.nt; graph_links; } | graph prov | gzip -6 > "$REL/asgs-text-prov.nq.gz"
  cp out/wiki/articles.parquet "$REL/wiki-articles.parquet"
}

do_verify() { bash "$HERE/verify.sh" "$W" "$REL" "$SQLIB" "$HERE"; }

# Sources to raw (write once), then each job's output, report and job files, and the release, to derived.
do_upload() {
  local blob=$HERE/scripts/blob.sh f job
  python3 -I -c 'import json,sys; [print(s["file"], s["blob"]) for s in json.load(open("data/sources.json"))["files"]]' |
    while read -r f path; do "$blob" put raw "${path#raw/}" "data/$f"; done
  "$blob" put raw "$EXTRACT_RAW" out/wiki/articles.parquet
  for job in "${P1_JOBS[@]}" wiki-extract "${P2_JOBS[@]}"; do
    local d=$RELEASE/$job/$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1])).asgs.runId)' "reports/$job.json")
    "$blob" put derived "$d/$job.nt" "out/rdf/$job.nt"
    "$blob" put derived "$d/report.json" "reports/$job.json"
    "$blob" put derived "$d/$job.json" "$HERE/jobs/$job.json"
    "$blob" put derived "$d/$(jq -r .sqlFile "$HERE/jobs/$job.json")" "$HERE/jobs/$(jq -r .sqlFile "$HERE/jobs/$job.json")"
    "$blob" put derived "$d/$(jq -r .templateFile "$HERE/jobs/$job.json")" "$HERE/jobs/$(jq -r .templateFile "$HERE/jobs/$job.json")"
  done
  for f in "$REL"/*; do "$blob" put derived "$RELEASE/release/$RUN_ID/$(basename "$f")" "$f"; done
}

step sources do_sources
step setup do_setup
step p1 do_p1
step extract do_extract
step wiki do_wiki
step prov do_prov
step rdf do_rdf
step verify do_verify
step upload do_upload
