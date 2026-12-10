# Remove the workbook steps and their results from a study area's graph, so the steps can run again.
# The area and its SA1 shares stay.
PREFIX prov: <http://www.w3.org/ns/prov#>
PREFIX study: <https://example.org/asgs/study/def#>
DELETE { GRAPH ?area { ?s ?p ?o } }
WHERE {
  VALUES ?area { UNDEF }
  GRAPH ?area {
    { ?s a study:Step } UNION { ?s a study:Result }
    ?s ?p ?o .
  }
}
