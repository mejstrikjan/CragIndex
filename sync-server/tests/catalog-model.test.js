const test = require('node:test');
const assert = require('node:assert/strict');

const {
  CatalogValidationError,
  buildCatalogDuplicateMatch,
  normalizeCatalogEntry,
} = require('../catalog-model');

/**
 * Vstupní branka veřejného katalogu.
 *
 * Každá cesta, která se do katalogu dostane - ať z mobilu, z administrace nebo
 * z importu - projde `normalizeCatalogEntry`. Co odsud vyjde, to se uloží do
 * databáze a rozešle všem klientům, takže chyba tady se propíše dál a zpátky
 * se bere těžko. `buildCatalogDuplicateMatch` zase rozhoduje, jestli návrh
 * spadne do duplicit, nebo projde; falešný poplach otravuje přispěvatele,
 * propuštěná duplicita špiní katalog.
 */

/** Nejmenší vstup, který branka pustí dál. */
function minimalInput(overrides = {}) {
  return {
    area: { name: 'Hřensko', type: 'rock' },
    route: { name: 'Severní cesta' },
    ...overrides,
  };
}

test('z minimálního vstupu vzejde celý záznam', () => {
  const entry = normalizeCatalogEntry(minimalInput(), null, null);

  assert.equal(entry.area.name, 'Hřensko');
  assert.equal(entry.route.name, 'Severní cesta');
  assert.equal(entry.route.type, 'rock', 'typ cesty padá na typ oblasti');
  assert.equal(entry.crag, null);
  assert.equal(entry.sector, null);
  assert.equal(entry.route.area_id, entry.area.id, 'cesta musí ukazovat na svou oblast');
  assert.equal(entry.route.crag_id, null);
  assert.equal(entry.route.sector_id, null);
  assert.equal(entry.source, 'Open Climb DB');
});

test('dopočítaná ID jsou bez diakritiky a stabilní', () => {
  const first = normalizeCatalogEntry(minimalInput(), null, null);
  const second = normalizeCatalogEntry(minimalInput(), null, null);

  assert.equal(first.id, 'open-hrensko-severni-cesta');
  assert.equal(first.area.id, 'open-area-hrensko');
  assert.equal(
    first.id,
    second.id,
    'dvakrát stejný vstup musí dát stejné ID, jinak by se import duplikoval'
  );
});

test('vlastní ID má přednost před dopočítaným', () => {
  const entry = normalizeCatalogEntry(
    minimalInput({ id: 'katalog-1', area: { id: 'oblast-1', name: 'Hřensko', type: 'rock' } }),
    null,
    null
  );

  assert.equal(entry.id, 'katalog-1');
  assert.equal(entry.area.id, 'oblast-1');
});

test('při úpravě se ID drží podle existujícího záznamu', () => {
  // Přejmenování cesty nesmí ID přepsat - jinak by klienti dostali novou
  // cestu místo úpravy té stávající a v katalogu by zůstaly obě.
  const existing = normalizeCatalogEntry(minimalInput(), null, null);
  const edited = normalizeCatalogEntry(
    minimalInput({ route: { name: 'Severní cesta - varianta' } }),
    existing,
    null
  );

  assert.equal(edited.id, existing.id);
  assert.equal(edited.area.id, existing.area.id);
  assert.equal(edited.route.id, existing.route.id);
  assert.equal(edited.route.name, 'Severní cesta - varianta');
});

test('požadované ID se použije, až když chybí vlastní i existující', () => {
  const entry = normalizeCatalogEntry(minimalInput(), null, 'pozadovane-id');
  assert.equal(entry.id, 'pozadovane-id');

  const withOwnId = normalizeCatalogEntry(minimalInput({ id: 'vlastni' }), null, 'pozadovane-id');
  assert.equal(withOwnId.id, 'vlastni');
});

