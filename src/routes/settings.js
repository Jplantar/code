'use strict';

const express = require('express');
const bcrypt = require('bcryptjs');
const { get, run } = require('../db');
const { getSettingsObject, setSetting } = require('../db/helpers');
const { settingsSchema, passwordSchema, smtpSchema, validate } = require('../lib/validation');
const { isConfigured } = require('../lib/mailer');
const { getSmtpConfig, saveSmtpSettings, hasStoredPassword } = require('../lib/mail-settings');
const { setFlash } = require('../lib/flash');
const config = require('../config');

const router = express.Router();

function renderSettings(req, res, { errors = {}, smtpErrors = {}, status = 200, values = {}, smtpValues = {} } = {}) {
  const settings = getSettingsObject();
  const admin = get('SELECT * FROM admins WHERE id = :id', { id: req.admin.id });
  const smtpConfig = getSmtpConfig();

  res.status(status).render('settings/index', {
    pageTitle: 'Admin Settings',
    activeNav: 'settings',
    settings,
    admin,
    errors,
    smtpErrors,
    values,
    smtpConfigured: isConfigured(),
    smtp: {
      host: smtpValues.host !== undefined ? smtpValues.host : smtpConfig.host,
      port: smtpValues.port !== undefined ? smtpValues.port : smtpConfig.port,
      secure: smtpValues.secure !== undefined ? smtpValues.secure === '1' : smtpConfig.secure,
      user: smtpValues.user !== undefined ? smtpValues.user : smtpConfig.user,
      fromName: smtpValues.fromName !== undefined ? smtpValues.fromName : smtpConfig.fromName,
      hasPassword: hasStoredPassword() || Boolean(smtpConfig.pass),
      passwordSource: smtpConfig.passwordSource,
      source: smtpConfig.source,
      replyTo: smtpConfig.replyTo
    },
    uploadLimit: config.upload.maxBytes,
    schedulerEnabled: config.scheduler.enabled,
    schedulerTime: config.scheduler.cronTime
  });
}

router.get('/', (req, res) => {
  renderSettings(req, res);
});

router.post('/profile', (req, res) => {
  const values = {
    full_name: String(req.body.full_name || ''),
    email: String(req.body.email || ''),
    username: String(req.body.username || ''),
    org_name: String(req.body.org_name || ''),
    notification_email: String(req.body.notification_email || ''),
    notifications_enabled: req.body.notifications_enabled === '0' ? '0' : '1'
  };

  const validation = validate(settingsSchema, req.body);
  if (!validation.success) {
    return renderSettings(req, res, { errors: validation.errors, status: 422, values });
  }

  const data = validation.data;
  const emailTaken = get(
    'SELECT id FROM admins WHERE email = :email COLLATE NOCASE AND id <> :id',
    { email: data.email, id: req.admin.id }
  );
  const usernameTaken = get(
    'SELECT id FROM admins WHERE username = :username COLLATE NOCASE AND id <> :id',
    { username: data.username, id: req.admin.id }
  );
  if (emailTaken || usernameTaken) {
    return renderSettings(req, res, {
      status: 422,
      values,
      errors: {
        ...(emailTaken ? { email: 'This email is already used by another admin.' } : {}),
        ...(usernameTaken ? { username: 'This username is already used by another admin.' } : {})
      }
    });
  }

  run(
    `UPDATE admins SET full_name = :full_name, email = :email, username = :username, updated_at = datetime('now')
     WHERE id = :id`,
    { id: req.admin.id, full_name: data.full_name, email: data.email, username: data.username }
  );

  setSetting('org_name', data.org_name);
  setSetting('notification_email', data.notification_email);
  setSetting('notifications_enabled', data.notifications_enabled);

  setFlash(req, 'success', 'Admin profile and system settings saved.');
  res.redirect('/settings');
});

router.post('/smtp', (req, res) => {
  const smtpValues = {
    host: String(req.body.smtp_host || ''),
    port: String(req.body.smtp_port || ''),
    secure: req.body.smtp_secure === '0' ? '0' : '1',
    user: String(req.body.smtp_user || ''),
    fromName: String(req.body.smtp_from_name || '')
  };

  const validation = validate(smtpSchema, req.body);
  if (!validation.success) {
    return renderSettings(req, res, { status: 422, smtpErrors: validation.errors, smtpValues });
  }

  const data = validation.data;
  // Gmail shows App Passwords in groups of four; spaces are not part of the code.
  const password = String(data.smtp_password || '').replace(/\s+/g, '');

  saveSmtpSettings({
    host: data.smtp_host,
    port: data.smtp_port,
    secure: data.smtp_secure === '1',
    user: data.smtp_user,
    fromName: data.smtp_from_name,
    password
  });

  setFlash(req, 'success', 'Email sender settings saved. Use Run check now in Notifications to confirm delivery.');
  res.redirect('/settings#smtp-settings');
});

router.post('/password', async (req, res, next) => {
  try {
    const validation = validate(passwordSchema, req.body);
    if (!validation.success) {
      return renderSettings(req, res, { errors: validation.errors, status: 422 });
    }

    const admin = get('SELECT * FROM admins WHERE id = :id', { id: req.admin.id });
    const currentMatches = await bcrypt.compare(validation.data.current_password, admin.password_hash);
    if (!currentMatches) {
      return renderSettings(req, res, {
        status: 422,
        errors: { current_password: 'Your current password is incorrect.' }
      });
    }

    const hash = await bcrypt.hash(validation.data.new_password, 12);
    run("UPDATE admins SET password_hash = :hash, updated_at = datetime('now') WHERE id = :id", {
      hash,
      id: req.admin.id
    });

    setFlash(req, 'success', 'Password changed successfully.');
    return res.redirect('/settings');
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
