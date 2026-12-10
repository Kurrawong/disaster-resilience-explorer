#!/usr/bin/env bash
# Create the container and allow range reads from the site's origins, so the
# browser can read PMTiles and parquet by HTTP range requests.
# Needs the .env of upload.sh; BLOB_CORS_ORIGINS (default *) and
# BLOB_PUBLIC_READ (default 1: anonymous read of blobs, not of listings).
set -euo pipefail
: "${AZURE_STORAGE_CONTAINER:?set it in .env}"
# A connection string wins (for Azurite, or a SAS); else account name and key.
if [[ -n ${AZURE_STORAGE_CONNECTION_STRING:-} ]]; then
  auth=(--connection-string "$AZURE_STORAGE_CONNECTION_STRING")
else
  : "${AZURE_STORAGE_ACCOUNT:?set it in .env}" "${AZURE_STORAGE_KEY:?set it in .env}"
  auth=(--account-name "$AZURE_STORAGE_ACCOUNT" --account-key "$AZURE_STORAGE_KEY")
fi
az() {
  if command -v az >/dev/null; then command az "$@"
  else docker run --rm -v "$PWD:/w" -w /w mcr.microsoft.com/azure-cli:latest az "$@"; fi
}
access=off
[[ ${BLOB_PUBLIC_READ:-1} == 1 ]] && access=blob
az storage container create "${auth[@]}" --name "$AZURE_STORAGE_CONTAINER" --public-access "$access" --output none
az storage cors clear "${auth[@]}" --services b
az storage cors add "${auth[@]}" --services b --methods GET HEAD OPTIONS \
  --origins "${BLOB_CORS_ORIGINS:-*}" --allowed-headers 'Range,If-Match,If-None-Match,Content-Type' \
  --exposed-headers 'Content-Length,Content-Range,Accept-Ranges,ETag' --max-age 86400
echo "container $AZURE_STORAGE_CONTAINER: public access $access, CORS for ${BLOB_CORS_ORIGINS:-*}" >&2
