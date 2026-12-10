# Jena's xloader as three steps, run inside the Fuseki image by load.sh (LOADER=xloader). The
# image has the tdb2.xloader classes but not Jena's tdb2.xloader driver script.
#   sh /xload.sh <file>...      with THREADS (sort threads) set; work files in /data/xload-tmp
set -e
J="java -cp /fuseki/jena-fuseki-server.jar"; T=/data/xload-tmp; L=/data/DB
mkdir -p "$T"
# xloader runs sort with a buffer that is a share of the host's memory, which the container's memory
# limit (load.sh LOAD_LIMITS) does not shrink, so the kernel kills sort (exit 137). A sort earlier on
# PATH replaces the buffer size with SORT_BUFFER (default 1G per sort).
mkdir -p /tmp/xbin
cat > /tmp/xbin/sort <<'SORT'
#!/bin/sh
n=$#
while [ "$n" -gt 0 ]; do
  a=$1; shift; n=$((n - 1))
  case $a in
    --buffer-size=*|-S?*) ;;
    -S|--buffer-size) shift; n=$((n - 1)) ;;
    *) set -- "$@" "$a" ;;
  esac
done
exec /usr/bin/sort --buffer-size="${SORT_BUFFER:-1G}" "$@"
SORT
chmod +x /tmp/xbin/sort
export PATH=/tmp/xbin:$PATH
$J tdb2.xloader.CmdxBuildNodeTable --loc $L --tmpdir $T --threads "$THREADS" "$@"
$J tdb2.xloader.CmdxIngestData --loc $L --tmpdir $T --triples $T/triples.tmp --quads $T/quads.tmp "$@"
for i in SPO POS OSP GSPO GPOS GOSP SPOG POSG OSPG; do
  $J tdb2.xloader.CmdxBuildIndex --loc $L --tmpdir $T --threads "$THREADS" --index $i $T/triples.tmp $T/quads.tmp
done
rm -rf "$T"
