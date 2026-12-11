"""Write what QLever needs beside the KG's N-Quads: its BM25 text records, and each feature's
bounding box.

Bounding boxes: QLever reads no CRS-prefixed WKT, and the KG's EPSG:7844 literals put latitude
first. For each subject with geo:hasDefaultGeometry, OUT.bbox.nt gets a node `<urn:qlever:bbox:N>` with
qlv:of the subject and qlv:minX, qlv:minY, qlv:maxX and qlv:maxY (longitude and latitude,
xsd:double), which the views (views.json) carry and the queries filter on, where Fuseki's Lucene
index filters on its `location` field. The box is a node of its own so that a query for a
feature's triples (pattern-export-rdf) does not return it.

Text records:
QLever has one text index; Fuseki has three Lucene indexes (config.ttl: features, documents,
addresses). Each text record here is one entity of one of those indexes, with the words of the
fields Fuseki searches, and a marker word naming the index (`_feature_`, `_doc_`, `_address_`).
A query keeps to one index by asking for its marker and the search words in the same record.
The tokenizer here (TOKEN) never yields a word with an underscore, so a marker matches no real word.

Formats follow ts-benchmarking `data/text_records.py`: the docs file has `id<TAB>text`; the
words file has the entity (`<iri> 1 id 1`) and each distinct word (`word 0 id 1`), lowercased.

Usage: python3 extras.py OUT_PREFIX -i quads.nq.gz [...]
writes OUT.docsfile.tsv, OUT.wordsfile.tsv and OUT.bbox.nt.
"""

from __future__ import annotations

import argparse
import gzip
import re
from collections import defaultdict

RDF_TYPE = "<http://www.w3.org/1999/02/22-rdf-syntax-ns#type>"
HAS_GEOM = "<http://www.opengis.net/ont/geosparql#hasDefaultGeometry>"
AS_WKT = "<http://www.opengis.net/ont/geosparql#asWKT>"
QLV = "https://example.org/qlever#"
DOUBLE = "<http://www.w3.org/2001/XMLSchema#double>"
NUM = re.compile(r'-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?')
LAT_FIRST = "<http://www.opengis.net/def/crs/EPSG/0/7844>"
ASGS = "https://example.org/asgs/def#"
FEATURE = {f"<{ASGS}{c}>" for c in ("Australia", "State", "GreaterCapitalCityStatisticalArea",
           "StatisticalArea4", "StatisticalArea3", "StatisticalArea2", "StatisticalArea1", "MeshBlock")}
FEATURE.add("<https://example.org/pattern#SearchRegion>")
DOC = {"<https://example.org/asgs/text/def#WikipediaArticle>", "<https://example.org/asgs/places/def#HeritagePlace>",
       "<https://example.org/asgs/places/def#DisasterEvent>", "<https://example.org/asgs/stat/def#ClassificationItem>"}
ADDRESS = {"<https://example.org/asgs/gnaf/def#Address>"}
# The predicates each config.ttl index searches.
TEXT = {
    "_feature_": {"<http://www.w3.org/2000/01/rdf-schema#label>", "<http://purl.org/dc/terms/identifier>"},
    "_doc_": {"<http://purl.org/dc/terms/title>", "<http://purl.org/dc/terms/abstract>", "<http://schema.org/articleBody>",
              "<http://purl.org/dc/terms/description>", "<https://example.org/asgs/places/def#physicalDescription>",
              "<https://example.org/asgs/places/def#historicalNotes>", "<http://schema.org/text>"},
    "_address_": {"<http://www.w3.org/2000/01/rdf-schema#label>", "<http://www.w3.org/2004/02/skos/core#altLabel>"},
}

LINE = re.compile(r'^(\S+) (\S+) (.*) (\S+) \.\s*$')
LEXICAL = re.compile(r'^"((?:[^"\\]|\\.)*)"')
# Lucene's StandardTokenizer (Unicode word breaks) keeps a number with decimal or thousands
# separators (10.5, 1,000) and a word with an apostrophe (o'connor) as one token.
TOKEN = re.compile(r"\d+(?:[.,]\d+)+|[^\W_]+(?:'[^\W_]+)*", re.UNICODE)
ESCAPE = re.compile(r'\\(u[0-9A-Fa-f]{4}|U[0-9A-Fa-f]{8}|.)')
SPACE = re.compile(r'\s+')


