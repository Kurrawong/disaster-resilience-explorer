LOAD json;
-- One row per run with the run's facts, and one row per (run, decision).
-- A row leaves the other variables UNDEF, so CONSTRUCT writes only what it binds.
-- sqlib #230: renames and dropped rows, formerly in the column mapping.
SELECT * EXCLUDE ("row_count", "chunk_count", "sql_hash", "job_hash", "source_url", "source_sha", "source_bytes", "output_sha", "output_bytes", "decision_title", "job_file"), "row_count" AS "rows", "chunk_count" AS "chunks", "sql_hash" AS "sqlHash", "job_hash" AS "jobHash", "source_url" AS "sourceUrl", "source_sha" AS "sourceSha", "source_bytes" AS "sourceBytes", "output_sha" AS "outputSha", "output_bytes" AS "outputBytes", "decision_title" AS "decisionTitle", "job_file" AS "jobFile"
FROM (
WITH r AS (
  SELECT * FROM read_json('reports/*.json', union_by_name = true, filename = true)
  WHERE asgs.job <> 'prov'
),
runs AS (
  SELECT
    'https://example.org/asgs/ed4/run/' || asgs.runId || '/' || asgs.job AS activity,
    -- The label names the job and the day it ran; the job file is asgs:jobFile.
    asgs.job || ', ' || strftime(finishedAt::TIMESTAMP, '%-d %B %Y') AS label,
    asgs.job AS job,
    strftime(startedAt::TIMESTAMP, '%Y-%m-%dT%H:%M:%S.%gZ') AS started,
    strftime(finishedAt::TIMESTAMP, '%Y-%m-%dT%H:%M:%S.%gZ') AS ended,
    status, rows::VARCHAR AS row_count, chunks::VARCHAR AS chunk_count, durationMs::VARCHAR AS duration,
    job.sqlHash AS sql_hash, job.textHash AS job_hash,
    'https://example.org/asgs/ed4/source/' || asgs.source.file AS source,
    asgs.source.url AS source_url, asgs.source.sha256 AS source_sha, asgs.source.bytes::VARCHAR AS source_bytes,
    'https://example.org/asgs/ed4/file/' || asgs.job || '.nt' AS output,
    output.sha256 AS output_sha, output.bytes::VARCHAR AS output_bytes,
    'https://github.com/recalcitrantsupplant/sqlib/commit/' || asgs.tool.commit AS tool,
    'https://example.org/asgs/ed4/agent/' || asgs.agent AS agent,
    asgs.revision AS plan,
    -- The job file in the repository at the pipeline's commit; the file path is as the tool image mounts it.
    'https://github.com/Kurrawong/disaster-resilience-explorer/blob/' || coalesce(asgs.pipeline.commit, 'main') || '/'
      || regexp_replace(job.file, '^/repo/', '') AS job_file
  FROM r
)
SELECT activity, label, job, started, ended, status, row_count, chunk_count, duration,
       sql_hash, job_hash, source, source_url, source_sha, source_bytes,
       output, output_sha, output_bytes, tool, agent, plan, job_file,
       NULL AS decision, NULL AS decision_title
FROM runs
UNION ALL
SELECT 'https://example.org/asgs/ed4/run/' || asgs.runId || '/' || asgs.job, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
       NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
       d.iri, d.title
FROM r, unnest(asgs.decisions) AS t(d)
) AS q
WHERE "activity" IS NOT NULL
