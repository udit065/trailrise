import crypto from 'node:crypto';
import express from 'express';
import { SESSION_MS } from './db.js';
import { bodyOf, fail, normalizeEmail, textField } from './validate.js';

const DAY_MS = 24 * 60 * 60 * 1000;

// ---- Passwords: scrypt from Node's crypto, per-user random salt ------------
// Format: scrypt$N$r$p$saltBase64$hashBase64

const SCRYPT = { N: 2 ** 15, r: 8, p: 1, keylen: 64 };
const MAXMEM = 64 * 1024 * 1024;

function scryptAsync(password, salt, keylen, { N, r, p }) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, keylen, { N, r, p, maxmem: MAXMEM }, (err, key) =>
      err ? reject(err) : resolve(key),
    );
  });
}

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scryptAsync(password, salt, SCRYPT.keylen, SCRYPT);
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64'), key.toString('base64')].join('$');
}

export async function verifyPassword(password, stored) {
  const parts = String(stored).split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (!(N >= 2 ** 10 && N <= 2 ** 17 && (N & (N - 1)) === 0 && r >= 1 && r <= 32 && p >= 1 && p <= 4)) {
    return false;
  }
  const salt = Buffer.from(parts[4], 'base64');
  const expected = Buffer.from(parts[5], 'base64');
  const key = await scryptAsync(password, salt, expected.length, { N, r, p });
  return key.length === expected.length && crypto.timingSafeEqual(key, expected);
}

// Used for unknown emails so a failed login takes the same time either way.
const dummyHash = hashPassword('not-a-real-password-used-for-timing');

// ---- Session tokens: 32 random bytes; only the SHA-256 is stored -----------

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
export const newToken = () => crypto.randomBytes(32).toString('base64url');
export const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

function tokenFrom(req) {
  const m = /^Bearer (\S+)$/.exec(req.get('authorization') || '');
  return m && TOKEN_RE.test(m[1]) ? m[1] : null;
}

const signedOut = () => fail(401, 'signed_out', 'Please sign in again.');

async function createSession(db, userId) {
  const token = newToken();
  const now = Date.now();
  await db.collection('sessions').insertOne({
    _id: hashToken(token),
    userId,
    createdAt: new Date(now),
    expiresAt: new Date(now + SESSION_MS),
  });
  return token;
}

// Loads the signed-in user into req.auth. The 90-day expiry slides forward,
// but the session is only written when less than a day of the extension is
// left, so normal requests do not write to the database.
export function requireAuth(db) {
  return async (req, res, next) => {
    try {
      const token = tokenFrom(req);
      if (!token) throw signedOut();
      const tokenHash = hashToken(token);
      const sessions = db.collection('sessions');
      const s = await sessions.findOne({ _id: tokenHash });
      const now = Date.now();
      if (!s || s.expiresAt.getTime() <= now) throw signedOut();
      if (s.expiresAt.getTime() - now < SESSION_MS - DAY_MS) {
        await sessions.updateOne(
          { _id: tokenHash },
          { $set: { expiresAt: new Date(now + SESSION_MS), lastSeen: new Date(now) } },
        );
      }
      const user = await db.collection('users').findOne({ _id: s.userId }, { projection: { name: 1, email: 1 } });
      if (!user) throw signedOut();
      req.auth = {
        userId: s.userId,
        tokenHash,
        user: { id: user._id.toHexString(), name: user.name, email: user.email },
      };
      next();
    } catch (err) {
      next(err);
    }
  };
}

// Erases an account and everything it owns.
export async function deleteAccount(db, userId) {
  await db.collection('items').deleteMany({ userId });
  await db.collection('photos').deleteMany({ userId });
  await db.collection('sessions').deleteMany({ userId });
  await db.collection('users').deleteOne({ _id: userId });
}

export function authRoutes({ db, limiters }) {
  const router = express.Router();
  const users = db.collection('users');
  const sessions = db.collection('sessions');

  router.post('/auth/signup', async (req, res) => {
    limiters.check('signupIp', req.ip);
    const b = bodyOf(req);
    const name = textField(b, 'name', { min: 1, max: 80, trim: true, message: 'Name must be 1 to 80 characters.' });
    const email = normalizeEmail(textField(b, 'email', { max: 320, message: 'Enter a valid email address.' }));
    const password = textField(b, 'password', { min: 8, max: 200, message: 'Password must be 8 to 200 characters.' });
    limiters.check('signupEmail', email);

    const passwordHash = await hashPassword(password);
    let inserted;
    try {
      inserted = await users.insertOne({
        name,
        email,
        passwordHash,
        createdAt: new Date(),
        rev: 0, // sync counter (see sync.js)
        committed: 0, // highest rev whose changes are all written
        photoCount: 0,
      });
    } catch (err) {
      if (err.code === 11000) throw fail(409, 'email_taken', 'An account with this email already exists.');
      throw err;
    }
    const token = await createSession(db, inserted.insertedId);
    res.status(201).json({ token, user: { id: inserted.insertedId.toHexString(), name, email } });
  });

  router.post('/auth/login', async (req, res) => {
    limiters.check('loginIp', req.ip);
    const b = bodyOf(req);
    const email = textField(b, 'email', { max: 320, message: 'Enter your email and password.' }).trim().toLowerCase();
    const password = textField(b, 'password', { max: 200, message: 'Enter your email and password.' });
    limiters.check('loginEmail', email);

    const user = await users.findOne({ email });
    const ok = await verifyPassword(password, user ? user.passwordHash : await dummyHash);
    if (!user || !ok) throw fail(401, 'wrong_login', 'That email and password do not match.');
    const token = await createSession(db, user._id);
    res.json({ token, user: { id: user._id.toHexString(), name: user.name, email: user.email } });
  });

  router.post('/auth/logout', async (req, res) => {
    const m = /^Bearer (\S+)$/.exec(req.get('authorization') || '');
    if (m && TOKEN_RE.test(m[1])) await sessions.deleteOne({ _id: hashToken(m[1]) });
    res.status(204).end();
  });

  router.get('/me', requireAuth(db), (req, res) => {
    res.json({ user: req.auth.user });
  });

  router.post('/me/password', requireAuth(db), async (req, res) => {
    const b = bodyOf(req);
    const current = textField(b, 'current', { max: 200, message: 'Enter your current password.' });
    const next = textField(b, 'next', { min: 8, max: 200, message: 'The new password must be 8 to 200 characters.' });
    const user = await users.findOne({ _id: req.auth.userId }, { projection: { passwordHash: 1 } });
    if (!user || !(await verifyPassword(current, user.passwordHash))) {
      throw fail(400, 'wrong_password', 'Your current password is not right.');
    }
    await users.updateOne({ _id: req.auth.userId }, { $set: { passwordHash: await hashPassword(next) } });
    // Sign out every other device; this one stays signed in.
    await sessions.deleteMany({ userId: req.auth.userId, _id: { $ne: req.auth.tokenHash } });
    res.status(204).end();
  });

  router.delete('/me', requireAuth(db), async (req, res) => {
    const b = bodyOf(req);
    const password = textField(b, 'password', { max: 200, message: 'Enter your password to delete the account.' });
    const user = await users.findOne({ _id: req.auth.userId }, { projection: { passwordHash: 1 } });
    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      throw fail(400, 'wrong_password', 'Your password is not right.');
    }
    await deleteAccount(db, req.auth.userId);
    res.status(204).end();
  });

  return router;
}
