'use strict';

const { get } = require('../db');

/** Load the logged-in admin onto the request, or redirect to login. */
function requireAuth(req, res, next) {
  if (!req.session || !req.session.adminId) {
    req.session.returnTo = req.originalUrl;
    return res.redirect('/login');
  }

  const admin = get(
    'SELECT id, full_name, email, username, last_login_at, created_at FROM admins WHERE id = :id',
    { id: req.session.adminId }
  );

  if (!admin) {
    return req.session.destroy(() => res.redirect('/login'));
  }

  req.admin = admin;
  res.locals.admin = admin;
  return next();
}

/** Redirect already-authenticated admins away from the login page. */
function guestOnly(req, res, next) {
  if (req.session && req.session.adminId) return res.redirect('/dashboard');
  return next();
}

module.exports = { requireAuth, guestOnly };
