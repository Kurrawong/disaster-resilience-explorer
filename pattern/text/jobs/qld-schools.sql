-- Queensland schools (package dr-facilities-history-data, decision dr-wp5-licences): one row per open
-- school or campus of "State and non-state school details" (Queensland Department of Education, May
-- 2020), with its enrolment, its point and the Ed4 Mesh Block that contains it, or the nearest state
-- (dec-places-point-in-mb).
LOAD spatial;
WITH sc AS (
  SELECT "Centre Code" AS code, "Centre Name" AS name, "Centre Type" AS centreType, "Sector" AS sector,
         "Official Low Year Level" AS lowYear, "Official High Year Level" AS highYear,
         coalesce(nullif("Campus All Student Count", ''), nullif("All Student Count", '')) AS students,
         concat_ws(', ', nullif("Actual Address Line 1", ''), nullif("Actual Address Line 2", ''),
                   nullif("Actual Address Line 3", '') || ' QLD ' || "Actual Address Post Code") AS address,
         TRY_CAST("Latitude" AS DOUBLE) AS lat, TRY_CAST("Longitude" AS DOUBLE) AS lon
  FROM read_csv('data/qld-schools.csv', all_varchar = true, header = true)
  WHERE "Centre Status" = 'Open' AND "Centre Type" LIKE '%School%'
),
mb AS (SELECT code, geometry, bbox FROM read_parquet('data/mb.parquet')),
inmb AS (
  SELECT sc.code, min(mb.code) AS mb
  FROM sc JOIN mb
    ON sc.lon BETWEEN mb.bbox.xmin AND mb.bbox.xmax AND sc.lat BETWEEN mb.bbox.ymin AND mb.bbox.ymax
   AND ST_Contains(mb.geometry, ST_Point(sc.lon, sc.lat))
  GROUP BY sc.code
),
ste AS (SELECT code, geometry FROM read_parquet('data/ste.parquet') WHERE geometry IS NOT NULL),
nearest AS (
  SELECT sc.code, arg_min(ste.code, ST_Distance(ste.geometry, ST_Point(sc.lon, sc.lat))) AS ste
  FROM sc ANTI JOIN inmb USING (code) CROSS JOIN ste
  WHERE sc.lat IS NOT NULL
  GROUP BY sc.code
)
SELECT 'https://example.org/asgs/places/qld-school/' || sc.code AS school,
       sc.name AS title,
       sc.code AS centreCode,
       sc.centreType AS schoolType,
       sc.sector AS sector,
       sc.lowYear AS lowYear,
       sc.highYear AS highYear,
       CAST(TRY_CAST(sc.students AS INTEGER) AS VARCHAR) AS students,
       sc.address AS address,
       CASE WHEN sc.lat IS NOT NULL THEN 'https://example.org/asgs/places/qld-school/' || sc.code || '/point' END AS point,
       CASE WHEN sc.lat IS NOT NULL THEN 'POINT(' || sc.lon || ' ' || sc.lat || ')' END AS wkt,
       CASE WHEN inmb.mb IS NOT NULL THEN 'https://example.org/asgs/ed4/mb/' || inmb.mb
            WHEN nearest.ste IS NOT NULL THEN 'https://example.org/asgs/ed4/ste/' || nearest.ste END AS region,
       CASE WHEN inmb.mb IS NOT NULL THEN 'meshBlock' WHEN nearest.ste IS NOT NULL THEN 'nearestState' END AS linkedBy
FROM sc LEFT JOIN inmb USING (code) LEFT JOIN nearest USING (code)
ORDER BY TRY_CAST(sc.code AS INTEGER)
