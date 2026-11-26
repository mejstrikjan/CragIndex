# Zálohy databáze

Logická záloha celé databáze přes `pg_dump`. Běží jako samostatná služba na
Railway s nastaveným cronem: jednou se spustí, odloží dump a skončí.

```bash
# Místně, proti databázi z docker-compose
BACKUP_DATABASE_URL='postgres://climbapp:climbapp@127.0.0.1:5432/climbapp_sync' \
BACKUP_DIR=./tmp-zalohy \
node backup/backup.js
```

## Proč logická záloha, když Railway umí snapshoty svazku

Snapshot svazku žije ve stejném projektu jako databáze. Když se smaže projekt
nebo svazek, zmizí s ním — Railway to v dokumentaci píše sám. Dump z `pg_dump`
je proti tomu obyčejný soubor, který jde odnést kamkoli a obnovit do úplně
jiného Postgresu.

U téhle aplikace to má smysl kvůli jedné věci: veřejný katalog cest a návrhy
od přispěvatelů se z kódu znovu nevyrobí. Všechno ostatní na serveru se dá
nasadit znovu z gitu.

Snapshoty svazku v Railway jsou užitečné navíc, ne místo tohohle. Zapínají se
v dashboardu na službě s Postgresem, v záložce **Backups** (daily se drží
6 dní, weekly měsíc, monthly tři měsíce). Jestli je má tvůj tarif k dispozici,
je vidět tam.

## Nastavení služby na Railway

Zálohovací služba běží ze **stejné image jako server**, jen s jiným startovacím
příkazem — `postgresql-client` je proto součástí `sync-server/Dockerfile`. Není
potřeba druhý Dockerfile ani druhý build.

1. V projektu **New → GitHub Repo** a vybrat tenhle repozitář.
2. V nastavení služby:
   - **Root Directory**: `sync-server`
   - **Custom Start Command**: `node backup/backup.js`
   - **Cron Schedule**: například `17 2 * * *` (denně ve 2:17 UTC)
   - **Healthcheck Path**: smazat, jednorázová úloha žádný nemá
   - **Restart Policy**: `Never` — spadlou zálohu nemá smysl opakovat ve smyčce,
     chci ji vidět jako spadlý běh
3. Připojit svazek (**volume**) a nechat ho namontovat; cesta se do skriptu
   dostane sama přes `RAILWAY_VOLUME_MOUNT_PATH`.
4. Nastavit proměnné (viz níž). `DATABASE_URL` navázat odkazem na službu
   s Postgresem (`${{Postgres.DATABASE_URL}}`), aby dump šel po privátní síti
   a ne přes internet.

Co o cronu na Railway platí a je dobré vědět:

- Plán se počítá v **UTC**, ne v českém čase.
- Nejkratší rozestup mezi běhy je **5 minut**.
- Railway **nezabíjí** běžící nasazení. Když předchozí běh ještě běží, další
  naplánovaný se **přeskočí** — proto skript vždycky dojde do konce a vrátí
  návratový kód.
- Čas spuštění není zaručený na minutu.

> **Pozor na `railway.json`.** Config as Code je podle dokumentace Railway
> označený jako deprecated a existující soubory se přestanou číst
> **1. 12. 2026**. Cron proto nastav v dashboardu, ne v `railway.json` —
> v dashboardu to funguje bez ohledu na tuhle změnu. Stejná věc se týká
> `railway.json` v korenu repozitáře, který dnes nastavuje builder
> a healthcheck hlavní služby: po tom datu bude potřeba mít totéž
> v nastavení služby.

## Proměnné prostředí

| Proměnná | Výchozí | K čemu |
| --- | --- | --- |
| `BACKUP_DATABASE_URL` | `DATABASE_URL`, pak `SYNC_DATABASE_URL` | Co zálohovat. Bez toho skript skončí chybou. |
| `BACKUP_DIR` | `RAILWAY_VOLUME_MOUNT_PATH`, pak `/backups` | Kam ukládat. |
| `BACKUP_PREFIX` | `openclimb` | Začátek jména souboru. |
| `BACKUP_KEEP_DAYS` | `14` | Jak staré zálohy ještě nechat. |
| `BACKUP_KEEP_MIN` | `7` | Kolik nejnovějších nechat vždy, bez ohledu na věk. |
| `BACKUP_MIN_BYTES` | `4096` | Menší dump se bere jako selhání. |
| `BACKUP_HEARTBEAT_URL` | — | Adresa hlídací služby, na kterou se po úspěchu pípne. |
| `BACKUP_S3_BUCKET` | — | Kešna pro odkládání mimo Railway. |
| `BACKUP_S3_ENDPOINT` | — | Například `https://<account>.r2.cloudflarestorage.com`. |
| `BACKUP_S3_REGION` | `auto` | R2 chce `auto`, B2 svůj region. |
| `BACKUP_S3_ACCESS_KEY_ID` | — | |
| `BACKUP_S3_SECRET_ACCESS_KEY` | — | |
| `BACKUP_S3_PREFIX` | — | Podsložka v kešně. |

