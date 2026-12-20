const STORED_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

export function toStoredDate(value: Date): string {
  const year = value.getFullYear();
  const month = `${value.getMonth() + 1}`.padStart(2, '0');
  const day = `${value.getDate()}`.padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getTodayStoredDate(): string {
  return toStoredDate(new Date());
}

export function parseStoredDate(value: string): Date {
  const match = STORED_DATE_REGEX.exec(value);
  if (match) {
    const [, year, month, day] = match;
    return new Date(Number(year), Number(month) - 1, Number(day), 12, 0, 0, 0);
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return new Date();
  }

  return parsed;
}

export function formatDateForDisplay(
  value: Date,
  options: Intl.DateTimeFormatOptions = {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }
): string {
  return value.toLocaleDateString('cs-CZ', options);
}

export function formatStoredDate(
  value: string,
  options: Intl.DateTimeFormatOptions = {
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
  }
): string {
  return formatDateForDisplay(parseStoredDate(value), options);
}

/** Čas z ISO timestampu, např. `9:05`. */
export function formatTimeOfDay(isoTimestamp: string | null | undefined): string {
  if (!isoTimestamp) {
    return '';
  }

  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) {
    return '';
  }

  return parsed.toLocaleTimeString('cs-CZ', { hour: 'numeric', minute: '2-digit' });
}

/**
 * Rozsah session, např. `9:05–11:40`.
 *
 * Bez času se dvě session ve stejný den a oblasti tváří jako jeden záznam -
 * uživatel pak nepozná ranní od odpolední.
 */
export function formatSessionTimeRange(
  startedAt: string,
  endedAt: string | null | undefined
): string {
  const start = formatTimeOfDay(startedAt);
  if (!start) {
    return '';
  }

  const end = formatTimeOfDay(endedAt);
  return end && end !== start ? `${start}–${end}` : start;
}

/**
 * Délka session, např. `2 h 15 min` nebo `45 min`. Prázdný řetězec, když
 * session ještě běží nebo časy chybí.
 */
export function formatSessionDuration(
  startedAt: string | null | undefined,
  endedAt: string | null | undefined
): string {
  if (!startedAt || !endedAt) {
    return '';
  }
  const minutes = Math.round((new Date(endedAt).getTime() - new Date(startedAt).getTime()) / 60000);
  if (!Number.isFinite(minutes) || minutes < 1) {
    return '';
  }
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) {
    return `${rest} min`;
  }
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}
