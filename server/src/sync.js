import crypto from 'node:crypto';
import express from 'express';
import { requireAuth } from './auth.js';
import { fail, ID_RE, invalid, LISTS, bodyOf, safeInt } from './validate.js';

export const MAX_ITEMS = 5000;
export const MAX_OPS = 200;
export const MAX_ITEM_BYTES = 32 * 1024;
const PAGE = 500;
const FUTURE_MS = 5 * 60 * 1000; // a "u" further ahead than this is clamped
const LOCK_MS = 15 * 1000; // a writer that dies releases its lock after this
const LOCK_WAIT_MS = 5 * 1000;

// ---- How "since" stays safe when two phones sync at the same moment --------
//
// Each person has a counter `rev` on their users document. A change gets the
// next rev. The danger is a reader seeing rev 11 committed while rev 10 is
// still being written by another request: the reader would move its cursor
// past 10 and never fetch it.
//
// Two rules prevent that:
//  1. Writes for one person are serialised by a short lock stored on the
//     users document, so each batch writes its revs in increasing order and
//     finishes before the next batch starts.
//  2. After a batch is fully written, it moves `committed` up to its last rev.
//     Readers only return revs <= committed. Every rev up to `committed` is
//     then already on disk, so a cursor can never jump over a pending write.
//
// A rev that is allocated but never written (a rejected change, or a writer
// that crashed) is just a gap, and nothing is lost by skipping it.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function withLock(db, userId, fn) {
  const users = db.collection('users');
  const token = crypto.randomBytes(12).toString('hex');
  const deadline = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    const now = new Date();
    const r = await users.updateOne(
      {
        _id: userId,
        $or: [{ lockUntil: { $exists: false } }, { lockUntil: null }, { lockUntil: { $lt: now } }],
      },
      { $set: { lockUntil: new Date(Date.now() + LOCK_MS), lockToken: token } },
    );
    if (r.matchedCount === 1) break;
    if (Date.now() > deadline) throw fail(503, 'busy', 'Sync is busy. Try again in a moment.');
    await sleep(20 + Math.random() * 40);
  }
  try {
    return await fn();
  } finally {
    await users.updateOne({ _id: userId, lockToken: token }, { $unset: { lockUntil: '', lockToken: '' } });
  }
}

const itemKey = (userId, c, id) => `${userId.toHexString()}|${c}|${id}`;

function clampU(u, now) {
  const v = safeInt(u, 0);
  if (v === null) throw invalid('Each change needs a time "u" in milliseconds.');
  return Math.min(v, now + FUTURE_MS);
}

// Checks one change from the client and returns its stored form.
function parseOp(op, now) {
  if (!op || typeof op !== 'object' || Array.isArray(op)) throw invalid('Each change must be an object.');
  if (typeof op.c !== 'string' || !LISTS.includes(op.c)) throw invalid('Unknown list name.');
  if (typeof op.id !== 'string' || !ID_RE.test(op.id)) {
    throw invalid('Each item needs an id of 1 to 80 letters, numbers, - or _.');
  }
  if (op.d === null) {
    return { c: op.c, id: op.id, u: clampU(op.u, now), deleted: true, data: null };
  }
  const d = op.d;
  if (!d || typeof d !== 'object' || Array.isArray(d)) {
    throw invalid('An item must be a JSON object, or null to delete it.');
  }
  if (d.id !== undefined && d.id !== op.id) throw invalid('The item id does not match.');
  const u = clampU(d.u, now);
  // Stored as a JSON string: client field names can never act as query operators.
  const data = JSON.stringify({ ...d, id: op.id, u });
  if (Buffer.byteLength(data) > MAX_ITEM_BYTES) throw invalid('This item is too big. Keep each item under 32 KB.');
  return { c: op.c, id: op.id, u, deleted: false, data };
}

