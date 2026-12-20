FROM node:22-alpine@sha256:fe4f6d74e20370acb04ad889077d14d0f64a9c8ea6a42bc60cddf1e844699914
# The runtime never needs npm or corepack: dropping them removes the base image's bundled npm dependencies from the attack surface
# (and from the Trivy scan, which fails on fixable HIGH findings).
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
# The build action passes the date of the day; the default serves a build with an older pin of the action.
ARG SECURITY_REFRESH=2026-12-20
RUN apk upgrade --no-cache
WORKDIR /app
COPY server.mjs .
USER node
EXPOSE 3000
CMD ["node", "server.mjs"]
