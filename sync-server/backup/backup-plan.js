/**
 * Rozhodování o zálohách, oddělené od samotného zálohování.
 *
 * Všechno, co tady je, je čistá funkce bez databáze, disku a sítě - právě
 * proto, aby se to dalo otestovat. Mazání starých záloh je totiž ta část,
 * která když se zkazí, nezpůsobí hlášku, ale ztrátu dat: skript se zdánlivě
 * povede a tiše odmaže i to, co mělo zůstat.
 */

const DEFAULT_PREFIX = 'openclimb';
const DEFAULT_KEEP_DAYS = 14;
const DEFAULT_KEEP_MIN = 7;
const DEFAULT_MIN_BYTES = 4096;
const FILE_EXTENSION = '.dump';
const NAME_PATTERN = /^(.+)-(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z\.dump$/;

/**
 * Jméno souboru zálohy.
 *
 * Čas je v ISO bez dvojteček a bez pomlček: dvojtečka je v názvu souboru
 * problém na Windows a v URL klíči v S3, pomlčky by se pletly s oddělovačem
 * před časem. Řadí se tím abecedně i chronologicky zároveň, což se hodí při
 * výpisu adresáře i v konzoli úložiště.
 */
function buildBackupFileName(prefix, timestamp) {
  const normalizedPrefix = normalizePrefix(prefix);
  const iso = new Date(timestamp).toISOString();
  const compact = iso.slice(0, 19).replace(/[-:]/g, '');
  return `${normalizedPrefix}-${compact}Z${FILE_EXTENSION}`;
}

/** Čas ze jména souboru, nebo `null`, když to jméno zálohy není. */
function parseBackupFileName(fileName) {
  const match = NAME_PATTERN.exec(String(fileName || ''));
  if (!match) {
    return null;
  }

  const [, prefix, year, month, day, hour, minute, second] = match;
  const createdAt = new Date(
    Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second))
  );

  // `Date.UTC` přeteče místo chyby: z 32. ledna udělá 1. února. Zpětná
  // kontrola odhalí jméno, které sice vypadá jako datum, ale datum není.
  if (createdAt.toISOString().slice(0, 19).replace(/[-:]/g, '') !== `${year}${month}${day}T${hour}${minute}${second}`) {
    return null;
  }

  return { prefix, createdAt };
}

/**
 * Které zálohy nechat a které smazat.
 *
 * Dvě pojistky, obě schválně:
 *
 * - `keepMin` nejnovějších záloh zůstane vždy, bez ohledu na věk. Kdyby se
 *   zálohování na měsíc zastavilo, nesmí první úspěšný běh po návratu smazat
 *   to poslední, co z databáze zbylo.
 * - Soubor, jehož jméno neumíme přečíst, se nemaže. Ve složce i v kešce
 *   můžou ležet cizí soubory a skript není oprávněný rozhodovat o nich.
 */
function planRetention(fileNames, { now, keepDays = DEFAULT_KEEP_DAYS, keepMin = DEFAULT_KEEP_MIN } = {}) {
  const nowMs = new Date(now).getTime();
  const normalizedKeepMin = Math.max(Number(keepMin) || 0, 0);
  const normalizedKeepDays = Math.max(Number(keepDays) || 0, 0);
  const maxAgeMs = normalizedKeepDays * 24 * 60 * 60 * 1000;

  const recognized = [];
  const ignored = [];

  for (const fileName of fileNames) {
    const parsed = parseBackupFileName(fileName);
    if (parsed) {
      recognized.push({ fileName, createdAt: parsed.createdAt });
    } else {
      ignored.push(fileName);
    }
  }

  recognized.sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime());

  const keep = [];
  const prune = [];

  recognized.forEach((entry, index) => {
    const withinKeepMin = index < normalizedKeepMin;
    const withinKeepDays = normalizedKeepDays > 0 && nowMs - entry.createdAt.getTime() <= maxAgeMs;

    if (withinKeepMin || withinKeepDays) {
      keep.push(entry.fileName);
    } else {
      prune.push(entry.fileName);
    }
  });

  return { keep, prune, ignored };
}

