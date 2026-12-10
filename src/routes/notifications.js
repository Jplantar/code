'use strict';

const express = require('express');
const { getSetting } = require('../db/helpers');
const { isConfigured, sendTestEmail } = require('../lib/mailer');
const { getSmtpConfig } = require('../lib/mail-settings');
const {
  runReminderCheck,
  listNotifications,
  notificationStats,
  upcomingCandidates,
  resolveRecipient
} = require('../lib/notifications');
const { testEmailSchema, validate } = require('../lib/validation');
const { paginate, parsePage, queryString } = require('../lib/pagination');
const { setFlash } = require('../lib/flash');

const router = express.Router();

router.get('/', (req, res) => {
  const page = parsePage(req.query.page);
  const status = ['sent', 'failed'].includes(req.query.status) ? req.query.status : '';
  const search = String(req.query.search || '').trim().slice(0, 120);

  const { rows, total } = listNotifications({ status, search, limit: 10, offset: (page - 1) * 10 });
  const pagination = paginate(total, page, 10);
  const smtpConfig = getSmtpConfig();

  res.render('notifications/index', {
    pageTitle: 'Gmail Notifications',
    activeNav: 'notifications',
    smtpConfigured: isConfigured(),
    smtp: {
      host: smtpConfig.host,
      port: smtpConfig.port,
      secure: smtpConfig.secure,
      user: smtpConfig.user,
      fromName: smtpConfig.fromName,
      replyTo: smtpConfig.replyTo
    },
    notificationsEnabled: getSetting('notifications_enabled', '1') === '1',
    recipient: resolveRecipient(),
    stats: notificationStats(),
    upcoming: upcomingCandidates(),
    history: rows,
    status,
    search,
    pagination,
    paginationQuery: queryString({ status, search })
  });
});

router.post('/run', async (req, res) => {
  const result = await runReminderCheck();

  if (!result.configured) {
    setFlash(req, 'warning', result.reason);
  } else if (result.failed > 0) {
    const detail = result.errors.slice(0, 2).join(' ');
    setFlash(req, 'danger', `${result.reason} ${detail}`.trim());
  } else if (result.sent > 0) {
    setFlash(req, 'success', result.reason);
  } else {
    setFlash(req, 'info', result.reason);
  }

  res.redirect('/notifications');
});

router.post('/test', async (req, res, next) => {
  try {
    const validation = validate(testEmailSchema, req.body);
    if (!validation.success) {
      setFlash(req, 'danger', validation.errors.recipient || 'Enter a valid recipient email address.');
      return res.redirect('/notifications');
    }

    const result = await sendTestEmail(validation.data.recipient);
    if (result.ok) {
      setFlash(req, 'success', `Test email sent to ${validation.data.recipient}. Check the inbox (and spam folder).`);
    } else {
      setFlash(req, 'danger', `Test email failed: ${result.error}`);
    }
    return res.redirect('/notifications');
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
