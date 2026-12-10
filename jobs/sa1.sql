LOAD excel;
-- sqlib #230: renames and dropped rows, formerly in the column mapping.
SELECT * EXCLUDE ("change_flag", "change_label"), "change_flag" AS "changeFlag", "change_label" AS "changeLabel"
FROM (
SELECT *,
       NULL AS concept, NULL AS scheme, NULL AS notation, NULL AS broader
FROM (
-- SA1s have no name in the allocation file, so the code is the label.
SELECT 'https://example.org/asgs/ed4/sa1/' || SA1_CODE_2026 AS region, 'https://example.org/asgs/def#StatisticalArea1' AS class,
       SA1_CODE_2026 AS code, SA1_CODE_2026 AS name,
       'https://example.org/asgs/ed4/sa2/' || SA2_CODE_2026 AS parent,
       CHANGE_FLAG_2026 AS change_flag, CHANGE_LABEL_2026 AS change_label,
       CAST(CAST(AREA_ALBERS_SQKM AS DOUBLE) AS DECIMAL(18, 4))::VARCHAR AS area
FROM read_xlsx('data/SA1_2026_AUST.xlsx', all_varchar = true)
WHERE SA1_CODE_2026 IS NOT NULL
)
) AS q
WHERE "region" IS NOT NULL AND "class" IS NOT NULL AND "code" IS NOT NULL
