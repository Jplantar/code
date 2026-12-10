'use strict';

const { all, get } = require('../db');
const config = require('../config');
const { statusSql } = require('./status');

const CERT_SORTS = {
  expiration_asc: 'date(expiration_date) ASC, full_name ASC',
  expiration_desc: 'date(expiration_date) DESC, full_name ASC',
  newest: 'created_at DESC, id DESC',
  name: 'full_name ASC, date(expiration_date) ASC',
  category: 'category_name ASC, date(expiration_date) ASC'
};

const TRAINER_SORTS = {
  newest: 't.created_at DESC, t.id DESC',
  name: 't.full_name ASC',
  oldest: 't.created_at ASC, t.id ASC'
};

function certificateCte() {
  return `
    WITH cert_view AS (
      SELECT
        c.id, c.certificate_number, c.issue_date, c.expiration_date, c.notes,
        c.file_name, c.file_original_name, c.file_mime, c.file_size, c.created_at, c.updated_at,
        t.id AS trainer_id, t.trainer_code, t.full_name, t.contact_number, t.email,
        t.address, t.notes AS trainer_notes,
        cat.id AS category_id, cat.name AS category_name, cat.code AS category_code,
        ${statusSql('c.expiration_date')} AS status,
        CAST(julianday(c.expiration_date) - julianday(date('now','localtime')) AS INTEGER) AS days_left,
        (SELECT en.status FROM email_notifications en
          WHERE en.certificate_id = c.id
          ORDER BY en.created_at DESC, en.id DESC LIMIT 1) AS notification_status,
        (SELECT en.sent_at FROM email_notifications en
          WHERE en.certificate_id = c.id
          ORDER BY en.created_at DESC, en.id DESC LIMIT 1) AS notification_sent_at
      FROM certificates c
      JOIN trainers t ON t.id = c.trainer_id
      JOIN certificate_categories cat ON cat.id = c.category_id
    )`;
}

/** Normalise filter values from a query string. */
function normaliseCertificateFilters(query = {}) {
  const filters = {};
  if (['active', 'expiring', 'expired'].includes(query.status)) filters.status = query.status;

  const categoryId = Number.parseInt(query.category_id, 10);
  if (Number.isInteger(categoryId) && categoryId > 0) filters.category_id = categoryId;

  const trainerId = Number.parseInt(query.trainer_id, 10);
  if (Number.isInteger(trainerId) && trainerId > 0) filters.trainer_id = trainerId;

  const search = String(query.search || query.q || '').trim();
  if (search) filters.search = search.slice(0, 120);

  const dateFrom = String(query.date_from || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) filters.date_from = dateFrom;

  const dateTo = String(query.date_to || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) filters.date_to = dateTo;

  return filters;
}

function certificateWhere(filters = {}) {
  const conditions = [];
  const params = {};

  if (filters.status) {
    conditions.push('status = :status');
    params.status = filters.status;
  }
  if (filters.category_id) {
    conditions.push('category_id = :category_id');
    params.category_id = filters.category_id;
  }
  if (filters.trainer_id) {
    conditions.push('trainer_id = :trainer_id');
    params.trainer_id = filters.trainer_id;
  }
  if (filters.search) {
    conditions.push(`(full_name LIKE :search OR trainer_code LIKE :search OR certificate_number LIKE :search
      OR email LIKE :search OR category_name LIKE :search)`);
    params.search = `%${filters.search}%`;
  }
  if (filters.date_from) {
    conditions.push('date(expiration_date) >= date(:date_from)');
    params.date_from = filters.date_from;
  }
  if (filters.date_to) {
    conditions.push('date(expiration_date) <= date(:date_to)');
    params.date_to = filters.date_to;
  }

  return {
    where: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '',
    params
  };
}

/**
 * Certificate list with computed status, filters, sorting and pagination.
 * Pass limit=null to fetch every row (reports/exports).
 */
function listCertificates(filters = {}, { sort = 'expiration_asc', limit = 10, offset = 0 } = {}) {
  const { where, params } = certificateWhere(filters);
  const orderBy = CERT_SORTS[sort] || CERT_SORTS.expiration_asc;
  const paginate = Number.isInteger(limit);

  const rows = all(
    `${certificateCte()}
     SELECT * FROM cert_view
     ${where}
     ORDER BY ${orderBy}
     ${paginate ? 'LIMIT :limit OFFSET :offset' : ''}`,
    paginate ? { ...params, limit, offset } : params
  );

  const total = get(
    `${certificateCte()} SELECT COUNT(*) AS total FROM cert_view ${where}`,
    params
  ).total;

  return { rows, total };
}

function getCertificate(id) {
  return get(
    `${certificateCte()} SELECT * FROM cert_view WHERE id = :id`,
    { id }
  );
}

function normaliseTrainerFilters(query = {}) {
  const filters = {};
  const search = String(query.search || query.q || '').trim();
  if (search) filters.search = search.slice(0, 120);
  return filters;
}

