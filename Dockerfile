# Holiday World v2 — Self-Hosted Container Image
FROM node:22-bookworm-slim

WORKDIR /app

# Copy manifests first for layer caching
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Copy application source and cleared bundled assets
COPY server.js ./
COPY lib ./lib
COPY public ./public
COPY scripts ./scripts

# Persistent storage directories (mount separate Docker volumes for real vs demo data)
RUN mkdir -p /data /data-demo && chown -R node:node /app /data /data-demo

ENV NODE_ENV=production
ENV PORT=3000
ENV DEFAULT_DATA_DIR=/data
ENV DEMO_DATA_DIR=/data-demo
ENV DEMO_MODE=false

USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server.js"]
