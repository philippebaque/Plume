# Stage 1 : Compilation Rust de plume-web (sans GTK/WebKit)
FROM rust:1-bookworm AS builder

WORKDIR /build

# Copie uniquement les manifests et sources nécessaires au serveur Web
COPY Cargo.toml ./
COPY crates/plume-core ./crates/plume-core
COPY crates/plume-web ./crates/plume-web

# Retire la cible desktop Tauri du workspace à la volée pour ce build conteneurisé
RUN sed -i '/apps\/desktop\/src-tauri/d' Cargo.toml \
    && cargo build --release -p plume-web

# Stage 2 : Image d'exécution minimale et sécurisée (non-root)
FROM debian:bookworm-slim AS runtime

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --system --gid 10001 plume \
    && useradd --system --uid 10001 --gid plume --home-dir /app --shell /usr/sbin/nologin plume

WORKDIR /app

COPY --from=builder /build/target/release/plume-web /usr/local/bin/plume-web
COPY --chown=plume:plume apps/desktop/ui /app/ui

ENV PLUME_HOST=0.0.0.0 \
    PLUME_PORT=8080 \
    PLUME_STATIC_DIR=/app/ui \
    PLUME_ALLOW_CUSTOM_LT_URL=0

USER plume
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
    CMD curl -fsS http://127.0.0.1:8080/health || exit 1

ENTRYPOINT ["/usr/local/bin/plume-web"]