function listTrainers(filters = {}, { sort = 'newest', limit = 10, offset = 0 } = {}) {
  const conditions = [];
  const params = {};

  if (filters.search) {
    conditions.push(`(t.full_name LIKE :search OR t.trainer_code LIKE :search OR t.email LIKE :search OR t.contact_number LIKE :search)`);
    params.search = `%${filters.search}%`;
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const orderBy = TRAINER_SORTS[sort] || TRAINER_SORTS.newest;
  const paginate = Number.isInteger(limit);

  const base = `
    SELECT t.*,
      (SELECT COUNT(*) FROM certificates c WHERE c.trainer_id = t.id) AS certificate_count,
      (SELECT MIN(c.expiration_date) FROM certificates c
        WHERE c.trainer_id = t.id AND date(c.expiration_date) >= date('now','localtime')) AS next_expiration,
      (SELECT COUNT(*) FROM certificates c
        WHERE c.trainer_id = t.id AND date(c.expiration_date) < date('now','localtime')) AS expired_count,
      (SELECT COUNT(*) FROM certificates c
        WHERE c.trainer_id = t.id
          AND date(c.expiration_date) >= date('now','localtime')
          AND date(c.expiration_date) <= date('now','localtime','+${config.statusWindowMonths} months')) AS expiring_count
    FROM trainers t
    ${where}
    ORDER BY ${orderBy}
    ${paginate ? 'LIMIT :limit OFFSET :offset' : ''}`;

  const rows = all(base, paginate ? { ...params, limit, offset } : params);
  const total = get(`SELECT COUNT(*) AS total FROM trainers t ${where}`, params).total;
  return { rows, total };
}

function getTrainer(id) {
  return get(
    `SELECT t.*,
       (SELECT COUNT(*) FROM certificates c WHERE c.trainer_id = t.id) AS certificate_count
     FROM trainers t WHERE t.id = :id`,
    { id }
  );
}

function getTrainerByEmail(email, excludeId = null) {
  return get(
    `SELECT id, full_name FROM trainers
     WHERE email = :email COLLATE NOCASE ${excludeId ? 'AND id <> :exclude_id' : ''}
     LIMIT 1`,
    excludeId ? { email, exclude_id: excludeId } : { email }
  );
}

function listTags() {
  return all('SELECT id, name, code, validity_months, validity_unit FROM certificate_categories ORDER BY name');
}

function trainerOptions() {
  return all('SELECT id, trainer_code, full_name FROM trainers ORDER BY full_name ASC');
}

function listCategories() {
  return all(
    `SELECT cat.*,
       (SELECT COUNT(*) FROM certificates c WHERE c.category_id = cat.id) AS certificate_count
     FROM certificate_categories cat
     ORDER BY cat.name ASC`
  );
}

function getCategory(id) {
  return get('SELECT * FROM certificate_categories WHERE id = :id', { id });
}

function certificateStats() {
  return get(
    `SELECT
       COUNT(*) AS total,
       COALESCE(SUM(CASE WHEN ${statusSql('expiration_date')} = 'active' THEN 1 ELSE 0 END), 0) AS active,
       COALESCE(SUM(CASE WHEN ${statusSql('expiration_date')} = 'expiring' THEN 1 ELSE 0 END), 0) AS expiring,
       COALESCE(SUM(CASE WHEN ${statusSql('expiration_date')} = 'expired' THEN 1 ELSE 0 END), 0) AS expired
     FROM certificates`
  );
}

function trainersCount() {
  return get('SELECT COUNT(*) AS total FROM trainers').total;
}

function categoriesCount() {
  return get('SELECT COUNT(*) AS total FROM certificate_categories').total;
}

function recentTrainers(limit = 5) {
  return all(
    `SELECT t.*,
       (SELECT COUNT(*) FROM certificates c WHERE c.trainer_id = t.id) AS certificate_count
     FROM trainers t
     ORDER BY t.created_at DESC, t.id DESC
     LIMIT :limit`,
    { limit }
  );
}

function upcomingExpirations(limit = 6) {
  return all(
    `${certificateCte()}
     SELECT * FROM cert_view
     WHERE status = 'expiring'
     ORDER BY date(expiration_date) ASC
     LIMIT :limit`,
    { limit }
  );
}

function certificatesByCategory() {
  return all(
    `SELECT cat.name, COUNT(c.id) AS total
     FROM certificate_categories cat
     LEFT JOIN certificates c ON c.category_id = cat.id
     GROUP BY cat.id
     ORDER BY total DESC, cat.name ASC`
  );
}

/** Expiration counts for the next six months, including empty months. */
function expirationsByMonth(months = 6) {
  const rows = all(
    `SELECT strftime('%Y-%m', expiration_date) AS month, COUNT(*) AS total
     FROM certificates
     WHERE date(expiration_date) >= date('now','localtime','start of month')
       AND date(expiration_date) < date('now','localtime','start of month','+${months} months')
     GROUP BY month
     ORDER BY month ASC`
  );
  const lookup = new Map(rows.map((row) => [row.month, row.total]));
  const labels = [];
  const values = [];
  const now = new Date();

  for (let index = 0; index < months; index += 1) {
    const date = new Date(now.getFullYear(), now.getMonth() + index, 1);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    labels.push(date.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }));
    values.push(lookup.get(key) || 0);
  }

  return { labels, values };
}

function recentNotifications(limit = 5) {
  return all(
    `SELECT en.*, t.full_name, cat.name AS category_name, c.expiration_date
     FROM email_notifications en
     JOIN certificates c ON c.id = en.certificate_id
     JOIN trainers t ON t.id = c.trainer_id
     JOIN certificate_categories cat ON cat.id = c.category_id
     ORDER BY en.created_at DESC, en.id DESC
     LIMIT :limit`,
    { limit }
  );
}

module.exports = {
  CERT_SORTS,
  TRAINER_SORTS,
  normaliseCertificateFilters,
  normaliseTrainerFilters,
  listCertificates,
  getCertificate,
  listTrainers,
  getTrainer,
  getTrainerByEmail,
  listTags,
  trainerOptions,
  listCategories,
  getCategory,
  certificateStats,
  trainersCount,
  categoriesCount,
  recentTrainers,
  upcomingExpirations,
  certificatesByCategory,
  expirationsByMonth,
  recentNotifications,
  certificateWhere,
  certificateCte
};
