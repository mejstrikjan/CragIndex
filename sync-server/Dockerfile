FROM node:24-bookworm-slim

# postgresql-client je tu kvuli zalohovaci sluzbe (backup/backup.js), ktera
# bezi ze stejne image jako server, jen s jinym startovacim prikazem. Server
# sam pg_dump nikdy nespousti.
#
# Verze klienta musi byt stejna nebo vyssi nez verze serveru, jinak pg_dump
# odmitne dumpovat. Proto se bere z repozitare PGDG, ne z Debianu, ktery nabizi
# jen starsi vetev. Zjisteni verze serveru: SELECT version();
ARG POSTGRES_CLIENT_VERSION=17
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl gnupg \
  && install -d /usr/share/postgresql-common/pgdg \
  && curl -fsSL -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc \
     https://www.postgresql.org/media/keys/ACCC4CF8.asc \
  && echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt bookworm-pgdg main" \
     > /etc/apt/sources.list.d/pgdg.list \
  && apt-get update \
  && apt-get install -y --no-install-recommends "postgresql-client-${POSTGRES_CLIENT_VERSION}" \
  && apt-get purge -y --auto-remove curl gnupg \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package.json
RUN npm install --omit=dev

COPY . .

ENV SYNC_SERVER_HOST=0.0.0.0
ENV SYNC_SERVER_PORT=4000

EXPOSE 4000

CMD ["node", "server.js"]
