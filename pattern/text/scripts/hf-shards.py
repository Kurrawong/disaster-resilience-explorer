"""List the English Parquet shards of wikimedia/structured-wikipedia at one dataset commit,
with each shard's size and LFS SHA-256, from the Hugging Face API. The list goes to raw in
place of the 37.2 GB of shards (dec-text-blob-two-containers).
Usage: python3 -I hf-shards.py <commit> <out.json>"""
import json
import sys
import urllib.request

rev, out = sys.argv[1:]
api = f'https://huggingface.co/api/datasets/wikimedia/structured-wikipedia/revision/{rev}?blobs=true'
with urllib.request.urlopen(urllib.request.Request(api, headers={'User-Agent': 'asgs-rdf-etl/1'})) as r:
    meta = json.load(r)
if meta['sha'] != rev:
    sys.exit(f'the API answered commit {meta["sha"]}, not {rev}')
base = f'https://huggingface.co/datasets/wikimedia/structured-wikipedia/resolve/{rev}/'
shards = [{'file': s['rfilename'], 'url': base + s['rfilename'], 'bytes': s['size'], 'sha256': s['lfs']['sha256']}
          for s in meta['siblings']
          if s['rfilename'].startswith('enwiki/data/') and s['rfilename'].endswith('.parquet')]
shards.sort(key=lambda s: int(s['file'].rsplit('_', 1)[1].split('.')[0]))
with open(out, 'w') as f:
    json.dump({'dataset': 'wikimedia/structured-wikipedia', 'commit': rev, 'lastModified': meta['lastModified'],
               'api': api, 'shards': shards}, f, indent=1)
print(f'{len(shards)} shards, {sum(s["bytes"] for s in shards) / 1e9:.1f} GB', file=sys.stderr)
