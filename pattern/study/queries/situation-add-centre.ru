# Add an evacuation centre to a sitrep: its name, point (a geo:wktLiteral), capacity and headcount.
# The centre's IRI is under the study area, so later sitreps keep it.
PREFIX dcterms: <http://purl.org/dc/terms/>
PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX situation: <https://example.org/asgs/situation/def#>
INSERT {
  GRAPH ?sitrep {
    ?centre a situation:Centre ;
      dcterms:title ?name ;
      geo:hasGeometry ?geometry ;
      situation:capacity ?capacity ;
      situation:headcount ?headcount .
    ?geometry a geo:Geometry ;
      geo:asWKT ?wkt .
  }
} WHERE {
  VALUES (?sitrep ?centre ?name ?wkt ?capacity ?headcount) { (UNDEF UNDEF UNDEF UNDEF UNDEF UNDEF) }
  BIND (IRI(CONCAT(STR(?centre), "/geometry")) AS ?geometry)
}
