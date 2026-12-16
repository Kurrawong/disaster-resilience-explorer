#!/usr/bin/env bash
# Build every release of the Disaster Resilience Explorer from this checkout, load the KG, and
# publish the results to the storage account. The build VM runs it (build/vm-build.sh); it needs
# Docker, just, Node 22, uv, Python 3, jq, zstd, azcopy and az, signed in with the VM's identity.
#
#   pattern/deploy/build/pipeline.sh            every stage, then publish
#   STAGES="pattern text" pattern/deploy/build/pipeline.sh   only the stages named, no publish
#   STAGES=smoke pattern/deploy/build/pipeline.sh           the end-to-end check, below
#
# STAGES=bench runs the Fuseki and QLever benchmark on the ACT slice, then on the national KG (below).
# STAGES=smoke runs every step after the data stages on the ACT slice of the inputs in
# kg-store/inputs/ (pattern/kg/qlever/slice.sh's filter, about 9 million quads): load and index
# Fuseki, upload the snapshot, publish the catalogue, the site VM's files and one map file, all under
# kg-store/smoke/<run>/ and data/smoke/<run>/, which it deletes at the end. It takes about 30 minutes
# and touches nothing the site uses, so it checks a commit before a national build of several hours.
#
# Every upload that fails stops the pipeline. Before any work it uploads, lists and deletes a probe
# blob in both containers, so a missing permission fails in the first minute.
#
# Each stage's outputs are cached in the kg-store container under build-cache/<stage>/<key>.tar.zst.
# The key is a hash of the git trees of the stage's code, the keys of the stages it reads, and the
# pins in pins.env, so a commit that changes a stage's code, or a stage before it, builds it again and
# the rest come from the cache. REFRESH names stages to build again with the same key, for new
# source data: REFRESH="stats gnaf".
#
# Settings: ACCOUNT (storage account), RUN (the run's name, default the UTC time), SITE_ADDRESS (the
# API host for Caddy), FUSEKI_IMAGE and SQLIB_IMAGE (the site VM's, so its snapshot key matches).
# Writes build-runs/<run>/stats.json and build.log to kg-store: per stage the seconds, peak memory,
# mean CPU, disk used, quads written and whether it came from the cache.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../.." && pwd)
# shellcheck source=pins.env
. "$here/pins.env"
: "${ACCOUNT:?ACCOUNT names the storage account}"
RUN=${RUN:-$(date -u +%Y%m%dT%H%M%SZ)}
FUSEKI_IMAGE=${FUSEKI_IMAGE:-ghcr.io/kurrawong/fuseki-lucene-shacl:sha-ff15690}
SQLIB_IMAGE=${SQLIB_IMAGE:-ghcr.io/recalcitrantsupplant/sqlib:sha-e1045605e569}
REL=ed4-pattern-1
KG=https://$ACCOUNT.blob.core.windows.net/kg-store
DATA=https://$ACCOUNT.blob.core.windows.net/data
W=${WORK:-$HOME/build-work}
STATS=$W/stats.jsonl
export AZCOPY_AUTO_LOGIN_TYPE=${AZCOPY_AUTO_LOGIN_TYPE:-MSI}
# azcopy's logs and job plans go in folders this user owns. The defaults (~/.azcopy, and the
# /var/log/azcopy that vm-build.sh exports to root and builder alike) refused builder twice:
# run 49430894988 (logs) and the smoke run 49466715572 (mkdir ~/.azcopy/plans: permission denied).
export AZCOPY_LOG_LOCATION=$W/azcopy/logs AZCOPY_JOB_PLAN_LOCATION=$W/azcopy/plans
mkdir -p "$AZCOPY_LOG_LOCATION" "$AZCOPY_JOB_PLAN_LOCATION"
export GNAF_SLICE=$HOME/gnaf-data/release/ed4-gnaf-1
mkdir -p "$W"
: > "$STATS"
cd "$repo" # the root justfile, which has the pattern module

