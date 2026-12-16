"""Write boxes.json: 28 map boxes in the ACT slice.

Four are the recorded session's own boxes (pattern/kg/measurements/qlever-bench-2026-12-15/sessions/
recorded.calls.json.gz) that lie at or around the ACT, its two state-sized boxes are moved to centre
on the ACT, and 22 have the sizes of the session's narrow boxes plus map zoom steps between them,
centred on ACT addresses picked with a fixed seed from QLever's view mv-address.
Usage: python3 boxes.py QLEVER_URL
"""
import json, random, sys, urllib.parse, urllib.request

Q = ('PREFIX view: <https://qlever.cs.uni-freiburg.de/materializedView/> SELECT ?lon ?lat WHERE { '
     'VALUES ?ste { <https://example.org/asgs/ed4/ste/8> } '
     'SERVICE view:mv-address { [ view:column-iri ?iri ; view:column-ste ?ste ; view:column-lon ?lon ; view:column-lat ?lat ] } } '
     'ORDER BY ?iri')
req = urllib.request.Request(sys.argv[1], data=urllib.parse.urlencode({"query": Q}).encode(),
                             headers={"Accept": "application/sparql-results+json"})
rows = json.load(urllib.request.urlopen(req, timeout=60))["results"]["bindings"]
pts = [(float(r["lon"]["value"]), float(r["lat"]["value"])) for r in rows]
rnd = random.Random(1)
boxes = [
    {"name": "session-tiny", "box": [149.0319, -35.399977, 149.0321, -35.399777]},
    {"name": "session-0.30", "box": [148.822517, -35.530883, 149.12559, -35.268872]},
    {"name": "session-0.54", "box": [148.59035, -35.76108, 149.12559, -35.15872]},
    {"name": "session-australia", "box": [107.017873, -44.5, 159.482127, -9.5]},
]
cx, cy = 149.1, -35.45
for name, w, h in (("session-9.9-moved", 9.946954, 6.234362), ("session-21.8-moved", 21.77501, 8.90986)):
    boxes.append({"name": name, "box": [round(cx - w / 2, 6), round(cy - h / 2, 6), round(cx + w / 2, 6), round(cy + h / 2, 6)]})
sizes = [(0.0002, 0.0002), (0.003, 0.002), (0.01, 0.007), (0.03, 0.02), (0.1, 0.07), (0.303, 0.262), (0.535, 0.602)]
for i in range(22):
    w, h = sizes[i % len(sizes)]
    x, y = rnd.choice(pts)
    boxes.append({"name": f"act-{i + 1:02d}-{w}", "box": [round(x - w / 2, 6), round(y - h / 2, 6), round(x + w / 2, 6), round(y + h / 2, 6)]})
json.dump(boxes, open("boxes.json", "w"), indent=1)
print(len(boxes), "boxes from", len(pts), "ACT addresses")
