const { resetStore } = require('./store');

resetStore()
  .then(({ storeFilePath }) => {
    console.log(`[sync-server] store reset: ${storeFilePath}`);
  })
  .catch((error) => {
    console.error('[sync-server] reset failed');
    console.error(error);
    process.exitCode = 1;
  });
