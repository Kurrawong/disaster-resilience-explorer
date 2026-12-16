"""Write each geometry of the KG as a WKT literal QLever can read: no CRS prefix, longitude first.
For each subject S with geo:hasDefaultGeometry G and G geo:asWKT W, writes
  S qlv:geom <urn:qlever:geom:N> .  <urn:qlever:geom:N> qlv:wkt "W'"^^geo:wktLiteral .
Usage: python3 geomx.py OUT.nt QUADS.nq.gz...
"""
import gzip, re, sys
HAS = "<http://www.opengis.net/ont/geosparql#hasDefaultGeometry>"
WKT = "<http://www.opengis.net/ont/geosparql#asWKT>"
LAT_FIRST = "<http://www.opengis.net/def/crs/EPSG/0/7844>"
LINE = re.compile(r'^(<[^>]*>) (<[^>]*>) (.*?) (?:<[^>]*> )?\.\s*$')
LEX = re.compile(r'^"((?:[^"\\]|\\.)*)"')
PAIR = re.compile(r'(-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?) (-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?)')
geom_of, wkt = {}, {}
for p in sys.argv[2:]:
    with gzip.open(p, "rt", encoding="utf-8") as f:
        for ln in f:
            if HAS not in ln and WKT not in ln:
                continue
            m = LINE.match(ln)
            if not m:
                continue
            if m.group(2) == HAS:
                geom_of[m.group(1)] = m.group(3)
            elif m.group(2) == WKT:
                lx = LEX.match(m.group(3))
                if not lx:
                    continue
                w = lx.group(1)
                swap = w.startswith(LAT_FIRST)
                if w.startswith("<"):
                    w = w[w.find(">") + 1:].strip()
                if swap:
                    w = PAIR.sub(r"\2 \1", w)
                wkt[m.group(1)] = w
n = 0
with open(sys.argv[1], "w", encoding="utf-8") as out:
    for s, g in geom_of.items():
        w = wkt.get(g)
        if w:
            n += 1
            out.write(f'{s} <https://example.org/qlever#geom> <urn:qlever:geom:{n}> .\n')
            out.write(f'<urn:qlever:geom:{n}> <https://example.org/qlever#wkt> "{w}"^^<http://www.opengis.net/ont/geosparql#wktLiteral> .\n')
print(f"{n} geometries", file=sys.stderr)
