// `npm run dev:memory`: runs the whole app with a throwaway in-memory MongoDB.
// No account and no database address needed. Everything is erased on Ctrl+C.
// The mongod binary is downloaded once into the user's home folder (not this project).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoClient } from 'mongodb';
import { startMemoryMongo } from './memory-mongo.js';
import { serve, stopServer } from './serve.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 8080);

console.log('Starting a throwaway in-memory MongoDB (the first run downloads it once)...');
const mongod = await startMemoryMongo('trailrise_dev');
const client = new MongoClient(mongod.getUri());
await client.connect();

const server = await serve({
  db: client.db('trailrise_dev'),
  port,
  webDir: path.join(here, '..', '..', 'web'),
  trustProxy: false,
});
console.log(`Trailrise is running at http://localhost:${port}`);
console.log('Data is kept in memory only and is erased when you press Ctrl+C.');

async function shutdown() {
  await stopServer(server);
  await client.close();
  await mongod.stop();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
