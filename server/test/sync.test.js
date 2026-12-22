import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp, api, signup } from './helpers.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const set = (c, id, u, extra = {}) => ({ c, id, d: { t: `${id} text`, u, ...extra } });
const del = (c, id, u) => ({ c, id, d: null, u });

describe('sync', () => {
  let ctx;
  before(async () => {
    ctx = await startTestApp();
  });
  after(async () => {
    await ctx.close();
  });

  const pull = (u, since = 0) => api(ctx, 'GET', `/api/sync?since=${since}`, { token: u.token });
  const push = (u, ops) => api(ctx, 'POST', '/api/sync', { token: u.token, body: { ops } });

  it('an empty account starts at rev 0 with no items', async () => {
    const u = await signup(ctx);
    const r = await pull(u);
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, { items: [], rev: 0, more: false });
  });

  it('writes get increasing revs, and since returns only what is newer', async () => {
    const u = await signup(ctx);
    const w = await push(u, [set('goals', 'g1', 1000), set('notes', 'n1', 1000)]);
    assert.equal(w.status, 200);
    assert.deepEqual(w.json.results.map((x) => x.ok), [true, true]);
    assert.equal(w.json.rev, 2);

    const all = await pull(u);
    assert.equal(all.json.items.length, 2);
    assert.equal(all.json.rev, 2);

    await push(u, [set('tasks', 't1', 1000)]);
    const newer = await pull(u, 2);
    assert.deepEqual(newer.json.items.map((i) => i.id), ['t1']);
    assert.equal(newer.json.rev, 3);
  });

  it('newest "u" wins: an older write is refused and the stored copy comes back', async () => {
    const u = await signup(ctx);
    await push(u, [set('goals', 'g1', 5000)]);
    const older = await push(u, [{ c: 'goals', id: 'g1', d: { t: 'old', u: 4000 } }]);
    assert.equal(older.json.results[0].ok, false);
    assert.equal(older.json.results[0].d.t, 'g1 text');

    const newer = await push(u, [{ c: 'goals', id: 'g1', d: { t: 'new', u: 6000 } }]);
    assert.equal(newer.json.results[0].ok, true);
    assert.equal((await pull(u)).json.items[0].d.t, 'new');
  });

  it('a delete is kept as a marker: hidden from a fresh device, seen by a device that synced before', async () => {
    const u = await signup(ctx);
    await push(u, [set('tasks', 'd1', 1000)]);
    const before = await pull(u); // rev 1
    const w = await push(u, [del('tasks', 'd1', 2000)]);
    assert.equal(w.json.results[0].ok, true);
    assert.equal(w.json.results[0].d, null);

    assert.deepEqual((await pull(u, 0)).json.items, [], 'since=0 leaves out deleted items');
    const later = await pull(u, before.json.rev);
    assert.equal(later.json.items.length, 1);
    assert.equal(later.json.items[0].d, null);
    assert.equal(later.json.items[0].id, 'd1');
  });

  it('an older delete does not remove a newer edit', async () => {
    const u = await signup(ctx);
    await push(u, [set('notes', 'n9', 5000)]);
    const r = await push(u, [del('notes', 'n9', 4000)]);
    assert.equal(r.json.results[0].ok, false);
    assert.equal((await pull(u)).json.items[0].d.t, 'n9 text');
  });

  it('clamps a "u" far in the future', async () => {
    const u = await signup(ctx);
    const farFuture = Date.now() + 10 * 365 * 24 * 3600 * 1000;
    await push(u, [set('vision', 'v1', farFuture)]);
    const item = (await pull(u)).json.items[0];
    assert.ok(item.d.u < Date.now() + 10 * 60 * 1000, 'u was clamped to a few minutes ahead');
  });

  it('rejects bad input with 400 and changes nothing', async () => {
    const u = await signup(ctx);
    const bad = [
      { ops: 'nope' },
      { ops: [{ c: 'secrets', id: 'a', d: { u: 1 } }] },
      { ops: [{ c: 'goals', id: 'has space', d: { u: 1 } }] },
      { ops: [{ c: 'goals', id: 'x'.repeat(81), d: { u: 1 } }] },
      { ops: [{ c: 'goals', id: 'ok', d: 'text' }] },
      { ops: [{ c: 'goals', id: 'ok', d: { t: 'no time' } }] },
      { ops: [{ c: 'goals', id: 'ok', d: { u: '5' } }] },
      { ops: [{ c: 'goals', id: 'ok', d: { u: 1, id: 'other' } }] },
      { ops: [{ c: 'goals', id: 'ok', d: { u: 1, big: 'x'.repeat(33 * 1024) } }] },
      { ops: [del('goals', 'ok', -5)] },
      { ops: Array.from({ length: 201 }, (_, i) => set('goals', `g${i}`, 1)) },
      { ops: [{ c: { $ne: 'x' }, id: 'a', d: { u: 1 } }] },
      { ops: [{ c: 'goals', id: { $gt: '' }, d: { u: 1 } }] },
      { ops: [{ c: 'goals', id: 'ok', d: { u: 1, $set: { x: 1 } } }] }, // stored as text, so harmless
    ];
    for (const body of bad.slice(0, -1)) {
      const r = await push(u, body.ops);
      assert.equal(r.status, 400, JSON.stringify(body).slice(0, 120));
      assert.equal(r.json.error.code, 'invalid');
    }
    assert.equal((await pull(u)).json.items.length, 0);
    const odd = await push(u, bad[bad.length - 1].ops);
    assert.equal(odd.status, 200, 'a field named like an operator is stored as plain data');
    assert.equal((await pull(u)).json.items[0].d.$set.x, 1);
  });

  it('rejects bad "since" values', async () => {
    const u = await signup(ctx);
    for (const q of ['abc', '-1', '1.5', '', '1&since=2']) {
      const r = await api(ctx, 'GET', `/api/sync?since=${q}`, { token: u.token });
      assert.equal(r.status, 400, q);
    }
    const dup = await api(ctx, 'GET', '/api/sync?since=1&since=2', { token: u.token });
    assert.equal(dup.status, 400, 'a repeated parameter is an array, which is refused');
  });

  it('pages through more than 500 items without gaps or repeats', async () => {
    const u = await signup(ctx);
    for (let b = 0; b < 6; b++) {
      const ops = Array.from({ length: 200 }, (_, i) => set('tasks', `p${b * 200 + i}`, 1000));
      assert.equal((await push(u, ops)).status, 200);
    }
    const seen = [];
    let cursor = 0;
    let pages = 0;
    for (;;) {
      const r = await pull(u, cursor);
      pages += 1;
      seen.push(...r.json.items.map((i) => i.id));
      cursor = r.json.rev;
      if (!r.json.more) break;
    }
    assert.equal(seen.length, 1200);
    assert.equal(new Set(seen).size, 1200);
    assert.equal(pages, 3);
  });

  it('a person can hold at most 5000 items', async () => {
    const u = await signup(ctx);
    for (let b = 0; b < 25; b++) {
      const ops = Array.from({ length: 200 }, (_, i) => set('tasks', `q${b * 200 + i}`, 1000));
      assert.equal((await push(u, ops)).status, 200);
    }
    const over = await push(u, [set('tasks', 'one-too-many', 1000)]);
    assert.equal(over.status, 413);
    assert.equal(over.json.error.code, 'full');
    // Editing an existing item is still allowed at the limit.
    const edit = await push(u, [set('tasks', 'q0', 2000)]);
    assert.equal(edit.status, 200);
    assert.equal(edit.json.results[0].ok, true);
  });

  it('two people never see or change each other\'s items', async () => {
    const a = await signup(ctx);
    const b = await signup(ctx);
    await push(a, [set('goals', 'shared-id', 1000)]);
    assert.equal((await pull(b)).json.items.length, 0);

    const bDelete = await push(b, [del('goals', 'shared-id', 9000)]);
    assert.equal(bDelete.status, 200);
    const aItems = (await pull(a)).json.items;
    assert.equal(aItems.length, 1);
    assert.equal(aItems[0].d.t, 'shared-id text', "B's delete did not touch A's item");

    // B's own delete was at u=9000, so B's re-create must be newer to win.
    await push(b, [set('goals', 'shared-id', 10000, { t: 'B only' })]);
    assert.equal((await pull(a)).json.items[0].d.t, 'shared-id text');
    assert.equal((await pull(b, 0)).json.items[0].d.t, 'B only');
  });

  it('a client that reads since=N never misses a change, even with simultaneous syncs', async () => {
    const u = await signup(ctx);
    const batches = Array.from({ length: 30 }, (_, b) =>
      Array.from({ length: 5 }, (_, i) => set('notes', `c${b}-${i}`, 1000)),
    );
    const writers = Promise.all(batches.map((ops) => push(u, ops)));

    const seen = new Set();
    let cursor = 0;
    let done = false;
    const reader = (async () => {
      for (let i = 0; i < 1000 && (!done || seen.size < 150); i++) {
        const r = await pull(u, cursor);
        for (const it of r.json.items) seen.add(it.id);
        cursor = r.json.rev;
        if (!r.json.more && r.json.items.length === 0) await sleep(5);
      }
    })();

    const results = await writers;
    done = true;
    await reader;
    assert.ok(results.every((r) => r.status === 200));
    assert.equal(seen.size, 150, 'every change arrived through the cursor');
    const all = (await pull(u, 0)).json.items.map((i) => i.id);
    assert.equal(all.length, 150);
    for (const id of all) assert.ok(seen.has(id), `missing ${id}`);
  });

  it('an empty ops list just returns the current rev', async () => {
    const u = await signup(ctx);
    await push(u, [set('vision', 'v9', 1000)]);
    const r = await push(u, []);
    assert.deepEqual(r.json, { rev: 1, results: [] });
  });
});
