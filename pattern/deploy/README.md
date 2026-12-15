# Azure deployment of the Disaster Resilience Explorer

These files deploy the Disaster Resilience Explorer's data and API to one Azure resource group, and
the app to the repository's GitHub Pages site. The data and the KG are built in Azure from a git
commit, by a build VM that exists only while it builds. The architecture
and its costs are on the deployment architecture page:
https://claude.ai/artifact/Nnvd7FgrSYudgnB4Pj5TLK

| File | What |
| --- | --- |
| `main.bicep` | Storage account with containers `data` (anonymous read, CORS) and `kg-store` (private); VM `Standard_L2as_v4` with a public IP, DNS label, NSG (80 and 443 open, 22 from `sshSource`) and a managed identity with Storage Blob Data Contributor on `kg-store` |
| `vm/bootstrap.sh` | The VM's custom data, run once at first boot: Docker, azcopy, mdadm, jq, `/etc/kg/env`, and `kg-start.service` |
| `vm/start.sh` | Run at every boot: mounts the local NVMe (RAID 0 over several drives), restores or builds the KG, starts the services |
| `vm/compose.azure.yaml` | Overlay on `pattern/kg/compose.yaml`: read-only sqlib, Caddy on 80 and 443 with its certificate kept, no restart at boot before the NVMe is mounted |
| `build.bicep` | One build VM, `Standard_E8ads_v7` (8 vCPU, 64 GB, 440 GB local NVMe), running as the identity `dr-explorer-builder` that `main.bicep` creates |
| `build/vm-build.sh` | The build VM's custom data: installs the tools, checks out the commit, runs `pipeline.sh`, uploads the log, restarts the site VM and deletes the build VM |
| `build/pipeline.sh` | Builds every release with the `just pattern::*` recipes, loads the KG, publishes the sqlib catalogue, and uploads everything; writes `stats.json` |
| `build/pins.env` | The sqlib commit the build uses |
| `kg-inputs.txt` | The N-Quads the KG is built from, in load order |
| `deploy.sh` | Runs the templates, shows the build runs, and starts the Pages workflow |
| `../../.github/workflows/build.yml` | Starts a build VM on a push to `main` that changes the pipeline, or by hand |
| `../../.github/workflows/pages.yml` | Builds `pattern/stacks/web` and publishes it to GitHub Pages, with `origins.json` written from the repository variables `DR_DATA`, `DR_STACKS` and `DR_API` |

## Deploy