log() { echo "pipeline $(date -u +%T): $*"; }
# An upload that fails stops the pipeline. Run 49430894988 (2026-12-15) built for 3.5 hours while
# every upload failed, because `put … && rm` let the failures pass, and lost its KG at the end.
put() {
  azcopy copy "$@" --overwrite=true --log-level=ERROR --output-level=essential && return
  log "upload failed: $*"; id; ls -ld "$HOME" "$HOME/.azcopy" "$AZCOPY_LOG_LOCATION" "$AZCOPY_JOB_PLAN_LOCATION" 2>&1; exit 1
}
# Whether a blob exists: it lists with its length. azcopy failing for any reason but a missing blob
# stops the pipeline; run 49430894988
# read its failures as "not cached" and built every stage again although the cache had them.
exists() {
  local out
  out=$(azcopy list "$1" --output-type=text 2>&1) && { grep -q 'Content Length' <<< "$out"; return; }
  # A missing blob also fails (404); a local, sign-in or permission failure stops the pipeline.
  if grep -qE 'Problem making|permission denied|AuthorizationPermissionMismatch|AuthorizationFailure|AuthenticationFailed|RESPONSE 403|Please run' <<< "$out"; then
    log "azcopy list failed for $1: ${out:0:300}"; exit 1
  fi
  return 1
}

# ---- measurement: a sampler writes one line every 5 s (memory used, CPU busy, disk used).
sampler() {
  local prev cur
  read -r -a prev < <(head -1 /proc/stat)
  while sleep 5; do
    read -r -a cur < <(head -1 /proc/stat)
    awk -v a="${prev[*]}" -v b="${cur[*]}" -v disk="$(df -B1 --output=used "$HOME/" | tail -1)" '
      BEGIN { split(a, p); split(b, c); t = 0; for (i = 2; i <= 9; i++) t += c[i] - p[i]
              idle = (c[5] + c[6]) - (p[5] + p[6]) }
      /^MemTotal/ { mt = $2 } /^MemAvailable/ { ma = $2 }
      END { printf "%d %d %.1f %d\n", systime(), (mt - ma) * 1024, t ? 100 * (t - idle) / t : 0, disk }' /proc/meminfo
    prev=("${cur[@]}")
  done
}
sampler > "$W/samples" &
SAMPLER=$!

# ---- preflight: write, list and delete a probe blob in each container as this user.
echo "$RUN" > "$W/probe.txt"
for c in "$KG" "$DATA"; do
  put "$W/probe.txt" "$c/build-runs-probe/$RUN.txt"
  exists "$c/build-runs-probe/$RUN.txt" || { log "preflight: $c/build-runs-probe/$RUN.txt was not listed after upload"; exit 1; }
  azcopy rm "$c/build-runs-probe/$RUN.txt" --log-level=ERROR --output-level=essential || { log "preflight: cannot delete in $c"; exit 1; }
done
log "preflight: uploads to kg-store and data work"

# ---- STAGES=bench: the Fuseki and QLever benchmark (pattern/kg/qlever/national.sh). It runs first on
# the ACT slice, and only if that passed (answers checked) on the national KG: the published inputs
# and their Fuseki snapshot. STAGES=bench-slice stops after the slice. Each run uploads its results to
# kg-store/build-runs/<run>/ (fair-bench-slice/, fair-bench/) as soon as it ends, passed or not.
if [[ ${STAGES:-} == bench || ${STAGES:-} == bench-slice ]]; then
  trap 'kill $SAMPLER 2>/dev/null || true' EXIT
  gzip -dc "$repo/pattern/kg/measurements/qlever-bench-2026-12-16-profiles/sessions/recorded.calls.json.gz" > "$W/calls.json"
  azcopy copy "$KG/inputs/SHA256SUMS" "$W/SHA256SUMS" --log-level=ERROR --output-level=essential
  # The snapshot key as the KG stage below computes it, from the published inputs.
  snap=$(cat "$W/SHA256SUMS" "$repo/pattern/kg/config.ttl" "$repo/pattern/kg/load.sh" <(echo "$FUSEKI_IMAGE") | sha256sum | cut -c1-16)
  exists "$KG/snapshots/$snap/state.json" || { log "bench: no snapshot $snap in $KG/snapshots"; exit 1; }
  bench() {
    env ACCOUNT="$ACCOUNT" CLIENT_ID="$AZCOPY_MSI_CLIENT_ID" SNAPSHOT="$snap" RUN="$RUN" "$@" \
      bash "$repo/pattern/kg/qlever/national.sh" "$W/calls.json"
  }
  log "bench: the ACT slice"
  bench SLICE=1 W="$W/bench-slice" 2>&1 | sed -u 's/^/[bench-slice] /' \
    || { log "bench: the slice run failed; results in $KG/build-runs/$RUN/fair-bench-slice/"; exit 1; }
  [[ $STAGES == bench-slice ]] && { log "bench: the slice run passed"; exit 0; }
  rm -rf "$W/bench-slice"; docker volume rm drx-bench-slice >/dev/null 2>&1 || true
  log "bench: the national KG, snapshot $snap"
  bench W="$W/bench" 2>&1 | sed -u 's/^/[bench] /' \
    || { log "bench: the national run failed; results in $KG/build-runs/$RUN/fair-bench/"; exit 1; }
  log "bench: done; results in $KG/build-runs/$RUN/fair-bench/"
  exit 0
