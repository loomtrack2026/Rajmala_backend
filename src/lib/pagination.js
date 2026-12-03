'use strict';
const config = require('../config');
const { ApiError } = require('./errors');
const { toSort } = require('./query');

function pageUrl(req, page) {
  const url = new URL(`${req.protocol}://${req.get('host')}${req.originalUrl}`);
  if (page === 1) url.searchParams.delete('page');
  else url.searchParams.set('page', String(page));
  return url.toString();
}

/**
 * DRF PageNumberPagination: ?page=N (or "last"), ?page_size=N (capped at 200).
 * Envelope: {count, next, previous, results}.
 */
async function paginate(req, Model, { where = {}, order = [['id', 'ASC']], pageSize = config.PAGE_SIZE } = {}) {
  let size = pageSize;
  const requested = parseInt(req.query.page_size, 10);
  if (Number.isInteger(requested) && requested > 0) size = Math.min(requested, config.MAX_PAGE_SIZE);

  const count = await Model.countDocuments(where);
  const numPages = Math.max(1, Math.ceil(count / size));

  let page = 1;
  const rawPage = req.query.page;
  if (rawPage === 'last') page = numPages;
  else if (rawPage !== undefined && rawPage !== '') {
    page = /^\d+$/.test(String(rawPage)) ? parseInt(rawPage, 10) : 0;
  }
  if (page < 1 || page > numPages) throw new ApiError(404, 'Invalid page.');

  const rows = await Model.find(where).sort(toSort(order)).skip((page - 1) * size).limit(size);
  return {
    rows,
    envelope: (results) => ({
      count,
      next: page < numPages ? pageUrl(req, page + 1) : null,
      previous: page > 1 ? pageUrl(req, page - 1) : null,
      results,
    }),
  };
}

module.exports = { paginate };
