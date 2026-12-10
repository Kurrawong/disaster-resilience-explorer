#!/usr/bin/env bash
# Deploy the Disaster Resilience Explorer to Azure (README.md in this folder). Run from anywhere,
# signed in with `az login`; it never changes the CLI's default subscription.
#   pattern/deploy/deploy.sh infra   resource group and main.bicep; writes .outputs.json here
#   pattern/deploy/deploy.sh kg      kg-inputs.txt, the sqlib catalogue and the VM's files to kg-store/
#   pattern/deploy/deploy.sh data    the map files to data/<release>/
#   pattern/deploy/deploy.sh site    builds the app and deploys it to the Static Web App
#   pattern/deploy/deploy.sh all     the four, in that order
#   pattern/deploy/deploy.sh what-if what main.bicep would change, without changing it
# Settings: DR_SUBSCRIPTION (default "Kurrawong Azure Subscription"), DR_RG (dr-explorer),
# DR_LOCATION (australiaeast), DR_SSH_KEY (~/.ssh/id_ed25519.pub, else id_rsa.pub), DR_SSH_SOURCE (this machine's
# public IP), RELEASE (~/pattern-data/release/ed4-pattern-1), STACKS (~/pattern-data/stacks/ed4-pattern-1),
# SQLIB_VOLUME (kg-pattern_kg-sqlib, the Monstera catalogue).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
SUB=${DR_SUBSCRIPTION:-Kurrawong Azure Subscription}
RG=${DR_RG:-dr-explorer}
LOC=${DR_LOCATION:-australiaeast}
RELEASE=${RELEASE:-$HOME/pattern-data/release/ed4-pattern-1}
STACKS=${STACKS:-$HOME/pattern-data/stacks/ed4-pattern-1}
SQLIB_VOLUME=${SQLIB_VOLUME:-kg-pattern_kg-sqlib}
OUT=$here/.outputs.json
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT

azs() { az "$@" --subscription "$SUB"; }
out() { jq -er ".$1.value" "$OUT"; }
sas() { # <container>: a SAS for 8 hours, from the account key
  local key
  key=$(azs storage account keys list -g "$RG" -n "$(out storageAccount)" --query '[0].value' -o tsv)
  azs storage container generate-sas --account-name "$(out storageAccount)" --account-key "$key" -n "$1" \
    --permissions racwdl --expiry "$(date -u -d '+8 hours' +%FT%TZ)" --https-only -o tsv
}
put() { azcopy copy "$@" --overwrite=true --log-level=ERROR --output-level=essential; }

