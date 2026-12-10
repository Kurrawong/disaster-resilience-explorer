#!/usr/bin/env bash
# Build the benchmark's QLever store from the same N-Quads Fuseki loads: the KG index with its BM25
# text index in one qlever-index run, then the materialized views, then serve it on
# 127.0.0.1:7111 (container asgs-bench-qlever). Writes timings and sizes to build.json. The
# geo:asWKT literals go through wkt.py on the way in: QLever parses CRS84 lon lat WKT only.
#
# Usage: pattern/bench/qlever/build.sh            (BENCH_DATA, default ~/pattern-data/bench)
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
data="${BENCH_DATA:-$HOME/pattern-data/bench}"
dir="$data/qlever"
cpus="${BENCH_CPUS:-6}"
image="adfreiburg/qlever@sha256:7493ffcb541955d1b28149b84fdaff7f44a079544824203330e623e738cf6db9"
inputs=(
  "$HOME/pattern-data/release/ed4-pattern-1/asgs-pattern.nq.gz"
  "$HOME/pattern-data/release/ed4-pattern-1/asgs-pattern-prov.nq.gz"
  "$HOME/text-data/release/ed4-text-1/asgs-text.nq.gz"
  "$HOME/text-data/release/ed4-text-1/asgs-text-prov.nq.gz"
  "$HOME/places-data/release/ed4-places-1/asgs-places.nq.gz"
  "$HOME/places-data/release/ed4-places-1/asgs-places-prov.nq.gz"
)
mkdir -p "$dir"
cd "$dir"
now() { date +%s.%N; }
elapsed() { printf "%.1f" "$(echo "$(now) - $1" | bc)"; }

rm -f index.* 2>/dev/null || true
echo '{"ascii-prefixes-only": false, "num-triples-per-batch": 1000000}' > settings.json

t=$(now)
python3 -I "$here/text_records.py" --out "$dir/index" "${inputs[@]}"
records_s=$(elapsed "$t")

t=$(now)
zcat "${inputs[@]}" | python3 -I "$here/wkt.py" | docker run -i --rm --name asgs-bench-qlever-index --cpus "$cpus" --memory 20g \
  --user "$(id -u):$(id -g)" -v "$dir:/index" -w /index --entrypoint qlever-index "$image" \
  -i index -F nq -f - -p true -b 100MB -s settings.json --vocabulary-type on-disk-compressed-geo-split \
  -w index.wordsfile.tsv -d index.docsfile.tsv -S bm25 --bm25-b 0.75 --bm25-k 1.2 > index-build.log 2>&1
index_s=$(elapsed "$t")

"$here/serve.sh" --no-views
t=$(now)
python3 -I "$here/views.py" create
views_s=$(elapsed "$t")
"$here/serve.sh"

bytes=$(du -sb --exclude='*.tsv' --exclude='*.log' . | cut -f1)
cat > build.json <<JSON
{"store": "qlever", "cpus": $cpus, "image": "$image",
 "engine": "$(docker run --rm --entrypoint qlever-server "$image" --version 2>&1 | head -1)",
 "textRecordsSeconds": $records_s, "indexSeconds": $index_s, "viewsSeconds": $views_s,
 "bytesOnDisk": $bytes, "at": "$(date -u +%FT%TZ)"}
JSON
cat build.json
