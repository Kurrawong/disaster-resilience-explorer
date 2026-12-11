#!/usr/bin/env bash
# Build release ed4-gnaf-1: G-NAF addresses joined to ASGS Edition 4 Mesh Blocks (package gnaf-build,
# plan https://claude.ai/artifact/HRtNPj5APzpFsKiqANRhto). Every transform is a sqlib etl job.
#
#   pattern/gnaf/build.sh                          all steps
#   STEPS="jobs prov rdf verify" pattern/gnaf/build.sh   only the steps named
#
# Settings (environment): DATA (default ~/gnaf-data), RELEASE (ed4-gnaf-1), SQLIB (a built sqlib
# checkout, default ../sqlib beside this repository), SOP (Esri sop binary at 800b247), DAY (the raw
# blob date, default today, UTC), STATES (the G-NAF state prefixes to build, default all; "ACT" builds
# a slice, best with its own RELEASE and DATA), MB_FIDS (where the Mesh Block fids of ed4-pattern-1 are read: the
# release's mb.sop.parquet, a local path or a URL), STACKS_OUT (the ed4-pattern-1 stack files directory
# that the Area Brief server serves; step display writes the records and points to its gnaf/).
# MEMORY_LIMIT is the DuckDB memory limit of each job, default 8GB; the cloud build sets 40GB.
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../.." && pwd)
DATA=${DATA:-$HOME/gnaf-data}
RELEASE=${RELEASE:-ed4-gnaf-1}
SQLIB=$(cd "${SQLIB:-$REPO/../sqlib}" && pwd)
SOP=${SOP:-$DATA/tools/sop-800b247}
DAY=${DAY:-$(date -u +%Y-%m-%d)}
SRC=$DATA/sources
W=$DATA/work
REL=$DATA/release/$RELEASE
GRAPH=https://example.org/asgs/ed4/graph
GNAF_ZIP=g-naf_nov26_allstates_gda2020_psv_121.zip
GNAF_URL=https://data.gov.au/data/dataset/19432f89-dc3a-4ef3-b943-5326ef1dbecc/resource/f489b44e-2ed5-4937-81e2-7d6808f9ac80/download/$GNAF_ZIP
MB_FIDS=${MB_FIDS:-https://asgsstackszospa5otibrxw.blob.core.windows.net/stacks/ed4-pattern-1/data/mb.sop.parquet}
STATES=${STATES:-ACT NSW NT OT QLD SA TAS VIC WA}
JOBS=(gnaf-addresses gnaf-aliases gnaf-mb-counts)
STEPS=${STEPS:-sources setup jobs sop prov rdf verify display}

sqlib() { node "$SQLIB/packages/cli/dist/cli.js" "$@"; }
export SQLIB_COMMIT=${SQLIB_COMMIT:-$(git -C "$SQLIB" rev-parse HEAD)}
export PIPELINE_COMMIT=${PIPELINE_COMMIT:-$(git -C "$REPO" rev-parse HEAD)}
export PIPELINE_REPO=${PIPELINE_REPO:-$(git -C "$REPO" remote get-url origin)}
RUN_ID=${RUN_ID:-$(date -u +%Y%m%dT%H%M%SZ)}

mkdir -p "$SRC" "$W/data/gnaf" "$W/out/rdf" "$W/out/sop-in" "$W/reports" "$REL"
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

# The G-NAF tables the jobs read, from the one release zip. The Mesh Block fid and code of
# ed4-pattern-1 come from its mb.sop.parquet (two columns read, about 3 s over HTTP).
do_sources() {
  [[ -f $SRC/$GNAF_ZIP ]] || curl -fsSL -o "$SRC/$GNAF_ZIP" "$GNAF_URL"
  ln -sf "$SRC/$GNAF_ZIP" "data/$GNAF_ZIP"
  local t s
  rm -f data/gnaf/*_psv.psv
  for s in $STATES; do for t in ADDRESS_DETAIL ADDRESS_DEFAULT_GEOCODE ADDRESS_MESH_BLOCK_2021 ADDRESS_MESH_BLOCK_2026 MB_2021 MB_2026 \
           STREET_LOCALITY LOCALITY STATE PRIMARY_SECONDARY ADDRESS_ALIAS ADDRESS_SITE; do
    unzip -qjo "$SRC/$GNAF_ZIP" "*/${s}_${t}_psv.psv" -d data/gnaf
  done; done
  unzip -qjo "$SRC/$GNAF_ZIP" '*Authority_Code_*_AUT_psv.psv' -d data/gnaf
  if [[ ! -f $SRC/mb-fids.parquet ]]; then
    python3 -I - "$MB_FIDS" "$SRC/mb-fids.parquet" <<'PY'
import sys, duckdb
src, out = sys.argv[1:]
c = duckdb.connect()
c.execute('INSTALL httpfs; LOAD httpfs')
c.execute(f"COPY (SELECT fid, code FROM read_parquet('{src}') ORDER BY fid) TO '{out}' (FORMAT parquet)")
PY
  fi
  ln -sf "$SRC/mb-fids.parquet" data/mb-fids.parquet
  python3 -I "$HERE/scripts/sources.py" "$W" "$DAY" \
    "$GNAF_ZIP=geoscape-gnaf=$GNAF_URL" \
    "mb-fids.parquet=asgs-pattern=https://example.org/asgs/ed4/release/ed4-pattern-1/mb.sop.parquet"
}

do_setup() {
  sqlib etl run --job "$HERE/jobs/setup.json" --allow-http --allow-extension-install --out /dev/null
  sqlib etl run --job "$HERE/jobs/setup-spatial.json" --allow-extension-install --out /dev/null
}

# One sqlib run with its enriched report: run <job> <source file>
run() {
  local job=$1 src=$2; shift 2
  sqlib etl run --job "$HERE/jobs/$job.json" --memory-limit "${MEMORY_LIMIT:-8GB}" --query-timeout 0 "$@" \
    --out "out/rdf/$job.nt" --report "reports/$job.json"
  node "$HERE/scripts/enrich.mjs" "reports/$job.json" "$job" "$RUN_ID" "$src"
}

do_jobs() {
  run gnaf-addresses "data/$GNAF_ZIP"
  run gnaf-aliases out/gnaf.parquet
  run gnaf-mb-counts out/gnaf.parquet
  cp out/gnaf.parquet "$REL/gnaf.parquet"
}

# Principal address points for the map, as SOP (decision gnaf-fids-in-mesh-block-order).
do_sop() {
  "$SOP" write out/sop-in/gnaf.parquet -o "$REL/gnaf.sop.parquet" --compression snappy --memory 4 --no-progress -w
  "$SOP" validate "$REL/gnaf.sop.parquet"
}

do_prov() {
  sqlib etl run --job "$REPO/jobs/prov.json" --out out/rdf/prov.nt --report out/prov-report.json
}

# graph, graph_files_reset and graph_links.
source "$REPO/pattern/build/graph.sh"

do_rdf() {
  graph_files_reset
  sqlib query --file "$REPO/queries/all.rq" --data "$HERE/vocab/gnaf.ttl" --format n-triples > out/rdf/vocab-gnaf.nt
  {
    graph gnaf out/rdf/gnaf-addresses.nt
    graph gnaf out/rdf/gnaf-aliases.nt
    graph gnaf out/rdf/gnaf-mb-counts.nt
    graph vocab < out/rdf/vocab-gnaf.nt
  } | gzip -6 > "$REL/asgs-gnaf.nq.gz.tmp"
  mv "$REL/asgs-gnaf.nq.gz.tmp" "$REL/asgs-gnaf.nq.gz"
  { cat out/rdf/prov.nt; graph_links; } | graph prov | gzip -6 > "$REL/asgs-gnaf-prov.nq.gz"
}

do_verify() { bash "$HERE/verify.sh" "$W" "$REL"; }

# The full records and the points for the Area Brief: gnaf/ in the stack files directory. The
# records are cut into files of 100,000 fids with row groups of 2,048 rows: the footer of the whole
# gnaf.parquet is 5.6 MB, too large for a browser to read for one record. DuckDB writes no page
# index, so a record read is one row group of every column. points.parquet holds fid, x and y of
# gnaf.sop.parquet in its geokey order, in row groups of 4,096 rows: sop writes pages of 24,576
# rows, and a street view read 2 to 3 times the bytes from the SOP file (README, "Map reads").
do_display() {
  if [[ -z ${STACKS_OUT:-} || ! -d $STACKS_OUT ]]; then echo "no stack files directory (STACKS_OUT); display skipped" >&2; return 0; fi
  local d=$STACKS_OUT/gnaf
  rm -rf "$d.tmp"; mkdir -p "$d.tmp/records"
  cp "$REL/gnaf.sop.parquet" "$d.tmp/"
  python3 -I - "$REL/gnaf.parquet" "$d.tmp" <<'PY'
import json, sys
import duckdb
src, out = sys.argv[1:]
SHARD = 100000
c = duckdb.connect()
n = c.execute(f"SELECT count(*) FROM read_parquet('{src}')").fetchone()[0]
shards = (n + SHARD - 1) // SHARD
for i in range(shards):
    c.execute(f"""COPY (SELECT * FROM read_parquet('{src}') WHERE fid >= {i * SHARD} AND fid < {(i + 1) * SHARD} ORDER BY fid)
      TO '{out}/records/{i}.parquet' (FORMAT parquet, COMPRESSION snappy, ROW_GROUP_SIZE 2048)""")
json.dump({'rows': n, 'shardRows': SHARD, 'shards': shards, 'file': 'records/{shard}.parquet'}, open(f'{out}/records.json', 'w'))
c.execute(f"""COPY (SELECT fid, sop_geometry.x AS x, sop_geometry.y AS y FROM read_parquet('{out}/gnaf.sop.parquet') ORDER BY geokey)
  TO '{out}/points.parquet' (FORMAT parquet, COMPRESSION snappy, ROW_GROUP_SIZE 4096)""")
PY
  rm -rf "$d"; mv "$d.tmp" "$d"
}

step sources do_sources
step setup do_setup
step jobs do_jobs
step sop do_sop
step prov do_prov
step rdf do_rdf
step verify do_verify
step display do_display
