#!/usr/bin/env node
/** Studio admin → Отчет: the XEMS log matched with the bookings (studio-platform/usage.js). node scripts/test-studio-usage.mjs */
import { strict as assert } from 'node:assert';
import { reconcile, adminUsage } from '../studio-platform/usage.js';

const H = 3600000, T = Date.parse('2026-12-15T08:00:00Z');
const b = (id, h, status = 'booked') => ({ id, start_ms: T + h * H, end_ms: T + h * H + 25 * 60000, status, name: 'К' + id });
const p = (h, o = {}) => ({ id: T + h * H, end_ms: T + h * H + 25 * 60000, work_s: 1500, mode: 'deepwave', program: 'Корем', client: 'Мария', client_id: 3, short: 0, device_id: 'abcd1234', ...o });

// on time, 10 min late, missing, a no-show, a procedure with no booking, a test
let r = reconcile([b('a', 0), b('b', 2), b('c', 4), b('d', 6, 'noshow')], [p(0), p(2 + 10 / 60), p(8), p(1, { short: 1, work_s: 60 })]);
assert.equal(r.matched.length, 2);
assert.deepEqual(r.missing.map((x) => x.id), ['c']);
assert.deepEqual(r.noshow.map((x) => x.id), ['d']);
assert.equal(r.extra.length, 1);
assert.equal(r.extra[0].id, T + 8 * H);
assert.equal(r.tests.length, 1);
// one procedure is not counted for two bookings; the nearer booking takes it
r = reconcile([b('x', 0), b('y', 0.25)], [p(0.25)]);
assert.equal(r.matched.length, 1);
assert.equal(r.matched[0].booking.id, 'x', 'earliest booking first, its nearest procedure');
assert.equal(r.missing.length, 1);
// a test is never a match
r = reconcile([b('a', 0)], [p(0, { short: 1 })]);
assert.equal(r.matched.length, 0);

// adminUsage end to end with a fake XEMS + D1
const rows = [b('a', 0), b('c', 4)];
const env = {
  STUDIO_DB: { prepare: () => ({ bind: () => ({ all: async () => ({ results: rows }) }) }) },
};
const studio = { id: 's1', settings: { xems: 'ergoline', xemsKey: 'K7P2M9XQ', timezone: 'Europe/Sofia' } };
let asked = null;
const fetchFn = async (u, o) => { asked = { u, o }; return { ok: true, json: async () => ({ ok: true, usage: [p(0), p(8)], vr: [{ id: T, end_ms: T + 600000, pkg: 'a.b', label: 'Beat Saber' }] }) }; };
const out = await adminUsage(env, studio, new URL('https://x/?from=2026-12-15&to=2026-12-15'), fetchFn);
assert.ok(asked.u.includes('/v1/usage/studio?studio=ergoline&from=2026-12-14&to=2026-12-16'));
assert.equal(asked.o.headers.Authorization, 'Bearer K7P2M9XQ');
assert.equal(out.totals.done, 1);
assert.equal(out.totals.missing, 1);
assert.equal(out.totals.extra, 1);
assert.equal(out.games[0].name, 'Beat Saber');
assert.equal(out.games[0].secs, 600);
assert.deepEqual(await adminUsage({ ...env }, { id: 's', settings: { xems: '' } }, new URL('https://x/')), { off: 'xems' });
assert.deepEqual(await adminUsage(env, { id: 's', settings: { xems: 'ergoline', xemsKey: '' } }, new URL('https://x/')), { off: 'key' });
const bad = await adminUsage(env, studio, new URL('https://x/'), async () => ({ ok: false, status: 401 }));
assert.equal(bad.error, 'key');
const locked = await adminUsage(env, studio, new URL('https://x/'), async () => ({ ok: false, status: 429 }));
assert.equal(locked.error, 'locked');
console.log('OK studio usage');
