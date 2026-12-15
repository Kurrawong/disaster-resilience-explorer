#!/usr/bin/env bash
# Serve a QLever index built by build.sh, with its views kept in memory.
#   pattern/kg/qlever/serve.sh DIR [PORT]      PORT defaults to 7401, on 127.0.0.1
# Settings: QLEVER_IMAGE, QLEVER_CPUS (4), QLEVER_MEMORY (12g), QLEVER_QUERY_MEMORY (8G),
# QLEVER_CACHE (2G; "default" leaves QLever's own: up to the query memory), QLEVER_TOKEN (the access
# token for administrative commands).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
dir=$(cd "$1" && pwd); port=${2:-7401}
image=${QLEVER_IMAGE:-adfreiburg/qlever@sha256:55466d7b71a426f2ec284b34e35d1c183fcd9aafba79e408b8775ae274e5c3f1}
views=$(jq -r 'keys | join(" ")' "$here/views.json")
cache=(-c "${QLEVER_CACHE:-2G}")
[[ ${QLEVER_CACHE:-} == default ]] && cache=()
docker rm -f drx-qlever >/dev/null 2>&1 || true
# shellcheck disable=SC2086
docker run -d --name drx-qlever --restart unless-stopped --user "$(id -u):$(id -g)" -v "$dir:/index" -w /index \
  -p "127.0.0.1:$port:7001" --memory "${QLEVER_MEMORY:-12g}" --cpus "${QLEVER_CPUS:-4}" --entrypoint qlever-server "$image" \
  -i index -p 7001 -j "${QLEVER_CPUS:-4}" -m "${QLEVER_QUERY_MEMORY:-8G}" "${cache[@]}" -s "${QLEVER_TIMEOUT:-60s}" \
  -a "${QLEVER_TOKEN:-drx_local}" -t --preload-materialized-views $views >/dev/null
for _ in $(seq 1 120); do
  curl -sf -m 2 "http://127.0.0.1:$port/?query=ASK%7B%7D" >/dev/null && { echo "QLever on 127.0.0.1:$port"; exit 0; }
  sleep 1
done
echo "QLever did not start" >&2; docker logs --tail 30 drx-qlever >&2; exit 1
