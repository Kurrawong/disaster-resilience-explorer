# asgs-rdf tasks. Run `just` to list them. Settings come from the environment
# or from .env (copy .env.example).
set dotenv-load
set shell := ["bash", "-euo", "pipefail", "-c"]

sqlib := env("SQLIB", "../sqlib")
# Geometry levels, AUS to SA2 by default (add sa1, then mb, when needed).
levels := env("GEOMETRY_LEVELS", "aus ste gccsa sa4 sa3 sa2")
release := env("RELEASE", "ed4-" + `date -u +%Y%m%d`)
gpkg := "data/boundaries/ASGS_Ed4_2026_Main_Structure_GDA2020.gpkg"

# The spatial KG pattern (pattern/justfile): `just pattern` lists its recipes.
mod pattern

default:
    @just --list

# Check that the build tools are installed.
tools:
    @for t in node python3 tippecanoe unzip curl git; do command -v $t >/dev/null || { echo "missing: $t"; exit 1; }; done
    @python3 -c 'import duckdb, openpyxl' || { echo "missing Python packages: pip install duckdb openpyxl"; exit 1; }
    @test -f {{sqlib}}/packages/cli/dist/cli.js || { echo "no sqlib CLI at {{sqlib}}; run just sqlib"; exit 1; }
    @echo "tools ok"

# Clone (if needed) and build the sqlib CLI beside this repository.
sqlib:
    test -d {{sqlib}} || git clone https://github.com/recalcitrantsupplant/sqlib {{sqlib}}
    cd {{sqlib}} && pnpm install --frozen-lockfile && pnpm build

# RDF: attributes, geometry graph and provenance, with the checks (no viewers).
rdf: tools
    SQLIB={{sqlib}} GEOMETRY_LEVELS="{{levels}}" VIEWERS=0 scripts/pipeline.sh

# Everything scripts/pipeline.sh does, including both viewers (needs ../wrybill).
viewers: tools
    SQLIB={{sqlib}} GEOMETRY_LEVELS="{{levels}}" scripts/pipeline.sh

# Per-level GeoParquet, GeoJSONSeq with offset index, and the client copy.
geometry:
    python3 -I scripts/geometry.py {{gpkg}} {{levels}}

# One PMTiles file, one layer per level.
tiles:
    scripts/tiles.sh {{levels}}

# Build a whole release under dist/release/<release>/ and check it.
release: rdf geometry tiles
    python3 -I scripts/release.py {{release}} {{levels}}
    python3 -I scripts/check-release.py {{release}}

# Check a built release again.
check-release:
    python3 -I scripts/check-release.py {{release}}

# Create the blob container and its CORS rule (once per storage account).
blob-setup:
    scripts/blob-setup.sh

# Upload a built release to Azure Blob, then point latest.json at it.
upload:
    scripts/upload.sh {{release}}

# Build, check and upload in one go.
publish: release upload
