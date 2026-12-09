'use strict';

function parsePage(value) {
  const page = Number.parseInt(value, 10);
  return Number.isInteger(page) && page > 0 ? page : 1;
}

/**
 * Build pagination metadata for tables and views.
 */
function paginate(total, requestedPage = 1, perPage = 10) {
  const totalRecords = Number(total) || 0;
  const totalPages = Math.max(1, Math.ceil(totalRecords / perPage));
  const page = Math.min(Math.max(1, requestedPage), totalPages);
  const offset = (page - 1) * perPage;
  const from = totalRecords === 0 ? 0 : offset + 1;
  const to = Math.min(offset + perPage, totalRecords);

  let start = Math.max(1, page - 3);
  const end = Math.min(totalPages, start + 6);
  start = Math.max(1, end - 6);
  const pages = [];
  for (let index = start; index <= end; index += 1) pages.push(index);

  return {
    page,
    perPage,
    total: totalRecords,
    totalPages,
    offset,
    from,
    to,
    pages,
    hasPrev: page > 1,
    hasNext: page < totalPages
  };
}

/** Build a query string preserving current filters (used by pagination links). */
function queryString(base = {}, overrides = {}) {
  const params = new URLSearchParams();
  const merged = { ...base, ...overrides };
  for (const [key, value] of Object.entries(merged)) {
    if (value === undefined || value === null || value === '') continue;
    params.set(key, String(value));
  }
  const result = params.toString();
  return result ? `&${result}` : '';
}

module.exports = { parsePage, paginate, queryString };
