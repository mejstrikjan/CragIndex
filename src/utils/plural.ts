/**
 * České skloňování počtů.
 *
 * Dřív se počty psaly ručně jako `${count} cest`, takže v UI vznikaly tvary
 * „1 cest“ a „3 cest“. Tenhle soubor je jediné místo, kde se tvar vybírá.
 */

/**
 * Vybere tvar podle počtu: 1 → `one`, 2–4 → `few`, zbytek (včetně nuly) →
 * `many`.
 */
export function pluralize(count: number, one: string, few: string, many: string): string {
  const absolute = Math.abs(count);

  if (absolute === 1) {
    return one;
  }

  if (absolute >= 2 && absolute <= 4) {
    return few;
  }

  return many;
}

/** Spojí číslo se správným tvarem, např. „3 cesty“. */
function format(count: number, one: string, few: string, many: string): string {
  return `${count} ${pluralize(count, one, few, many)}`;
}

/** 1. pád: „1 cesta“, „3 cesty“, „5 cest“. Pro popisky a metadata. */
export function formatRouteCount(count: number): string {
  return format(count, 'cesta', 'cesty', 'cest');
}

/** 4. pád: „Zobrazit 1 cestu“, „Zobrazit 3 cesty“. Pro tlačítka. */
export function formatRouteCountAccusative(count: number): string {
  return format(count, 'cestu', 'cesty', 'cest');
}

/** „1 oblast“, „3 oblasti“, „5 oblastí“. */
export function formatAreaCount(count: number): string {
  return format(count, 'oblast', 'oblasti', 'oblastí');
}

/** 4. pád: „Zobrazit 1 oblast“, „Zobrazit 3 oblasti“. */
export function formatAreaCountAccusative(count: number): string {
  return format(count, 'oblast', 'oblasti', 'oblastí');
}

/** „1 výstup“, „3 výstupy“, „5 výstupů“. */
export function formatAscentCount(count: number): string {
  return format(count, 'výstup', 'výstupy', 'výstupů');
}

/** „1 session“ — slovo se neskloňuje, mění se jen číslo. */
export function formatSessionCount(count: number): string {
  return `${count} session`;
}

/** „1 záznam“, „3 záznamy“, „5 záznamů“. */
export function formatRecordCount(count: number): string {
  return format(count, 'záznam', 'záznamy', 'záznamů');
}

/** „1 komentář“, „3 komentáře“, „5 komentářů“. */
export function formatCommentCount(count: number): string {
  return format(count, 'komentář', 'komentáře', 'komentářů');
}
