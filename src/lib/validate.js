'use strict';
/**
 * A small schema-driven validator reproducing the DRF ModelSerializer behaviour and messages the
 * frontend already relies on, e.g. {"mobile": ["Enter a valid 10-digit Indian mobile number."]}.
 *
 * Field spec keys:
 *   type      str | int | decimal | bool | json | date | fk | fklist | dictlist
 *   required  must be present on create / full update
 *   null      value may be null
 *   blank     (str) empty string allowed
 *   max, min  length (str) or value (int/decimal)
 *   format    (str) email | url | slug
 *   choices   allowed values
 *   unique    { Model, column, label, verbose }
 *   column    DB attribute name if different from the API key (e.g. category_id)
 *   model, where   (fk / fklist) target model and extra constraints
 *   extra     value is returned in `extras` instead of `attrs` (not a DB column)
 *   readOnly  ignored on input
 *   post      function(value) -> value, may throw FieldError
 */
const { ValidationError } = require('./errors');
const { FieldError } = require('./text');

const TRUE_VALUES = new Set(['t', 'T', 'y', 'Y', 'yes', 'Yes', 'YES', 'true', 'True', 'TRUE', 'on', 'On', 'ON', '1', 1, true]);
const FALSE_VALUES = new Set(['f', 'F', 'n', 'N', 'no', 'No', 'NO', 'false', 'False', 'FALSE', 'off', 'Off', 'OFF', '0', 0, false]);
const SLUG_RE = /^[-a-zA-Z0-9_]+$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const pyType = (v) => {
  if (v === null || v === undefined) return 'NoneType';
  if (Array.isArray(v)) return 'list';
  switch (typeof v) {
    case 'string': return 'str';
    case 'number': return Number.isInteger(v) ? 'int' : 'float';
    case 'boolean': return 'bool';
    default: return 'dict';
  }
};
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const length = (s) => Array.from(s).length;

function toInt(raw) {
  if (typeof raw === 'boolean') return null;
  if (typeof raw === 'number') return Number.isInteger(raw) ? raw : null;
  if (typeof raw === 'string' && /^\s*[+-]?\d+(\.0*)?\s*$/.test(raw)) return parseInt(raw, 10);
  return null;
}

function validDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

