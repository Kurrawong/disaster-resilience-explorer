#!/usr/bin/env bash
# Prints the settings for one ETL container SAS, as lines for a .env file:
#   sas.sh <account> raw|derived|stacks [days]
# raw gets read, create and list: a new blob can be added, an existing one cannot be overwritten
# or deleted. derived and stacks get read, add, create, write and list, with no delete. HTTPS only.
# The token is signed with the account key, so `az storage account keys renew` revokes it.
set -euo pipefail
acct=$1 container=$2 days=${3:-90}
case $container in
  raw) perms=rcl; var=ASGS_BLOB_RAW_SAS ;;
  derived) perms=racwl; var=ASGS_BLOB_DERIVED_SAS ;;
  stacks) perms=racwl; var=ASGS_BLOB_STACKS_SAS ;;
  *) echo "container must be raw, derived or stacks" >&2; exit 2 ;;
esac
here=$(cd "$(dirname "$0")" && pwd)
expiry=$(date -u -d "+$days days" +%Y-%m-%dT%H:%MZ 2>/dev/null || date -u -v+"${days}"d +%Y-%m-%dT%H:%MZ)
key=$("$here/az.sh" storage account keys list --account-name "$acct" --query '[0].value' -o tsv)
sas=$("$here/az.sh" storage container generate-sas --account-name "$acct" --account-key "$key" \
  --name "$container" --permissions "$perms" --expiry "$expiry" --https-only -o tsv)
# Quoted, because a SAS holds "&", which breaks `set -a; . ./.env`.
echo "ASGS_BLOB_ACCOUNT='$acct'"
echo "$var='$sas'"
