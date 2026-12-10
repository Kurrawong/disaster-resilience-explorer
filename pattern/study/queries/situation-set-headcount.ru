# Set a centre's headcount in a sitrep, replacing the one recorded there.
PREFIX situation: <https://example.org/asgs/situation/def#>
DELETE { GRAPH ?sitrep { ?centre situation:headcount ?old } }
INSERT { GRAPH ?sitrep { ?centre situation:headcount ?headcount } }
WHERE {
  VALUES (?sitrep ?centre ?headcount) { (UNDEF UNDEF UNDEF) }
  OPTIONAL { GRAPH ?sitrep { ?centre situation:headcount ?old } }
}
