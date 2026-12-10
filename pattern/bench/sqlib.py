"""A small stdlib client for the KG plane's sqlib server (pattern/kg/compose.yaml, port 3035).

The benchmark's QLever queries live in their own library, `asgs-bench`, next to the published
`asgs-pattern` library whose Fuseki queries the benchmark runs unchanged. Queries run by id with
arguments, never with text.
"""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.parse
import urllib.request

BASE = os.environ.get("SQLIB_URL", "http://127.0.0.1:3035")
LIBRARY = "asgs-bench"
XSD = "http://www.w3.org/2001/XMLSchema#"


def iri(v: str) -> dict:
    return {"type": "uri", "value": v}


def lit(v, datatype: str | None = None) -> dict:
    t = {"type": "literal", "value": str(v)}
    if datatype:
        t["datatype"] = datatype
    elif isinstance(v, bool):
        pass
    elif isinstance(v, int):
        t["datatype"] = XSD + "integer"
    elif isinstance(v, float):
        t["datatype"] = XSD + "double"
    return t


def slot(variables: list[str], rows: list[list[dict | None]]) -> dict:
    """One argument slot as SPARQL Results JSON; None leaves that cell UNDEF."""
    return {"head": {"vars": variables},
            "results": {"bindings": [{v: t for v, t in zip(variables, r) if t is not None} for r in rows]}}


def q(value: str) -> str:
    return urllib.parse.quote(value, safe="")


class Sqlib:
    def __init__(self, base: str = BASE, timeout: float = 7200):
        self.base = base.rstrip("/")
        self.timeout = timeout
        self._library: str | None = None

    def request(self, method: str, path: str, body=None, params: dict | None = None, accept="application/json"):
        url = self.base + path + ("?" + urllib.parse.urlencode(params) if params else "")
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(url, data=data, method=method,
                                     headers={"Content-Type": "application/json", "Accept": accept})
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as r:
                raw = r.read()
                ctype = r.headers.get("content-type", "")
        except urllib.error.HTTPError as e:
            raise RuntimeError(f"{method} {path}: {e.code} {e.read()[:2000].decode(errors='replace')}") from None
        if not raw:
            return {}
        return json.loads(raw) if "json" in ctype else raw.decode()

    def get(self, path, params=None):
        return self.request("GET", path, params=params)

    def post(self, path, body=None):
        return self.request("POST", path, body)

    def put(self, path, body=None):
        return self.request("PUT", path, body)

    @property
    def library(self) -> str:
        if self._library is None:
            for lib in self.get("/libraries"):
                if lib["name"] == LIBRARY:
                    self._library = lib["id"]
                    break
            else:
                self._library = self.post("/libraries", {
                    "name": LIBRARY,
                    "description": "QLever against Fuseki on the ASGS pattern KG (pattern/bench in asgs-rdf): "
                                   "the QLever queries, argument sets and benchmark experiments."})["id"]
        return self._library

    def backends(self) -> dict[str, dict]:
        return {b["name"]: b for b in self.get("/backends")}

    def ensure_backend(self, name: str, endpoint: str, description: str) -> str:
        found = self.backends().get(name)
        body = {"name": name, "description": description, "backendType": "http",
                "endpoint": endpoint, "queryMethod": "post"}
        if found:
            if found.get("endpoint") != endpoint:
                self.put(f"/backends/{q(found['id'])}", body)
            return found["id"]
        return self.post("/backends", body)["id"]

    def queries(self) -> dict[str, dict]:
        listed = self.get("/queries", {"library": self.library})
        return {x["name"]: x for x in listed if self.library in (x.get("isPartOf") or [])}

    def current_text(self, query: dict) -> str | None:
        version = query.get("currentVersion")
        if not version:
            return None
        for v in self.get(f"/queries/{q(query['id'])}/versions"):
            if v["id"] == version:
                return v.get("queryString")
        return None

    def sync(self, texts: dict[str, tuple[str, str]]) -> list[str]:
        """Save {name: (text, description)} as queries of the library; return the names changed."""
        existing = self.queries()
        changed = []
        for name, (text, description) in sorted(texts.items()):
            query = existing.get(name)
            if query is None:
                query = self.post("/queries", {"name": name, "isPartOf": [self.library], "description": description})
            elif query.get("description") != description:
                self.put(f"/queries/{q(query['id'])}", {"description": description})
            if self.current_text(query) == text:
                continue
            self.post(f"/queries/{q(query['id'])}/versions",
                      {"queryVersion": {"queryString": text, "comment": "Synced from pattern/bench"}})
            changed.append(name)
        return changed

    def execute_as(self, target: str, backend: str, arguments=(), limits=None,
                   accept: str = "application/sparql-results+json"):
        body = {"targetId": target, "backendId": backend, "arguments": list(arguments)}
        if limits:
            body["limits"] = [{"name": k, "value": v} for k, v in limits.items()]
        return self.request("POST", "/execute", body, accept=accept)
