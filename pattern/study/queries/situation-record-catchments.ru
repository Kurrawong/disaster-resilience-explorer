# Record the catchments of a sitrep's centres in <sitrep>/inferred (decision
# dr-centre-catchment-nearest): each study SA1 nearest a centre, the centre's catchment persons inside
# the area and the scale of its estimates (headcount over those persons).
PREFIX situation: <https://example.org/asgs/situation/def#>
INSERT {
  GRAPH ?derived {
    ?centre situation:catchment ?sa1 ;
      situation:catchmentPersons ?persons ;
      situation:scale ?scale .
  }
} WHERE {
  VALUES ?sitrep { UNDEF }
  VALUES (?centre ?sa1 ?persons ?scale) { (UNDEF UNDEF UNDEF UNDEF) }
  BIND (IRI(CONCAT(STR(?sitrep), "/inferred")) AS ?derived)
}
