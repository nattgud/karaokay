FROM node:22-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN node tools/build.mjs && cd dist && npm install --omit=dev --no-audit --no-fund

FROM node:22-alpine
WORKDIR /app
COPY --from=build --chown=node:node /src/dist ./
RUN mkdir /data /songs && chown node:node /data /songs
ENV NODE_ENV=production PORT=3200 DATA_DIR=/data
USER node
VOLUME /data
CMD ["node", "server/server.js"]
