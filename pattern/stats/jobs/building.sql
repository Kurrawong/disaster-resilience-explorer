-- Building approvals by Ed3 SA2, July 2025 to June 2026 (8731.0, sa2_2526_formatted.csv): total
-- work and all sectors (type_work 9, own_sector 9), summed over the months, per type of building.
-- A type is written for an SA2 only when every month of it is published ("np" marks one that is
-- not), so a sum is never partial. Totals (codes 100, 200, 300, 400, 700, 800, 850, 999) are kept.
CREATE TEMP TABLE obs AS
WITH m AS (
  SELECT sa2_code AS sa2, type_bld, dwl, val
  FROM read_csv('data/ba/sa2_2526_formatted.csv', all_varchar = true, header = true)
  WHERE type_work = '9' AND own_sector = '9' AND regexp_full_match(sa2_code, '[0-9]{9}')
),
s AS (
  SELECT sa2, type_bld,
         CASE WHEN count(*) FILTER (WHERE TRY_CAST(dwl AS DOUBLE) IS NULL) = 0 THEN sum(TRY_CAST(dwl AS DOUBLE)) END AS "dwellings-approved",
         CASE WHEN count(*) FILTER (WHERE TRY_CAST(val AS DOUBLE) IS NULL) = 0 THEN round(sum(TRY_CAST(val AS DOUBLE)), 3) END AS "value-approved"
  FROM m GROUP BY sa2, type_bld
),
long AS (UNPIVOT s ON "dwellings-approved", "value-approved" INTO NAME measure VALUE v)
SELECT 'https://example.org/asgs/stat/obs/building-approvals-2025-26/sa2/' || sa2 || '/' || type_bld || '/' || measure AS obs,
       'https://example.org/asgs/stat/dataset/building-approvals-2025-26' AS dataset,
       'https://example.org/asgs/ed3/sa2/' || sa2 AS region,
       'https://example.org/asgs/class/building/' || type_bld AS item,
       'https://example.org/asgs/stat/measure/' || measure AS measure,
       '2025-26' AS period,
       CAST(v AS VARCHAR) AS value
FROM long
WHERE v <> 0;
COPY obs TO 'out/long/building.parquet' (FORMAT parquet);
SELECT * FROM obs ORDER BY obs
