'use strict';
const { ValidationError } = require('./errors');

const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Case-insensitive literal "contains" (the equivalent of Django's icontains). */
const contains = (term) => ({ $regex: escapeRegex(term), $options: 'i' });

/** Match when ANY of the columns contains the term. */
const anyContains = (columns, term) => ({ $or: columns.map((c) => ({ [c]: contains(term) })) });

/** django-filter BooleanFilter (NullBooleanSelect): unknown values are ignored. */
function parseBoolFilter(v) {
  if (['true', 'True', '2'].includes(v)) return true;
  if (['false', 'False', '3'].includes(v)) return false;
  return null;
}

function parseNumberFilter(name, v) {
  if (v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new ValidationError({ [name]: ['Enter a number.'] });
  return n;
}

function parseChoiceFilter(name, v, choices) {
  if (v === undefined || v === '') return null;
  if (!choices.includes(v)) {
    throw new ValidationError({ [name]: [`Select a valid choice. ${v} is not one of the available choices.`] });
  }
  return v;
}

/** DRF OrderingFilter: ?ordering=-price,name restricted to allowed fields. Returns [[field, 'ASC'|'DESC'], ...]. */
function resolveOrdering(req, allowed, fallback) {
  const raw = typeof req.query.ordering === 'string' ? req.query.ordering : '';
  const picked = raw.split(',').map((s) => s.trim()).filter(Boolean)
    .filter((s) => allowed.includes(s.replace(/^-/, '')))
    .map((s) => (s.startsWith('-') ? [s.slice(1), 'DESC'] : [s, 'ASC']));
  const order = picked.length ? picked : fallback;
  return order.some(([c]) => c === 'id') ? order : [...order, ['id', 'DESC']];
}

/** [[field, dir]] -> Mongo sort document (`id` is stored as `_id`). */
const toSort = (order) => Object.fromEntries(order.map(([c, d]) => [c === 'id' ? '_id' : c, d === 'DESC' ? -1 : 1]));

/** DRF SearchFilter: every whitespace/comma separated term must match at least one field. */
function searchWhere(req, fields) {
  const raw = typeof req.query.search === 'string' ? req.query.search : '';
  const terms = raw.replace(/,/g, ' ').split(/\s+/).filter(Boolean);
  return terms.map((t) => anyContains(fields, t));
}

module.exports = { contains, anyContains, parseBoolFilter, parseNumberFilter, parseChoiceFilter, resolveOrdering, toSort, searchWhere };
