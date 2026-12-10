#!/usr/bin/env bash
# The az CLI, or its Docker image when az is not installed. The image keeps your sign-in and the
# Bicep binary in ~/.azure, and sees the current directory and the folders in AZ_MOUNTS
# (space-separated) at the same paths.
set -euo pipefail
if command -v az >/dev/null; then exec az "$@"; fi
mkdir -p "$HOME/.azure"
mounts=(-v "$HOME/.azure:/home/az/.azure" -v "$PWD:$PWD")
for d in ${AZ_MOUNTS:-}; do mounts+=(-v "$d:$d:ro"); done
tty=(); [[ -t 0 && -t 1 ]] && tty=(-it)
exec docker run --rm "${tty[@]}" --user "$(id -u):$(id -g)" -e HOME=/home/az "${mounts[@]}" -w "$PWD" \
  mcr.microsoft.com/azure-cli:latest az "$@"
