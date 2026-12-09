'use strict';

const express = require('express');
const bcrypt = require('bcryptjs');
const { get, run } = require('../db');
const { getSettingsObject, setSetting } = require('../db/helpers');
const { settingsSchema, passwordSchema, validate } = require('../lib/validation');
const { isConfigured } = require('../lib/mailer');
const { setFlash } = require('../lib/flash');
const config = require('../config');

const router = express.Router();

function renderSettings(req, res, { errors = {}, status = 200, values = {} } = {}) {
  const settings = getSettingsObject();
  const admin = get('SELECT * FROM admins WHERE id = :id', { id: req.admin.id });

  res.status(status).render('settings/index', {
    pageTitle: 'Admin Settings',
    activeNav: 'settings',
    settings,
    admin,
    errors,
    values,
    smtpConfigured: isConfigured(),
    smtp: {
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.secure,
      user: config.smtp.user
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
