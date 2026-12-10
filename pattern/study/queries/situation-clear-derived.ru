# Remove what was derived from a sitrep, the graph <sitrep>/inferred, so its catchments, estimates and
# rules can run again.
DELETE { GRAPH ?derived { ?s ?p ?o } }
WHERE {
  VALUES ?sitrep { UNDEF }
  BIND (IRI(CONCAT(STR(?sitrep), "/inferred")) AS ?derived)
  GRAPH ?derived { ?s ?p ?o }
}
