-- A bushfire hazard area: the burn area of one fire as its custodian published it, as a polygon a
-- study area starts from. The demo fire is the ACT's 18 January 2003 fires, from the ACT Government's
-- 2003_Bushfire_Data (data.act.gov.au dataset sksx-b49e, CC BY 4.0 with attribution to the ACT
-- Environment and Sustainable Development Directorate): its one "total burn area" polygon, which
-- covers the ACT side of the fires only.
--
-- data/burn.geojson is that polygon; data/spec.csv names the area: hazard (its IRI), name, date (the
-- day the fire reached the suburbs), source (the dataset's page). The polygon is kept as published,
-- with no buffer or simplification, and goes to out/area.geojson with 5 decimals; the RDF row
-- describes it as a prov:Entity derived from the dataset, with its area in Australian Albers.
LOAD spatial;
CREATE TEMP TABLE spec AS SELECT * FROM read_csv('data/spec.csv', header = true, all_varchar = true);
CREATE TEMP TABLE burn AS SELECT ST_GeomFromText(ST_AsText(ST_Union_Agg(geom))) AS g FROM ST_Read('data/burn.geojson');
-- The text round trip drops the CRS ST_Read attaches; with it, COPY to GDAL asks for an axis order
-- setting that the locked sqlib configuration cannot set. The coordinates are longitude, latitude.
CREATE TEMP TABLE hz AS
SELECT s.*, b.g,
       ST_Area(ST_Transform(b.g, 'EPSG:4326', 'EPSG:3577', always_xy := true)) / 1e6 AS km2
FROM burn b, spec s;
COPY (SELECT name, hazard, g AS geom FROM hz)
  TO 'out/area.geojson' WITH (FORMAT GDAL, DRIVER 'GeoJSON', LAYER_CREATION_OPTIONS 'COORDINATE_PRECISION=5');
SELECT hazard, name, date, source,
       CAST(round(km2, 1) AS VARCHAR) AS km2,
       hazard || '/area' AS areaGeom,
       '<http://www.opengis.net/def/crs/OGC/1.3/CRS84> ' || ST_AsText(g) AS areaWkt
FROM hz
