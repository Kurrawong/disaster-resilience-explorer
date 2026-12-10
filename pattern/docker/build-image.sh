#!/usr/bin/env bash
# docker build, through the host's HTTPS proxy when one is set. The proxy and its CA are
# build ARGs, so the image does not keep them. With no proxy, this is plain docker build.
#   docker/build-image.sh <Dockerfile> <tag> <context> [docker build options]
set -euo pipefail
FILE=$1 TAG=$2 CTX=$3; shift 3
CA=${PROXY_CA:-/root/.ccr/ca-bundle.crt}
if [ -n "${HTTPS_PROXY:-}" ] && [ -f "$CA" ]; then
  TMP=$(mktemp -d)
  cp "$CA" "$TMP/ca.crt"
  sed '/^FROM /a ARG HTTPS_PROXY\nARG NODE_USE_ENV_PROXY=1\nARG NODE_EXTRA_CA_CERTS=/tmp/proxy-ca.crt\nARG npm_config_cafile=/tmp/proxy-ca.crt\nARG PIP_CERT=/tmp/proxy-ca.crt\nARG CARGO_HTTP_CAINFO=/tmp/proxy-ca.crt\nARG GIT_SSL_CAINFO=/tmp/proxy-ca.crt\nCOPY --from=proxyca ca.crt /tmp/proxy-ca.crt' \
    "$FILE" > "$TMP/Dockerfile"
  docker build --network host --build-context proxyca="$TMP" --build-arg HTTPS_PROXY="$HTTPS_PROXY" \
    -f "$TMP/Dockerfile" -t "$TAG" "$@" "$CTX"
else
  docker build -f "$FILE" -t "$TAG" "$@" "$CTX"
fi
