# Record in a sitrep's derived graph (<sitrep>/inferred) the SA1s that its travel scenario cuts off (decision
# dr-isolation-from-mesh-block-travel-files): per SA1 a situation:NoRoute fact with the Mesh Blocks
# that have neither a hospital nor a road out within 360 minutes, their persons and that share of the
# SA1's persons, derived from the travel files and the query version given as source.
PREFIX prov: <http://www.w3.org/ns/prov#>
PREFIX situation: <https://example.org/asgs/situation/def#>
INSERT {
  GRAPH ?derived {
    ?fact a situation:NoRoute ;
      situation:region ?sa1 ;
      situation:meshBlocks ?meshBlocks ;
      situation:persons ?persons ;
      situation:share ?share ;
      prov:wasDerivedFrom ?source .
  }
} WHERE {
  VALUES ?sitrep { UNDEF }
  VALUES ?source { UNDEF }
  VALUES (?fact ?sa1 ?meshBlocks ?persons ?share) { (UNDEF UNDEF UNDEF UNDEF UNDEF) }
  BIND (IRI(CONCAT(STR(?sitrep), "/inferred")) AS ?derived)
}
