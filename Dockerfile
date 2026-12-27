# Built from this checkout, not installed from npm. The image is built on the
# same tag push that publishes to npm, so `bun install -g @refract-org/cli`
# raced the publish and got whatever npm already had — 0.5.7, which cannot
# start — and the image never contained the tagged code.
FROM oven/bun:1.4.5@sha256:3aa040e5445efa09d75bb428a64ba50db13e2b3ac9b6b0c7f145615f62b2ee18
ARG VERSION=dev
ARG REVISION=unknown
LABEL org.opencontainers.image.title="Refract CLI" \
	org.opencontainers.image.description="git log for public knowledge: deterministic revision-history observations" \
	org.opencontainers.image.source="https://github.com/zz-plant/refract" \
	org.opencontainers.image.version="${VERSION}" \
	org.opencontainers.image.revision="${REVISION}" \
	org.opencontainers.image.licenses="AGPL-3.0-only"
WORKDIR /opt/refract
COPY --chown=bun:bun . .
RUN chown bun:bun /opt/refract
USER bun
RUN bun install --frozen-lockfile && bun run build
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s \
	CMD ["bun", "/opt/refract/packages/cli/dist/src/cli.js", "--version"]
ENTRYPOINT ["bun", "/opt/refract/packages/cli/dist/src/cli.js"]
CMD ["analyze", "Bitcoin", "--depth", "brief"]
