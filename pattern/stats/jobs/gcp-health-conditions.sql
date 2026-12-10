-- Census 2021 GCP table G19 (type of long-term health condition by age by sex), persons with each
-- condition, all ages, at SA1, SA2 and LGA (decision stats-g19-health-conditions-dataset). The
-- conditions are the G19 rows of vocab/gcp-cells.csv: the ten named conditions and "Other", from the
-- P_<condition>_Tot cells of G19B and G19C. A person can report several conditions. "No condition"
-- and "Not stated" are left out; the table total (job gcp-totals) counts them. Regions are Ed3 (2021)
-- SA1s, SA2s and LGAs; zero cells are not written. The long rows also go to
-- out/long/gcp-health-conditions.parquet for job occurs.
CREATE TEMP TABLE obs AS
WITH cells AS (
  SELECT * FROM read_csv('data/gcp-cells.csv', all_varchar = true, header = true) WHERE "table" = 'G19'
),
raw AS (
  SELECT * FROM read_csv(['data/gcp/*/2021Census_G19B_AUST_*.csv','data/gcp/*/2021Census_G19C_AUST_*.csv'], all_varchar = true, header = true, union_by_name = true)
),
wide AS (
  SELECT coalesce('sa1/' || SA1_CODE_2021, 'sa2/' || SA2_CODE_2021, 'lga/' || replace(LGA_CODE_2021, 'LGA', '')) AS region, * EXCLUDE (SA1_CODE_2021, SA2_CODE_2021, LGA_CODE_2021)
  FROM raw
),
long AS (UNPIVOT wide ON COLUMNS(* EXCLUDE (region)) INTO NAME cell VALUE v)
SELECT 'https://example.org/asgs/stat/obs/census2021-health-conditions/' || long.region || '/' || cells.code AS obs,
       'https://example.org/asgs/stat/dataset/census2021-health-conditions' AS dataset,
       'https://example.org/asgs/ed3/' || long.region AS region,
       'https://example.org/asgs/class/' || cells.scheme || '/' || cells.code AS item,
       'https://example.org/asgs/stat/measure/persons' AS measure,
       '2021' AS period,
       long.v AS value
FROM long JOIN cells USING (cell)
WHERE TRY_CAST(long.v AS DOUBLE) <> 0;
COPY obs TO 'out/long/gcp-health-conditions.parquet' (FORMAT parquet);
SELECT * FROM obs ORDER BY obs