fi
SMOKE=$([[ ${STAGES:-} == smoke ]] && echo 1 || echo 0)
# Where the KG's snapshot and the published files go: under smoke/<run>/ for STAGES=smoke.
SNAPS=$KG/snapshots PUB=$KG PUBDATA=$DATA
(( SMOKE )) && SNAPS=$KG/smoke/$RUN/snapshots PUB=$KG/smoke/$RUN PUBDATA=$DATA/smoke/$RUN
trap 'kill $SAMPLER 2>/dev/null || true' EXIT

record() { # <stage> <key> <cached> <start> <end> <outputs...>
  local stage=$1 key=$2 cached=$3 t0=$4 t1=$5 quads=0 f; shift 5
  for f in $(for o in "$@"; do find "$HOME/$o" -name '*.nq.gz' 2>/dev/null; done); do
    quads=$((quads + $(zcat "$f" | wc -l)))
  done
  awk -v s="$stage" -v k="$key" -v c="$cached" -v t0="$t0" -v t1="$t1" -v q="$quads" '
    $1 >= t0 && $1 <= t1 { n++; cpu += $3; if ($2 > mem) mem = $2; if (!d0) d0 = $4; d1 = $4 }
    END { printf "{\"stage\":\"%s\",\"key\":\"%s\",\"cached\":%s,\"seconds\":%d,\"peakMemoryBytes\":%d,\"meanCpuPercent\":%.1f,\"diskUsedBytes\":%d,\"diskGrowthBytes\":%d,\"quads\":%d,\"quadsPerSecond\":%d}\n",
            s, k, c, t1 - t0, mem, n ? cpu / n : 0, d1, d1 - d0, q, (t1 > t0 && c == "false") ? q / (t1 - t0) : 0 }' "$W/samples" >> "$STATS"
}

# ---- stages
declare -A KEY
key() { # <stage> <code paths> <deps>
  local stage=$1 paths=$2 deps=$3 p d
  {
    echo "$stage $SQLIB_COMMIT $TOOLS_KEY"
    for p in $paths; do echo "$p $(git -C "$repo" rev-parse "HEAD:$p")"; done
    for d in $deps; do echo "$d ${KEY[$d]}"; done
  } | sha256sum | cut -c1-16
}

# stage <name> <code paths> <deps> <outputs under $HOME> -- <command...>
stage() {
  local name=$1 paths=$2 deps=$3 outs=$4 k blob t0; shift 5
  k=$(key "$name" "$paths" "$deps"); KEY[$name]=$k
  [[ -n ${STAGES:-} && " $STAGES " != *" $name "* ]] && { log "$name: skipped"; return; }
  blob="$KG/build-cache/$name/$k.tar.zst"
  t0=$(date +%s)
  if [[ " ${REFRESH:-} " != *" $name "* ]] && exists "$blob"; then
    log "$name: from the cache ($k)"
    azcopy copy "$blob" "$W/$name.tar.zst" --log-level=ERROR --output-level=essential
    tar -C "$HOME" -I zstd -xf "$W/$name.tar.zst" && rm "$W/$name.tar.zst"
    record "$name" "$k" true "$t0" "$(date +%s)" $outs
    return
  fi
  log "$name: building ($k)"
  (cd "$repo" && "$@") 2>&1 | sed -u "s/^/[$name] /"
  local t1; t1=$(date +%s)
  log "$name: built in $((t1 - t0)) s; caching"
  (cd "$HOME" && tar -I 'zstd -T0 -3' -cf "$W/$name.tar.zst" $outs)
  put "$W/$name.tar.zst" "$blob" && rm "$W/$name.tar.zst"
  record "$name" "$k" false "$t0" "$t1" $outs
}

