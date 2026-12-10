# Azure deployment of the Disaster Resilience Explorer

These files deploy the Disaster Resilience Explorer to one Azure resource group. The architecture
and its costs are on the deployment architecture page:
https://claude.ai/artifact/Nnvd7FgrSYudgnB4Pj5TLK

| File | What |
| --- | --- |
| `main.bicep` | Storage account with containers `data` (anonymous read, CORS) and `kg-store` (private); Static Web App (Free); VM `Standard_L2as_v4` with a public IP, DNS label, NSG (80 and 443 open, 22 from `sshSource`) and a managed identity with Storage Blob Data Contributor on `kg-store` |
| `vm/bootstrap.sh` | The VM's custom data, run once at first boot: Docker, azcopy, mdadm, jq, `/etc/kg/env`, and `kg-start.service` |
| `vm/start.sh` | Run at every boot: mounts the local NVMe (RAID 0 over several drives), restores or builds the KG, starts the services |
| `vm/compose.azure.yaml` | Overlay on `pattern/kg/compose.yaml`: read-only sqlib, Caddy on 80 and 443 with its certificate kept, no restart at boot before the NVMe is mounted |
| `kg-inputs.txt` | The N-Quads the KG is built from, in load order |
| `staticwebapp.config.json` | MIME types and cache headers for the Static Web App |
| `deploy.sh` | Runs the template and uploads everything |

## Deploy

Sign in with `az login` on an account that can create resource groups in the Kurrawong Azure
Subscription. `deploy.sh` passes `--subscription` on every call and does not change the CLI's
default subscription. It also needs azcopy, jq, Docker (to copy the sqlib catalogue out of its
volume), and Node with `pattern/stacks/web` installed (`npm ci` there).

```sh
pattern/deploy/deploy.sh what-if   # what main.bicep would change in resource group dr-explorer
pattern/deploy/deploy.sh infra     # creates or updates the resources; writes pattern/deploy/.outputs.json
pattern/deploy/deploy.sh kg        # the N-Quads (871 MB today), the sqlib catalogue and the VM's files
pattern/deploy/deploy.sh data      # the map files (about 400 MB)
pattern/deploy/deploy.sh site      # builds the app and deploys it to the Static Web App
```

`deploy.sh all` runs the last four in order. `infra` prints the outputs: the app's address
(`siteHost`), the API address (`apiBase`), and the SSH target (`sshTarget`).

The VM waits up to an hour after its first boot for `kg-store/vm/start.sh`, which `deploy.sh kg`
uploads last. With no snapshot in `kg-store/snapshots/`, the first start builds the KG. On
Monstera the same inputs took 41 minutes with 4 CPUs; the VM has 2. Follow it with:

```sh
ssh <sshTarget> journalctl -fu kg-start
```

## How the VM finds its KG

`start.sh` hashes `kg-store/inputs/SHA256SUMS`, `config.ttl`, `load.sh` and the Fuseki image name
into a snapshot key. It then does the first of these that applies:

1. The KG on the NVMe already has that key (the VM was rebooted, not deallocated): keep it.
2. `kg-store/snapshots/<key>/state.json` exists: download `kg-store/snapshots/<key>/fuseki/`.
3. Otherwise: download the inputs, check them against `SHA256SUMS`, run `load.sh`, upload the
   store to `kg-store/snapshots/<key>/fuseki/`, and upload `state.json` last.

A change to `kg-inputs.txt`, `config.ttl`, `load.sh` or the Fuseki image therefore gives a new
key, and the next start builds a new snapshot. To apply one, run `deploy.sh kg`, then restart
the VM or run `sudo systemctl restart kg-start` on it. The demo is down while the KG builds.
Old snapshots stay in `kg-store/snapshots/` until they are deleted.

## Use the kurrawong.ai host names

The planned names are `dr-explorer.app.dev.kurrawong.ai` for the app and
`dr-explorer-api.app.dev.kurrawong.ai` for the API (decision `caddy-and-kurrawong-subdomain`).

1. Point `dr-explorer-api.app.dev.kurrawong.ai` at the VM: a CNAME to the `vmFqdn` output.
2. Add `apiHostName=dr-explorer-api.app.dev.kurrawong.ai` to the `P` array in `deploy.sh`, then
   run `deploy.sh infra`, `deploy.sh kg` (which uploads `site.env`), and `deploy.sh site`
   (which writes the new API address into `origins.json`). Then restart `kg-start` on the VM;
   Caddy gets the certificate for the new name.
3. Point `dr-explorer.app.dev.kurrawong.ai` at the `siteHost` output with a CNAME, then add it to
   the Static Web App: `az staticwebapp hostname set -n dr-explorer -g dr-explorer --hostname
   dr-explorer.app.dev.kurrawong.ai --subscription "Kurrawong Azure Subscription"`.

## Change the VM size

Pass `vmSize=Standard_L4as_v4` (32 GB) to the deployment, for example by adding
`vmSize=Standard_L4as_v4` to the `P` array in `deploy.sh`, and run `deploy.sh infra`. Azure
deallocates the VM to resize it, which wipes the NVMe; the next start restores the snapshot.

## Not in this deployment

- The release ETL as a Container Apps job. The releases are built on Monstera and uploaded by
  `deploy.sh kg` and `deploy.sh data`.
- Study weights for a newly drawn area (decision `demo-deploy-precomputed-studies-only`). "Draw
  an area" in the app has nothing to call.
- The label cache. The app names IRIs with its labels query.
