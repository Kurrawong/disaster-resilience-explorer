#!/usr/bin/env bash
# Upload a release to Azure Blob (dec-geom-release-upload). The release goes
# under an immutable path; latest.json is written last, so a reader never
# sees a half release. Usage: scripts/upload.sh <release>
# Needs AZURE_STORAGE_ACCOUNT, AZURE_STORAGE_KEY, AZURE_STORAGE_CONTAINER;
# optional ASGS_BLOB_PREFIX (default asgs/ed4).
set -euo pipefail
release=$1
src=dist/release/$release
prefix=${ASGS_BLOB_PREFIX:-asgs/ed4}
: "${AZURE_STORAGE_CONTAINER:?set it in .env}"
# A connection string wins (for Azurite, or a SAS); else account name and key.
if [[ -n ${AZURE_STORAGE_CONNECTION_STRING:-} ]]; then
  auth=(--connection-string "$AZURE_STORAGE_CONNECTION_STRING")
else
  : "${AZURE_STORAGE_ACCOUNT:?set it in .env}" "${AZURE_STORAGE_KEY:?set it in .env}"
  auth=(--account-name "$AZURE_STORAGE_ACCOUNT" --account-key "$AZURE_STORAGE_KEY")
fi
[[ -f $src/manifest.json ]] || { echo "no release $release; run just release first" >&2; exit 1; }

# The az CLI, or its Docker image when az is not installed.
az() {
  if command -v az >/dev/null; then command az "$@"
  else docker run --rm -v "$PWD:/w" -w /w \
         mcr.microsoft.com/azure-cli:latest az "$@"; fi
}
immutable='public, max-age=31536000, immutable'

# One batch per content type: az guesses types from extensions it knows, and
# it knows none of .pmtiles, .geojsonl, .nt, .idx or .parquet.
upload() { # <pattern> <content type>
  az storage blob upload-batch "${auth[@]}" --destination "$AZURE_STORAGE_CONTAINER" \
    --destination-path "$prefix/$release" --source "$src" --pattern "$1" \
    --content-type "$2" --content-cache-control "$immutable" --overwrite true --only-show-errors --no-progress --output none
}
upload '*.pmtiles'          application/vnd.pmtiles
upload 'geometry/*.parquet' application/vnd.apache.parquet
upload 'geometry/*.geojsonl' application/geo+json-seq
upload 'geometry/*.nt'      application/n-triples
upload 'geometry/*.idx'     text/csv
upload '*.nq.gz'            application/gzip
upload 'client/*.json'      application/json
upload 'reports/*.json'     application/json
upload 'manifest.json'      application/json

# Point readers at the new release. Short cache: it changes with each release.
printf '{"release":"%s","manifest":"%s/%s/manifest.json"}\n' "$release" "$prefix" "$release" > out/latest.json
az storage blob upload "${auth[@]}" --container-name "$AZURE_STORAGE_CONTAINER" --name "$prefix/latest.json" \
  --file out/latest.json --content-type application/json --content-cache-control 'public, max-age=60' \
  --overwrite true --only-show-errors --no-progress --output none
echo "uploaded $release to $prefix/$release/ in container $AZURE_STORAGE_CONTAINER" >&2
