FROM node:24-slim

WORKDIR /app

# Копируем только манифесты для установки зависимостей
COPY package.json package-lock.json ./
COPY server/package.json server/package.json
COPY client/package.json client/package.json

RUN npm ci

# Копируем исходный код сервера и клиента (data/ и reference/ исключены через .dockerignore)
COPY server ./server
COPY client ./client

RUN npm run build

# Временный каталог для SQLite на бесплатном Render Free (без платного диска)
RUN mkdir -p /tmp/cattle-data

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3001
ENV DATA_DIR=/tmp/cattle-data
ENV DB_PATH=/tmp/cattle-data/cattle_passport.db
ENV AUTO_SEED_DEMO=true

EXPOSE 3001

CMD ["node", "server/dist/index.js"]
