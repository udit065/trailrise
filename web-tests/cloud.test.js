/* Tests for web/cloud.js. Run: node --test web-tests/
   The file runs inside a vm context with a fake server behind fetch, and stubs for localStorage, Cache API and the page. */
'use strict';
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'web', 'cloud.js'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* localStorage stub whose keys show up in Object.keys, like the real one */
function makeLocalStorage() {
  const data = Object.create(null);
  const methods = {
    getItem: k => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
    removeItem: k => { delete data[k]; },
    clear: () => { for (const k of Object.keys(data)) delete data[k]; }
  };
  return new Proxy(data, {
    get: (t, p) => (p in methods ? methods[p] : t[p]),
    set: (t, p, v) => { t[p] = String(v); return true; }
  });
}

function makeServer() {
  const S = {
    users: new Map(), tokens: new Map(), calls: [], down: false, hang: false, delay: 0,
    override: null, pageSize: 500, n: 0, cacheDeletes: []
  };
  const json = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } });
  const err = (status, code, message) => json(status, { error: { code, message } });
  const empty = () => new Response(null, { status: 204 });

  S.addUser = (name, email, password) => {
    const id = 'u' + (++S.n);
    const token = 'tok' + S.n;
    const user = { id, name, email, password, rev: 0, items: new Map(), photos: new Map(), token };
    S.users.set(id, user);
    S.tokens.set(token, user);
    return { token, user: { id, name, email } };
  };
  /* a change made by "another phone" on the server */
  S.putItem = (userId, c, item) => {
    const u = S.users.get(userId);
    u.rev++;
    u.items.set(c + '/' + item.id, { c, id: item.id, d: item, rev: u.rev, u: item.u });
  };
  S.revoke = token => S.tokens.delete(token);

  const route = (method, url, headers, body) => {
    const p = url.pathname;
    const auth = (headers.Authorization || '').replace('Bearer ', '');
    const me = S.tokens.get(auth) || null;
    const parse = () => { try { return JSON.parse(body); } catch (e) { return {}; } };

    if (method === 'POST' && p === '/api/auth/signup') {
      const b = parse();
      if ([...S.users.values()].some(u => u.email === b.email)) return err(409, 'email_taken', 'An account with this email already exists.');
      const r = S.addUser(b.name, b.email, b.password);
      return json(201, r);
    }
    if (method === 'POST' && p === '/api/auth/login') {
      const b = parse();
      const u = [...S.users.values()].find(x => x.email === b.email && x.password === b.password);
      if (!u) return err(401, 'wrong_login', 'That email and password do not match.');
      return json(200, { token: u.token, user: { id: u.id, name: u.name, email: u.email } });
    }
    if (method === 'POST' && p === '/api/auth/logout') { if (me) S.tokens.delete(auth); return empty(); }
    if (!me) return err(401, 'signed_out', 'Sign in to continue.');
    if (method === 'GET' && p === '/api/me') return json(200, { user: { id: me.id, name: me.name, email: me.email } });
    if (method === 'DELETE' && p === '/api/me') {
      if (parse().password !== me.password) return err(400, 'invalid', 'Check your password.');
      S.users.delete(me.id); S.tokens.delete(auth); return empty();
    }
    if (method === 'POST' && p === '/api/me/password') {
      const b = parse();
      if (b.current !== me.password) return err(400, 'invalid', 'Your current password is not right.');
      me.password = b.next; return empty();
    }
    if (method === 'GET' && p === '/api/sync') {
      const since = Number(url.searchParams.get('since')) || 0;
      let all = [...me.items.values()].filter(x => x.rev > since);
      if (since === 0) all = all.filter(x => x.d !== null);
      all.sort((a, b) => a.rev - b.rev);
      const page = all.slice(0, S.pageSize).map(x => ({ c: x.c, id: x.id, d: x.d, rev: x.rev, u: x.u }));
      return json(200, { items: page, rev: me.rev, more: all.length > S.pageSize });
    }
    if (method === 'POST' && p === '/api/sync') {
      const ops = parse().ops || [];
      if (ops.length > 200) return err(400, 'invalid', 'Too many changes at once.');
      const results = [];
      for (const op of ops) {
        const key = op.c + '/' + op.id;
        const cur = me.items.get(key);
        const u = op.d ? op.d.u : op.u;
        if (cur && (cur.u || 0) > (u || 0)) { results.push({ c: op.c, id: op.id, rev: cur.rev, ok: false, d: cur.d }); continue; }
        me.rev++;
        me.items.set(key, { c: op.c, id: op.id, d: op.d || null, rev: me.rev, u });
        results.push({ c: op.c, id: op.id, rev: me.rev, ok: true });
      }
      return json(200, { rev: me.rev, results });
    }
    if (method === 'POST' && p === '/api/photos') {
      if (me.photos.size >= 100) return err(413, 'full', 'Photo storage is full.');
      const id = 'ph' + (++S.n);
      me.photos.set(id, { bytes: body, type: headers['Content-Type'] });
      return json(201, { id });
    }
    const m = /^\/api\/photos\/([^/]+)$/.exec(p);
    if (m) {
      const ph = me.photos.get(m[1]);
      if (!ph) return err(404, 'not_found', 'No such photo.');
      if (method === 'GET') return new Response(ph.bytes, { status: 200, headers: { 'Content-Type': ph.type } });
      if (method === 'DELETE') { me.photos.delete(m[1]); return empty(); }
    }
    return err(404, 'not_found', 'No such route.');
  };

  S.fetch = async (url, init = {}) => {
    const method = (init.method || 'GET').toUpperCase();
    const u = new URL(url, 'http://trailrise.test');
    let body = init.body;
    if (body && typeof body !== 'string') body = Buffer.from(await body.arrayBuffer());
    S.calls.push({ method, path: u.pathname, since: u.searchParams.get('since'), body: typeof body === 'string' ? body : undefined });
    if (S.down) throw new TypeError('network down');
    if (S.hang) return new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
    if (S.delay) await sleep(S.delay);
    if (S.override) { const r = S.override(method, u.pathname, S.calls.length); if (r) return r; }
    return route(method, u, init.headers || {}, body);
  };
  S.posts = () => S.calls.filter(c => c.method === 'POST' && c.path === '/api/sync');
  S.gets = () => S.calls.filter(c => c.method === 'GET' && c.path === '/api/sync');
  return S;
}

