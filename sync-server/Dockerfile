FROM node:24-bookworm-slim

WORKDIR /app

COPY package.json package.json
RUN npm install --omit=dev

COPY . .

ENV SYNC_SERVER_HOST=0.0.0.0
ENV SYNC_SERVER_PORT=4000

EXPOSE 4000

CMD ["node", "server.js"]
