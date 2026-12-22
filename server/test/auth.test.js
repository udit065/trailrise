import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp, api, signup, sha256, PASSWORD, DAY, jpeg } from './helpers.js';

describe('accounts, sessions and account deletion', () => {
  let ctx;
  before(async () => {
    ctx = await startTestApp();
  });
  after(async () => {
    await ctx.close();
  });

  it('signup returns a token and the user, with the email trimmed and lower-cased', async () => {
    const r = await api(ctx, 'POST', '/api/auth/signup', {
      body: { name: '  Ada  ', email: '  Ada.Lovelace@Example.COM ', password: PASSWORD },
    });
    assert.equal(r.status, 201);
    assert.equal(r.json.user.name, 'Ada');
    assert.equal(r.json.user.email, 'ada.lovelace@example.com');
    assert.match(r.json.token, /^[A-Za-z0-9_-]{43}$/);
  });

  it('rejects a second account with the same email in any letter case', async () => {
    await signup(ctx, 'First', 'dup@example.com');
    const r = await api(ctx, 'POST', '/api/auth/signup', {
      body: { name: 'Second', email: 'DUP@example.com', password: PASSWORD },
    });
    assert.equal(r.status, 409);
    assert.equal(r.json.error.code, 'email_taken');
  });

  it('checks name, email and password lengths', async () => {
    const cases = [
      { name: '', email: 'a1@example.com', password: 'longenough' },
      { name: 'x'.repeat(81), email: 'a2@example.com', password: 'longenough' },
      { name: 'x', email: 'not-an-email', password: 'longenough' },
      { name: 'x', email: 'a3@example.com', password: 'short' },
      { name: 'x', email: 'a4@example.com', password: 'p'.repeat(201) },
    ];
    for (const body of cases) {
      const r = await api(ctx, 'POST', '/api/auth/signup', { body });
      assert.equal(r.status, 400, JSON.stringify(body).slice(0, 80));
      assert.equal(r.json.error.code, 'invalid');
    }
  });

  it('rejects objects, arrays and numbers where strings are expected (injection attempts)', async () => {
    const bodies = [
      { name: 'x', email: { $ne: null }, password: PASSWORD },
      { name: { $gt: '' }, email: 'b1@example.com', password: PASSWORD },
      { name: 'x', email: 'b2@example.com', password: ['correct', 'horse'] },
      { name: 'x', email: 'b3@example.com', password: 12345678 },
    ];
    for (const body of bodies) {
      const r = await api(ctx, 'POST', '/api/auth/signup', { body });
      assert.equal(r.status, 400);
    }
    for (const body of ['[]', '"text"', 'null']) {
      const r = await api(ctx, 'POST', '/api/auth/signup', { body });
      assert.equal(r.status, 400, body);
    }
    const login = await api(ctx, 'POST', '/api/auth/login', { body: { email: { $ne: null }, password: { $ne: null } } });
    assert.equal(login.status, 400);
  });

  it('stores a scrypt hash, never the password, and only the SHA-256 of the session token', async () => {
    const u = await signup(ctx, 'Hash', 'hash@example.com');
    const user = await ctx.db.collection('users').findOne({ email: 'hash@example.com' });
    assert.match(user.passwordHash, /^scrypt\$32768\$8\$1\$/);
    assert.ok(!JSON.stringify(user).includes(PASSWORD));
    assert.ok(await ctx.db.collection('sessions').findOne({ _id: sha256(u.token) }));
    assert.equal(await ctx.db.collection('sessions').countDocuments({ _id: u.token }), 0);
  });

  it('logs in with the right password (any email case) and refuses a wrong one', async () => {
    await signup(ctx, 'Login', 'login@example.com');
    const ok = await api(ctx, 'POST', '/api/auth/login', { body: { email: ' LOGIN@example.com', password: PASSWORD } });
    assert.equal(ok.status, 200);
    assert.ok(ok.json.token);

    const wrong = await api(ctx, 'POST', '/api/auth/login', { body: { email: 'login@example.com', password: 'wrong wrong wrong' } });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.json.error.code, 'wrong_login');
  });

  it('gives the same answer for an unknown email as for a wrong password', async () => {
    await signup(ctx, 'Known', 'known@example.com');
    const unknown = await api(ctx, 'POST', '/api/auth/login', { body: { email: 'nobody@example.com', password: PASSWORD } });
    const wrong = await api(ctx, 'POST', '/api/auth/login', { body: { email: 'known@example.com', password: 'nope nope nope' } });
    assert.equal(unknown.status, 401);
    assert.deepEqual(unknown.json, wrong.json);
  });

  it('signed-in routes need a valid token', async () => {
    const u = await signup(ctx, 'Me', 'me@example.com');
    const me = await api(ctx, 'GET', '/api/me', { token: u.token });
    assert.equal(me.status, 200);
    assert.equal(me.json.user.email, 'me@example.com');

    const none = await api(ctx, 'GET', '/api/me');
    assert.equal(none.status, 401);
    assert.equal(none.json.error.code, 'signed_out');

    const bad = await api(ctx, 'GET', '/api/me', { token: 'A'.repeat(43) });
    assert.equal(bad.status, 401);
  });

  it('logout ends the session', async () => {
    const u = await signup(ctx, 'Out', 'out@example.com');
    const r = await api(ctx, 'POST', '/api/auth/logout', { token: u.token });
    assert.equal(r.status, 204);
    const after = await api(ctx, 'GET', '/api/me', { token: u.token });
    assert.equal(after.status, 401);
  });

  it('an expired session is refused', async () => {
    const u = await signup(ctx, 'Old', 'old@example.com');
    await ctx.db.collection('sessions').updateOne({ _id: sha256(u.token) }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    const r = await api(ctx, 'GET', '/api/me', { token: u.token });
    assert.equal(r.status, 401);
  });

  it('a session slides to 90 days on use, but is only written when a day or more is due', async () => {
    const u = await signup(ctx, 'Slide', 'slide@example.com');
    const sessions = ctx.db.collection('sessions');
    await sessions.updateOne({ _id: sha256(u.token) }, { $set: { expiresAt: new Date(Date.now() + 60 * DAY) } });

    await api(ctx, 'GET', '/api/me', { token: u.token });
    const first = (await sessions.findOne({ _id: sha256(u.token) })).expiresAt.getTime();
    assert.ok(first > Date.now() + 89 * DAY, 'expiry moved out to about 90 days');

    await api(ctx, 'GET', '/api/me', { token: u.token });
    const second = (await sessions.findOne({ _id: sha256(u.token) })).expiresAt.getTime();
    assert.equal(second, first, 'a second request right after does not write');
  });

  it('changing the password ends the other sessions and keeps this one', async () => {
    const a = await signup(ctx, 'Pw', 'pw@example.com');
    const login = await api(ctx, 'POST', '/api/auth/login', { body: { email: 'pw@example.com', password: PASSWORD } });
    const b = login.json.token;

    const wrong = await api(ctx, 'POST', '/api/me/password', { token: a.token, body: { current: 'not it at all', next: 'brand new pass' } });
    assert.equal(wrong.status, 400, 'a wrong current password is 400, not 401, so the app does not sign out');
    assert.equal(wrong.json.error.code, 'wrong_password');

    const ok = await api(ctx, 'POST', '/api/me/password', { token: a.token, body: { current: PASSWORD, next: 'brand new pass' } });
    assert.equal(ok.status, 204);
    assert.equal((await api(ctx, 'GET', '/api/me', { token: a.token })).status, 200);
    assert.equal((await api(ctx, 'GET', '/api/me', { token: b })).status, 401);

    const old = await api(ctx, 'POST', '/api/auth/login', { body: { email: 'pw@example.com', password: PASSWORD } });
    assert.equal(old.status, 401);
    const fresh = await api(ctx, 'POST', '/api/auth/login', { body: { email: 'pw@example.com', password: 'brand new pass' } });
    assert.equal(fresh.status, 200);
  });

  it('deleting the account needs the password and erases items, photos and sessions', async () => {
    const u = await signup(ctx, 'Gone', 'gone@example.com');
    const userId = (await ctx.db.collection('users').findOne({ email: 'gone@example.com' }))._id;
    await api(ctx, 'POST', '/api/sync', { token: u.token, body: { ops: [{ c: 'goals', id: 'g1', d: { t: 'x', u: 1 } }] } });
    await api(ctx, 'POST', '/api/photos', { token: u.token, raw: jpeg(), type: 'image/jpeg' });
    assert.equal(await ctx.db.collection('items').countDocuments({ userId }), 1);
    assert.equal(await ctx.db.collection('photos').countDocuments({ userId }), 1);

    const wrong = await api(ctx, 'DELETE', '/api/me', { token: u.token, body: { password: 'no no no no' } });
    assert.equal(wrong.status, 400);
    assert.equal(wrong.json.error.code, 'wrong_password');
    assert.equal((await api(ctx, 'GET', '/api/me', { token: u.token })).status, 200);

    const ok = await api(ctx, 'DELETE', '/api/me', { token: u.token, body: { password: PASSWORD } });
    assert.equal(ok.status, 204);
    assert.equal((await api(ctx, 'GET', '/api/me', { token: u.token })).status, 401);
    assert.equal((await api(ctx, 'POST', '/api/auth/login', { body: { email: 'gone@example.com', password: PASSWORD } })).status, 401);

    assert.equal(await ctx.db.collection('users').countDocuments({ _id: userId }), 0);
    assert.equal(await ctx.db.collection('items').countDocuments({ userId }), 0);
    assert.equal(await ctx.db.collection('photos').countDocuments({ userId }), 0);
    assert.equal(await ctx.db.collection('sessions').countDocuments({ userId }), 0);
  });
});
