'use strict';

const cron = require('node-cron');
const config = require('../config');
const { runReminderCheck } = require('./notifications');

/**
 * Start the daily expiration reminder job.
 * Time comes from REMINDER_CRON (HH:MM). The job only sends when notifications
 * are enabled in Admin Settings and SMTP credentials are configured.
 */
function startReminderScheduler() {
  if (!config.scheduler.enabled) {
    console.log('[scheduler] Reminder scheduler disabled (REMINDER_SCHEDULER_ENABLED=false).');
    return null;
  }

  const [hourText, minuteText] = String(config.scheduler.cronTime).split(':');
  const hour = Number(hourText);
  const minute = Number(minuteText);

  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    console.warn('[scheduler] Invalid REMINDER_CRON value; expected HH:MM. Scheduler not started.');
    return null;
  }

  const expression = `${minute} ${hour} * * *`;
  const task = cron.schedule(expression, async () => {
    console.log(`[scheduler] Running daily certificate reminder check (${expression})...`);
    try {
      const result = await runReminderCheck();
      console.log(`[scheduler] ${result.reason}`);
      if (result.errors.length) {
        for (const error of result.errors) console.error('[scheduler] ' + error);
      }
    } catch (error) {
      console.error('[scheduler] Reminder check failed:', error);
    }
  }, { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });

  console.log(`[scheduler] Daily reminder check scheduled at ${config.scheduler.cronTime} (${Intl.DateTimeFormat().resolvedOptions().timeZone}).`);
  return task;
}

module.exports = { startReminderScheduler };
