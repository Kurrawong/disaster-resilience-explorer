-- Aged care services (package dr-facilities-history-data, decision dr-wp5-licences): one row per
-- service of the GEN Aged Care Service List, 30 June 2025, with its point and the Ed4 Mesh Block that
-- contains it, or the nearest state when no Mesh Block does (dec-places-point-in-mb). The list has no
-- service id, so the IRI is the MD5 of the service name, address, suburb and state.
LOAD spatial;
LOAD excel;
WITH sv AS (
  SELECT "Service Name" AS name, "Physical Address" AS address, "Physical Suburb" AS suburb,
         "Physical State" AS state, "Physical Post Code" AS postcode, "Care Type" AS careType,
         nullif(trim("Residential Places"), '') AS residential, nullif(trim("Home Care Places"), '') AS homeCare,
         nullif(trim("Restorative Care Places"), '') AS restorative, "Provider Name" AS provider,
         "Organisation Type" AS orgType, TRY_CAST("Latitude" AS DOUBLE) AS lat, TRY_CAST("Longitude" AS DOUBLE) AS lon
  FROM read_xlsx('data/aged-care.xlsx', header = true, range = 'A3:Y20000', all_varchar = true)
  WHERE "Service Name" IS NOT NULL
),
id AS (SELECT *, md5(concat_ws('|', name, address, suburb, state)) AS h FROM sv),
mb AS (SELECT code, geometry, bbox FROM read_parquet('data/mb.parquet')),
inmb AS (
  SELECT id.h, min(mb.code) AS mb
  FROM id JOIN mb
    ON id.lon BETWEEN mb.bbox.xmin AND mb.bbox.xmax AND id.lat BETWEEN mb.bbox.ymin AND mb.bbox.ymax
   AND ST_Contains(mb.geometry, ST_Point(id.lon, id.lat))
  GROUP BY id.h
),
ste AS (SELECT code, geometry FROM read_parquet('data/ste.parquet') WHERE geometry IS NOT NULL),
nearest AS (
  SELECT id.h, arg_min(ste.code, ST_Distance(ste.geometry, ST_Point(id.lon, id.lat))) AS ste
  FROM id ANTI JOIN inmb USING (h) CROSS JOIN ste
  WHERE id.lat IS NOT NULL
  GROUP BY id.h
)
SELECT 'https://example.org/asgs/places/aged-care/' || id.h AS service,
       id.name AS title,
       id.careType AS careType,
       CAST(TRY_CAST(id.residential AS INTEGER) AS VARCHAR) AS residentialPlaces,
       CAST(TRY_CAST(id.homeCare AS INTEGER) AS VARCHAR) AS homeCarePlaces,
       CAST(TRY_CAST(id.restorative AS INTEGER) AS VARCHAR) AS restorativeCarePlaces,
       id.provider AS provider,
       id.orgType AS organisationType,
       concat_ws(', ', id.address, id.suburb, id.state || ' ' || id.postcode) AS address,
       CASE WHEN id.lat IS NOT NULL THEN 'https://example.org/asgs/places/aged-care/' || id.h || '/point' END AS point,
       CASE WHEN id.lat IS NOT NULL THEN 'POINT(' || id.lon || ' ' || id.lat || ')' END AS wkt,
       CASE WHEN inmb.mb IS NOT NULL THEN 'https://example.org/asgs/ed4/mb/' || inmb.mb
            WHEN nearest.ste IS NOT NULL THEN 'https://example.org/asgs/ed4/ste/' || nearest.ste END AS region,
       CASE WHEN inmb.mb IS NOT NULL THEN 'meshBlock' WHEN nearest.ste IS NOT NULL THEN 'nearestState' END AS linkedBy
FROM id LEFT JOIN inmb USING (h) LEFT JOIN nearest USING (h)
ORDER BY id.h
