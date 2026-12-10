-- Census 2021 Mesh Block counts (released 28 June 2022): usual resident persons and dwellings per
-- Ed3 Mesh Block, from the twelve state tables of the workbook. The ABS randomly adjusts these
-- cells, as the other Census tables. Zeros are not written; a Mesh Block with neither has no row.
-- They are the display weights for dots and for populated area (pattern/stacks/stats-viewer.md),
-- not a data unit for the GCP tables.
LOAD excel;
CREATE TEMP TABLE obs AS
WITH t AS (
  SELECT * FROM (
    SELECT A, D, E FROM read_xlsx('data/mb-counts-2021.xlsx', sheet = 'Table 1', header = false, all_varchar = true, range = 'A8:F70000')
    UNION ALL SELECT A, D, E FROM read_xlsx('data/mb-counts-2021.xlsx', sheet = 'Table 1.1', header = false, all_varchar = true, range = 'A8:F70000')
    UNION ALL SELECT A, D, E FROM read_xlsx('data/mb-counts-2021.xlsx', sheet = 'Table 2', header = false, all_varchar = true, range = 'A8:F70000')
    UNION ALL SELECT A, D, E FROM read_xlsx('data/mb-counts-2021.xlsx', sheet = 'Table 2.1', header = false, all_varchar = true, range = 'A8:F70000')
    UNION ALL SELECT A, D, E FROM read_xlsx('data/mb-counts-2021.xlsx', sheet = 'Table 3', header = false, all_varchar = true, range = 'A8:F70000')
    UNION ALL SELECT A, D, E FROM read_xlsx('data/mb-counts-2021.xlsx', sheet = 'Table 3.1', header = false, all_varchar = true, range = 'A8:F70000')
    UNION ALL SELECT A, D, E FROM read_xlsx('data/mb-counts-2021.xlsx', sheet = 'Table 4', header = false, all_varchar = true, range = 'A8:F70000')
    UNION ALL SELECT A, D, E FROM read_xlsx('data/mb-counts-2021.xlsx', sheet = 'Table 5', header = false, all_varchar = true, range = 'A8:F70000')
    UNION ALL SELECT A, D, E FROM read_xlsx('data/mb-counts-2021.xlsx', sheet = 'Table 6', header = false, all_varchar = true, range = 'A8:F70000')
    UNION ALL SELECT A, D, E FROM read_xlsx('data/mb-counts-2021.xlsx', sheet = 'Table 7', header = false, all_varchar = true, range = 'A8:F70000')
    UNION ALL SELECT A, D, E FROM read_xlsx('data/mb-counts-2021.xlsx', sheet = 'Table 8', header = false, all_varchar = true, range = 'A8:F70000')
    UNION ALL SELECT A, D, E FROM read_xlsx('data/mb-counts-2021.xlsx', sheet = 'Table 9', header = false, all_varchar = true, range = 'A8:F70000')
  ) WHERE regexp_full_match(A, '[0-9]{11}')
),
long AS (
  SELECT A AS mb, 'dwellings' AS m, D AS v FROM t
  UNION ALL SELECT A, 'persons', E FROM t
)
SELECT 'https://example.org/asgs/stat/obs/census2021-mesh-blocks/mb/' || mb || '/' || m AS obs,
       CAST(NULL AS VARCHAR) AS type,
       'https://example.org/asgs/stat/dataset/census2021-mesh-blocks' AS dataset,
       'https://example.org/asgs/ed3/mb/' || mb AS region,
       CAST(NULL AS VARCHAR) AS item,
       'https://example.org/asgs/stat/measure/' || m AS measure,
       '2021' AS period,
       v AS value
FROM long
WHERE TRY_CAST(v AS DOUBLE) <> 0;
COPY obs TO 'out/long/mb-counts.parquet' (FORMAT parquet);
SELECT * EXCLUDE (item) FROM obs ORDER BY obs
