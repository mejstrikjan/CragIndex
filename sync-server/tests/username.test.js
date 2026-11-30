const test = require('node:test');
const assert = require('node:assert/strict');

const { requireNewUsername, UserAuthError } = require('../user-auth');
const { isVersionCheckExempt } = require('../app-version');

test('requireNewUsername ořízne a sloučí mezery', () => {
  assert.equal(requireNewUsername('  Jan   Novák \n'), 'Jan Novák');
});

test('requireNewUsername odmítne krátké, dlouhé a neřetězcové jméno', () => {
  assert.throws(() => requireNewUsername(' a '), UserAuthError);
  assert.throws(() => requireNewUsername('x'.repeat(41)), UserAuthError);
  assert.throws(() => requireNewUsername(null), UserAuthError);
  assert.equal(requireNewUsername('x'.repeat(40)).length, 40);
});

test('stránka účtu a změna jména projdou bez hlavičky s verzí', () => {
  assert.equal(isVersionCheckExempt('GET', '/account'), true);
  assert.equal(isVersionCheckExempt('POST', '/auth/change-username'), true);
  assert.equal(isVersionCheckExempt('POST', '/auth/change-password'), false);
});
