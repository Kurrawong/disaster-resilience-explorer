LOAD json;
WITH a AS (
  SELECT * FROM read_parquet('out/wiki/articles.parquet')
  QUALIFY row_number() OVER (PARTITION BY qid ORDER BY date_modified DESC, revision DESC) = 1
)
SELECT 'https://example.org/asgs/text/wikipedia/' || qid AS article,
       'http://www.wikidata.org/entity/' || qid AS entity,
       name AS title,
       url AS page,
       nullif(trim(abstract), '') AS abstract,
       nullif(array_to_string(json_extract_string(sections, '$..value'), chr(10) || chr(10)), '') AS body,
       revision::VARCHAR AS revision,
       'https://en.wikipedia.org/w/index.php?oldid=' || revision::VARCHAR AS revisionPage,
       strftime(date_modified, '%Y-%m-%dT%H:%M:%SZ') AS modified,
       strftime(date_created, '%Y-%m-%dT%H:%M:%SZ') AS created,
       CASE license WHEN 'CC-BY-SA-4.0' THEN 'https://creativecommons.org/licenses/by-sa/4.0/' END AS licence,
       characters::VARCHAR AS characters,
       matched_by AS matchedBy,
       shard
FROM a
ORDER BY qid
