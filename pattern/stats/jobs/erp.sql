-- Regional population 2024-25 (3218.0, data cube 1): ERP at 30 June 2024 and 2025, the change, its
-- components and the density, per Ed3 SA2 (the cube uses ASGS 2021). Tables 1 to 8 are the states
-- and territories. No classification item.
LOAD excel;
CREATE TEMP TABLE obs AS
WITH t AS (
  SELECT G AS sa2, I AS "erp-2024", J AS "erp-2025", K AS "erp-change", M AS "natural-increase",
         N AS "net-internal-migration", O AS "net-overseas-migration", Q AS "population-density"
  FROM read_xlsx('data/32180DS0001_2024-25.xlsx', sheet = 'Table 1', header = false, all_varchar = true, range = 'A7:Q1000')
  WHERE regexp_full_match(G, '[0-9]{9}')
  UNION ALL
  SELECT G AS sa2, I AS "erp-2024", J AS "erp-2025", K AS "erp-change", M AS "natural-increase",
         N AS "net-internal-migration", O AS "net-overseas-migration", Q AS "population-density"
  FROM read_xlsx('data/32180DS0001_2024-25.xlsx', sheet = 'Table 2', header = false, all_varchar = true, range = 'A7:Q1000')
  WHERE regexp_full_match(G, '[0-9]{9}')
  UNION ALL
  SELECT G AS sa2, I AS "erp-2024", J AS "erp-2025", K AS "erp-change", M AS "natural-increase",
         N AS "net-internal-migration", O AS "net-overseas-migration", Q AS "population-density"
  FROM read_xlsx('data/32180DS0001_2024-25.xlsx', sheet = 'Table 3', header = false, all_varchar = true, range = 'A7:Q1000')
  WHERE regexp_full_match(G, '[0-9]{9}')
  UNION ALL
  SELECT G AS sa2, I AS "erp-2024", J AS "erp-2025", K AS "erp-change", M AS "natural-increase",
         N AS "net-internal-migration", O AS "net-overseas-migration", Q AS "population-density"
  FROM read_xlsx('data/32180DS0001_2024-25.xlsx', sheet = 'Table 4', header = false, all_varchar = true, range = 'A7:Q1000')
  WHERE regexp_full_match(G, '[0-9]{9}')
  UNION ALL
  SELECT G AS sa2, I AS "erp-2024", J AS "erp-2025", K AS "erp-change", M AS "natural-increase",
         N AS "net-internal-migration", O AS "net-overseas-migration", Q AS "population-density"
  FROM read_xlsx('data/32180DS0001_2024-25.xlsx', sheet = 'Table 5', header = false, all_varchar = true, range = 'A7:Q1000')
  WHERE regexp_full_match(G, '[0-9]{9}')
  UNION ALL
  SELECT G AS sa2, I AS "erp-2024", J AS "erp-2025", K AS "erp-change", M AS "natural-increase",
         N AS "net-internal-migration", O AS "net-overseas-migration", Q AS "population-density"
  FROM read_xlsx('data/32180DS0001_2024-25.xlsx', sheet = 'Table 6', header = false, all_varchar = true, range = 'A7:Q1000')
  WHERE regexp_full_match(G, '[0-9]{9}')
  UNION ALL
  SELECT G AS sa2, I AS "erp-2024", J AS "erp-2025", K AS "erp-change", M AS "natural-increase",
         N AS "net-internal-migration", O AS "net-overseas-migration", Q AS "population-density"
  FROM read_xlsx('data/32180DS0001_2024-25.xlsx', sheet = 'Table 7', header = false, all_varchar = true, range = 'A7:Q1000')
  WHERE regexp_full_match(G, '[0-9]{9}')
  UNION ALL
  SELECT G AS sa2, I AS "erp-2024", J AS "erp-2025", K AS "erp-change", M AS "natural-increase",
         N AS "net-internal-migration", O AS "net-overseas-migration", Q AS "population-density"
  FROM read_xlsx('data/32180DS0001_2024-25.xlsx', sheet = 'Table 8', header = false, all_varchar = true, range = 'A7:Q1000')
  WHERE regexp_full_match(G, '[0-9]{9}')
),
long AS (UNPIVOT t ON COLUMNS(* EXCLUDE (sa2)) INTO NAME m VALUE v)
SELECT 'https://example.org/asgs/stat/obs/erp-2025/sa2/' || sa2 || '/' || m AS obs,
       'https://example.org/asgs/stat/dataset/erp-2025' AS dataset,
       'https://example.org/asgs/ed3/sa2/' || sa2 AS region,
       NULL AS item,
       'https://example.org/asgs/stat/measure/' || m AS measure,
       '2024-25' AS period,
       v AS value
FROM long
WHERE TRY_CAST(v AS DOUBLE) IS NOT NULL;
COPY obs TO 'out/long/erp.parquet' (FORMAT parquet);
SELECT * FROM obs ORDER BY obs
