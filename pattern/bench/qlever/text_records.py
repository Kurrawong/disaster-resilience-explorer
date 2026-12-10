"""Write QLever's docs and words files for the benchmark: one text record per feature name and
one per text item.

Feature records hold the words of the feature's rdfs:label and its dcterms:identifier as one
word, for every subject with pat:layer (the eight layers the Fuseki "features" index holds).
Document records hold the title, abstract or description, and body or historical notes of every
txt:WikipediaArticle, plc:HeritagePlace and plc:DisasterEvent: the three fields the Fuseki
"documents" index searches by default.

The words file has the record's entity (`<iri> 1 id 1`) and one line per word occurrence
(`word 0 id 1`), so QLever's BM25 sees each word's frequency in the record. Words are split with
QLever's own tokenizer (runs of letters and digits) and lowercased, as in ts-benchmarking's
data/text_records.py.

Usage: python3 text_records.py --out <dir>/index <file.nq.gz> ...
"""

from __future__ import annotations

import argparse
import gzip
import re
from collections import defaultdict
from pathlib import Path

RDF_TYPE = "<http://www.w3.org/1999/02/22-rdf-syntax-ns#type>"
LAYER = "<https://example.org/pattern#layer>"
LABEL = "<http://www.w3.org/2000/01/rdf-schema#label>"
IDENT = "<http://purl.org/dc/terms/identifier>"
DOC_TYPES = {"<https://example.org/asgs/text/def#WikipediaArticle>",
             "<https://example.org/asgs/places/def#HeritagePlace>",
             "<https://example.org/asgs/places/def#DisasterEvent>"}
# In the order the record's text is written.
DOC_TEXT = ("<http://purl.org/dc/terms/title>", "<http://purl.org/dc/terms/abstract>",
            "<http://purl.org/dc/terms/description>", "<http://schema.org/articleBody>",
            "<https://example.org/asgs/places/def#historicalNotes>")

LINE = re.compile(r'^(\S+) (\S+) (.*) (\S+) \.\s*$')
LEXICAL = re.compile(r'^"((?:[^"\\]|\\.)*)"')
TOKEN = re.compile(r'[^\W_]+', re.UNICODE)
SPACE = re.compile(r'\s+')
ESCAPE = re.compile(r'\\(u[0-9A-Fa-f]{4}|U[0-9A-Fa-f]{8}|.)')
SIMPLE = {"t": "\t", "n": "\n", "r": "\r", "b": "\b", "f": "\f", '"': '"', "'": "'", "\\": "\\"}


def unescape(lexical: str) -> str:
    def one(m: re.Match) -> str:
        code = m.group(1)
        if code[0] in "uU" and len(code) > 1:
            return chr(int(code[1:], 16))
        return SIMPLE.get(code, code)
    return ESCAPE.sub(one, lexical) if "\\" in lexical else lexical


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("inputs", nargs="+", type=Path)
    args = parser.parse_args()

    features: set[str] = set()
    docs: set[str] = set()
    labels: dict[str, list[str]] = defaultdict(list)
    codes: dict[str, list[str]] = defaultdict(list)
    texts: dict[str, dict[str, list[str]]] = defaultdict(lambda: defaultdict(list))
    for path in args.inputs:
        with gzip.open(path, "rt", encoding="utf-8") as f:
            for line in f:
                m = LINE.match(line)
                if not m:
                    continue
                s, p, o = m.group(1), m.group(2), m.group(3)
                if p == LAYER:
                    features.add(s)
                elif p == RDF_TYPE:
                    if o in DOC_TYPES:
                        docs.add(s)
                elif p in (LABEL, IDENT) or p in DOC_TEXT:
                    lex = LEXICAL.match(o)
                    if not lex:
                        continue
                    value = SPACE.sub(" ", unescape(lex.group(1))).strip()
                    if p == LABEL:
                        labels[s].append(value)
                    elif p == IDENT:
                        codes[s].append(value)
                    if p in DOC_TEXT:
                        texts[s][p].append(value)

    args.out.parent.mkdir(parents=True, exist_ok=True)
    docs_path = args.out.with_name(args.out.name + ".docsfile.tsv")
    words_path = args.out.with_name(args.out.name + ".wordsfile.tsv")
    n = 0
    with docs_path.open("w", encoding="utf-8", newline="\n") as dout, \
            words_path.open("w", encoding="utf-8", newline="\n") as wout:
        for iri in sorted(docs):
            n += 1
            text = " ".join(v for p in DOC_TEXT for v in texts.get(iri, {}).get(p, []))
            dout.write(f"{n}\t{text}\n")
            wout.write(f"{iri}\t1\t{n}\t1\n")
            for t in TOKEN.finditer(text):
                wout.write(f"{t.group().lower()}\t0\t{n}\t1\n")
        ndocs = n
        for iri in sorted(features):
            n += 1
            label = " ".join(labels.get(iri, []))
            dout.write(f"{n}\t{label}\n")
            wout.write(f"{iri}\t1\t{n}\t1\n")
            words = [t.group().lower() for t in TOKEN.finditer(label)]
            words += [c.lower() for c in codes.get(iri, []) if c.lower() not in words]
            for w in words:
                wout.write(f"{w}\t0\t{n}\t1\n")
    print(f"document records {ndocs}, feature records {n - ndocs} -> {docs_path}, {words_path}")


if __name__ == "__main__":
    main()
