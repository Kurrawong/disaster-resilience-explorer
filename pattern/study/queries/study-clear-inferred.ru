# Remove what the rule sets inferred for a study area, the graph <area>/inferred, so the rules can
# run again.
DELETE { GRAPH ?inferred { ?s ?p ?o } }
WHERE {
  VALUES ?area { UNDEF }
  BIND (IRI(CONCAT(STR(?area), "/inferred")) AS ?inferred)
  GRAPH ?inferred { ?s ?p ?o }
}
