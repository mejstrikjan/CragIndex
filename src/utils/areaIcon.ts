/**
 * Adresa zmenšené varianty ikony oblasti pro seznamy a mapu.
 *
 * Ikony nahrané na server mají dvě velikosti; plná má až stovky kB a do
 * dlaždice 44 px je zbytečná. Jiné adresy (obrázek vložený v databázi, cizí
 * URL) se vrací beze změny.
 */
export function areaIconThumbUri(uri: string | null | undefined): string | null {
  if (!uri) {
    return null;
  }
  return /^https?:\/\/[^?#]+\/catalog\/photos\/[^/?#]+\/file$/i.test(uri)
    ? `${uri}?variant=thumb`
    : uri;
}
