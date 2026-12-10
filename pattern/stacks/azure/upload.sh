#!/usr/bin/env bash
# Upload the files the Area Brief reads to the container that main.bicep made:
#   <container>/<release>/data/    the release files the page reads (SOP, cell SOP, manifest, prov)
#   <container>/<release>/stacks/  stacks.json, tiles/cells.mvt.pmtiles,
#                                  stats/ (the statistics display files of release ed4-stats-1)
# The release's downloads (<level>.parquet, the N-Quads) and stacks/work/ are not uploaded.
#
#   azure/upload.sh <storage account> <container> <release dir> <stacks dir> [stats]
#
# "stats" uploads only stats/ (22 MB), which `just pattern::stats display` rewrites under the same names.
# With ASGS_BLOB_STACKS_SAS set (a container SAS from `just pattern::stacks::azure-sas stacks`), it
# uploads with curl and needs no az CLI or sign-in: for a cloud session. Else it needs az signed in
# with a role that can list the account keys.
set -euo pipefail
account=$1 container=$2 rel=$3 stk=$4 only=${5:-all}
release=$(basename "$rel")
[[ -f $rel/READY && -f $stk/stacks.json ]] || { echo "need a finished release and stack files" >&2; exit 1; }

immutable='public, max-age=31536000, immutable'
short='public, max-age=300'

if [[ -n ${ASGS_BLOB_STACKS_SAS:-} ]]; then
  sas=${ASGS_BLOB_STACKS_SAS#\?}
  upload() { # <source dir> <dest path> <pattern> <content type> <cache control>
    local f n=0
    shopt -s nullglob
    for f in "$1"/$3; do
      # Put Blob takes up to 5000 MiB in one request; the largest file here is about 410 MB.
      curl -sS --fail-with-body --retry 4 --retry-all-errors -X PUT -T "$f" \
        -H "x-ms-blob-type: BlockBlob" -H "x-ms-version: 2021-08-06" \
        -H "x-ms-blob-content-type: $4" -H "x-ms-blob-cache-control: $5" \
        "https://$account.blob.core.windows.net/$container/$release/$2${f#"$1"/}?$sas" -o /dev/null
      n=$((n + 1))
    done
    echo "uploaded $2$3 ($n files)" >&2
  }
else
  here=$(cd "$(dirname "$0")" && pwd)
  az() { AZ_MOUNTS="$rel $stk" "$here/az.sh" "$@"; }
  key=$(az storage account keys list --account-name "$account" --query '[0].value' --output tsv)
  upload() { # <source dir> <dest path> <pattern> <content type> <cache control>
    az storage blob upload-batch --account-name "$account" --account-key "$key" \
      --destination "$container" --destination-path "$release/$2" --source "$1" --pattern "$3" \
      --content-type "$4" --content-cache-control "$5" --overwrite true \
      --only-show-errors --no-progress --output none
    echo "uploaded $2$3" >&2
  }
fi

# The statistics display files: rebuilt under the same names, so short-lived.
if [[ -d $stk/stats && ( $only == all || $only == stats ) ]]; then
  upload "$stk" stacks/ 'stats/*.parquet'    application/vnd.apache.parquet "$short"
  upload "$stk" stacks/ 'stats/columns.json' application/json "$short"
fi
if [[ $only == stats ]]; then echo "base URL: https://$account.blob.core.windows.net/$container/$release/" >&2; exit 0; fi

# The release: one immutable path per release name.
upload "$rel" data/ '*.sop.parquet' application/vnd.apache.parquet "$immutable"
upload "$rel" data/ 'manifest.json' application/json "$short"
upload "$rel" data/ 'prov.json'     application/json "$short"

# The stack files. stacks.json is short-lived. The rest is immutable: after a rebuild of the stacks
# under the same release name, upload again and purge Front Door (azure/README.md).
upload "$stk" stacks/ 'stacks.json'                 application/json "$short"
upload "$stk" stacks/ 'tiles/cells.mvt.pmtiles'     application/vnd.pmtiles "$immutable"
echo "base URL: https://$account.blob.core.windows.net/$container/$release/" >&2
