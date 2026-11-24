/**
 * Sdílená cache DOM prvků adminu.
 *
 * Plní se jednou při startu v `app.js` (`cacheElements`), čtou ji všechny
 * agendy. Je to vlastní modul schválně: kdyby objekt žil v `app.js`, musely by
 * ho agendy importovat odtud, a `app.js` už je importuje — kruh by sice ES
 * moduly unesly, ale čtení by bylo horší.
 *
 * Objekt je `const`, protože se nikdy nenahrazuje, jen plní klíči.
 */
export const elements = {};
