#!/usr/bin/env bash
# Replace the store in volume kg-fuseki with one built beside it by load.sh (KG_VOLUME=<name>):
# stop Fuseki, copy the volume across, start Fuseki. The copy is the only downtime.
#   ./swap-volume.sh kg-fuseki-next
set -euo pipefail
cd "$(dirname "$0")"
SRC=${1:?usage: swap-volume.sh <volume>}
t0=$SECONDS
docker compose stop fuseki >/dev/null
docker run --rm -v "$SRC":/from:ro -v kg-fuseki:/to alpine:3.22 sh -c 'rm -rf /to/* && cp -a /from/. /to/'
docker compose start fuseki >/dev/null
echo "Fuseki down for $((SECONDS - t0)) s"
