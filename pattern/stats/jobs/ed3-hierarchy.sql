LOAD excel;
CREATE TEMP TABLE a AS
SELECT DISTINCT MB_CODE_2021 AS mb, SA1_CODE_2021 AS sa1, SA2_CODE_2021 AS sa2, SA3_CODE_2021 AS sa3, SA4_CODE_2021 AS sa4, GCCSA_CODE_2021 AS gccsa
FROM read_xlsx('data/MB_2021_AUST.xlsx', all_varchar = true, header = true)
WHERE SA1_CODE_2021 IS NOT NULL;
WITH e(child, parent, direct) AS (
  -- Mesh Block to SA1: the Census counts Mesh Block persons on Ed3 Mesh Blocks, and the study-area
  -- query (pattern/kg/queries/area-sa1-shares.rq) sums them by Ed3 SA1.
  SELECT 'mb/' || mb, 'sa1/' || sa1, true FROM a
  UNION ALL SELECT 'mb/' || mb, 'sa2/' || sa2, false FROM a
  UNION ALL SELECT 'mb/' || mb, 'sa3/' || sa3, false FROM a
  UNION ALL SELECT 'mb/' || mb, 'sa4/' || sa4, false FROM a
  UNION ALL SELECT 'mb/' || mb, 'gccsa/' || gccsa, false FROM a
  UNION ALL SELECT DISTINCT 'sa1/' || sa1, 'sa2/' || sa2, true FROM a
  UNION ALL SELECT DISTINCT 'sa1/' || sa1, 'sa3/' || sa3, false FROM a
  UNION ALL SELECT DISTINCT 'sa1/' || sa1, 'sa4/' || sa4, false FROM a
  UNION ALL SELECT DISTINCT 'sa1/' || sa1, 'gccsa/' || gccsa, false FROM a
  UNION ALL SELECT DISTINCT 'sa2/' || sa2, 'sa3/' || sa3, true FROM a
  UNION ALL SELECT DISTINCT 'sa2/' || sa2, 'sa4/' || sa4, false FROM a
  UNION ALL SELECT DISTINCT 'sa2/' || sa2, 'gccsa/' || gccsa, false FROM a
  UNION ALL SELECT DISTINCT 'sa3/' || sa3, 'sa4/' || sa4, true FROM a
  UNION ALL SELECT DISTINCT 'sa3/' || sa3, 'gccsa/' || gccsa, false FROM a
  UNION ALL SELECT DISTINCT 'sa4/' || sa4, 'gccsa/' || gccsa, true FROM a
)
SELECT 'https://example.org/asgs/ed3/' || child AS child,
       CASE WHEN direct THEN 'https://example.org/asgs/ed3/' || parent END AS broader,
       'https://example.org/asgs/ed3/' || parent AS ancestor
FROM e ORDER BY 1, 3
