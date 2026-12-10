LOAD json;
WITH r AS (
  SELECT * FROM read_json('reports/*.json', union_by_name = true)
  WHERE asgs.job NOT IN ('prov', 'blob-prov')
),
b AS (SELECT * FROM read_json('data/blob.json'))
SELECT 'https://example.org/asgs/ed4/source/' || r.asgs.source.file AS source,
       CASE WHEN r.asgs.source.blob IS NOT NULL THEN b.base || r.asgs.source.blob END AS raw,
       'https://example.org/asgs/ed4/file/' || r.asgs.job || '.nt' AS output,
       b.base || 'derived/' || b.release || '/' || r.asgs.job || '/' || r.asgs.runId || '/' || r.asgs.job || '.nt' AS derived,
       NULL AS extract, NULL AS extractRun, NULL AS extractFile, NULL AS extractRaw
FROM r, b
UNION ALL
SELECT NULL, NULL, NULL, NULL,
       'https://example.org/asgs/ed4/source/articles.parquet',
       'https://example.org/asgs/ed4/run/' || r.asgs.runId || '/wiki-extract',
       'https://example.org/asgs/text/file/wiki-articles.parquet',
       b.base || b.extractRaw
FROM r, b
WHERE r.asgs.job = 'wiki-extract'
