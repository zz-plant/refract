# Built from this checkout, not installed from npm. The image is built on the
# same tag push that publishes to npm, so `bun install -g @refract-org/cli`
# raced the publish and got whatever npm already had — 0.5.7, which cannot
# start — and the image never contained the tagged code.
FROM oven/bun:1.5.0@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8
ARG VERSION=dev
ARG REVISION=unknown
LABEL org.opencontainers.image.title="Refract CLI" \
	org.opencontainers.image.description="git log for public knowledge: deterministic revision-history observations" \
	org.opencontainers.image.source="https://github.com/zz-plant/refract" \
	org.opencontainers.image.version="${VERSION}" \
	org.opencontainers.image.revision="${REVISION}" \
	org.opencontainers.image.licenses="AGPL-3.0-only"
RUN apt-get update && apt-get upgrade -y && rm -rf /var/lib/apt/lists/*
WORKDIR /opt/refract
COPY --chown=bun:bun . .
RUN chown bun:bun /opt/refract
USER bun
RUN bun install --frozen-lockfile && bun run build \
	&& rm -rf node_modules /home/bun/.bun/install/cache \
	&& bun install --frozen-lockfile --production --ignore-scripts \
	&& bun scripts/link-workspaces.mjs \
	&& rm -rf /home/bun/.bun/install/cache
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s \
	CMD ["bun", "/opt/refract/packages/cli/dist/src/cli.js", "--version"]
ENTRYPOINT ["bun", "/opt/refract/packages/cli/dist/src/cli.js"]
CMD ["analyze", "Bitcoin", "--depth", "brief"]
