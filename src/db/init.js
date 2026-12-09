'use strict';

/**
 * Initialise the database schema and bootstrap the first admin account.
 * Usage: npm run db:init
 */
const { migrate, ensureDefaultAdmin } = require('./helpers');
const config = require('../config');

(async () => {
  try {
    migrate();
    console.log('[db] Schema ready at ' + config.databasePath);
    await ensureDefaultAdmin();
    console.log('[db] Initialisation complete.');
    process.exit(0);
  } catch (error) {
    console.error('[db] Initialisation failed:', error);
    process.exit(1);
  }
})();
