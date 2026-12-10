-- ABS correspondence MB 2021 (ASGS Ed3) to MB 2026 (Ed4), decision crosswalk-main-structure:
-- every row an asgs:Correspondence, asgs:mapsTo where RATIO_FROM_TO is 0.5 or more
-- (dec-text-correspondence-half). The file has no names, so the label is the code.
SELECT 'https://example.org/asgs/ed3/mb/' || MB_CODE_2021 AS "from",
       'https://example.org/asgs/def#MeshBlock' AS class,
       MB_CODE_2021 AS fromName,
       MB_CODE_2021 AS fromCode,
       CASE WHEN CAST(RATIO_FROM_TO AS DOUBLE) >= 0.5 AND MB_CODE_2026 IS NOT NULL
            THEN 'https://example.org/asgs/ed4/mb/' || MB_CODE_2026 END AS mapsTo,
       'https://example.org/asgs/ed3/mb/' || MB_CODE_2021 || '/correspondence/' || coalesce(MB_CODE_2026, 'none') AS "row",
       CASE WHEN MB_CODE_2026 IS NOT NULL THEN 'https://example.org/asgs/ed4/mb/' || MB_CODE_2026 END AS "to",
       CAST(RATIO_FROM_TO AS DOUBLE)::DECIMAL(12, 9)::VARCHAR AS ratio,
       INDIV_TO_REGION_QLTY_INDICATOR AS individualQuality,
       OVERALL_QUALITY_INDICATOR AS overallQuality,
       BMOS_NULL_FLAG AS bmosNull,
       'https://example.org/asgs/ed4/source/CG_MB_2021_MB_2026.csv' AS source
FROM read_csv('data/CG_MB_2021_MB_2026.csv', all_varchar = true, header = true)
WHERE MB_CODE_2021 IS NOT NULL
ORDER BY MB_CODE_2021, MB_CODE_2026
