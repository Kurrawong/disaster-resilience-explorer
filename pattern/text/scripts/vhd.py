"""Download the Victorian Heritage Database places the places build reads (dec-places-vhr-from-api).

The API ignores filter parameters, so this reads every list page of 1,000 places, keeps the places
on the Victorian Heritage Register (heritage_authority_brief VHR), and reads each one's detail.
Usage: python3 -I vhd.py <out dir>
Writes <out dir>/vhd-places.jsonl (every list row) and <out dir>/vhd-vhr-details.jsonl (one detail
per VHR place, ordered by id). A file that exists is kept, so a rerun resumes.
"""
import concurrent.futures
import json
import os
import sys
import time
import urllib.request

API = 'https://api.heritagecouncil.vic.gov.au/v1/places'
UA = 'asgs-rdf places build (https://github.com/Kurrawong/disaster-resilience-explorer)'


def get(url, tries=5):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept': 'application/json'})
            with urllib.request.urlopen(req, timeout=120) as r:
                return json.load(r)
        except Exception as e:  # network or HTTP error: back off, then give up
            if i == tries - 1:
                raise RuntimeError(f'{url}: {e}') from e
            time.sleep(2 ** i)


def main(out):
    os.makedirs(out, exist_ok=True)
    listing = os.path.join(out, 'vhd-places.jsonl')
    if not os.path.exists(listing):
        first = get(f'{API}?rpp=1000&page=1')
        last = int(first['_links']['last']['href'].rsplit('page=', 1)[1])
        pages = [first] + [get(f'{API}?rpp=1000&page={p}') for p in range(2, last + 1)]
        with open(listing + '.tmp', 'w') as f:
            for page in pages:
                for place in page['_embedded']['places']:
                    f.write(json.dumps(place, ensure_ascii=False) + '\n')
        os.replace(listing + '.tmp', listing)
    with open(listing) as f:
        rows = [json.loads(line) for line in f]
    ids = sorted({int(r['id']) for r in rows if r.get('heritage_authority_brief') == 'VHR'})
    print(f'{len(rows)} places listed, {len(ids)} on the VHR', file=sys.stderr)
    details = os.path.join(out, 'vhd-vhr-details.jsonl')
    if os.path.exists(details):
        return
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        got = list(pool.map(lambda i: get(f'{API}/{i}'), ids))
    with open(details + '.tmp', 'w') as f:
        for d in got:
            d.pop('_links', None)
            d.pop('_embedded', None)
            f.write(json.dumps(d, ensure_ascii=False) + '\n')
    os.replace(details + '.tmp', details)


if __name__ == '__main__':
    main(sys.argv[1])
