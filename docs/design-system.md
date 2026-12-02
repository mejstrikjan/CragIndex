# Design systém CragIndexu (redesign 12/2026)

Jeden vizuální jazyk pro celou aplikaci. Vzorem jsou rozcestník oblasti
(`AreaHubScreen`) a obrazovky účtu: seskupené seznamy, popisky sekcí verzálkami,
dlaždice s ikonou. Funkce obrazovek se redesignem nemění, mění se jen podoba.

## Pravidla

- **Ikony jen z Font Awesome 6 Free (solid)** přes komponentu `Icon`
  (`src/components/Icon.tsx`). Žádné jiné sady, žádné unicode symboly (✓ ★ ●)
  ani emoji v textu. Chybí-li ikona, přidá se do `IconName` + `GLYPHS`.
- **Žádné natvrdo psané hodnoty.** Odsazení `spacing`, rádiusy `radius`,
  písmo `typography` z `src/theme/tokens.ts`, barvy z `useAppTheme().colors`.
  Výjimka: barvy chytů v `utils/indoorColor.ts`.
- **Žádné oválné štítky.** Informace u položky je ikona + text v řádku pod
  názvem (barva z tématu), ne pilulka s výplní. Kruh (`radius.pill`) jen u
  teček, počtů a posuvníků.
- **Obtížnost je typografie**, výrazné číslo vpravo (800, 18–30 px), ne blok.
- **Barva chytu / typ cesty = `HoldTile`** (varianta C): barevná dlaždice
  s ikonou chytu, venkovní cesty dlaždice s ikonou typu.

## Stavební kameny

| Komponenta | K čemu |
|---|---|
| `Screen`, `SectionLabel`, `SectionHint` | obal obrazovky (scroll, klávesnice), popisky sekcí |
| `ListGroup` + `ListRow` | seskupené řádky s dlaždicí ikony, podtitulkem, hodnotou, šipkou |
| `GroupedItem` | totéž pro položky `FlatList`/`SectionList` (podle indexu) |
| `RouteRow` | řádek cesty (dlaždice, název, ikonový řádek, obtížnost) |
| `AscentRow`, `AscentStyleMark` | řádek výstupu, styl jako barevná ikona s textem |
| `HoldTile` | dlaždice chytu / typu cesty |
| `FormField`, `TextField`, `SwitchRow` | popisek + pole + nápověda, input, řádek s přepínačem |
| `Chip`, `ChipRow`, `SegmentedControl` | výběr z možností (`radius.chip`) |
| `Button` | akce; hlavní akce formuláře `fullWidth` dole |
| `BottomSheet`, `EmptyState`, `StatGrid` | panely, prázdné stavy, čísla |

## Vzory

- Formulář: `Screen` → bloky `FormField` / `ListGroup` s mezerou `spacing.lg`
  → `Button fullWidth` na konci. Popisek pole je verzálkový overline.
- Volby ano/ne: `SwitchRow` uvnitř `ListGroup`, ne volně ležící `Switch`.
- Navigační volby a akce: `ListRow` v `ListGroup`, destruktivní s `destructive`.
- Karta s vlastním obsahem: `colors.surface`, `borderWidth: 1`,
  `borderColor: colors.border`, `borderRadius: radius.card`, padding `spacing.lg`.
- Stav (vylezeno, projekt, zveřejněno): ikona v barvě stavu + krátký text.
