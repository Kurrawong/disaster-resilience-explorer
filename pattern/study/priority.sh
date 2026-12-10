#!/usr/bin/env bash
# Facts for the priority SA1 rules (package dr-srl-priority-clusters): run the sqlib etl job
# jobs/sa1-priority.json and write its triples as N-Quads in the graph
# https://example.org/asgs/ed4/graph/priority, for `just pattern::index` to load.
#
#   pattern/study/priority.sh [<out dir>]
#
# Settings as for study.sh: PATTERN_REL (for mb.parquet), STATS (Census 2021 SA1 counts in
# work/out/long/, the Mesh Block correspondence and the Ed3 allocation), SQLIB. Writes
# <out dir>/asgs-priority.nq.gz, sa1-priority-facts.parquet, sa1-adjacency.parquet and report.json;
# the default out dir is $PATTERN_REL/../../study/priority.
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../.." && pwd)
PATTERN_REL=${PATTERN_REL:-$HOME/pattern-data/release/ed4-pattern-1}
STATS=${STATS:-$HOME/stats-data}
SQLIB=$(cd "${SQLIB:-$REPO/../sqlib}" && pwd)
OUT=${1:-$(dirname "$(dirname "$PATTERN_REL")")/study/priority}
GRAPH=https://example.org/asgs/ed4/graph/priority

sqlib() { node "$SQLIB/packages/cli/dist/cli.js" "$@"; }
export SQLIB_COMMIT=${SQLIB_COMMIT:-$(git -C "$SQLIB" rev-parse HEAD)}
export PIPELINE_COMMIT=${PIPELINE_COMMIT:-$(git -C "$REPO" rev-parse HEAD)}

W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
mkdir -p "$W/data" "$W/out" "$OUT"
ln -s "$PATTERN_REL/mb.parquet" "$W/data/mb.parquet"
ln -s "$STATS/work/out/long" "$W/data/long"
ln -s "$STATS/sources/CG_MB_2021_MB_2026.csv" "$W/data/cg-mb.csv"
# study.sh converts the Ed3 allocation file to Parquet on its first run.
test -f "$STATS/work/out/mb-2021.parquet" || { echo "no $STATS/work/out/mb-2021.parquet; run study.sh once" >&2; exit 1; }
ln -s "$STATS/work/out/mb-2021.parquet" "$W/data/mb-2021.parquet"

cd "$W"
s0=$SECONDS
sqlib etl run --job "$HERE/jobs/sa1-priority.json" --memory-limit 8GB --out out/priority.nt --report "$OUT/report.json"
sed "s| \.\$| <$GRAPH> .|" out/priority.nt | gzip > "$OUT/asgs-priority.nq.gz"
cp out/sa1-priority-facts.parquet out/sa1-adjacency.parquet "$OUT/"
echo "$OUT: $(wc -l < out/priority.nt) triples in $((SECONDS - s0)) s" >&2
