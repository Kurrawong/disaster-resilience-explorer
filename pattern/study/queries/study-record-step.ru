# Record one workbook step of a study area as a prov:Activity in the area's graph: its title, its
# order, the sqlib query version or job it ran (plan, with planHash for a job run from a file), and
# when it ran, and the graph it wrote when it wrote one of its own (output, such as the rule set's
# inferences in <area>/inferred). Runs on the page's Oxigraph store (decision dr-study-graph-in-browser).
PREFIX prov: <http://www.w3.org/ns/prov#>
PREFIX dcterms: <http://purl.org/dc/terms/>
PREFIX study: <https://example.org/asgs/study/def#>
INSERT {
  GRAPH ?area {
    ?step a prov:Activity, study:Step ;
      dcterms:title ?title ;
      study:order ?order ;
      prov:used ?area, ?plan ;
      study:plan ?plan ;
      study:planHash ?planHash ;
      prov:startedAtTime ?started ;
      prov:endedAtTime ?ended .
    ?output prov:wasGeneratedBy ?step .
  }
} WHERE {
  VALUES (?area ?step ?title ?order ?plan ?planHash ?started ?ended ?output) { (UNDEF UNDEF UNDEF UNDEF UNDEF UNDEF UNDEF UNDEF UNDEF) }
}
