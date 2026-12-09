'use strict';

require('dotenv').config();

const config = require('./src/config');
const { createApp } = require('./src/app');
const { migrate, ensureDefaultAdmin } = require('./src/db/helpers');
const { startReminderScheduler } = require('./src/lib/scheduler');

(async () => {
  try {
    // Create the schema and bootstrap the first admin when needed.
    migrate();
    await ensureDefaultAdmin();

    const { app } = createApp();
    startReminderScheduler();

    app.listen(config.port, () => {
      console.log(`\nTVET Trainer Certification Monitoring System`);
      console.log(`Environment : ${config.env}`);
      console.log(`Database    : ${config.databasePath}`);
      console.log(`Admin login : http://localhost:${config.port}/login`);
      console.log(`Health check: http://localhost:${config.port}/health\n`);
    });
  } catch (error) {
    console.error('[startup] Failed to start the application:', error);
    process.exit(1);
  }
})();
