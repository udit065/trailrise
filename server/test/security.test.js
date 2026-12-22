import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { startTestApp, api, uniqueEmail, PASSWORD } from './helpers.js';
import { parseOrigins, parseTrustProxy } from '../src/config.js';

describe('config parsing', () => {
  it('TRUST_PROXY values', () => {
    assert.equal(parseTrustProxy(''), false);
    assert.equal(parseTrustProxy(undefined), false);
    assert.equal(parseTrustProxy('false'), false);
    assert.equal(parseTrustProxy('1'), 1);
    assert.equal(parseTrustProxy('true'), true);
    assert.equal(parseTrustProxy('loopback'), 'loopback');
  });

  it('ALLOWED_ORIGINS list', () => {
    assert.deepEqual(parseOrigins('https://a.example.org/, https://b.example.org ,,'), [
      'https://a.example.org',
      'https://b.example.org',
    ]);
    assert.deepEqual(parseOrigins(undefined), []);
  });
});

describe('web headers, CORS, static files', () => {
  let ctx;
  let webDir;
  before(async () => {
    webDir = await fs.mkdtemp(path.join(os.tmpdir(), 'trailrise-web-'));
    await fs.writeFile(path.join(webDir, 'index.html'), '<!DOCTYPE html><title>t</title>');
    await fs.writeFile(path.join(webDir, 'app.js'), 'console.log(1)');
    await fs.writeFile(path.join(webDir, 'app.css'), 'body{}');
    await fs.writeFile(path.join(webDir, 'sw.js'), 'self.skipWaiting()');
    await fs.writeFile(path.join(webDir, 'icon.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    ctx = await startTestApp({ webDir, allowedOrigins: ['https://extra.example.org'] });
  });
  after(async () => {
    await ctx.close();
    await fs.rm(webDir, { recursive: true, force: true });
  });

  it('sends a Content-Security-Policy that allows the app and no framing', async () => {
    const r = await api(ctx, 'GET', '/api/health');
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, { ok: true });
    const csp = r.headers.get('content-security-policy');
    assert.match(csp, /default-src 'self'/);
    assert.match(csp, /style-src 'self' 'unsafe-inline'(;|$)/);
    assert.match(csp, /font-src 'self'(;|$)/);
    assert.doesNotMatch(csp, /googleapis|gstatic/);
    assert.match(csp, /img-src 'self' blob: data:/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
    assert.equal(r.headers.get('x-powered-by'), null);
  });

  it('html and sw.js are never cached; scripts revalidate; images can be cached', async () => {
    const html = await api(ctx, 'GET', '/');
    assert.equal(html.status, 200);
    assert.equal(html.headers.get('cache-control'), 'no-store');
    assert.equal((await api(ctx, 'GET', '/sw.js')).headers.get('cache-control'), 'no-store');
    assert.equal((await api(ctx, 'GET', '/app.js')).headers.get('cache-control'), 'no-cache');
    assert.equal((await api(ctx, 'GET', '/app.css')).headers.get('cache-control'), 'no-cache');
    assert.match((await api(ctx, 'GET', '/icon.png')).headers.get('cache-control'), /max-age=86400/);
  });

  it('CORS is allowed only for the Capacitor origins and the configured extras', async () => {
    for (const origin of ['https://localhost', 'capacitor://localhost', 'https://extra.example.org']) {
      const r = await api(ctx, 'OPTIONS', '/api/me', { headers: { origin, 'access-control-request-method': 'GET' } });
      assert.equal(r.status, 204);
      assert.equal(r.headers.get('access-control-allow-origin'), origin);
      assert.match(r.headers.get('access-control-allow-headers'), /Authorization/);
    }
    const evil = await api(ctx, 'GET', '/api/health', { headers: { origin: 'https://evil.example.net' } });
    assert.equal(evil.headers.get('access-control-allow-origin'), null);
    const preflight = await api(ctx, 'OPTIONS', '/api/me', { headers: { origin: 'https://evil.example.net' } });
    assert.equal(preflight.headers.get('access-control-allow-origin'), null);
  });

  it('unknown API addresses return JSON 404, and a missing body is a 400', async () => {
    const r = await api(ctx, 'GET', '/api/nothing-here');
    assert.equal(r.status, 404);
    assert.equal(r.json.error.code, 'not_found');
    const noBody = await api(ctx, 'POST', '/api/auth/login');
    assert.equal(noBody.status, 400);
  });
});

describe('rate limits and body limits', () => {
  it('login is limited by IP after too many tries', async () => {
    const ctx = await startTestApp({ limits: { loginIp: 3 } });
    try {
      for (let i = 0; i < 3; i++) {
        const r = await api(ctx, 'POST', '/api/auth/login', { body: { email: uniqueEmail(), password: PASSWORD } });
        assert.equal(r.status, 401);
      }
      const blocked = await api(ctx, 'POST', '/api/auth/login', { body: { email: uniqueEmail(), password: PASSWORD } });
      assert.equal(blocked.status, 429);
      assert.equal(blocked.json.error.code, 'slow_down');
    } finally {
      await ctx.close();
    }
  });

  it('login is limited by email, whatever the IP', async () => {
    const ctx = await startTestApp({ limits: { loginEmail: 2 } });
    try {
      const email = 'target@example.com';
      await api(ctx, 'POST', '/api/auth/login', { body: { email, password: 'wrong wrong wrong' } });
      await api(ctx, 'POST', '/api/auth/login', { body: { email: 'TARGET@example.com', password: 'wrong wrong wrong' } });
      const r = await api(ctx, 'POST', '/api/auth/login', { body: { email, password: PASSWORD } });
      assert.equal(r.status, 429);
    } finally {
      await ctx.close();
    }
  });

  it('signup is limited by IP and by email', async () => {
    const ctx = await startTestApp({ limits: { signupIp: 2 } });
    try {
      for (let i = 0; i < 2; i++) {
        assert.equal((await api(ctx, 'POST', '/api/auth/signup', { body: { name: 'n', email: uniqueEmail(), password: PASSWORD } })).status, 201);
      }
      const r = await api(ctx, 'POST', '/api/auth/signup', { body: { name: 'n', email: uniqueEmail(), password: PASSWORD } });
      assert.equal(r.status, 429);
    } finally {
      await ctx.close();
    }
    const ctx2 = await startTestApp({ limits: { signupEmail: 1 } });
    try {
      const email = uniqueEmail();
      assert.equal((await api(ctx2, 'POST', '/api/auth/signup', { body: { name: 'n', email, password: PASSWORD } })).status, 201);
      const again = await api(ctx2, 'POST', '/api/auth/signup', { body: { name: 'n', email, password: PASSWORD } });
      assert.equal(again.status, 429);
    } finally {
      await ctx2.close();
    }
  });

  it('a general limit applies to other API calls', async () => {
    const ctx = await startTestApp({ limits: { general: 2 } });
    try {
      assert.equal((await api(ctx, 'GET', '/api/nothing-1')).status, 404);
      assert.equal((await api(ctx, 'GET', '/api/nothing-2')).status, 404);
      assert.equal((await api(ctx, 'GET', '/api/nothing-3')).status, 429);
    } finally {
      await ctx.close();
    }
  });

  it('bodies are small: a 20 KB login body is refused', async () => {
    const ctx = await startTestApp();
    try {
      const r = await api(ctx, 'POST', '/api/auth/login', {
        body: { email: 'a@example.com', password: 'x'.repeat(10 * 1024) },
      });
      assert.equal(r.status, 400, 'a 10 KB password is under the body limit but over 200 characters');
      const huge = await api(ctx, 'POST', '/api/auth/login', { body: { pad: 'x'.repeat(40 * 1024) } });
      assert.equal(huge.status, 413);
      assert.equal(huge.json.error.code, 'too_large');
    } finally {
      await ctx.close();
    }
  });
});
