const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createId,
  createOpaqueToken,
  createPasswordHash,
  hashSessionToken,
  verifyPasswordHash,
} = require('../auth-crypto');

/**
 * Hesla a tokeny.
 *
 * Tohle je jediné místo, kde se v projektu ověřuje heslo. Chyba tady neznamená
 * rozbitou obrazovku, ale cizí přístup k účtu - a navíc se nijak neprojeví,
 * dokud ji někdo nezneužije. Testy proto drží i věci, které se "nemohou
 * stát": prázdné heslo, poškozený hash, hash v cizím formátu.
 */

test('správné heslo projde, špatné ne', () => {
  const hash = createPasswordHash('Skalni-Lezec-2026');

  assert.equal(verifyPasswordHash('Skalni-Lezec-2026', hash), true);
  assert.equal(verifyPasswordHash('skalni-lezec-2026', hash), false, 'velikost písmen rozhoduje');
  assert.equal(verifyPasswordHash('Skalni-Lezec-2025', hash), false);
});

test('hash má tvar scrypt:sůl:klíč a sůl je pokaždé jiná', () => {
  const first = createPasswordHash('stejne-heslo');
  const second = createPasswordHash('stejne-heslo');

  assert.notEqual(first, second, 'dvakrát stejné heslo nesmí dát stejný hash');
  for (const hash of [first, second]) {
    const parts = hash.split(':');
    assert.equal(parts.length, 3);
    assert.equal(parts[0], 'scrypt');
    assert.equal(parts[1].length, 32, 'sůl je 16 bajtů v hexu');
    assert.equal(parts[2].length, 128, 'klíč je 64 bajtů v hexu');
  }

  // Sůl je k ničemu, když se s ní hash neověří.
  assert.equal(verifyPasswordHash('stejne-heslo', first), true);
  assert.equal(verifyPasswordHash('stejne-heslo', second), true);
});

test('okolní mezery v hesle se zahazují', () => {
  // Mobilní klávesnice ráda přidá mezeru. Hash se ukládá z osekaného hesla,
  // takže se s osekaným musí i ověřovat - jinak by se uživatel nepřihlásil
  // heslem, kterým si účet založil.
  const hash = createPasswordHash('  heslo  ');
  assert.equal(verifyPasswordHash('heslo', hash), true);
  assert.equal(verifyPasswordHash(' heslo ', hash), true);
});

test('prázdné heslo se odmítne, ne zahashuje', () => {
  for (const value of ['', '   ', null, undefined, 123, {}]) {
    assert.throws(() => createPasswordHash(value), /non-empty string/);
    assert.throws(() => verifyPasswordHash(value, 'scrypt:aa:bb'), /non-empty string/);
  }
});

test('poškozený nebo cizí hash neprojde a nespadne', () => {
  const brokenHashes = [
    '',
    'scrypt:',
    'scrypt:sol',
    'scrypt::',
    'scrypt:sol:nenihex',
    'bcrypt:sol:klic',
    '$2b$10$abcdefghijklmnopqrstuv',
    null,
    undefined,
    42,
  ];

  for (const hash of brokenHashes) {
    assert.equal(verifyPasswordHash('heslo', hash), false, `hash ${String(hash)} nesmí projít`);
  }
});

test('hash kratší i delší než čekáme skončí na false, ne na výjimce', () => {
  // `timingSafeEqual` vyhodí, když se délky nerovnají. Kontrola délky před ním
  // je to, co drží tenhle test zelený.
  assert.equal(verifyPasswordHash('heslo', 'scrypt:sol:aabb'), false);
  assert.equal(verifyPasswordHash('heslo', `scrypt:sol:${'ab'.repeat(200)}`), false);
});

test('tokeny jsou náhodné a bezpečné do URL', () => {
  const tokens = new Set();
  for (let index = 0; index < 50; index += 1) {
    const token = createOpaqueToken();
    assert.match(token, /^[A-Za-z0-9_-]+$/, 'base64url nesmí obsahovat + / =');
    assert.ok(token.length >= 40, 'token má 32 bajtů entropie');
    tokens.add(token);
  }
  assert.equal(tokens.size, 50, 'žádné dva tokeny se nesmí sejít');
});

test('hash tokenu je stabilní sha256 a nevrací sám token', () => {
  const token = createOpaqueToken();
  const hash = hashSessionToken(token);

  assert.equal(hash, hashSessionToken(token), 'stejný token dá stejný hash');
  assert.equal(hash.length, 64);
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.notEqual(hash, token);
  assert.notEqual(hashSessionToken(token), hashSessionToken(`${token}x`));
});

test('hash tokenu nespadne na chybějící hodnotě', () => {
  // Do databáze se při odhlášení posílá hash i tehdy, když hlavička chybí.
  // Prázdná hodnota má dát hash prázdného řetězce, ne výjimku.
  const emptyHash = hashSessionToken('');
  assert.equal(hashSessionToken(null), emptyHash);
  assert.equal(hashSessionToken(undefined), emptyHash);
});

test('createId vrací prefix a UUID', () => {
  const id = createId('sess');
  assert.match(id, /^sess-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  assert.notEqual(createId('sess'), createId('sess'));
});
