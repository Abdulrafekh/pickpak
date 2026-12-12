# PickPak engine: multi-stage build.
#   Stage 1 compiles with GCC and runs the unit tests (a failing test fails the build).
#   Stage 2 is a slim runtime image with just the binary.
# The dataset is NOT baked in here; mount it at /app/data/out (docker-compose does
# this), or see docs/deploy for the hosted variant that downloads it at build time.

FROM gcc:13 AS build
RUN apt-get update && apt-get install -y --no-install-recommends cmake && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY . .
RUN cmake -S . -B build -DCMAKE_BUILD_TYPE=Release && cmake --build build -j"$(nproc)" \
 && ./build/pickpak-tests

FROM debian:bookworm-slim
WORKDIR /app
COPY --from=build /src/build/pickpak-engine /app/pickpak-engine
ENV DATA_DIR=/app/data/out DATASET=pk-major LAB_DATASET=pk-cities HOST=0.0.0.0 PORT=8080 CORS_ORIGIN=*
EXPOSE 8080
CMD ["/app/pickpak-engine"]
