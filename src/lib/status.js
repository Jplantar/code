'use strict';

const config = require('../config');

const STATUS = {
  ACTIVE: 'active',
  EXPIRING: 'expiring',
  EXPIRED: 'expired'
};

const STATUS_META = {
  active: { key: 'active', label: 'Active', badge: 'success', icon: 'bi-patch-check-fill', color: '#0f9d76' },
  expiring: { key: 'expiring', label: 'Expiring Soon', badge: 'warning', icon: 'bi-exclamation-triangle-fill', color: '#e8a317' },
  expired: { key: 'expired', label: 'Expired', badge: 'danger', icon: 'bi-x-octagon-fill', color: '#d64550' }
};

/** Local calendar date as YYYY-MM-DD (safe for SQLite date comparisons). */
function todayISO(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addMonths(date, months) {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = copy.getDate();
  copy.setDate(1);
  copy.setMonth(copy.getMonth() + months);
  const daysInTargetMonth = new Date(copy.getFullYear(), copy.getMonth() + 1, 0).getDate();
  copy.setDate(Math.min(day, daysInTargetMonth));
  return copy;
}

/** SQL expression that computes status from an expiration column alias. */
function statusSql(expirationColumn = 'c.expiration_date') {
  return `CASE
    WHEN date(${expirationColumn}) < date('now','localtime') THEN 'expired'
    WHEN date(${expirationColumn}) <= date('now','localtime','+${config.statusWindowMonths} months') THEN 'expiring'
    ELSE 'active'
  END`;
}

/** JS status calculation (used in previews / individual records). */
function computeStatus(expirationDate, now = new Date()) {
  if (!expirationDate) return STATUS.ACTIVE;
  const expires = new Date(`${expirationDate}T00:00:00`);
  if (Number.isNaN(expires.getTime())) return STATUS.ACTIVE;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (expires < today) return STATUS.EXPIRED;
  const windowEnd = addMonths(today, config.statusWindowMonths);
  if (expires <= windowEnd) return STATUS.EXPIRING;
  return STATUS.ACTIVE;
}

function statusMeta(key) {
  return STATUS_META[key] || { key: 'unknown', label: 'Unknown', badge: 'secondary', icon: 'bi-question-circle', color: '#64748b' };
}

/** Days until expiration (negative when already expired). */
function daysUntil(expirationDate, now = new Date()) {
  if (!expirationDate) return null;
  const expires = new Date(`${expirationDate}T00:00:00`);
  if (Number.isNaN(expires.getTime())) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((expires - today) / 86400000);
}

module.exports = {
  STATUS,
  STATUS_META,
  statusSql,
  computeStatus,
  statusMeta,
  daysUntil,
  todayISO,
  addMonths
};
