'use strict';

/**
 * Run the expiration reminder check from the command line.
 * Useful for cron jobs or manual checks outside the web UI.
 *
 * Usage: npm run send-reminders
 * Exit code 0 when the run completes and nothing failed, 1 otherwise.
 */

require('dotenv').config();

const { runReminderCheck } = require('../src/lib/notifications');

(async () => {
  try {
    const result = await runReminderCheck();

    if (!result.configured) {
      console.warn(`[reminders] ${result.reason}`);
      process.exitCode = 1;
      return;
    }

    console.log('[reminders] Check complete');
    console.log(`  Checked : ${result.checked}`);
    console.log(`  Sent    : ${result.sent}`);
    console.log(`  Skipped : ${result.skipped}`);
    console.log(`  Failed  : ${result.failed}`);
    console.log(`  Summary : ${result.reason}`);

    if (result.failed > 0) {
      for (const message of result.errors) console.error(`  - ${message}`);
      process.exitCode = 1;
    }
  } catch (error) {
    console.error('[reminders] Failed:', error && error.stack ? error.stack : error);
    process.exitCode = 1;
  }
})();
