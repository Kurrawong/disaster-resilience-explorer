"""Rewrite the release's geo:asWKT literals into the form QLever parses, N-Quads on stdin to stdout.

The release writes EPSG:7844 WKT with its CRS IRI and lat lon axis order
(`"<http://www.opengis.net/def/crs/EPSG/0/7844> MULTIPOLYGON (((-28.87 153.57, ...)))"`).
QLever (6758f33) parses none of those: its index build reports "Geometry preprocessing skipped
441,146 invalid WKT literals", and geof:minX of such a literal is unbound. This step drops the CRS
IRI and swaps every coordinate pair to lon lat, the default CRS84 form, for the QLever input only.
GDA2020 and WGS84 differ by under 2 m, below the precision the benchmark compares. Every other
line passes through unchanged.
"""

import re
import sys

WKT = "<http://www.opengis.net/ont/geosparql#asWKT>"
PREFIX = re.compile(r'"<[^>]*>\s*')
PAIR = re.compile(r'(-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?) (-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?)')


def main() -> None:
    out = sys.stdout
    n = 0
    for line in sys.stdin:
        if WKT in line:
            s, p, rest = line.split(" ", 2)
            if p == WKT:
                rest = PREFIX.sub('"', rest, count=1)
                literal, tail = rest.split('"^^', 1)
                literal = PAIR.sub(r"\2 \1", literal)
                line = f"{s} {p} {literal}\"^^{tail}"
                n += 1
        out.write(line)
    print(f"wkt.py: rewrote {n} geo:asWKT literals", file=sys.stderr)


if __name__ == "__main__":
    main()
