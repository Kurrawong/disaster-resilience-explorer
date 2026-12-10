-- Counts of Australian Businesses (8165.0), data cube 8: businesses by ANZSIC division by Ed3 SA2
-- by employment size, June 2025 (Table 1). One observation per division, SA2 and size range, and
-- the total; zeros are not written (stats-observations-on-source-geography).
LOAD excel;
CREATE TEMP TABLE obs AS
WITH t AS (
  SELECT A AS division, C AS sa2, E AS m_non_employing, F AS m_1_4, G AS m_5_19, H AS m_20_199, I AS m_200_plus, J AS m_total
  FROM read_xlsx('data/8165DC08.xlsx', sheet = 'Table 1', header = false, all_varchar = true, range = 'A7:J60000')
  WHERE regexp_full_match(A, '[A-S]') AND regexp_full_match(C, '[0-9]{9}')
),
long AS (UNPIVOT t ON COLUMNS('^m_') INTO NAME m VALUE v)
SELECT 'https://example.org/asgs/stat/obs/cabee-2025/sa2/' || sa2 || '/' || division || '/' || replace(substr(m, 3), '_', '-') AS obs,
       'https://example.org/asgs/stat/dataset/cabee-2025' AS dataset,
       'https://example.org/asgs/ed3/sa2/' || sa2 AS region,
       'https://example.org/asgs/class/anzsic/' || division AS item,
       'https://example.org/asgs/stat/measure/' || CASE m WHEN 'm_total' THEN 'businesses' ELSE 'businesses-' || replace(substr(m, 3), '_', '-') END AS measure,
       'June 2025' AS period,
       v AS value
FROM long
WHERE TRY_CAST(v AS DOUBLE) <> 0;
COPY obs TO 'out/long/cabee.parquet' (FORMAT parquet);
SELECT * FROM obs ORDER BY obs
