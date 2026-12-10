-- Census 2021 GCP table G13, persons who use a language other than English at home and speak English
-- not well or not at all, per language, at SA1, SA2 and LGA (decision
-- stats-g13-english-not-well-dataset). The languages are the G13 rows of vocab/gcp-cells.csv: the cell
-- POL_<code>_Tot there names the language, and POL_<code>_UOLSE_NWorNAA is the cell kept here. Regions
-- are Ed3 (2021) SA1s, SA2s and LGAs; zero cells are not written. The long rows also go to
-- out/long/gcp-language-english.parquet for job occurs.
CREATE TEMP TABLE obs AS
WITH cells AS (
  SELECT 'POL_' || code || '_UOLSE_NWorNAA' AS cell, scheme, code
  FROM read_csv('data/gcp-cells.csv', all_varchar = true, header = true) WHERE "table" = 'G13'
),
raw AS (
  SELECT * FROM read_csv(['data/gcp/*/2021Census_G13C_AUST_*.csv','data/gcp/*/2021Census_G13D_AUST_*.csv','data/gcp/*/2021Census_G13E_AUST_*.csv'], all_varchar = true, header = true, union_by_name = true)
),
wide AS (
  SELECT coalesce('sa1/' || SA1_CODE_2021, 'sa2/' || SA2_CODE_2021, 'lga/' || replace(LGA_CODE_2021, 'LGA', '')) AS region, * EXCLUDE (SA1_CODE_2021, SA2_CODE_2021, LGA_CODE_2021)
  FROM raw
),
long AS (UNPIVOT wide ON COLUMNS(* EXCLUDE (region)) INTO NAME cell VALUE v)
SELECT 'https://example.org/asgs/stat/obs/census2021-language-english/' || long.region || '/' || cells.code AS obs,
       'https://example.org/asgs/stat/dataset/census2021-language-english' AS dataset,
       'https://example.org/asgs/ed3/' || long.region AS region,
       'https://example.org/asgs/class/' || cells.scheme || '/' || cells.code AS item,
       'https://example.org/asgs/stat/measure/persons' AS measure,
       '2021' AS period,
       long.v AS value
FROM long JOIN cells USING (cell)
WHERE TRY_CAST(long.v AS DOUBLE) <> 0;
COPY obs TO 'out/long/gcp-language-english.parquet' (FORMAT parquet);
SELECT * FROM obs ORDER BY obs
