'use strict';
const mongoose = require('mongoose');
const dns = require('node:dns');
const config = require('./config');

mongoose.set('strictQuery', true);
// Node's resolver may use a different DNS configuration than Windows' system resolver.
// Explicit resolvers fix Atlas mongodb+srv SRV lookups when the local resolver refuses them.
if (config.MONGODB_DNS_SERVERS.length) dns.setServers(config.MONGODB_DNS_SERVERS);

async function connect(uri = config.MONGODB_URI) {
  const models = require('./models'); // register schemas before connecting so indexes get built
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000, dbName: config.MONGODB_DB_NAME });
  await Promise.all(Object.values(models.registry).map((m) => m.init()));
  return mongoose.connection;
}

const disconnect = () => mongoose.disconnect();

module.exports = { mongoose, connect, disconnect };
