// Collections and indexes.
//   users     one document per person; also holds the sync counters
//   sessions  _id = SHA-256 of the bearer token; expiresAt has a TTL index
//   items     one document per goal/task/note/vision item (deletes kept as markers)
//   photos    image bytes, owned by one user

export const SESSION_MS = 90 * 24 * 60 * 60 * 1000;

export async function ensureIndexes(db) {
  await db.collection('users').createIndex({ email: 1 }, { unique: true });
  await db.collection('sessions').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  await db.collection('sessions').createIndex({ userId: 1 });
  await db.collection('items').createIndex({ userId: 1, rev: 1 });
  await db.collection('items').createIndex({ userId: 1, deleted: 1 });
  await db.collection('photos').createIndex({ userId: 1 });
}
