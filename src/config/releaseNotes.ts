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
  /** Ikona u odrážky. Bez ní se vykreslí tečka. Musí existovat v `IconName`. */
  icon?:
    | 'image'
    | 'check'
    | 'star'
    | 'filter'
    | 'warning'
    | 'cloud'
    | 'bolt'
    | 'bell'
    | 'download'
    | 'eye'
    | 'routes'
    | 'history'
    | 'comment';
}

/** Nejnovější verze první. */
export const RELEASE_NOTES: ReleaseNote[] = [
  {
    version: '3.2.7',
    date: '2026-12-20',
    title: 'Historie sessions',
    highlights: [
      {
        text: 'V profilu najdete historii sessions jako přehled po měsících. Každá session ukazuje délku, oblast, počet výstupů a nejtěžší cestu.',
        icon: 'history',
      },
      {
        text: 'Po rozkliknutí session uvidíte všechny vylezené cesty, statistiky a s kým jste lezli. Doplnit jde i parťáky a poznámky.',
        icon: 'routes',
      },
      {
        text: 'Tlačítko „Otevřít detail oblasti“ na mapě vás teď přenese rovnou na cesty v oblasti.',
        icon: 'bolt',
      },
    ],
  },
  {
    version: '3.2.6',
    date: '2026-12-17',
    title: 'Aktualizace přímo z aplikace',
    highlights: [
      {
        text: 'Když vyjde nová verze, aplikace vám ji při spuštění sama nabídne. Stáhne se na pozadí a nainstaluje po restartu, bez hledání v Obchodu Play.',
        icon: 'download',
      },
      {
        text: 'Založená oblast se zveřejní v katalogu hned, i když v ní zatím není žádná cesta, a to i s obrázkem.',
        icon: 'eye',
      },
    ],
  },
  {
    version: '3.2.5',
    date: '2026-12-17',
    title: 'Nové oblasti jsou hned v katalogu',
    highlights: [
      {
        text: 'Založená oblast se zveřejní v katalogu hned, i když v ní zatím není žádná cesta. Ostatní ji tak můžou začít sledovat a přidávat do ní cesty.',
        icon: 'eye',
      },
      {
        text: 'Spolu s oblastí se zveřejní i její obrázek a je vidět v seznamu oblastí katalogu.',
        icon: 'image',
      },
      {
        text: 'Obrázek oblasti se zálohuje, takže po přeinstalování nebo na druhém telefonu nezmizí.',
        icon: 'cloud',
      },
    ],
  },
  {
    // Stejný obsah jako 3.2.3, jen sestavený znovu se zapnutou optimalizací
    // R8 (viz plugins/withR8Optimize.js). Novinky se opakují, protože panel
    // se páruje podle verze a 3.2.3 byla jen krátce v betě.
    version: '3.2.4',
    date: '2026-12-16',
    title: 'Oprava spuštění, přátelé a společné session',
    highlights: [
      {
        text: 'Opraveno spuštění aplikace. Verze 3.2.1 po aktualizaci zůstala viset na načítání. O data jste nepřišli.',
        icon: 'warning',
      },
      {
        text: 'Aplikace je menší a rychleji startuje.',
        icon: 'bolt',
      },
      {
        text: 'Přidejte si kamarády kódem nebo QR kódem. Najdete to v profilu pod položkou Přátelé.',
        icon: 'star',
      },
      {
        text: 'Propojte session a uvidíte, co kdo ten den vylezl. Každý má dál svůj deník, poznámky se nesdílí.',
        icon: 'routes',
      },
      {
        text: 'Fotku cesty nebo oblasti jde nově vyfotit rovnou z aplikace, nejen vybrat z galerie.',
        icon: 'image',
      },
      {
        text: 'Data se zálohují sama po celou dobu, kdy jste přihlášení. Dřív se záloha spustila až po otevření nastavení.',
        icon: 'cloud',
      },
      {
        text: 'Smazaná cesta, výstup nebo oblast se smaže i ze zálohy a po přeinstalování se už nevrátí.',
        icon: 'check',
      },
    ],
  },
  {
    // 3.2.1 se po aktualizaci nespustila: zůstala viset na úvodním kolečku,
    // protože se v produkčním buildu neotevřela databáze. Novinky z 3.2 jsou
    // proto zopakované i tady - většina lidí je ještě neviděla.
    version: '3.2.3',
    date: '2026-12-16',
    title: 'Oprava spuštění, přátelé a společné session',
    highlights: [
      {
        text: 'Opraveno spuštění aplikace. Předchozí verze po aktualizaci zůstala viset na načítání. O data jste nepřišli.',
        icon: 'warning',
      },
      {
        text: 'Přidejte si kamarády kódem nebo QR kódem. Najdete to v profilu pod položkou Přátelé.',
        icon: 'star',
      },
      {
        text: 'Propojte session a uvidíte, co kdo ten den vylezl. Každý má dál svůj deník, poznámky se nesdílí.',
        icon: 'routes',
      },
      {
        text: 'Fotku cesty nebo oblasti jde nově vyfotit rovnou z aplikace, nejen vybrat z galerie.',
        icon: 'image',
      },
      {
        text: 'Data se zálohují sama po celou dobu, kdy jste přihlášení. Dřív se záloha spustila až po otevření nastavení.',
        icon: 'cloud',
      },
      {
        text: 'Smazaná cesta, výstup nebo oblast se smaže i ze zálohy a po přeinstalování se už nevrátí.',
        icon: 'check',
      },
    ],
  },
  {
    // 3.2.0 se do produkce nedostala, většina lidí přechází rovnou na 3.2.2.
    // Novinky z ní jsou proto zopakované i tady.
    version: '3.2.2',
    date: '2026-12-14',
    title: 'Přátelé, společné session a spolehlivější záloha',
    highlights: [
      {
        text: 'Přidejte si kamarády kódem nebo QR kódem. Najdete to v profilu pod položkou Přátelé.',
        icon: 'star',
      },
      {
        text: 'Propojte session a uvidíte, co kdo ten den vylezl. Každý má dál svůj deník, poznámky se nesdílí.',
        icon: 'routes',
      },
      {
        text: 'Fotku cesty nebo oblasti jde nově vyfotit rovnou z aplikace, nejen vybrat z galerie.',
        icon: 'image',
      },
      {
        text: 'Data se zálohují sama po celou dobu, kdy jste přihlášení. Dřív se záloha spustila až po otevření nastavení.',
        icon: 'cloud',
      },
      {
        text: 'Aplikace jde znovu nainstalovat i na zařízení bez fotoaparátu. Fotky se na nich vybírají z galerie.',
        icon: 'download',
      },
      {
        text: 'Smazaná cesta, výstup nebo oblast se smaže i ze zálohy a po přeinstalování se už nevrátí.',
        icon: 'check',
      },
    ],
  },
  {
    version: '3.2.1',
    date: '2026-12-14',
    title: 'Přátelé, společné session a spolehlivější záloha',
    highlights: [
      {
        text: 'Přidejte si kamarády kódem nebo QR kódem. Najdete to v profilu pod položkou Přátelé.',
        icon: 'star',
      },
      {
        text: 'Propojte session a uvidíte, co kdo ten den vylezl. Každý má dál svůj deník, poznámky se nesdílí.',
        icon: 'routes',
      },
      {
        text: 'Fotku cesty nebo oblasti jde nově vyfotit rovnou z aplikace, nejen vybrat z galerie.',
        icon: 'image',
      },
      {
        text: 'Data se zálohují sama po celou dobu, kdy jste přihlášení. Dřív se záloha spustila až po otevření nastavení.',
        icon: 'cloud',
      },
      {
        text: 'Smazaná cesta, výstup nebo oblast se smaže i ze zálohy a po přeinstalování se už nevrátí.',
        icon: 'check',
      },
    ],
  },
  {
    version: '3.2.0',
    date: '2026-12-14',
    title: 'Přátelé a společné session',
    highlights: [
      {
        text: 'Přidejte si kamarády kódem nebo QR kódem. Najdete to v profilu pod položkou Přátelé.',
        icon: 'star',
      },
      {
        text: 'Propojte session a uvidíte, co kdo ten den vylezl. Každý má dál svůj deník, poznámky se nesdílí.',
        icon: 'routes',
      },
      {
        text: 'Fotku cesty nebo oblasti jde nově vyfotit rovnou z aplikace, nejen vybrat z galerie.',
        icon: 'image',
      },
      {
        text: 'Přátelé vidí jen session, kterou s nimi sami propojíte. Kohokoli jde odebrat, zablokovat nebo nahlásit.',
        icon: 'eye',
      },
    ],
  },
  {
    version: '3.1.0',
    date: '2026-12-14',
    title: 'Nová ikona a spolehlivější oblasti',
    highlights: [
      {
        text: 'Aplikace má novou ikonu: mapový špendlík se skalní věží.',
        icon: 'star',
      },
      {
        text: 'Vstup do oblasti reaguje hned a po odchodu z ní už seznam oblastí nezůstává prázdný.',
        icon: 'check',
      },
      {
        text: 'Fotky cest a oblastí se načítají rychleji a ukládají se pro příště.',
        icon: 'image',
      },
      {
        text: 'Když aplikace spadne, pošle anonymní hlášení o chybě, ať ji jde opravit. Podrobnosti jsou v zásadách ochrany soukromí.',
        icon: 'warning',
      },
      {
        text: 'CragIndex je už veřejně na Google Play. Kdo je zapojený do testování, může z něj na stránce aplikace v obchodě odejít a dál dostávat běžná vydání.',
        icon: 'bell',
      },
    ],
  },
  {
    version: '3.0.0',
    date: '2026-12-02',
    title: 'Nový vzhled celé aplikace',
    highlights: [
      {
        text: 'Celá aplikace má jednotný vzhled: deník, seznamy cest, detail cesty i formuláře.',
        icon: 'star',
      },
      {
        text: 'Barvu chytu ukazuje barevná dlaždice u každé cesty, obtížnost je výrazné číslo vpravo.',
        icon: 'routes',
      },
      {
        text: 'Deník řadí výstupy po dnech a styl výstupu poznáte podle barevné ikony.',
        icon: 'history',
      },
      {
        text: 'Nové ikony v celé aplikaci a opravené přepínání stavu cesty v detailu.',
        icon: 'check',
      },
    ],
  },
  {
    version: '2.11.0',
    date: '2026-12-02',
    title: 'Opravy z testování a nové styly',
    highlights: [
      {
        text: 'Opravená chyba „Failed to schedule the notification" při zápisu výstupu a spuštění session. Výstupy se už nezapisují dvakrát.',
        icon: 'warning',
      },
      {
        text: 'Styl výstupu se předvyplní sám: poprvé flash, při opakování redpoint.',
        icon: 'check',
      },
      {
        text: 'Nové styly: Solo pro bouldery a Pinkpoint pro lanové cesty. Nabídka stylů se řídí typem cesty.',
        icon: 'routes',
      },
      {
        text: 'Když session běží jinde, obrazovka oblasti nabídne její přesun místo spuštění nové.',
        icon: 'history',
      },
      {
        text: 'Zveřejňování se načte hned a bez signálu už nehlásí, že nejste přihlášení.',
        icon: 'cloud',
      },
    ],
  },
  {
    version: '2.10.0',
    date: '2026-11-30',
    title: 'Změna uživatelského jména',
    highlights: [
      {
        text: 'Uživatelské jméno si teď změníte v Nastavení → Účet. Nové jméno se propíše i k cestám, které jste přidali, a ke komentářům.',
        icon: 'check',
      },
      {
        text: 'Jméno jde změnit i na webu na stránce Můj účet.',
        icon: 'cloud',
      },
    ],
  },
  {
    version: '2.9.1',
    date: '2026-11-26',
    title: 'Oprava přihlášení u starších účtů',
    highlights: [
      {
        text: 'Kdo se přihlásil před přejmenováním na CragIndex, tomu aplikace přestala komunikovat se serverem a tvářila se napůl odhlášená. Teď se připojí sama, bez nového přihlášení.',
        icon: 'cloud',
      },
      {
        text: 'Odhlásit se jde vždy, i když se přihlášení nepodaří ověřit na serveru.',
        icon: 'check',
      },
      {
        text: 'Když přihlášení přestane platit, aplikace vás rovnou pošle na přihlašovací obrazovku.',
        icon: 'warning',
      },
    ],
  },
  {
    version: '2.9.0',
    date: '2026-11-26',
    title: 'Jeden detail cesty a mapa i v režimu oblasti',
    highlights: [
      {
        text: 'Detail cesty je jen jeden. U cesty stažené z katalogu je deník výstupů pohromadě s hodnocením a komentáři.',
        icon: 'routes',
      },
      {
        text: 'Mapa po vstupu do oblasti nezmizí ze spodní lišty.',
        icon: 'eye',
      },
      {
        text: 'Klepnutí na oznámení o cestě z katalogu otevře její detail. Dřív zůstala obrazovka prázdná.',
        icon: 'bell',
      },
      {
        text: 'Novinka ve sledované oblasti otevře cestu rovnou, i když ji nemáte staženou.',
        icon: 'check',
      },
    ],
  },
  {
    version: '2.8.0',
    date: '2026-11-24',
    title: 'Fotky u zveřejněných cest a katalog na webu',
    highlights: [
      {
        text: 'Fotka cesty se při zveřejnění dostane do katalogu i tehdy, když návrh čeká na schválení. Dřív se v tom případě ztratila.',
        icon: 'image',
      },
      {
        text: 'Katalog cest si teď jde prohlédnout i v prohlížeči, bez aplikace a bez přihlášení.',
        icon: 'routes',
      },
      {
        text: 'Moderátoři mohou přepnout aplikaci do režimu moderace. Spodní lišta se změní na frontu návrhů a reporty.',
        icon: 'check',
      },
      {
        text: 'Obsah už se neschovává pod spodní lištou telefonu a klávesnice nepřekrývá pole, do kterých píšete.',
        icon: 'eye',
      },
    ],
  },
  {
    version: '2.7.0',
    date: '2026-11-23',
    title: 'Přihlášení přes Google',
    highlights: [
      {
        text: 'Do aplikace se jde přihlásit účtem Google, bez zakládání dalšího hesla.',
        icon: 'check',
      },
      {
        text: 'Kdo už účet má, přihlásí se Googlem ke stejným datům — páruje se podle e-mailu.',
        icon: 'cloud',
      },
    ],
  },
  {
    version: '2.6.1',
    date: '2026-11-21',
    title: 'Opravy ze zpětné vazby',
    highlights: [
      {
        text: 'Fotka cesty se při zveřejnění nahraje i do katalogu. Dřív ji autor viděl jen u sebe.',
        icon: 'image',
      },
      {
        text: 'Hledání podle polohy vždycky napíše, co našlo, a nečeká na signál donekonečna.',
        icon: 'eye',
      },
      {
        text: 'Veřejná cesta vypadá stejně jako ta vaše — se jménem, fotkou i místem — a je z ní vidět cesta k vaší kopii.',
        icon: 'routes',
      },
      {
        text: 'Zálohování se řídí samo. Z nastavení zmizely technické volby, zůstal jeden srozumitelný stav.',
        icon: 'cloud',
      },
    ],
  },
  {
    version: '2.6.0',
    date: '2026-11-21',
    title: 'Schránka zpráv a moderace v mobilu',
    highlights: [
      {
        text: 'Nahoře přibyla schránka. Chodí do ní výsledky review, novinky ve sledovaných oblastech i zprávy od správce — třeba o plánované údržbě.',
        icon: 'bell',
      },
      {
        text: 'Ve schránce je vidět, když vyjde nová verze aplikace.',
        icon: 'download',
      },
      {
        text: 'Moderátoři mohou nově rozhodovat přímo z telefonu: návrhy na zveřejnění, reporty cest, zpětná vazba a ověřování publisherů.',
        icon: 'check',
      },
    ],
  },
  {
    version: '2.5.1',
    date: '2026-11-21',
    title: 'Session je vidět pořád a barvy sedí',
    highlights: [
      {
        text: 'Běžící session je vidět v pásu nahoře na všech záložkách, dokud ji neukončíš. Odchod z oblasti ji nevypíná.',
        icon: 'history',
      },
      {
        text: 'Ukončení session se ptá na potvrzení, aby nešla zavřít omylem uprostřed lezení.',
        icon: 'check',
      },
      {
        text: 'Sjednocené barvy v celé aplikaci a lepší čitelnost v tmavém režimu.',
        icon: 'star',
      },
      {
        text: 'Na polohu se appka ptá jen tehdy, když sám klepneš na „Jsem tady“. Ne při spuštění.',
        icon: 'eye',
      },
    ],
  },
  {
    version: '2.5.0',
    date: '2026-11-21',
    title: 'Appka se řídí oblastí, ve které jsi',
    highlights: [
      {
        text: 'Úvodní obrazovka jsou oblasti, nejbližší nahoře podle polohy. Klepnutím se appka přepne do té oblasti a zjednoduší se na ni.',
        icon: 'routes',
      },
      {
        text: 'Každá oblast má rozcestník: sektory s počtem cest a kolik v nich ještě nemáš vylezeno. Na cesty v sektoru vede jedno klepnutí.',
        icon: 'check',
      },
      {
        text: 'Při vstupu do oblasti se appka jednou zeptá, jestli spustit session. Dřív se spouštěla jen v deníku.',
        icon: 'history',
      },
      {
        text: 'Nová cesta si oblast a sektor předvyplní podle místa, odkud ji zakládáš. Místo osmi klepnutí čtyři.',
        icon: 'star',
      },
      {
        text: 'Veřejné cesty z katalogu jsou přímo v seznamu cest oblasti jako přepínač Moje / Veřejné, ne ve vlastní záložce.',
        icon: 'download',
      },
      {
        text: 'Klepnutí na oblast na mapě vede na její rozcestník, ne na úpravy. Místo v detailu cesty je odkaz na sektor.',
        icon: 'filter',
      },
    ],
  },
  {
    version: '2.4.0',
    date: '2026-11-20',
    // Panel se ukazuje jen pro nainstalovanou verzi, a 2.3.0 vlastní novinky
    // nikdy neměla - proto jsou tady i ty nejviditelnější věci z ní.
    title: 'Oblast po ruce, session se ukončí sama',
    highlights: [
      {
        icon: 'routes',
        text: 'Když běží session, seznam cest se sám omezí na oblast, ve které lezete, a nahoře ukáže rozlezené sektory a nevylezené cesty tady. Omezení zrušíte jedním klepnutím.',
      },
      {
        icon: 'eye',
        text: 'Při spuštění session vám appka podle polohy nabídne nejbližší oblast, takže ji nemusíte hledat v celém seznamu.',
      },
      {
        icon: 'history',
        text: 'Zapomenutá session se ukončí sama. Po pěti hodinách bez zápisu se ozve „Lezeš ještě?" a po dvanácti se uzavře k poslednímu výstupu, ne k tomu, kdy jste si to uvědomili.',
      },
      {
        icon: 'download',
        text: 'Nový offline balíček oblasti: jedním klepnutím v detailu oblasti se předstáhnou data cest i fotky. Pod skalami pak appka nepotřebuje signál. Stažené balíčky spravujete v Nastavení → Synchronizace.',
      },
      {
        icon: 'check',
        text: 'U veřejných cest jde jedním klikem potvrdit nebo rozporovat existenci, obtížnost a lokaci. Nemusíte kvůli tomu podávat návrh úpravy.',
      },
      {
        icon: 'bell',
        text: 'Notifikace mají vlastní centrum: filtry podle stavu i typu, hledání, řazení po dnech, archiv a dotahování starších.',
      },
      {
        icon: 'star',
        text: 'V profilu najdete svoji reputaci publishera — kolik návrhů vám prošlo a co zlepšit, aby vás moderátoři ověřili.',
      },
      {
        icon: 'warning',
        text: 'Opravené push notifikace na Androidu, hlášky z nich česky a upozornění na starou verzi už není zeď přes celou appku. Katalog se dá filtrovat podle sektoru.',
      },
    ],
  },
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
