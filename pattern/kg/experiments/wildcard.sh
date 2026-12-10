#!/usr/bin/env bash
# Trailing-wildcard text queries under the fork's default query-parser
# settings (config.ttl) and with text:autoGeneratePhraseQueries false (the
# setting commit 56f604f turned on by default), on the loaded index. Stops the compose
# Fuseki while it runs a variant on port 3331, then starts it again.
# Writes measurements/wildcard-<image tag>.json. Run from pattern/kg/experiments/.
set -euo pipefail
cd "$(dirname "$0")/.."
IMG=${IMG:-ghcr.io/kurrawong/fuseki-lucene-shacl:sha-ff15690}
TMP=$(mktemp -d)
QUERIES=("braid*" "Braid*" "wagga wag*" "north syd*" "10102*" "E45/5326" "st kilda" "\"st kilda\"" "kil*")
FIELDSETS=('default' '["urn:jena:lucene:field#label","urn:jena:lucene:field#labelPrefix","urn:jena:lucene:field#codePrefix"]')
run_variant() {
  local name=$1 cfg=$2
  docker compose stop fuseki >/dev/null 2>&1
  docker run -d --rm --name kg-wild -p 127.0.0.1:3331:3030 -v kg-fuseki:/data -v "$cfg:/config.ttl:ro" "$IMG" >/dev/null
  until curl -sf -o /dev/null "http://127.0.0.1:3331/\$/ping"; do sleep 1; done
  for fs in "${FIELDSETS[@]}"; do
    for q in "${QUERIES[@]}"; do
      local esc=${q//\\/\\\\}; esc=${esc//\"/\\\"}
      local sparql="PREFIX luc: <urn:jena:lucene:index#> SELECT ?t WHERE { (?h ?e ?s ?t) luc:query (\"features\" '$fs' \"$esc\" \"\" \"\" 1 0) } "
      local out; out=$(curl -s -H 'Accept: text/csv' --data-urlencode "query=$sparql" http://127.0.0.1:3331/pattern/sparql | tr -d '\r' | sed -n 2p)
      printf '%s\t%s\t%s\t%s\n' "$name" "$fs" "$q" "${out:-0}"
    done
  done
  # The classic property function, as deploy/queries/asgs-search.rq calls it.
  for q in "${QUERIES[@]}"; do
    local esc=${q//\\/\\\\}; esc=${esc//\"/\\\"}
    local sparql="PREFIX text: <http://jena.apache.org/text#> SELECT (COUNT(*) AS ?t) WHERE { (?e ?s) text:query \"$esc\" }"
    local out; out=$(curl -s -H 'Accept: text/csv' --data-urlencode "query=$sparql" http://127.0.0.1:3331/pattern/sparql | tr -d '\r' | sed -n 2p)
    printf '%s\t%s\t%s\t%s\n' "$name" "text:query" "$q" "${out:-0}"
  done
  docker stop kg-wild >/dev/null
}
cp config.ttl "$TMP/defaults.ttl"
sed 's/text:exposeConfig true \./text:splitOnWhitespace true ; text:autoGeneratePhraseQueries false ; text:exposeConfig true ./' \
  config.ttl > "$TMP/flipped.ttl"
grep -q autoGeneratePhraseQueries "$TMP/flipped.ttl"
{ run_variant defaults "$TMP/defaults.ttl"; run_variant flipped "$TMP/flipped.ttl"; } > "$TMP/rows.tsv"
docker compose start fuseki >/dev/null
python3 - "$TMP/rows.tsv" "$IMG" <<'PY'
import json, sys, datetime
rows = [l.rstrip("\n").split("\t") for l in open(sys.argv[1])]
out = {"at": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"), "image": sys.argv[2],
       "rows": [{"settings": r[0], "fieldSpec": r[1], "query": r[2], "totalHits": int(r[3]) if r[3].isdigit() else r[3]} for r in rows]}
json.dump(out, open("measurements/wildcard-" + sys.argv[2].split(":")[-1] + ".json", "w"), indent=2)
for r in rows: print("\t".join(r))
PY
