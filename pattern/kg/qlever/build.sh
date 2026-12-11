#!/usr/bin/env bash
# Build a QLever index of the KG with its views and BM25 text index, and write build.json.
#   pattern/kg/qlever/build.sh DIR QUADS...    QUADS: .nq or .nq.gz files; DIR: the index folder
# Settings: QLEVER_IMAGE, QLEVER_CPUS (4), QLEVER_MEMORY (12g), QLEVER_INDEX_MEMORY (qlever-index -m,
# its memory for sorting and for the views' queries; unset keeps QLever's default, which was too small
# for the view mv-doc-area on national data).
set -euo pipefail
trap 'echo "build failed; see the logs in $dir" >&2' ERR
here=$(cd "$(dirname "$0")" && pwd)
dir=$(mkdir -p "$1" && cd "$1" && pwd); shift
image=${QLEVER_IMAGE:-adfreiburg/qlever@sha256:55466d7b71a426f2ec284b34e35d1c183fcd9aafba79e408b8775ae274e5c3f1}
cpus=${QLEVER_CPUS:-4} mem=${QLEVER_MEMORY:-12g}
run() { docker run -i --rm --cpus "$cpus" --memory "$mem" --user "$(id -u):$(id -g)" -v "$dir:/index" -w /index --entrypoint qlever-index "$image" "$@"; }
now() { date +%s.%N; }
since() { printf '%.1f' "$(echo "$(now) - $1" | bc)"; }
cd "$dir"
rm -f index.* ./*.log build.json
t=$(now); python3 "$here/extras.py" index -i "$@" > extras.log; extras_s=$(since "$t")
echo '{"ascii-prefixes-only": false, "num-triples-per-batch": 1000000}' > settings.json
t=$(now)
{ for f in "$@"; do case $f in *.gz) zcat "$f" ;; *) cat "$f" ;; esac; done; cat index.bbox.nt; } |
  run -i index ${QLEVER_INDEX_MEMORY:+-m "$QLEVER_INDEX_MEMORY"} -F nq -f - -p true --parser-buffer-size 256MB -s settings.json \
    --vocabulary-type on-disk-compressed-geo-split --materialized-views "$(cat "$here/views.json")" > index-build.log 2>&1
index_s=$(since "$t")
t=$(now)
run -i index -A -S bm25 --bm25-b 0.75 --bm25-k 1 -w index.wordsfile.tsv -d index.docsfile.tsv > text-build.log 2>&1
text_s=$(since "$t")
triples=$(grep 'Statistics for POS' index-build.log | grep -oE '#triples = [0-9,]+' | tr -dc '0-9\n' | sort -n | tail -1)
peak() { awk -F'\t' 'NR > 1 && $3 > m { m = $3 } END { print m + 0 }' "$1"; }
rows=$(grep -oE 'Statistics for view "[^"]+".*#triples = [0-9,]+' index-build.log | sed -E 's/.*view "([^"]+)".*#triples = ([0-9,]+)/"\1": \2/; s/,([0-9])/\1/g' | paste -sd, -)
cat > build.json <<JSON
{"image": "$image", "cpus": $cpus, "memory": "$mem", "triples": $triples,
 "extrasSeconds": $extras_s, "indexAndViewsSeconds": $index_s, "textIndexSeconds": $text_s,
 "triplesPerSecond": $(echo "$triples / $index_s" | bc), "peakIndexRssBytes": $(peak index.index.resource-usage-log.tsv),
 "viewRows": {$rows}, "bytesOnDisk": $(du -sb --exclude='*.tsv' --exclude='*.log' . | cut -f1)}
JSON
cat build.json
