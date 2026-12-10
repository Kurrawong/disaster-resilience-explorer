# Tool image for the Area Brief map files (asgs-stacks-tools:local): tippecanoe on top of the pattern
# tool image, which has DuckDB with the spatial extension and Python.
#   docker/build-image.sh stacks/docker/stacks-tools.Dockerfile asgs-stacks-tools:local stacks
# (run from pattern/; build asgs-pattern-tools:local first with just pattern::setup).
# The builder image; a Docker Hub mirror (mirror.gcr.io/library/rust:...) avoids its pull limit.
ARG RUST_IMAGE=rust:1.91-bookworm

FROM ${RUST_IMAGE} AS tippecanoe
RUN apt-get update && apt-get install -y --no-install-recommends build-essential git ca-certificates \
    libsqlite3-dev zlib1g-dev && rm -rf /var/lib/apt/lists/*
RUN git clone --depth 1 --branch 2.78.0 https://github.com/felt/tippecanoe /src
WORKDIR /src
RUN make -j"$(nproc)" && make install PREFIX=/opt/tippecanoe

FROM asgs-pattern-tools:local
USER root
RUN apt-get update && apt-get install -y --no-install-recommends libsqlite3-0 zlib1g && rm -rf /var/lib/apt/lists/*
COPY --from=tippecanoe /opt/tippecanoe/bin/ /usr/local/bin/
RUN tippecanoe --version 2>&1 | head -1
