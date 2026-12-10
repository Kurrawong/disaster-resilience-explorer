#!/usr/bin/env bash
# Build the Fuseki image from the head of Kurrawong/jena main (or REF), with the
# fork's own build-files/docker/Dockerfile, and print its tag. Use it with
#   FUSEKI_IMAGE=$(./build-fuseki-image.sh | tail -1) ./load.sh ...
# JENA_SRC (default ~/src/kurrawong-jena) is the checkout; it is cloned if missing.
set -euo pipefail
SRC=${JENA_SRC:-$HOME/src/kurrawong-jena}
REF=${REF:-main}
[[ -d $SRC/.git ]] || git clone https://github.com/Kurrawong/jena.git "$SRC"
git -C "$SRC" fetch --quiet origin "$REF"
git -C "$SRC" checkout --quiet --detach FETCH_HEAD
sha=$(git -C "$SRC" rev-parse --short=7 HEAD)
tag=kurrawong-fuseki-lucene-shacl:sha-$sha
if ! docker image inspect "$tag" >/dev/null 2>&1; then
  docker build -f "$SRC/build-files/docker/Dockerfile" --target runtime -t "$tag" "$SRC" >&2
fi
echo "$tag"
