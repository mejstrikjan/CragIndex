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
