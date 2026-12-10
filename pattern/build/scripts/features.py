"""Assign the pattern fields of one layer: fid, representative point and rHEALPix cell.

For each region of the level's ABS allocation file (the RDF's region list):

  fid    0-based rank by the Hilbert value of the bbox centre (DuckDB ST_Hilbert over
         the fixed bounds below), ties by code. Regions without geometry rank last, by code.
  rep    ST_PointOnSurface of the full-resolution geometry, lon/lat GDA2020.
  cell   the rHEALPix cell of rep at resolution 10 (rhealpixdggs WGS84_003: WGS84
         ellipsoid, N_side 3). GDA2020 coordinates are used as WGS84 with no shift.

Writes, under the work directory:
  out/pattern/<level>.parquet   code, fid, has_geom, hilbert, rep_x, rep_y, cell, and the bbox
                                to 4 decimals rounded outward (read by the sqlib job)
  out/sop-in/<level>.parquet    GeoParquet input for the SOP writer: fid (int32), code,
                                label, parent, geometry; regions with geometry only, fid order

Usage: python3 -I features.py <workdir> <level>...
"""
import json
import os
import sys
import time

import duckdb
import pyarrow as pa
from rhealpixdggs.dggs import WGS84_003

GPKG = 'data/boundaries/ASGS_Ed4_2026_Main_Structure_GDA2020.gpkg'
# Fixed Hilbert bounds: the AUS layer's extent (96.817, -43.740, 167.998, -9.142) rounded out.
BOUNDS = (96.0, -44.0, 169.0, -9.0)
CELL_RES = 10

# level -> (gpkg layer prefix, code column, label column, parent column, workbook)
LEVELS = {
    'aus': ('AUS', 'AUS_CODE_2026', 'AUS_NAME_2026', None, 'AUS'),
    'ste': ('STE', 'STATE_CODE_2026', 'STATE_NAME_2026', 'AUS_CODE_2026', 'STE'),
    'gccsa': ('GCCSA', 'GCCSA_CODE_2026', 'GCCSA_NAME_2026', 'STATE_CODE_2026', 'GCCSA'),
    'sa4': ('SA4', 'SA4_CODE_2026', 'SA4_NAME_2026', 'GCCSA_CODE_2026', 'SA4'),
    'sa3': ('SA3', 'SA3_CODE_2026', 'SA3_NAME_2026', 'SA4_CODE_2026', 'SA3'),
    'sa2': ('SA2', 'SA2_CODE_2026', 'SA2_NAME_2026', 'SA3_CODE_2026', 'SA2'),
    'sa1': ('SA1', 'SA1_CODE_2026', 'SA1_CODE_2026', 'SA2_CODE_2026', 'SA1'),
    'mb': ('MB', 'MB_CODE_2026', 'MB_CODE_2026', 'SA1_CODE_2026', 'MB'),
}


def run(db, level):
    prefix, code, label, parent, book = LEVELS[level]
    parent_sql = f'g."{parent}"' if parent else 'NULL'
    xmin, ymin, xmax, ymax = BOUNDS
    box = f"{{'min_x': {xmin}, 'min_y': {ymin}, 'max_x': {xmax}, 'max_y': {ymax}}}::BOX_2D"
    db.execute(f"""
        CREATE OR REPLACE TABLE f AS
        WITH x AS (
          SELECT "{code}" AS code FROM read_xlsx('data/{book}_2026_AUST.xlsx', all_varchar = true)
          WHERE "{code}" IS NOT NULL
        ), g AS (
          SELECT "{code}" AS code, "{label}" AS label, {parent_sql} AS parent, geom::GEOMETRY AS geom
          FROM ST_Read('{GPKG}', layer = '{prefix}_2026_AUST_GDA2020') g
        ), j AS (
          SELECT x.code, g.label, g.parent, g.geom,
                 CASE WHEN g.geom IS NOT NULL THEN ST_Hilbert(
                   (ST_XMin(g.geom) + ST_XMax(g.geom)) / 2,
                   (ST_YMin(g.geom) + ST_YMax(g.geom)) / 2, {box}) END AS hilbert,
                 ST_PointOnSurface(g.geom) AS rep
          FROM x LEFT JOIN g USING (code)
        )
        SELECT (row_number() OVER (ORDER BY hilbert NULLS LAST, code) - 1)::INTEGER AS fid,
               code, label, parent, geom, hilbert, ST_X(rep) AS rep_x, ST_Y(rep) AS rep_y,
               -- The bbox to four decimals, rounded outward so it holds the whole feature.
               (floor(ST_XMin(geom) * 10000) / 10000)::DECIMAL(9, 4) AS min_lon,
               (floor(ST_YMin(geom) * 10000) / 10000)::DECIMAL(9, 4) AS min_lat,
               (ceil(ST_XMax(geom) * 10000) / 10000)::DECIMAL(9, 4) AS max_lon,
               (ceil(ST_YMax(geom) * 10000) / 10000)::DECIMAL(9, 4) AS max_lat
        FROM j
    """)
    n, with_geom, gpkg_only = db.execute(f"""
        SELECT count(*), count(geom),
               (SELECT count(*) FROM ST_Read('{GPKG}', layer = '{prefix}_2026_AUST_GDA2020')
                WHERE "{code}" NOT IN (SELECT code FROM f))
        FROM f""").fetchone()
    if gpkg_only:
        raise SystemExit(f'{level}: {gpkg_only} GeoPackage regions are not in the allocation file')

    rows = db.execute('SELECT fid, rep_x, rep_y FROM f ORDER BY fid').fetchall()
    cells = []
    for fid, x, y in rows:
        cells.append((fid, str(WGS84_003.cell_from_point(CELL_RES, (x, y), plane=False))
                      if x is not None else None))
    c = pa.table({'fid': pa.array([r[0] for r in cells], pa.int32()),
                  'cell': pa.array([r[1] for r in cells], pa.string())})
    db.register('c', c)

    db.execute(f"""
        COPY (SELECT f.code, f.fid, f.geom IS NOT NULL AS has_geom, f.hilbert, f.rep_x, f.rep_y, c.cell,
                     f.min_lon, f.min_lat, f.max_lon, f.max_lat
              FROM f JOIN c USING (fid) ORDER BY f.fid)
        TO 'out/pattern/{level}.parquet' (FORMAT parquet, COMPRESSION zstd)
    """)
    # The SOP writer's input. No CRS on the column, so GeoParquet reads it as OGC:CRS84
    # (lon/lat), and the writer's default output (EPSG:4326) needs no transformation.
    db.execute(f"""
        COPY (SELECT fid, code, label, parent, geom AS geometry FROM f
              WHERE geom IS NOT NULL ORDER BY fid)
        TO 'out/sop-in/{level}.parquet' (FORMAT parquet, COMPRESSION zstd)
    """)
    return {'features': n, 'featuresWithGeometry': with_geom}


def main(workdir, levels):
    os.chdir(workdir)
    os.makedirs('out/pattern', exist_ok=True)
    os.makedirs('out/sop-in', exist_ok=True)
    db = duckdb.connect()
    db.execute('LOAD spatial; LOAD excel')
    db.execute("SET memory_limit = '6GB'")
    summary = {}
    for level in levels:
        t = time.time()
        summary[level] = run(db, level)
        summary[level]['seconds'] = round(time.time() - t, 1)
        print(f'{level}: {summary[level]}', file=sys.stderr)
        with open(f'out/pattern/{level}.json', 'w') as f:
            json.dump({'level': level, 'bounds': BOUNDS, 'cellResolution': CELL_RES,
                       **summary[level]}, f)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2:])
