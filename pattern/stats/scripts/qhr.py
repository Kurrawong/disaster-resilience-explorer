"""Queensland Heritage Register XML export (data.qld.gov.au, the-queensland-heritage-register) as JSON
Lines: one row per place with its fields as in the export. Repeated elements (alternate_name,
criterion) become lists. The text stays HTML; job qhr-places strips the tags.
Usage: python3 -I qhr.py <heritage-register.xml> <out.jsonl>"""
import json
import sys
import xml.etree.ElementTree as ET

src, out = sys.argv[1:]
LISTS = {'alternate_name', 'criterion'}
n = 0
with open(out, 'w', encoding='utf-8') as f:
    for place in ET.parse(src).getroot():
        row = {'type': place.get('type'), 'site_id': place.get('site_id')}
        for el in place:
            tag = el.tag.rsplit('}', 1)[-1]
            text = (el.text or '').strip()
            if tag in LISTS:
                row.setdefault(tag, []).append(text)
            else:
                row[tag] = text
        f.write(json.dumps(row, ensure_ascii=False) + '\n')
        n += 1
print(f'{n} places', file=sys.stderr)
