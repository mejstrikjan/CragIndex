const test = require('node:test');
const assert = require('node:assert/strict');

const {
  DEFAULT_KEEP_DAYS,
  DEFAULT_KEEP_MIN,
  buildBackupFileName,
  buildObjectKey,
  parseBackupFileName,
  planRetention,
  resolveBackupConfig,
} = require('../backup/backup-plan');

/**
 * Rozhodování o zálohách.
 *
 * Mazání starých záloh je jediná část zálohovacího skriptu, která sama data
 * ničí. Když se zkazí, nic se nerozsvítí - běh se povede, v logu bude
 * "smazáno 12" a problém se pozná teprve ve chvíli, kdy se bude obnovovat.
 * Proto se tady testuje i to, co "nemůže nastat": zastavené zálohování,
 * cizí soubory ve složce, přehozený systémový čas.
 */

const NOW = '2026-11-25T12:00:00.000Z';

/** Jméno zálohy vzniklé N dní před `NOW`. */
function nameDaysAgo(days, prefix = 'openclimb') {
  const timestamp = new Date(new Date(NOW).getTime() - days * 24 * 60 * 60 * 1000);
  return buildBackupFileName(prefix, timestamp);
}

test('jméno zálohy nese čas a dá se přečíst zpátky', () => {
  const fileName = buildBackupFileName('openclimb', '2026-11-25T02:17:00.000Z');

  assert.equal(fileName, 'openclimb-20261125T021700Z.dump');
  const parsed = parseBackupFileName(fileName);
  assert.equal(parsed.prefix, 'openclimb');
  assert.equal(parsed.createdAt.toISOString(), '2026-11-25T02:17:00.000Z');
});

test('jména se řadí abecedně i chronologicky zároveň', () => {
  // Díky tomu je výpis složky i konzole úložiště sám od sebe v pořadí.
  const names = [nameDaysAgo(0), nameDaysAgo(10), nameDaysAgo(3), nameDaysAgo(100)];
  const alphabetical = [...names].sort();
  const chronological = [...names].sort(
    (left, right) => parseBackupFileName(left).createdAt - parseBackupFileName(right).createdAt
  );

  assert.deepEqual(alphabetical, chronological);
});

test('prefix se osekává na bezpečné znaky', () => {
  assert.equal(buildBackupFileName('Open Climb / PROD', '2026-11-25T02:17:00Z'), 'open-climb-prod-20261125T021700Z.dump');
  assert.equal(buildBackupFileName('Hřensko', '2026-11-25T02:17:00Z'), 'h-ensko-20261125T021700Z.dump');
  assert.equal(buildBackupFileName('', '2026-11-25T02:17:00Z'), 'openclimb-20261125T021700Z.dump');
  assert.equal(buildBackupFileName('---', '2026-11-25T02:17:00Z'), 'openclimb-20261125T021700Z.dump');
});

test('co není jméno zálohy, to se nepřečte', () => {
  const notBackups = [
    'README.md',
    'openclimb.dump',
    'openclimb-20261125.dump',
    'openclimb-20261125T021700Z.sql',
    'openclimb-20261125T021700Z.dump.part',
    'openclimb-20261325T021700Z.dump',
    'openclimb-20261132T021700Z.dump',
    'openclimb-20261125T991700Z.dump',
    '',
    null,
    undefined,
  ];

  for (const value of notBackups) {
    assert.equal(parseBackupFileName(value), null, String(value));
  }
});

test('zálohy v rámci lhůty zůstávají, starší se mažou', () => {
  const fresh = [nameDaysAgo(0), nameDaysAgo(1), nameDaysAgo(5), nameDaysAgo(13)];
  const old = [nameDaysAgo(20), nameDaysAgo(60)];

  const plan = planRetention([...old, ...fresh], { now: NOW, keepDays: 14, keepMin: 2 });

  assert.deepEqual(plan.keep.sort(), fresh.sort());
  assert.deepEqual(plan.prune.sort(), old.sort());
});

