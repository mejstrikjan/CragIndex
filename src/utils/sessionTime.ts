/**
 * Doba běhu session.
 *
 * Vytažené z bývalého `homeStateService`, který skládal data pro stavovou
 * kartu nad seznamem cest. Karta zmizela (její obsah převzal rozcestník
 * oblasti), ale formátování času bylo jediné, co z té vrstvy přežilo.
 */

export function calculateRunningMinutes(startedAt: string): number {
  const timestamp = new Date(startedAt).getTime();
  if (Number.isNaN(timestamp)) {
    return 0;
  }
  return Math.max(0, Math.round((Date.now() - timestamp) / 60000));
}

/** Doba běhu session jako „2 h 15 min". */
export function formatRunningTime(minutes: number): string {
  if (minutes < 60) {
    return `${minutes} min`;
  }

  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}
