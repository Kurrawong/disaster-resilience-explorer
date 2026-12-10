# Blob storage and Front Door for the display stacks

These files put the release and stack files in Azure Blob Storage, with Azure Front Door Standard in
front of them as an option. The Area Brief page and the KG stay on the machine that runs the demo.
The benchmark then reads the map files from Azure instead of the emulated link.

| File | What |
| --- | --- |
| `main.bicep` | Storage account (StorageV2, LRS, Hot), container `stacks` with anonymous read, CORS for `GET`, `HEAD` and `OPTIONS`. With `frontDoor=true`: a Front Door Standard profile, endpoint, origin group, origin and route, with a rule that sets the CORS headers on every answer |
| `upload.sh` | Uploads `<release>/data/` (the SOP files, the cell SOP files, `manifest.json`, `prov.json`) and `<release>/stacks/` (`stacks.json`, `tiles/`, `display/`) with content types and `Cache-Control` |
| `az.sh` | Runs `az`, or the `mcr.microsoft.com/azure-cli` image when `az` is not installed |

## Run it

From the repository root, signed in with `az login` (or `azure/az.sh login`) on the subscription:

```sh
just pattern::stacks::azure-deploy                 # resource group asgs-stacks-demo, storage only
just pattern::stacks::azure-upload                 # the SOP release files and the map files
just pattern::stacks::azure-urls                   # the base URL for --blob
just pattern::stacks::measure-gpu https://<account>.blob.core.windows.net/stacks/ed4-pattern-1/ "Blob storage" \
  maplibre/mvt,maplibre/sop,arcgis/sop 3 measure/results-gpu-blob-monstera.json

just pattern::stacks::azure-deploy true             # adds Front Door; the storage stays as it is
just pattern::stacks::measure-gpu https://<endpoint>.azurefd.net/stacks/ed4-pattern-1/ "Front Door" \
  maplibre/mvt,maplibre/sop,arcgis/sop 3 measure/results-gpu-frontdoor-monstera.json

just pattern::stacks::azure-down                   # deletes the resource group
```

`node pattern/stacks/measure/render.mjs <results file>` prints the tables of one run. To see a
source in the page, pass the same URL to the demo: `just pattern::stacks::demo 3070 <url> "Front Door"`.

Settings: `STACKS_AZURE_RG` (default `asgs-stacks-demo`) and `STACKS_AZURE_LOCATION` (default
`australiaeast`).

## Caching

- Each release has its own path, so the release files and the stack files have
  `Cache-Control: public, max-age=31536000, immutable`. `manifest.json`, `prov.json` and
  `stacks.json` have `max-age=300`.
- A rebuild of the stack files under the same release name needs a new upload and a purge:
  `azure/az.sh afd endpoint purge -g asgs-stacks-demo --profile-name <profile> --endpoint-name <endpoint> --content-paths '/*'`.
- Front Door ignores the query string and does not compress. The tiles are gzipped inside the
  pmtiles files, and every other read is a byte range.
- Front Door answers range requests from 8 MB chunks of the file that it fetches from the
  container and caches (object chunking).
- The benchmark starts a fresh browser for each run, so the browser cache is always cold. The Front
  Door cache is cold only on the first run of each stack. Run the benchmark twice to see both.

## Costs

I estimate these from list prices; check the current Azure pricing for Australia East.

- Storage: about 2.4 GB of Hot LRS, a few cents a month.
- Reads: one benchmark of 3 stacks and 3 runs reads about 100 MB from Azure.
- Front Door Standard: a fixed monthly fee (about US$35) plus data transfer and requests. Delete
  the resource group after the tests if the demo does not need to stay up.

## Not checked

- I have not deployed this template. `az bicep build --file pattern/stacks/azure/main.bicep`
  checks it before a deploy.
- Some subscriptions have a policy that forbids anonymous blob access. The deploy then fails on the
  container. Front Door can then reach a private container through a SAS or Private Link (Premium).

## ETL containers: raw and derived

The same storage account holds two private containers for the text-dataset ETL.

| Container | Path | Holds | SAS permissions |
| --- | --- | --- | --- |
| `raw` | `<source>/<YYYY-MM-DD>/<file>` | Each download as fetched | read, create, list: a blob cannot be overwritten or deleted |
| `derived` | `<release>/<job>/<run id>/` | The N-Triples, run report and job file of each sqlib run | read, add, create, write, list: no delete |

Blob versions and soft delete (`retentionDays`, default 30) make an overwrite or a delete recoverable.

```sh
just pattern::stacks::azure-deploy                  # adds raw and derived to the account
just pattern::stacks::azure-sas raw 90 >> .env      # ASGS_BLOB_ACCOUNT and ASGS_BLOB_RAW_SAS
just pattern::stacks::azure-sas derived 90 >> .env  # ASGS_BLOB_DERIVED_SAS
```

`.env` is in `.gitignore`. Each SAS is signed with the account key, so
`az storage account keys renew --key primary` revokes every SAS made from it.
