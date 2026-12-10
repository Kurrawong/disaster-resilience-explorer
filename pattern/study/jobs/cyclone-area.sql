-- A cyclone hazard area (package dr-demo-hazard-area): the track of one cyclone in the BoM Tropical
-- Cyclone Database (IDCKMSTM0S.csv, CC BY 4.0 with BoM attribution, decision
-- dr-leave-out-unclear-licences) buffered by a distance, as a polygon a study area starts from.
--
-- data/spec.csv names the cyclone and the buffer: disturbance (the database's DISTURBANCE_ID), km,
-- name. The track joins the cyclone's fixes in time order. It is buffered in Australian Albers
-- (EPSG:3577), so the distance is in metres everywhere along it, and simplified with a tolerance of
-- 0.005 degrees (about 500 m). The polygon goes to out/area.geojson; the RDF row describes it as a
-- prov:Entity derived from the database.
LOAD spatial;
CREATE TEMP TABLE spec AS SELECT * FROM read_csv('data/spec.csv', header = true, all_varchar = true);
-- The file opens with four lines of copyright notice before its header row.
CREATE TEMP TABLE fix AS
SELECT trim(NAME) AS cyclone, trim(DISTURBANCE_ID) AS disturbance, CAST(TM AS TIMESTAMP) AS tm,
       CAST(LAT AS DOUBLE) AS lat, CAST(LON AS DOUBLE) AS lon
FROM read_csv('data/bom-tc.csv', skip = 4, header = true, all_varchar = true)
WHERE trim(DISTURBANCE_ID) = (SELECT disturbance FROM spec);
CREATE TEMP TABLE track AS
SELECT first(cyclone) AS cyclone, first(disturbance) AS disturbance, min(tm) AS t0, max(tm) AS t1,
       count(*) AS fixes, ST_MakeLine(list(ST_Point(lon, lat) ORDER BY tm)) AS line
FROM fix;
CREATE TEMP TABLE hz AS
SELECT t.*, s.name, CAST(s.km AS DOUBLE) AS km,
       ST_SimplifyPreserveTopology(
         ST_Transform(ST_Buffer(ST_Transform(t.line, 'EPSG:4326', 'EPSG:3577', always_xy := true), CAST(s.km AS DOUBLE) * 1000, 32),
                      'EPSG:3577', 'EPSG:4326', always_xy := true), 0.005) AS g
FROM track t, spec s;
COPY (SELECT name, 'https://example.org/asgs/hazard/bom-tc/' || disturbance AS hazard, g AS geom FROM hz)
  TO 'out/area.geojson' WITH (FORMAT GDAL, DRIVER 'GeoJSON', LAYER_CREATION_OPTIONS 'COORDINATE_PRECISION=5');
SELECT 'https://example.org/asgs/hazard/bom-tc/' || disturbance AS hazard,
       name, cyclone, disturbance, km, fixes,
       strftime(t0, '%Y-%m-%dT%H:%M:%S') AS t0, strftime(t1, '%Y-%m-%dT%H:%M:%S') AS t1,
       'https://example.org/asgs/hazard/bom-tc/' || disturbance || '/track' AS trackGeom,
       '<http://www.opengis.net/def/crs/OGC/1.3/CRS84> ' || ST_AsText(line) AS trackWkt,
       'https://example.org/asgs/hazard/bom-tc/' || disturbance || '/area' AS areaGeom,
       '<http://www.opengis.net/def/crs/OGC/1.3/CRS84> ' || ST_AsText(g) AS areaWkt
FROM hz
