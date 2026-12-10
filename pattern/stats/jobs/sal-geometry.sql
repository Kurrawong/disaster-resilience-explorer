-- Geometry of each Ed4 SAL for the features index (sal-lga-index-geometry-from-mb): the union of
-- its Mesh Block polygons from mb.parquet of release ed4-pattern-1, by SAL_2026_AUST.xlsx,
-- simplified to 0.001 degree. WKT in GDA2020 with the CRS IRI and latitude first, as the
-- region release writes it. A SAL with no Mesh Block polygon (no usual address and the like) is
-- not written. Each region written is also a pat:SearchRegion with pat:layer, which the features
-- index targets (sal-lga-features-by-search-region-class).
LOAD excel;
LOAD spatial;
WITH a AS (
  SELECT MB_CODE_2026 AS mb, SAL_CODE_2026 AS code FROM read_xlsx('data/SAL_2026_AUST.xlsx', all_varchar = true)
),
g AS (
  SELECT a.code, ST_SimplifyPreserveTopology(ST_Union_Agg(m.geometry), 0.001) AS geom
  FROM a JOIN read_parquet('data/mb.parquet') AS m ON m.code = a.mb
  WHERE m.geometry IS NOT NULL
  GROUP BY a.code
)
SELECT 'https://example.org/asgs/ed4/sal/' || code AS region,
       'sal' AS layer,
       'https://example.org/asgs/ed4/sal/' || code || '/geometry' AS geometry,
       'Union of the Mesh Block polygons, simplified to 0.001 degree; for search filters, not for display.' AS comment,
       '<http://www.opengis.net/def/crs/EPSG/0/7844> ' || ST_AsText(ST_FlipCoordinates(geom)) AS wkt
FROM g
WHERE NOT ST_IsEmpty(geom)
ORDER BY code
