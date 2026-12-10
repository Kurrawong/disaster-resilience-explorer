"""Register the QLever backend and save the benchmark's QLever queries in sqlib library asgs-bench.

The shapes saved are the ones the workload asks for (tasks.shape over every case, with and without
each sideways clause). Queries carry no comments; their descriptions say what they do.

Usage: python3 sync.py
"""

from __future__ import annotations

import json

import qlever_queries as qq
from sqlib import Sqlib
from tasks import HERE, SYSTEMS, qlever_steps

KG_QUERIES = HERE.parent / "kg" / "queries"
QLEVER_ENDPOINT = "http://asgs-bench-qlever:7001/"


def needed_shapes(workload: dict) -> list[tuple[int, int, int, int]]:
    shapes = {(0, 0, 0, 0)}
    for task, cases in workload["tasks"].items():
        for form in cases.values():
            for step in qlever_steps(task, form, "views"):
                if step.query.split("/")[0] in ("page", "count", "facets"):
                    k = step.query.split("/")[2]
                    shapes.add(tuple(int(k[i + 1]) for i in (0, 2, 4, 6)))
    return sorted(shapes)


def texts(workload: dict) -> dict[str, tuple[str, str]]:
    fuseki = {f"fuseki/{p.stem}": (p.read_text(), f"Fuseki: pattern/kg/queries/{p.name} unchanged, the published "
                                                  f"asgs-pattern tool {p.stem}.") for p in sorted(KG_QUERIES.glob("*.rq"))}
    return {**fuseki, **qq.feature_queries(needed_shapes(workload)), **qq.document_queries(),
            **qq.control_queries(KG_QUERIES)}


def main() -> None:
    workload = json.loads((HERE / "workload.json").read_text())
    lib = Sqlib()
    lib.ensure_backend(SYSTEMS["qlever"]["backend"], QLEVER_ENDPOINT,
                       "QLever 6758f33 for the asgs-bench benchmark: the ASGS pattern KG with BM25 text index and "
                       "materialized views (pattern/bench/qlever in asgs-rdf).")
    lib.ensure_backend(SYSTEMS["qlever"]["proxy"], "http://asgs-bench-proxy:7001/",
                       "QLever for the asgs-bench timed loads, through the nginx proxy of pattern/bench/proxy.")
    lib.ensure_backend(SYSTEMS["fuseki"]["proxy"], "http://asgs-bench-proxy:3030/pattern/sparql",
                       "The KG plane's Fuseki for the asgs-bench timed loads, through the nginx proxy of pattern/bench/proxy.")
    t = texts(workload)
    changed = lib.sync(t)
    print(f"{len(t)} queries, {len(changed)} changed")


if __name__ == "__main__":
    main()
