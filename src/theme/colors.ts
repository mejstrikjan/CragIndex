export const lightColors = {
  background: '#FAF9F7',
  backgroundMuted: '#F0EDE8',
  surface: '#FFFFFF',
  surfaceMuted: '#F5F3EF',
  surfaceDark: '#2D3A3A',
  border: '#D4CFC5',
  text: '#2D3A3A',
  textMuted: '#6B7280',
  textOnDark: '#FFFFFF',
  primary: '#3B7A57',
  primaryDark: '#2D5F43',
  primarySoft: '#E8F5ED',
  /**
   * Hvězdička a hodnocení. Jediná teplá barva, která v rozhraní zůstala -
   * zlatá hvězda je zažitá a zelená by na tom místě mátla. Všechno ostatní,
   * co dřív bylo oranžové, se řídí primární zelenou nebo významem akce.
   */
  star: '#C8860D',
  /** Barvy štítků (styl výstupu, stav cesty). Mají dvojníky pro tmavý režim. */
  labelViolet: '#6D4AAE',
  labelBlue: '#2F6E8F',
  labelSlate: '#6B7280',
  labelPink: '#B83B7A',
  success: '#22863A',
  warning: '#CA8A04',
  danger: '#BE3A3A',
  cardShadow: 'rgba(45, 58, 58, 0.10)',
  overlay: 'rgba(45, 58, 58, 0.60)',
};

export const darkColors = {
  background: '#1A1F1E',
  backgroundMuted: '#242B2A',
  surface: '#2A3332',
  surfaceMuted: '#3A4544',
  surfaceDark: '#1A1F1E',
  border: '#4A5756',
  text: '#F0EDE8',
  textMuted: '#A8B0AE',
  textOnDark: '#FFFFFF',
  primary: '#5AA77A',
  primaryDark: '#7AC49A',
  primarySoft: '#2A4538',
  // Světlejší varianty, aby na tmavém povrchu zůstal čitelný kontrast.
  star: '#E8B65A',
  labelViolet: '#B9A3E8',
  labelBlue: '#7FC0DD',
  labelSlate: '#A8B0AE',
  labelPink: '#F09AC4',
  success: '#4ADE80',
  warning: '#FACC15',
  danger: '#F87171',
  cardShadow: 'rgba(0, 0, 0, 0.45)',
  overlay: 'rgba(26, 31, 30, 0.85)',
};

export type AppColors = typeof lightColors;

export const colors = lightColors;
