#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const {
  buildBackupFileName,
  buildObjectKey,
  planRetention,
  resolveBackupConfig,
} = require('./backup-plan');
const { deleteObject, headObject, listObjectKeys, putObject } = require('./s3');

/**
 * Logická záloha celé databáze.
 *
 * Běží jako samostatná služba na Railway s nastaveným cronem - tedy jednou
 * spustí, odloží dump a skončí. Railway běh, který neskončí, považuje za
 * pořád aktivní a další naplánovaný běh přeskočí, takže je důležité, že se
 * tenhle skript vždycky dobere konce a vrátí návratový kód.
 *
 * Proč vůbec logická záloha, když Railway umí snapshoty svazku: snapshot žije
 * ve stejném projektu jako databáze. Když se smaže projekt nebo svazek, zmizí
 * s ním. Dump z `pg_dump` je naopak obyčejný soubor, který jde odnést kamkoli
 * a obnovit i do úplně jiného Postgresu - což je přesně to, co od zálohy
 * katalogu cest chci, protože ten se z kódu znovu nevyrobí.
 *
 * Ověřování je tady schválně zdlouhavé. Nejhorší možný stav není spadlá
 * záloha, ale záloha, která se tvářila, že se povedla, a přitom je prázdná.
 */

const REQUIRED_TABLES = ['catalog_routes', 'app_users', 'pending_catalog_submissions'];

async function main() {
  const startedAt = Date.now();
  const config = resolveBackupConfig(process.env);

  log(`cíl: ${config.directory}, prefix: ${config.prefix}, databáze: ${redactUrl(config.databaseUrl)}`);
  log(`odkládání mimo Railway: ${config.s3 ? `${config.s3.endpoint}/${config.s3.bucket}` : 'vypnuté'}`);

  await fs.promises.mkdir(config.directory, { recursive: true });

  const fileName = buildBackupFileName(config.prefix, new Date());
  const filePath = path.join(config.directory, fileName);
  const partialPath = `${filePath}.part`;

  // Dump se píše pod `.part` a přejmenuje se až po ověření. Kdyby běh spadl
  // v polovině, nezůstane ve složce soubor, který vypadá jako hotová záloha
  // a při obnově selže.
  await removeIfExists(partialPath);

  try {
    await runPgDump(config.databaseUrl, partialPath);
    const size = await verifyDump(partialPath, config.minBytes);
    await fs.promises.rename(partialPath, filePath);
    log(`záloha hotová: ${fileName} (${formatBytes(size)})`);

    if (config.s3) {
      await uploadBackup(config, fileName, filePath, size);
    }

    await pruneLocal(config);
    if (config.s3) {
      await pruneRemote(config);
    }

    await pingHeartbeat(config.heartbeatUrl);
    log(`hotovo za ${((Date.now() - startedAt) / 1000).toFixed(1)} s`);
  } catch (error) {
    await removeIfExists(partialPath);
    throw error;
  }
}

/**
 * `pg_dump` ve formátu `custom`.
 *
 * Formát `custom` je komprimovaný a `pg_restore` z něj umí obnovit i jednu
 * tabulku, což je u ruční opravy po nehodě k nezaplacení. `--no-owner`
 * a `--no-privileges` jsou tam proto, aby se dump dal obnovit do databáze
 * s jiným uživatelem - na Railway se po obnově jmenuje jinak než tady.
 */
function runPgDump(databaseUrl, targetPath) {
  return runCommand(
    'pg_dump',
    ['--format=custom', '--no-owner', '--no-privileges', '--file', targetPath, '--dbname', databaseUrl],
    'pg_dump'
  );
}

/**
 * Kontrola, že v souboru je opravdu záloha.
 *
 * Velikost sama nestačí: `pg_dump` umí vyrobit platný, ale prázdný dump
 * (třeba když se připojí ke špatné databázi). Proto se čte i obsah přes
 * `pg_restore --list` a hledají se v něm tabulky, bez kterých by obnova
 * nemela cenu.
 */
