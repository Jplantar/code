'use strict';

const express = require('express');
const ejs = require('ejs');
const session = require('express-session');
const helmet = require('helmet');
const morgan = require('morgan');
const path = require('node:path');

const config = require('./config');
const { migrate, getSettingsObject } = require('./db/helpers');
const { SqliteSessionStore } = require('./lib/session-store');
const { csrfMiddleware, verifyCsrf } = require('./lib/csrf');
const { flashMiddleware } = require('./lib/flash');
const { formatDate, formatDateTime, formatBytes, expirationHint, todayLong, initials, fileIcon, truncate, validityLabel, statusInfo } = require('./lib/format');
const { statusMeta, daysUntil } = require('./lib/status');
const { notFound, errorHandler } = require('./middleware/errors');
const { requireAuth } = require('./lib/auth');

const authRoutes = require('./routes/auth');
const dashboardRoutes = require('./routes/dashboard');
const trainerRoutes = require('./routes/trainers');
const certificateRoutes = require('./routes/certificates');
const categoryRoutes = require('./routes/categories');
const expirationRoutes = require('./routes/expirations');
const notificationRoutes = require('./routes/notifications');
const reportRoutes = require('./routes/reports');
const settingsRoutes = require('./routes/settings');

function createApp() {
  migrate();

  const app = express();
  const sessionStore = new SqliteSessionStore();

  app.disable('x-powered-by');
  // Pass the view roots explicitly. Relying on `settings.views` is fragile
  // because a route local named `settings` (as on the settings page) would
  // shadow Express's own settings object and break include resolution.
  app.engine('ejs', (filePath, options, callback) => {
    const compileOptions = {
      views: [config.viewDir],
      cache: Boolean(options.settings && options.settings['view cache'])
    };
    ejs.renderFile(filePath, options, compileOptions, callback);
  });
  app.set('view engine', 'ejs');
  app.set('views', config.viewDir);
  app.set('trust proxy', config.isProduction ? 1 : false);

  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        fontSrc: ["'self'"],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: config.isProduction ? [] : null
      }
    },
    crossOriginEmbedderPolicy: false,
    referrerPolicy: { policy: 'same-origin' }
  }));

  if (config.env !== 'test') {
    app.use(morgan(config.isProduction ? 'combined' : 'dev'));
  }

  app.use(express.static(config.publicDir, {
    maxAge: config.isProduction ? '7d' : 0,
    fallthrough: true
  }));

  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  app.use(session({
    store: sessionStore,
    name: 'tvet.sid',
    secret: config.sessionSecret,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.isProduction,
      maxAge: config.sessionMaxAgeMs
    }
  }));

  app.use(csrfMiddleware());
  app.use(flashMiddleware());

  // Shared view helpers and request context.
  app.use((req, res, next) => {
    res.locals.admin = null;
    res.locals.appName = 'TVET Certification Monitoring';
    res.locals.orgName = (() => {
      try { return getSettingsObject().org_name || res.locals.appName; } catch { return res.locals.appName; }
    })();
    res.locals.currentPath = req.path;
    res.locals.currentYear = new Date().getFullYear();
    res.locals.formatDate = formatDate;
    res.locals.formatDateTime = formatDateTime;
    res.locals.formatBytes = formatBytes;
    res.locals.expirationHint = expirationHint;
    res.locals.todayLong = todayLong;
    res.locals.initials = initials;
    res.locals.fileIcon = fileIcon;
    res.locals.truncate = truncate;
    res.locals.validityLabel = validityLabel;
    res.locals.statusInfo = statusInfo;
    res.locals.statusMeta = statusMeta;
    res.locals.daysUntil = daysUntil;
    res.locals.json = (value) => JSON.stringify(value).replace(/</g, '\\u003c');
    res.locals.query = req.query || {};
    next();
  });

  app.use(verifyCsrf);

  app.get('/health', (req, res) => {
    res.json({ status: 'ok', system: 'TVET Trainer Certification Monitoring System', time: new Date().toISOString() });
  });

  app.use(authRoutes);

  // Everything below requires an authenticated admin.
  app.use(requireAuth);
  app.use(dashboardRoutes);
  app.use('/trainers', trainerRoutes);
  app.use('/certificates', certificateRoutes);
  app.use('/categories', categoryRoutes);
  app.use('/expirations', expirationRoutes);
  app.use('/notifications', notificationRoutes);
  app.use('/reports', reportRoutes);
  app.use('/settings', settingsRoutes);

  app.use(notFound);
  app.use(errorHandler);

  return { app, sessionStore };
}

module.exports = { createApp };
