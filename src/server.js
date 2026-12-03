'use strict';
const config = require('./config');
const { mongoose, connect, disconnect } = require('./db');
const { createApp } = require('./app');

async function main() {
  if (!config.DEBUG && config.USING_DEFAULT_SECRET) {
    console.warn('WARNING: SECRET_KEY is not set (or is the default). Set a long random value in production.');
  }
  await connect();
  const app = createApp();
  const server = app.listen(config.PORT, () => {
    console.log(`API listening on :${config.PORT} (${config.DEBUG ? 'development' : 'production'}, db: mongodb/${mongoose.connection.name})`);
  });
  const shutdown = () => server.close(() => disconnect().finally(() => process.exit(0)));
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
