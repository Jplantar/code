'use strict';

const express = require('express');
const {
  certificateStats,
  trainersCount,
  categoriesCount,
  recentTrainers,
  upcomingExpirations,
  certificatesByCategory,
  expirationsByMonth,
  recentNotifications
} = require('../lib/queries');
const { notificationStats, resolveRecipient } = require('../lib/notifications');
const { isConfigured } = require('../lib/mailer');
const { getSetting } = require('../db/helpers');

const router = express.Router();

router.get(['/', '/dashboard'], (req, res) => {
  const stats = certificateStats();
  const trainers = trainersCount();
  const notifications = notificationStats();
  const categoryRows = certificatesByCategory();
  const monthly = expirationsByMonth(6);

  const chartData = {
    statuses: {
      labels: ['Active', 'Expiring Soon', 'Expired'],
      values: [stats.active, stats.expiring, stats.expired],
      colors: ['#0f9d76', '#e8a317', '#d64550']
    },
    categories: {
      labels: categoryRows.slice(0, 7).map((row) => row.name),
      values: categoryRows.slice(0, 7).map((row) => row.total)
    },
    monthly
  };

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  res.render('dashboard', {
    pageTitle: 'Dashboard',
    activeNav: 'dashboard',
    chartData,
    stats,
    trainers,
    categories: categoriesCount(),
    notifications,
    recentTrainers: recentTrainers(5),
    upcoming: upcomingExpirations(5),
    recentNotifications: recentNotifications(5),
    smtpConfigured: isConfigured(),
    recipient: resolveRecipient(),
    notificationsEnabled: getSetting('notifications_enabled', '1') === '1',
    greeting
  });
});

module.exports = router;
