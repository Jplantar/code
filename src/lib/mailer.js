'use strict';

const nodemailer = require('nodemailer');
const { getSmtpConfig } = require('./mail-settings');
const { formatDate } = require('./format');
const { daysUntil } = require('./status');

let transporter = null;
let transporterKey = '';

function looksLikePlaceholder(value) {
  return /your-address|your-16-character|replace-with/i.test(String(value || ''));
}

function isConfigured() {
  const { user, pass } = getSmtpConfig();
  return Boolean(user && pass && !looksLikePlaceholder(user) && !looksLikePlaceholder(pass));
}

function getTransporter() {
  const smtp = getSmtpConfig();
  if (!smtp.user || !smtp.pass || looksLikePlaceholder(smtp.user) || looksLikePlaceholder(smtp.pass)) {
    return null;
  }

  // Rebuild the connection pool when the sender settings change in Admin Settings,
  // so no server restart is required.
  const signature = [smtp.host, smtp.port, smtp.secure, smtp.user, smtp.pass].join('\u0000');
  if (!transporter || transporterKey !== signature) {
    transporter = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      auth: { user: smtp.user, pass: smtp.pass },
      pool: true,
      maxConnections: 2,
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 30000
    });
    transporterKey = signature;
  }
  return transporter;
}

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fromAddress() {
  const smtp = getSmtpConfig();
  return `"${String(smtp.fromName || '').replace(/"/g, '')}" <${smtp.user}>`;
}

// Replies to reminders/tests go to the admin inbox, not the automated sender.
function replyToAddress() {
  const smtp = getSmtpConfig();
  return String(smtp.replyTo || '').trim() || undefined;
}

function reminderContent({ trainerName, categoryName, certificateNumber, expirationDate, trainerEmail }) {
  const days = daysUntil(expirationDate);
  const subject = `Certificate renewal reminder: ${trainerName} — ${categoryName} (expires ${formatDate(expirationDate)})`;

  const text = [
    'TVET TRAINER CERTIFICATION MONITORING SYSTEM',
    '',
    'CERTIFICATE EXPIRATION REMINDER',
    '',
    `Trainer            : ${trainerName}`,
    `Certificate category: ${categoryName}`,
    `Certificate number : ${certificateNumber}`,
    `Expiration date    : ${formatDate(expirationDate)}`,
    `Days remaining     : ${days === null ? '—' : Math.max(days, 0)}`,
    '',
    'This certificate will expire within three (3) months. Please begin the renewal process',
    'with the relevant TVET authority to avoid a lapse in certification.',
    '',
    trainerEmail ? `Trainer email on record: ${trainerEmail}` : '',
    '',
    'This is an automated reminder from the TVET Trainer Certification Monitoring System.',
    'Replies to this email will be sent to the TVET administrator.'
  ].filter(Boolean).join('\n');

  const html = `<!doctype html>
<html><body style="margin:0;padding:0;background:#f3f6fb;font-family:Arial,Helvetica,sans-serif;color:#1e293b;">
  <div style="max-width:600px;margin:24px auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;">
    <div style="background:linear-gradient(135deg,#002147,#0038a8);padding:24px 28px;color:#ffffff;">
      <div style="font-size:12px;letter-spacing:1.5px;text-transform:uppercase;opacity:.8;">TVET Certification Monitoring</div>
      <h1 style="margin:8px 0 0;font-size:21px;font-weight:700;">Certificate expiration reminder</h1>
    </div>
    <div style="padding:26px 28px;">
      <p style="margin:0 0 18px;font-size:15px;line-height:1.6;">
        This is a reminder that the following trainer certificate expires within <strong>three months</strong>.
      </p>
      <table role="presentation" style="width:100%;border-collapse:collapse;font-size:14px;">
        <tr><td style="padding:9px 0;color:#64748b;width:42%;">Trainer</td><td style="padding:9px 0;font-weight:600;">${escapeHtml(trainerName)}</td></tr>
        <tr><td style="padding:9px 0;color:#64748b;">Certificate category</td><td style="padding:9px 0;font-weight:600;">${escapeHtml(categoryName)}</td></tr>
        <tr><td style="padding:9px 0;color:#64748b;">Certificate number</td><td style="padding:9px 0;">${escapeHtml(certificateNumber)}</td></tr>
        <tr><td style="padding:9px 0;color:#64748b;">Expiration date</td><td style="padding:9px 0;font-weight:600;color:#b45309;">${escapeHtml(formatDate(expirationDate))}</td></tr>
        <tr><td style="padding:9px 0;color:#64748b;">Days remaining</td><td style="padding:9px 0;">${days === null ? '—' : Math.max(days, 0)}</td></tr>
      </table>
      <div style="margin:22px 0 0;padding:14px 16px;border-left:4px solid #0f9d76;background:#ecfdf5;border-radius:6px;font-size:14px;line-height:1.6;">
        Please begin the renewal process with the relevant TVET authority before the expiration date to avoid a lapse in certification.
      </div>
    </div>
    <div style="padding:16px 28px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;">
      Automated reminder from the TVET Trainer Certification Monitoring System. Replies to this email will be sent to the TVET administrator.
    </div>
  </div>
</body></html>`;

  return { subject, text, html };
}

