LOAD json;
WITH a AS (
  SELECT qid, url, sections FROM read_parquet('out/wiki/articles.parquet')
  QUALIFY row_number() OVER (PARTITION BY qid ORDER BY date_modified DESC, revision DESC) = 1
),
links AS (
  SELECT a.qid, split_part(unnest(json_extract_string(a.sections, '$..links[*].url')), '#', 1) AS target
  FROM a
)
SELECT DISTINCT 'https://example.org/asgs/text/wikipedia/' || l.qid AS article,
       'https://example.org/asgs/text/wikipedia/' || t.qid AS mentioned
FROM links l JOIN a t ON t.url = l.target
WHERE t.qid <> l.qid
ORDER BY article, mentioned
