'use strict';

const express = require('express');
const { certificateStats, listCertificates, normaliseCertificateFilters, listTags } = require('../lib/queries');
const { paginate, parsePage, queryString } = require('../lib/pagination');
const { todayLong } = require('../lib/format');

const router = express.Router();

router.get('/', (req, res) => {
  const stats = certificateStats();
  const requestedStatus = String(req.query.status || 'expiring');
  const status = ['active', 'expiring', 'expired', 'all'].includes(requestedStatus) ? requestedStatus : 'expiring';

  const filters = normaliseCertificateFilters({ ...req.query, status: status === 'all' ? undefined : status });
  const sort = ['expiration_asc', 'expiration_desc', 'name', 'category'].includes(req.query.sort)
    ? req.query.sort
    : 'expiration_asc';

  const page = parsePage(req.query.page);
  const { rows, total } = listCertificates(filters, { sort, limit: 10, offset: (page - 1) * 10 });
  const pagination = paginate(total, page, 10);

  res.render('expirations/index', {
    pageTitle: 'Expiration Monitoring',
    activeNav: 'expirations',
    stats,
    status,
    certificates: rows,
    filters,
    sort,
    pagination,
    paginationQuery: queryString({ ...filters, status: status === 'all' ? 'all' : status, sort }),
    categories: listTags(),
    todayLabel: todayLong()
  });
});

module.exports = router;
