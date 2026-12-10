"""Write the cell overview inputs: per layer and resolution 4 to 8, the number of features
whose representative point lies in each rHEALPix cell, with the cell polygon; and per
resolution, every cell that holds the representative point of any feature of any layer.

  out/sop-in/cells-<layer>-r<res>.parquet   cell, res, count, geometry
  out/sop-in/cells-r<res>.parquet           cell, res, geometry

The SOP writer turns each into <name>.sop.parquet. A cell at resolution r is the first r + 1
characters of a resolution-10 cell id, so the counts come from the ids features.py wrote.

Usage: python3 -I cells.py <workdir> <layer>...   (the union files cover the layers given)
"""
import json
import os
import sys

import duckdb
import pyarrow as pa
import shapely

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rhp  # noqa: E402

RESOLUTIONS = range(4, 9)


def write(db, table, path):
    db.register('t', table)
    db.execute(f"""COPY (SELECT * EXCLUDE (wkb), ST_GeomFromWKB(wkb) AS geometry FROM t ORDER BY cell)
                   TO '{path}' (FORMAT parquet, COMPRESSION zstd)""")
    db.unregister('t')


def main(workdir, layers):
    os.chdir(workdir)
    db = duckdb.connect()
    db.execute('LOAD spatial')
    polygons = {}
    summary = {}
    union = {r: set() for r in RESOLUTIONS}
    for layer in layers:
        summary[layer] = {}
        for res in RESOLUTIONS:
            rows = db.execute(f"""
                SELECT substr(cell, 1, {res + 1}) AS c, count(*)::INTEGER AS n
                FROM 'out/pattern/{layer}.parquet' WHERE cell IS NOT NULL
                GROUP BY c ORDER BY c""").fetchall()
            cells = [c for c, _ in rows]
            for c in cells:
                if c not in polygons:
                    polygons[c] = shapely.to_wkb(rhp.cell_polygon(c))
            union[res].update(cells)
            table = pa.table({'cell': pa.array(cells, pa.string()),
                              'res': pa.array([res] * len(cells), pa.int32()),
                              'count': pa.array([n for _, n in rows], pa.int32()),
                              'wkb': pa.array([polygons[c] for c in cells], pa.binary())})
            write(db, table, f'out/sop-in/cells-{layer}-r{res}.parquet')
            summary[layer][res] = {'cells': len(cells), 'features': sum(n for _, n in rows)}
        print(f'{layer}: {summary[layer]}', file=sys.stderr)
    for res in RESOLUTIONS:
        cells = sorted(union[res])
        table = pa.table({'cell': pa.array(cells, pa.string()),
                          'res': pa.array([res] * len(cells), pa.int32()),
                          'wkb': pa.array([polygons[c] for c in cells], pa.binary())})
        write(db, table, f'out/sop-in/cells-r{res}.parquet')
        summary.setdefault('all', {})[res] = {'cells': len(cells)}
    print(f"all: {summary['all']}", file=sys.stderr)
    with open('out/pattern/cells.json', 'w') as f:
        json.dump(summary, f, indent=1)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2:])
