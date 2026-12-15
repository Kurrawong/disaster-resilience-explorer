#!/usr/bin/env bash
# Run bench.sh on the national KG on a build VM kept after an empty build:
#   STAGES=none KEEP=1 pattern/deploy/deploy.sh build
# then, on the VM as the user builder, from a checkout of this repository:
#   ACCOUNT=... CLIENT_ID=... SNAPSHOT=... RUN=... pattern/kg/qlever/national.sh CALLS.json
#
# It copies the KG inputs and the Fuseki snapshot from kg-store, builds the QLever index from the
# same inputs, writes the visitor sessions with pool.py (A, B and C sessions: POOL, default
# "10 4 150"), runs bench.sh, and uploads the results without the query dumps to
# kg-store/build-runs/RUN/fair-bench/, also when bench.sh fails. The VM's local NVMe is wiped when
# the VM is deallocated (an auto-shutdown does that), so results not uploaded are lost. CALLS.json is the session that capture.cjs recorded.
# Work goes to W (default ~/national), on the VM's local NVMe.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
: "${ACCOUNT:?storage account}" "${CLIENT_ID:?client id of the VM identity}" "${SNAPSHOT:?snapshot key in kg-store/snapshots}" "${RUN:?run name}"
calls=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
W=${W:-$HOME/national}
KG=https://$ACCOUNT.blob.core.windows.net/kg-store
export AZCOPY_AUTO_LOGIN_TYPE=MSI AZCOPY_MSI_CLIENT_ID=$CLIENT_ID
get() { azcopy copy "$@" --log-level=ERROR --output-level=essential; }
log() { echo "$(date -u +%FT%TZ) $*"; }
mkdir -p "$W/in" "$W/fuseki"

log "copying the inputs and the Fuseki snapshot $SNAPSHOT"
get "$KG/inputs/*" "$W/in/" --include-pattern '*.nq.gz'
get "$KG/snapshots/$SNAPSHOT/fuseki/*" "$W/fuseki/" --recursive
chmod -R a+rwX "$W/fuseki"   # Fuseki's container user writes its lock files there

log "building the QLever index"
QLEVER_CPUS=8 QLEVER_MEMORY=56g QLEVER_INDEX_MEMORY=${QLEVER_INDEX_MEMORY:-40G} "$here/build.sh" "$W/qlever" "$W"/in/*.nq.gz
cp "$W/qlever/build.json" "$W/qlever-build.json"

log "writing the sessions"
# shellcheck disable=SC2086
python3 "$here/pool.py" "$calls" "$W/sets" ${POOL:-10 4 150} "$W"/in/*.nq.gz > "$W/pool.log"

log "running the benchmark"
status=0
"$here/bench.sh" "$W/qlever" "$W/fuseki" "$W/sets" "$W/out" > "$W/bench.log" 2>&1 || status=$?

log "uploading the results"
cp "$W/qlever-build.json" "$W/sets/pool.json" "$W/bench.log" "$W/out/"
get "$W/out/*" "$KG/build-runs/$RUN/fair-bench/" --exclude-pattern '*.dump.json' --overwrite=true
log "done, bench.sh status $status"
exit "$status"
