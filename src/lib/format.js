'use strict';

const { statusMeta, daysUntil } = require('./status');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parseDateOnly(value) {
  if (!value) return null;
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** "12 Mar 2027" style date. */
function formatDate(value) {
  const date = parseDateOnly(value);
  if (!date) return '—';
  return `${String(date.getDate()).padStart(2, '0')} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

function formatDateTime(value) {
  if (!value) return '—';
  const normalised = String(value).includes('T') ? value : String(value).replace(' ', 'T') + 'Z';
  const date = new Date(normalised);
  if (Number.isNaN(date.getTime())) return formatDate(value);
  return `${formatDate(date.toISOString())}, ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function formatBytes(bytes) {
  const size = Number(bytes || 0);
  if (!size) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const index = Math.min(Math.floor(Math.log(size) / Math.log(1024)), units.length - 1);
  return `${(size / Math.pow(1024, index)).toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

function expirationHint(expirationDate) {
  const days = daysUntil(expirationDate);
  if (days === null) return '';
  if (days < 0) return `${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'} overdue`;
  if (days === 0) return 'Expires today';
  return `${days} day${days === 1 ? '' : 's'} left`;
}

function todayLong() {
  const now = new Date();
  return `${MONTHS[now.getMonth()]} ${now.getDate()}, ${now.getFullYear()}`;
}

function initials(name) {
  return String(name || '?')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');
}

function fileIcon(mime, fileName = '') {
  if (mime === 'application/pdf' || /\.pdf$/i.test(fileName)) return 'bi-file-earmark-pdf';
  return 'bi-file-earmark-image';
}

function truncate(text, length = 60) {
  const value = String(text || '');
  return value.length > length ? `${value.slice(0, length - 1)}…` : value;
}

function validityLabel(value, unit = 'months') {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) return '—';
  const isDays = unit === 'days';
  const noun = isDays ? 'day' : 'month';
  return `${amount} ${noun}${amount === 1 ? '' : 's'}`;
}

function statusInfo(key) {
  return statusMeta(key);
}

module.exports = {
  formatDate,
  formatDateTime,
  formatBytes,
  expirationHint,
  todayLong,
  initials,
  fileIcon,
  truncate,
  validityLabel,
  statusInfo
};
