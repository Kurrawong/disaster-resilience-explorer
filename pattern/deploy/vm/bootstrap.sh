#!/bin/bash
# The VM's custom data: cloud-init runs it once, at the first boot. main.bicep fills in the
# __NAMES__. It installs Docker, azcopy and mdadm, writes /etc/kg/env, and installs kg-start.service,
# which runs start.sh at every boot: the local NVMe is wiped whenever the VM is deallocated.
set -euxo pipefail

apt-get update
apt-get install -y ca-certificates curl mdadm jq
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
echo "deb [arch=amd64 signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
  > /etc/apt/sources.list.d/docker.list
apt-get update
apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
curl -fsSL https://aka.ms/downloadazcopy-v10-linux | tar -xz --strip-components=1 -C /usr/local/bin --wildcards '*/azcopy'

mkdir -p /etc/kg /opt/kg /srv/sqlib /mnt/nvme
cat > /etc/kg/env <<'EOF'
ACCOUNT=__ACCOUNT__
SITE_ADDRESS=__SITE_ADDRESS__
FUSEKI_IMAGE=__FUSEKI_IMAGE__
SQLIB_IMAGE=__SQLIB_IMAGE__
EOF

# A first copy of start.sh; each run fetches the current one from the kg-store container.
cat > /usr/local/bin/kg-start <<'EOF'
#!/bin/bash
set -euo pipefail
. /etc/kg/env
export AZCOPY_AUTO_LOGIN_TYPE=MSI
# start.sh is uploaded last by `deploy.sh kg`; wait up to an hour for it. The role assignment
# can also take a few minutes to apply after the first deployment.
for i in $(seq 1 180); do
  azcopy copy "https://$ACCOUNT.blob.core.windows.net/kg-store/vm/start.sh" /opt/kg/start.sh --overwrite=true --log-level=ERROR && break
  sleep 20
done
exec bash /opt/kg/start.sh
EOF
chmod +x /usr/local/bin/kg-start

cat > /etc/systemd/system/kg-start.service <<'EOF'
[Unit]
Description=Restore or build the KG on local NVMe, then start Fuseki, sqlib and Caddy
After=docker.service network-online.target
Wants=network-online.target
Requires=docker.service

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/local/bin/kg-start
# A national build takes over an hour on 2 vCPU.
TimeoutStartSec=6h

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable kg-start.service
systemctl start --no-block kg-start.service
