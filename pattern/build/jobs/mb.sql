LOAD excel;
-- Mesh Blocks from the MB allocation file (package asgs-pattern-build).
-- An MB code does not hold its SA1, so the parent is the file's SA1_CODE_2026.
-- MBs have no name; the code is the label, as for SA1. No SKOS, as for SA1.
SELECT *,
       NULL AS concept, NULL AS scheme, NULL AS notation, NULL AS broader
FROM (
SELECT 'https://example.org/asgs/ed4/mb/' || MB_CODE_2026 AS region, 'https://example.org/asgs/def#MeshBlock' AS class,
       MB_CODE_2026 AS code, MB_CODE_2026 AS name,
       'https://example.org/asgs/ed4/sa1/' || SA1_CODE_2026 AS parent,
       CHANGE_FLAG_2026 AS changeFlag, CHANGE_LABEL_2026 AS changeLabel,
       CAST(CAST(AREA_ALBERS_SQKM AS DOUBLE) AS DECIMAL(18, 4))::VARCHAR AS area
FROM read_xlsx('data/MB_2026_AUST.xlsx', all_varchar = true)
WHERE MB_CODE_2026 IS NOT NULL
)
