'use strict';

/**
 * SMTP settings that can be edited from Admin Settings.
 *
 * Values are stored in the `settings` table. The app password is encrypted with
 * AES-256-GCM before it is written. The encryption key comes from
 * MAIL_ENCRYPTION_KEY when set, otherwise a generated key file at
 * data/.mail-key (git-ignored) is used.
 *
 * Resolution order for the effective connection:
 *   database value (Admin Settings)  >  environment (.env)  >  built-in default
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const config = require('../config');
const { getSetting, setSetting, getSettingsObject } = require('../db/helpers');

const KEY_FILE = path.join(config.dataDir, '.mail-key');
const PREFIX = 'v1';

let cachedKey = null;

function loadKey() {
  const fromEnv = process.env.MAIL_ENCRYPTION_KEY;
  if (fromEnv) {
    const hex = Buffer.from(fromEnv, 'hex');
    if (hex.length === 32) return hex;
    const b64 = Buffer.from(fromEnv, 'base64');
    if (b64.length === 32) return b64;
    throw new Error('MAIL_ENCRYPTION_KEY must be 32 bytes (64 hex characters or base64).');
  }

  try {
    const stored = fs.readFileSync(KEY_FILE, 'utf8').trim();
    const buf = Buffer.from(stored, 'hex');
    if (buf.length === 32) return buf;
  } catch {
    // Generate below when the file does not exist yet.
  }

  const key = crypto.randomBytes(32);
  fs.mkdirSync(config.dataDir, { recursive: true });
  fs.writeFileSync(KEY_FILE, key.toString('hex'), { mode: 0o600 });
  try { fs.chmodSync(KEY_FILE, 0o600); } catch { /* ignorable on Windows */ }
  return key;
}

function encryptionKey() {
  if (!cachedKey) cachedKey = loadKey();
  return cachedKey;
}

function encryptSecret(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [PREFIX, iv.toString('base64url'), tag.toString('base64url'), encrypted.toString('base64url')].join('.');
}

function decryptSecret(payload) {
  try {
    const [prefix, ivB64, tagB64, dataB64] = String(payload).split('.');
    if (prefix !== PREFIX || !ivB64 || !tagB64 || !dataB64) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(ivB64, 'base64url'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
    const decrypted = Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64url')), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    // Wrong/missing key or corrupted value: callers fall back to the environment.
    return null;
  }
}

/** Effective SMTP connection used by the mailer. */
function getSmtpConfig() {
  const stored = getSettingsObject();
  const env = config.smtp;

  const host = (stored.smtp_host || env.host || 'smtp.gmail.com').trim();
  const port = Number(stored.smtp_port || env.port || 465);
  const secure = stored.smtp_secure === undefined || stored.smtp_secure === ''
    ? env.secure
    : stored.smtp_secure === '1';
  const user = String(stored.smtp_user || env.user || '').trim();
  const fromName = String(stored.smtp_from_name || env.fromName || '').trim();

  let pass = env.pass || '';
  let passwordSource = pass ? 'environment' : 'none';
  if (stored.smtp_pass_enc) {
    const decrypted = decryptSecret(stored.smtp_pass_enc);
    if (decrypted) {
      pass = decrypted;
      passwordSource = 'database';
    }
  }

  let source = 'environment';
  if (stored.smtp_user) source = 'database';
  else if (!env.user) source = 'none';

  // Replies should reach the admin inbox. Priority:
  //   explicit reply-to setting > admin notification email > environment default.
  const notificationEmail = String(stored.notification_email || env.notificationEmail || '').trim();
  const replyTo = String(stored.reply_to_email || notificationEmail || env.replyTo || '').trim();

  return {
    host,
    port: Number.isFinite(port) && port > 0 ? port : 465,
    secure,
    user,
    pass,
    fromName: fromName || 'TVET Certification Monitoring',
    notificationEmail,
    replyTo,
    source,
    passwordSource
  };
}

function hasStoredPassword() {
  return Boolean(getSetting('smtp_pass_enc', ''));
}

function saveSmtpSettings({ host, port, secure, user, fromName, password }) {
  setSetting('smtp_host', host);
  setSetting('smtp_port', String(port));
  setSetting('smtp_secure', secure ? '1' : '0');
  setSetting('smtp_user', user);
  setSetting('smtp_from_name', fromName);
  if (password) {
    setSetting('smtp_pass_enc', encryptSecret(password));
  }
}

function clearStoredPassword() {
  setSetting('smtp_pass_enc', '');
}

module.exports = {
  getSmtpConfig,
  saveSmtpSettings,
  clearStoredPassword,
  hasStoredPassword,
  encryptSecret,
  decryptSecret
};
