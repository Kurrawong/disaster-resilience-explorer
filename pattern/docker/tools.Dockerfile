# Tool image for the pattern build (asgs-pattern-tools:local): the sqlib CLI, Esri sop at
# 800b247 (plain, and with the validator patch), Python with build/requirements.txt, Node 26.
# Context: pattern/. Named context `sqlib`: a sqlib checkout at b9608ea or later.
#   docker/build-image.sh docker/tools.Dockerfile asgs-pattern-tools:local . \
#     --build-context sqlib=../../sqlib --build-arg SQLIB_COMMIT=$(git -C ../../sqlib rev-parse HEAD)

FROM rust:1.91-bookworm AS sop
RUN apt-get update && apt-get install -y --no-install-recommends cmake sqlite3 && rm -rf /var/lib/apt/lists/*
RUN git clone https://github.com/Esri/spatially-optimized-parquet /src && git -C /src checkout -q 800b247
WORKDIR /src
RUN cargo build --release --locked && cp target/release/sop /sop-800b247
COPY build/sop-validate-hashset.patch /tmp/
RUN git apply /tmp/sop-validate-hashset.patch && cargo build --release --locked \
  && cp target/release/sop /sop-800b247-validate-hashset && git checkout -q -- . && git rev-parse HEAD > /COMMIT

FROM node:26-trixie-slim AS sqlib-build
RUN npm install --global pnpm@11.1.2
WORKDIR /opt/sqlib
COPY --from=sqlib . .
RUN pnpm install --frozen-lockfile && pnpm build

FROM node:26-trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 python3-venv pigz curl unzip git ca-certificates && rm -rf /var/lib/apt/lists/*
COPY build/requirements.txt /opt/requirements.txt
RUN python3 -m venv /opt/venv && /opt/venv/bin/pip install --no-cache-dir -q -r /opt/requirements.txt
COPY --from=sop /sop-800b247 /sop-800b247-validate-hashset /opt/tools/
COPY --from=sop /COMMIT /opt/tools/sop-src/COMMIT
COPY --from=sqlib-build /opt/sqlib /opt/sqlib
ARG SQLIB_COMMIT=unknown
RUN echo "$SQLIB_COMMIT" > /opt/sqlib/COMMIT
# DuckDB extensions for both DuckDB builds: Python (features.py, cells.py) and sqlib's Node one.
# They go in HOME=/opt/home, readable by the host user the recipes run as.
ENV HOME=/opt/home
RUN mkdir -p /opt/home \
  && /opt/venv/bin/python3 -c "import duckdb; duckdb.connect().execute('INSTALL spatial; INSTALL excel')" \
  && printf '%s' '{"sql":"INSTALL excel; INSTALL spatial; SELECT 1 AS x WHERE false","template":"CONSTRUCT { <urn:x> <urn:x> ?x } WHERE { VALUES (?x) { (UNDEF) } }","columns":[{"columnName":"x","termType":"literal"}]}' > /tmp/setup.json \
  && node /opt/sqlib/packages/cli/dist/cli.js etl run --job /tmp/setup.json --allow-extension-install --allow-http --out /dev/null \
  && chmod -R a+rwX /opt/home
# The repository is mounted from the host, owned by another user.
ENV PATH=/opt/venv/bin:$PATH SQLIB_COMMIT=$SQLIB_COMMIT \
    GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=safe.directory GIT_CONFIG_VALUE_0=*
