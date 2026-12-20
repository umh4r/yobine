FROM node:26.15.1-bookworm-slim AS base
WORKDIR /app
RUN mkdir -p /app/models /app/output && chown node:node /app /app/models /app/output
USER node
COPY --chown=node:node package.json package-lock.json LICENSE ./

FROM base AS check
RUN npm ci --no-audit --no-fund
COPY --chown=node:node tsconfig.json .oxlintrc.json characters.json ./
COPY --chown=node:node src/ src/
COPY --chown=node:node test/ test/
CMD ["npm", "run", "check"]

FROM base AS runtime
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY --chown=node:node characters.json ./
COPY --chown=node:node src/ src/
CMD ["node", "src/bot.ts"]