test('nejnovější zálohy zůstanou, i kdyby byly dávno za lhůtou', () => {
  // Tohle je ta pojistka, na které záleží nejvíc: kdyby se zálohování na
  // dva měsíce zastavilo, první úspěšný běh po návratu nesmí smazat to
  // poslední, co z databáze zbylo.
  const ancient = [nameDaysAgo(90), nameDaysAgo(100), nameDaysAgo(110), nameDaysAgo(120)];

  const plan = planRetention(ancient, { now: NOW, keepDays: 14, keepMin: 3 });

  assert.deepEqual(plan.keep, [nameDaysAgo(90), nameDaysAgo(100), nameDaysAgo(110)]);
  assert.deepEqual(plan.prune, [nameDaysAgo(120)]);
});

test('jediná existující záloha se nesmaže nikdy', () => {
  const onlyOne = [nameDaysAgo(365)];

  assert.deepEqual(planRetention(onlyOne, { now: NOW, keepDays: 14, keepMin: 1 }).prune, []);
  assert.deepEqual(planRetention(onlyOne, { now: NOW, keepDays: 1, keepMin: 7 }).prune, []);
});

test('záloha s časem v budoucnosti se nemaže', () => {
  // Špatně nastavené hodiny na serveru nesmí vést k mazání. Budoucí čas je
  // "mladší než lhůta", takže projde jako nejnovější.
  const future = buildBackupFileName('openclimb', '2027-01-01T00:00:00Z');
  const plan = planRetention([future, nameDaysAgo(100)], { now: NOW, keepDays: 14, keepMin: 1 });

  assert.ok(plan.keep.includes(future));
  assert.deepEqual(plan.prune, [nameDaysAgo(100)]);
});

test('cizí soubory se nechávají na pokoji', () => {
  // Ve složce i v kešně můžou ležet soubory, které skriptu nepatří. Mazat
  // je není jeho věc, i kdyby byly staré.
  const strangers = ['README.md', 'poznamky.txt', '.DS_Store', 'openclimb-20261125T021700Z.dump.part'];
  const plan = planRetention([...strangers, nameDaysAgo(100)], { now: NOW, keepDays: 1, keepMin: 0 });

  assert.deepEqual(plan.ignored.sort(), strangers.sort());
  assert.deepEqual(plan.prune, [nameDaysAgo(100)]);
});

test('zálohy s jiným prefixem se berou jako zálohy taky', () => {
  // Po přejmenování prefixu (třeba z `openclimb` na `cragindex`) se musí
  // uklízet i staré soubory, jinak by ve složce zůstaly navždy.
  const plan = planRetention([nameDaysAgo(100, 'cragindex'), nameDaysAgo(0)], {
    now: NOW,
    keepDays: 14,
    keepMin: 1,
  });

  assert.deepEqual(plan.keep, [nameDaysAgo(0)]);
  assert.deepEqual(plan.prune, [nameDaysAgo(100, 'cragindex')]);
});

test('prázdná složka nic nerozbije', () => {
  assert.deepEqual(planRetention([], { now: NOW }), { keep: [], prune: [], ignored: [] });
});

test('nulová lhůta nechá jen keepMin nejnovějších', () => {
  const names = [nameDaysAgo(0), nameDaysAgo(1), nameDaysAgo(2)];
  const plan = planRetention(names, { now: NOW, keepDays: 0, keepMin: 2 });

  assert.deepEqual(plan.keep, [nameDaysAgo(0), nameDaysAgo(1)]);
  assert.deepEqual(plan.prune, [nameDaysAgo(2)]);
});

test('klíč objektu respektuje prefix i jeho chybění', () => {
  assert.equal(buildObjectKey('zalohy', 'a.dump'), 'zalohy/a.dump');
  assert.equal(buildObjectKey('/zalohy/produkce/', 'a.dump'), 'zalohy/produkce/a.dump');
  assert.equal(buildObjectKey('', 'a.dump'), 'a.dump');
  assert.equal(buildObjectKey(undefined, 'a.dump'), 'a.dump');
});

