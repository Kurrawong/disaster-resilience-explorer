"""ANZSIC 2006 (Revision 2.0) division definitions, from the ABS division-definitions page, as JSON
Lines: one row per division with its letter, title and the definition paragraphs as on the page
(tags removed, entities decoded, paragraphs joined by a blank line). No other change.
Usage: python3 -I anzsic.py <division-definitions.html> <out.jsonl>"""
import html
import json
import re
import sys

src, out = sys.argv[1:]
page = open(src, encoding='utf-8').read()
parts = re.split(r'<h2>\s*Division ([A-S]):\s*(.*?)\s*</h2>', page)
rows = []
for i in range(1, len(parts) - 2, 3):
    letter, title, body = parts[i], html.unescape(parts[i + 1]), parts[i + 2]
    body = body.split('<h2', 1)[0]
    paras = [html.unescape(re.sub(r'<[^>]+>', ' ', p)) for p in re.findall(r'<p>(.*?)</p>', body, re.S)]
    paras = [re.sub(r'\s+', ' ', p).strip() for p in paras if p.strip()]
    rows.append({'division': letter, 'title': title, 'definition': '\n\n'.join(paras)})
if len(rows) != 19:
    sys.exit(f'expected 19 divisions, found {len(rows)}')
with open(out, 'w', encoding='utf-8') as f:
    for r in rows:
        f.write(json.dumps(r, ensure_ascii=False) + '\n')
print(f'{len(rows)} divisions', file=sys.stderr)
