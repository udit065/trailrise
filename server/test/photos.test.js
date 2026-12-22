import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp, api, signup, jpeg, png, webp } from './helpers.js';

describe('photos', () => {
  let ctx;
  before(async () => {
    ctx = await startTestApp();
  });
  after(async () => {
    await ctx.close();
  });

  const upload = (u, buf, type) => api(ctx, 'POST', '/api/photos', { token: u.token, raw: buf, type });

  it('stores a JPEG, PNG and WebP and returns the same bytes with the real type', async () => {
    const u = await signup(ctx);
    for (const [buf, type] of [[jpeg(), 'image/jpeg'], [png(), 'image/png'], [webp(), 'image/webp']]) {
      const up = await upload(u, buf, type);
      assert.equal(up.status, 201);
      assert.match(up.json.id, /^[a-f0-9]{32}$/);
      const got = await api(ctx, 'GET', `/api/photos/${up.json.id}`, { token: u.token });
      assert.equal(got.status, 200);
      assert.equal(got.headers.get('content-type'), type);
      assert.ok(got.buf.equals(buf), 'bytes are unchanged');
      assert.equal(got.headers.get('x-content-type-options'), 'nosniff');
    }
  });

  it('checks the real file type from its first bytes, not just the header', async () => {
    const u = await signup(ctx);
    const pngAsJpeg = await upload(u, png(), 'image/jpeg');
    assert.equal(pngAsJpeg.status, 400);
    const textAsPng = await upload(u, Buffer.from('<script>alert(1)</script>'), 'image/png');
    assert.equal(textAsPng.status, 400);
    const svg = await upload(u, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), 'image/svg+xml');
    assert.equal(svg.status, 400, 'SVG is not accepted at all');
    const empty = await upload(u, Buffer.alloc(0), 'image/jpeg');
    assert.equal(empty.status, 400);
  });

  it('refuses a photo over 1.5 MB', async () => {
    const u = await signup(ctx);
    const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(1.6 * 1024 * 1024)]);
    const r = await upload(u, big, 'image/jpeg');
    assert.equal(r.status, 413);
    assert.equal(r.json.error.code, 'too_large');
  });

  it("one person cannot see, delete or list another person's photo", async () => {
    const a = await signup(ctx);
    const b = await signup(ctx);
    const up = await upload(a, jpeg(), 'image/jpeg');
    const peek = await api(ctx, 'GET', `/api/photos/${up.json.id}`, { token: b.token });
    assert.equal(peek.status, 404);
    const steal = await api(ctx, 'DELETE', `/api/photos/${up.json.id}`, { token: b.token });
    assert.equal(steal.status, 404);
    const anon = await api(ctx, 'GET', `/api/photos/${up.json.id}`);
    assert.equal(anon.status, 401);
    assert.equal((await api(ctx, 'GET', `/api/photos/${up.json.id}`, { token: a.token })).status, 200);
  });

  it('bad photo ids are a plain 404, not a database query', async () => {
    const u = await signup(ctx);
    for (const id of ['zz', '../etc', `${'a'.repeat(31)}g`, '%7B%22%24ne%22%3Anull%7D']) {
      const r = await api(ctx, 'GET', `/api/photos/${id}`, { token: u.token });
      assert.equal(r.status, 404, id);
    }
  });

  it('the owner can delete a photo, and it is then gone', async () => {
    const u = await signup(ctx);
    const up = await upload(u, jpeg(), 'image/jpeg');
    assert.equal((await api(ctx, 'DELETE', `/api/photos/${up.json.id}`, { token: u.token })).status, 204);
    assert.equal((await api(ctx, 'GET', `/api/photos/${up.json.id}`, { token: u.token })).status, 404);
  });

  it('a person can keep at most 100 photos, and deleting one frees a place', async () => {
    const u = await signup(ctx);
    const ids = [];
    for (let i = 0; i < 100; i++) {
      const r = await upload(u, jpeg(16), 'image/jpeg');
      assert.equal(r.status, 201, `upload ${i + 1}`);
      ids.push(r.json.id);
    }
    const over = await upload(u, jpeg(16), 'image/jpeg');
    assert.equal(over.status, 413);
    assert.equal(over.json.error.code, 'full');

    assert.equal((await api(ctx, 'DELETE', `/api/photos/${ids[0]}`, { token: u.token })).status, 204);
    assert.equal((await upload(u, jpeg(16), 'image/jpeg')).status, 201);
  });
});
