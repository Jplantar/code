'use strict';

const path = require('node:path');
const crypto = require('node:crypto');
require('dotenv').config();

const ROOT_DIR = path.resolve(__dirname, '..');

function bool(value, fallback = false) {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

const env = process.env.NODE_ENV || 'development';
const isProduction = env === 'production';

let sessionSecret = process.env.SESSION_SECRET;
if (!sessionSecret || sessionSecret.includes('replace-with')) {
  if (isProduction) {
    throw new Error('SESSION_SECRET must be set to a strong random value in production.');
  }
  sessionSecret = crypto.randomBytes(48).toString('hex');
  // eslint-disable-next-line no-console
  console.warn('[config] SESSION_SECRET not set - using an ephemeral development secret.');
}

const config = {
  env,
  isProduction,
  port: Number(process.env.PORT || 3000),
  rootDir: ROOT_DIR,
  viewDir: path.join(ROOT_DIR, 'views'),
  publicDir: path.join(ROOT_DIR, 'public'),
  uploadDir: path.join(ROOT_DIR, 'uploads', 'certificates'),
  dataDir: path.join(ROOT_DIR, 'data'),
  databasePath: path.resolve(ROOT_DIR, process.env.DATABASE_PATH || 'data/tvet.sqlite'),
  sessionSecret,
  sessionMaxAgeMs: 1000 * 60 * 60 * 8,
  admin: {
    name: process.env.ADMIN_NAME || 'System Administrator',
    email: (process.env.ADMIN_EMAIL || '').trim(),
    username: (process.env.ADMIN_USERNAME || 'admin').trim(),
    password: process.env.ADMIN_PASSWORD || ''
  },
  smtp: {
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number(process.env.SMTP_PORT || 465),
    secure: bool(process.env.SMTP_SECURE, true),
    user: (process.env.SMTP_USER || '').trim(),
    pass: process.env.SMTP_PASS || '',
    fromName: process.env.MAIL_FROM_NAME || 'TVET Certification Monitoring',
    notificationEmail: (process.env.ADMIN_NOTIFICATION_EMAIL || '').trim(),
    // Where replies to notification emails should go. Falls back to the admin
    // notification inbox when not set.
    replyTo: (process.env.REPLY_TO_EMAIL || process.env.ADMIN_NOTIFICATION_EMAIL || '').trim()
  },
  scheduler: {
    enabled: bool(process.env.REMINDER_SCHEDULER_ENABLED, true),
    cronTime: process.env.REMINDER_CRON || '08:00'
  },
  upload: {
    maxBytes: 5 * 1024 * 1024,
    allowedMimeTypes: [
      'application/pdf',
      'image/jpeg',
      'image/png',
      'image/webp'
    ],
    allowedExtensions: ['.pdf', '.jpg', '.jpeg', '.png', '.webp']
  },
  statusWindowMonths: 3
};

module.exports = config;
