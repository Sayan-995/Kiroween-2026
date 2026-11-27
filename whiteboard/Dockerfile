# Production Dockerfile for the Whiteboard SyncEngine Server
# Build from repository root:
#   docker build -f whiteboard/Dockerfile -t whiteboard-sync-server:1.0.0 .

FROM node:24.15.0-bookworm-slim AS build
RUN corepack enable && corepack prepare pnpm@12.18.0 --activate
WORKDIR /app

# 1. SyncEngine packages: install dependencies and compile
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages ./packages
RUN pnpm install --frozen-lockfile --filter "./packages/**" \
 && pnpm exec tsc -b packages/contracts packages/canonical packages/datatypes packages/transport packages/store packages/rooms packages/gateway packages/client packages/replay packages/verify packages/blame packages/engine packages/log \
 && pnpm install --frozen-lockfile --prod --filter "./packages/**"

# 2. Whiteboard server: install dependencies and build server artifacts
WORKDIR /app/whiteboard
COPY whiteboard/package.json whiteboard/tsconfig.json ./
COPY whiteboard/src ./src
COPY whiteboard/public ./public
RUN pnpm install --frozen-lockfile --filter "@syncengine/whiteboard..." \
 && pnpm --filter "@syncengine/whiteboard" build

# 3. Production minimal runtime
FROM node:24.15.0-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages ./packages

WORKDIR /app/whiteboard
COPY --from=build /app/whiteboard/package.json ./package.json
COPY --from=build /app/whiteboard/node_modules ./node_modules
COPY --from=build /app/whiteboard/dist ./dist

ENV HOST=0.0.0.0
ENV PORT=8080
EXPOSE 8080

USER node
CMD ["node", "dist/server/run.js"]
