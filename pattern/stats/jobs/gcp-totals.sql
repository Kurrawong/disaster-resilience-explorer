-- Census 2021 GCP table totals at SA1, SA2 and LGA (choice A1 of pattern/stacks/stats-viewer.md):
-- the Tot cell of G04, G08, G13, G18, G19, G54 and G60 (for G13 also the total who speak English not well or not
-- at all, for dataset census2021-language-english), the denominator of each item share, typed
-- stat:TableTotal in the item's dataset; and G01 total persons (Tot_P_P), the one observation of dataset
-- census2021-persons. The totals count "not stated" and "inadequately described" too, which the
-- loaded items leave out. Zero totals are not written. Regions are Ed3 (2021).
CREATE TEMP TABLE obs AS
WITH src AS (
  SELECT 'ancestry' AS ds, 'responses' AS m, 'https://example.org/asgs/stat/def#TableTotal' AS type,
         coalesce('sa1/' || SA1_CODE_2021, 'sa2/' || SA2_CODE_2021, 'lga/' || replace(LGA_CODE_2021, 'LGA', '')) AS region, Tot_P_Tot_resp AS v
  FROM read_csv(['data/gcp/*/2021Census_G08_AUST_*.csv'], all_varchar = true, header = true, union_by_name = true)
  UNION ALL
  SELECT 'language', 'persons', 'https://example.org/asgs/stat/def#TableTotal',
         coalesce('sa1/' || SA1_CODE_2021, 'sa2/' || SA2_CODE_2021, 'lga/' || replace(LGA_CODE_2021, 'LGA', '')), P_Tot_Tot
  FROM read_csv(['data/gcp/*/2021Census_G13E_AUST_*.csv'], all_varchar = true, header = true, union_by_name = true)
  UNION ALL
  SELECT 'language-english', 'persons', 'https://example.org/asgs/stat/def#TableTotal',
         coalesce('sa1/' || SA1_CODE_2021, 'sa2/' || SA2_CODE_2021, 'lga/' || replace(LGA_CODE_2021, 'LGA', '')), P_Tot_UOLSE_NWorNAA
  FROM read_csv(['data/gcp/*/2021Census_G13E_AUST_*.csv'], all_varchar = true, header = true, union_by_name = true)
  UNION ALL
  SELECT 'industry', 'persons', 'https://example.org/asgs/stat/def#TableTotal',
         coalesce('sa1/' || SA1_CODE_2021, 'sa2/' || SA2_CODE_2021, 'lga/' || replace(LGA_CODE_2021, 'LGA', '')), P_Tot_Tot
  FROM read_csv(['data/gcp/*/2021Census_G54D_AUST_*.csv'], all_varchar = true, header = true, union_by_name = true)
  UNION ALL
  SELECT 'occupation', 'persons', 'https://example.org/asgs/stat/def#TableTotal',
         coalesce('sa1/' || SA1_CODE_2021, 'sa2/' || SA2_CODE_2021, 'lga/' || replace(LGA_CODE_2021, 'LGA', '')), P_Tot_Tot
  FROM read_csv(['data/gcp/*/2021Census_G60B_AUST_*.csv'], all_varchar = true, header = true, union_by_name = true)
  UNION ALL
  SELECT 'age', 'persons', 'https://example.org/asgs/stat/def#TableTotal',
         coalesce('sa1/' || SA1_CODE_2021, 'sa2/' || SA2_CODE_2021, 'lga/' || replace(LGA_CODE_2021, 'LGA', '')), Tot_P
  FROM read_csv(['data/gcp/*/2021Census_G04B_AUST_*.csv'], all_varchar = true, header = true, union_by_name = true)
  UNION ALL
  SELECT 'assistance', 'persons', 'https://example.org/asgs/stat/def#TableTotal',
         coalesce('sa1/' || SA1_CODE_2021, 'sa2/' || SA2_CODE_2021, 'lga/' || replace(LGA_CODE_2021, 'LGA', '')), P_Tot_Tot
  FROM read_csv(['data/gcp/*/2021Census_G18_AUST_*.csv'], all_varchar = true, header = true, union_by_name = true)
  UNION ALL
  SELECT 'health-conditions', 'persons', 'https://example.org/asgs/stat/def#TableTotal',
         coalesce('sa1/' || SA1_CODE_2021, 'sa2/' || SA2_CODE_2021, 'lga/' || replace(LGA_CODE_2021, 'LGA', '')), P_Tot_Tot
  FROM read_csv(['data/gcp/*/2021Census_G19C_AUST_*.csv'], all_varchar = true, header = true, union_by_name = true)
  UNION ALL
  SELECT 'persons', 'persons', NULL,
         coalesce('sa1/' || SA1_CODE_2021, 'sa2/' || SA2_CODE_2021, 'lga/' || replace(LGA_CODE_2021, 'LGA', '')), Tot_P_P
  FROM read_csv(['data/gcp/*/2021Census_G01_AUST_*.csv'], all_varchar = true, header = true, union_by_name = true)
)
SELECT 'https://example.org/asgs/stat/obs/census2021-' || ds || '/' || region || '/total' AS obs,
       type,
       'https://example.org/asgs/stat/dataset/census2021-' || ds AS dataset,
       'https://example.org/asgs/ed3/' || region AS region,
       CAST(NULL AS VARCHAR) AS item,
       'https://example.org/asgs/stat/measure/' || m AS measure,
       '2021' AS period,
       v AS value
FROM src
WHERE TRY_CAST(v AS DOUBLE) <> 0;
COPY obs TO 'out/long/gcp-totals.parquet' (FORMAT parquet);
SELECT * EXCLUDE (item) FROM obs ORDER BY obs
