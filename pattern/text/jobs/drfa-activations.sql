-- DRFA activations (package dr-facilities-history-data, decision dr-wp5-licences): one row per
-- council or locality activated for a disaster under the Disaster Recovery Funding Arrangements
-- (NEMA, "DRFA activation history by location", events from 2017), with the event it belongs to.
--
-- The file gives each place as an LGA or SAL code without its edition. A place links to the Ed4
-- (2026) LGA or SAL with the same code and a matching name, else to the Ed4 region that takes the
-- largest share of the Ed3 (2021) region with that code and a matching name (ABS correspondence).
-- A place that matches neither keeps no dcterms:spatial and is listed as unlinked by the checks.
LOAD excel;
CREATE OR REPLACE MACRO nm(s) AS regexp_replace(lower(regexp_replace(s, '\(.*?\)', '', 'g')), '[^a-z]', '', 'g');
CREATE OR REPLACE MACRO same(a, b) AS nm(a) = nm(b) OR starts_with(nm(a), nm(b)) OR starts_with(nm(b), nm(a));
WITH dr AS (
  SELECT *, lower(Location_Type) AS kind,
         row_number() OVER (PARTITION BY agrn, Location_Type, Location_code ORDER BY disaster_start_date) AS n
  FROM read_csv('data/drfa.csv', all_varchar = true, header = true)
),
ed4 AS (
  SELECT DISTINCT 'lga' AS kind, LGA_CODE_2026 AS code, LGA_NAME_2026 AS name
  FROM read_xlsx('data/LGA_2026_AUST.xlsx', all_varchar = true) WHERE LGA_CODE_2026 IS NOT NULL
  UNION ALL
  SELECT DISTINCT 'sal', SAL_CODE_2026, SAL_NAME_2026
  FROM read_xlsx('data/SAL_2026_AUST.xlsx', all_varchar = true) WHERE SAL_CODE_2026 IS NOT NULL
),
corr AS (
  SELECT 'lga' AS kind, LGA_CODE_2021 AS code, any_value(LGA_NAME_2021) AS name,
         arg_max(LGA_CODE_2026, CAST(RATIO_FROM_TO AS DOUBLE)) AS code26
  FROM read_csv('data/CG_LGA_2021_LGA_2026.csv', all_varchar = true, header = true) GROUP BY LGA_CODE_2021
  UNION ALL
  SELECT 'sal', SAL_CODE_2021, any_value(SAL_NAME_2021),
         arg_max(SAL_CODE_2026, CAST(RATIO_FROM_TO AS DOUBLE))
  FROM read_csv('data/CG_SAL_2021_SAL_2026.csv', all_varchar = true, header = true) GROUP BY SAL_CODE_2021
),
linked AS (
  SELECT dr.*,
         CASE WHEN e.code IS NOT NULL THEN e.code WHEN c.code26 IS NOT NULL THEN c.code26 END AS ed4code,
         CASE WHEN e.code IS NOT NULL THEN 'ed4Code' WHEN c.code26 IS NOT NULL THEN 'ed3Correspondence' END AS linkedBy
  FROM dr
  LEFT JOIN ed4 e ON e.kind = dr.kind AND e.code = dr.Location_code AND same(e.name, dr.Location_Name)
  LEFT JOIN corr c ON c.kind = dr.kind AND c.code = dr.Location_code AND same(c.name, dr.Location_Name)
  WHERE dr.n = 1
)
SELECT 'https://example.org/asgs/places/drfa/' || agrn || '/' || kind || '/' || Location_code AS activation,
       'https://example.org/asgs/places/drfa/event/' || agrn AS event,
       event_name AS eventTitle,
       agrn AS agrn,
       hazard_type AS hazard,
       disaster_start_date AS startDate,
       Location_Name || ' (' || upper(kind) || ' ' || Location_code || ')' AS title,
       Location_Name AS placeName,
       upper(kind) || ' ' || Location_code AS placeCode,
       CAST(cat_A = '1' AS VARCHAR) AS categoryA,
       CAST(cat_B = '1' AS VARCHAR) AS categoryB,
       CAST(cat_C = '1' AS VARCHAR) AS categoryC,
       CAST(cat_D = '1' AS VARCHAR) AS categoryD,
       highest_drfa_category_group AS highestCategory,
       CAST(AGDRP = '1' AS VARCHAR) AS agdrp,
       CAST(DRA = '1' AS VARCHAR) AS dra,
       CASE WHEN ed4code IS NOT NULL THEN 'https://example.org/asgs/ed4/' || kind || '/' || ed4code END AS region,
       linkedBy
FROM linked
ORDER BY agrn, kind, Location_code