/* Builds a fresh page: window, storage, caches and server. Returns { cloud, S, ls, win, doc, reloads, cacheStore } */
function makeEnv(opts = {}) {
  const S = makeServer();
  if (opts.pageSize) S.pageSize = opts.pageSize;
  const ls = makeLocalStorage();
  const cacheStore = new Map();
  const reloads = { n: 0 };
  const docEt = new EventTarget(), winEt = new EventTarget();
  const doc = {
    hidden: false,
    addEventListener: (t, f) => docEt.addEventListener(t, f),
    fire: t => docEt.dispatchEvent(new Event(t))
  };
  const caches = {
    open: async name => {
      if (!cacheStore.has(name)) cacheStore.set(name, new Map());
      const m = cacheStore.get(name);
      return {
        match: async url => { const r = m.get(url); return r ? r.clone() : undefined; },
        put: async (url, res) => { m.set(url, res.clone()); },
        delete: async url => m.delete(url)
      };
    },
    delete: async name => { S.cacheDeletes.push(name); return cacheStore.delete(name); },
    keys: async () => [...cacheStore.keys()]
  };
  const ctx = {
    TRAILRISE: { api: '', timeoutMs: opts.timeoutMs || 2000 },
    localStorage: ls,
    caches,
    navigator: { onLine: true },
    location: { reload: () => { reloads.n++; } },
    addEventListener: (t, f, o) => winEt.addEventListener(t, f, o),
    document: doc,
    fetch: S.fetch,
    Response, Request, Blob, URL, TextEncoder, AbortController, Event, EventTarget,
    setTimeout, clearTimeout, setInterval, clearInterval, console
  };
  ctx.window = ctx;
  if (opts.idb) { /* IndexedDB is not stubbed: cloud.js uses its localStorage fallback here */ }
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx, { filename: 'cloud.js' });
  const cloud = ctx.cloud;
  envs.push(cloud);
  return { cloud, S, ls, win: ctx, doc, reloads, cacheStore };
}
const envs = [];
afterEach(() => { for (const c of envs.splice(0)) c._stop(); });

