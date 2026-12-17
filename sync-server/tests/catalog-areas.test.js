const test = require('node:test');
const assert = require('node:assert/strict');

const { CatalogWatchlistError, normalizePublishedArea } = require('../catalog-watchlist');

/**
 * Branka pro oblasti zveřejněné samostatně, bez cesty.
 *
 * Co odsud vyjde, uvidí v katalogu všichni, takže se sem nesmí dostat cesta
 * k souboru v telefonu, nesmyslné souřadnice ani prázdný název.
 */

function minimalArea(overrides = {}) {
  return { id: 'area-1', name: 'Srbsko', type: 'sport', ...overrides };
}

test('z minimálního vstupu vzejde oblast bez ikony a souřadnic', () => {
  assert.deepEqual(normalizePublishedArea(minimalArea()), {
    id: 'area-1',
    name: 'Srbsko',
    type: 'sport',
    preview_uri: null,
    latitude: null,
    longitude: null,
  });
});

test('název se ořízne a mezery se sloučí', () => {
  assert.equal(normalizePublishedArea(minimalArea({ name: '  Český   ráj ' })).name, 'Český ráj');
});

test('veřejná adresa ikony projde, místní soubor ne', () => {
  const remote = 'https://example.test/catalog/photos/abc/file';
  assert.equal(normalizePublishedArea(minimalArea({ preview_uri: remote })).preview_uri, remote);
  assert.equal(normalizePublishedArea(minimalArea({ preview_uri: 'file:///data/icon.jpg' })).preview_uri, null);
  assert.equal(normalizePublishedArea(minimalArea({ preview_uri: 'data:image/jpeg;base64,AAAA' })).preview_uri, null);
});

test('souřadnice se berou jen jako platná dvojice', () => {
  const both = normalizePublishedArea(minimalArea({ latitude: 49.94, longitude: 14.13 }));
  assert.equal(both.latitude, 49.94);
  assert.equal(both.longitude, 14.13);

  const half = normalizePublishedArea(minimalArea({ latitude: 49.94 }));
  assert.equal(half.latitude, null);
  assert.equal(half.longitude, null);

  const outOfRange = normalizePublishedArea(minimalArea({ latitude: 120, longitude: 14.13 }));
  assert.equal(outOfRange.latitude, null);
  assert.equal(outOfRange.longitude, null);
});

test('chybějící ID, název nebo neznámý typ se odmítne', () => {
  for (const area of [
    null,
    minimalArea({ id: '  ' }),
    minimalArea({ name: '' }),
    minimalArea({ name: 'x'.repeat(121) }),
    minimalArea({ type: 'rock' }),
  ]) {
    assert.throws(() => normalizePublishedArea(area), CatalogWatchlistError);
  }
});
