const test = require('node:test');
const assert = require('node:assert/strict');

const {
  FRIEND_CODE_ALPHABET,
  FRIEND_CODE_LENGTH,
  generateFriendCode,
  mapSharedAscent,
  mapSharedSession,
  normalizeFriendCode,
  orderFriendPair,
  readJsonBoolean,
} = require('../friends');

test('generateFriendCode vrací kód správné délky jen z povolené abecedy', () => {
  for (let index = 0; index < 200; index += 1) {
    const code = generateFriendCode();
    assert.equal(code.length, FRIEND_CODE_LENGTH);
    for (const character of code) {
      assert.ok(FRIEND_CODE_ALPHABET.includes(character), `nečekaný znak ${character}`);
    }
  }
});

test('abeceda kódu neobsahuje zaměnitelné znaky', () => {
  for (const character of ['0', 'O', '1', 'I', 'L']) {
    assert.equal(FRIEND_CODE_ALPHABET.includes(character), false);
  }
});

test('normalizeFriendCode přijme ruční zápis, pomlčku, malá písmena i text z QR', () => {
  assert.equal(normalizeFriendCode('ABCD-EFGH'), 'ABCDEFGH');
  assert.equal(normalizeFriendCode('  abcd efgh '), 'ABCDEFGH');
  assert.equal(normalizeFriendCode('cragindex:friend:ABCDEFGH'), 'ABCDEFGH');
  assert.equal(normalizeFriendCode('CragIndex:Friend:abcd-efgh'), 'ABCDEFGH');
});

test('normalizeFriendCode odmítne špatnou délku, cizí znaky a neřetězce', () => {
  assert.equal(normalizeFriendCode('ABCDEFG'), null);
  assert.equal(normalizeFriendCode('ABCDEFGHJ'), null);
  assert.equal(normalizeFriendCode('ABCDEFG0'), null);
  assert.equal(normalizeFriendCode("ABCD'--X"), null);
  assert.equal(normalizeFriendCode(''), null);
  assert.equal(normalizeFriendCode(null), null);
  assert.equal(normalizeFriendCode(12345678), null);
});

test('orderFriendPair dává stejné pořadí bez ohledu na to, kdo koho přidal', () => {
  assert.deepEqual(orderFriendPair('user-b', 'user-a'), ['user-a', 'user-b']);
  assert.deepEqual(orderFriendPair('user-a', 'user-b'), ['user-a', 'user-b']);
});

test('readJsonBoolean rozumí hodnotám ze SQLite i z JSONu', () => {
  assert.equal(readJsonBoolean(true), true);
  assert.equal(readJsonBoolean(1), true);
  assert.equal(readJsonBoolean('1'), true);
  assert.equal(readJsonBoolean(false), false);
  assert.equal(readJsonBoolean(0), false);
  assert.equal(readJsonBoolean(null), false);
  assert.equal(readJsonBoolean(undefined), false);
});

test('sdílená session ani výstup neobsahují poznámky', () => {
  const session = mapSharedSession(
    { name: 'Sobota', date: '2026-12-12', notes: 'soukromé', started_at: '2026-12-12T08:00:00Z', active: 1 },
    { name: 'Srbsko' }
  );
  assert.deepEqual(session, {
    name: 'Sobota',
    date: '2026-12-12',
    areaName: 'Srbsko',
    startedAt: '2026-12-12T08:00:00Z',
    endedAt: null,
    active: true,
  });

  const ascent = mapSharedAscent(
    'ascent-1',
    { style: 'flash', success: 1, notes: 'soukromé', date: '2026-12-12', category: 'trip' },
    { name: 'Hrana', grade: '6a', grade_system: 'French', type: 'sport', description: 'soukromé' }
  );
  assert.equal(JSON.stringify(ascent).includes('soukromé'), false);
  assert.equal(ascent.routeName, 'Hrana');
  assert.equal(ascent.success, true);
  assert.equal('notes' in ascent, false);
});

test('výstup bez dohledané cesty se vrátí s prázdným názvem, ne s chybou', () => {
  const ascent = mapSharedAscent('ascent-2', { style: 'redpoint', success: 0 }, null);
  assert.equal(ascent.routeName, '');
  assert.equal(ascent.grade, '');
  assert.equal(ascent.success, false);
});
