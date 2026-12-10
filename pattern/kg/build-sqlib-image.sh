#!/usr/bin/env bash
# Build the sqlib image from a local checkout (default: sqlib beside this repository) as
# sqlib-local:kg. The build container reaches npm and GitHub through the
# host's HTTPS proxy, so this writes a copy of sqlib's Dockerfile that trusts
# the proxy CA in each stage. Proxy and CA are build ARGs, so the image does
# not keep them. With no proxy set, the copy is the plain Dockerfile.
#   ./build-sqlib-image.sh [/path/to/sqlib]
set -euo pipefail
SRC=$(cd "${1:-$(dirname "$0")/../../../sqlib}" && pwd)
TAG=${SQLIB_TAG:-sqlib-local:kg}
TMP=$(mktemp -d)
CA=${PROXY_CA:-/root/.ccr/ca-bundle.crt}
if [ -n "${HTTPS_PROXY:-}" ] && [ -f "$CA" ]; then
  cp "$CA" "$TMP/ca.crt"
  sed '/^FROM /a ARG HTTPS_PROXY\nARG NODE_USE_ENV_PROXY=1\nARG NODE_EXTRA_CA_CERTS=/tmp/proxy-ca.crt\nARG npm_config_cafile=/tmp/proxy-ca.crt\nCOPY --from=proxyca ca.crt /tmp/proxy-ca.crt' \
    "$SRC/Dockerfile" > "$TMP/Dockerfile"
  docker build --network host --build-context proxyca="$TMP" \
    --build-arg HTTPS_PROXY="$HTTPS_PROXY" -f "$TMP/Dockerfile" -t "$TAG" "$SRC"
else
  docker build -t "$TAG" "$SRC"
fi
echo "built $TAG from $SRC at $(git -C "$SRC" rev-parse --short HEAD)"
