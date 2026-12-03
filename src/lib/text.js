'use strict';
const MOBILE_RE = /^[6-9]\d{9}$/;

/** Thrown by field-level hooks; the validator turns it into a per-field error message. */
class FieldError extends Error {}

function validateMobile(value) {
  const cleaned = String(value ?? '').replace(/[\s\-+]/g, '');
  if (!MOBILE_RE.test(cleaned)) throw new FieldError('Enter a valid 10-digit Indian mobile number.');
  return cleaned;
}

/** Strip control characters and cap length (by code point). Basic spam-safe normalisation. */
function cleanText(value, maxLength = 5000) {
  if (value === null || value === undefined || value === '') return '';
  const chars = Array.from(String(value)).filter((ch) => ch === '\n' || ch === '\t' || ch.codePointAt(0) >= 32);
  return chars.slice(0, maxLength).join('').trim();
}

/** Port of django.utils.text.slugify (ASCII only). */
function slugify(value) {
  let v = String(value).normalize('NFKD').replace(/[^\x00-\x7F]/g, '').toLowerCase();
  v = v.replace(/[^\w\s-]/g, '');
  return v.replace(/[-\s]+/g, '-').replace(/^[-_]+|[-_]+$/g, '');
}

const escapeXml = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

module.exports = { FieldError, validateMobile, cleanText, slugify, escapeXml };
