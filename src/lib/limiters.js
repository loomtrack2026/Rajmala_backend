'use strict';
const { rateLimit } = require('express-rate-limit');
const config = require('../config');
const { ApiError } = require('./errors');

const ident = (req) => (req.user ? `user:${req.user.id}` : `anon:${req.ip}`);

function make(limit, extra = {}) {
  return rateLimit({
    windowMs: config.THROTTLE.windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: ident,
    handler: (req, res, next) => next(new ApiError(429, 'Request was throttled.')),
    ...extra,
  });
}

// Requests handled by their own scoped limiter are exempt from the global one (as in DRF,
// where those views override DEFAULT_THROTTLE_CLASSES).
const SCOPED = [
  ['POST', /^\/auth\/login\/?$/],
  ['POST', /^\/enquiries\/?$/],
  ['POST', /^\/enquiries\/upload\/?$/],
];
const isScoped = (req) => SCOPED.some(([m, re]) => req.method === m && re.test(req.path));

/** Fresh in-memory stores per app instance (so tests are isolated). Rates are read per request. */
function createLimiters() {
  return {
    global: make((req) => (req.user ? config.THROTTLE.user : config.THROTTLE.anon), { skip: isScoped }),
    enquiry: make(() => config.THROTTLE.enquiry),
    login: make(() => config.THROTTLE.login),
  };
}

module.exports = { createLimiters };
