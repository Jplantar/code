'use strict';

const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const { execFile, get, run, all } = require('./index');
const config = require('../config');
const path = require('node:path');

/** Create the schema if it does not exist, then apply small in-place upgrades. */
function migrate() {
  execFile(path.join(__dirname, 'schema.sql'));

  // Older databases were created before categories supported a validity unit.
  const columns = all('PRAGMA table_info(certificate_categories)').map((column) => column.name);
  if (!columns.includes('validity_unit')) {
    run(`ALTER TABLE certificate_categories
         ADD COLUMN validity_unit TEXT NOT NULL DEFAULT 'months'
         CHECK (validity_unit IN ('days', 'months'))`);
  }
}

function findAdminByEmailOrUsername(identifier) {
  return get(
    `SELECT * FROM admins
     WHERE email = :identifier COLLATE NOCASE
        OR username = :identifier COLLATE NOCASE
     LIMIT 1`,
    { identifier }
  );
}

function countAdmins() {
  return get('SELECT COUNT(*) AS total FROM admins').total;
}

/**
 * Ensure at least one admin exists.
 * Credentials come from environment variables; otherwise a random password is
 * generated and printed once to the console (never hardcoded in source).
 */
async function ensureDefaultAdmin({ quiet = false } = {}) {
  if (countAdmins() > 0) {
    if (!quiet) console.log('[db] Admin account(s) already exist - skipping bootstrap.');
    return null;
  }

  const email = config.admin.email;
  const username = config.admin.username || 'admin';
  const password = config.admin.password || crypto.randomBytes(9).toString('base64url');
  const generated = !config.admin.password;

  if (!email) {
    // An email is required. In development fall back to a local placeholder.
    if (config.isProduction) {
      throw new Error('ADMIN_EMAIL must be provided to bootstrap the first admin account.');
    }
  }

  const finalEmail = email || 'admin@tvet.local';
  const hash = await bcrypt.hash(password, 12);

  try {
    run(
      `INSERT INTO admins (full_name, email, username, password_hash)
       VALUES (:full_name, :email, :username, :password_hash)`,
      {
        full_name: config.admin.name || 'System Administrator',
        email: finalEmail,
        username,
        password_hash: hash
      }
    );
  } catch (error) {
    if (String(error.message).includes('UNIQUE')) return null;
    throw error;
  }

  if (!quiet) {
    console.log('\n============================================================');
    console.log('  FIRST-RUN ADMIN ACCOUNT CREATED');
    console.log('  Email    : ' + finalEmail);
    console.log('  Username : ' + username);
    if (generated) {
      console.log('  Password : ' + password);
      console.log('  >> Save this password now. It will not be shown again.');
    } else {
      console.log('  Password : (value of ADMIN_PASSWORD in your .env file)');
    }
    console.log('  Change it after logging in via Admin Settings.');
    console.log('============================================================\n');
  }

  return { email: finalEmail, username, password: generated ? password : null };
}

/** Small key/value settings helpers. */
function getSetting(key, fallback = '') {
  const row = get('SELECT value FROM settings WHERE key = :key', { key });
  return row ? row.value : fallback;
}

function setSetting(key, value) {
  run(
    `INSERT INTO settings (key, value, updated_at) VALUES (:key, :value, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = :value, updated_at = datetime('now')`,
    { key, value: String(value) }
  );
}

function getSettingsObject() {
  const rows = all('SELECT key, value FROM settings');
  return Object.fromEntries(rows.map((row) => [row.key, row.value]));
}

module.exports = {
  migrate,
  findAdminByEmailOrUsername,
  countAdmins,
  ensureDefaultAdmin,
  getSetting,
  setSetting,
  getSettingsObject
};
