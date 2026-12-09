'use strict';

const express = require('express');
const {
  REPORT_TYPES,
  buildReport,
  normaliseReportFilters,
  renderPdf,
  renderExcel
} = require('../lib/reports');
const { listTags } = require('../lib/queries');

const router = express.Router();

function resolveType(value) {
  return Object.prototype.hasOwnProperty.call(REPORT_TYPES, value) ? value : 'all_certificates';
}

router.get('/', (req, res) => {
  const type = resolveType(req.query.type);
  const filters = normaliseReportFilters(req.query);
  const dataset = buildReport(type, filters);

  res.render('reports/index', {
    pageTitle: 'Reports',
    activeNav: 'reports',
    dataset,
    type,
    filters,
    reportTypes: REPORT_TYPES,
    categories: listTags(),
    exportQuery: new URLSearchParams({
      type,
      ...(filters.category_id ? { category_id: String(filters.category_id) } : {}),
      ...(filters.date_from ? { date_from: filters.date_from } : {}),
      ...(filters.date_to ? { date_to: filters.date_to } : {}),
      ...(filters.search ? { search: filters.search } : {})
    }).toString()
  });
});

router.get('/export/pdf', (req, res, next) => {
  try {
    const type = resolveType(req.query.type);
    const filters = normaliseReportFilters(req.query);
    const dataset = buildReport(type, filters);
    renderPdf(dataset, res);
  } catch (error) {
    next(error);
  }
});

router.get('/export/excel', async (req, res, next) => {
  try {
    const type = resolveType(req.query.type);
    const filters = normaliseReportFilters(req.query);
    const dataset = buildReport(type, filters);
    await renderExcel(dataset, res);
  } catch (error) {
    next(error);
  }
});

module.exports = router;
