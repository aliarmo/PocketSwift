FROM node:22-bookworm-slim AS node
# The WebAssembly SDK only loads in Swift 6.3 itself. The 6.3 tag moves to 6.3.x.
FROM swift:6.3.0-noble
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/npm
RUN ln -s /usr/local/lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
 && apt-get update && apt-get install -y --no-install-recommends gcc libc6-dev unzip curl libdigest-sha-perl \
 && rm -rf /var/lib/apt/lists/* && useradd -m preview && mkdir /app && chown preview /app
USER preview
WORKDIR /app
COPY --chown=preview package*.json setup.sh ./
COPY --chown=preview scripts/tools.sh scripts/
RUN npm ci && npm run setup
COPY --chown=preview . .
RUN npm run build
ENV HOST=0.0.0.0
EXPOSE 4173
CMD ["node","server.js"]