# The images: rebuilt each run from this checkout and the pinned sqlib.
TOOLS_KEY=$(git -C "$repo" rev-parse HEAD:pattern/docker)
setup() {
  git -C "$HOME/sqlib" checkout -q "$SQLIB_COMMIT"
  (cd "$HOME/sqlib" && pnpm install --frozen-lockfile --silent && pnpm build) # for text, on the host
  just pattern::tools-image pattern::image pattern::stacks::image
}

studies() {
  for a in pattern/study/areas/*.geojson; do just pattern::study-area "$a"; done
  just pattern::priority
  just pattern::fire-damage
}

travel() {
  local s
  for s in pattern/travel/studies/*/; do TRAVEL_STUDY=$(basename "$s") just pattern::travel; done
}

t0=$(date +%s); log "setup"; setup 2>&1 | sed -u 's/^/[setup] /'; record setup - false "$t0" "$(date +%s)"
mkdir -p "$HOME/pattern-data/stacks/$REL"
if (( ! SMOKE )); then
stage pattern "pattern/build pattern/vocab" "" "pattern-data/release pattern-data/sources" -- just pattern::build
stage text    "pattern/text" "" "text-data/release" -- just pattern::text sources setup p1 extract wiki prov rdf verify
stage places  "pattern/text" "pattern" "places-data/release" -- just pattern::places sources setup jobs prov rdf verify
stage stats   "pattern/stats" "pattern" \
  "stats-data/release stats-data/sources stats-data/work/out/long/mb-counts.parquet pattern-data/stacks/$REL/stats" \
  -- just pattern::stats sources setup jobs prov rdf display verify
stage gnaf    "pattern/gnaf" "pattern" "gnaf-data/release pattern-data/stacks/$REL/gnaf" -- env MEMORY_LIMIT=40GB just pattern::gnaf
stage studies "pattern/study" "pattern stats gnaf" "pattern-data/study" -- studies
stage travel  "pattern/travel" "pattern stats" "pattern-data/stacks/$REL/travel" -- travel
stage stacks  "pattern/stacks/build" "pattern stats gnaf travel" \
  "pattern-data/stacks/$REL/tiles pattern-data/stacks/$REL/stacks.json" -- just pattern::stacks::build
fi

[[ -n ${STAGES:-} ]] && (( ! SMOKE )) && { log "stages done; not publishing"; exit 0; }

# ---- the KG: load Fuseki from the inputs in kg-inputs.txt, then publish the sqlib catalogue.
mkdir -p "$W/in"; : > "$W/SHA256SUMS"
if (( SMOKE )); then
  # The last published inputs, cut to the ACT slice with slice.sh's filter.
  log "smoke: the ACT slice of $KG/inputs/"
  mkdir -p "$W/src"
  azcopy copy "$KG/inputs/*" "$W/src/" --include-pattern '*.nq.gz' --log-level=ERROR --output-level=essential
  for f in "$W"/src/*.nq.gz; do
    name=$(basename "$f")
    zcat "$f" | grep -avE '^<[^>]*/(mb|sa1|sa2|sa3|sa4|gccsa|sal|lga)/[1-79][^>]*>|^<[^>]*/address/GA(NSW|VIC|QLD|SA|WA|TAS|NT|OT)' | gzip -1 > "$W/in/$name" || true
    (cd "$W/in" && sha256sum "$name") >> "$W/SHA256SUMS"
  done
  rm -rf "$W/src"
