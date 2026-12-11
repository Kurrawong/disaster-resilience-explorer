#!/usr/bin/env bash
# Writes an ACT slice of the KG's N-Quads to stdout, for trying QLever on a small index.
# Reads pattern/deploy/kg-inputs.txt. A quad is dropped when its subject is a Mesh Block, SA,
# GCCSA, SAL or LGA (Edition 3 or 4) whose code starts with a state digit other than 8, or is a
# Queensland G-NAF address, including the IRIs minted under such a subject (observations,
# overlaps, correspondences, points). Everything else is kept: states, classifications,
# articles, places and provenance.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
grep -v '^\s*\(#\|$\)' "$here/../../deploy/kg-inputs.txt" | sed "s#^~#$HOME#" | while read -r f; do zcat "$f"; done |
  grep -avE '^<[^>]*/(mb|sa1|sa2|sa3|sa4|gccsa|sal|lga)/[1-79][^>]*>|^<[^>]*/address/GAQLD'
