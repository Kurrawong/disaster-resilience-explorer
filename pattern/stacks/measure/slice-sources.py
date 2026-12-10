"""Cut the downloaded ASGS Edition 4 sources down to some states, in place, for a small release to
measure on. The full files stay beside them: <level>_2026_AUST.full.xlsx and the GeoPackage as
*.gpkg.full. The AUS layer is kept whole. Run it after the build's sources step has downloaded
the files, then build the rest (pattern/stacks/README.md, "Benchmarks and the ratchet").

  python3 -I slice-sources.py $PATTERN_DATA/sources 6 8      Tasmania and the ACT
"""
import sys, os, shutil, sqlite3, openpyxl
src, states = sys.argv[1], set(sys.argv[2:])
for lv in ["STE", "GCCSA", "SA4", "SA3", "SA2", "SA1", "MB"]:
    f = os.path.join(src, f"{lv}_2026_AUST.xlsx"); full = f[:-5] + ".full.xlsx"
    if not os.path.exists(full): shutil.move(f, full)
    wb = openpyxl.load_workbook(full, read_only=True); ws = wb.worksheets[0]
    out = openpyxl.Workbook(write_only=True); o = out.create_sheet(ws.title)
    rows = ws.iter_rows(values_only=True); head = next(rows); o.append(head)
    i = head.index("STATE_CODE_2026"); n = 0
    for r in rows:
        if r[i] is not None and str(r[i]) in states: o.append(r); n += 1
    out.save(f); print(lv, n)
g = os.path.join(src, "boundaries", "ASGS_Ed4_2026_Main_Structure_GDA2020.gpkg"); full = g + ".full"
if not os.path.exists(full): shutil.move(g, full)
shutil.copy(full, g)
c = sqlite3.connect(g)
q = ",".join("'%s'" % s for s in states)
for (t,) in list(c.execute("select table_name from gpkg_contents")):
    if t.startswith("AUS"): continue
    c.execute(f'delete from "{t}" where STATE_CODE_2026 not in ({q})')
    print(t, c.execute(f'select count(*) from "{t}"').fetchone()[0])
c.commit(); c.execute("vacuum"); c.close()
