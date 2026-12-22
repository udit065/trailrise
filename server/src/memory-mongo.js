// Starts a throwaway in-memory MongoDB for development and tests.
// The mongod binary is cached in the user's home folder, not in this project:
// a short path also avoids the Windows 260-character path limit.
import os from 'node:os';
import path from 'node:path';
import { MongoMemoryServer } from 'mongodb-memory-server';

export async function startMemoryMongo(dbName) {
  if (!process.env.MONGOMS_DOWNLOAD_DIR) {
    process.env.MONGOMS_DOWNLOAD_DIR = path.join(os.homedir(), '.cache', 'trailrise-mongodb');
  }
  return MongoMemoryServer.create({ instance: { dbName } });
}