/**
 * Send a reminder for one certificate (does not record history).
 * @returns {Promise<{ok:boolean, messageId?:string, error?:string}>}
 */
async function sendReminder(recipient, certificate) {
  const mailer = getTransporter();
  if (!mailer) return { ok: false, error: 'SMTP is not configured. Set the sender email and app password in Admin Settings.' };

  const content = reminderContent({
    trainerName: certificate.full_name,
    categoryName: certificate.category_name,
    certificateNumber: certificate.certificate_number,
    expirationDate: certificate.expiration_date,
    trainerEmail: certificate.trainer_email
  });

  try {
    const info = await mailer.sendMail({
      from: fromAddress(),
      to: recipient,
      replyTo: replyToAddress(),
      subject: content.subject,
      text: content.text,
      html: content.html
    });
    return { ok: true, messageId: info.messageId, subject: content.subject, message: content.text };
  } catch (error) {
    return { ok: false, error: error.message, subject: content.subject, message: content.text };
  }
}

/** Send a test email to verify SMTP credentials. */
async function sendTestEmail(recipient) {
  const mailer = getTransporter();
  if (!mailer) {
    return { ok: false, error: 'SMTP is not configured. Set the sender email and app password in Admin Settings first.' };
  }

  try {
    await mailer.verify();
    const info = await mailer.sendMail({
      from: fromAddress(),
      to: recipient,
      replyTo: replyToAddress(),
      subject: 'TVET Certification Monitoring — test email',
      text: [
        'TVET TRAINER CERTIFICATION MONITORING SYSTEM',
        '',
        'SMTP CONFIGURATION TEST',
        '',
        'This is a test email from the TVET Trainer Certification Monitoring System.',
        'If you received it, your Gmail SMTP configuration is working correctly and',
        'expiration reminders can be delivered.',
        '',
        'Replies to this email will be sent to the TVET administrator.'
      ].join('\n'),
      html: `<!doctype html>
<html><body style="margin:0;padding:0;background:#f3f6fb;font-family:Arial,Helvetica,sans-serif;color:#1e293b;">
  <div style="max-width:600px;margin:24px auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;">
    <div style="background:linear-gradient(135deg,#002147,#0038a8);padding:24px 28px;color:#ffffff;">
      <div style="font-size:12px;letter-spacing:1.5px;text-transform:uppercase;opacity:.8;">TVET Certification Monitoring</div>
      <h1 style="margin:8px 0 0;font-size:21px;font-weight:700;">SMTP test successful</h1>
    </div>
    <div style="padding:26px 28px;">
      <p style="margin:0 0 16px;font-size:15px;line-height:1.6;">This is a test email from the <strong>TVET Trainer Certification Monitoring System</strong>.</p>
      <div style="margin:0;padding:14px 16px;border-left:4px solid #0f9d76;background:#ecfdf5;border-radius:6px;font-size:14px;line-height:1.6;">
        If you received this message, your Gmail SMTP configuration is working correctly and expiration reminders can be delivered.
      </div>
      <p style="margin:18px 0 0;font-size:13px;line-height:1.6;color:#475569;">Replies to this email will be sent to the TVET administrator.</p>
    </div>
    <div style="padding:16px 28px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;">
      Automated test message from the TVET Trainer Certification Monitoring System · Sent ${escapeHtml(new Date().toISOString())}
    </div>
  </div>
</body></html>`
    });
    return { ok: true, messageId: info.messageId };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

module.exports = { isConfigured, sendReminder, sendTestEmail, escapeHtml, reminderContent };
