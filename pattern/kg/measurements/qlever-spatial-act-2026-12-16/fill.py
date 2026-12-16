"""Fill a parameterised query's parameters as sqlib does, for timing outside sqlib.

A VALUES clause whose only row is all UNDEF gets the given rows. A constant parameter ?000name is
written into the text as the given term and its VALUES clause dropped. LIMIT 0001 takes a number.
"""

import re

XSD = "http://www.w3.org/2001/XMLSchema#"
WKT = "http://www.opengis.net/ont/geosparql#wktLiteral"
LAYERS = ["aus", "ste", "gccsa", "sa4", "sa3", "sa2", "sa1", "sal", "lga"]


def dbl(x):
    return f'"{x!r}"^^<{XSD}double>'


def box_wkt(b):
    x0, y0, x1, y1 = b
    return f'"POLYGON(({x0} {y0}, {x1} {y0}, {x1} {y1}, {x0} {y1}, {x0} {y0}))"^^<{WKT}>'


def fill(text, args, limit=None):
    """args maps a variable or a tuple of variables to rows of terms, or '000name' to one term."""
    for k, v in args.items():
        if isinstance(k, str) and k.startswith("000"):
            text = re.sub(r"\n\s*VALUES \?" + k + r" \{ UNDEF \}", "", text)
            text = re.sub(r"\?" + k + r"\b", lambda _: v, text)
        elif isinstance(k, tuple):
            pat = r"VALUES \(" + " ".join(r"\?" + x for x in k) + r"\) \{ \(" + " ".join(["UNDEF"] * len(k)) + r"\) \}"
            rows = " ".join("(" + " ".join(r) + ")" for r in v)
            head = " ".join("?" + x for x in k)
            text, n = re.subn(pat, lambda _: f"VALUES ({head}) {{ {rows} }}", text)
            assert n == 1, k
        else:
            text, n = re.subn(r"VALUES \?" + k + r" \{ UNDEF \}", lambda _: f"VALUES ?{k} {{ {' '.join(v)} }}", text)
            assert n == 1, k
    if limit is not None:
        text = text.replace("LIMIT 0001", f"LIMIT {limit}")
    return text


def args_for(file, b, layers=LAYERS):
    """The arguments of a call with no search words over box b, with the layers the recorded session sends."""
    if file.startswith("features-"):
        a = {"layer": [f'"{x}"' for x in layers]}
        if file.endswith("-A.rq"):
            a[("x0", "y0", "x1", "y1")] = [[dbl(v) for v in b]]
        elif file.endswith("-B.rq"):
            a["000box"] = box_wkt(b)
        else:
            a["box"] = [box_wkt(b)]
        return a
    if file.endswith("-A.rq"):
        return {f"000{n}": dbl(v) for n, v in zip(("x0", "y0", "x1", "y1"), b)}
    if file.endswith("-B.rq"):
        return {"000box": box_wkt(b)}
    return {"box": [box_wkt(b)]}
