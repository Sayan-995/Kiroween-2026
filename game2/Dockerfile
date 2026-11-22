# The match server image. Build from the repository root, because game2 links the SyncEngine packages in ../packages:
#   docker build -f game2/Dockerfile -t sayan1234abdx/game2-match-server:<tag> .

FROM node:24.15.0-bookworm-slim AS build
RUN corepack enable && corepack prepare pnpm@12.18.0 --activate
WORKDIR /app

# SyncEngine packages: install everything, build the ones the server imports, then keep production dependencies only.
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages ./packages
RUN pnpm install --frozen-lockfile --filter "./packages/**" \
 && pnpm exec tsc -b packages/contracts packages/canonical packages/transport packages/store packages/rooms packages/gateway \
 && pnpm install --frozen-lockfile --prod --filter "./packages/**"

# game2: the same steps for the match server and the libraries it depends on.
WORKDIR /app/game2
COPY game2/package.json game2/pnpm-workspace.yaml game2/pnpm-lock.yaml game2/tsconfig.base.json ./
COPY game2/config ./config
COPY game2/packages ./packages
RUN pnpm install --frozen-lockfile --filter "@game2/match-server..." \
 && pnpm --filter "@game2/match-server..." build \
 && pnpm install --frozen-lockfile --prod --filter "@game2/match-server..."

FROM node:24.15.0-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages ./packages
WORKDIR /app/game2
COPY --from=build /app/game2/package.json ./package.json
COPY --from=build /app/game2/node_modules ./node_modules
COPY --from=build /app/game2/config ./config
COPY --from=build /app/game2/packages/contracts ./packages/contracts
COPY --from=build /app/game2/packages/match-app ./packages/match-app
COPY --from=build /app/game2/packages/match-server ./packages/match-server
WORKDIR /app/game2/packages/match-server
USER node
EXPOSE 8787
CMD ["node", "dist/main.js"]