/* a signed in phone: the account exists on the server and the session is saved on the phone */
async function signedIn(opts) {
  const env = makeEnv(opts);
  const r = env.S.addUser('Asha', 'asha@example.com', 'correct horse');
  await env.cloud._login('asha@example.com', 'correct horse');
  await env.cloud.loaded;
  await env.cloud._pull();
  env.S.calls.length = 0;
  return { ...env, uid: r.user.id, token: r.token };
}

const item = (id, t, u, extra = {}) => ({ id, t, u, ...extra });
/* copies snapshot docs into this realm so deepEqual is happy */
const texts = docs => [...docs].map(d => d.data().t);

test('offline start: a saved session shows the phone copy first, from cache', async () => {
  const env = makeEnv();
  const { S, ls, cloud } = env;
  const r = S.addUser('Asha', 'asha@example.com', 'pw');
  ls.setItem('tr.cloud.meta:session', JSON.stringify({ token: r.token, user: r.user }));
  ls.setItem('tr.cloud.meta:state', JSON.stringify({ uid: r.user.id, cursor: 0, isNew: false }));
  ls.setItem('tr.cloud.item:goals/g1', JSON.stringify(item('g1', 'Read 12 books', 1000)));
  S.down = true;

  const snaps = [];
  cloud.lists.goals.onSnapshot(s => snaps.push(s));
  const user = await cloud.ready;
  assert.equal(user.email, 'asha@example.com');
  assert.equal(cloud.user.email, 'asha@example.com');
  await sleep(20);
  assert.ok(snaps.length >= 1);
  assert.equal(snaps[0].metadata.fromCache, true);
  assert.deepEqual(texts(snaps[0].docs), ['Read 12 books']);
  assert.equal(S.posts().length, 0);
});

test('signed out phone: ready waits for a sign in, then resolves', async () => {
  const { cloud, S } = makeEnv();
  await cloud.loaded;
  assert.equal(cloud.user, null);
  let resolved = false;
  cloud.ready.then(() => { resolved = true; });
  await sleep(10);
  assert.equal(resolved, false);
  S.addUser('Asha', 'asha@example.com', 'pw');
  await cloud._login('asha@example.com', 'pw');
  assert.equal(resolved, true);
  assert.equal(cloud.user.name, 'Asha');
  assert.equal(cloud.isNew, false);
});

test('sign up marks the person as new until the app clears it', async () => {
  const { cloud } = makeEnv();
  await cloud._signup('Ravi', 'ravi@example.com', 'long enough');
  assert.equal(cloud.isNew, true);
  cloud.isNew = false;
  assert.equal(cloud.isNew, false);
});

test('sign up with a taken email rejects with the server code', async () => {
  const { cloud, S } = makeEnv();
  S.addUser('Asha', 'asha@example.com', 'pw');
  await assert.rejects(cloud._signup('Other', 'asha@example.com', 'pw'), { code: 'email_taken' });
  await assert.rejects(cloud._login('asha@example.com', 'nope'), { code: 'wrong_login' });
});

test('conflict: the server copy is newer, so the phone takes it and listeners hear about it', async () => {
  const { cloud, S, uid } = await signedIn();
  S.putItem(uid, 'goals', item('g1', 'server version', 2000));
  await cloud._pull();
  const seen = [];
  cloud.lists.goals.onSnapshot(s => seen.push(texts(s.docs)));
  await sleep(5);
  S.calls.length = 0;

  await cloud.lists.goals.doc('g1').set(item('g1', 'old phone edit', 1000));
  assert.equal(S.posts().length, 1);
  const last = seen.at(-1);
  assert.deepEqual(last, ['server version']);
});

test('a newer local value is not overwritten by a pull of an older server copy', async () => {
  const { cloud, S, uid } = await signedIn();
  S.down = true;
  await assert.rejects(cloud.lists.goals.doc('g2').set(item('g2', 'local, newer', 5000)), { code: 'unavailable' });
  S.down = false;
  S.putItem(uid, 'goals', item('g2', 'server, older', 1000));
  await cloud._pull();
  let docs = null;
  cloud.lists.goals.onSnapshot(s => { docs = s.docs; });
  await sleep(5);
  assert.equal(docs.find(d => d.id === 'g2').data().t, 'local, newer');
});