async function verifyDump(filePath, minBytes) {
  const stats = await fs.promises.stat(filePath);
  if (stats.size < minBytes) {
    throw new Error(`Dump má jen ${stats.size} B, čekal jsem aspoň ${minBytes} B. Beru to jako selhání.`);
  }

  const toc = await runCommand('pg_restore', ['--list', filePath], 'pg_restore --list');
  const missingTables = REQUIRED_TABLES.filter((table) => !toc.includes(table));
  if (missingTables.length > 0) {
    throw new Error(
      `V dumpu chybí tabulky ${missingTables.join(', ')}. Zálohuju jinou databázi, než si myslím.`
    );
  }

  return stats.size;
}

async function uploadBackup(config, fileName, filePath, size) {
  const key = buildObjectKey(config.s3.prefix, fileName);
  const { etag } = await putObject(config.s3, key, filePath);

  // Odpověď 200 od PUT říká jen "požadavek prošel". Jestli v kešně leží
  // soubor správné velikosti, se pozná až zpětným dotazem.
  const remote = await headObject(config.s3, key);
  if (remote.size !== size) {
    throw new Error(`Nahraný objekt ${key} má ${remote.size} B, soubor má ${size} B.`);
  }

  log(`odloženo mimo Railway: ${key} (etag ${etag || 'neznámý'})`);
}

async function pruneLocal(config) {
  const entries = await fs.promises.readdir(config.directory);
  const { keep, prune, ignored } = planRetention(entries, {
    now: new Date(),
    keepDays: config.keepDays,
    keepMin: config.keepMin,
  });

  for (const fileName of prune) {
    await fs.promises.unlink(path.join(config.directory, fileName));
  }

  log(
    `na svazku zůstává ${keep.length} záloh, smazáno ${prune.length}` +
      (ignored.length > 0 ? `, cizích souborů bez zásahu: ${ignored.length}` : '')
  );
}

async function pruneRemote(config) {
  const keys = await listObjectKeys(config.s3, config.s3.prefix);
  const byFileName = new Map(keys.map((key) => [key.slice(key.lastIndexOf('/') + 1), key]));
  const { keep, prune } = planRetention(Array.from(byFileName.keys()), {
    now: new Date(),
    keepDays: config.keepDays,
    keepMin: config.keepMin,
  });

  for (const fileName of prune) {
    await deleteObject(config.s3, byFileName.get(fileName));
  }

  log(`v úložišti zůstává ${keep.length} záloh, smazáno ${prune.length}`);
}

/**
 * Pípnutí na hlídací službu (dead man's switch).
 *
 * Bez něj se o zastaveném zálohování nedozvím - spadlý běh je vidět, ale běh,
 * který se vůbec nespustil, vypadá úplně stejně jako klid. Nepovedené pípnutí
 * zálohu neruší, jen se zapíše.
 */
async function pingHeartbeat(url) {
  if (!url) {
    return;
  }

  try {
    const response = await fetch(url, { method: 'GET', signal: AbortSignal.timeout(10000) });
    log(`hlídací služba odpověděla ${response.status}`);
  } catch (error) {
    log(`hlídací službu se nepodařilo upozornit: ${error.message}`);
  }
}

function runCommand(command, args, label) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });

    child.on('error', (error) => {
      reject(
        error.code === 'ENOENT'
          ? new Error(`${label} není v image. Chybí balíček postgresql-client.`)
          : error
      );
    });

    child.on('close', (code) => {
      if (code === 0) {
        resolve(stdout);
        return;
      }
      // Hláška z pg_dump je to nejcennější, co z neúspěchu zbude - třeba
      // "server version 18; pg_dump version 17" napoví přesně, co opravit.
      reject(new Error(`${label} skončil kódem ${code}: ${redactUrl(stderr.trim()) || '(bez výstupu)'}`));
    });
  });
}

async function removeIfExists(filePath) {
  await fs.promises.rm(filePath, { force: true });
}

/** Adresa databáze obsahuje heslo, takže se do logu nesmí dostat celá. */
function redactUrl(value) {
  return String(value || '').replace(/(postgres(?:ql)?:\/\/[^:@\s]+):[^@\s]*@/gi, '$1:***@');
}

function formatBytes(bytes) {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} kB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function log(message) {
  console.log(`[backup] ${message}`);
}

main().catch((error) => {
  console.error(`[backup] záloha SELHALA: ${error.message}`);
  process.exitCode = 1;
});
