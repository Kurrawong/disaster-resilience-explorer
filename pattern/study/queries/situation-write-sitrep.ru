# Write a sitrep of a study area (decision dr-sitrep-named-graphs): the named graph sitrep, typed
# situation:Sitrep, with its time, the study area, the travel scenario it names and a note, both
# optional. With from, an earlier sitrep of the area, its centres are copied with their name, point
# and capacity, and without their headcounts, which each sitrep observes anew.
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX prov: <http://www.w3.org/ns/prov#>
PREFIX dcterms: <http://purl.org/dc/terms/>
PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX situation: <https://example.org/asgs/situation/def#>
INSERT {
  GRAPH ?sitrep {
    ?sitrep a situation:Sitrep, prov:Entity ;
      prov:generatedAtTime ?at ;
      situation:forStudy ?area ;
      situation:scenario ?scenario ;
      rdfs:comment ?note .
    ?centre a situation:Centre ;
      dcterms:title ?name ;
      geo:hasGeometry ?geometry ;
      situation:capacity ?capacity .
    ?geometry a geo:Geometry ;
      geo:asWKT ?wkt .
  }
} WHERE {
  VALUES (?area ?sitrep ?at ?scenario ?note ?from) { (UNDEF UNDEF UNDEF UNDEF UNDEF UNDEF) }
  OPTIONAL {
    GRAPH ?from {
      ?centre a situation:Centre ;
        dcterms:title ?name ;
        geo:hasGeometry ?geometry .
      ?geometry geo:asWKT ?wkt .
      OPTIONAL { ?centre situation:capacity ?capacity }
    }
    FILTER (BOUND(?from))
  }
}