test('batching: calls made together make one POST and every promise settles from its own result', async () => {
  const { cloud, S } = await signedIn();
  const ps = [];
  for (let i = 0; i < 5; i++) ps.push(cloud.lists.tasks.doc('t' + i).set(item('t' + i, 'task ' + i, 10 + i)));
  ps.push(cloud.lists.tasks.doc('gone').delete());
  await Promise.all(ps);
  assert.equal(S.posts().length, 1);
  const body = JSON.parse(S.posts()[0].body);
  assert.equal(body.ops.length, 6);
  assert.equal(body.ops.filter(o => o.d === null).length, 1);
});

test('batching: more than 200 ops go out in several POSTs of at most 200', async () => {
  const { cloud, S } = await signedIn();
  const ps = [];
  for (let i = 0; i < 250; i++) ps.push(cloud.lists.notes.doc('n' + i).set(item('n' + i, 'note ' + i, 10 + i)));
  await Promise.all(ps);
  const sizes = S.posts().map(p => JSON.parse(p.body).ops.length);
  assert.deepEqual(sizes, [200, 50]);
});

test('a write that fails is rejected, not queued: nothing is sent when the network returns', async () => {
  const { cloud, S } = await signedIn();
  S.down = true;
  await assert.rejects(cloud.lists.notes.doc('n1').set(item('n1', 'hello', 1)), { code: 'unavailable' });
  S.down = false;
  S.calls.length = 0;
  await cloud._pull();
  assert.equal(S.posts().length, 0);
});

test('bad ids and oversized items are refused before any network call', async () => {
  const { cloud, S } = await signedIn();
  await assert.rejects(cloud.lists.notes.doc('has space').set(item('has space', 'x', 1)), { code: 'invalid_argument' });
  await assert.rejects(cloud.lists.notes.doc('n2').set(item('n2', 'x'.repeat(40000), 1)), { code: 'invalid_argument' });
  assert.equal(S.posts().length, 0);
});

test('server says the storage is full: rejects with quota_exceeded', async () => {
  const { cloud, S } = await signedIn();
  S.override = (m, p) => (m === 'POST' && p === '/api/sync'
    ? new Response(JSON.stringify({ error: { code: 'full', message: 'Storage is full.' } }), { status: 413 }) : null);
  await assert.rejects(cloud.lists.notes.doc('n3').set(item('n3', 'x', 1)), { code: 'quota_exceeded' });
});

test('a timed out request rejects with unavailable', async () => {
  const { cloud, S } = makeEnv({ timeoutMs: 40 });
  S.addUser('Asha', 'asha@example.com', 'pw');
  S.hang = true;
  await assert.rejects(cloud._login('asha@example.com', 'pw'), { code: 'unavailable' });
});

test('paging: follows more until the end, and the cursor only moves past applied items', async () => {
  const { cloud, S, uid, ls } = await signedIn({ pageSize: 2 });
  for (let i = 1; i <= 5; i++) S.putItem(uid, 'notes', item('p' + i, 'paged ' + i, i));
  await cloud._pull();
  assert.deepEqual(S.gets().map(g => g.since), ['0', '2', '4']);
  let docs = null;
  cloud.lists.notes.onSnapshot(s => { docs = s.docs; });
  await sleep(5);
  assert.equal(docs.length, 5);
  assert.equal(JSON.parse(ls.getItem('tr.cloud.meta:state')).cursor, 5);

  /* a failure on the second page: the cursor stays after page one */
  S.putItem(uid, 'notes', item('q1', 'q1', 20));
  S.putItem(uid, 'notes', item('q2', 'q2', 21));
  S.putItem(uid, 'notes', item('q3', 'q3', 22));
  S.pageSize = 1;
  S.calls.length = 0;
  let n = 0;
  S.override = (m, p) => (m === 'GET' && p === '/api/sync' && ++n === 2 ? new Response('{}', { status: 500 }) : null);
  await cloud._pull();
  S.override = null;
  const sinces = S.gets().map(g => g.since);
  assert.equal(sinces[0], '5');
  const saved = JSON.parse(ls.getItem('tr.cloud.meta:state')).cursor;
  assert.equal(saved, 6);
  const before = S.gets().length;
  await cloud._pull();
  assert.equal(S.gets()[before].since, String(saved));
});

