#!/usr/bin/env bash
# Valhalla tiles for the travel-time precompute (pattern/travel/README.md), then the service.
#
#   pattern/travel/tiles.sh            build what is missing under TRAVEL_DATA, start the service
#   FORCE=1 pattern/travel/tiles.sh    build the tiles again from the OSM extract on disk
#   pattern/travel/tiles.sh stop       stop the service
#
# TRAVEL_STUDY (default yasi-2011) names the study; the region in studies/<stem>/study.json names the
# road extract and its tiles. TRAVEL_DATA (default ~/travel-data) holds osm/ (the Geofabrik Australia
# extract, the region cuts such as qld.osm.pbf, the hospitals of each region) and tiles/<region>/ (config, tiles,
# admin and time zone databases). An extract already in osm/ is used as it is, so the same file gives
# the same tiles. TRAVEL_PORT (default 8002) is the
# service port on 127.0.0.1; TRAVEL_CONTAINER (default travel-valhalla) its container name.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
T=${TRAVEL_DATA:-$HOME/travel-data}
STUDY=${TRAVEL_STUDY:-yasi-2011}
REGION=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["region"])' "$here/studies/$STUDY/study.json")
PORT=${TRAVEL_PORT:-8002}
NAME=${TRAVEL_CONTAINER:-travel-valhalla}
IMAGE=ghcr.io/valhalla/valhalla-scripted@sha256:dc1af2bbb61dbc9b8fda66a10cd32eaa85cbf473d19506ff73c542053c479fbc
OSMIUM=iboates/osmium@sha256:b051860d7c60841f9cea53a7a2dc61340f042900f0632d5ab9aca78641e16089
# OpenStreetMapSpeeds default speeds, pinned to the commit the scripted image's default URL served on 2026-12-08.
SPEEDS_URL=https://raw.githubusercontent.com/OpenStreetMapSpeeds/schema/c9c6872d5ec656f5d290944b44eb1a103ed539fa/default_speeds.json
SPEEDS_SHA=9953f78c2407b8d2e3701fce6cc93c6a91b207a365a5d2f5564a6d1c231e5ba7
# Every container is held to 8 GiB with no swap and 4 CPUs. The service peaked at 7.6 GiB with 12
# threads on 2026-12-09, so it runs 4.
LIMITS=(--memory 8g --memory-swap 8g --cpus 4)

if [[ ${1:-} == stop ]]; then docker stop -t 30 "$NAME" >/dev/null 2>&1 || true; exit 0; fi

mkdir -p "$T/osm" "$T/tiles/$REGION" "$T/work"
osm=$T/osm tiles=$T/tiles/$REGION

if [[ ! -s $osm/australia-latest.osm.pbf ]]; then
  echo "download: Geofabrik australia-latest.osm.pbf (about 1 GB)"
  curl -fL --retry 3 -o "$osm/australia-latest.osm.pbf.part" https://download.geofabrik.de/australia-oceania/australia-latest.osm.pbf
  mv "$osm/australia-latest.osm.pbf.part" "$osm/australia-latest.osm.pbf"
fi
if [[ ! -s $osm/$REGION.osm.pbf || ${FORCE:-0} == 1 ]]; then
  echo "extract: $REGION, the ASGS 2026 states of studies/$STUDY/study.json, buffered"
  TRAVEL_STUDY=$STUDY uv run --script "$here/precompute.py" --region-polygon "$osm/$REGION.geojson"
  docker run --rm "${LIMITS[@]}" --user "$(id -u):$(id -g)" -v "$osm:/osm" "$OSMIUM" \
    extract -p "/osm/$REGION.geojson" /osm/australia-latest.osm.pbf -o "/osm/$REGION.osm.pbf" --overwrite
fi
if [[ ! -s $osm/hospitals-$REGION.osm.pbf || ${FORCE:-0} == 1 ]]; then
  echo "filter: amenity=hospital from the $REGION extract"
  docker run --rm "${LIMITS[@]}" --user "$(id -u):$(id -g)" -v "$osm:/osm" "$OSMIUM" \
    tags-filter "/osm/$REGION.osm.pbf" nwr/amenity=hospital -o "/osm/hospitals-$REGION.osm.pbf" --overwrite
fi

if [[ ! -s $tiles/valhalla_tiles.tar || ${FORCE:-0} == 1 ]]; then
  echo "tiles: config, speeds, time zones, admins (full Australia extract), $REGION tiles"
  cp "$here/valhalla.json" "$tiles/valhalla.json"
  if [[ ! -s $tiles/default_speeds.json ]] || ! echo "$SPEEDS_SHA  $tiles/default_speeds.json" | sha256sum -c --status; then
    curl -fsSL -o "$tiles/default_speeds.json" "$SPEEDS_URL"
    echo "$SPEEDS_SHA  $tiles/default_speeds.json" | sha256sum -c --quiet
  fi
  # Admins from the full extract: a region cut drops the Australia boundary relation, and an admin
  # db without it holds no areas, so every road gets the drive-on-right default.
  docker run --rm "${LIMITS[@]}" --user "$(id -u):$(id -g)" -v "$tiles:/custom_files" -v "$osm:/osm:ro" -e REGION="$REGION" --entrypoint bash "$IMAGE" -c '
    set -e
    c=/custom_files/valhalla.json
    [ -s /custom_files/timezones.sqlite ] || valhalla_build_timezones > /custom_files/timezones.sqlite
    rm -f /custom_files/admins.sqlite
    valhalla_build_admins -c $c /osm/australia-latest.osm.pbf
    rm -rf /custom_files/valhalla_tiles
    valhalla_build_tiles -c $c /osm/$REGION.osm.pbf
    valhalla_build_extract -c $c -v --overwrite'
fi

# The service: config and tiles from TRAVEL_DATA/tiles, 4 worker threads. A container left by an
# earlier version of this script may lack the limits, so it is made again each time.
docker rm -f "$NAME" >/dev/null 2>&1 || true
docker run -d --name "$NAME" "${LIMITS[@]}" -p "127.0.0.1:$PORT:8002" -v "$tiles:/custom_files:ro" \
  --entrypoint valhalla_service "$IMAGE" /custom_files/valhalla.json 4 >/dev/null
for _ in $(seq 60); do
  curl -sf "http://127.0.0.1:$PORT/status" >/dev/null && { echo "valhalla on http://127.0.0.1:$PORT ($NAME)"; exit 0; }
  sleep 1
done
echo "valhalla did not answer on port $PORT; docker logs $NAME" >&2
exit 1
