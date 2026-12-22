import crypto from 'node:crypto';
import express from 'express';
import { requireAuth } from './auth.js';
import { fail, invalid } from './validate.js';

export const MAX_PHOTOS = 100;
export const MAX_PHOTO_BYTES = 1536 * 1024; // 1.5 MB

const TYPES = ['image/jpeg', 'image/png', 'image/webp'];

// Works out the real type from the first bytes, not from the request header.
export function sniffImage(buf) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buf.length >= 8 && buf.subarray(0, 8).equals(png)) return 'image/png';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

export function photoRoutes({ db }) {
  const router = express.Router();
  const users = db.collection('users');
  const photos = db.collection('photos');

  router.post(
    '/photos',
    requireAuth(db),
    express.raw({ type: TYPES, limit: MAX_PHOTO_BYTES }),
    async (req, res) => {
      const buf = req.body;
      if (!Buffer.isBuffer(buf) || buf.length === 0) throw invalid('Send a JPEG, PNG or WebP photo.');
      const declared = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      const mime = sniffImage(buf);
      if (!mime || mime !== declared) throw invalid('The file is not a JPEG, PNG or WebP photo.');

      const userId = req.auth.userId;
      // Count is reserved atomically first, so two uploads cannot both pass the limit.
      const reserved = await users.updateOne(
        { _id: userId, $or: [{ photoCount: { $lt: MAX_PHOTOS } }, { photoCount: { $exists: false } }] },
        { $inc: { photoCount: 1 } },
      );
      if (reserved.matchedCount === 0) {
        throw fail(413, 'full', 'You can keep up to 100 photos. Delete one to add another.');
      }
      const id = crypto.randomBytes(16).toString('hex');
      try {
        await photos.insertOne({ _id: id, userId, mime, size: buf.length, bytes: buf, createdAt: new Date() });
      } catch (err) {
        await users.updateOne({ _id: userId }, { $inc: { photoCount: -1 } });
        throw err;
      }
      res.status(201).json({ id });
    },
  );

  router.get('/photos/:id', requireAuth(db), async (req, res) => {
    if (!/^[a-f0-9]{32}$/.test(req.params.id)) throw fail(404, 'not_found', 'That photo is not here.');
    const doc = await photos.findOne({ _id: req.params.id, userId: req.auth.userId });
    if (!doc) throw fail(404, 'not_found', 'That photo is not here.');
    const bytes = Buffer.from(doc.bytes.buffer.subarray(0, doc.bytes.position));
    res.set({
      'Content-Type': doc.mime,
      'Cache-Control': 'private, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
    });
    res.send(bytes);
  });

  router.delete('/photos/:id', requireAuth(db), async (req, res) => {
    if (!/^[a-f0-9]{32}$/.test(req.params.id)) throw fail(404, 'not_found', 'That photo is not here.');
    const r = await photos.deleteOne({ _id: req.params.id, userId: req.auth.userId });
    if (r.deletedCount !== 1) throw fail(404, 'not_found', 'That photo is not here.');
    await users.updateOne({ _id: req.auth.userId }, { $inc: { photoCount: -1 } });
    res.status(204).end();
  });

  return router;
}
