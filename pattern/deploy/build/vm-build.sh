#!/bin/bash
# The build VM's custom data (build.bicep fills in the __NAMES__): cloud-init runs it once, at the
# first boot. It installs the tools, mounts the local NVMe, checks out __COMMIT__ of __REPO__,
# runs pattern/deploy/build/pipeline.sh as the user builder, uploads the log, restarts the site VM
# so that it restores the new KG snapshot, and deletes this VM. KEEP=1 keeps the VM after the build.
set -uxo pipefail
exec > >(tee -a /var/log/dr-build.log) 2>&1

ACCOUNT=__ACCOUNT__
RUN=__RUN__
COMMIT=__COMMIT__
REPO=__REPO__
CLIENT_ID=__CLIENT_ID__
SITE_VM=__SITE_VM__
SITE_ADDRESS=__SITE_ADDRESS__
FUSEKI_IMAGE=__FUSEKI_IMAGE__
SQLIB_IMAGE=__SQLIB_IMAGE__
STAGES=__STAGES__
REFRESH=__REFRESH__
KEEP=__KEEP__
KG=https://$ACCOUNT.blob.core.windows.net/kg-store
export AZCOPY_AUTO_LOGIN_TYPE=MSI AZCOPY_MSI_CLIENT_ID=$CLIENT_ID AZCOPY_LOG_LOCATION=/var/log/azcopy
# root and the user builder both run azcopy, and the pipeline runs as builder: a log folder that
# root made first refused builder (run 49430894988 lost its uploads), so every user may write it.
mkdir -p /var/log/azcopy && chmod 1777 /var/log/azcopy

finish() {
  local status=$1
  echo "dr-build: status $status"
  echo "{\"run\": \"$RUN\", \"commit\": \"$COMMIT\", \"status\": $status, \"at\": \"$(date -u +%FT%TZ)\"}" > /var/log/dr-build.json
  azcopy copy /var/log/dr-build.log "$KG/build-runs/$RUN/build.log" --overwrite=true --log-level=ERROR
  azcopy copy /var/log/dr-build.json "$KG/build-runs/$RUN/done.json" --overwrite=true --log-level=ERROR
  az login --identity --client-id "$CLIENT_ID" -o none
  local id rg
  id=$(curl -s -H Metadata:true 'http://169.254.169.254/metadata/instance/compute/resourceId?api-version=2021-02-01&format=text')
  rg=$(cut -d/ -f5 <<< "$id")
  # The site VM restores the new snapshot at its next start (vm/start.sh).
  if [[ $status == 0 && -z $STAGES ]] && az vm show -g "$rg" -n "$SITE_VM" -o none 2>/dev/null; then
    az vm restart -g "$rg" -n "$SITE_VM" --no-wait
  fi
  [[ $KEEP == 1 ]] && exit "$status"
  az vm delete --ids "$id" --yes --no-wait
  exit "$status"
}

# ---- tools
cat > /etc/docker-daemon.json <<'EOF'
{ "data-root": "/mnt/nvme/docker" }
EOF
apt-get update
apt-get install -y ca-certificates curl git jq zstd bc mdadm python3 python3-venv gzip unzip
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
echo "deb [arch=amd64 signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
  > /etc/apt/sources.list.d/docker.list
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt-get install -y nodejs
npm install --global pnpm@11.1.2
curl -fsSL https://aka.ms/InstallAzureCLIDeb | bash
curl -fsSL https://aka.ms/downloadazcopy-v10-linux | tar -xz --strip-components=1 -C /usr/local/bin --wildcards '*/azcopy'
curl -fsSL https://just.systems/install.sh | bash -s -- --tag 1.50.0 --to /usr/local/bin
curl -fsSL https://astral.sh/uv/0.9.7/install.sh | env UV_INSTALL_DIR=/usr/local/bin UV_NO_MODIFY_PATH=1 sh

# ---- the local NVMe, striped when there are several drives, holds Docker and the builder's home.
mapfile -t disks < <(lsblk -dn -o NAME,MODEL | awk '/NVMe Direct Disk/ {print "/dev/" $1}')
(( ${#disks[@]} > 0 )) || { echo "no local NVMe drive"; finish 1; }
dev=${disks[0]}
if (( ${#disks[@]} > 1 )); then
  mdadm --create /dev/md/build --run --level=0 --raid-devices=${#disks[@]} "${disks[@]}"
  dev=/dev/md/build
fi
mkfs.ext4 -q -F -m 0 -E nodiscard "$dev"
mkdir -p /mnt/nvme && mount -o noatime "$dev" /mnt/nvme
mkdir -p /etc/docker && mv /etc/docker-daemon.json /etc/docker/daemon.json
apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin docker-buildx-plugin || finish 1

useradd -m -d /mnt/nvme/builder -s /bin/bash -G docker builder
loginctl enable-linger builder
uid=$(id -u builder)
for _ in $(seq 1 30); do [[ -S /run/user/$uid/bus ]] && break; sleep 2; done

as_builder() {
  runuser -u builder -- env HOME=/mnt/nvme/builder XDG_RUNTIME_DIR=/run/user/$uid \
    DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/$uid/bus "$@"
}
as_builder git clone -q "$REPO" /mnt/nvme/builder/asgs-rdf || finish 1
as_builder git -C /mnt/nvme/builder/asgs-rdf checkout -q "$COMMIT" || finish 1
as_builder git clone -q https://github.com/recalcitrantsupplant/sqlib /mnt/nvme/builder/sqlib || finish 1

# ---- the build
as_builder env ACCOUNT="$ACCOUNT" RUN="$RUN" SITE_ADDRESS="$SITE_ADDRESS" FUSEKI_IMAGE="$FUSEKI_IMAGE" \
  SQLIB_IMAGE="$SQLIB_IMAGE" STAGES="$STAGES" REFRESH="$REFRESH" \
  AZCOPY_AUTO_LOGIN_TYPE=MSI AZCOPY_MSI_CLIENT_ID="$CLIENT_ID" \
  bash /mnt/nvme/builder/asgs-rdf/pattern/deploy/build/pipeline.sh
finish $?
