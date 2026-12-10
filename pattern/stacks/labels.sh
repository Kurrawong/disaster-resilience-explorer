#!/usr/bin/env bash
# Serve a folder of RDF files as the page's label cache: rdf-label-cache's local Worker (in-memory
# R2) on port 8787, loaded with every name in the folder (decision kg-labels-from-label-cache).
# Its own dev-local takes one file; the ingest takes a folder, which keeps each file small enough
# for it to read.
#
#   pattern/stacks/labels.sh <folder> [<rdf-label-cache checkout>]
#
# Runs in the foreground; Ctrl-C stops the Worker.
set -euo pipefail
IN=$(cd "$1" && pwd)
cd "${2:-$(dirname "$0")/../../../label-cdn}"
export PM=${PM:-npm}
. scripts/ops/lib.sh
BASE=http://localhost:${PORT:-8787}
require_free_port "$BASE" labels
start_worker "$BASE" --var ENVIRONMENT:development --port "${PORT:-8787}"
SEED_BASE="$BASE" node scripts/pipeline/ingest.mjs --input "$IN"
scripts/ops/dev-load.sh "$BASE"
echo "labels at $BASE/label?iri=<encoded-iri>"
wait "$WORKER_PID"