Sign in with `az login` on an account that can create resource groups in the Kurrawong Azure
Subscription. `deploy.sh` passes `--subscription` on every call and does not change the CLI's
default subscription. It also needs jq and the GitHub CLI signed in as an admin of
[Kurrawong/disaster-resilience-explorer](https://github.com/Kurrawong/disaster-resilience-explorer).

```sh
pattern/deploy/deploy.sh what-if   # what main.bicep would change in resource group dr-explorer
pattern/deploy/deploy.sh infra     # creates or updates the resources; writes pattern/deploy/.outputs.json
STAGES=smoke pattern/deploy/deploy.sh build   # the end-to-end check on the ACT slice first: about 30 min, publishes nothing
pattern/deploy/deploy.sh build     # a build VM for origin/main: data, KG, publish, then the site VM restarts
pattern/deploy/deploy.sh status    # the build runs in kg-store/build-runs/ and any build VM still running
pattern/deploy/deploy.sh site      # sets DR_DATA, DR_STACKS and DR_API on the repository and runs the Pages workflow
```

`deploy.sh all` runs `infra`, `build` and `site` in order. `infra` prints the outputs, among them the API
address (`apiBase`) and the SSH target (`sshTarget`).

`deploy.sh site` turns on GitHub Pages for the repository the first time, with GitHub Actions as
its source. After that, every push to `main` that changes the app rebuilds and republishes it. The
app is at https://kurrawong.github.io/disaster-resilience-explorer/ until it has its own host
name. GitHub Pages sends `cache-control: max-age=600` on every file, so a new version can take up
to 10 minutes to reach a browser that had the page open; the page fetches `origins.json` with
`cache: no-store`.

The site VM waits up to an hour after its first boot for `kg-store/vm/start.sh`, which the build
uploads near its end. A first build takes longer than that, so the site VM gives up; the build
restarts it when it finishes, and it then restores the snapshot. Follow the site VM with:

```sh
ssh <sshTarget> journalctl -fu kg-start
```

## Build

Run `STAGES=smoke` first and start the national build only after `kg-store/build-runs/<run>/done.json`
shows status 0: the smoke run loads, indexes, uploads and publishes the ACT slice under
`kg-store/smoke/<run>/` and `data/smoke/<run>/`, then deletes them. A push to `main` that changes the
pipeline runs only the smoke check. Every failed upload stops the pipeline, and a probe upload to both
containers runs before any work.

`deploy.sh build`, or the workflow `build.yml`, deploys `build.bicep` for one commit. The build VM
runs `build/pipeline.sh`, which does the stages below in order with the `just pattern::*` recipes,
on the VM's local NVMe:

| Stage | Recipe | Reads |
| --- | --- | --- |
| `pattern` | `build`: release ed4-pattern-1 | |
| `text` | `text`: release ed4-text-1 | |
| `places` | `places`: release ed4-places-1 | `pattern` |
| `stats` | `stats`: release ed4-stats-1 and its map files | `pattern` |
| `gnaf` | `gnaf`: release ed4-gnaf-1, every state, and its map files | `pattern` |
| `studies` | `study-area` for each area in `pattern/study/areas/`, `priority`, `fire-damage` | `pattern`, `stats`, `gnaf` |
| `travel` | `travel` for each study in `pattern/travel/studies/` | `pattern`, `stats` |
| `stacks` | `stacks::build`: cell tiles and `stacks.json` | `pattern`, `stats`, `gnaf`, `travel` |

Each stage's outputs are cached in `kg-store/build-cache/<stage>/<key>.tar.zst`. The key hashes
the git trees of the stage's code, the keys of the stages it reads, the sqlib commit in
`build/pins.env` and the tool image's `pattern/docker`. A commit that changes one stage's code
builds that stage and the stages that read it; the others come from the cache. Source data is
fetched when a stage builds, so to take new source data without a code change, name the stages in
`REFRESH`, as in `REFRESH="stats gnaf" deploy.sh build`, or in the workflow's `refresh` input.

After the stages, the pipeline loads Fuseki from `kg-inputs.txt` and uploads the store as
`kg-store/snapshots/<key>/` with the key the site VM computes, publishes the stored queries into a
new sqlib catalogue, and uploads the inputs, the catalogue, the site VM's files and the map files.
It writes `kg-store/build-runs/<run>/stats.json`: for each stage the seconds, the peak memory used
on the VM, the mean CPU use, the disk used, the quads written and quads per second, and whether it
came from the cache; and Fuseki's load timings. `build.log` and `done.json` go beside it. Then the
build VM restarts the site VM, which restores the new snapshot, and deletes itself with its disk,
network interface and public IP.

`STAGES="pattern text" deploy.sh build` builds only the stages named and publishes nothing, for
trying a change. `KEEP=1` keeps the build VM after the build; delete it with
`az vm delete -g dr-explorer -n dr-build-<run>`.

### Start builds from GitHub

`build.yml` signs in to Azure with OpenID Connect, as the user-assigned identity
`dr-explorer-github` in the resource group `dr-explorer`. The identity has a federated credential
for `main` and Contributor on the
resource group, and no secret. The repository variables `AZURE_CLIENT_ID` (the identity's client
ID), `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID` and `DR_SSH_PUBLIC_KEY` hold the rest. GitHub
names the repository by owner and repository IDs in the token's subject, so the credential's
subject is `repo:Kurrawong@89917244/disaster-resilience-explorer@1490901572:ref:refs/heads/main`.
The workflow is skipped while `AZURE_CLIENT_ID` is unset. `deploy.sh build` refuses to start while a
build VM exists, so a push during a build starts nothing.

## How the VM finds its KG

`start.sh` hashes `kg-store/inputs/SHA256SUMS`, `config.ttl`, `load.sh` and the Fuseki image name
into a snapshot key. It then does the first of these that applies:

1. The KG on the NVMe already has that key (the VM was rebooted, not deallocated): keep it.
2. `kg-store/snapshots/<key>/state.json` exists: download `kg-store/snapshots/<key>/fuseki/`.
3. Otherwise: download the inputs, check them against `SHA256SUMS`, run `load.sh`, upload the
   store to `kg-store/snapshots/<key>/fuseki/`, and upload `state.json` last.

A change to `kg-inputs.txt`, `config.ttl`, `load.sh` or the Fuseki image therefore gives a new
key. The build VM loads and uploads the snapshot for it before it restarts the site VM, so the
site VM restores it; it builds one itself only when the build stopped before the upload.
Old snapshots stay in `kg-store/snapshots/` until they are deleted.

## Use the kurrawong.ai host names

The planned names are `dr-explorer.app.dev.kurrawong.ai` for the app and
`dr-explorer-api.app.dev.kurrawong.ai` for the API (decision `caddy-and-kurrawong-subdomain`).

1. Point `dr-explorer-api.app.dev.kurrawong.ai` at the VM: a CNAME to the `vmFqdn` output.
2. Add `apiHostName=dr-explorer-api.app.dev.kurrawong.ai` to the `P` array in `deploy.sh`, then
   run `deploy.sh infra`, `deploy.sh build` (which uploads `site.env`), and `deploy.sh site`
   (which sets `DR_API` and rebuilds the page). Caddy gets the certificate for the new name when
   the build restarts the site VM.
3. Point `dr-explorer.app.dev.kurrawong.ai` at `kurrawong.github.io` with a CNAME, then set it as
   the Pages site's custom domain: `gh api -X PUT repos/Kurrawong/disaster-resilience-explorer/pages
   -f cname=dr-explorer.app.dev.kurrawong.ai`. GitHub gets the certificate; turn on "Enforce
   HTTPS" in the repository's Pages settings once it has.

## Change the VM size

Pass `vmSize=Standard_L4as_v4` (32 GB) to the deployment, for example by adding
`vmSize=Standard_L4as_v4` to the `P` array in `deploy.sh`, and run `deploy.sh infra`. Azure
deallocates the VM to resize it, which wipes the NVMe; the next start restores the snapshot.

## Not in this deployment

- Study weights for a newly drawn area (decision `demo-deploy-precomputed-studies-only`). "Draw
  an area" in the app has nothing to call.
- The label cache. The app names IRIs with its labels query.
