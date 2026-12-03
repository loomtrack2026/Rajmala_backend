'use strict';

const { createApp } = require('../src/app');
const { connect } = require('../src/db');

const app = createApp();
let connection;

module.exports = async function handler(req, res) {
  try {
    // Reuse the MongoDB connection while this serverless instance stays warm.
    if (!connection) {
      connection = connect().catch((err) => {
        connection = null;
        throw err;
      });
    }
    await connection;
    return app(req, res);
  } catch (err) {
    console.error('Vercel function initialization failed:', err);
    return res.status(500).json({ detail: 'The API could not connect to its database.', code: 'server_error' });
  }
};
