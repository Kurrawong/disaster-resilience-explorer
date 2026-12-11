LOAD httpfs;
LOAD json;
-- Hugging Face answers 429 (Too Many Requests) to bursts of anonymous range requests, as from a
-- new Azure VM on 2026-12-11. Retry each request up to 12 times, waiting 2 s and doubling, and
-- read with 4 threads.
SET http_retries = 12;
SET http_retry_wait_ms = 2000;
SET http_retry_backoff = 2;
SET threads = 4;
CREATE TEMP TABLE selected AS
SELECT DISTINCT replace(b.item.value, 'http://www.wikidata.org/entity/', '') AS qid, b.title.value AS title
FROM (SELECT unnest(results.bindings) AS b
      FROM read_json('data/wikidata-asgs-articles.srj', maximum_object_size = 268435456));
-- 387 rows of the dataset have no main_entity, so a row also matches by its title.
COPY (
  WITH p AS (
    SELECT * FROM read_parquet('hf://datasets/wikimedia/structured-wikipedia@417c267bb457fa645c22eb3b5c77764963194c70/enwiki/data/enwiki_namespace_0_*.parquet',
                               filename = true)
    WHERE main_entity.identifier IN (SELECT qid FROM selected)
       OR (main_entity.identifier IS NULL AND name IN (SELECT title FROM selected))
  )
  SELECT coalesce(p.main_entity.identifier, s.qid) AS qid,
         CASE WHEN p.main_entity.identifier IS NULL THEN 'title' ELSE 'qid' END AS matched_by, p.identifier AS page_id, p.name, p.url, p.abstract, p.description,
         p.sections, p.date_created, p.date_modified, p.version.identifier AS revision,
         p.version.number_of_characters AS characters, p.license[1].identifier AS license,
         p.image.content_url AS image,
         replace(replace(p.filename, 'hf://datasets/', 'https://huggingface.co/datasets/'),
                 '@417c267bb457fa645c22eb3b5c77764963194c70/', '/resolve/417c267bb457fa645c22eb3b5c77764963194c70/') AS shard
  FROM p
  LEFT JOIN (SELECT title, min(qid) AS qid FROM selected GROUP BY title) s
    ON p.main_entity.identifier IS NULL AND p.name = s.title
) TO 'out/wiki/articles.parquet' (FORMAT parquet, COMPRESSION zstd);
SELECT 'https://example.org/asgs/text/file/wiki-articles.parquet' AS extract, shard, count(*)::VARCHAR AS articles
FROM read_parquet('out/wiki/articles.parquet')
GROUP BY shard
ORDER BY shard
