// Production start: connects to MONGODB_URI and serves the API and the website.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoClient } from 'mongodb';
import { loadEnvFile, parseOrigins, parseTrustProxy } from './config.js';
import { serve, stopServer } from './serve.js';

const here = path.dirname(fileURLToPath(import.meta.url));
loadEnvFile(path.join(here, '..', '.env'));

const uri = process.env.MONGODB_URI;
if (!uri) {
  console.error('MONGODB_URI is not set. Copy .env.example to .env and paste your MongoDB address after the = sign.');
  process.exit(1);
}
const dbName = process.env.DB_NAME || 'trailrise';
const port = Number(process.env.PORT || 8080);

const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000, maxPoolSize: 10 });
try {
  await client.connect();
  await client.db(dbName).command({ ping: 1 });
} catch {
  // The driver error can contain the database address, so it is not printed.
  console.error('Could not connect to MongoDB. Check MONGODB_URI and that the database allows connections from this machine.');
  await client.close().catch(() => {});
  process.exit(1);
}

const server = await serve({
  db: client.db(dbName),
  port,
  webDir: path.join(here, '..', '..', 'web'),
  allowedOrigins: parseOrigins(process.env.ALLOWED_ORIGINS),
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
});
console.log(`Trailrise server is listening on port ${port}.`);

async function shutdown() {
  await stopServer(server);
  await client.close();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
