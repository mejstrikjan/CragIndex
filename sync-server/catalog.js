const path = require('node:path');

const CATALOG_FILE_PATH = path.join(__dirname, 'public-route-library.json');

function getPublicRouteCatalog(query = '') {
  delete require.cache[CATALOG_FILE_PATH];
  const items = require(CATALOG_FILE_PATH);
  const needle = query.trim().toLowerCase();

  if (!needle) {
    return items;
  }

  return items.filter((item) => {
    const haystack = [
      item.route?.name,
      item.route?.description,
      item.area?.name,
      item.crag?.name,
      item.sector?.name,
      item.source,
    ]
      .filter((value) => typeof value === 'string' && value.trim())
      .join(' ')
      .toLowerCase();

    return haystack.includes(needle);
  });
}

module.exports = {
  getPublicRouteCatalog,
};
