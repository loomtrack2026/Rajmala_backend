'use strict';
const express = require('express');
const { authenticate } = require('../lib/auth');
const { mountAuth } = require('./auth');
const { mountMisc } = require('./misc');
const { mountUploads } = require('./uploads');
const { mountResources } = require('./resources');

function buildApiRouter(deps) {
  const router = express.Router();
  router.use(authenticate);
  router.use(deps.limiters.global);
  mountUploads(router, deps);   // before the resource routes so /enquiries/upload/ is matched first
  mountAuth(router, deps);
  mountMisc(router, deps);
  mountResources(router, deps);
  return router;
}

module.exports = { buildApiRouter };
