-- AIHW MORT books 2020-2024, Table 2 (leading causes of death), persons block (columns V to AD), for
-- Ed3 SA3s and LGAs. The item is the cause group of the LCOD sheet whose ICD-10 codes are the ones
-- in the row's last parentheses (the group names differ between the two sheets; the codes are compared as a set).
-- Rows "All causes", "Top 20 leading causes" and "." are totals or blanks and match no group. LGA deaths are fractional in the source; they are kept as published. The LGA workbook's
-- rows LGA99888 (Unknown/missing) and LGA99999 (Australia (total)) are not regions and are left out.
LOAD excel;
CREATE OR REPLACE MACRO codeset(s) AS array_to_string(list_sort(string_split(replace(s, ' ', ''), ',')), ',');
CREATE TEMP TABLE obs AS
WITH lcod AS (
  SELECT codeset(D) AS codes, F AS ref
  FROM read_xlsx('data/mort-sa3-2020-2024.xlsx', sheet = 'LCOD', header = false, all_varchar = true, range = 'A1:F400')
  WHERE F LIKE 'LCOD%'
),
t AS (
  SELECT 'sa3/' || substr(V, 4) AS region, X AS rank, Y AS cause, Z AS deaths, AA AS "percent", AB AS "crude-rate", AC AS asr
  FROM read_xlsx('data/mort-sa3-2020-2024.xlsx', sheet = 'Table 2', header = false, all_varchar = true, range = 'A6:AD20000')
  WHERE V LIKE 'SA3%'
  UNION ALL
  SELECT 'lga/' || substr(V, 4), X, Y, Z, AA, AB, AC
  FROM read_xlsx('data/mort-lga-2020-2024.xlsx', sheet = 'Table 2', header = false, all_varchar = true, range = 'A6:AD20000')
  WHERE V LIKE 'LGA%' AND V NOT IN ('LGA99888', 'LGA99999')
),
long AS (UNPIVOT t ON rank, deaths, "percent", "crude-rate", asr INTO NAME m VALUE v)
SELECT 'https://example.org/asgs/stat/obs/mort-2020-2024/' || long.region || '/' || lcod.ref || '/' || long.m AS obs,
       'https://example.org/asgs/stat/dataset/mort-2020-2024' AS dataset,
       'https://example.org/asgs/ed3/' || long.region AS region,
       'https://example.org/asgs/class/cause/' || lcod.ref AS item,
       'https://example.org/asgs/stat/measure/' || CASE long.m WHEN 'deaths' THEN 'deaths' ELSE 'deaths-' || long.m END AS measure,
       '2020-2024' AS period,
       long.v AS value
FROM long JOIN lcod ON lcod.codes = codeset(regexp_extract(long.cause, '\(([^()]*)\)\s*$', 1))
WHERE TRY_CAST(long.v AS DOUBLE) IS NOT NULL;
COPY obs TO 'out/long/mort.parquet' (FORMAT parquet);
SELECT * FROM obs ORDER BY obs
