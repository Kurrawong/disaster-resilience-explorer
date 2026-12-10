"""Write the attribution table cover-r6.parquet: for each feature, the share of its area in
each rHEALPix resolution-6 cell it intersects, (layer, fid, cell, fraction).

- The candidate cells are every resolution-6 cell that intersects the AUS geometry, found by
  descent from resolution 2 (rhp.cells_intersecting). Every ASGS feature lies inside AUS.
- Areas are taken in EPSG:3577 (GDA94 Australian Albers, equal-area). Geometries and cell
  polygons are densified to 0.001 degree in lon/lat first, so cell edges, which are parallels
  and meridians in the equatorial faces, keep their shape after projection.
- A feature that intersects more than MAX_CELLS cells is skipped and listed with its count.
- A cell that only touches a feature (zero area) is left out.

Usage: python3 -I cover.py <workdir> <out.parquet> <layer>...
Writes out/pattern/cover.json with the counts and the skipped features.
"""
import json
import os
import sys
import time

import duckdb
import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq
import shapely
from pyproj import Transformer

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rhp  # noqa: E402

RES = 6
MAX_CELLS = 2000
DENSIFY_DEG = 0.001
BATCH = 20000
TO_ALBERS = Transformer.from_crs('EPSG:7844', 'EPSG:3577', always_xy=True)


def albers(geoms):
    geoms = shapely.segmentize(geoms, DENSIFY_DEG)
    return shapely.transform(geoms, lambda xy: np.column_stack(TO_ALBERS.transform(xy[:, 0], xy[:, 1])))


def main(workdir, out_path, layers):
    os.chdir(workdir)
    db = duckdb.connect()
    db.execute('LOAD spatial')
    t0 = time.time()
    aus = shapely.from_wkb(bytes(db.execute(
        "SELECT ST_AsWKB(geometry) FROM 'out/sop-in/aus.parquet'").fetchone()[0]))
    cell_ids = rhp.cells_intersecting(aus, RES)
    cells = albers(np.array([rhp.cell_polygon(c) for c in cell_ids], dtype=object))
    tree = shapely.STRtree(cells)
    print(f'{len(cell_ids)} resolution-{RES} cells in {time.time() - t0:.0f} s', file=sys.stderr)

    writer = None
    summary = {'resolution': RES, 'maxCells': MAX_CELLS, 'candidateCells': len(cell_ids),
               'layers': {}, 'skipped': []}
    for layer in layers:
        t = time.time()
        fids, codes, wkbs = zip(*db.execute(f"""
            SELECT fid, code, ST_AsWKB(geometry) FROM 'out/sop-in/{layer}.parquet' ORDER BY fid
        """).fetchall())
        fids = np.array(fids, dtype=np.int32)
        geoms = albers(shapely.from_wkb([bytes(w) for w in wkbs]))
        del wkbs
        areas = shapely.area(geoms)
        rows = skipped = 0
        for lo in range(0, len(geoms), BATCH):
            part = geoms[lo:lo + BATCH]
            fi, ci = tree.query(part, predicate='intersects')
            fi = fi + lo
            n_cells = np.bincount(fi - lo, minlength=len(part))
            for k in np.nonzero(n_cells > MAX_CELLS)[0]:
                summary['skipped'].append({'layer': layer, 'fid': int(fids[lo + k]),
                                           'code': codes[lo + k], 'cells': int(n_cells[k])})
                skipped += 1
            keep = n_cells[fi - lo] <= MAX_CELLS
            fi, ci = fi[keep], ci[keep]
            inter = shapely.area(shapely.intersection(geoms[fi], cells[ci]))
            frac = inter / areas[fi]
            pos = frac > 0
            table = pa.table({'layer': pa.array([layer] * int(pos.sum()), pa.string()),
                              'fid': pa.array(fids[fi[pos]], pa.int32()),
                              'cell': pa.array(np.array(cell_ids, dtype=object)[ci[pos]], pa.string()),
                              'fraction': pa.array(frac[pos], pa.float64())})
            if writer is None:
                writer = pq.ParquetWriter(out_path, table.schema, compression='zstd')
            writer.write_table(table)
            rows += table.num_rows
        summary['layers'][layer] = {'features': len(geoms), 'skipped': skipped, 'rows': rows,
                                    'seconds': round(time.time() - t, 1)}
        print(f'{layer}: {summary["layers"][layer]}', file=sys.stderr)
    writer.close()
    with open('out/pattern/cover.json', 'w') as f:
        json.dump(summary, f, indent=1)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], sys.argv[3:])
