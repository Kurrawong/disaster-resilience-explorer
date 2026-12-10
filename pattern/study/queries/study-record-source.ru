# Record where a study area's polygon came from, such as a buffered cyclone track: the area
# prov:wasDerivedFrom the source entity. The source's own description goes into the area's graph
# beside it.
PREFIX prov: <http://www.w3.org/ns/prov#>
INSERT { GRAPH ?area { ?area prov:wasDerivedFrom ?source } }
WHERE {
  VALUES (?area ?source) { (UNDEF UNDEF) }
}
