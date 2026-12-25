# syntax=docker/dockerfile:1.7
FROM node:24-alpine AS builder

RUN apk add --no-cache openssl && corepack enable && corepack prepare pnpm@latest --activate
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY prisma ./prisma
ENV DATABASE_URL=postgresql://postgres:postgrespassword@localhost:5432/splittel
RUN pnpm install --frozen-lockfile

COPY tsconfig.json ./
COPY src ./src
COPY web ./web
COPY scripts ./scripts
RUN pnpm run build && pnpm prune --prod

FROM node:24-alpine AS runner
RUN apk add --no-cache openssl dumb-init libstdc++
WORKDIR /app

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8080 \
    HTTPS_ENABLED=false \
    TRUST_PROXY=true \
    DATABASE_URL=postgresql://postgres:postgrespassword@localhost:5432/splittel \
    REDIS_URL=redis://localhost:6379

COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/prisma ./prisma
COPY connected-app-manifest.json ./

USER node
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/health || exit 1

ENTRYPOINT ["dumb-init", "--"]
CMD ["node", "dist/index.js"]

