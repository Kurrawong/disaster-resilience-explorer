"""Group the N-Triples of a geometry job by region, write them in code order,
and write the offset index (dec-geom-files-per-level). Each region's lines are
one record, so any set of records concatenates into valid N-Triples.

Usage: python3 -I scripts/index-lines.py <level> <in.nt> <out.nt>
Writes <out.nt>.idx as code,offset,length.
"""
import re
import sys

BASE = 'https://example.org/asgs/ed4/'


def main(level, src, dst):
    subject = re.compile(rb'^<' + re.escape((BASE + level + '/').encode()) + rb'([^/>]+)(?:/geometry)?> ')
    records = {}
    with open(src, 'rb') as f:
        for line in f:
            m = subject.match(line)
            if not m:
                raise SystemExit(f'{src}: a line has no {level} region subject: {line[:120]!r}')
            records.setdefault(m.group(1).decode(), []).append(line)
    offset = 0
    with open(dst, 'wb') as out, open(dst + '.idx', 'w') as idx:
        idx.write('code,offset,length\n')
        for code in sorted(records):
            record = b''.join(sorted(records[code]))
            out.write(record)
            idx.write(f'{code},{offset},{len(record)}\n')
            offset += len(record)
    print(f'{dst}: {len(records)} records', file=sys.stderr)


if __name__ == '__main__':
    main(*sys.argv[1:])