async function coerce(f, raw) {
  if (raw === null) {
    if (f.null) return null;
    throw new FieldError('This field may not be null.');
  }
  // HTML forms send '' for "no value" on non-text fields.
  if (raw === '' && f.null && f.type !== 'str') return null;

  switch (f.type) {
    case 'str': {
      if (typeof raw === 'boolean' || typeof raw === 'object') throw new FieldError('Not a valid string.');
      const value = String(raw).trim();
      if (value === '') {
        if (f.choices) throw new FieldError('"" is not a valid choice.');
        if (!f.blank) throw new FieldError('This field may not be blank.');
        return '';
      }
      if (f.choices && !f.choices.includes(value)) throw new FieldError(`"${value}" is not a valid choice.`);
      if (f.max && length(value) > f.max) throw new FieldError(`Ensure this field has no more than ${f.max} characters.`);
      if (f.format === 'slug' && !SLUG_RE.test(value)) {
        throw new FieldError('Enter a valid “slug” consisting of letters, numbers, underscores or hyphens.');
      }
      if (f.format === 'email' && !EMAIL_RE.test(value)) throw new FieldError('Enter a valid email address.');
      if (f.format === 'url') {
        let ok = false;
        try { ok = ['http:', 'https:', 'ftp:', 'ftps:'].includes(new URL(value).protocol) && !/\s/.test(value); } catch (e) { ok = false; }
        if (!ok) throw new FieldError('Enter a valid URL.');
      }
      return f.post ? f.post(value) : value;
    }
    case 'int': {
      const n = toInt(raw);
      if (n === null) throw new FieldError('A valid integer is required.');
      if (f.min !== undefined && n < f.min) throw new FieldError(`Ensure this value is greater than or equal to ${f.min}.`);
      if (f.max !== undefined && n > f.max) throw new FieldError(`Ensure this value is less than or equal to ${f.max}.`);
      return n;
    }
    case 'decimal': {
      if (typeof raw === 'boolean' || (typeof raw !== 'number' && typeof raw !== 'string')) {
        throw new FieldError('A valid number is required.');
      }
      const s = String(raw).trim();
      const m = /^([+-])?(\d+)(?:\.(\d+))?$/.exec(s);
      if (!m) throw new FieldError('A valid number is required.');
      const whole = m[2].replace(/^0+(?=\d)/, '');
      const frac = m[3] || '';
      const wholeDigits = whole === '0' ? 0 : whole.length;
      const maxDigits = f.maxDigits || 12;
      const places = f.decimalPlaces ?? 2;
      if (wholeDigits + frac.length > maxDigits) throw new FieldError(`Ensure that there are no more than ${maxDigits} digits in total.`);
      if (frac.length > places) throw new FieldError(`Ensure that there are no more than ${places} decimal places.`);
      if (wholeDigits > maxDigits - places) {
        throw new FieldError(`Ensure that there are no more than ${maxDigits - places} digits before the decimal point.`);
      }
      const num = Number(s);
      if (f.min !== undefined && num < f.min) throw new FieldError(`Ensure this value is greater than or equal to ${f.min}.`);
      return s;
    }
    case 'bool': {
      if (TRUE_VALUES.has(raw)) return true;
      if (FALSE_VALUES.has(raw)) return false;
      throw new FieldError('Must be a valid boolean.');
    }
    case 'json':
      return raw;
    case 'date': {
      if (!validDate(raw)) throw new FieldError('Date has wrong format. Use one of these formats instead: YYYY-MM-DD.');
      return raw;
    }
    case 'fk': {
      const n = toInt(raw);
      if (n === null) throw new FieldError(`Incorrect type. Expected pk value, received ${pyType(raw)}.`);
      const row = await f.model.exists({ _id: n, ...(f.where || {}) });
      if (!row) throw new FieldError(`Invalid pk "${n}" - object does not exist.`);
      return n;
    }
    case 'fklist': {
      if (!Array.isArray(raw)) throw new FieldError(`Expected a list of items but got type "${pyType(raw)}".`);
      const ids = [];
      for (const item of raw) {
        const n = toInt(item);
        if (n === null) throw new FieldError(`Incorrect type. Expected pk value, received ${pyType(item)}.`);
        ids.push(n);
      }
      if (ids.length) {
        const found = await f.model.find({ _id: { $in: ids } }).select('_id').lean();
        const have = new Set(found.map((r) => r._id));
        const missing = ids.find((i) => !have.has(i));
        if (missing !== undefined) throw new FieldError(`Invalid pk "${missing}" - object does not exist.`);
      }
      return ids;
    }
    case 'dictlist': {
      if (!Array.isArray(raw)) throw new FieldError(`Expected a list of items but got type "${pyType(raw)}".`);
      for (const item of raw) {
        if (!isPlainObject(item)) throw new FieldError(`Expected a dictionary of items but got type "${pyType(item)}".`);
      }
      return raw;
    }
    default:
      throw new Error(`Unknown field type ${f.type}`);
  }
}

/**
 * @returns {{attrs: object, extras: object}} attrs are keyed by DB attribute name.
 * @throws ValidationError
 */
async function parseInput(spec, body, { partial = false, instance = null } = {}) {
  if (!isPlainObject(body)) {
    throw new ValidationError({ non_field_errors: [`Invalid data. Expected a dictionary, but got ${pyType(body)}.`] });
  }
  const errors = {};
  const attrs = {};
  const extras = {};

  for (const [key, f] of Object.entries(spec)) {
    if (f.readOnly) continue;
    if (!Object.prototype.hasOwnProperty.call(body, key)) {
      if (f.required && !partial) errors[key] = ['This field is required.'];
      continue;
    }
    try {
      const value = await coerce(f, body[key]);
      if (f.extra) extras[key] = value;
      else attrs[f.column || key] = value;
    } catch (e) {
      if (e instanceof FieldError) errors[key] = [e.message];
      else throw e;
    }
  }

  // Unique checks (only for values that passed field validation).
  for (const [key, f] of Object.entries(spec)) {
    if (!f.unique || f.readOnly || errors[key]) continue;
    const col = f.column || key;
    if (!(col in attrs)) continue;
    const filter = { [col]: attrs[col] };
    if (instance) filter._id = { $ne: instance.id };
    // eslint-disable-next-line no-await-in-loop
    const clash = await f.unique.Model.exists(filter);
    if (clash) errors[key] = [`${f.unique.verbose} with this ${f.unique.label || key} already exists.`];
  }

  if (Object.keys(errors).length) throw new ValidationError(errors);
  return { attrs, extras };
}

module.exports = { parseInput };
