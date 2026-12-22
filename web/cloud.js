/* cloud.js: the sync client. Plain script, sets window.cloud. Contract: docs/architecture.md.
   Keeps the last known items and the signed in person on the phone (IndexedDB, localStorage as a fallback),
   pulls changes with `since`, batches writes into one POST, and never queues unsent changes (app.js does that). */
(function () {
'use strict';
const W = window;
/* A phone app with no server address in config.js keeps everything on the phone and has no accounts. */
if (W.native && W.native.platform !== 'web' && !(W.TRAILRISE && W.TRAILRISE.api)) return;
const LISTS = ['goals', 'tasks', 'notes', 'vision'];
const DB_NAME = 'trailrise-cloud', STORE = 'kv', LS = 'tr.cloud.', PHOTO_CACHE = 'trailrise-photos';
const MAX_OPS = 200, MAX_ITEM = 32 * 1024, MAX_PHOTO = 1.5 * 1024 * 1024;
const FLUSH_MS = 25, PULL_MS = 60000;
const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const UNREACHABLE = 'Trailrise cannot be reached. Check your internet and try again.';

const apiBase = () => String((W.TRAILRISE && W.TRAILRISE.api) || '').replace(/\/+$/, '');
const timeoutMs = () => (W.TRAILRISE && W.TRAILRISE.timeoutMs) || 70000;
const bytes = s => new TextEncoder().encode(s).length;
const fail = (code, message) => ({ code, message });
const photoUrl = id => apiBase() + '/api/photos/' + id;

/* ---------- small key value store: IndexedDB, or localStorage when IndexedDB is missing or fails ---------- */
const kv = {
  idb: null,
  async open() {
    if (!W.indexedDB) return;
    await new Promise(res => {
      let req;
      try { req = W.indexedDB.open(DB_NAME, 1); } catch (e) { return res(); }
      req.onupgradeneeded = () => { try { req.result.createObjectStore(STORE); } catch (e) { /* already there */ } };
      req.onsuccess = () => { kv.idb = req.result; res(); };
      req.onerror = req.onblocked = () => res();
    });
  },
  all() {
    if (!kv.idb) return Promise.resolve(lsAll());
    return new Promise((res, rej) => {
      const rows = [];
      try {
        const rq = kv.idb.transaction(STORE, 'readonly').objectStore(STORE).openCursor();
        rq.onsuccess = () => { const c = rq.result; if (c) { rows.push([c.key, c.value]); c.continue(); } else res(rows); };
        rq.onerror = () => rej(rq.error);
      } catch (e) { rej(e); }
    });
  },
  /* ops: ['put', key, value] | ['del', key]. One transaction, so a page of changes and its cursor go together. */
  write(ops) {
    if (!ops.length) return Promise.resolve();
    if (!kv.idb) { lsWrite(ops); return Promise.resolve(); }
    return new Promise((res, rej) => {
      try {
        const tx = kv.idb.transaction(STORE, 'readwrite');
        const s = tx.objectStore(STORE);
        for (const op of ops) { if (op[0] === 'put') s.put(op[2], op[1]); else s.delete(op[1]); }
        tx.oncomplete = () => res();
        tx.onerror = tx.onabort = () => rej(tx.error || new Error('write failed'));
      } catch (e) { rej(e); }
    });
  },
  clear() {
    if (!kv.idb) { lsClear(); return Promise.resolve(); }
    return new Promise((res, rej) => {
      try {
        const tx = kv.idb.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).clear();
        tx.oncomplete = () => res();
        tx.onerror = tx.onabort = () => rej(tx.error || new Error('clear failed'));
      } catch (e) { rej(e); }
    });
  }
};
function lsAll() {
  const rows = [];
  try {
    for (const k of Object.keys(W.localStorage)) {
      if (!k.startsWith(LS)) continue;
      try { rows.push([k.slice(LS.length), JSON.parse(W.localStorage.getItem(k))]); } catch (e) { /* skip bad row */ }
    }
  } catch (e) { /* no storage */ }
  return rows;
}
function lsWrite(ops) {
  for (const op of ops) {
    if (op[0] === 'put') W.localStorage.setItem(LS + op[1], JSON.stringify(op[2]));
    else W.localStorage.removeItem(LS + op[1]);
  }
}
function lsClear() {
  for (const k of Object.keys(W.localStorage)) if (k.startsWith(LS)) W.localStorage.removeItem(k);
}
const kvw = ops => kv.write(ops);

/* ---------- state ---------- */
const cache = {}, listeners = {};
LISTS.forEach(c => { cache[c] = new Map(); listeners[c] = new Set(); });
const userListeners = new Set();
const queue = [], objUrls = new Map();
let session = null;                       // { token, user }
let state = { uid: null, cursor: 0, isNew: false };
let liveReady = false;                    // true after the first successful pull
let pulling = null, flushTimer = null, chain = Promise.resolve(), timer = null, wired = false;
let resolveReady, readyP, resolveLoaded, loadedP;
readyP = new Promise(r => { resolveReady = r; });
loadedP = new Promise(r => { resolveLoaded = r; });

const itemKey = (c, id) => 'item:' + c + '/' + id;
const itemOp = (c, id) => { const v = cache[c].get(id); return v ? ['put', itemKey(c, id), v] : ['del', itemKey(c, id)]; };

/* ---------- HTTP ---------- */
/* Throws {status, code, message} for an HTTP error, {code:'unavailable', message} when the network fails or the request times out. */
async function request(method, path, o = {}) {
  const headers = {};
  if (o.auth !== false && session) headers.Authorization = 'Bearer ' + session.token;
  let body;
  if (o.raw) { body = o.raw; headers['Content-Type'] = o.raw.type || 'application/octet-stream'; }
  else if (o.body !== undefined) { body = JSON.stringify(o.body); headers['Content-Type'] = 'application/json'; }
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = setTimeout(() => { if (ctl) ctl.abort(); }, o.timeout || timeoutMs());
  try {
    let res;
    try {
      res = await fetch(apiBase() + path, { method, headers, body, cache: 'no-store', signal: ctl ? ctl.signal : undefined });
    } catch (e) {
      throw fail('unavailable', UNREACHABLE);
    }
    if (!res.ok) {
      let j = null;
      try { j = await res.json(); } catch (e) { /* not json */ }
      const er = (j && j.error) || {};
      throw {
        status: res.status,
        code: er.code || (res.status >= 500 || res.status === 429 ? 'unavailable' : 'invalid'),
        message: er.message || 'Something went wrong. Try again.'
      };
    }
    if (o.response) return res;
    if (res.status === 204) return null;
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}
const toErr = e => fail((e && e.code) || 'unavailable', (e && e.message) || UNREACHABLE);

function syncError(e) {
  if (e && (e.status === 413 || e.code === 'full')) return fail('quota_exceeded', e.message || 'Storage is full.');
  if (e && (e.status === 400 || e.status === 403 || e.code === 'invalid')) return fail('invalid_argument', e.message || 'This could not be saved.');
  return fail('unavailable', (e && e.message) || 'Not saved yet. Trying again.');
}

/* ---------- applying changes ---------- */
const newerLocal = (local, u) => (Number(local.u) || 0) > (Number(u) || 0);

/* A server item (from a pull). Returns true when the phone's copy changed. A newer local value always wins. */
function applyRemote(it) {
  if (!it || !LISTS.includes(it.c) || typeof it.id !== 'string') return false;
  const m = cache[it.c], local = m.get(it.id);
  if (it.d === null) {
    if (!local) return false;
    if (it.u !== undefined && newerLocal(local, it.u)) return false;
    m.delete(it.id);
    return true;
  }
  if (!it.d || typeof it.d !== 'object') return false;
  if (local && newerLocal(local, it.d.u)) return false;
  const d = { ...it.d, id: it.id };
  if (local && JSON.stringify(local) === JSON.stringify(d)) return false;
  m.set(it.id, d);
  return true;
}
function setFromServer(c, id, d) {
  if (d === null || d === undefined) cache[c].delete(id);
  else cache[c].set(id, { ...d, id });
}

/* ---------- snapshots ---------- */
function snapshotOf(c) {
  const docs = [...cache[c].values()].map(d => ({ id: d.id, data: () => ({ ...d }) }));
  return { docs, size: docs.length, empty: docs.length === 0, metadata: { fromCache: !liveReady } };
}
function emit(c) {
  if (!listeners[c].size) return;
  const snap = snapshotOf(c);
  for (const cb of [...listeners[c]]) { try { cb(snap); } catch (e) { console.error(e); } }
}
function emitUser() {
  const u = cloud.user;
  for (const cb of [...userListeners]) { try { cb(u); } catch (e) { console.error(e); } }
}

/* ---------- pulling ---------- */
function pull() {
  if (!session) return Promise.resolve();
  if (pulling) return pulling;
  pulling = (async () => {
    try {
      let more = true;
      while (more && session) {
        const since = state.cursor;
        const page = await request('GET', '/api/sync?since=' + encodeURIComponent(since));
        if (!session) return;
        const items = Array.isArray(page && page.items) ? page.items : [];
        const touched = [], dirty = new Set();
        for (const it of items) {
          if (applyRemote(it)) { touched.push([it.c, it.id]); dirty.add(it.c); }
        }
        more = !!(page && page.more);
        let next = since;
        for (const it of items) next = Math.max(next, Number(it.rev) || 0);
        if (!more) next = Math.max(next, Number(page && page.rev) || 0);
        if (more && !items.length) break;
        /* the cursor moves only after this page is applied, so nothing is skipped */
        const st = { ...state, cursor: next };
        await kvw(touched.map(([c, id]) => itemOp(c, id)).concat([['put', 'meta:state', st]])).catch(() => {});
        state = st;
        dirty.forEach(emit);
      }
      if (session && !liveReady) { liveReady = true; LISTS.forEach(emit); }
    } catch (e) {
      if (e && e.status === 401) signedOut();
    } finally {
      pulling = null;
    }
  })();
  return pulling;
}

function startSync() {
  if (!wired && W.addEventListener) {
    wired = true;
    W.addEventListener('online', () => { pull(); });
    if (W.document) W.document.addEventListener('visibilitychange', () => { if (!W.document.hidden) pull(); });
  }
  if (!timer) timer = setInterval(() => { if (!(W.document && W.document.hidden)) pull(); }, PULL_MS);
  pull();
}
function stopSync() { if (timer) { clearInterval(timer); timer = null; } }

/* ---------- writing: batched, one POST per up to 200 ops ---------- */
function settle(p, ok, err) {
  if (p.done) return;
  p.done = true;
  if (ok) p.resolve(); else p.reject(err);
}
function enqueue(c, id, d, u) {
  return new Promise((resolve, reject) => {
    queue.push({ c, id, d, u, resolve, reject, done: false });
    if (flushTimer === null) flushTimer = setTimeout(flush, FLUSH_MS);
  });
}
function flush() {
  flushTimer = null;
  const all = queue.splice(0);
  for (let i = 0; i < all.length; i += MAX_OPS) {
    const part = all.slice(i, i + MAX_OPS);
    chain = chain.then(() => sendBatch(part));
  }
}
async function sendBatch(part) {
  try {
    if (!session) { part.forEach(p => settle(p, false, fail('unavailable', 'Sign in to save changes.'))); return; }
    /* several calls on one item in one batch: the last one is sent, every caller gets its result */
    const groups = new Map();
    for (const p of part) {
      const k = p.c + '\u0000' + p.id;
      let g = groups.get(k);
      if (!g) { g = { c: p.c, id: p.id, waiters: [] }; groups.set(k, g); }
      g.d = p.d; g.u = p.u; g.waiters.push(p);
    }
    const ops = [...groups.values()].map(g => g.d ? { c: g.c, id: g.id, d: g.d } : { c: g.c, id: g.id, d: null, u: g.u });
    let res;
    try {
      res = await request('POST', '/api/sync', { body: { ops } });
    } catch (e) {
      if (e && e.status === 401) signedOut();
      const err = e && e.status === 401 ? fail('unavailable', 'Sign in again to keep saving. Your changes are kept on this phone.') : syncError(e);
      part.forEach(p => settle(p, false, err));
      return;
    }
    if (!session) { part.forEach(p => settle(p, false, fail('unavailable', 'Signed out. Nothing was saved.'))); return; }
    const byKey = new Map(((res && res.results) || []).map(r => [r.c + '\u0000' + r.id, r]));
    const touched = [];
    for (const g of groups.values()) {
      const r = byKey.get(g.c + '\u0000' + g.id);
      if (!r) { g.waiters.forEach(p => settle(p, false, fail('unavailable', 'Not saved yet. Trying again.'))); continue; }
      if (!r.ok && 'd' in r) { setFromServer(g.c, g.id, r.d); touched.push([g.c, g.id]); }
      g.waiters.forEach(p => settle(p, true));
    }
    if (touched.length) {
      new Set(touched.map(t => t[0])).forEach(emit);
      kvw(touched.map(([c, id]) => itemOp(c, id))).catch(() => {});
    }
  } catch (e) {
    part.forEach(p => settle(p, false, fail('unavailable', 'Not saved yet. Trying again.')));
  }
}

function check(c, id, d) {
  if (!LISTS.includes(c)) return fail('invalid_argument', 'This list does not exist.');
  if (typeof id !== 'string' || !ID_RE.test(id)) return fail('invalid_argument', 'This item has a bad id.');
  if (d !== null) {
    if (!d || typeof d !== 'object' || Array.isArray(d)) return fail('invalid_argument', 'This could not be saved.');
    if (d.id !== undefined && d.id !== id) return fail('invalid_argument', 'This item has a bad id.');
    const copy = { ...d, id, u: typeof d.u === 'number' ? d.u : Date.now() };
    if (bytes(JSON.stringify(copy)) > MAX_ITEM) return fail('invalid_argument', 'This is too long to save. Shorten it and try again.');
  }
  return null;
}
function write(c, id, d) {
  const bad = check(c, id, d);
  if (bad) return Promise.reject(bad);
  if (!session) return Promise.reject(fail('unavailable', 'Sign in to save changes.'));
  const u = Date.now();
  let copy = null;
  if (d !== null) { copy = { ...d, id, u: typeof d.u === 'number' ? d.u : u }; cache[c].set(id, copy); }
  else cache[c].delete(id);
  emit(c);
  kvw([itemOp(c, id)]).catch(() => {});
  return enqueue(c, id, copy, copy ? copy.u : u);
}

/* ---------- sessions ---------- */
async function clearData() {
  LISTS.forEach(c => cache[c].clear());
  state = { uid: null, cursor: 0, isNew: false };
  await kv.clear().catch(() => {});
}
async function startSession(r, isNew) {
  await loadedP;
  if (!r || !r.token || !r.user) throw fail('unavailable', UNREACHABLE);
  const user = { id: String(r.user.id), name: r.user.name, email: r.user.email };
  if (state.uid && state.uid !== user.id) await clearData();
  session = { token: r.token, user };
  state = { uid: user.id, cursor: state.uid === user.id ? state.cursor : 0, isNew: !!isNew };
  await kvw([['put', 'meta:session', session], ['put', 'meta:state', state]]).catch(() => {});
  resolveReady(session.user);
  emitUser();
  startSync();
}
/* the server no longer knows this session: sign out on this phone, keep the data for the same person */
function signedOut() {
  if (!session) return;
  session = null;
  stopSync();
  readyP = new Promise(r => { resolveReady = r; });
  kvw([['del', 'meta:session']]).catch(() => {});
  emitUser();
}
async function wipeEverything() {
  stopSync();
  session = null;
  if (flushTimer !== null) { clearTimeout(flushTimer); flushTimer = null; }
  queue.splice(0).forEach(p => settle(p, false, fail('unavailable', 'Signed out. Nothing was saved.')));
  await clearData();
  for (const u of objUrls.values()) { try { URL.revokeObjectURL(u); } catch (e) { /* ignore */ } }
  objUrls.clear();
  try { lsClear(); W.localStorage && Object.keys(W.localStorage).forEach(k => { if (k.startsWith('gh.')) W.localStorage.removeItem(k); }); } catch (e) { /* ignore */ }
  try { if (W.caches) await W.caches.delete(PHOTO_CACHE); } catch (e) { /* ignore */ }
  emitUser();
}
function reload() { try { W.location.reload(); } catch (e) { /* ignore */ } }

async function signup(name, email, password) {
  let r;
  try { r = await request('POST', '/api/auth/signup', { body: { name, email, password }, auth: false }); }
  catch (e) { throw toErr(e); }
  await startSession(r, true);
}
async function login(email, password) {
  let r;
  try { r = await request('POST', '/api/auth/login', { body: { email, password }, auth: false }); }
  catch (e) { throw toErr(e); }
  await startSession(r, false);
}
async function signOut() {
  await loadedP;
  if (session && !(W.navigator && W.navigator.onLine === false)) {
    try { await request('POST', '/api/auth/logout', { timeout: 5000 }); } catch (e) { /* the phone is cleared anyway */ }
  }
  await wipeEverything();
  reload();
}
async function changePassword(current, next) {
  await loadedP;
  try { await request('POST', '/api/me/password', { body: { current, next } }); }
  catch (e) { throw toErr(e); }
}
async function deleteAccount(password) {
  await loadedP;
  try { await request('DELETE', '/api/me', { body: { password } }); }
  catch (e) { throw toErr(e); }
  await wipeEverything();
  reload();
}

/* ---------- photos: kept in the Cache API so they show offline ---------- */
function photoErr(e) {
  if (e && (e.status === 413 || e.code === 'full')) return fail('quota_exceeded', 'Photo storage is full. Delete an old photo first.');
  if (e && (e.status === 400 || e.status === 403 || e.status === 404)) return fail('invalid_argument', e.message || 'That photo could not be used.');
  return fail('unavailable', (e && e.message) || UNREACHABLE);
}
const photoCache = () => {
  try { return W.caches ? W.caches.open(PHOTO_CACHE).catch(() => null) : Promise.resolve(null); }
  catch (e) { return Promise.resolve(null); }
};
const photoId = id => {
  if (typeof id !== 'string' || !ID_RE.test(id)) throw fail('invalid_argument', 'That photo could not be found.');
  return id;
};
const photos = {
  async upload(blob) {
    if (!session) throw fail('unavailable', 'Sign in to add photos.');
    if (!blob || !/^image\/(jpeg|png|webp)$/.test(blob.type || '')) throw fail('invalid_argument', 'Use a JPEG, PNG or WebP photo.');
    if (blob.size > MAX_PHOTO) throw fail('invalid_argument', 'This photo is too big. Choose one under 1.5 MB.');
    let r;
    try { r = await request('POST', '/api/photos', { raw: blob, timeout: 120000 }); }
    catch (e) { throw photoErr(e); }
    const c = await photoCache();
    if (c) await c.put(photoUrl(r.id), new Response(blob, { headers: { 'Content-Type': blob.type } })).catch(() => {});
    return { id: r.id };
  },
  async url(id) {
    id = photoId(id);
    if (objUrls.has(id)) return objUrls.get(id);
    const c = await photoCache();
    let blob = null;
    if (c) {
      const hit = await c.match(photoUrl(id)).catch(() => null);
      if (hit) blob = await hit.blob();
    }
    if (!blob) {
      if (!session) throw fail('unavailable', 'Sign in to see this photo.');
      let res;
      try { res = await request('GET', '/api/photos/' + id, { response: true }); }
      catch (e) { throw photoErr(e); }
      blob = await res.blob();
      if (c) await c.put(photoUrl(id), new Response(blob, { headers: { 'Content-Type': blob.type || 'image/jpeg' } })).catch(() => {});
    }
    const u = URL.createObjectURL(blob);
    objUrls.set(id, u);
    return u;
  },
  async delete(id) {
    id = photoId(id);
    if (!session) throw fail('unavailable', 'Sign in to delete photos.');
    try { await request('DELETE', '/api/photos/' + id); }
    catch (e) { throw photoErr(e); }
    const c = await photoCache();
    if (c) await c.delete(photoUrl(id)).catch(() => {});
    const u = objUrls.get(id);
    if (u) { try { URL.revokeObjectURL(u); } catch (e) { /* ignore */ } objUrls.delete(id); }
  }
};

/* ---------- the public object ---------- */
const lists = {};
LISTS.forEach(c => {
  lists[c] = {
    doc: id => ({
      id,
      set: item => write(c, id, item),
      delete: () => write(c, id, null)
    }),
    onSnapshot(cb) {
      listeners[c].add(cb);
      loadedP.then(() => { if (listeners[c].has(cb)) cb(snapshotOf(c)); });
      return () => { listeners[c].delete(cb); };
    }
  };
});

const cloud = {
  lists,
  photos: { upload: photos.upload, url: photos.url, delete: photos.delete },
  loaded: loadedP,                       // resolves with the user, or null, once the phone copy is read
  get ready() { return readyP; },
  get user() { return session ? session.user : null; },
  get isNew() { return state.isNew; },
  set isNew(v) { state = { ...state, isNew: !!v }; kvw([['put', 'meta:state', state]]).catch(() => {}); },
  onUser(cb) { userListeners.add(cb); return () => { userListeners.delete(cb); }; },
  signOut,
  changePassword,
  deleteAccount,
  _signup: signup,
  _login: login,
  _pull: pull,
  _stop() {
    stopSync();
    if (flushTimer !== null) { clearTimeout(flushTimer); flushTimer = null; }
  }
};
W.cloud = cloud;

/* ---------- start: read the phone copy first, then the session is usable offline ---------- */
(async () => {
  try {
    await kv.open();
    const rows = await kv.all();
    for (const [k, v] of rows) {
      if (k === 'meta:session') session = v && v.token ? v : null;
      else if (k === 'meta:state') state = { ...state, ...v };
      else if (k.startsWith('item:')) {
        const key = k.slice(5), i = key.indexOf('/');
        const c = key.slice(0, i), id = key.slice(i + 1);
        if (cache[c]) cache[c].set(id, v);
      }
    }
  } catch (e) {
    session = null;
  }
  resolveLoaded(cloud.user);
  if (session) { resolveReady(session.user); startSync(); }
})();
})();
