#!/bin/bash
# Runs at every boot of the Azure VM (kg-start.service, from bootstrap.sh). It:
#   1. mounts the local NVMe at /mnt/nvme, striping the drives as RAID 0 when there are several.
#      The NVMe is wiped when the VM is deallocated, and kept over a reboot.
#   2. fetches the KG files (kg-store/vm/) and the sqlib catalogue (kg-store/sqlib/) from the kg-store container
#   3. works out the snapshot key: a hash of the inputs' SHA256SUMS, config.ttl, load.sh and the
#      Fuseki image. The KG on the NVMe is kept if it has that key. Else kg-store/snapshots/<key>/ is
#      restored if its state.json exists. Else the KG is built with load.sh from the N-Quads
#      in kg-store/inputs/ and saved as kg-store/snapshots/<key>/, with state.json uploaded last, so a build
#      that stops part way leaves no snapshot that looks complete.
#   4. starts Fuseki, sqlib and Caddy (pattern/kg/compose.yaml with compose.azure.yaml).
# The log is in `journalctl -u kg-start`.
set -euo pipefail
. /etc/kg/env
export AZCOPY_AUTO_LOGIN_TYPE=MSI AZCOPY_LOG_LOCATION=/var/log/azcopy
KG=https://$ACCOUNT.blob.core.windows.net/kg-store
W=/opt/kg
log() { echo "kg-start: $*"; }
get() { azcopy copy "$1" "$2" --overwrite=true --log-level=ERROR --output-level=essential "${@:3}"; }

# 1. Local NVMe.
if ! mountpoint -q /mnt/nvme; then
  if blkid -L kgnvme >/dev/null 2>&1; then
    mount -o noatime LABEL=kgnvme /mnt/nvme
  else
    mapfile -t disks < <(lsblk -dn -o NAME,MODEL | awk '/NVMe Direct Disk/ {print "/dev/" $1}')
    (( ${#disks[@]} > 0 )) || { log "no local NVMe drive"; exit 1; }
    dev=${disks[0]}
    if (( ${#disks[@]} > 1 )); then
      mdadm --create /dev/md/kgnvme --run --level=0 --raid-devices=${#disks[@]} "${disks[@]}"
      dev=/dev/md/kgnvme
    fi
    mkfs.ext4 -q -F -L kgnvme -m 0 -E nodiscard "$dev"
    mount -o noatime LABEL=kgnvme /mnt/nvme
  fi
fi
mkdir -p /mnt/nvme/fuseki /mnt/nvme/in
log "NVMe: $(df -h --output=source,size,avail /mnt/nvme | tail -1)"

# 2. Files.
get "$KG/vm/*" "$W/"
get "$KG/sqlib/*" /srv/sqlib/
cd "$W"
# site.env (from `deploy.sh kg`) holds the current API host name; custom data is read at creation only.
[[ -f site.env ]] && . ./site.env
cat > .env <<EOF
COMPOSE_PROJECT_NAME=kg-pattern
COMPOSE_FILE=compose.yaml:compose.azure.yaml
FUSEKI_IMAGE=$FUSEKI_IMAGE
SQLIB_IMAGE=$SQLIB_IMAGE
SITE_ADDRESS=$SITE_ADDRESS
FRONT_BIND=0.0.0.0
FRONT_PORT=80
EOF
set -a; . ./.env; set +a
docker volume inspect kg-fuseki >/dev/null 2>&1 \
  || docker volume create --driver local -o type=none -o o=bind -o device=/mnt/nvme/fuseki kg-fuseki >/dev/null
docker compose pull -q

# 3. The KG.
get "$KG/inputs/SHA256SUMS" "$W/SHA256SUMS"
key=$(cat SHA256SUMS config.ttl load.sh <(echo "$FUSEKI_IMAGE") | sha256sum | cut -c1-16)
log "snapshot key $key"
if [[ -f /mnt/nvme/kg.key && $(cat /mnt/nvme/kg.key) == "$key" ]]; then
  log "the KG on the NVMe has this key"
elif get "$KG/snapshots/$key/state.json" "$W/state.json" 2>/dev/null; then
  log "restoring snapshot $key"
  rm -f /mnt/nvme/kg.key
  find /mnt/nvme/fuseki -mindepth 1 -delete
  t0=$(date +%s)
  get "$KG/snapshots/$key/fuseki/*" /mnt/nvme/fuseki/ --recursive
  echo "$key" > /mnt/nvme/kg.key
  log "restored in $(( $(date +%s) - t0 )) s"
else
  log "no snapshot $key: building the KG"
  rm -f /mnt/nvme/kg.key
  find /mnt/nvme/in -mindepth 1 -delete
  get "$KG/inputs/*" /mnt/nvme/in/
  (cd /mnt/nvme/in && sha256sum -c --quiet SHA256SUMS)
  mapfile -t files < <(awk '{print "/mnt/nvme/in/" $2}' SHA256SUMS)
  # 2 vCPU: load.sh's default limits ask for 4.
  LOAD_LIMITS="--memory 12g --memory-swap 12g --cpus 2" ./load.sh "${files[@]}"
  docker compose stop fuseki
  log "saving snapshot $key"
  get "/mnt/nvme/fuseki/*" "$KG/snapshots/$key/fuseki/" --recursive
  printf '{\n  "key": "%s",\n  "at": "%s",\n  "fusekiImage": "%s",\n  "bytes": %s,\n  "load": %s,\n  "inputs": %s\n}\n' \
    "$key" "$(date -u +%FT%TZ)" "$FUSEKI_IMAGE" "$(du -sb /mnt/nvme/fuseki | cut -f1)" \
    "$(cat measurements/load.json)" "$(jq -Rs 'split("\n") | map(select(length > 0))' SHA256SUMS)" > state.json
  get state.json "$KG/snapshots/$key/state.json"
  echo "$key" > /mnt/nvme/kg.key
  find /mnt/nvme/in -mindepth 1 -delete
fi

# 4. Services.
docker compose up -d
log "up: $SITE_ADDRESS"
