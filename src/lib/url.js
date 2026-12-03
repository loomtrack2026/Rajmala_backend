'use strict';

/** Equivalent of the `absolute_url` helper in the Django serializers. */
function absoluteUrl(req, value) {
  if (!value) return '';
  if (/^(https?:|data:)/.test(value)) return value;
  if (!req) return value;
  const p = value.startsWith('/') ? value : `/${value}`;
  return `${req.protocol}://${req.get('host')}${p}`;
}

module.exports = { absoluteUrl };
