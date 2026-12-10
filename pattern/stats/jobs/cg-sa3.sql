-- ABS correspondence SA3 2021 (ASGS Ed3) to SA3 2026 (Ed4), decision crosswalk-main-structure:
-- every row an asgs:Correspondence, asgs:mapsTo where RATIO_FROM_TO is 0.5 or more
-- (dec-text-correspondence-half). The label is the Ed3 name.
SELECT 'https://example.org/asgs/ed3/sa3/' || SA3_CODE_2021 AS "from",
       'https://example.org/asgs/def#StatisticalArea3' AS class,
       SA3_NAME_2021 AS fromName,
       SA3_CODE_2021 AS fromCode,
       CASE WHEN CAST(RATIO_FROM_TO AS DOUBLE) >= 0.5 AND SA3_CODE_2026 IS NOT NULL
            THEN 'https://example.org/asgs/ed4/sa3/' || SA3_CODE_2026 END AS mapsTo,
       'https://example.org/asgs/ed3/sa3/' || SA3_CODE_2021 || '/correspondence/' || coalesce(SA3_CODE_2026, 'none') AS "row",
       CASE WHEN SA3_CODE_2026 IS NOT NULL THEN 'https://example.org/asgs/ed4/sa3/' || SA3_CODE_2026 END AS "to",
       CAST(RATIO_FROM_TO AS DOUBLE)::DECIMAL(12, 9)::VARCHAR AS ratio,
       INDIV_TO_REGION_QLTY_INDICATOR AS individualQuality,
       OVERALL_QUALITY_INDICATOR AS overallQuality,
       BMOS_NULL_FLAG AS bmosNull,
       'https://example.org/asgs/ed4/source/CG_SA3_2021_SA3_2026.csv' AS source
FROM read_csv('data/CG_SA3_2021_SA3_2026.csv', all_varchar = true, header = true)
WHERE SA3_CODE_2021 IS NOT NULL
ORDER BY SA3_CODE_2021, SA3_CODE_2026
