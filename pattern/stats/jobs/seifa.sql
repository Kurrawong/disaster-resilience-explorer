-- SEIFA 2021 summary (Table 1 of the SA2 and the LGA index workbooks): score and decile within
-- Australia for each of the four indexes, per Ed3 SA2 and LGA. The item is the index.
LOAD excel;
CREATE TEMP TABLE obs AS
WITH t AS (
  SELECT 'sa2/' || A AS region, C AS IRSD_score, D AS IRSD_decile, E AS IRSAD_score, F AS IRSAD_decile,
         G AS IER_score, H AS IER_decile, I AS IEO_score, J AS IEO_decile
  FROM read_xlsx('data/seifa-sa2-2021.xlsx', sheet = 'Table 1', header = false, all_varchar = true, range = 'A7:K5000')
  WHERE regexp_full_match(A, '[0-9]{9}')
  UNION ALL
  SELECT 'lga/' || A, C, D, E, F, G, H, I, J
  FROM read_xlsx('data/seifa-lga-2021.xlsx', sheet = 'Table 1', header = false, all_varchar = true, range = 'A7:K5000')
  WHERE regexp_full_match(A, '[0-9]{5}')
),
long AS (UNPIVOT t ON COLUMNS(* EXCLUDE (region)) INTO NAME m VALUE v)
SELECT 'https://example.org/asgs/stat/obs/seifa-2021/' || region || '/' || split_part(m, '_', 1) || '/' || split_part(m, '_', 2) AS obs,
       'https://example.org/asgs/stat/dataset/seifa-2021' AS dataset,
       'https://example.org/asgs/ed3/' || region AS region,
       'https://example.org/asgs/class/seifa/' || split_part(m, '_', 1) AS item,
       'https://example.org/asgs/stat/measure/seifa-' || split_part(m, '_', 2) AS measure,
       '2021' AS period,
       v AS value
FROM long
WHERE TRY_CAST(v AS DOUBLE) IS NOT NULL;
COPY obs TO 'out/long/seifa.parquet' (FORMAT parquet);
SELECT * FROM obs ORDER BY obs
