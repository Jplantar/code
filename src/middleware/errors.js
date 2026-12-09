'use strict';

function notFound(req, res) {
  res.status(404).render('errors/404', {
    pageTitle: 'Page not found',
    currentPath: req.path
  });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(error, req, res, next) {
  const status = error.status || error.statusCode || 500;
  if (status >= 500) {
    console.error('[error]', req.method, req.originalUrl, '-', error.stack || error.message);
  }

  if (res.headersSent) return;

  const message = status >= 500
    ? 'Something went wrong while processing your request. Please try again.'
    : error.message;

  res.status(status).render('errors/500', {
    pageTitle: status === 403 ? 'Request blocked' : 'Unexpected error',
    status,
    message,
    currentPath: req.path
  });
}

module.exports = { notFound, errorHandler };
