LOAD excel;
-- sqlib #230: renames and dropped rows, formerly in the column mapping.
SELECT * EXCLUDE ("change_flag", "change_label"), "change_flag" AS "changeFlag", "change_label" AS "changeLabel"
FROM (
SELECT *,
       'http://www.w3.org/2004/02/skos/core#Concept' AS concept,
       'https://example.org/asgs/ed4/scheme' AS scheme, code AS notation, NULL AS broader
FROM (
SELECT 'https://example.org/asgs/ed4/aus/' || AUS_CODE_2026 AS region, 'https://example.org/asgs/def#Australia' AS class,
       AUS_CODE_2026 AS code, AUS_NAME_2026 AS name, NULL AS parent,
       CHANGE_FLAG_2026 AS change_flag, CHANGE_LABEL_2026 AS change_label,
       CAST(CAST(AREA_ALBERS_SQKM AS DOUBLE) AS DECIMAL(18, 4))::VARCHAR AS area
FROM read_xlsx('data/AUS_2026_AUST.xlsx', all_varchar = true)
WHERE AUS_CODE_2026 IS NOT NULL
)
) AS q
WHERE "region" IS NOT NULL AND "class" IS NOT NULL AND "code" IS NOT NULL
