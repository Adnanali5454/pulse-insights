FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Public settings are baked into the browser tracker and the client bundle at build time.
ARG NEXT_PUBLIC_SITE_URL=""
ARG NEXT_PUBLIC_TRACK_SITES=""
ARG NEXT_PUBLIC_INSIGHTS_TZ="UTC"
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL NEXT_PUBLIC_TRACK_SITES=$NEXT_PUBLIC_TRACK_SITES NEXT_PUBLIC_INSIGHTS_TZ=$NEXT_PUBLIC_INSIGHTS_TZ
RUN npm run build

FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
RUN addgroup -S app && adduser -S app -G app
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
# Heatmap page pictures (scripts/heatmap-shots.ts) are written here; mount a volume to keep them.
RUN mkdir -p /app/public/uploads && chown app:app /app/public/uploads
USER app
EXPOSE 3000
CMD ["node", "server.js"]
