const { resetStore } = require('./store');

resetStore()
  .then(({ target }) => {
    console.log(`[sync-server] database reset: ${target}`);
  })
  .catch((error) => {
    console.error('[sync-server] reset failed');
    console.error(error);
    process.exitCode = 1;
  });