test('skála a sektor se připojí do hierarchie', () => {
  const entry = normalizeCatalogEntry(
    minimalInput({ crag: { name: 'Pravčická brána' }, sector: { name: 'Levá stěna' } }),
    null,
    null
  );

  assert.equal(entry.crag.area_id, entry.area.id);
  assert.equal(entry.sector.area_id, entry.area.id);
  assert.equal(entry.sector.crag_id, entry.crag.id, 'sektor patří pod skálu, ne vedle ní');
  assert.equal(entry.route.crag_id, entry.crag.id);
  assert.equal(entry.route.sector_id, entry.sector.id);
});

test('sektor bez skály visí přímo na oblasti', () => {
  const entry = normalizeCatalogEntry(minimalInput({ sector: { name: 'Levá stěna' } }), null, null);

  assert.equal(entry.crag, null);
  assert.equal(entry.sector.crag_id, null);
  assert.equal(entry.sector.area_id, entry.area.id);
});

test('prázdná skála a sektor se zahodí, ne uloží jako prázdný záznam', () => {
  // Formulář posílá objekty i pro nevyplněné části. Bez tohohle by v katalogu
  // vznikaly sektory bez jména, které v rozcestníku vypadají jako chyba.
  for (const empty of [{}, { name: '' }, { name: '   ' }, null, undefined]) {
    const entry = normalizeCatalogEntry(minimalInput({ crag: empty, sector: empty }), null, null);
    assert.equal(entry.crag, null, `crag ${JSON.stringify(empty)}`);
    assert.equal(entry.sector, null, `sector ${JSON.stringify(empty)}`);
  }
});

test('skála zadaná jen souřadnicemi musí mít jméno', () => {
  // Souřadnice samy stačí na to, aby se záznam bral jako skutečný, a pak už
  // se jméno vyžaduje - tichý zápis bezejmenné skály je horší než chyba.
  assert.throws(
    () => normalizeCatalogEntry(minimalInput({ crag: { latitude: 50.87 } }), null, null),
    (error) => error instanceof CatalogValidationError && /Crag name/.test(error.message)
  );
});

test('chybějící povinná pole skončí na CatalogValidationError', () => {
  const cases = [
    [{ route: { name: 'Cesta' } }, /area must be an object/],
    [{ area: { name: 'Hřensko', type: 'rock' } }, /route/],
    [{ area: { name: '', type: 'rock' }, route: { name: 'Cesta' } }, /Area name/],
    [{ area: { name: 'Hřensko', type: '' }, route: { name: 'Cesta' } }, /Area type/],
    [{ area: { name: 'Hřensko', type: 'rock' }, route: { name: '  ' } }, /Route name/],
  ];

  for (const [input, pattern] of cases) {
    assert.throws(
      () => normalizeCatalogEntry(input, null, null),
      (error) => error instanceof CatalogValidationError && pattern.test(error.message),
      JSON.stringify(input)
    );
  }
});

test('vstup, který není objekt, se odmítne', () => {
  for (const input of [null, undefined, 'cesta', 42, [{ name: 'Cesta' }]]) {
    assert.throws(() => normalizeCatalogEntry(input, null, null), CatalogValidationError);
  }
});

test('updated_at se přepisuje na teď, created_at se zachovává', () => {
  const existing = normalizeCatalogEntry(minimalInput(), null, null);
  const createdAt = '2024-01-02T03:04:05.000Z';
  existing.route.created_at = createdAt;
  existing.area.created_at = createdAt;

  const edited = normalizeCatalogEntry(minimalInput(), existing, null);

  assert.equal(edited.route.created_at, createdAt);
  assert.equal(edited.area.created_at, createdAt);
  assert.notEqual(edited.route.updated_at, createdAt);
  assert.ok(
    new Date(edited.route.updated_at).getTime() > new Date(createdAt).getTime(),
    'úprava musí posunout updated_at, jinak si ji klient při synchronizaci nevyzvedne'
  );
});