test('only one pull runs at a time', async () => {
  const { cloud, S } = await signedIn();
  S.delay = 30;
  S.calls.length = 0;
  await Promise.all([cloud._pull(), cloud._pull(), cloud._pull()]);
  assert.equal(S.gets().length, 1);
});

test('a 401 on sync signs the phone out, keeps the copy, and asks for sign in again', async () => {
  const { cloud, S, token } = await signedIn();
  const users = [];
  cloud.onUser(u => users.push(u));
  cloud.lists.goals.doc('keep').set(item('keep', 'kept', 1)).catch(() => {});
  await sleep(5);
  S.revoke(token);
  await cloud._pull();
  assert.equal(cloud.user, null);
  assert.equal(users.at(-1), null);
  let ready = false;
  cloud.ready.then(() => { ready = true; });
  await sleep(10);
  assert.equal(ready, false);
  let docs = null;
  cloud.lists.goals.onSnapshot(s => { docs = s.docs; });
  await sleep(5);
  assert.equal(docs.find(d => d.id === 'keep').data().t, 'kept');
});

test('sign out removes everything personal, including photos, then reloads', async () => {
  const { cloud, S, ls, reloads, cacheStore } = await signedIn();
  ls.setItem('gh.out', '{}');
  ls.setItem('gh.draft', 'secret draft');
  ls.setItem('gh.gmode', 'list');
  await cloud.lists.goals.doc('g9').set(item('g9', 'mine', 3));
  const up = await cloud.photos.upload(new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }));
  assert.ok(cacheStore.get('trailrise-photos').size === 1);

  await cloud.signOut();
  assert.equal(reloads.n, 1);
  assert.equal(cloud.user, null);
  assert.deepEqual(Object.keys(ls).filter(k => k.startsWith('gh.') || k.startsWith('tr.cloud.')), []);
  assert.deepEqual(S.cacheDeletes, ['trailrise-photos']);
  assert.equal(S.tokens.size, 0);
  let docs = null;
  cloud.lists.goals.onSnapshot(s => { docs = s.docs; });
  await sleep(5);
  assert.equal(docs.length, 0);
  assert.ok(up.id);
});

test('delete account removes the local copy and reloads', async () => {
  const { cloud, S, ls, reloads } = await signedIn();
  ls.setItem('gh.draft', 'x');
  await assert.rejects(cloud.deleteAccount('wrong'), { code: 'invalid' });
  assert.equal(reloads.n, 0);
  await cloud.deleteAccount('correct horse');
  assert.equal(reloads.n, 1);
  assert.equal(cloud.user, null);
  assert.equal(Object.keys(ls).filter(k => k.startsWith('gh.')).length, 0);
});

test('change password: the server answer is passed on, and the session stays', async () => {
  const { cloud } = await signedIn();
  await assert.rejects(cloud.changePassword('nope', 'new one here'), { code: 'invalid' });
  await cloud.changePassword('correct horse', 'new one here');
  assert.ok(cloud.user);
});

test('photos: upload is cached so the photo shows offline', async () => {
  const { cloud, S } = await signedIn();
  const blob = new Blob([new Uint8Array([9, 9, 9])], { type: 'image/jpeg' });
  const { id } = await cloud.photos.upload(blob);
  S.down = true;
  const url = await cloud.photos.url(id);
  assert.match(url, /^blob:/);
  await assert.rejects(cloud.photos.upload(new Blob([new Uint8Array(1)], { type: 'text/plain' })), { code: 'invalid_argument' });
});

test('photo that was never cached and is offline rejects with unavailable', async () => {
  const { cloud, S } = await signedIn();
  S.down = true;
  await assert.rejects(cloud.photos.url('phx1'), { code: 'unavailable' });
});

test('coming back to the front pulls changes, but not while hidden', async () => {
  const { cloud, S, uid, doc } = await signedIn();
  S.putItem(uid, 'vision', item('v1', 'card', 1));
  doc.hidden = true;
  doc.fire('visibilitychange');
  await sleep(5);
  assert.equal(S.gets().length, 0);
  doc.hidden = false;
  doc.fire('visibilitychange');
  await sleep(10);
  assert.equal(S.gets().length, 1);
  let docs = null;
  cloud.lists.vision.onSnapshot(s => { docs = s.docs; });
  await sleep(5);
  assert.equal(docs.find(d => d.id === 'v1').data().t, 'card');
});