async function applyOps(db, userId, ops) {
  const users = db.collection('users');
  const items = db.collection('items');
  const keys = ops.map((o) => itemKey(userId, o.c, o.id));

  const rows = await items.find({ _id: { $in: [...new Set(keys)] } }).toArray();
  const existing = new Map(rows.map((r) => [r._id, r]));

  const alive = await items.countDocuments({ userId, deleted: false });
  const newKeys = new Set();
  ops.forEach((o, i) => {
    if (o.deleted) return;
    const ex = existing.get(keys[i]);
    if (!ex || ex.deleted) newKeys.add(keys[i]);
  });
  if (alive + newKeys.size > MAX_ITEMS) {
    throw fail(413, 'full', 'You have reached the limit of 5000 items. Delete some to add more.');
  }

  // Reserve one rev per change, then write in order.
  const alloc = await users.findOneAndUpdate(
    { _id: userId },
    { $inc: { rev: ops.length } },
    { returnDocument: 'after', projection: { rev: 1 } },
  );
  const base = alloc.rev - ops.length;

  const results = [];
  for (let i = 0; i < ops.length; i++) {
    const o = ops[i];
    const key = keys[i];
    const ex = existing.get(key);
    if (ex && ex.u >= o.u) {
      // Newest "u" wins. The stored copy is returned so the client can fix itself.
      results.push({
        c: o.c,
        id: o.id,
        rev: ex.rev,
        ok: false,
        d: ex.deleted ? null : JSON.parse(ex.data),
      });
      continue;
    }
    const rev = base + i + 1;
    const doc = { _id: key, userId, c: o.c, id: o.id, u: o.u, rev, deleted: o.deleted, data: o.data };
    await items.replaceOne({ _id: key }, doc, { upsert: true });
    existing.set(key, doc);
    results.push(o.deleted ? { c: o.c, id: o.id, rev, ok: true, d: null } : { c: o.c, id: o.id, rev, ok: true });
  }

  const committed = base + ops.length;
  await users.updateOne({ _id: userId }, { $set: { committed } });
  return { results, committed };
}

function parseSince(v) {
  if (v === undefined) return 0;
  if (typeof v !== 'string' || !/^\d{1,15}$/.test(v)) throw invalid('"since" must be a whole number.');
  return Number(v);
}

export function syncRoutes({ db }) {
  const router = express.Router();
  const users = db.collection('users');
  const items = db.collection('items');

  router.get('/sync', requireAuth(db), async (req, res) => {
    const since = parseSince(req.query.since);
    const userId = req.auth.userId;
    const me = await users.findOne({ _id: userId }, { projection: { committed: 1 } });
    const watermark = me?.committed ?? 0;

    const filter = { userId, rev: { $gt: since, $lte: watermark } };
    if (since === 0) filter.deleted = false; // a fresh device does not need deletes
    const rows = await items.find(filter).sort({ rev: 1 }).limit(PAGE + 1).toArray();
    const more = rows.length > PAGE;
    const page = more ? rows.slice(0, PAGE) : rows;

    res.json({
      items: page.map((r) => ({
        c: r.c,
        id: r.id,
        d: r.deleted ? null : JSON.parse(r.data),
        rev: r.rev,
        u: r.u,
      })),
      // When there are more pages, continue from the last rev returned.
      // Otherwise everything up to the watermark has been sent.
      rev: more ? page[page.length - 1].rev : Math.max(since, watermark),
      more,
    });
  });

  // The larger body limit for this path is set in app.js (before the default one).
  router.post('/sync', requireAuth(db), async (req, res) => {
    const b = bodyOf(req);
    if (!Array.isArray(b.ops) || b.ops.length > MAX_OPS) {
      throw invalid(`Send up to ${MAX_OPS} changes at a time.`);
    }
    const now = Date.now();
    const ops = b.ops.map((op) => parseOp(op, now));
    const userId = req.auth.userId;

    if (ops.length === 0) {
      const me = await users.findOne({ _id: userId }, { projection: { committed: 1 } });
      return res.json({ rev: me?.committed ?? 0, results: [] });
    }
    const { results, committed } = await withLock(db, userId, () => applyOps(db, userId, ops));
    res.json({ rev: committed, results });
  });

  return router;
}
