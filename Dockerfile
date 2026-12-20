FROM oven/bun:1.3.14 AS base

WORKDIR /app

FROM base AS prebuilt

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3000

COPY .output ./.output
COPY package.json ./package.json

EXPOSE 3000

CMD ["bun", ".output/server/index.mjs"]

FROM base AS build

ENV HUSKY=0

COPY package.json bun.lock ./

RUN --mount=type=cache,target=/root/.bun/install/cache \
    bun install --frozen-lockfile

COPY . .

ARG VITE_CONVEX_URL
ENV VITE_CONVEX_URL=${VITE_CONVEX_URL}
ARG VITE_CONVEX_SITE_URL
ENV VITE_CONVEX_SITE_URL=${VITE_CONVEX_SITE_URL}

RUN bun run build

FROM base AS runtime

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3000

COPY --from=build /app/.output ./.output
COPY --from=build /app/package.json ./package.json

EXPOSE 3000

CMD ["bun", ".output/server/index.mjs"]
