/**
 * Sdílené designové tokeny.
 *
 * Před reworkem si každá obrazovka definovala vlastní rádiusy (20/16/14/12),
 * paddingy (18/16/14/10) a stíny. Tenhle soubor je jediný zdroj pravdy, aby
 * karty, tlačítka a sekce vypadaly všude stejně.
 */

/** Odsazení. Násobky čtyřky, používejte jen tyhle hodnoty. */
export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

/** Rádiusy. Tři úrovně: obsah, vnořený prvek, pilulka. */
export const radius = {
  /** Karty a sekce. */
  card: 16,
  /** Vnořené prvky uvnitř karty: tlačítka, inputy, dlaždice. */
  control: 12,
  /**
   * Výběrové a filtrační chipy. Zaoblený obdélník místo oválu - redesign
   * 12/2026 sjednotil chipy s dlaždicemi a výběrem stylu.
   */
  chip: 10,
  /** Kruhové prvky: tečky, počty, palce posuvníku. */
  pill: 999,
} as const;

/** Typografická škála. */
export const typography = {
  /** Nadpis obrazovky. */
  screenTitle: { fontSize: 24, fontWeight: '800' },
  /** Nadpis karty. */
  cardTitle: { fontSize: 17, fontWeight: '700' },
  /** Nadpis řádku v seznamu. */
  rowTitle: { fontSize: 15, fontWeight: '600' },
  /** Běžný text. */
  body: { fontSize: 14, fontWeight: '400' },
  /** Sekundární text pod nadpisem. */
  caption: { fontSize: 13, fontWeight: '400' },
  /** Verzálkový popisek sekce. */
  overline: { fontSize: 12, fontWeight: '700', letterSpacing: 0.6 },
  /** Číslo ve statistické dlaždici. */
  metric: { fontSize: 26, fontWeight: '800' },
} as const;

/**
 * Dvě úrovně vyvýšení. Místo stínu na každé kartě se teď spoléháme hlavně
 * na 1px okraj; stín je vyhrazený pro prvky, které musí plavat nad obsahem
 * (FAB, bottom sheet, tab bar).
 */
export function elevation(shadowColor: string, level: 'floating' | 'overlay') {
  if (level === 'floating') {
    return {
      shadowColor,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.16,
      shadowRadius: 8,
      elevation: 4,
    };
  }

  return {
    shadowColor,
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.2,
    shadowRadius: 16,
    elevation: 12,
  };
}

/** Minimální doteková plocha. */
export const hitSlop = { top: 8, bottom: 8, left: 8, right: 8 } as const;
