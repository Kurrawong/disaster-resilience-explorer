# Record one step derived from a sitrep as a prov:Activity in <sitrep>/inferred: its title, its order,
# the sitrep and study area it used, the query version or rule set version it ran (plan), and when it
# ran.
PREFIX prov: <http://www.w3.org/ns/prov#>
PREFIX dcterms: <http://purl.org/dc/terms/>
PREFIX study: <https://example.org/asgs/study/def#>
INSERT {
  GRAPH ?derived {
    ?step a prov:Activity, study:Step ;
      dcterms:title ?title ;
      study:order ?order ;
      prov:used ?sitrep, ?area, ?plan ;
      study:plan ?plan ;
      prov:startedAtTime ?started ;
      prov:endedAtTime ?ended .
  }
} WHERE {
  VALUES (?sitrep ?area ?step ?title ?order ?plan ?started ?ended) { (UNDEF UNDEF UNDEF UNDEF UNDEF UNDEF UNDEF UNDEF) }
  BIND (IRI(CONCAT(STR(?sitrep), "/inferred")) AS ?derived)
}
