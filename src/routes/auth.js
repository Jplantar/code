'use strict';

const express = require('express');
const bcrypt = require('bcryptjs');
const { rateLimit } = require('express-rate-limit');

const { findAdminByEmailOrUsername } = require('../db/helpers');
const { run } = require('../db');
const { loginSchema, validate } = require('../lib/validation');
const { guestOnly } = require('../lib/auth');
const { setFlash } = require('../lib/flash');

const router = express.Router();

// Constant-time comparison target when the account does not exist.
const DUMMY_HASH = bcrypt.hashSync('timing-safe-placeholder-password', 12);

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: configLimit(),
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  handler: (req, res) => {
    res.status(429).render('auth/login', {
      pageTitle: 'Admin Login',
      errors: { general: 'Too many login attempts. Please wait 15 minutes before trying again.' },
      values: { identifier: String((req.body && req.body.identifier) || '') }
    });
  }
});

function configLimit() {
  return process.env.NODE_ENV === 'production' ? 8 : 25;
}

function safeReturnTo(value) {
  if (typeof value !== 'string') return '/dashboard';
  if (!value.startsWith('/') || value.startsWith('//')) return '/dashboard';
  return value;
}

router.get('/login', guestOnly, (req, res) => {
  res.render('auth/login', {
    pageTitle: 'Admin Login',
    errors: {},
    values: { identifier: '' },
    signedOut: req.query.signed_out === '1'
  });
});

router.post('/login', loginLimiter, async (req, res, next) => {
  const values = { identifier: String((req.body && req.body.identifier) || '').trim() };
  const validation = validate(loginSchema, req.body || {});

  if (!validation.success) {
    return res.status(422).render('auth/login', {
      pageTitle: 'Admin Login',
      errors: validation.errors,
      values,
      signedOut: false
    });
  }

  try {
    const { identifier, password } = validation.data;
    const admin = findAdminByEmailOrUsername(identifier);
    const matches = await bcrypt.compare(password, admin ? admin.password_hash : DUMMY_HASH);

    if (!admin || !matches) {
      return res.status(401).render('auth/login', {
        pageTitle: 'Admin Login',
        errors: { general: 'Invalid email/username or password.' },
        values,
        signedOut: false
      });
    }

    const returnTo = safeReturnTo(req.session.returnTo);

    return req.session.regenerate((regenerateError) => {
      if (regenerateError) return next(regenerateError);

      req.session.adminId = admin.id;
      req.session.cookie.maxAge = 1000 * 60 * 60 * 8;
      run("UPDATE admins SET last_login_at = datetime('now'), updated_at = datetime('now') WHERE id = :id", { id: admin.id });

      return req.session.save((saveError) => {
        if (saveError) return next(saveError);
        setFlash(req, 'success', `Welcome back, ${admin.full_name}.`);
        return res.redirect(returnTo);
      });
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/logout', (req, res) => {
  if (!req.session) return res.redirect('/login?signed_out=1');
  return req.session.destroy(() => {
    res.clearCookie('tvet.sid');
    res.redirect('/login?signed_out=1');
  });
});

router.get('/logout', (req, res) => {
  res.redirect('/dashboard');
});

router.get('/', (req, res) => res.redirect(req.session && req.session.adminId ? '/dashboard' : '/login'));

module.exports = router;
