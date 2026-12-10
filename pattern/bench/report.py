"""Summarise the timed loads: per system, load and task, the p50, p95 and max of case time.

A case's time is the sum of its steps' sqlib durationMs (the steps run one after another); for
the hot load, each case's time is the median over its five measured runs. Writes
results/summary.json and prints a Markdown table.

Usage: python3 report.py
"""

from __future__ import annotations

import json
import statistics
from collections import defaultdict

from tasks import HERE

RESULTS = HERE / "results"
SYSTEMS = ("fuseki", "qlever", "qlever-plain")
LOADS = ("warm", "hot", "cold")


def pct(xs: list[float], p: float) -> float:
    xs = sorted(xs)
    k = max(0, min(len(xs) - 1, round(p * (len(xs) - 1))))
    return xs[k]


def case_times(doc: dict) -> dict[str, dict[str, float]]:
    """task -> case -> ms."""
    per: dict[tuple, dict[int, float]] = defaultdict(lambda: defaultdict(float))
    failed = set()
    for r in doc["runs"]:
        for o in r["observations"]:
            s = doc["steps"].get(o["argumentSetVersion"])
            if not s:
                continue
            if not o["success"]:
                failed.add((s["task"], s["case"]))
            per[(s["task"], s["case"])][o.get("run") or 0] += o["durationMs"] or 0
    out: dict[str, dict[str, float]] = defaultdict(dict)
    for (task, case), runs in per.items():
        if (task, case) in failed:
            continue
        out[task][case] = statistics.median(runs.values())
    return out


def main() -> None:
    summary = {}
    for load in LOADS:
        for system in SYSTEMS:
            path = RESULTS / "bench" / f"{system}-{load}.json"
            if not path.exists():
                continue
            doc = json.loads(path.read_text())
            for task, cases in case_times(doc).items():
                xs = list(cases.values())
                summary.setdefault(load, {}).setdefault(task, {})[system] = {
                    "cases": len(xs), "p50": round(pct(xs, 0.5), 1), "p95": round(pct(xs, 0.95), 1),
                    "max": round(max(xs), 1), "slowest": max(cases, key=cases.get)}
    (RESULTS / "summary.json").write_text(json.dumps(summary, indent=1) + "\n")
    for load, tasks in summary.items():
        print(f"\n### {load}\n")
        print("| Task | Fuseki p50 / p95 ms | QLever p50 / p95 ms | QLever plain p50 / p95 ms | Slowest QLever case |")
        print("| --- | --- | --- | --- | --- |")
        for task in sorted(tasks):
            row = tasks[task]
            cell = lambda s: f"{row[s]['p50']} / {row[s]['p95']}" if s in row else "-"
            slow = f"{row['qlever']['slowest']} ({row['qlever']['max']})" if "qlever" in row else "-"
            print(f"| {task} | {cell('fuseki')} | {cell('qlever')} | {cell('qlever-plain')} | {slow} |")


if __name__ == "__main__":
    main()