def unescape(s: str) -> str:
    def one(m: re.Match) -> str:
        e = m.group(1)
        if e[0] in "uU":
            return chr(int(e[1:], 16))
        return {"n": "\n", "t": "\t", "r": "\r"}.get(e, e)
    return ESCAPE.sub(one, s)


def lines(path: str):
    with (gzip.open if path.endswith(".gz") else open)(path, "rt", encoding="utf-8") as f:
        yield from f


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("out", help="prefix: writes OUT.docsfile.tsv and OUT.wordsfile.tsv")
    ap.add_argument("-i", "--input", required=True, nargs="+")
    a = ap.parse_args()

    kind: dict[str, str] = {}
    geom_of: dict[str, str] = {}
    box: dict[str, tuple[float, float, float, float]] = {}
    for path in a.input:
        for ln in lines(path):
            if HAS_GEOM in ln or AS_WKT in ln:
                m = LINE.match(ln)
                if m and m.group(2) == HAS_GEOM:
                    geom_of[m.group(1)] = m.group(3)
                elif m and m.group(2) == AS_WKT:
                    lex = LEXICAL.match(m.group(3))
                    if lex:
                        w = lex.group(1)
                        nums = [float(x) for x in NUM.findall(w[w.find(">") + 1:] if w.startswith("<") else w)]
                        a_, b_ = nums[0::2], nums[1::2]
                        lon, lat = (b_, a_) if w.startswith(LAT_FIRST) else (a_, b_)
                        if lon and lat:
                            box[m.group(1)] = (min(lon), min(lat), max(lon), max(lat))
                continue
            if RDF_TYPE not in ln:
                continue
            m = LINE.match(ln)
            if not m or m.group(2) != RDF_TYPE:
                continue
            o = m.group(3)
            k = "_feature_" if o in FEATURE else "_doc_" if o in DOC else "_address_" if o in ADDRESS else None
            if k:
                kind[m.group(1)] = k

    text: dict[str, list[str]] = defaultdict(list)
    for path in a.input:
        for ln in lines(path):
            if not ln.startswith("<"):
                continue
            s = ln[:ln.find(" ")]
            k = kind.get(s)
            if not k:
                continue
            m = LINE.match(ln)
            if not m or m.group(2) not in TEXT[k]:
                continue
            lex = LEXICAL.match(m.group(3))
            if lex:
                text[s].append(SPACE.sub(" ", unescape(lex.group(1))).strip())

    with open(f"{a.out}.bbox.nt", "w", encoding="utf-8") as out:
        n = 0
        for s_, g in geom_of.items():
            b = box.get(g)
            if b:
                n += 1
                out.write(f'<urn:qlever:bbox:{n}> <{QLV}of> {s_} .\n')
                for p_, v in zip(("minX", "minY", "maxX", "maxY"), b):
                    out.write(f'<urn:qlever:bbox:{n}> <{QLV}{p_}> "{v!r}"^^{DOUBLE} .\n')
    print(f"{n} bounding boxes")

    with open(f"{a.out}.docsfile.tsv", "w", encoding="utf-8") as docs, open(f"{a.out}.wordsfile.tsv", "w", encoding="utf-8") as words:
        for i, (s, parts) in enumerate(text.items()):
            body = " ".join(parts)
            docs.write(f"{i}\t{body}\n")
            words.write(f"{s}\t1\t{i}\t1\n")
            words.write(f"{kind[s]}\t0\t{i}\t1\n")
            for w in dict.fromkeys(t.lower() for t in TOKEN.findall(body)):
                words.write(f"{w}\t0\t{i}\t1\n")
    print(f"{len(text)} text records: " + ", ".join(f"{k} {sum(1 for s in text if kind[s] == k)}" for k in TEXT))


if __name__ == "__main__":
    main()
