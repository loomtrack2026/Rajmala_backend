'use strict';
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const config = require('./config');
const { notFound, errorHandler, ApiError } = require('./lib/errors');
const { createLimiters } = require('./lib/limiters');
const { buildApiRouter } = require('./routes');

function hostAllowed(hostHeader, allowed) {
  const name = String(hostHeader || '').replace(/:\d+$/, '').toLowerCase();
  const patterns = allowed.length ? allowed : (config.DEBUG ? ['localhost', '127.0.0.1', '[::1]'] : []);
  return patterns.some((p) => {
    const pat = p.toLowerCase();
    if (pat === '*') return true;
    if (pat.startsWith('.')) return name === pat.slice(1) || name.endsWith(pat);
    return name === pat;
  });
}

function createApp() {
  const app = express();
  app.disable('x-powered-by');

  const tp = String(config.TRUST_PROXY);
  app.set('trust proxy', /^\d+$/.test(tp) ? (Number(tp) > 0 ? Number(tp) : false) : (tp === 'true' ? true : tp === 'false' ? false : tp));

  // Apply CORS before host validation and redirects so browser clients can read error responses
  // and preflight requests are answered without being rejected by later middleware.
  app.use(cors({ origin: config.CORS_ALLOWED_ORIGINS, credentials: true, maxAge: 86400 }));

  // Django ALLOWED_HOSTS equivalent
  app.use((req, res, next) => {
    if (!hostAllowed(req.get('host'), config.ALLOWED_HOSTS)) return next(new ApiError(400, 'Invalid host header.'));
    return next();
  });

  // SECURE_SSL_REDIRECT equivalent (relies on X-Forwarded-Proto via `trust proxy`)
  if (config.FORCE_HTTPS) {
    app.use((req, res, next) => (req.secure ? next() : res.redirect(301, `https://${req.get('host')}${req.originalUrl}`)));
  }

  app.use(helmet({
    contentSecurityPolicy: false, // JSON API
    crossOriginResourcePolicy: { policy: 'cross-origin' }, // media must be embeddable by the frontend origin
    frameguard: { action: 'deny' },
    hsts: config.SECURE_HSTS_SECONDS > 0
      ? { maxAge: config.SECURE_HSTS_SECONDS, includeSubDomains: config.SECURE_HSTS_INCLUDE_SUBDOMAINS, preload: config.SECURE_HSTS_PRELOAD }
      : false,
  }));
  app.get('/', (req, res) => res.json({ status: 'ok', service: 'rajmala-backend' }));
  app.get('/health', (req, res) => res.json({ status: 'ok' }));

  // Local media is served by the app only in development (production uses Cloudinary).
  if (config.DEBUG) {
    app.use('/media', express.static(path.resolve(config.MEDIA_ROOT), { dotfiles: 'deny', index: false }));
  }

  app.use(cookieParser());
  app.use(express.json({ limit: '2.5mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2.5mb' }));

  app.use('/api', buildApiRouter({ limiters: createLimiters() }));

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
