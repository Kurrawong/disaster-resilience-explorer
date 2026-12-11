#!/usr/bin/env bash
# Deploy the Disaster Resilience Explorer to Azure (README.md in this folder). Run from anywhere,
# signed in with `az login`; it never changes the CLI's default subscription. The data and the KG
# are built in Azure by a build VM (README.md, Build); this machine only starts things.
#   pattern/deploy/deploy.sh infra   resource group and main.bicep; writes .outputs.json here
#   pattern/deploy/deploy.sh build   a build VM for the commit at origin/main (COMMIT), which builds
#                                    every release, loads the KG, publishes, restarts the site VM
#                                    and deletes itself (STAGES, REFRESH, KEEP=1: build.bicep)
#   pattern/deploy/deploy.sh status  the last build runs and their stats
#   pattern/deploy/deploy.sh site    sets the GitHub repository's DR_* variables and runs its Pages workflow
#   pattern/deploy/deploy.sh all     infra, build, site
#   pattern/deploy/deploy.sh what-if what main.bicep would change, without changing it
# Settings: DR_SUBSCRIPTION (default "Kurrawong Azure Subscription"), DR_RG (dr-explorer),
# DR_LOCATION (australiaeast), DR_SSH_KEY (~/.ssh/id_ed25519.pub, else id_rsa.pub), DR_SSH_SOURCE (this machine's
# public IP), DR_REPO (Kurrawong/disaster-resilience-explorer).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
SUB=${DR_SUBSCRIPTION:-Kurrawong Azure Subscription}
RG=${DR_RG:-dr-explorer}
LOC=${DR_LOCATION:-australiaeast}
RELEASE=ed4-pattern-1
REPO=${DR_REPO:-Kurrawong/disaster-resilience-explorer}
OUT=$here/.outputs.json

azs() { az "$@" --subscription "$SUB"; }
out() { jq -er ".$1.value" "$OUT"; }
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

build() {
  local run commit
  run=${RUN:-$(date -u +%Y%m%d-%H%M%S)}
  commit=${COMMIT:-$(git ls-remote "https://github.com/$REPO.git" refs/heads/main | cut -f1)}
  # One build at a time: two would write the same cache and publish over each other.
  local running
  running=$(azs vm list -g "$RG" --query "[?starts_with(name, 'dr-build-')].name" -o tsv)
  [[ -z $running ]] || { echo "a build VM is still there: $running; delete it or wait (deploy.sh status)" >&2; exit 1; }
  azs deployment group create -g "$RG" -n "build-$run" -f "$here/build.bicep" -o none --no-wait -p \
    run="$run" commit="$commit" repo="https://github.com/$REPO.git" stages="${STAGES:-}" refresh="${REFRESH:-}" keep="${KEEP:-0}" \
    storageAccount="$(out storageAccount)" builderId="$(out builderId)" builderClientId="$(out builderClientId)" \
    subnetId="$(out subnetId)" siteAddress="$(out siteAddress)" fusekiImage="$(out fusekiImage)" sqlibImage="$(out sqlibImage)" \
    "adminPublicKey=$(cat "${DR_SSH_KEY:-$(ls ~/.ssh/id_ed25519.pub ~/.ssh/id_rsa.pub 2>/dev/null | head -1)}")"
  echo "build $run of $commit: VM dr-build-$run; results in kg-store/build-runs/$run/ (deploy.sh status)" >&2
}

status() {
  local acct
  acct=$(out storageAccount)
  azs storage blob list --account-name "$acct" -c kg-store --prefix build-runs/ \
    --query "[?ends_with(name, 'done.json') || ends_with(name, 'stats.json')].[name, properties.lastModified]" -o tsv | sort -k2 | tail -10
  azs vm list -g "$RG" --query "[?starts_with(name, 'dr-build-')].name" -o tsv | sed 's/^/running: /'
}

site() {
  # .github/workflows/pages.yml builds the app and writes origins.json from these variables.
  local rel
  rel=$RELEASE
  gh variable set DR_DATA -R "$REPO" -b "$(out dataBase)$rel/data/"
  gh variable set DR_STACKS -R "$REPO" -b "$(out dataBase)$rel/stacks/"
  gh variable set DR_API -R "$REPO" -b "$(out apiBase)"
  gh api "repos/$REPO/pages" >/dev/null 2>&1 || gh api -X POST "repos/$REPO/pages" -f build_type=workflow >/dev/null
  gh workflow run pages.yml -R "$REPO" --ref main
  echo "site: $(gh api "repos/$REPO/pages" --jq .html_url) once the Pages workflow finishes (gh run watch -R $REPO)" >&2
}

case ${1:-} in
  infra) infra ;;
  what-if) what_if ;;
  build) build ;;
  status) status ;;
  site) site ;;
  all) infra; build; site ;;
  *) sed -n '2,17p' "$0" >&2; exit 1 ;;
esac
