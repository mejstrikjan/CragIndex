const test = require('node:test');
const assert = require('node:assert/strict');

const { buildCatalogRouteVersionDiff } = require('../catalog-history');

/**
 * Historie úprav cesty v katalogu.
 *
 * Z tohohle diffu se v administraci skládá to, co moderátor vidí u návrhu -
 * tedy podklad, podle kterého mačká "schválit". Když se změna do diffu
 * nedostane, schválí ji, aniž by o ní věděl; když se tam objeví změna, která
 * se nestala, přestane diffu věřit a kontroluje všechno ručně.
 */

/** Snapshot v podobě, v jaké se ukládá do `catalog_route_versions`. */
function snapshot(route = {}, rest = {}) {
  return {
    area: { name: 'Hřensko' },
    route: {
      name: 'Severní cesta',
      grade: 'VI',
      type: 'rock',
      route_status: '',
      description: '',
      author_name: '',
      uploaded_by_name: '',
      latitude: null,
      longitude: null,
      ...route,
    },
    ...rest,
  };
}

test('beze změny je diff prázdný', () => {
  assert.deepEqual(buildCatalogRouteVersionDiff(snapshot(), snapshot()), []);
});

test('změna obtížnosti se objeví s původní i novou hodnotou', () => {
  const diff = buildCatalogRouteVersionDiff(snapshot(), snapshot({ grade: 'VII' }));

  assert.equal(diff.length, 1);
  assert.deepEqual(diff[0], {
    fieldCode: 'route_grade',
    label: 'Obtiznost',
    previousValue: 'VI',
    nextValue: 'VII',
    changed: true,
  });
});

test('vznik cesty vypíše všechna vyplněná pole', () => {
  // Bez předchozího snapshotu nemá diff co odečítat, takže se první verze
  // ukazuje jako "všechno nové". To je žádoucí: moderátor u nové cesty vidí,
  // co přesně se zakládá.
  const diff = buildCatalogRouteVersionDiff(null, snapshot({ description: 'Klasika' }));
  const codes = diff.map((entry) => entry.fieldCode);

  assert.ok(codes.includes('route_name'));
  assert.ok(codes.includes('route_grade'));
  assert.ok(codes.includes('location'));
  assert.ok(codes.includes('description'));
  assert.ok(diff.every((entry) => entry.previousValue === null));
});

test('prázdný text, mezery a null jsou pro diff totéž', () => {
  // Klient posílá chybějící popis různě: `''`, `'  '`, `null`, nebo vůbec.
  // Bez tohohle by se v historii objevovaly změny, které nikdo neudělal.
  const variants = ['', '   ', null, undefined];
  for (const previous of variants) {
    for (const next of variants) {
      assert.deepEqual(
        buildCatalogRouteVersionDiff(snapshot({ description: previous }), snapshot({ description: next })),
        [],
        `${String(previous)} -> ${String(next)}`
      );
    }
  }
});

test('okolní mezery v hodnotě změnu nedělají', () => {
  const diff = buildCatalogRouteVersionDiff(
    snapshot({ name: 'Severní cesta' }),
    snapshot({ name: '  Severní cesta  ' })
  );
  assert.deepEqual(diff, []);
});

test('stav cesty se v historii píše česky, ne kódem', () => {
  const diff = buildCatalogRouteVersionDiff(
    snapshot({ route_status: 'project' }),
    snapshot({ route_status: 'sent' })
  );

  assert.equal(diff.length, 1);
  assert.equal(diff[0].previousValue, 'Projekt');
  assert.equal(diff[0].nextValue, 'Vylezeno');
});

test('přesun v hierarchii se hlásí jako jedna změna lokace', () => {
  const previous = snapshot({}, { area: { name: 'Hřensko' }, sector: { name: 'Levá stěna' } });
  const next = snapshot({}, { area: { name: 'Hřensko' }, sector: { name: 'Pravá stěna' } });

  const diff = buildCatalogRouteVersionDiff(previous, next);
  assert.equal(diff.length, 1);
  assert.equal(diff[0].fieldCode, 'location');
  assert.equal(diff[0].previousValue, 'Hřensko > Levá stěna');
  assert.equal(diff[0].nextValue, 'Hřensko > Pravá stěna');
});

test('souřadnice se porovnávají na pět desetinných míst', () => {
  // Pět míst je asi metr. Jemnější rozdíl je šum z GPS a nemá cenu ho
  // v historii hlásit jako úpravu.
  const noise = buildCatalogRouteVersionDiff(
    snapshot({ latitude: 50.8712345, longitude: 14.2345678 }),
    snapshot({ latitude: 50.8712349, longitude: 14.2345671 })
  );
  assert.deepEqual(noise, []);

  const real = buildCatalogRouteVersionDiff(
    snapshot({ latitude: 50.87123, longitude: 14.23456 }),
    snapshot({ latitude: 50.88123, longitude: 14.23456 })
  );
  assert.equal(real.length, 1);
  assert.equal(real[0].fieldCode, 'coordinates');
  assert.equal(real[0].previousValue, '50.87123, 14.23456');
});

test('doplnění chybějících souřadnic je změna z ničeho', () => {
  const diff = buildCatalogRouteVersionDiff(snapshot(), snapshot({ latitude: 50.87123, longitude: 14.23456 }));

  assert.equal(diff.length, 1);
  assert.equal(diff[0].previousValue, null);
  assert.equal(diff[0].nextValue, '50.87123, 14.23456');
});

test('samotná zeměpisná šířka bez délky souřadnice nedělá', () => {
  const diff = buildCatalogRouteVersionDiff(snapshot(), snapshot({ latitude: 50.87123 }));
  assert.deepEqual(diff, [], 'půlka souřadnic je nepoužitelná, takže se nehlásí');
});

test('v diffu jsou jen změněná pole', () => {
  const diff = buildCatalogRouteVersionDiff(
    snapshot({ name: 'Severní cesta', grade: 'VI', author_name: 'J. Novák' }),
    snapshot({ name: 'Severní komín', grade: 'VI', author_name: 'J. Nováková' })
  );

  assert.deepEqual(
    diff.map((entry) => entry.fieldCode).sort(),
    ['author_name', 'route_name']
  );
  assert.ok(diff.every((entry) => entry.changed));
});
