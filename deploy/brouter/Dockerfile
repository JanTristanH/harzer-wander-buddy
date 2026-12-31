# Private route calculation for the CAP backend, see README.md. The legacy Cloud Build builder
# has no BuildKit, so this file does without its syntax.
FROM debian:12-slim AS files
ARG BROUTER_VERSION=1.7.11
ARG BROUTER_SHA256=d90c0849020d93bec4e0c194f5904b65b768db7a1af72cac3390d9cde7b2693e
# 5 x 5 degrees each: the Harz and the way there from Kassel, Hannover, Berlin or Leipzig.
ARG SEGMENTS="E5_N50 E10_N50"
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl patch unzip \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /download
RUN curl -fsSL --retry 2 -o brouter.zip \
      "https://github.com/abrensch/brouter/releases/download/v${BROUTER_VERSION}/brouter-${BROUTER_VERSION}.zip" \
    && echo "${BROUTER_SHA256}  brouter.zip" | sha256sum -c - \
    && unzip -q brouter.zip \
    && mkdir -p /app/profiles /app/custom /app/segments \
    && cp "brouter-${BROUTER_VERSION}/brouter-${BROUTER_VERSION}-all.jar" /app/brouter.jar \
    && cd "brouter-${BROUTER_VERSION}/profiles2" \
    && cp hiking-mountain.brf car-fast.brf lookups.dat /app/profiles/
# Adds the option use_restricted, see README.md.
COPY car-fast.patch ./
RUN patch /app/profiles/car-fast.brf car-fast.patch
# Map data has no versions: every build takes the current files and notes their date.
RUN for segment in $SEGMENTS; do \
      curl -fsSL --retry 2 -R -o "/app/segments/$segment.rd5" \
        "https://brouter.de/brouter/segments4/$segment.rd5" || exit 1; \
    done \
    && cd /app/segments && ls -l --time-style=long-iso *.rd5 && sha256sum *.rd5

FROM gcr.io/distroless/java21-debian12:nonroot
WORKDIR /app
COPY --from=files /app ./
EXPOSE 8080
# POST keeps positions out of the request logs of Cloud Run and BRouter.
# BRouter stops its oldest request when all 16 threads are busy, so Cloud Run sends at most 8 (README.md).
ENTRYPOINT ["java", "-Xms96m", "-Xmx256m", "-XX:+UseSerialGC", "-XX:TieredStopAtLevel=1", "-Xshare:auto", \
  "-DusePOSTRequests=true", "-DmaxRequestLength=2000", "-DmaxRunningTime=10", "-DuseRFCMimeType=false", \
  "-cp", "brouter.jar", "btools.server.RouteServer", "segments", "profiles", "custom", "8080", "16"]