test('nastavení bez databáze skončí chybou, ne tichým ničím', () => {
  assert.throws(() => resolveBackupConfig({}), /adresa databáze/i);
});

test('adresa databáze se bere i z DATABASE_URL od Railway', () => {
  const config = resolveBackupConfig({ DATABASE_URL: 'postgres://u:p@h:5432/d' });

  assert.equal(config.databaseUrl, 'postgres://u:p@h:5432/d');
  assert.equal(config.keepDays, DEFAULT_KEEP_DAYS);
  assert.equal(config.keepMin, DEFAULT_KEEP_MIN);
  assert.equal(config.s3, null);
});

test('BACKUP_DATABASE_URL má přednost před DATABASE_URL', () => {
  // Kdyby zálohovací služba měla připojenou víc než jednu databázi, musí jít
  // říct, kterou zálohovat.
  const config = resolveBackupConfig({
    DATABASE_URL: 'postgres://u:p@jina/d',
    BACKUP_DATABASE_URL: 'postgres://u:p@spravna/d',
  });

  assert.equal(config.databaseUrl, 'postgres://u:p@spravna/d');
});

test('složka se bere ze svazku Railway, když není nastavená ručně', () => {
  const fromVolume = resolveBackupConfig({
    DATABASE_URL: 'postgres://u:p@h/d',
    RAILWAY_VOLUME_MOUNT_PATH: '/data',
  });
  assert.equal(fromVolume.directory, '/data');

  const explicit = resolveBackupConfig({
    DATABASE_URL: 'postgres://u:p@h/d',
    RAILWAY_VOLUME_MOUNT_PATH: '/data',
    BACKUP_DIR: '/zalohy',
  });
  assert.equal(explicit.directory, '/zalohy');
});

test('nesmyslné hodnoty lhůt padnou na výchozí', () => {
  const config = resolveBackupConfig({
    DATABASE_URL: 'postgres://u:p@h/d',
    BACKUP_KEEP_DAYS: 'kdykoli',
    BACKUP_KEEP_MIN: '-5',
    BACKUP_MIN_BYTES: '0',
  });

  assert.equal(config.keepDays, DEFAULT_KEEP_DAYS);
  assert.equal(config.keepMin, DEFAULT_KEEP_MIN);
  assert.ok(config.minBytes > 0);
});

test('odkládání mimo Railway se zapne jen celé', () => {
  const full = resolveBackupConfig({
    DATABASE_URL: 'postgres://u:p@h/d',
    BACKUP_S3_BUCKET: 'openclimb-backup',
    BACKUP_S3_ENDPOINT: 'https://abc.r2.cloudflarestorage.com/',
    BACKUP_S3_ACCESS_KEY_ID: 'key',
    BACKUP_S3_SECRET_ACCESS_KEY: 'secret',
  });

  assert.equal(full.s3.bucket, 'openclimb-backup');
  assert.equal(full.s3.endpoint, 'https://abc.r2.cloudflarestorage.com', 'koncové lomítko se odřezává');
  assert.equal(full.s3.region, 'auto', 'R2 chce region auto');
});

test('polovičaté nastavení úložiště je chyba, ne tiché vypnutí', () => {
  // Překlep v názvu proměnné by jinak znamenal, že záloha zůstane jen na
  // svazku v tom samém projektu - a nikdo by se nic nedozvěděl.
  assert.throws(
    () =>
      resolveBackupConfig({
        DATABASE_URL: 'postgres://u:p@h/d',
        BACKUP_S3_BUCKET: 'openclimb-backup',
        BACKUP_S3_ENDPOINT: 'https://abc.r2.cloudflarestorage.com',
      }),
    /BACKUP_S3_ACCESS_KEY_ID.*BACKUP_S3_SECRET_ACCESS_KEY|BACKUP_S3_SECRET_ACCESS_KEY/
  );
});
