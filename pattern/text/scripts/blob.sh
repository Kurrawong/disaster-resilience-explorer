#!/usr/bin/env bash
# Upload one file to the private ETL containers in Azure Blob Storage, with a SAS from
# just pattern::stacks::azure-sas. The token values are never printed.
#   blob.sh put raw|derived <blob path> <file>     upload; raw refuses an existing blob (409)
#   blob.sh get raw|derived <blob path> <file>     download, and check x-ms-meta-sha256
#   blob.sh list raw|derived [prefix]              blob names and sizes
# Needs ASGS_BLOB_ACCOUNT and ASGS_BLOB_RAW_SAS or ASGS_BLOB_DERIVED_SAS.
set -euo pipefail
cmd=$1 container=$2
case $container in
  raw) sas=${ASGS_BLOB_RAW_SAS:-} ;;
  derived) sas=${ASGS_BLOB_DERIVED_SAS:-} ;;
  *) echo "container must be raw or derived" >&2; exit 2 ;;
esac
acct=${ASGS_BLOB_ACCOUNT:-}
[[ -n $acct ]] || { echo "ASGS_BLOB_ACCOUNT is empty" >&2; exit 2; }
[[ -n $sas ]] || { echo "the SAS for $container is empty" >&2; exit 2; }
# The .env recipe writes the value in quotes; a value read without a shell keeps them.
sas=${sas#\'}; sas=${sas%\'}; sas=${sas#\?}
base="https://$acct.blob.core.windows.net/$container"

case $cmd in
  put)
    path=$3 file=$4
    sha=$(sha256sum "$file" | cut -d' ' -f1)
    type=application/octet-stream
    case $file in
      *.json|*.srj) type=application/json ;; *.csv) type=text/csv ;; *.nt) type=application/n-triples ;;
      *.nq.gz|*.gz) type=application/gzip ;; *.sql|*.rq|*.txt|*.log) type=text/plain ;;
      *.xlsx) type=application/vnd.openxmlformats-officedocument.spreadsheetml.sheet ;;
    esac
    # Write once on raw: If-None-Match * fails with 409 when the blob exists.
    extra=(); [[ $container == raw ]] && extra=(-H 'If-None-Match: *')
    code=$(curl -sS -o /dev/null -w '%{http_code}' -X PUT -T "$file" "${extra[@]}" \
      -H 'x-ms-version: 2021-08-06' -H 'x-ms-blob-type: BlockBlob' -H "Content-Type: $type" \
      -H "x-ms-meta-sha256: $sha" "$base/$path?$sas")
    case $code in
      201) echo "put $container/$path $(stat -L -c %s "$file") bytes sha256 $sha" ;;
      409|403)
        # The raw SAS has no write permission, so a PUT over an existing blob gets 403.
        have=$(curl -sS -I -H 'x-ms-version: 2021-08-06' "$base/$path?$sas" | tr -d '\r' |
          awk -F': ' 'tolower($1)=="x-ms-meta-sha256"{print $2}')
        if [[ -n $have && $have == "$sha" ]]; then echo "exists $container/$path, same sha256 (not replaced)"
        elif [[ -n $have ]]; then echo "exists $container/$path with sha256 $have, local file differs" >&2; exit 1
        else echo "put $container/$path failed: HTTP $code" >&2; exit 1; fi ;;
      *) echo "put $container/$path failed: HTTP $code" >&2; exit 1 ;;
    esac ;;
  get)
    path=$3 file=$4
    curl -fsS -D "$file.headers" -o "$file.part" -H 'x-ms-version: 2021-08-06' "$base/$path?$sas" ||
      { rm -f "$file.part" "$file.headers"; echo "get $container/$path failed" >&2; exit 1; }
    want=$(tr -d '\r' < "$file.headers" | awk -F': ' 'tolower($1)=="x-ms-meta-sha256"{print $2}')
    rm -f "$file.headers"
    have=$(sha256sum "$file.part" 2>/dev/null || shasum -a 256 "$file.part")
    have=${have%% *}
    if [[ -n $want && $want != "$have" ]]; then rm -f "$file.part"; echo "get $container/$path: sha256 differs" >&2; exit 1; fi
    mv "$file.part" "$file"
    echo "got $container/$path sha256 $have" ;;
  list)
    prefix=${3:-}
    curl -sS -H 'x-ms-version: 2021-08-06' "$base?restype=container&comp=list&prefix=$prefix&$sas" |
      grep -oE '<Name>[^<]*</Name>|<Content-Length>[0-9]*</Content-Length>' | sed -E 's/<[^>]+>//g' | paste - - ;;
  *) echo "usage: blob.sh put|get|list raw|derived ..." >&2; exit 2 ;;
esac