params() { # fills the array P with main.bicep's required parameters
  local key=${DR_SSH_KEY:-$(ls ~/.ssh/id_ed25519.pub ~/.ssh/id_rsa.pub 2>/dev/null | head -1)} src=${DR_SSH_SOURCE:-}
  [[ -f $key ]] || { echo "no SSH public key at $key (DR_SSH_KEY)" >&2; exit 1; }
  [[ -n $src ]] || src=$(curl -fsS https://api.ipify.org)
  P=("adminPublicKey=$(cat "$key")" "sshSource=$src")
}

infra() {
  azs group create -n "$RG" -l "$LOC" --tags project=spatial-kg-pattern -o none
  params
  azs deployment group create -g "$RG" -n main -f "$here/main.bicep" -p "${P[@]}" --query properties.outputs -o json > "$OUT"
  jq 'map_values(.value)' "$OUT"
}

what_if() {
  azs group show -n "$RG" -o none 2>/dev/null || { echo "resource group $RG does not exist: everything in main.bicep is new"; az bicep build -f "$here/main.bicep" --stdout >/dev/null; return; }
  params
  azs deployment group what-if -g "$RG" -f "$here/main.bicep" -p "${P[@]}"
}

kg() {
  local base s n name f
  base="https://$(out storageAccount).blob.core.windows.net/kg-store"
  s=$(sas kg-store)
  # The inputs, in load order. SHA256SUMS lists them; the VM's snapshot key starts from it.
  mkdir "$tmp/in"
  while read -r f; do
    [[ -z $f || $f == \#* ]] && continue
    f=${f/#\~/$HOME}
    name="$(basename "$(dirname "$f")")-$(basename "$f")"
    ln -s "$f" "$tmp/in/$name"
    (cd "$tmp/in" && sha256sum "$name") >> "$tmp/SHA256SUMS"
  done < "$here/kg-inputs.txt"
  azcopy rm "$base/inputs?$s" --recursive --log-level=ERROR --output-level=essential 2>/dev/null || true
  put "$tmp/in/*" "$base/inputs/?$s" --follow-symlinks
  put "$tmp/SHA256SUMS" "$base/inputs/SHA256SUMS?$s"
  # The sqlib catalogue: a copy out of the Monstera volume, then one consistent SQLite file.
  mkdir "$tmp/sqlib"
  docker run --rm -v "$SQLIB_VOLUME:/s:ro" -v "$tmp/sqlib:/o" alpine:3.22 sh -c "cp /s/library.sqlite* /o/ && chown -R $(id -u):$(id -g) /o"
  python3 -c 'import sqlite3,sys; s=sqlite3.connect(sys.argv[1]); d=sqlite3.connect(sys.argv[2]); s.backup(d); d.close()' \
    "$tmp/sqlib/library.sqlite" "$tmp/library.sqlite"
  put "$tmp/library.sqlite" "$base/sqlib/library.sqlite?$s"
  # The VM's files. site.env names the API host Caddy serves. start.sh goes last: the VM waits for it.
  echo "SITE_ADDRESS=$(out apiBase | sed 's|^https://||')" > "$tmp/site.env"
  put "$tmp/site.env" "$base/vm/site.env?$s"
  for f in pattern/kg/compose.yaml pattern/kg/config.ttl pattern/kg/Caddyfile pattern/kg/load.sh pattern/deploy/vm/compose.azure.yaml; do
    put "$repo/$f" "$base/vm/$(basename "$f")?$s"
  done
  put "$repo/pattern/deploy/vm/start.sh" "$base/vm/start.sh?$s"
  echo "kg: $(grep -c . "$tmp/SHA256SUMS") inputs, the sqlib catalogue and the VM's files" >&2
}

data() {
  local base s rel cc='public, max-age=300'
  rel=$(basename "$RELEASE")
  [[ -f $RELEASE/READY && -f $STACKS/stacks.json ]] || { echo "need a finished release ($RELEASE) and stack files ($STACKS)" >&2; exit 1; }
  base="https://$(out storageAccount).blob.core.windows.net/data/$rel"
  s=$(sas data)
  # What the app reads (decision lock-maplibre-sop): the SOP files, the manifest, the provenance,
  # stacks.json, and the G-NAF, statistics and travel files. Not the PMTiles or display files.
  put "$RELEASE/*" "$base/data/?$s" --include-pattern '*.sop.parquet;manifest.json;prov.json' --cache-control "$cc"
  put "$STACKS/stacks.json" "$base/stacks/stacks.json?$s" --cache-control "$cc"
  for d in gnaf stats travel; do put "$STACKS/$d" "$base/stacks/?$s" --recursive --cache-control "$cc"; done
  echo "data: $base/" >&2
}

site() {
  local web=$repo/pattern/stacks/web dist=$tmp/site token rel
  rel=$(basename "$RELEASE")
  # Built apart from web/dist, which the Monstera demo serves. No label cache: the page names
  # IRIs with its labels query.
  (cd "$web" && LABEL_CACHE= npx vite build --outDir "$dist" --emptyOutDir --logLevel warn)
  cp "$web/node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs" "$dist/"
  jq -n --arg data "$(out dataBase)$rel/data/" --arg stacks "$(out dataBase)$rel/stacks/" --arg api "$(out apiBase)" \
    '[{id: "azure", label: "Azure", data: $data, stacks: $stacks, api: $api}]' > "$dist/origins.json"
  cp "$here/staticwebapp.config.json" "$dist/"
  token=$(azs staticwebapp secrets list -g "$RG" -n "$(out siteName)" --query properties.apiKey -o tsv)
  npx -y @azure/static-web-apps-cli@2 deploy "$dist" --deployment-token "$token" --env production
  echo "site: https://$(out siteHost)/" >&2
}

case ${1:-} in
  infra) infra ;;
  what-if) what_if ;;
  kg) kg ;;
  data) data ;;
  site) site ;;
  all) infra; kg; data; site ;;
  *) sed -n '2,13p' "$0" >&2; exit 1 ;;
esac
