/**
 * Novinky ve verzích.
 *
 * Texty jsou součástí buildu schválně, ne ze serveru: popisují přesně tu verzi,
 * kterou si uživatel nainstaloval, a musí se zobrazit i bez připojení. Ze
 * serveru by se navíc mohly rozejít s tím, co appka opravdu umí.
 *
 * Při vydání nové verze přidej záznam **na začátek** seznamu a `version` musí
 * přesně odpovídat `version` v `app.json`, jinak se novinky nezobrazí.
 */

export interface ReleaseNote {
  /** Musí souhlasit s `version` v `app.json`, např. `2.2.0`. */
  version: string;
  /** Datum vydání ve tvaru YYYY-MM-DD. Jen pro zobrazení. */
  date: string;
  /** Nadpis panelu. Krátce, co je hlavní. */
  title: string;
  /** Jednotlivé novinky. Pár odrážek, ne changelog z gitu. */
  highlights: ReleaseHighlight[];
}

export interface ReleaseHighlight {
  text: string;
  /** Ikona u odrážky. Bez ní se vykreslí tečka. */
  icon?: 'image' | 'check' | 'star' | 'filter' | 'warning' | 'cloud' | 'bolt';
}

/** Nejnovější verze první. */
export const RELEASE_NOTES: ReleaseNote[] = [
  {
    version: '2.2.0',
    date: '2026-11-16',
    title: 'Fotky od lezců a přehlednější seznam',
    highlights: [
      {
        icon: 'image',
        text: 'K oblastem i cestám se dají přidávat fotky. Co nahrajete, uvidí všichni ostatní — a před odesláním se zmenší, takže nejedou zbytečná data.',
      },
      {
        icon: 'filter',
        text: 'Nový přepínač „Skrýt vylezené" nad seznamem cest. Jedním klepnutím zůstanou jen cesty, které ještě nemáte.',
      },
      {
        icon: 'check',
        text: 'Karta cesty ukazuje, kolikrát a kdy jste ji vylezli. Hvězda se přesunula do rohu karty a dole zůstalo jen tlačítko „Výstup".',
      },
      {
        icon: 'warning',
        text: 'V nastavení je nové „Nahlásit chybu". Když jste offline, zpráva se uloží a odejde sama, až bude signál.',
      },
      {
        icon: 'star',
        text: 'Oblasti mají vlastní detail s galerií a značky na mapě bez fotky už nejsou oranžové.',
      },
    ],
  },
];

/** Novinky pro danou verzi, nebo `null` když pro ni žádné nejsou. */
export function findReleaseNote(version: string): ReleaseNote | null {
  return RELEASE_NOTES.find((note) => note.version === version) ?? null;
}
