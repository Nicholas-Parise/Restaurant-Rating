FROM traefik:v3.0

COPY traefik.yml /etc/traefik/traefik.yml
COPY api-ratelimit.yaml /etc/traefik/dynamic/api-ratelimit.yaml

ARG DOCKER_GID=111
RUN addgroup -g $DOCKER_GID docker \
    && adduser -S -G docker traefik

USER traefik