test('nevyplněná čísla a texty mají předvídatelnou prázdnou hodnotu', () => {
  const entry = normalizeCatalogEntry(minimalInput(), null, null);

  assert.equal(entry.route.grade, '');
  assert.equal(entry.route.description, '');
  assert.equal(entry.route.grade_index, null);
  assert.equal(entry.route.rating, null);
  assert.equal(entry.route.latitude, null);
  assert.equal(entry.route.longitude, null);
  assert.equal(entry.route.ascent_count, 0);
  assert.equal(entry.route.favorite, false);
  assert.equal(entry.route.synced, true);
});

test('shodný název ve stejném sektoru se označí jako duplicita', () => {
  const existing = normalizeCatalogEntry(
    minimalInput({ sector: { name: 'Levá stěna' }, route: { name: 'Severní cesta', type: 'rock' } }),
    null,
    null
  );
  const match = buildCatalogDuplicateMatch(
    minimalInput({ sector: { name: 'Levá stěna' }, route: { name: 'Severní cesta' } }),
    existing
  );

  // 42 stejný název + 26 stejný sektor + 6 stejný typ = 74, tedy nad hranicí 65.
  assert.ok(match.similarityScore >= 65, `skóre ${match.similarityScore} je pod hranicí konfliktu`);
  assert.equal(match.confidence, 'medium');
  assert.deepEqual(match.reasonLabels, ['Stejný název', 'Stejný sektor']);
});

test('diakritika a interpunkce v názvu duplicitu neschovají', () => {
  const existing = normalizeCatalogEntry(
    minimalInput({ route: { name: 'Severní cesta', type: 'rock' } }),
    null,
    null
  );
  const match = buildCatalogDuplicateMatch(
    minimalInput({ route: { name: 'SEVERNI  CESTA!' } }),
    existing
  );

  assert.ok(match.reasonLabels.includes('Stejný název'));
});

test('jiná cesta v jiné oblasti duplicita není', () => {
  const existing = normalizeCatalogEntry(
    minimalInput({ route: { name: 'Severní cesta', type: 'rock' } }),
    null,
    null
  );
  const match = buildCatalogDuplicateMatch(
    {
      area: { name: 'Adršpach', type: 'rock' },
      route: { name: 'Komín u lesa' },
    },
    existing
  );

  assert.ok(match.similarityScore < 65, `skóre ${match.similarityScore} by nemělo hlásit konflikt`);
  assert.equal(match.confidence, 'low');
});

test('blízké GPS zvedne skóre, vzdálené ne', () => {
  const base = minimalInput({ route: { name: 'Severní cesta', type: 'rock', latitude: 50.87, longitude: 14.23 } });
  const existing = normalizeCatalogEntry(base, null, null);

  const near = buildCatalogDuplicateMatch(
    minimalInput({ route: { name: 'Jiná cesta', latitude: 50.870005, longitude: 14.230005 } }),
    existing
  );
  const far = buildCatalogDuplicateMatch(
    minimalInput({ route: { name: 'Jiná cesta', latitude: 50.9, longitude: 14.3 } }),
    existing
  );

  assert.ok(near.reasonLabels.includes('Téměř stejné GPS'));
  assert.ok(far.similarityScore < near.similarityScore);
  assert.ok(!far.reasonLabels.some((label) => label.includes('GPS')));
});

test('bez existujícího záznamu nebo bez cesty se nic neporovnává', () => {
  assert.equal(buildCatalogDuplicateMatch(minimalInput(), null), null);
  assert.equal(buildCatalogDuplicateMatch(minimalInput(), {}), null);
  assert.equal(buildCatalogDuplicateMatch(null, { route: { name: 'Cesta' } }), null);
});

test('porovnání nemění předaný existující záznam', () => {
  // Výsledek se posílá do odpovědi API, takže kdyby to byla stejná instance,
  // mohl by ji volající dál upravit a změnit tím i to, co je v paměti.
  const existing = normalizeCatalogEntry(minimalInput(), null, null);
  const match = buildCatalogDuplicateMatch(minimalInput(), existing);

  assert.notEqual(match.item, existing, 'vrací se kopie, ne tentýž objekt');
  assert.deepEqual(match.item, existing);
});
