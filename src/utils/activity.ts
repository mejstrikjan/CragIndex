import type { ActivityDay } from '../database/ascentRepository';
import type { AppColors } from '../theme';

/**
 * Rozdělí posloupnost dnů do týdnů po sedmi, zarovnaných na pondělí.
 * Chybějící dny na začátku prvního a konci posledního týdne jsou `null`,
 * aby mřížka zůstala pravidelná.
 */
export function buildHeatmapWeeks(days: ActivityDay[]): Array<Array<ActivityDay | null>> {
  if (days.length === 0) {
    return [];
  }

  const weeks: Array<Array<ActivityDay | null>> = [];
  let currentWeek: Array<ActivityDay | null> = [];

  days.forEach((day) => {
    const weekday = getWeekdayIndex(day.date);
    if (currentWeek.length === 0) {
      for (let index = 0; index < weekday; index += 1) {
        currentWeek.push(null);
      }
    }

    currentWeek.push(day);
    if (currentWeek.length === 7) {
      weeks.push(currentWeek);
      currentWeek = [];
    }
  });

  if (currentWeek.length > 0) {
    while (currentWeek.length < 7) {
      currentWeek.push(null);
    }
    weeks.push(currentWeek);
  }

  return weeks;
}

/** Index dne v týdnu s pondělím jako nulou. */
function getWeekdayIndex(date: string): number {
  const weekday = new Date(`${date}T12:00:00`).getDay();
  return weekday === 0 ? 6 : weekday - 1;
}

/**
 * Barva pole heatmapy. Místo dřívějšího přeskoku do akcentní oranžové
 * zůstává stupnice v odstínech primární barvy, takže mřížka čte jako
 * jedna škála.
 */
export function getHeatmapCellColor(ascentCount: number, maxCount: number, colors: AppColors): string {
  if (ascentCount <= 0) {
    return colors.backgroundMuted;
  }
  if (maxCount <= 1) {
    return colors.primarySoft;
  }

  const intensity = ascentCount / maxCount;
  if (intensity < 0.34) {
    return colors.primarySoft;
  }
  if (intensity < 0.67) {
    return colors.primary;
  }
  return colors.primaryDark;
}

/** Lokalizovaný čas pro notifikace a metadata účtu. */
export function formatTimestamp(value: string): string {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString('cs-CZ');
}
