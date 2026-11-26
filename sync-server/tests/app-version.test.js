const test = require('node:test');
const assert = require('node:assert/strict');

const {
  AppVersionError,
  compareVersions,
  enforceMinAppVersion,
  getAppVersionRequirement,
  normalizeVersionString,
  parseVersion,
} = require('../app-version');

/**
 * Kontrola verze klienta.
 *
 * Tohle je nejdražší místo na chybu v celém serveru: když porovnání selže,
 * buď se odřízne od synchronizace někdo, kdo má novou verzi, nebo projde
 * starý klient a začne posílat data, která server neumí uložit. Na nesprávné
 * rozlišení verzí se v projektu už jednou šláplo (2.2.0/25 vs 2.2.0/24).
 */

test('compareVersions řadí podle major, minor i patch', () => {
  assert.ok(compareVersions('2.6.0', '2.5.9') > 0);
  assert.ok(compareVersions('2.5.9', '2.6.0') < 0);
  assert.equal(compareVersions('2.6.0', '2.6.0'), 0);
  assert.ok(compareVersions('10.0.0', '9.9.9') > 0, 'desítka není menší než devítka');
  assert.ok(compareVersions('2.10.0', '2.9.0') > 0, 'minor se porovnává číselně, ne jako text');
});

test('compareVersions doplní chybějící části nulami', () => {
  assert.equal(compareVersions('2', '2.0.0'), 0);
  assert.equal(compareVersions('2.6', '2.6.0'), 0);
  assert.ok(compareVersions('2.6.1', '2.6') > 0);
});

test('předvolba se při porovnání zahazuje', () => {
  // `2.2.0-beta.1` je pro tuhle kontrolu totéž co `2.2.0` - předvolba nesmí
  // způsobit, že tester s beta buildem přijde o synchronizaci.
  assert.equal(compareVersions('2.2.0-beta.1', '2.2.0'), 0);
  assert.deepEqual(parseVersion('2.2.0-beta.1'), [2, 2, 0]);
});

test('normalizeVersionString přijme jen to, co vypadá jako verze', () => {
  assert.equal(normalizeVersionString('v2.6.1'), '2.6.1');
  assert.equal(normalizeVersionString('  2.6.1  '), '2.6.1');
  assert.equal(normalizeVersionString('2.6.1-beta.2'), '2.6.1-beta.2');
  assert.equal(normalizeVersionString('nesmysl'), '');
  assert.equal(normalizeVersionString('2.6.1.4'), '', 'čtyři části nejsou verze');
  assert.equal(normalizeVersionString(null), '');
  assert.equal(normalizeVersionString(undefined), '');
  assert.equal(normalizeVersionString(26), '', 'číslo není řetězec');
});

test('klient bez hlavičky s verzí se odmítne', () => {
  assert.throws(
    () => enforceMinAppVersion({ headers: {} }, { pathname: '/sync/pull' }),
    (error) => error instanceof AppVersionError && error.statusCode === 426
  );
});

test('starý klient dostane 426, nový projde', () => {
  const request = (version) => ({ headers: { 'x-app-version': version } });
  const url = { pathname: '/sync/pull' };

  assert.throws(() => enforceMinAppVersion(request('1.0.0'), url), AppVersionError);
  assert.doesNotThrow(() => enforceMinAppVersion(request('99.0.0'), url));
});

test('nejnovější verze nikdy neklesne pod minimální', () => {
  // Klient by jinak dostal protimluv: "nejnovější je starší než minimální".
  const req = getAppVersionRequirement();
  assert.ok(
    compareVersions(req.latestVersion, req.minVersion) >= 0,
    `latestVersion ${req.latestVersion} je pod minVersion ${req.minVersion}`
  );
});
