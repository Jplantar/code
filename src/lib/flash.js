'use strict';

function setFlash(req, type, message) {
  if (!req.session) return;
  req.session.flash = { type, message };
}

/** Read and clear a one-time flash message. */
function flashMiddleware() {
  return (req, res, next) => {
    if (req.session && req.session.flash) {
      res.locals.flash = req.session.flash;
      delete req.session.flash;
    } else {
      res.locals.flash = null;
    }
    next();
  };
}

module.exports = { setFlash, flashMiddleware };
