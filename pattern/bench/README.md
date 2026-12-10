# QLever against Fuseki on the KG plane

This directory benchmarks QLever against the Kurrawong Fuseki image (`sha-ff15690`, SHACL Lucene
index) on the pattern KG: the same N-Quads, the same search forms, answers compared before any
timing. The design is the plan at https://claude.ai/artifact/87eQu3b5gkkt3gREZdbtro; the method
is ts-benchmarking's (`../../../ts-benchmarking`, `tsb/bench.py` at `0829e05`). Every query runs
as a sqlib stored query in library `asgs-bench` on the KG plane's sqlib (port 3035).

## Results

Run on monstera on 2026-11-26; the write-up is at
https://claude.ai/artifact/G2UV5Z8xf7tFajrWED1eZR. All 166 feature cases (K1 to K7) agree; the
71 export and text differences each have a cause in `causes.json`. Warm, QLever needs 0.2 to 28 s
for a search page with a map box (Fuseki 11 to 121 ms), because it tests the full AUS and state
polygons at query time; without a box it is at least as fast on counts and the filters panel.
`report.py` prints the full table from `results/summary.json`.

## Files

| File | What |
| --- | --- |
| `qlever/build.sh` | Builds the QLever index (KG and BM25 text index in one run), writes the views, serves on 127.0.0.1:7111 (container `asgs-bench-qlever`), writes `build.json` |
| `qlever/serve.sh` | Serves the index with the views preloaded, on the `kg-pattern_default` network |
| `qlever/text_records.py` | QLever's words and docs files: one text record per feature name, one per text item |
| `qlever/wkt.py` | Rewrites `geo:asWKT` to CRS84 lon lat on the way into QLever, which rejects WKT with a CRS IRI |
| `qlever/views.py` | The six materialized views and their build |
| `qlever_queries.py` | The QLever queries: one fixed text per search-form shape |
| `tasks.py` | Tasks K1 to K8 and W1 to W5, and the clients that turn a case into stored-query steps |
| `workload.py` | Writes `workload.json`, 271 cases |
| `sync.py` | Registers the QLever backend; saves the QLever queries and copies of the 11 Fuseki tools in `asgs-bench` |
| `answers.py` | The answers run and the comparison; writes `results/answers-*.json` (committed gzipped) and `results/differences.json` |
| `causes.json` | The cause of every difference, written after probing it |
| `bench.py` | The warm, hot and cold loads as sqlib benchmark experiments; writes `results/bench/` |
| `report.py` | p50, p95 and max per task; writes `results/summary.json` |
| `proxy/nginx.conf` | The proxy in front of both stores for the timed loads (container `asgs-bench-proxy`): QLever answers every second request on a reused connection 40 ms late |
| `repro/` | A query that crashes QLever's planner |

## Run it

The KG plane must be up (`just pattern::up`), with the three releases loaded. From this directory:

1. `qlever/build.sh`
2. `python3 workload.py && python3 sync.py`
3. `python3 answers.py run && python3 answers.py compare`
4. `python3 bench.py warm`, then `hot`, then `cold fuseki qlever`
5. `python3 report.py`

`bench.py` restarts `kg-pattern-fuseki-1` and `asgs-bench-qlever` and drops the OS page cache
through a privileged container. For a fair comparison, limit Fuseki to the CPUs QLever has first
(`docker update --cpus 6 kg-pattern-fuseki-1`; `--cpus 0` does not remove it, so set `--cpus` to the machine's CPU count afterwards).

## Systems

| System | Store | Queries |
| --- | --- | --- |
| `fuseki` | Fuseki, TDB2 and Lucene, `-Xmx6g`, 6 CPUs | the published tools, unchanged, with the values the Area Brief sends (`pattern/stacks/web/src/kg.ts`) |
| `qlever` | QLever 6758f33, `-m 8G -c 2G`, 6 CPUs | `qlever_queries.py` over the materialized views |
| `qlever-plain` | the same server | the same shapes over the triples, for K1 to K6 |
