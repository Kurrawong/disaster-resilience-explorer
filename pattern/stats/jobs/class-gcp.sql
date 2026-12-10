-- Age groups (G04), need for assistance (G18), languages (G13), ancestries (G08) and long-term health
-- conditions (G19) counted by the
-- gcp jobs, from vocab/gcp-cells.csv: the label is the Census cell descriptor's item name. The ANZSCO and ANZSIC items are written by
-- class-anzsco and class-anzsic.
SELECT 'https://example.org/asgs/class/' || scheme || '/' || code AS item,
       'https://example.org/asgs/class/' || scheme AS scheme,
       code,
       label AS title,
       NULL AS description,
       NULL AS body,
       'https://www.abs.gov.au/census/find-census-data/datapacks' AS source
FROM read_csv('data/gcp-cells.csv', all_varchar = true, header = true)
WHERE scheme IN ('age', 'assistance', 'language', 'ancestry', 'health')
ORDER BY scheme, code
