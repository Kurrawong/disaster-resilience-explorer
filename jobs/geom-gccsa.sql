LOAD spatial;
-- Full-resolution GCCSA boundaries from the ABS GeoPackage (dec-geom-source-gpkg).
-- EPSG:7844 orders axes latitude, longitude, so the WKT does too (dec-geom-wkt-lat-lon).
-- sqlib #230: renames and dropped rows, formerly in the column mapping.
SELECT *
FROM (
SELECT 'https://example.org/asgs/ed4/gccsa/' || "GCCSA_CODE_2026" AS region,
       'https://example.org/asgs/ed4/gccsa/' || "GCCSA_CODE_2026" || '/geometry' AS geometry,
       '<http://www.opengis.net/def/crs/EPSG/0/7844> ' || ST_AsText(ST_FlipCoordinates(geom)) AS wkt
FROM ST_Read('data/boundaries/ASGS_Ed4_2026_Main_Structure_GDA2020.gpkg', layer = 'GCCSA_2026_AUST_GDA2020')
WHERE geom IS NOT NULL
ORDER BY "GCCSA_CODE_2026"
) AS q
WHERE "region" IS NOT NULL AND "geometry" IS NOT NULL AND "wkt" IS NOT NULL
