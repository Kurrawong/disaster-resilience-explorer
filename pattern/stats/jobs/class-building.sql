-- Types of building counted by job building: the type_bld codes and names of "SA2 metadata.xlsx" in
-- the building approvals zip.
LOAD excel;
SELECT 'https://example.org/asgs/class/building/' || A AS item,
       'https://example.org/asgs/class/building' AS scheme,
       A AS code,
       B AS title,
       NULL AS description,
       NULL AS body,
       'https://www.abs.gov.au/statistics/industry/building-and-construction/building-approvals-australia/sep-2026' AS source
FROM read_xlsx('data/ba/SA2 metadata.xlsx', header = false, all_varchar = true, range = 'A5:B38')
WHERE regexp_full_match(A, '[0-9]{3}')
ORDER BY A
