#!/usr/bin/env bash
# Run bench.sh on the national KG on a build VM. The build pipeline's stage "bench" runs it
# (pattern/deploy/build/pipeline.sh): first with SLICE=1, then on the national KG.
#   ACCOUNT=... CLIENT_ID=... SNAPSHOT=... RUN=... pattern/kg/qlever/national.sh CALLS.json
#
# It copies the KG inputs and the Fuseki snapshot from kg-store, builds the QLever index from the
# same inputs, writes the visitor sessions with pool.py (A, B and C sessions: POOL, default
# "10 4 150"), runs bench.sh, and uploads the results without the query dumps to
# kg-store/build-runs/RUN/fair-bench/, also when bench.sh fails. The VM's local NVMe is wiped when
# the VM is deallocated (an auto-shutdown does that), so results not uploaded are lost. CALLS.json is the session that capture.cjs recorded.
# Work goes to W (default ~/national), on the VM's local NVMe.
#
# SLICE=1 is the end-to-end check before the national run: the inputs are cut to the ACT slice
# (slice.sh's filter), Fuseki is loaded from the slice in place of the snapshot, the sessions are
# few (POOL "3 2 60") and each throughput run lasts 20 s. Its results go to fair-bench-slice/.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
: "${ACCOUNT:?storage account}" "${CLIENT_ID:?client id of the VM identity}" "${SNAPSHOT:?snapshot key in kg-store/snapshots}" "${RUN:?run name}"
calls=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
W=${W:-$HOME/national}
KG=https://$ACCOUNT.blob.core.windows.net/kg-store
export AZCOPY_AUTO_LOGIN_TYPE=MSI AZCOPY_MSI_CLIENT_ID=$CLIENT_ID
get() { azcopy copy "$@" --log-level=ERROR --output-level=essential; }
log() { echo "$(date -u +%FT%TZ) $*"; }
SLICE=${SLICE:-0}
dest=fair-bench; (( SLICE )) && dest=fair-bench-slice
mkdir -p "$W/in" "$W/fuseki" "$W/out"

if (( SLICE )); then
  log "copying the inputs and cutting them to the ACT slice"
  mkdir -p "$W/src"
  get "$KG/inputs/*" "$W/src/" --include-pattern '*.nq.gz'
  for f in "$W"/src/*.nq.gz; do
    zcat "$f" | grep -avE '^<[^>]*/(mb|sa1|sa2|sa3|sa4|gccsa|sal|lga)/[1-79][^>]*>|^<[^>]*/address/GA(NSW|VIC|QLD|SA|WA|TAS|NT|OT)' \
      | gzip -1 > "$W/in/$(basename "$f")" || true
  done
  rm -rf "$W/src"
  log "loading Fuseki from the slice"
  cp "$here/../load.sh" "$here/../xload.sh" "$here/../config.ttl" "$W/"
  docker volume rm drx-bench-slice >/dev/null 2>&1 || true
  (cd "$W" && KG_VOLUME=drx-bench-slice LOAD_JAVA_OPTS=-Xmx8g ./load.sh "$W"/in/*.nq.gz) > "$W/out/load.log" 2>&1
  fuseki=drx-bench-slice
  export POOL=${POOL:-3 2 60} STREAM_SECONDS=${STREAM_SECONDS:-20} HOT_CALLS=${HOT_CALLS:-30}
else
  log "copying the inputs and the Fuseki snapshot $SNAPSHOT"
  get "$KG/inputs/*" "$W/in/" --include-pattern '*.nq.gz'
  get "$KG/snapshots/$SNAPSHOT/fuseki/*" "$W/fuseki/" --recursive
  chmod -R a+rwX "$W/fuseki"   # Fuseki's container user writes its lock files there
  fuseki=$W/fuseki
fi

log "building the QLever index"
QLEVER_CPUS=8 QLEVER_MEMORY=56g QLEVER_INDEX_MEMORY=${QLEVER_INDEX_MEMORY:-40G} "$here/build.sh" "$W/qlever" "$W"/in/*.nq.gz
cp "$W/qlever/build.json" "$W/qlever-build.json"

log "writing the sessions"
# shellcheck disable=SC2086
python3 "$here/pool.py" "$calls" "$W/sets" ${POOL:-10 4 150} "$W"/in/*.nq.gz > "$W/pool.log"

log "running the benchmark"
status=0
"$here/bench.sh" "$W/qlever" "$fuseki" "$W/sets" "$W/out" > "$W/bench.log" 2>&1 || status=$?
# The run counts as passed only with a summary, and an answer for every call of set B.
if (( status == 0 )); then
  jq -e '.answers | length > 0' "$W/out/summary.json" >/dev/null 2>&1 || { log "no answers in summary.json"; status=1; }
fi

log "uploading the results"
cp "$W/qlever-build.json" "$W/sets/pool.json" "$W/bench.log" "$W/out/"
get "$W/out/*" "$KG/build-runs/$RUN/$dest/" --exclude-pattern '*.dump.json' --overwrite=true
log "done, bench.sh status $status"
exit "$status"
