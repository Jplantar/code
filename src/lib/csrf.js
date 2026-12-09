'use strict';

const crypto = require('node:crypto');

/**
 * Session-based CSRF protection.
 * A random token is generated per session and embedded in every POST form.
 */
function csrfToken(req) {
  if (!req.session) return '';
  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(32).toString('hex');
  }
  return req.session.csrfToken;
}

/** Expose a token + validation middleware to all views. */
function csrfMiddleware() {
  return (req, res, next) => {
    res.locals.csrfToken = csrfToken(req);
    next();
  };
}

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Verify CSRF token on state-changing requests.
 * Multipart requests are verified by the route after Multer parses the body.
 */
function verifyCsrf(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.is('multipart/form-data')) return next();

  const token = req.body && req.body._csrf;
  if (!token || !req.session || !req.session.csrfToken || !safeEqual(token, req.session.csrfToken)) {
    const error = new Error('Your session security token is invalid or expired. Please reload the page and try again.');
    error.status = 403;
    return next(error);
  }
  return next();
}

/** For routes that use Multer (multipart form data). */
function verifyCsrfMultipart(req, res, next) {
  const token = req.body && req.body._csrf;
  if (!token || !req.session || !req.session.csrfToken || !safeEqual(token, req.session.csrfToken)) {
    const error = new Error('Your session security token is invalid or expired. Please reload the page and try again.');
    error.status = 403;
    return next(error);
  }
  return next();
}

module.exports = { csrfMiddleware, verifyCsrf, verifyCsrfMultipart, csrfToken };
