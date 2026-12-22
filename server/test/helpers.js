// Shared test helpers: a throwaway in-memory MongoDB and a real HTTP server on a random port.
import crypto from 'node:crypto';
import { MongoClient } from 'mongodb';
import { startMemoryMongo } from '../src/memory-mongo.js';
import { serve, stopServer } from '../src/serve.js';

// Rate limits high enough that normal tests never hit them.
export const HIGH = { signupIp: 1e6, signupEmail: 1e6, loginIp: 1e6, loginEmail: 1e6, general: 1e6 };
export const DAY = 24 * 60 * 60 * 1000;
export const PASSWORD = 'correct horse battery';

export async function startTestApp({ limits = {}, webDir, allowedOrigins = [] } = {}) {
  const mongod = await startMemoryMongo('trailrise_test');
  const client = new MongoClient(mongod.getUri());
  await client.connect();
  const db = client.db('trailrise_test');
  const server = await serve({
    db,
    port: 0,
    webDir,
    allowedOrigins,
    limits: { ...HIGH, ...limits },
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    db,
    base,
    close: async () => {
      await stopServer(server);
      await client.close();
      await mongod.stop();
    },
  };
}

export async function api(ctx, method, path, { token, body, raw, type, headers = {} } = {}) {
  const h = { ...headers };
  if (token) h.authorization = `Bearer ${token}`;
  let payload;
  if (raw !== undefined) {
    payload = raw;
    h['content-type'] = type;
  } else if (body !== undefined) {
    payload = typeof body === 'string' ? body : JSON.stringify(body);
    h['content-type'] = 'application/json';
  }
  const res = await fetch(ctx.base + path, { method, headers: h, body: payload });
  const buf = Buffer.from(await res.arrayBuffer());
  const ct = res.headers.get('content-type') || '';
  const json = ct.includes('application/json') && buf.length ? JSON.parse(buf.toString('utf8')) : null;
  return { status: res.status, json, buf, headers: res.headers };
}

let counter = 0;
export function uniqueEmail(prefix = 'user') {
  counter += 1;
  return `${prefix}${Date.now().toString(36)}${counter}${crypto.randomBytes(2).toString('hex')}@example.com`;
}

export async function signup(ctx, name = 'Test person', email = uniqueEmail()) {
  const r = await api(ctx, 'POST', '/api/auth/signup', { body: { name, email, password: PASSWORD } });
  if (r.status !== 201) throw new Error(`signup failed in test setup: ${r.status}`);
  return { token: r.json.token, id: r.json.user.id, email };
}

export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

export function jpeg(size = 64) {
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), crypto.randomBytes(size)]);
}
export function png(size = 64) {
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), crypto.randomBytes(size)]);
}
export function webp(size = 64) {
  return Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WEBP'), crypto.randomBytes(size)]);
}
