"""Count the regions in each ABS allocation file, independently of DuckDB and
sqlib, so the checks compare the RDF against the source. Run with python3 -I."""
import json
import sys

import openpyxl

LEVELS = ["aus", "ste", "gccsa", "sa4", "sa3", "sa2", "sa1"]
counts = {}
for level in LEVELS:
    book = openpyxl.load_workbook(f"data/{level.upper()}_2026_AUST.xlsx", read_only=True)
    sheet = book.worksheets[0]
    counts[level] = sum(1 for row in sheet.iter_rows(min_row=2, max_col=1, values_only=True) if row[0] is not None)
json.dump(counts, sys.stdout)
