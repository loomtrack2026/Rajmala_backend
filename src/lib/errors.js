'use strict';
const config = require('../config');

/** An error that maps to {"detail": "...", "code": "error"} (DRF exception_handler shape). */
class ApiError extends Error {
  constructor(status, detail, headers = {}) {
    super(detail);
    this.status = status;
    this.detail = detail;
    this.headers = headers;
  }
}

/** Field validation failure: body is sent as-is, e.g. {"mobile": ["..."]} or {"non_field_errors": ["..."]}. */
class ValidationError extends Error {
  constructor(errors) {
    super('Validation failed');
    this.status = 400;
    this.errors = errors;
  }
}

const notFound = (req, res, next) => next(new ApiError(404, 'Not found.'));

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  if (err instanceof ValidationError) return res.status(400).json(err.errors);

  if (err instanceof ApiError) {
    if (err.headers) for (const [k, v] of Object.entries(err.headers)) res.set(k, v);
    return res.status(err.status).json({ detail: err.detail, code: 'error' });
  }

  // body-parser / multer
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ detail: 'JSON parse error - malformed request body.', code: 'error' });
  }
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ detail: 'Request body too large.', code: 'error' });
  }
  if (err && err.name === 'MulterError') {
    const detail = err.code === 'LIMIT_FILE_SIZE'
      ? 'Uploaded file is too large.'
      : 'Invalid file upload.';
    return res.status(400).json({ detail, code: 'error' });
  }

  // Database errors that slipped past validation
  if (err && err.code === 11000) {
    return res.status(400).json({ non_field_errors: ['A record with these values already exists.'] });
  }
  if (err && (err.name === 'CastError' || err.name === 'ValidationError')) {
    return res.status(400).json({ non_field_errors: ['Invalid data.'] });
  }

  console.error(err);
  return res.status(500).json({
    detail: 'An unexpected error occurred. Please try again.',
    code: 'server_error',
    ...(config.DEBUG ? { debug: String(err && err.stack ? err.stack : err) } : {}),
  });
}

module.exports = { ApiError, ValidationError, notFound, errorHandler };
