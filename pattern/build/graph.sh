# Sourced by the release builds (build/build.sh, stats/build.sh, text/build.sh, text/places.sh,
# gnaf/build.sh) for the step that writes N-Quads. Needs GRAPH (the graph IRI base) and runs in the
# work directory, with the job outputs in out/rdf/.
#
#   graph NAME [FILE]   N-Triples from FILE, else stdin, as quads in the graph $GRAPH/NAME. With a
#                       FILE named out/rdf/<job>.nt, out/rdf/graph-files.txt records the pair.
#   graph_links         N-Triples, from graph-files.txt: each graph prov:wasDerivedFrom the file
#                       entity of each job output loaded into it (https://example.org/asgs/ed4/file/
#                       <job>.nt, as jobs/prov.sql names it), and each qb:DataSet that the output's
#                       observations name with qb:dataSet the same. In the prov graph, a named graph
#                       or a dataset then leads to the job run that wrote its file (gap 1 of the
#                       provenance panel in the Claude Doc "Area Brief demo: story and UI review").

graph() {
  if [[ -n ${2:-} ]]; then
    printf '%s %s\n' "$1" "$2" >> out/rdf/graph-files.txt
    sed "s#\\.\$#<$GRAPH/$1> .#" "$2"
  else
    sed "s#\\.\$#<$GRAPH/$1> .#"
  fi
}

# Start a new list; call before the first graph with a FILE.
graph_files_reset() { : > out/rdf/graph-files.txt; }

graph_links() {
  local name file job f
  local from="<http://www.w3.org/ns/prov#wasDerivedFrom>"
  local in="<http://purl.org/linked-data/cube#dataSet>"
  while read -r name file; do
    job=$(basename "$file" .nt)
    f="<https://example.org/asgs/ed4/file/$job.nt>"
    printf '<%s/%s> %s %s .\n' "$GRAPH" "$name" "$from" "$f"
    { grep -F " $in " "$file" || true; } | cut -d' ' -f3 | sort -u | sed "s|\$| $from $f .|"
  done < <(sort -u out/rdf/graph-files.txt)
}
