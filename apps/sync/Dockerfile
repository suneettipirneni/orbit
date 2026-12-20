FROM rust:bookworm AS build
WORKDIR /build/apps/sync
COPY packages/sync-engine /build/packages/sync-engine
COPY Cargo.toml Cargo.lock /build/
COPY packages/sync-client/sqlite /build/packages/sync-client/sqlite
COPY apps/sync/Cargo.toml ./
COPY apps/sync/src ./src
RUN cargo build --locked --release

FROM debian:bookworm-slim
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
COPY --from=build /build/target/release/orbit-sync /usr/local/bin/orbit-sync
ENV ORBIT_BIND=0.0.0.0:4181
USER 65532:65532
EXPOSE 4181
ENTRYPOINT ["/usr/local/bin/orbit-sync"]
CMD ["/data"]
