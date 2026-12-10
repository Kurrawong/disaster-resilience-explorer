-- The property damage of the ACT's 18 January 2003 fires, matched to today's addresses: the 987
-- polygons of the ACT Government's 2003_Bushfire_Data (data.act.gov.au dataset sksx-b49e, CC BY 4.0)
-- other than its "total burn area", each a block with one damage status as published. The same
-- block can appear with several statuses (337 of the 578 blocks), so a block here is one geometry
-- with every status it was given.
--
-- data/damage.geojson is those polygons; data/gnaf.parquet the G-NAF slice; data/mb.parquet the Ed4
-- Mesh Blocks of the release; data/spec.csv names the hazard and the dataset page. A block is linked
-- to every G-NAF address whose point lies inside it (G-NAF of today, so a block subdivided since 2003
-- links to each new address), and to the Ed4 Mesh Block holding its point on surface. A block is named
-- by the MD5 of its WKT, as the dataset has no identifier. out/damage.geojson holds one feature per
-- block for the map: its statuses, the first of them by severity as status (uninhabitable, primary
-- dwelling damage, outbuilding damage, property redevelopment), and its address count.
LOAD spatial;
CREATE TEMP TABLE spec AS SELECT * FROM read_csv('data/spec.csv', header = true, all_varchar = true);
-- The text round trip drops the CRS ST_Read attaches; see fire-area.sql.
CREATE TEMP TABLE raw AS
SELECT md5(ST_AsText(geom)) AS id, poly_desc AS status, ST_GeomFromText(ST_AsText(geom)) AS g,
       CASE poly_desc WHEN 'uninhabitable' THEN 1 WHEN 'habitable primary dwelling damage' THEN 2
                      WHEN 'habitable outbuilding damage' THEN 3 ELSE 4 END AS sev
FROM ST_Read('data/damage.geojson') WHERE poly_desc <> 'total burn area';
CREATE TEMP TABLE blk AS
SELECT id, list(status ORDER BY sev) AS statuses, first(g) AS g
FROM (SELECT DISTINCT id, status, sev, g FROM raw) GROUP BY id;
CREATE TEMP TABLE addr AS
SELECT ADDRESS_DETAIL_PID AS pid, ST_Point(LONGITUDE, LATITUDE) AS p
FROM 'data/gnaf.parquet'
WHERE ADDRESS_DETAIL_PID LIKE 'GAACT%'
  AND LONGITUDE BETWEEN (SELECT min(ST_XMin(g)) FROM blk) AND (SELECT max(ST_XMax(g)) FROM blk)
  AND LATITUDE BETWEEN (SELECT min(ST_YMin(g)) FROM blk) AND (SELECT max(ST_YMax(g)) FROM blk);
CREATE TEMP TABLE hit AS SELECT b.id, a.pid FROM blk b JOIN addr a ON ST_Contains(b.g, a.p);
CREATE TEMP TABLE mb AS
SELECT b.id, m.code FROM blk b JOIN (
  SELECT code, ST_GeomFromText(ST_AsText(geometry)) AS mg, bbox FROM 'data/mb.parquet' WHERE code LIKE '8%'
) m ON m.bbox.xmin <= ST_X(ST_PointOnSurface(b.g)) AND m.bbox.xmax >= ST_X(ST_PointOnSurface(b.g))
   AND m.bbox.ymin <= ST_Y(ST_PointOnSurface(b.g)) AND m.bbox.ymax >= ST_Y(ST_PointOnSurface(b.g))
   AND ST_Contains(m.mg, ST_PointOnSurface(b.g));
COPY (SELECT b.statuses[1] AS status, array_to_string(b.statuses, '; ') AS statuses,
             (SELECT count(*) FROM hit h WHERE h.id = b.id) AS addresses, b.g AS geom FROM blk b ORDER BY b.id)
  TO 'out/damage.geojson' WITH (FORMAT GDAL, DRIVER 'GeoJSON', LAYER_CREATION_OPTIONS 'COORDINATE_PRECISION=6');
SELECT s.hazard || '/damage/' || b.id AS block, s.hazard, s.source, unnest(b.statuses) AS status,
       (SELECT count(*) FROM hit h WHERE h.id = b.id) AS addresses,
       s.hazard || '/damage/' || b.id || '/geom' AS geom,
       '<http://www.opengis.net/def/crs/OGC/1.3/CRS84> ' || ST_AsText(b.g) AS wkt,
       CASE WHEN m.code IS NULL THEN NULL ELSE 'https://example.org/asgs/ed4/mb/' || m.code END AS mb,
       CASE WHEN h.pid IS NULL THEN NULL ELSE 'https://example.org/asgs/gnaf/address/' || h.pid END AS address
FROM blk b CROSS JOIN spec s LEFT JOIN mb m ON m.id = b.id LEFT JOIN hit h ON h.id = b.id
ORDER BY b.id, h.pid