else
while read -r f; do
  [[ -z $f || $f == \#* ]] && continue
  f=${f/#\~/$HOME}; name="$(basename "$(dirname "$f")")-$(basename "$f")"
  ln -sf "$f" "$W/in/$name"
  (cd "$W/in" && sha256sum "$name") >> "$W/SHA256SUMS"
done < "$repo/pattern/deploy/kg-inputs.txt"
fi
cp "$W/SHA256SUMS" "$W/in/SHA256SUMS"
snap=$(cat "$W/SHA256SUMS" "$repo/pattern/kg/config.ttl" "$repo/pattern/kg/load.sh" <(echo "$FUSEKI_IMAGE") | sha256sum | cut -c1-16)
t0=$(date +%s)
if (( ! SMOKE )) && exists "$SNAPS/$snap/state.json"; then
  # The catalogue below is published against the KG, so restore it into the volume.
  log "kg: snapshot $snap exists; restoring it"
  docker volume create kg-fuseki >/dev/null
  docker run --rm -v kg-fuseki:/data alpine:3.22 sh -c 'rm -rf /data/* && chmod 777 /data'
  azcopy copy "$SNAPS/$snap/fuseki/*" "$W/fuseki/" --recursive --log-level=ERROR --output-level=essential
  docker run --rm -v kg-fuseki:/data -v "$W/fuseki:/in:ro" alpine:3.22 sh -c 'cp -a /in/. /data/'
  rm -rf "$W/fuseki"
  record kg "$snap" true "$t0" "$(date +%s)"
else
  log "kg: loading snapshot $snap"
  mapfile -t files < <(awk -v d="$W/in" '{print d "/" $2}' "$W/SHA256SUMS")
  # A rerun on the same VM after the load finished (the marker holds its load.json) skips the load.
  loaded=$HOME/kg-loaded/$snap.json
  if [[ -f $loaded ]]; then
    log "kg: $snap already loaded in the kg-fuseki volume on this VM"
    cp "$loaded" "$repo/pattern/kg/measurements/load.json"
  else
    # The Lucene indexer ran out of a 4 GB heap while listing the national G-NAF addresses to index
    # (2026-12-11).
    (cd "$repo/pattern/kg" && FUSEKI_IMAGE=$FUSEKI_IMAGE LOADER=xloader XLOADER_THREADS=$(nproc) \
       XLOADER_JAVA_OPTS=-Xmx8g LOAD_JAVA_OPTS=-Xmx32g LOAD_LIMITS="--memory 48g --memory-swap 48g --cpus $(nproc)" ./load.sh "${files[@]}") 2>&1 | sed -u 's/^/[kg] /'
    mkdir -p "$HOME/kg-loaded" && cp "$repo/pattern/kg/measurements/load.json" "$loaded"
  fi
  (cd "$repo/pattern/kg" && docker compose stop fuseki)
  # The volume belongs to root: copy it out through a container, then upload the copy.
  docker run --rm -v kg-fuseki:/data:ro -v "$W:/o" alpine:3.22 sh -c "cp -a /data /o/fuseki && chown -R $(id -u):$(id -g) /o/fuseki"
  put "$W/fuseki/*" "$SNAPS/$snap/fuseki/" --recursive
  printf '{\n  "key": "%s",\n  "at": "%s",\n  "fusekiImage": "%s",\n  "bytes": %s,\n  "load": %s,\n  "inputs": %s\n}\n' \
    "$snap" "$(date -u +%FT%TZ)" "$FUSEKI_IMAGE" "$(du -sb "$W/fuseki" | cut -f1)" \
    "$(cat "$repo/pattern/kg/measurements/load.json")" "$(jq -Rs 'split("\n") | map(select(length > 0))' "$W/SHA256SUMS")" > "$W/state.json"
  put "$W/state.json" "$SNAPS/$snap/state.json"
  rm -rf "$W/fuseki"
  record kg "$snap" false "$t0" "$(date +%s)"
  cp "$repo/pattern/kg/measurements/load.json" "$W/load.json"
fi

# The sqlib catalogue: publish the stored queries into a fresh kg-sqlib volume, against the KG.
t0=$(date +%s)
(cd "$repo/pattern/kg" && docker compose down 2>/dev/null; docker volume rm kg-pattern_kg-sqlib 2>/dev/null || true)
SQLIB_IMAGE=$SQLIB_IMAGE FUSEKI_IMAGE=$FUSEKI_IMAGE just pattern::up 2>&1 | sed -u 's/^/[catalogue] /'
(cd "$repo/pattern/kg" && docker compose stop sqlib)
docker run --rm -v kg-pattern_kg-sqlib:/s:ro -v "$W:/o" alpine:3.22 sh -c "cp /s/library.sqlite* /o/ && chown $(id -u):$(id -g) /o/library.sqlite*"
python3 -c 'import sqlite3,sys; s=sqlite3.connect(sys.argv[1]); d=sqlite3.connect(sys.argv[2]); s.backup(d); d.close()' \
  "$W/library.sqlite" "$W/catalogue.sqlite"
(cd "$repo/pattern/kg" && docker compose down)
record catalogue - false "$t0" "$(date +%s)"

# ---- publish: inputs, catalogue, the site VM's files (start.sh last), and the map files.
t0=$(date +%s)
log "publish"
azcopy rm "$PUB/inputs" --recursive --log-level=ERROR --output-level=essential 2>/dev/null || true
put "$W/in/*" "$PUB/inputs/" --follow-symlinks
put "$W/catalogue.sqlite" "$PUB/sqlib/library.sqlite"
echo "SITE_ADDRESS=${SITE_ADDRESS:?SITE_ADDRESS names the API host}" > "$W/site.env"
put "$W/site.env" "$PUB/vm/site.env"
for f in pattern/kg/compose.yaml pattern/kg/config.ttl pattern/kg/Caddyfile pattern/kg/load.sh pattern/deploy/vm/compose.azure.yaml; do
  put "$repo/$f" "$PUB/vm/$(basename "$f")"
done
put "$repo/pattern/deploy/vm/start.sh" "$PUB/vm/start.sh"
cc='public, max-age=300'
if (( SMOKE )); then
  put "$W/SHA256SUMS" "$PUBDATA/$REL/stacks/SHA256SUMS" --cache-control "$cc"
else
put "$HOME/pattern-data/release/$REL/*" "$DATA/$REL/data/" --include-pattern '*.sop.parquet;manifest.json;prov.json' --cache-control "$cc"
put "$HOME/pattern-data/stacks/$REL/stacks.json" "$DATA/$REL/stacks/stacks.json" --cache-control "$cc"
for d in gnaf stats tiles travel; do put "$HOME/pattern-data/stacks/$REL/$d" "$DATA/$REL/stacks/" --recursive --cache-control "$cc"; done
fi
record publish - false "$t0" "$(date +%s)"

jq -s --arg run "$RUN" --arg commit "$(git -C "$repo" rev-parse HEAD)" --arg sqlib "$SQLIB_COMMIT" --arg snap "$snap" \
  --argjson cpus "$(nproc)" --argjson mem "$(awk '/MemTotal/ {print $2 * 1024}' /proc/meminfo)" \
  --slurpfile load <(cat "$W/load.json" 2>/dev/null || echo null) \
  '{run: $run, commit: $commit, sqlibCommit: $sqlib, snapshot: $snap, cpus: $cpus, memoryBytes: $mem, load: $load[0], stages: .}' \
  "$STATS" > "$W/stats.json"
put "$W/stats.json" "$KG/build-runs/$RUN/stats.json"
if (( SMOKE )); then
  # Everything published was found where it was put; the smoke files go.
  for b in "$SNAPS/$snap/state.json" "$PUB/sqlib/library.sqlite" "$PUB/vm/start.sh" "$PUBDATA/$REL/stacks/SHA256SUMS"; do
    exists "$b" || { log "smoke: $b is missing after the upload"; exit 1; }
  done
  azcopy rm "$PUB" --recursive --log-level=ERROR --output-level=essential
  azcopy rm "$PUBDATA" --recursive --log-level=ERROR --output-level=essential
  log "smoke: passed"
fi
log "done: $KG/build-runs/$RUN/stats.json"