/**
 * Nastavení z proměnných prostředí.
 *
 * Vyhazuje, když chybí připojení k databázi - záloha bez databáze není chyba
 * k přežití, ale důvod skončit nenulovým kódem, aby to Railway ukázal jako
 * spadlý běh. Odkládání do S3 je naopak dobrovolné: buď je nastavené celé,
 * nebo vůbec. Polovičaté nastavení (kešna bez klíče) je překlep, ne volba,
 * takže se taky hlásí.
 */
function resolveBackupConfig(env = process.env) {
  const databaseUrl =
    firstNonEmpty(env.BACKUP_DATABASE_URL, env.DATABASE_URL, env.SYNC_DATABASE_URL) || null;
  if (!databaseUrl) {
    throw new Error(
      'Chybí adresa databáze. Nastav BACKUP_DATABASE_URL (nebo DATABASE_URL) na službu s Postgresem.'
    );
  }

  const directory = firstNonEmpty(env.BACKUP_DIR, env.RAILWAY_VOLUME_MOUNT_PATH) || '/backups';
  const s3 = resolveS3Config(env);

  return {
    databaseUrl,
    directory,
    prefix: normalizePrefix(env.BACKUP_PREFIX || DEFAULT_PREFIX),
    keepDays: toPositiveInteger(env.BACKUP_KEEP_DAYS, DEFAULT_KEEP_DAYS),
    keepMin: toPositiveInteger(env.BACKUP_KEEP_MIN, DEFAULT_KEEP_MIN),
    minBytes: toPositiveInteger(env.BACKUP_MIN_BYTES, DEFAULT_MIN_BYTES),
    heartbeatUrl: firstNonEmpty(env.BACKUP_HEARTBEAT_URL) || null,
    s3,
  };
}

function resolveS3Config(env) {
  const bucket = firstNonEmpty(env.BACKUP_S3_BUCKET);
  const endpoint = firstNonEmpty(env.BACKUP_S3_ENDPOINT);
  const accessKeyId = firstNonEmpty(env.BACKUP_S3_ACCESS_KEY_ID);
  const secretAccessKey = firstNonEmpty(env.BACKUP_S3_SECRET_ACCESS_KEY);
  const parts = { bucket, endpoint, accessKeyId, secretAccessKey };
  const filled = Object.entries(parts).filter(([, value]) => value);

  if (filled.length === 0) {
    return null;
  }

  if (filled.length < 4) {
    const missing = Object.entries(parts)
      .filter(([, value]) => !value)
      .map(([key]) => `BACKUP_S3_${toEnvSuffix(key)}`);
    throw new Error(`Odkládání mimo Railway je nastavené jen zpola, chybí: ${missing.join(', ')}.`);
  }

  return {
    bucket,
    endpoint: endpoint.replace(/\/+$/, ''),
    region: firstNonEmpty(env.BACKUP_S3_REGION) || 'auto',
    accessKeyId,
    secretAccessKey,
    prefix: normalizeKeyPrefix(env.BACKUP_S3_PREFIX),
  };
}

/** Klíč objektu v S3. Bez prefixu leží záloha v korenu kešny. */
function buildObjectKey(keyPrefix, fileName) {
  const normalized = normalizeKeyPrefix(keyPrefix);
  return normalized ? `${normalized}/${fileName}` : fileName;
}

function normalizeKeyPrefix(value) {
  return String(value || '')
    .trim()
    .replace(/^\/+|\/+$/g, '');
}

function normalizePrefix(value) {
  const normalized = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized || DEFAULT_PREFIX;
}

function firstNonEmpty(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }
  return '';
}

function toPositiveInteger(value, fallback) {
  const parsed = Number.parseInt(String(value ?? '').trim(), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function toEnvSuffix(key) {
  return key.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase();
}

module.exports = {
  DEFAULT_KEEP_DAYS,
  DEFAULT_KEEP_MIN,
  DEFAULT_MIN_BYTES,
  DEFAULT_PREFIX,
  buildBackupFileName,
  buildObjectKey,
  parseBackupFileName,
  planRetention,
  resolveBackupConfig,
};