Čtyři `BACKUP_S3_*` (bucket, endpoint, klíč, tajný klíč) jdou jen všechny
pohromadě. Nastavit jen část je překlep, ne volba, a skript se v tom případě
zastaví — jinak by záloha tiše zůstala jen na svazku v tom samém projektu.

## Co skript dělá

1. Spustí `pg_dump --format=custom --no-owner --no-privileges` do souboru
   `<prefix>-<čas>Z.dump.part`.
2. Ověří dump: minimální velikost a `pg_restore --list`, ve kterém musí být
   tabulky `catalog_routes`, `app_users` a `pending_catalog_submissions`.
   Tohle je nejdůležitější krok celého skriptu — `pg_dump` umí vyrobit platný,
   ale prázdný dump (třeba když se připojí k jiné databázi), a taková záloha
   vypadá jako úspěch až do chvíle, kdy ji potřebuješ.
3. Přejmenuje `.part` na finální jméno. Nedokončený běh tedy nikdy nenechá
   soubor, který vypadá jako hotová záloha.
4. Je-li nastavené S3, nahraje soubor a **zpětně se zeptá na jeho velikost**.
   Odpověď `200` od `PUT` sama o sobě neříká, že v kešně něco leží.
5. Uklidí staré zálohy na svazku i v kešně. Soubor, jehož jméno nevypadá jako
   záloha, nechá na pokoji.
6. Je-li nastavená hlídací služba, pípne na ni.

Při jakémkoli selhání skončí nenulovým kódem a Railway běh ukáže jako spadlý.

## Jak poznám, že se zálohování zastavilo

Spadlý běh je v Railway vidět. Běh, který se **vůbec nespustil**, vypadá úplně
stejně jako klid — a to je ten případ, kdy člověk zjistí po půl roce, že
poslední záloha je z června.

Na to je `BACKUP_HEARTBEAT_URL`: po úspěšném běhu se na tu adresu pošle `GET`.
Služba na druhém konci (Healthchecks.io, Cronitor a podobné mají zdarma tarif
na pár kontrol) hlásí, když pípnutí nepřijde. Nepovedené pípnutí zálohu neruší,
jen se zapíše do logu.

## Obnova

Dump je ve formátu `custom`, takže se obnovuje `pg_restore`, ne `psql`.

**Celá databáze do čisté databáze** (tohle je nacvičený postup, viz níž):

```bash
createdb -O <uzivatel> obnova
pg_restore --no-owner --no-privileges --dbname 'postgres://.../obnova' openclimb-20261125T021700Z.dump
```

**Jedna tabulka** — třeba když se pokazí jen katalog a zbytek je v pořádku:

```bash
pg_restore --data-only --table catalog_routes \
  --dbname 'postgres://.../climbapp_sync' openclimb-20261125T021700Z.dump
```

**Co je v záloze, bez obnovy:**

```bash
pg_restore --list openclimb-20261125T021700Z.dump
```

Na Railway se obnova dělá do **nové** služby s Postgresem, ne přes tu běžící.
Když se ukáže, že je v pořádku, přepne se `DATABASE_URL` serveru na ni.
Obnovovat přes živou databázi znamená, že při nepovedené obnově není kam se
vrátit.

`--no-owner --no-privileges` je tam proto, že uživatel databáze se na Railway
po obnově jmenuje jinak než ten, pod kterým se zálohovalo. Bez toho by
`pg_restore` sypal chyby o neexistujících rolích.

### Záloha, kterou nikdo nezkusil obnovit, záloha není

Postup výš je vyzkoušený: dump z databáze z `docker-compose` (29 tabulek) se
obnovil do prázdné databáze a porovnal. Po obnově vyšlo stejně 29 tabulek,
95 indexů, 105 constraintů, 1 sekvence a stejné počty řádků ve
`catalog_routes`, `catalog_areas`, `app_users`, `admin_users`
i `schema_migrations`.

Stojí za to si to zopakovat po každé větší změně schématu — a určitě aspoň
jednou s dumpem, který opravdu přišel z produkce.

## Testy

```bash
npm test
```

Pokryté je rozhodování o zálohách (`backup/backup-plan.js`) a podpis požadavků
pro S3 (`backup/s3.js`). U podpisu nejsou očekávané hodnoty spočítané tímhle
kódem: vznikly nezávisle z `botocore`, referenční knihovny od AWS, nad stejnými
vstupy a zamrzlými hodinami. Chyba v podpisu se totiž neprojeví jako výjimka,
ale jako `403 SignatureDoesNotMatch` od úložiště — tedy až v provozu.
