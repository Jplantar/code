'use strict';

const { all, get, run } = require('../db');
const { getSetting } = require('../db/helpers');
const config = require('../config');
const { todayISO, addMonths } = require('./status');
const { sendReminder, isConfigured } = require('./mailer');

function resolveRecipient() {
  const stored = String(getSetting('notification_email', '') || '').trim();
  if (stored) return stored;
  if (config.smtp.notificationEmail) return config.smtp.notificationEmail;
  const admin = get('SELECT email FROM admins ORDER BY id ASC LIMIT 1');
  return admin ? admin.email : '';
}

function upcomingCandidates() {
  const today = todayISO();
  const windowEnd = todayISO(addMonths(new Date(), config.statusWindowMonths));

  return all(
    `SELECT c.id, c.certificate_number, c.expiration_date,
            t.full_name, t.trainer_code, t.email AS trainer_email,
            cat.name AS category_name,
            en.status AS existing_status, en.sent_at AS existing_sent_at
     FROM certificates c
     JOIN trainers t ON t.id = c.trainer_id
     JOIN certificate_categories cat ON cat.id = c.category_id
     LEFT JOIN email_notifications en
       ON en.certificate_id = c.id
      AND en.notification_type = 'expiry_reminder'
      AND en.period_key = c.expiration_date
     WHERE date(c.expiration_date) >= date(:today)
       AND date(c.expiration_date) <= date(:window_end)
     ORDER BY date(c.expiration_date) ASC, t.full_name ASC`,
    { today, window_end: windowEnd }
  );
}

function recordNotification(certificateId, recipient, result) {
  run(
    `INSERT INTO email_notifications
       (certificate_id, recipient_email, notification_type, period_key, subject, body, status, error_message, sent_at)
     SELECT :certificate_id, :recipient, 'expiry_reminder', expiration_date, :subject, :body, :status, :error, :sent_at
     FROM certificates WHERE id = :certificate_id
     ON CONFLICT(certificate_id, notification_type, period_key) DO UPDATE SET
       recipient_email = excluded.recipient_email,
       subject = excluded.subject,
       body = excluded.body,
       status = excluded.status,
       error_message = excluded.error_message,
       sent_at = excluded.sent_at,
       updated_at = datetime('now')`,
    {
      certificate_id: certificateId,
      recipient,
      subject: result.subject || 'Certificate expiration reminder',
      body: result.message || '',
      status: result.ok ? 'sent' : 'failed',
      error: result.ok ? null : (result.error || 'Unknown error'),
      sent_at: result.ok ? new Date().toISOString() : null
    }
  );
}

/**
 * Per-client delivery: each certificate goes to the trainer's own email.
 * If the trainer has no email on record, fall back to the configured recipient.
 */
function reminderRecipient(certificate, fallback) {
  const clientEmail = String((certificate && certificate.trainer_email) || '').trim();
  if (clientEmail) return clientEmail;
  return String(fallback || '').trim();
}

/**
 * Run the expiration reminder job.
 * Sends one reminder per certificate per expiration period to that trainer's
 * own email (or the fallback recipient). Duplicates are prevented by the unique
 * constraint on (certificate_id, type, period_key).
 */
async function runReminderCheck({ respectEnabled = true } = {}) {
  const fallbackRecipient = resolveRecipient();
  const result = {
    configured: isConfigured(),
    checked: 0,
    sent: 0,
    skipped: 0,
    failed: 0,
    missingRecipient: 0,
    errors: [],
    recipient: fallbackRecipient,
    perClient: true,
    reason: ''
  };

  if (!result.configured) {
    result.reason = 'Gmail SMTP is not configured. Set the sender email and app password in Admin Settings → Email sender (SMTP).';
    return result;
  }

  if (respectEnabled && getSetting('notifications_enabled', '1') !== '1') {
    result.reason = 'Email notifications are disabled in Admin Settings.';
    return result;
  }

  const candidates = upcomingCandidates();
  result.checked = candidates.length;

  for (const certificate of candidates) {
    if (certificate.existing_status === 'sent') {
      result.skipped += 1;
      continue;
    }

    const recipient = reminderRecipient(certificate, fallbackRecipient);
    if (!recipient) {
      result.missingRecipient += 1;
      result.failed += 1;
      result.errors.push(`${certificate.certificate_number}: no client email on record and no fallback recipient configured.`);
      continue;
    }

    const sendResult = await sendReminder(recipient, certificate);
    try {
      recordNotification(certificate.id, recipient, sendResult);
    } catch (error) {
      result.errors.push(`${certificate.certificate_number}: email sent but history could not be saved (${error.message}).`);
    }

    if (sendResult.ok) {
      result.sent += 1;
    } else {
      result.failed += 1;
      result.errors.push(`${certificate.certificate_number}: ${sendResult.error}`);
    }
  }

  if (!result.reason) {
    if (result.checked === 0) {
      result.reason = 'No certificates are due for a reminder right now.';
    } else {
      const parts = [`${result.sent} reminder(s) sent to clients`];
      if (result.skipped) parts.push(`${result.skipped} already notified`);
      if (result.failed) parts.push(`${result.failed} failed`);
      result.reason = `${parts.join(', ')}.`;
    }
  }

  return result;
}

function listNotifications({ status = '', search = '', limit = 10, offset = 0 } = {}) {
  const where = [];
  const params = {};
  if (status === 'sent' || status === 'failed') {
    where.push('en.status = :status');
    params.status = status;
  }
  if (search) {
    where.push('(t.full_name LIKE :search OR c.certificate_number LIKE :search OR cat.name LIKE :search OR en.recipient_email LIKE :search)');
    params.search = `%${search}%`;
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const rows = all(
    `SELECT en.*, c.certificate_number, c.expiration_date, t.full_name, t.trainer_code, cat.name AS category_name
     FROM email_notifications en
     JOIN certificates c ON c.id = en.certificate_id
     JOIN trainers t ON t.id = c.trainer_id
     JOIN certificate_categories cat ON cat.id = c.category_id
     ${whereSql}
     ORDER BY en.created_at DESC, en.id DESC
     LIMIT :limit OFFSET :offset`,
    { ...params, limit, offset }
  );

  const total = get(
    `SELECT COUNT(*) AS total
     FROM email_notifications en
     JOIN certificates c ON c.id = en.certificate_id
     JOIN trainers t ON t.id = c.trainer_id
     JOIN certificate_categories cat ON cat.id = c.category_id
     ${whereSql}`,
    params
  ).total;

  return { rows, total };
}

function notificationStats() {
  return get(
    `SELECT
       COUNT(*) AS total,
       COALESCE(SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END), 0) AS sent,
       COALESCE(SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END), 0) AS failed
     FROM email_notifications`
  );
}

module.exports = {
  runReminderCheck,
  upcomingCandidates,
  listNotifications,
  notificationStats,
  resolveRecipient,
  reminderRecipient
};
