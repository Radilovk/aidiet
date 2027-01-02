#!/usr/bin/env node
/**
 * Studio platform: the API end to end on a real SQLite (node:sqlite as D1), with Google Calendar and Stripe faked.
 *   node scripts/test-studio-platform.mjs
 */
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { strict as assert } from 'node:assert';
import { handleStudioApi, handleStudioSite, studioArrive, studioGoogle } from '../studio-platform/index.js';
import { slotsForMonth, zonedMs, zonedParts, tzOffset } from '../studio-platform/slots.js';
import { normalizeSettings } from '../studio-platform/settings.js';
import { growthStats, segmentOf } from '../studio-platform/growth.js';
import { normalizeNutriInput, APPLIES, GOALS as N_GOALS, FOOD_COND, INTOL as N_INTOL } from '../studio-platform/nutrition.js';

/* ── D1 on node:sqlite ── */
function d1(db) {
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => { const r = db.prepare(sql).run(...args); return { meta: { changes: r.changes } }; },
  });
  return {
    prepare: (sql) => stmt(sql),
    batch: async (list) => { db.exec('BEGIN'); try { const out = []; for (const s of list) out.push(await s.run()); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; } },
  };
}
const db = new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('../studio-platform/schema.sql', import.meta.url), 'utf8'));

const store = new Map();
const kv = {
  get: async (k) => (store.has(k) ? store.get(k) : null),
  put: async (k, v) => { store.set(k, v); },
  delete: async (k) => { store.delete(k); },
};
const sa = (() => {   // a throwaway RSA key, so the service account's JWT really signs
  const { generateKeyPairSync } = globalThis.process.getBuiltinModule('node:crypto');
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return JSON.stringify({ client_email: 'sa@test.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) });
})();
const env = {
  STUDIO_DB: d1(db), page_content: kv, STUDIO_MASTER_KEY: 'm'.repeat(20), GOOGLE_SERVICE_ACCOUNT: sa,
  STUDIO_SECRET_KEY: Buffer.alloc(32, 7).toString('base64'),
};
const waits = [];
const ctx = { waitUntil: (p) => waits.push(p) };

/* ── Google + Stripe, faked ── */
let googleBusy = [];   // [{ start, end }] ISO
const events = new Map();
const setupIntents = new Map();
let piCount = 0;
const mails = [];   // e-mails sent through Resend
globalThis.fetch = async (input, init = {}) => {
  const url = String(input);
  const method = init.method || 'GET';
  const ok = (o) => new Response(JSON.stringify(o), { status: 200 });
  if (url.startsWith('https://oauth2.googleapis.com/token')) return ok({ access_token: 'g', expires_in: 3600 });
  if (url.startsWith('https://www.googleapis.com/calendar/v3/calendars/')) {
    if (method === 'GET') return ok({ items: [...googleBusy.map((b) => ({ start: { dateTime: b.start }, end: { dateTime: b.end } })),
      ...[...events.values()].map((e) => ({ ...e, extendedProperties: { private: { studioBooking: 'x' } } }))] });
    if (method === 'POST') { const id = `ev${events.size + 1}`; events.set(id, JSON.parse(init.body)); return ok({ id }); }
    if (method === 'DELETE') { events.delete(decodeURIComponent(url.split('/').pop())); return new Response(null, { status: 204 }); }
    return ok({});
  }
  if (url.startsWith('https://api.stripe.com/v1/')) {
    const path = url.slice('https://api.stripe.com/v1/'.length).split('?')[0];
    const form = new URLSearchParams(init.body || '');
    if (path === 'customers' && method === 'GET') return ok({ data: [] });
    if (path === 'customers') return ok({ id: 'cus_1' });
    if (path === 'setup_intents' && method === 'POST') {
      const id = `seti_${setupIntents.size + 1}`;
      setupIntents.set(id, { id, status: 'succeeded', customer: form.get('customer'), created: Math.floor(Date.now() / 1000),
        metadata: { studio: form.get('metadata[studio]'), phone: form.get('metadata[phone]'), times: form.get('metadata[times]'), card: form.get('metadata[card]') || undefined },
        payment_method: { id: 'pm_1', card: { brand: 'visa', last4: '4242', exp_year: 2031, exp_month: 1 } } });
      return ok({ client_secret: `${id}_secret` });
    }
    if (path.startsWith('setup_intents/') && method === 'GET') return ok(setupIntents.get(path.split('/')[1]));
    if (path.startsWith('setup_intents/')) { setupIntents.get(path.split('/')[1]).metadata.used = '1'; return ok({}); }
    if (path.startsWith('payment_methods/')) return ok({ id: 'pm_1', customer: 'cus_1', card: { brand: 'visa', last4: '4242', exp_year: 2031, exp_month: 1 } });
    if (path === 'payment_intents') { piCount++; return ok({ id: `pi_${piCount}`, status: 'succeeded' }); }
    if (path === 'refunds') return ok({ id: 're_1', amount: Number(form.get('amount')) });
  }
  if (url === 'https://api.resend.com/emails') { mails.push(JSON.parse(init.body)); return ok({ id: 'm1' }); }
  return new Response('{}', { status: 404 });
};

let acuityFreeMock = null;
let acuityClientMock = null;   // the client's own Acuity hours (XBODY Burgas)   // the worker's Acuity hook (XBODY Burgas while Acuity still runs)
let aiMock = null;   // the nutrition model: prompt → text
async function api(method, path, body, headers = {}) {
  const r = await handleStudioApi(new Request(`https://w.test/api/s/${path}`, {
    method, headers: { 'Content-Type': 'application/json', ...headers }, body: method === 'GET' ? undefined : JSON.stringify(body || {}),
  }), env, ctx, { ...(acuityFreeMock ? { acuityFree: acuityFreeMock } : {}), ...(acuityClientMock ? { acuityClient: acuityClientMock } : {}),
    ...(aiMock ? { ai: aiMock } : {}) });
  await Promise.all(waits.splice(0));
  return { status: r.status, d: await r.json().catch(() => null) };
}

let passed = 0;
// the activity tests need an hour later today: a studio's zone where it is daytime now (late evening in Sofia has none left)
const DAY_TZ = ['Europe/Sofia', 'Asia/Tokyo', 'America/Los_Angeles', 'Pacific/Auckland'].find((tz) => {
  const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(new Date()));
  return h >= 2 && h < 20;
});
async function t(name, fn) { await fn(); passed++; console.log('✓', name); }

/* ── pure: time zones and slots ── */
await t('time zone: Sofia summer / winter, DST day', () => {
  assert.equal(tzOffset('Europe/Sofia', Date.parse('2026-07-01T12:00:00Z')), 180);
  assert.equal(tzOffset('Europe/Sofia', Date.parse('2026-12-01T12:00:00Z')), 120);
  assert.equal(new Date(zonedMs('2026-10-25', '10:00', 'Europe/Sofia')).toISOString(), '2026-10-25T08:00:00.000Z');   // after the change
  assert.equal(new Date(zonedMs('2026-10-24', '10:00', 'Europe/Sofia')).toISOString(), '2026-10-24T07:00:00.000Z');
  assert.deepEqual(zonedParts(Date.parse('2026-10-24T07:00:00Z'), 'Europe/Sofia'), { ymd: '2026-10-24', hm: '10:00' });
});

await t('slots: hour length, buffer, step, closed day, notice, taken', () => {
  const st = normalizeSettings({ slot: { minutes: 20, buffer: 10 }, hours: { mon: [['10:00', '11:30']] }, closed: ['2026-11-09'],
    rules: { minNoticeMin: 60, daysAhead: 60 } });
  const now = Date.parse('2026-11-01T00:00:00Z');
  const s = slotsForMonth(st, '2026-11', [], now);
  assert.deepEqual(s['2026-11-02'], ['10:00', '10:30', '11:00']);
  assert.equal(s['2026-11-09'], undefined);   // closed
  const taken = [{ start: zonedMs('2026-11-02', '10:35', 'Europe/Sofia'), end: zonedMs('2026-11-02', '10:50', 'Europe/Sofia') }];
  assert.deepEqual(slotsForMonth(st, '2026-11', taken, now)['2026-11-02'], ['10:00', '11:00']);   // 10:30 overlaps; 11:00 has its 10 min after 10:50
  const near = [{ start: zonedMs('2026-11-02', '10:35', 'Europe/Sofia'), end: zonedMs('2026-11-02', '10:55', 'Europe/Sofia') }];
  assert.deepEqual(slotsForMonth(st, '2026-11', near, now)['2026-11-02'], ['10:00']);   // 10:55 + 10 min buffer > 11:00
});

/* ── a studio ── */
const round = (n) => Math.round(n * 100) / 100;
const H = (tok) => ({ Authorization: `Bearer ${tok}` });
await t('master makes a studio; wrong master key refused', async () => {
  assert.equal((await api('POST', 'master/studio', { id: 'burgas', pin: '12345' }, { 'X-Master-Key': 'nope' })).status, 401);
  const r = await api('POST', 'master/studio', { id: 'burgas', name: 'XBODY Burgas', pin: '12345' }, { 'X-Master-Key': 'm'.repeat(20) });
  assert.equal(r.d.created, true);
  await api('POST', 'master/studio', { id: 'sofia', name: 'EMS Sofia', pin: '54321' }, { 'X-Master-Key': 'm'.repeat(20) });
});

let admin = '';
await t('admin: wrong code, lock after 5, right code', async () => {
  assert.equal((await api('POST', 'admin/login', { studio: 'sofia', pin: '00000' })).status, 401);
  const r = await api('POST', 'admin/login', { studio: 'burgas', pin: '12345' });
  assert.ok(/^[0-9a-f]{48}$/.test(r.d.token));
  admin = r.d.token;
  for (let i = 0; i < 5; i++) await api('POST', 'admin/login', { studio: 'sofia', pin: '11111' });
  assert.equal((await api('POST', 'admin/login', { studio: 'sofia', pin: '54321' })).status, 429);   // locked, even the right code
  assert.equal((await api('GET', 'admin/state?studio=sofia', null, H(admin))).status, 401);   // burgas' session, not sofia's
});

const day = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
const next = new Date(Date.parse(`${day}T12:00:00Z`) + 7 * 864e5).toISOString().slice(0, 10);   // the same weekday
const wd = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][new Date(`${day}T12:00:00Z`).getUTCDay()];
await t('admin: settings, Stripe keys, codes', async () => {
  const r = await api('POST', 'admin/settings', { studio: 'burgas', settings: {
    brand: { name: 'XBODY Burgas', color: '#112233' }, address: 'ул. Тест 1', price: 25,
    slot: { minutes: 30, buffer: 0 }, hours: { [wd]: [['09:00', '12:00']] }, rules: { minNoticeMin: 60, daysAhead: 30, maxPerDay: 1, maxUpcoming: 3 },
    guarantee: 'card_or_code', viber: true, google: { calendarId: 'studio@group.calendar.google.com' } } }, H(admin));
  assert.equal(r.d.settings.brand.name, 'XBODY Burgas');
  assert.equal((await api('POST', 'admin/stripe', { studio: 'burgas', publishableKey: 'pk_test_a', secretKey: 'sk_live_b' }, H(admin))).status, 400);   // mixed modes
  assert.equal((await api('POST', 'admin/stripe', { studio: 'burgas', publishableKey: 'pk_test_a', secretKey: 'sk_test_b' }, H(admin))).d.set, true);
  await api('POST', 'admin/code', { studio: 'burgas', code: 'FULLPASS', label: 'Fullpass', usesLeft: 2, perClient: 1, validTo: Date.now() + 30 * 864e5 }, H(admin));
  const cfg = await api('GET', 'config?studio=burgas');
  assert.equal(cfg.d.card, true);
  assert.equal(cfg.d.google, undefined);   // the calendar id stays on the server
});

await t('availability: own schedule, Google busy taken out', async () => {
  googleBusy = [{ start: new Date(zonedMs(day, '10:00', 'Europe/Sofia')).toISOString(), end: new Date(zonedMs(day, '10:30', 'Europe/Sofia')).toISOString() }];
  const r = await api('GET', `availability?studio=burgas&month=${day.slice(0, 7)}`);
  assert.deepEqual(r.d.days[day], ['09:00', '09:30', '10:30', '11:00', '11:30']);
});

const who = { studio: 'burgas', phone: '0888 111 222', name: 'Иван Петров', terms: true };
let token = '';
await t('booking: card required; with the card it books, Google event + Viber queued', async () => {
  assert.equal((await api('POST', 'book', { ...who, times: [`${day} 09:00`] })).status, 402);
  const g = await api('POST', 'guarantee', { ...who, times: [`${day} 09:00`] });
  const si = g.d.clientSecret.split('_secret')[0];
  const r = await api('POST', 'book', { ...who, times: [`${day} 09:00`], setupIntent: si });
  assert.equal(r.d.booked.length, 1);
  assert.equal(r.d.card.last4, '4242');
  token = r.d.token;
  assert.ok(token);
  assert.equal(events.size, 1);
  assert.ok([...store.keys()].some((k) => k.startsWith('xbody:out:') && k.endsWith(':booked')));
  db.exec("UPDATE studios SET settings = json_set(settings, '$.rules.maxPerDay', 5) WHERE id = 'burgas'");
  await api('POST', 'admin/settings', { studio: 'burgas', settings: { ...JSON.parse(db.prepare("SELECT settings FROM studios WHERE id = 'burgas'").get().settings) } }, H(admin));
  assert.equal((await api('POST', 'book', { ...who, times: [`${day} 09:30`], setupIntent: si })).status, 402);   // a used guarantee (and not for 09:30)
  const s2 = JSON.parse(db.prepare("SELECT settings FROM studios WHERE id = 'burgas'").get().settings);
  s2.rules.maxPerDay = 1;
  await api('POST', 'admin/settings', { studio: 'burgas', settings: s2 }, H(admin));
});

await t('booking: limits (one a day), taken hour, Google-busy hour, not offered', async () => {
  const other = { studio: 'burgas', phone: '0899 333 444', name: 'Мария', terms: true, code: 'FULLPASS' };
  assert.equal((await api('POST', 'book', { ...who, times: [`${day} 11:00`], useSaved: true, token })).d.error, 'max_per_day');
  const taken = await api('POST', 'book', { ...other, times: [`${day} 09:00`] });
  assert.equal(taken.d.failed[0].error, 'taken');
  assert.equal((await api('POST', 'book', { ...other, times: [`${day} 10:00`] })).d.failed[0].error, 'taken');   // Google
  assert.equal((await api('POST', 'book', { ...other, times: [`${day} 09:10`] })).d.failed[0].error, 'not_offered');
});

await t('code: books without a card; per client and uses counted; given back on a cancel in time', async () => {
  const other = { studio: 'burgas', phone: '0899 333 444', name: 'Мария', terms: true, code: 'fullpass' };
  const r = await api('POST', 'book', { ...other, times: [`${day} 11:30`] });
  assert.equal(r.d.booked.length, 1);
  assert.equal(r.d.code.usesLeft, 1);
  const again = await api('POST', 'book', { ...other, times: [`${next} 11:00`] });
  assert.equal(again.d.error, 'code_used');   // one per client
  const mine = await api('POST', 'mine', { ...other, token: r.d.token });
  assert.equal(mine.d.code.code, 'FULLPASS');
  const c = await api('POST', 'cancel', { ...other, token: r.d.token, id: r.d.booked[0].id });
  assert.equal(c.d.late, false);
  assert.equal(db.prepare("SELECT uses_left FROM codes WHERE code = 'FULLPASS'").get().uses_left, 2);
});

await t('two phones, the same hour, at once: only one wins', async () => {
  await api('POST', 'admin/code', { studio: 'burgas', code: 'FREE', label: 'free' }, H(admin));
  const a = api('POST', 'book', { studio: 'burgas', phone: '0877000001', name: 'A', terms: true, code: 'FREE', times: [`${day} 11:00`] });
  const b = api('POST', 'book', { studio: 'burgas', phone: '0877000002', name: 'B', terms: true, code: 'FREE', times: [`${day} 11:00`] });
  const [ra, rb] = await Promise.all([a, b]);
  assert.equal(ra.d.booked.length + rb.d.booked.length, 1);
});

await t('my hours need this device; a new device gets in with the Viber code', async () => {
  assert.equal((await api('POST', 'mine', { ...who })).status, 401);
  assert.equal((await api('POST', 'mine', { ...who, token })).d.hours.length, 1);
  await api('POST', 'verify/start', { ...who });
  const msg = [...store.entries()].find(([k]) => k.endsWith(':pin'));
  const pin = JSON.parse(msg[1]).text.match(/\d{4}/)[0];
  assert.equal((await api('POST', 'verify/finish', { ...who, pin: pin === '0000' ? '1111' : '0000' })).status, 400);
  const v = await api('POST', 'verify/finish', { ...who, pin });
  assert.ok(v.d.token);
  assert.equal((await api('POST', 'mine', { ...who, token: v.d.token })).d.card.last4, '4242');
});

await t('the first screen is kept on the server: a new phone gets its token, a known one logs in with a code', async () => {
  const fresh = { studio: 'burgas', phone: '0899 555 001', name: 'Нов Клиент', email: 'nov@example.com' };
  assert.equal((await api('POST', 'hello', fresh)).status, 403);   // the rules first
  const h = await api('POST', 'hello', { ...fresh, terms: true });
  assert.ok(h.d.token);
  assert.equal((await api('POST', 'mine', { ...fresh, token: h.d.token })).d.email, 'nov@example.com');   // no booking needed
  const again = await api('POST', 'hello', { ...fresh, terms: true });   // the same name, phone and e-mail on another device
  assert.equal(again.d.token, undefined);
  assert.equal(again.d.known, true);
});

await t('another device: a code by e-mail gives the same profile; a stranger cannot redirect the e-mail', async () => {
  env.RESEND_API_KEY = 're_test';
  try {
    const owner = { studio: 'burgas', phone: '0899 555 002', name: 'Мария', email: 'maria@example.com', terms: true };
    const first = (await api('POST', 'hello', owner)).d.token;
    // a booking from a device without the token: booked, the e-mail is NOT changed, the device is told to log in
    const b = await api('POST', 'book', { ...owner, email: 'evil@example.com', code: 'FREE', times: [`${day} 09:30`] });
    assert.equal(b.d.booked.length, 1, JSON.stringify(b.d));
    assert.ok(b.d.login.includes('email'));
    assert.equal(db.prepare("SELECT email FROM clients WHERE phone = '+359899555002'").get().email, 'maria@example.com');
    // login by e-mail only (the phone typed differently on the new device is not needed)
    mails.length = 0;
    const st = await api('POST', 'verify/start', { studio: 'burgas', email: 'Maria@Example.com' });
    assert.deepEqual(st.d.via, ['email']);
    assert.equal(mails[0].to[0], 'maria@example.com');
    const pin = mails[0].subject.match(/\d{4}/)[0];
    const v = await api('POST', 'verify/finish', { studio: 'burgas', email: 'maria@example.com', pin });
    assert.equal(v.d.phone, '+359899555002');
    assert.equal(v.d.name, 'Мария');
    const both = await Promise.all([first, v.d.token].map((tk) => api('POST', 'mine', { studio: 'burgas', phone: v.d.phone, token: tk })));
    assert.deepEqual(both[0].d.hours, both[1].d.hours);   // both devices see the same hours
    assert.equal(both[1].d.hours.length, 1);
    // an unknown e-mail: nothing said, nothing sent
    mails.length = 0;
    assert.deepEqual((await api('POST', 'verify/start', { studio: 'burgas', email: 'nobody@example.com' })).d.via, []);
    assert.equal(mails.length, 0);
  } finally { delete env.RESEND_API_KEY; }
});

await t('move, then the saved card books without asking (another day)', async () => {
  const id = (await api('POST', 'mine', { ...who, token })).d.hours[0].id;
  assert.equal((await api('POST', 'move', { ...who, token, id, time: `${day} 10:30` })).d.ok, true);
  const g = await api('POST', 'guarantee', { ...who, token, times: [`${next} 09:00`] });
  assert.equal(g.d.saved.last4, '4242');
  const r = await api('POST', 'book', { ...who, token, useSaved: true, times: [`${next} 09:00`] });
  assert.equal(r.d.booked.length, 1);
});

await t('admin: bookings, no-show, charge from the card', async () => {
  const list = (await api('GET', `admin/bookings?studio=burgas`, null, H(admin))).d.bookings;
  const withCard = list.find((x) => x.card_pm && x.status === 'booked');
  assert.equal((await api('POST', 'admin/charge', { studio: 'burgas', id: withCard.id, amount: 25 }, H(admin))).d.error, 'not_chargeable');
  await api('POST', 'admin/booking', { studio: 'burgas', id: withCard.id, action: 'noshow' }, H(admin));
  assert.equal((await api('POST', 'admin/charge', { studio: 'burgas', id: withCard.id, amount: 25 }, H(admin))).d.ok, true);
  assert.equal(piCount, 1);
});

await t('another studio is separate (its own hours, nothing of burgas)', async () => {
  const r = await api('GET', `availability?studio=sofia&month=${day.slice(0, 7)}`);
  assert.equal(r.status, 200);
  assert.equal((await api('POST', 'mine', { studio: 'sofia', phone: who.phone, token })).status, 401);
  assert.equal((await api('GET', 'config?studio=nope')).status, 404);
});

await t('admin: a client who called (no card), overlap refused, clients list', async () => {
  const r = await api('POST', 'admin/book', { studio: 'burgas', time: `${next} 11:30`, name: 'По телефона', phone: '0877 555 666' }, H(admin));
  assert.equal(r.d.ok, true);
  assert.equal((await api('POST', 'admin/book', { studio: 'burgas', time: `${next} 11:40`, name: 'X', phone: '0877 555 667' }, H(admin))).status, 409);
  const c = (await api('GET', 'admin/clients?studio=burgas', null, H(admin))).d.clients;
  assert.ok(c.some((x) => x.name === 'По телефона' && x.ahead === 1));
});

await t('defaults: no Viber, reminder 4 h before; no public list of studios at all (even a "listed" one)', async () => {
  const sofia = (await api('GET', 'config?studio=sofia')).d;
  assert.equal(sofia.listed, false);   // invite-only by default: a studio is found with its code, not in a public list
  assert.equal((await api('GET', 'list')).d.studios.filter((x) => x.id === 'sofia').length, 0);
  db.exec("UPDATE studios SET settings = json_set(settings, '$.listed', json('true')) WHERE id IN ('burgas', 'sofia')");
  assert.equal(sofia.viber, false);
  assert.equal(sofia.rules.reminderHours, 4);
  assert.equal(sofia.notice, null);
  const tok2 = (await api('POST', 'master/studio', { id: 'hidden', name: 'Скрито', pin: '11122' }, { 'X-Master-Key': 'm'.repeat(20) })).d.id;
  db.exec("UPDATE studios SET settings = json_set(settings, '$.listed', json('false')) WHERE id = 'hidden'");
  void tok2;
  assert.deepEqual((await api('GET', 'list')).d.studios, []);   // owner, 2026-12: nobody sees our studios without a link of ours
});

await t('studio notice: shown while live, gone after its end', async () => {
  const set = async (notice) => {
    const cur = JSON.parse(db.prepare("SELECT settings FROM studios WHERE id = 'burgas'").get().settings);
    return api('POST', 'admin/settings', { studio: 'burgas', settings: { ...cur, notice } }, H(admin));
  };
  await set({ id: 1800000001, text: 'Утре сме затворени', until: Date.now() + 864e5 });
  let cfg = (await api('GET', 'config?studio=burgas')).d;
  assert.equal(cfg.notice.text, 'Утре сме затворени');
  assert.equal(cfg.notice.id, 1800000001);
  await set({ id: 1800000002, text: 'Старо', until: Date.now() - 1000 });
  cfg = (await api('GET', 'config?studio=burgas')).d;
  assert.equal(cfg.notice, null);
});

await t('delete my data: hours released, code use back, records scrubbed, only with the device token', async () => {
  const who2 = { studio: 'burgas', phone: '0866 777 888', name: 'За изтриване', terms: true, code: 'FREE' };
  const r = await api('POST', 'book', { ...who2, times: [`${next} 10:00`] });
  assert.equal(r.d.booked.length, 1);
  const tk = r.d.token;
  assert.equal((await api('POST', 'forget', { ...who2, token: 'x'.repeat(48) })).status, 401);
  const f = await api('POST', 'forget', { ...who2, token: tk });
  assert.equal(f.d.released, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM clients WHERE phone = '+359866777888'").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM bookings WHERE name = 'За изтриване' OR phone = '+359866777888'").get().n, 0);
  assert.equal((await api('POST', 'mine', { ...who2, token: tk })).status, 401);
  const free = (await api('GET', `availability?studio=burgas&month=${next.slice(0, 7)}`)).d.days[next] || [];
  assert.ok(free.includes('10:00'));   // the hour is free again
});

await t('push (app 1.2): the device registers with its token; the studio cancels / books → Apple gets a signed alert; a dead device is forgotten', async () => {
  const { generateKeyPairSync, createVerify } = globalThis.process.getBuiltinModule('node:crypto');
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const who3 = { studio: 'burgas', phone: '0855 111 222', name: 'Пуш', terms: true, code: 'FREE' };
  const r = await api('POST', 'book', { ...who3, times: [`${next} 10:00`] });
  assert.equal(r.d.booked.length, 1);
  const dev = 'ab'.repeat(32), dead = 'cd'.repeat(32);
  assert.equal((await api('POST', 'push', { ...who3, token: 'x'.repeat(48), push: dev })).status, 401);   // only with the client's own device key
  assert.equal((await api('POST', 'push', { ...who3, token: r.d.token, push: 'not-hex' })).status, 400);
  let o = await api('POST', 'push', { ...who3, token: r.d.token, push: dev });
  assert.equal(o.d.live, false);   // no APNs key in the worker yet: kept, nothing sent, nothing breaks
  await api('POST', 'push', { ...who3, token: r.d.token, push: dead });
  const sent = [];
  const before = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (!url.startsWith('https://api.push.apple.com/3/device/')) return before(input, init);
    sent.push({ token: url.split('/').pop(), headers: init.headers, body: JSON.parse(init.body) });
    return url.endsWith(dead) ? new Response(JSON.stringify({ reason: 'Unregistered' }), { status: 410 }) : new Response('', { status: 200 });
  };
  try {
    env.APNS_KEY_P8 = privateKey.export({ type: 'pkcs8', format: 'pem' }); env.APNS_KEY_ID = 'KEY1234567/ '; env.APNS_TEAM_ID = 'TEAM123456';
    assert.equal((await api('GET', 'admin/push?studio=burgas', null, H(admin))).d.devices, 2);
    const id = r.d.booked[0].id || db.prepare("SELECT id FROM bookings WHERE phone = '+359855111222' AND status = 'booked'").get().id;
    await api('POST', 'admin/booking', { studio: 'burgas', id, action: 'cancel' }, H(admin));
    assert.equal(sent.length, 2);
    const a = sent.find((x) => x.token === dev);
    assert.match(a.body.aps.alert.body, /^Часът ти .+ 10:00 е отменен/);
    assert.equal(a.body.aps.sound, 'default');
    assert.equal(a.headers['apns-topic'], 'com.biocode.studios');
    const [h, p, sig] = a.headers.authorization.slice(7).split('.');
    assert.equal(JSON.parse(Buffer.from(h, 'base64url')).kid, 'KEY1234567');
    assert.equal(JSON.parse(Buffer.from(p, 'base64url')).iss, 'TEAM123456');
    assert.ok(createVerify('SHA256').update(`${h}.${p}`).verify({ key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')));
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM push_tokens WHERE token = ?').get(dead).n, 0);   // Apple: no more → forgotten
    sent.length = 0;
    await api('POST', 'admin/book', { studio: 'burgas', time: `${next} 10:00`, name: 'Пуш', phone: '0855 111 222', viber: false }, H(admin));
    assert.equal(sent.length, 1);
    assert.match(sent[0].body.aps.alert.body, /^Записахме те: .+ 10:00/);
    sent.length = 0;
    const n = (await api('POST', 'admin/notify', { studio: 'burgas', text: 'Утре сме затворени.' }, H(admin))).d;
    assert.equal(n.sent, 1);   // only the clients with hours ahead and a registered phone
    assert.equal(sent[0].body.aps.alert.body, 'Утре сме затворени.');
    await api('POST', 'forget', { ...who3, token: r.d.token });
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM push_tokens WHERE phone = '+359855111222'").get().n, 0);
  } finally {
    globalThis.fetch = before; delete env.APNS_KEY_P8; delete env.APNS_KEY_ID; delete env.APNS_TEAM_ID;
  }
});

await t('xbody.online: / is the landing, the studio page and its files come from the site, nothing else; www → bare; burgas.xbody.online → the studio', async () => {
  const before = globalThis.fetch; const asked = [];
  globalThis.fetch = async (u) => { asked.push(String(u)); return new Response('<html>', { status: 200, headers: { 'Content-Type': 'text/html' } }); };
  try {
    const e = { STUDIO_ROOT_DOMAIN: 'biocode-bg.com,xbody.online', STUDIO_LANDING_HOSTS: 'xbody.online' };
    const go = (u) => handleStudioSite(new Request(u), e);
    let r = await go('https://xbody.online/');
    assert.equal(r.status, 200); assert.equal(asked.pop(), 'https://biocode.website/xb-studio.html');
    r = await go('https://xbody.online/studio.html?s=xbody'); assert.equal(asked.pop(), 'https://biocode.website/studio.html?s=xbody');
    r = await go('https://xbody.online/studio-app/landing/mark.png'); assert.equal(asked.pop(), 'https://biocode.website/studio-app/landing/mark.png');
    r = await go('https://xbody.online/admin.html'); assert.equal(r.status, 302); assert.equal(r.headers.get('Location'), 'https://xbody.online/');
    r = await go('https://xbody.online/../plan.html'); assert.ok([301, 302].includes(r.status) || r.status === 200 && asked.pop() !== 'https://biocode.website/plan.html');
    r = await go('https://www.xbody.online/studio.html?s=x'); assert.equal(r.status, 301); assert.equal(r.headers.get('Location'), 'https://xbody.online/studio.html?s=x');
    assert.equal(await go('https://xbody.online/api/s/list'), null);   // the API on the domain is the API
    r = await go('https://burgas.xbody.online/'); assert.equal(r.status, 200); assert.equal(asked.pop(), 'https://biocode.website/studio.html');
    assert.ok(!(await r.text()).includes('Nutriin'));
    globalThis.fetch = async () => new Response('<head><title>Записване</title></head>', { status: 200 });
    const ml = await (await go('https://menulab.xbody.online/')).text(); assert.ok(ml.includes('<title>Nutriin') && ml.includes('og:image') && !ml.includes('Записване'));   // the link shared in Viber carries its own name
    assert.ok((await (await go('https://menulab.xbody.online/admin')).text()).includes('Записване'));
    assert.equal(await go('https://www.biocode-bg.com/'), null);
    assert.equal(await go('https://aidiet.radilov-k.workers.dev/'), null);
  } finally { globalThis.fetch = before; }
});

await t('google calendar connected later: the hours already booked ahead go into it once (calendar-sync / on save)', async () => {
  const cur = JSON.parse(db.prepare("SELECT settings FROM studios WHERE id = 'burgas'").get().settings);
  const cal = cur.google.calendarId;
  db.prepare("UPDATE bookings SET gcal_event = '' WHERE studio_id = 'burgas' AND status = 'booked' AND start_ms > ?").run(Date.now());
  const ahead = db.prepare("SELECT COUNT(*) AS n FROM bookings WHERE studio_id = 'burgas' AND status = 'booked' AND start_ms > ?").get(Date.now()).n;
  assert.ok(ahead > 0);
  const n0 = events.size;
  const r = await api('POST', 'admin/calendar-sync', { studio: 'burgas' }, H(admin));
  assert.equal(r.d.added, ahead);
  assert.equal(events.size, n0 + ahead);
  assert.equal((await api('POST', 'admin/calendar-sync', { studio: 'burgas' }, H(admin))).d.added, 0);   // once each
  const ev = [...events.values()].pop();   // the title is only the client; the studio and the rest are in the description
  assert.ok(ev.summary && !ev.summary.includes(':') && !ev.summary.includes('·'), ev.summary);
  assert.match(ev.description, /Тел\.: \+359/);
  assert.match(ev.description, /записан/);
  assert.match(ev.description, /Първа тренировка|Проведени тренировки/);
  assert.ok(cal);
});

await t('a code made by scripts/studio-admin.mjs (Node PBKDF2) opens the admin (WebCrypto)', async () => {
  const { pbkdf2Sync } = await import('node:crypto');
  const salt = 'a1b2c3d4e5f60718';
  const hash = `${salt}:${pbkdf2Sync('24680', salt, 100000, 32, 'sha256').toString('hex')}`;
  db.prepare("INSERT INTO studios (id, settings, secrets, pin_hash, version, created_at) VALUES ('plovdiv', '{}', '{}', ?, 1, 0)").run(hash);
  assert.ok((await api('POST', 'admin/login', { studio: 'plovdiv', pin: '24680' })).d.token);
});

await t('STUDIO_SECRET_KEY as base64url (cf-bridge secret-generate) seals the Stripe key', async () => {
  env.STUDIO_SECRET_KEY = Buffer.alloc(32, 250).toString('base64url');
  const tok = (await api('POST', 'admin/login', { studio: 'plovdiv', pin: '24680' })).d.token;
  assert.equal((await api('POST', 'admin/stripe', { studio: 'plovdiv', publishableKey: 'pk_test_x', secretKey: 'sk_test_y' }, H(tok))).d.set, true);
  assert.ok(!db.prepare("SELECT secrets FROM studios WHERE id = 'plovdiv'").get().secrets.includes('sk_test_y'));
});

await t('stripe-env: the owner\'s studio takes cards with the worker\'s Stripe keys; nothing secret is stored or shown', async () => {
  db.prepare("INSERT INTO studios (id, settings, secrets, pin_hash, version, created_at) VALUES ('xbody', '{}', '{\"envStripe\":true}', '', 1, 0)").run();
  delete env.STRIPE_SECRET_KEY; delete env.STRIPE_PUBLISHABLE_KEY;
  assert.equal((await api('GET', 'config?studio=xbody')).d.card, false);   // no keys in the worker: no card
  env.STRIPE_PUBLISHABLE_KEY = 'pk_test_env'; env.STRIPE_SECRET_KEY = 'sk_test_env';
  await new Promise((r) => setTimeout(r, 10));
  const cfg = (await api('GET', 'config?studio=xbody&fresh=1')).d;
  assert.ok(!JSON.stringify(cfg).includes('sk_test_env'));
});

await t('acuity: an hour booked in Acuity is not shown and cannot be booked here; Acuity down = no hours (never a double booking)', async () => {
  const { zonedParts: zp } = await import('../studio-platform/slots.js');
  db.prepare("INSERT INTO studios (id, settings, secrets, pin_hash, version, created_at) VALUES ('acu', ?, '{}', '', 1, 0)").run(JSON.stringify({
    acuity: true, slot: { minutes: 45 }, guarantee: 'none', rules: { minNoticeMin: 0, daysAhead: 60, maxPerDay: 3, maxUpcoming: 9, freeCancelHours: 24 },
    hours: { mon: [['08:00', '10:15']], tue: [['08:00', '10:15']], wed: [['08:00', '10:15']], thu: [['08:00', '10:15']], fri: [['08:00', '10:15']], sat: [['08:00', '10:15']], sun: [['08:00', '10:15']] } }));
  const day = zp(Date.now() + 3 * 864e5, 'Europe/Sofia').ymd, ym = day.slice(0, 7);
  acuityFreeMock = async (m) => (m === ym ? { [day]: [`${day}T08:00:00+0200`, `${day}T09:30:00+0200`] } : {});   // 08:45 is booked in Acuity
  const av = (await api('GET', `availability?studio=acu&month=${ym}`)).d;
  assert.deepEqual(av.days[day], ['08:00', '09:30']);
  const r = await api('POST', 'book', { studio: 'acu', name: 'А', phone: '0888000111', terms: true, times: [`${day} 08:45`] });
  assert.equal((r.d.booked || []).length, 0);
  acuityFreeMock = async () => null;   // Acuity does not answer
  assert.equal((await api('POST', 'book', { studio: 'acu', name: 'А', phone: '0888000111', terms: true, times: [`${day} 08:00`] })).d.error, 'calendar');
  acuityFreeMock = null;
});

await t('acuity: the client\'s Acuity hours show in "my hours" (by e-mail + phone); cancel / move go to Acuity', async () => {
  const { zonedParts: zp } = await import('../studio-platform/slots.js');
  const day = zp(Date.now() + 4 * 864e5, 'Europe/Sofia').ymd, ym = day.slice(0, 7);
  const appts = [{ id: 901, datetime: `${day}T08:45:00+0200`, canceled: false, canCancel: true, canMove: true }];
  const calls = [];
  acuityFreeMock = async (m) => (m === ym ? { [day]: [`${day}T08:00:00+0200`, `${day}T09:30:00+0200`] } : {});
  acuityClientMock = {
    list: async (email, phone) => (email === 'acu@example.com' && phone === '+359888000222' ? appts : []),
    cancel: async (email, phone, id) => { calls.push(['cancel', id]); return { ok: true }; },
    move: async (email, phone, id, time) => { calls.push(['move', id, time]); return { ok: true }; },
  };
  try {
    const c = { studio: 'acu', name: 'Акуити Клиент', phone: '0888 000 222', email: 'acu@example.com', terms: true };
    const token = (await api('POST', 'hello', c)).d.token;   // registered in the app, never booked here
    const mine = (await api('POST', 'mine', { ...c, token })).d.hours;
    assert.equal(mine.length, 1);
    assert.equal(mine[0].id, 'a901');
    assert.equal(mine[0].time.slice(11), '08:45');
    assert.equal((await api('POST', 'mine', { ...c, email: 'x@y.z', token })).d.hours.length, 1);   // the server's e-mail counts, not the device's
    assert.equal((await api('POST', 'cancel', { ...c, id: 'a901' })).status, 401);   // a device without the token
    assert.equal((await api('POST', 'cancel', { ...c, token, id: 'a901' })).d.ok, true);
    const mv = await api('POST', 'move', { ...c, token, id: 'a901', time: `${day} 09:30` });
    assert.equal(mv.d.ok, true, JSON.stringify(mv.d));
    assert.deepEqual(calls, [['cancel', '901'], ['move', '901', `${day}T09:30:00+02:00`]]);
    assert.equal((await api('POST', 'move', { ...c, token, id: 'a901', time: `${day} 08:45` })).d.error, 'taken');   // taken in Acuity
    // under 24 h to the hour: not moved, whatever Acuity allows (the studio's rule)
    const soon = new Date(Date.now() + 5 * 3600e3 + 2 * 3600e3).toISOString().slice(0, 16) + ':00+0200';
    appts.push({ id: 902, datetime: soon, canceled: false, canCancel: true, canMove: true });
    calls.length = 0;
    assert.equal((await api('POST', 'move', { ...c, token, id: 'a902', time: `${day} 09:30` })).d.error, 'too_late');
    assert.equal(calls.length, 0);
    appts.pop();
    // no e-mail on the profile: nothing from Acuity; the device adds it in "Моите данни"
    const c2 = { studio: 'acu', name: 'Без Имейл', phone: '0888 000 223', terms: true };
    const t2 = (await api('POST', 'hello', c2)).d.token;
    assert.equal((await api('POST', 'mine', { ...c2, token: t2 })).d.hours.length, 0);
    assert.equal((await api('POST', 'profile', { ...c2, token: t2, email: 'other@example.com' })).d.ok, true);
    assert.equal((await api('POST', 'mine', { ...c2, token: t2 })).d.email, 'other@example.com');
  } finally { acuityFreeMock = null; acuityClientMock = null; }
});

await t('XBODY Sofia (presets/sofia.json): its own Acuity calendar for the hours and "my hours"; Burgas keeps the default', async () => {
  const { zonedParts: zp } = await import('../studio-platform/slots.js');
  const { _note, ...preset } = JSON.parse(readFileSync(new URL('../studio-platform/presets/sofia.json', import.meta.url), 'utf8'));
  db.prepare("INSERT INTO studios (id, settings, secrets, pin_hash, version, created_at) VALUES ('sofia-x', ?, '{}', '', 1, 0)").run(JSON.stringify(preset));
  const seen = [];
  let day = zp(Date.now() + 5 * 864e5, 'Europe/Sofia').ymd;
  while (![1, 2, 3, 4].includes(new Date(day + 'T12:00:00Z').getUTCDay())) day = zp(Date.parse(day + 'T12:00:00Z') + 864e5, 'Europe/Sofia').ymd;
  const ym = day.slice(0, 7);
  acuityFreeMock = async (m, acu) => { seen.push(acu); return m === ym ? { [day]: [`${day}T10:00:00+0200`, `${day}T16:45:00+0200`] } : {}; };
  acuityClientMock = { list: async (e, p, acu) => { seen.push(acu); return []; }, cancel: async () => ({ ok: true }), move: async () => ({ ok: true }) };
  try {
    const cfg = (await api('GET', 'config?studio=sofia-x')).d;
    assert.equal(cfg.brand.name, 'XBODY София');
    assert.equal(cfg.slot.minutes, 45);
    const av = (await api('GET', `availability?studio=sofia-x&month=${ym}`)).d;
    assert.deepEqual(av.days[day], ['10:00', '16:45']);   // only what Ivo's Acuity calendar offers, on our 45-min grid
    assert.deepEqual(seen[0], { calendar: '1336749', type: '3605529' });
    const c = { studio: 'sofia-x', name: 'Клиент София', phone: '0888 000 333', email: 'sof@example.com', terms: true };
    const token = (await api('POST', 'hello', c)).d.token;
    await api('POST', 'mine', { ...c, token });
    assert.deepEqual(seen.at(-1), { calendar: '1336749', type: '3605529' });
    seen.length = 0;
    await api('GET', `availability?studio=acu&month=${ym}&x=1`);   // the Burgas-like studio: acuity true, no calendar → the default
    assert.deepEqual(seen[0], { calendar: '', type: '' });
  } finally { acuityFreeMock = null; acuityClientMock = null; }
});

await t('ergoline-services.json: EMS (XBODY), Deep Wave и VR Play+ — с вида като брошурата — минават проверката на настройките цели (текстове, ефекти, въпроси, етикети); без обещание за топене на мазнини', async () => {
  const add = JSON.parse(readFileSync(new URL('../studio-platform/presets/ergoline-services.json', import.meta.url), 'utf8')).services;
  const { _note, ...preset } = JSON.parse(readFileSync(new URL('../studio-platform/presets/ergoline.json', import.meta.url), 'utf8'));
  // the studio's own EMS (presets/ergoline.json) gets the preset's texts and look (studio-admin services fills what is empty)
  const got = normalizeSettings({ ...preset, services: [...(preset.services || []).filter((x) => !add.some((a) => a.id === x.id)), ...add] }).services;
  for (const x of add) {
    const v = got.find((g) => g.id === x.id);
    assert.ok(v, x.id);
    for (const k of ['name', 'about', 'text', 'effects']) assert.equal(v[k], x[k], `${x.id}.${k}`);
    assert.equal(v.faq.length, x.faq.length, `${x.id}.faq`); assert.deepEqual(v.tags, x.tags, `${x.id}.tags`);
    assert.equal(v.look, x.look, `${x.id}.look`);
  }
  assert.deepEqual(add.map((x) => x.look), ['xbody', 'deepwave', 'vrplay']);
  assert.equal(normalizeSettings({ services: [{ id: 'a', name: 'A', look: 'other' }] }).services[0].look, undefined, 'an unknown look is dropped');
  const dw = add.find((x) => x.id === 'deepwave');
  assert.ok(!/топи мазнин|изгаря мазнин|доказано/i.test(dw.text + dw.effects), 'Deep Wave: no spot fat loss, no "доказано"');
});
await t('ergoline (presets/ergoline.json): ПИН вход, закрепено, услуги — само там; другите студиа както преди', async () => {
  const { _note, ...preset } = JSON.parse(readFileSync(new URL('../studio-platform/presets/ergoline.json', import.meta.url), 'utf8'));
  preset.services = [{ id: 'ems', name: 'EMS тренировка', minutes: 45, price: 30 }, { id: 'drain', name: 'Лимфодренаж', minutes: 30, price: 20 }];
  db.prepare("INSERT INTO studios (id, settings, secrets, pin_hash, version, created_at) VALUES ('ergo', ?, '{}', ?, 1, 0)")
    .run(JSON.stringify(preset), db.prepare("SELECT pin_hash FROM studios WHERE id = 'burgas'").get().pin_hash);
  const cfg = (await api('GET', 'config?studio=ergo')).d;
  assert.equal(cfg.pinLogin, true); assert.equal(cfg.locked, true); assert.equal(cfg.listed, false);
  assert.equal(cfg.services.length, 2);
  assert.ok(!(await api('GET', 'list')).d.studios.some((x) => x.id === 'ergo'));

  // first screen: a PIN is required; with it the client is kept and this device gets its token
  const c = { studio: 'ergo', name: 'Ерго Клиент', phone: '0888 414 999', terms: true };
  assert.equal((await api('POST', 'hello', c)).d.error, 'pin_required');
  const tok = (await api('POST', 'hello', { ...c, pin: '2468' })).d.token;
  assert.ok(tok);

  // another device (the app after install): phone + PIN, no studio given → the studio and a token
  assert.equal((await api('POST', 'pin-login', { phone: '0888414999', pin: '1111' })).status, 401);
  const r = await api('POST', 'pin-login', { phone: '+359888414999', pin: '2468' });
  assert.equal(r.status, 200); assert.equal(r.d.studio, 'ergo'); assert.ok(r.d.token); assert.equal(r.d.name, 'Ерго Клиент');
  // the same phone in a studio WITHOUT pinLogin is never found by a PIN
  await api('POST', 'hello', { studio: 'sofia', name: 'X', phone: '0888 414 998', email: 'x@x.bg', terms: true });
  assert.equal((await api('POST', 'pin-login', { phone: '0888414998', pin: '2468' })).status, 401);
  // in the studio: a known phone signs in with its PIN; a wrong one says so
  assert.equal((await api('POST', 'hello', { ...c, pin: '0000' })).d.bad, true);
  assert.ok((await api('POST', 'hello', { ...c, pin: '2468' })).d.token);

  // services: each its own length on the studio's grid; the booking keeps which one it is
  const now = Date.now();
  let day = zonedParts(now + 3 * 864e5, 'Europe/Sofia').ymd;
  while (new Date(day + 'T12:00:00Z').getUTCDay() !== 3) day = zonedParts(Date.parse(day + 'T12:00:00Z') + 864e5, 'Europe/Sofia').ymd;
  const ym = day.slice(0, 7);
  const ems = (await api('GET', `availability?studio=ergo&month=${ym}&service=ems`)).d.days[day];
  const dr = (await api('GET', `availability?studio=ergo&month=${ym}&service=drain`)).d.days[day];
  assert.equal(ems[0], '08:00'); assert.equal(ems.at(-1), '20:00');   // 45-min grid: 20:00 + 45 ≤ 21:00
  assert.equal(dr.at(-1), '20:00'); assert.equal(dr.length, ems.length);   // the same grid of starts
  const b = await api('POST', 'book', { ...c, token: tok, service: 'drain', times: [`${day} 10:15`] });
  assert.equal(b.status, 200, JSON.stringify(b.d));
  const mine = (await api('POST', 'mine', { ...c, token: tok })).d.hours;
  assert.equal(mine[0].serviceName, 'Лимфодренаж'); assert.equal(mine[0].minutes, 30);
  const row = db.prepare("SELECT start_ms, end_ms FROM bookings WHERE studio_id = 'ergo'").get();
  assert.equal(row.end_ms - row.start_ms, 30 * 60000);

  // the studio resets a forgotten PIN: the next sign-in sets the new one
  const lg = await api('POST', 'admin/login', { studio: 'ergo', pin: '12345' });
  const H = { Authorization: `Bearer ${lg.d.token}` };
  const cl = (await api('GET', 'admin/clients?studio=ergo', null, H)).d.clients;
  assert.equal(cl[0].pin, true);
  assert.equal((await api('POST', 'admin/pin-reset', { studio: 'ergo', phone: '0888414999' }, H)).d.ok, true);
  assert.equal((await api('POST', 'pin-login', { phone: '0888414999', pin: '2468' })).status, 200);   // any PIN after a reset becomes the new one
  assert.equal((await api('POST', 'pin-login', { phone: '0888414999', pin: '1357' })).status, 401);
  const bk = (await api('GET', `admin/bookings?studio=ergo&from=${now - 864e5}&to=${now + 30 * 864e5}`, null, H)).d.bookings;
  assert.equal(bk[0].service_name, 'Лимфодренаж');
  // a studio without these features: no PIN asked, config unchanged
  const bcfg = (await api('GET', 'config?studio=burgas')).d;
  assert.equal(bcfg.pinLogin, false); assert.equal(bcfg.locked, false); assert.deepEqual(bcfg.services, []);
  assert.equal((await api('POST', 'admin/pin-reset', { studio: 'burgas', phone: '0888414999' }, H)).status, 401);
});

await t('PIN: 5 wrong tries lock that phone for 15 minutes', async () => {
  for (let i = 0; i < 5; i++) await api('POST', 'pin-login', { phone: '0888414999', pin: '9999' });
  assert.equal((await api('POST', 'pin-login', { phone: '0888414999', pin: '2468' })).status, 429);
  [...store.keys()].filter((k) => k.startsWith('studio:pinfail:c:')).forEach((k) => store.delete(k));
});

await t('what applies to whom: the page and the server have one table; a man, an older woman, a vegan never keep what cannot be theirs', async () => {
  const page = readFileSync(new URL('../studio.html', import.meta.url), 'utf8');
  const lit = page.match(/const APPLIES = (\{[\s\S]*?\n  \});/);
  assert.ok(lit, 'APPLIES in studio.html');
  assert.deepEqual(new Function('return ' + lit[1])(), APPLIES, 'studio.html and nutrition.js: the same APPLIES');
  // every id in the table is a real answer somewhere (a typo would silently apply to everybody)
  const known = [...Object.keys(N_GOALS), ...Object.keys(FOOD_COND), ...Object.keys(N_INTOL), 'pregnancy'];
  for (const id of Object.keys(APPLIES)) assert.ok(known.includes(id), 'unknown answer in APPLIES: ' + id);
  const all = { goals: ['cellulite', 'tone', 'fat'], intol: ['lactose', 'eggs', 'fish', 'gluten'], cond: ['menopause', 'postpartum', 'bp'] };
  const man = normalizeNutriInput({ ...all, sex: 'M', age: '25-34', diet: 'omni' });
  assert.deepEqual(man.goals, ['tone', 'fat']); assert.deepEqual(man.cond, ['bp']);
  const young = normalizeNutriInput({ ...all, sex: 'F', age: '25-34', diet: 'omni' });
  assert.deepEqual(young.cond, ['bp', 'postpartum']);   // no menopause at 25-34
  const older = normalizeNutriInput({ ...all, sex: 'F', age: '55-64', diet: 'omni' });
  assert.deepEqual(older.cond, ['bp', 'menopause']);   // no birth in the last year at 55-64
  assert.deepEqual(normalizeNutriInput({ ...all, sex: 'F', age: '35-44', diet: 'vegan' }).intol, ['gluten']);
  assert.deepEqual(normalizeNutriInput({ ...all, sex: 'F', age: '35-44', diet: 'vegetarian' }).intol, ['eggs', 'gluten', 'lactose']);
  assert.equal(normalizeNutriInput({ goals: ['cellulite'], sex: 'M' }), null);   // nothing that applies → no advice
  assert.deepEqual(normalizeNutriInput({ goals: ['cellulite', 'tone'], sex: '' }).goals, ['tone']);   // the sex unknown: no sex-specific answer
});

await t('the day and the supplements are guarded too: a vegetarian with lactose never gets curd, fish or whey', async () => {
  const { cleanNutri, fallbackNutri } = await import('../studio-platform/nutrition.js');
  const i = normalizeNutriInput({ goals: ['fat'], sex: 'F', age: '35-44', diet: 'vegetarian', intol: ['lactose'] });
  const ai = { summary: 'x', green: [{ name: 'Леща' }, { name: 'Тофу' }, { name: 'Броколи' }], red: [{ name: 'Захар' }, { name: 'Сокове' }],
    day: [{ title: 'Закуска', text: 'Кисело мляко с овес' }, { title: 'След тренировка', text: 'Извара или риба' }, { title: 'Обяд', text: 'Зеленчуци и леща' }],
    supplements: [{ name: 'Омега-3 (рибено масло)', why: 'сърце' }, { name: 'Суроватъчен протеин', why: 'протеин' }, { name: 'Витамин D', why: 'зима' }] };
  for (const d of [cleanNutri(ai, i), fallbackNutri(i)]) {
    const txt = JSON.stringify([d.green, d.yellow, d.day, d.supplements.map((x) => x.name)]).toLowerCase();
    for (const bad of ['кисело мляко', 'извара', 'риба', 'пилешко', 'суроват']) assert.ok(!txt.includes(bad), bad + ' for a vegetarian with lactose: ' + txt);
    assert.ok(d.day.length >= 3 && d.day.every((x) => x.text), 'the day stays whole');
  }
  const { breaks } = await import('../studio-platform/nutrition.js');   // a sentence is read part by part
  assert.equal(breaks('соево мляко и бадеми', { intol: ['nuts'], diet: 'vegan' }), 'nuts');
  assert.equal(breaks('Овесени ядки 70 г, соево мляко', { intol: ['nuts'], diet: 'vegan' }), '');   // oats are not nuts
  assert.equal(breaks('Извара или безлактозен кварк', { intol: ['lactose'], diet: 'omni' }), 'lactose');
  // a line that had to be replaced keeps its amounts (gluten: the model's oats go, the grams stay)
  const gi = normalizeNutriInput({ goals: ['fat'], sex: 'F', age: '35-44', diet: 'omni', intol: ['gluten'] });
  const gd = cleanNutri({ ...ai, day: [{ title: 'Закуска', text: 'Овесена каша 60 г с плод' }, { title: 'Обяд', text: 'Паста с пилешко' }, { title: 'Вечеря', text: 'Сандвич с риба' }] }, gi).day;
  for (const x of gd) { assert.ok(!/овес|паст|сандвич/i.test(x.text), 'gluten: ' + x.text); assert.match(x.text, /\d+ г/, 'grams in: ' + x.text); }
  assert.equal(gd.find((x) => x.title === 'Обяд').text, 'Зеленчуци за половин чиния, 150 г пилешко или риба, 100 г варен ориз или 200 г картофи');
  for (const x of fallbackNutri(gi).day.filter((y) => y.title !== 'Вода')) assert.match(x.text, /\d+ г|банан|ябълка|плод/, 'an amount in: ' + x.text);
  // «intolerance or allergy»: lactose-free dairy is still milk (an allergy to its protein); never vegan either
  assert.equal(breaks('200 г безлактозна извара', { intol: ['lactose'], diet: 'omni' }), 'lactose');
  assert.equal(breaks('безлактозно мляко', { intol: [], diet: 'vegan' }), 'vegan');
  assert.equal(breaks('250 мл соево мляко', { intol: ['lactose'], diet: 'vegan' }), '');
  assert.equal(breaks('безглутенов хляб', { intol: ['gluten'], diet: 'omni' }), '');
  assert.equal(breaks('безглутенов омлет', { intol: ['gluten', 'eggs'], diet: 'omni' }), 'eggs');   // each limit on its own
  const w = cleanNutri({ ...ai, day: [...ai.day, { title: 'Вода', text: 'поне 2.5 литра вода през деня.' }, { title: 'Вечеря', text: 'Леща в 19.30 ч' }] }, i).day;
  assert.equal(w.find((x) => x.title === 'Вода').text, 'Поне 2,5 л вода през деня');   // a capital, the Bulgarian comma, «л»
  assert.equal(w.find((x) => x.title === 'Вечеря').text, 'Леща в 19.30 ч');   // a time keeps its point
  const v = cleanNutri({ ...ai, summary: 'Комбинирай протеин с брокколи. Яж повече.' }, i);
  assert.equal(v.summary, 'Комбинирайте протеин с броколи. Яжте повече.');   // «Вие», the spelling
});

await t('the basic advice (no AI, before a weigh-in): every goal has its own lists and rules; the personas get nothing they cannot eat', async () => {
  const { basicNutri, breaks, GOALS: NG } = await import('../studio-platform/nutrition.js');
  const P = (b) => basicNutri(normalizeNutriInput({ sex: 'F', age: '25-34', diet: 'omni', ...b }));
  for (const g of Object.keys(NG)) {
    const d = P({ goals: [g] });
    assert.ok(d.basic && d.summary && d.green.length >= 4 && d.red.length >= 2 && d.rules.length >= 2, g);
    assert.deepEqual([d.day.length, d.supplements.length], [0, 0], 'no day plan and no supplements in the basic advice: ' + g);
  }
  assert.notDeepEqual(P({ goals: ['muscle'] }).green.map((x) => x.name), P({ goals: ['fat'] }).green.map((x) => x.name), 'the goals differ');
  const PROT = /тофу|боб|яйца|пилешк|риба|кисело мляко|извара|соев/i;
  for (const [b, bad] of [
    [{ goals: ['muscle'], sex: 'M', diet: 'vegan', intol: ['nuts'] }, ['пилеш', 'говеж', 'яйц', 'извара', '"ядки', 'риба', 'бадем']],
    [{ goals: ['cellulite', 'tone'], diet: 'vegetarian', intol: ['lactose'] }, ['пилеш', 'риба', 'кисело мляко', 'извара', 'сирене']],
    [{ goals: ['fat'], sex: 'M', intol: ['gluten', 'fish'] }, ['хляб', 'риба', 'овес']]]) {
    const d = P(b), i = normalizeNutriInput({ sex: 'F', age: '25-34', diet: 'omni', ...b });
    const txt = JSON.stringify([d.green, d.yellow]).toLowerCase();
    for (const x of bad) assert.ok(!txt.includes(x), x + ' in ' + JSON.stringify(b) + ': ' + txt);
    for (const x of [...d.green, ...d.yellow]) assert.equal(breaks(x.name, i), '', x.name);
    assert.ok(d.green.filter((x) => PROT.test(x.name)).length >= 2, 'protein sources in green for ' + JSON.stringify(b));
  }
  assert.match(P({ goals: ['tone'], diet: 'vegan' }).rules.join(' '), /B12/);
  assert.ok(!/млечни/.test(P({ goals: ['tone'], diet: 'vegetarian', intol: ['lactose'] }).rules.join(' ')), 'no dairy rule with lactose');
  assert.match(P({ goals: ['fat'], cond: ['bp'] }).rules.join(' '), /кръвно/);
  // the phone (Apple Health / Health Connect): bands only; they shape the rules and reach the model's prompt
  const mv = normalizeNutriInput({ goals: ['fat'], sex: 'F', age: '25-34', body: { src: 'profile', kcal: 1800, move: 'low', sleep: 'short', steps: 4200 } });
  assert.deepEqual([mv.body.move, mv.body.sleep, mv.body.steps], ['low', 'short', undefined], 'bands only, no counts');
  const rb = basicNutri(mv).rules.join(' ');
  assert.match(rb, /ходене/); assert.match(rb, /Сънят снощи/);
  const { nutriPrompt } = await import('../studio-platform/nutrition.js');
  assert.match(nutriPrompt(normalizeNutriInput({ goals: ['muscle'], sex: 'M', body: { src: 'scale', kcal: 2600, move: 'high' } })), /over 10,000 steps/);
  assert.equal(normalizeNutriInput({ goals: ['fat'], sex: 'F', body: { move: 'lots' } }).body, null, 'an unknown band is dropped');
});

await t('the Nutriin mark and word ride inside the studio page, the same as the brand files (no path to break)', () => {
  const page = readFileSync(new URL('../studio.html', import.meta.url), 'utf8');
  const mini = (f) => readFileSync(new URL('../brand/' + f, import.meta.url), 'utf8').trim().replace(/>\s+</g, '><').replace(/\s+/g, ' ');
  assert.ok(page.includes('const NI_MARK = NI_SVG(`' + mini('nutriin-mark-dark.svg') + '`);'), 'the mark: run the inline copy again');
  assert.ok(page.includes('const NI_WORD = NI_SVG(`' + mini('nutriin-wordmark-dark.svg') + '`);'), 'the word: run the inline copy again');
  assert.ok(!/src="brand\//.test(page), 'no relative brand/ image in studio.html (a studio address serves the page for every path)');
});

await t('the scale in the food advice: bands and rounded targets only, in the prompt and in the cache key', async () => {
  const { nutriPrompt, nutriKey } = await import('../studio-platform/nutrition.js');
  const base = { goals: ['fat'], sex: 'F', age: '35-44' };
  const scale = normalizeNutriInput({ ...base, body: { src: 'scale', fat: 'high', visc: 'high', water: 'low', trend: 'flat', kcal: 1712, protein: 113, w: 81.4 } });
  assert.deepEqual(scale.body, { src: 'scale', fat: 'high', visc: 'high', water: 'low', trend: 'flat', kcal: 1700, protein: 110 });   // no exact weight
  const pr = nutriPrompt(scale);
  assert.match(pr, /visceral fat high/); assert.match(pr, /1700 kcal and 110 g protein/);
  // the profile cannot measure fat or water: such bands are dropped
  assert.deepEqual(normalizeNutriInput({ ...base, body: { src: 'profile', fat: 'high', kcal: 1900, protein: 100 } }).body,
    { src: 'profile', fat: '', visc: '', water: '', trend: '', kcal: 1900, protein: 100 });
  assert.equal(normalizeNutriInput({ ...base, body: { kcal: 90000 } }).body, null);   // nonsense → nothing
  assert.notEqual(await nutriKey(scale), await nutriKey(normalizeNutriInput(base)));   // the scale changes the answer
});

await t('nutrition: on for every studio unless it turns it off; goals that conflict never both; the guard, the cache, the fallback', async () => {
  const ask = { studio: 'burgas', goals: ['muscle', 'fat', 'cellulite', 'energy'], sex: 'F', age: '35-44', diet: 'vegetarian', intol: ['lactose'], cond: ['bp', 'x'] };
  assert.equal(normalizeSettings({}).nutrition, true); assert.equal(normalizeSettings({ nutrition: false }).nutrition, false);
  const bl = (await api('POST', 'admin/login', { studio: 'burgas', pin: '12345' })).d.token;
  const bs = JSON.parse(db.prepare("SELECT settings FROM studios WHERE id = 'burgas'").get().settings);
  await api('POST', 'admin/settings', { studio: 'burgas', settings: { ...bs, nutrition: false } }, { Authorization: `Bearer ${bl}` });
  assert.equal((await api('POST', 'nutrition', ask)).status, 404);   // the studio turned it off
  assert.equal((await api('GET', 'config?studio=burgas')).d.nutrition, false);
  await api('POST', 'admin/settings', { studio: 'burgas', settings: { ...bs } }, { Authorization: `Bearer ${bl}` });
  assert.equal((await api('GET', 'config?studio=burgas')).d.nutrition, true);   // stored before the key existed → on
  assert.deepEqual(normalizeNutriInput(ask).goals, ['muscle', 'cellulite']);   // fat dropped next to muscle; at most 3 kept
  assert.equal(normalizeNutriInput({ goals: ['nope'] }), null);
  const lg = await api('POST', 'admin/login', { studio: 'ergo', pin: '12345' });
  await api('POST', 'admin/settings', { studio: 'ergo', settings: { nutrition: true } }, { Authorization: `Bearer ${lg.d.token}` });
  assert.equal((await api('GET', 'config?studio=ergo')).d.nutrition, true);
  let calls = 0, proofs = 0;
  aiMock = async (prompt, kind) => {
    if (kind === 'proof') {   // the editor's pass: the same JSON, only the Bulgarian corrected
      proofs++;
      assert.match(prompt, /copy editor/); assert.ok(!/Иван|0888/.test(prompt));
      const j = JSON.parse(prompt.slice(prompt.indexOf('{')));
      j.summary = j.summary.replace('един зелен ябълка', 'една зелена ябълка');
      return JSON.stringify(j);
    }
    calls++;
    assert.match(prompt, /vegetarian/); assert.match(prompt, /lactose/); assert.ok(!/Иван|0888/.test(prompt));   // categories only
    return '```json\n' + JSON.stringify({
      summary: 'Протеин във всяко хранене и един зелен ябълка.',
      green: [{ name: 'Кисело мляко', why: 'протеин' }, { name: 'Безлактозно кисело мляко', why: 'протеин' }, { name: 'Леща', why: 'фибри' },
        { name: 'Пилешко филе', why: 'постно' }, { name: 'Броколи', why: 'фибри' }, { name: 'Яйца', why: 'протеин' }],
      yellow: [{ name: 'Сирене', why: 'сол' }, { name: 'Ориз', why: 'порция' }],
      red: [{ name: 'Захар', why: 'празни калории' }, { name: 'Мляко', why: 'лактоза' }, { name: 'Колбаси', why: 'сол' }],
      day: [{ title: 'Закуска', text: 'Яйца и зеленчуци.' }, { title: 'Обяд', text: 'Леща и салата.' }, { title: 'Вечеря', text: 'Тофу и зеленчуци.' }],
      supplements: [{ name: 'Витамин D', why: '1000 IU дневно през зимата', caution: 'С лекар' }],
    }) + '\n```';
  };
  const r1 = (await api('POST', 'nutrition', { ...ask, studio: 'ergo' })).d;
  assert.equal(r1.ok, true);
  assert.deepEqual(r1.green.map((x) => x.name), ['Леща', 'Броколи', 'Яйца']);   // lactose (lactose-free too: it may be an allergy) and meat out
  assert.deepEqual(r1.yellow.map((x) => x.name), ['Ориз']);
  assert.equal(r1.red[0].own, true); assert.ok(!r1.red.some((x) => x.name === 'Мляко'));   // their own "не за вас" first, not twice
  assert.ok(!/1000/.test(r1.supplements[0].why));   // no doses
  const r2 = (await api('POST', 'nutrition', { ...ask, studio: 'ergo', cond: ['x', 'bp'] })).d;   // the same categories: from the cache
  assert.equal(r2.cached, true); assert.equal(calls, 1); assert.equal(proofs, 1);
  assert.match(r2.summary, /една зелена ябълка/); assert.match(r1.summary, /една зелена ябълка/);   // the editor's text is what the client reads
  aiMock = async () => { throw new Error('budget'); };
  const r3 = (await api('POST', 'nutrition', { studio: 'ergo', goals: ['drain'], diet: 'vegan' })).d;
  assert.equal(r3.fallback, true); assert.ok(r3.green.length >= 3);
  assert.ok(!r3.green.some((x) => /Яйца|Пилешко|Риба|Кисело/.test(x.name)));   // the fallback goes through the same guard
  assert.equal((await api('POST', 'nutrition', { studio: 'ergo', goals: ['drain'], diet: 'vegan' })).d.fallback, true);   // not cached
  aiMock = null;
  assert.equal((await api('POST', 'nutrition', { studio: 'ergo', goals: [] })).status, 400);
});

await t('by-xems: the tablet\'s studio code finds the studio for the guest\'s results page — name, colour, services; nothing private', async () => {
  db.exec("UPDATE studios SET settings = json_set(settings, '$.xems', 'ergo-line') WHERE id = 'ergo'");
  const r = await api('GET', 'by-xems?code=ergo-line');
  assert.equal(r.status, 200); assert.equal(r.d.id, 'ergo'); assert.ok(r.d.name); assert.ok(Array.isArray(r.d.services));
  assert.ok(!('phone' in r.d) && !('clients' in r.d) && !('settings' in r.d));
  assert.equal((await api('GET', 'by-xems?code=nobody-here')).status, 404);
  assert.equal((await api('GET', 'by-xems?code=X')).status, 400);
  // the App Review demo with the same code (and older): never chosen
  await api('POST', 'master/studio', { id: 'demo', name: 'Demo Studio', pin: '00000' }, { 'X-Master-Key': 'm'.repeat(20) });
  db.exec("UPDATE studios SET settings = json_set(settings, '$.xems', 'ergo-line'), created_at = 1 WHERE id = 'demo'");
  assert.equal((await api('GET', 'by-xems?code=ergo-line')).d.id, 'ergo');
  db.exec("UPDATE studios SET settings = json_set(settings, '$.xems', 'demo-only') WHERE id = 'demo'");
  assert.equal((await api('GET', 'by-xems?code=demo-only')).status, 404);
});

await t('nutriin: the App Store page once Apple knows the app; cached', async () => {
  const prev = globalThis.fetch;
  let looked = 0;
  globalThis.fetch = async (u) => { looked++; assert.match(String(u), /itunes\.apple\.com\/lookup\?bundleId=com\.biocode\.nutriplan/);
    return new Response(JSON.stringify({ results: [{ trackViewUrl: 'https://apps.apple.com/bg/app/nutriin/id123?uo=4' }] }), { status: 200 }); };
  try {
    assert.deepEqual((await api('GET', 'nutriin')).d, { ios: 'https://apps.apple.com/bg/app/nutriin/id123', web: 'https://nutriin.app/' });
    await api('GET', 'nutriin');
    assert.equal(looked, 1);
  } finally { globalThis.fetch = prev; }
});

await t('offers: to all / chosen / filtered clients; the window in the app for each, a phone notification only to those who said yes', async () => {
  const { generateKeyPairSync } = globalThis.process.getBuiltinModule('node:crypto');
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const a = { studio: 'burgas', phone: '0877 100 001', name: 'Оферта Едно', terms: true, code: 'FREE' };
  const b = { studio: 'burgas', phone: '0877 100 002', name: 'Оферта Две', terms: true, code: 'FREE' };
  const free = (await api('GET', `availability?studio=burgas&month=${next.slice(0, 7)}`)).d.days[next];
  const ta = (await api('POST', 'book', { ...a, times: [`${next} ${free[0]}`] })).d.token;
  const tb = (await api('POST', 'book', { ...b, times: [`${next} ${free[1]}`] })).d.token;
  await api('POST', 'push', { ...a, token: ta, push: 'a1'.repeat(32) });
  await api('POST', 'push', { ...b, token: tb, push: 'b2'.repeat(32) });
  // a client who came 60 days ago and not since: «not seen for 30 days»
  const old = Date.now() - 60 * 864e5;
  db.prepare("INSERT INTO clients (studio_id, phone, name, created_at) VALUES ('burgas', '+359877100003', 'Отдавна', ?)").run(old - 864e5);
  db.prepare("INSERT INTO bookings (id, studio_id, start_ms, end_ms, status, phone, name, created_at, changed_at) VALUES ('old1', 'burgas', ?, ?, 'booked', '+359877100003', 'Отдавна', ?, ?)").run(old, old + 18e5, old, old);
  assert.equal((await api('POST', 'inbox', { ...a, token: 'x'.repeat(48) })).status, 401);   // only the client's own device
  let ia = (await api('POST', 'inbox', { ...a, token: ta })).d;
  assert.deepEqual(ia.promos, []); assert.equal(ia.optin, null);   // not asked yet
  assert.equal((await api('POST', 'inbox', { ...a, token: ta, optin: true })).d.optin, true);   // a said yes, b did not
  const cnt = (aud) => api('POST', 'admin/promo-count', { studio: 'burgas', audience: aud }, H(admin)).then((r) => r.d);
  const away = await cnt({ type: 'filter', filter: { away: 30 } });
  assert.ok(away.n >= 1);
  const both = await cnt({ type: 'phones', phones: [a.phone, b.phone] });
  assert.equal(both.n, 2); assert.equal(both.push, 0);   // no APNs key: nobody by phone
  assert.equal((await cnt({ type: 'filter', filter: { ahead: true, none: true } })).n >= 2, true);   // hours ahead, none done yet
  assert.equal((await cnt({ type: 'filter', filter: { visits: 1, ahead: true } })).n, 0);
  // a gift with a code that does not exist: refused; nobody chosen: refused
  assert.equal((await api('POST', 'admin/promo', { studio: 'burgas', kind: 'gift', title: 'Подарък', body: 'За Вас', action: 'code', code: 'NOPE', audience: { type: 'all' } }, H(admin))).status, 400);
  assert.equal((await api('POST', 'admin/promo', { studio: 'burgas', title: 'X', body: 'Y', audience: { type: 'phones', phones: ['0800'] } }, H(admin))).d.error, 'nobody');
  const sent = [];
  const before = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (!url.startsWith('https://api.push.apple.com/3/device/')) return before(input, init);
    sent.push({ token: url.split('/').pop(), body: JSON.parse(init.body) });
    return new Response('', { status: 200 });
  };
  try {
    env.APNS_KEY_P8 = privateKey.export({ type: 'pkcs8', format: 'pem' }); env.APNS_KEY_ID = 'KEY1234567'; env.APNS_TEAM_ID = 'TEAM123456';
    assert.equal((await cnt({ type: 'phones', phones: [a.phone, b.phone] })).push, 1);
    const g = await api('POST', 'admin/promo', { studio: 'burgas', kind: 'gift', title: 'Подарък за Вас', body: 'Безплатна тренировка с код.', action: 'code', code: 'FREE',
      push: true, days: 7, audience: { type: 'phones', phones: [a.phone, b.phone] } }, H(admin));
    assert.equal(g.status, 200); assert.equal(g.d.n, 2); assert.equal(g.d.pushed, 1);
    assert.equal(sent.length, 1); assert.equal(sent[0].token, 'a1'.repeat(32));   // only the one who said yes
    assert.equal(sent[0].body.kind, 'promo'); assert.equal(sent[0].body.aps.alert.title, 'Подарък за Вас');
    ia = (await api('POST', 'inbox', { ...a, token: ta })).d;
    assert.equal(ia.promos.length, 1); assert.equal(ia.promos[0].code, 'FREE'); assert.equal(ia.promos[0].seen, false);
    assert.equal((await api('POST', 'inbox', { ...b, token: tb })).d.promos.length, 1);   // the window: b too
    const c3 = (await api('POST', 'hello', { studio: 'burgas', phone: '0877 100 004', name: 'Трети' })).d;
    if (c3 && c3.token) assert.equal((await api('POST', 'inbox', { studio: 'burgas', phone: '0877 100 004', token: c3.token })).d.promos.length, 0);   // not chosen
    ia = (await api('POST', 'inbox', { ...a, token: ta, seen: g.d.id })).d;
    assert.equal(ia.promos[0].seen, true);
    ia = (await api('POST', 'inbox', { ...a, token: ta, use: g.d.id })).d;
    assert.equal(ia.promos[0].used, true);
    const news = await api('POST', 'admin/promo', { studio: 'burgas', kind: 'news', title: 'Нов уред', body: 'Вече имаме и колело.', audience: { type: 'all' } }, H(admin));
    assert.equal(news.status, 200); assert.equal(sent.length, 1);   // no push asked
    const list = (await api('GET', 'admin/promos?studio=burgas', null, H(admin))).d.promos;
    const gl = list.find((x) => x.id === g.d.id);
    assert.equal(gl.seenN, 1); assert.equal(gl.usedN, 1); assert.equal(gl.pushed, 1); assert.equal(gl.to, 2);
    await api('POST', 'admin/promo-stop', { studio: 'burgas', id: g.d.id }, H(admin));
    assert.deepEqual((await api('POST', 'inbox', { ...b, token: tb })).d.promos.map((x) => x.title), ['Нов уред']);   // stopped: gone; «all»: here
    await api('POST', 'forget', { ...a, token: ta });
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM promo_optin WHERE phone = '+359877100001'").get().n, 0);
  } finally {
    globalThis.fetch = before; delete env.APNS_KEY_P8; delete env.APNS_KEY_ID; delete env.APNS_TEAM_ID;
    db.prepare("DELETE FROM bookings WHERE phone LIKE '+35987710000%'").run();   // the later tests count the hours ahead
    db.prepare("DELETE FROM clients WHERE phone LIKE '+35987710000%'").run();
    db.prepare("DELETE FROM promos").run();
  }
});

await t('Android push (FCM v1): the app sends its token with os android; cancels / offers reach it through FCM signed by the Firebase account; a dead token is forgotten; iPhones still go to Apple', async () => {
  const { generateKeyPairSync, createVerify } = globalThis.process.getBuiltinModule('node:crypto');
  const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const fb = { client_email: 'firebase-adminsdk@fb.iam.gserviceaccount.com', project_id: 'fb-proj', private_key: rsa.privateKey.export({ type: 'pkcs8', format: 'pem' }) };
  const a = { studio: 'burgas', phone: '0877 200 001', name: 'Андроид', terms: true, code: 'FREE' };
  const free = (await api('GET', `availability?studio=burgas&month=${next.slice(0, 7)}`)).d.days[next];
  const r = (await api('POST', 'book', { ...a, times: [`${next} ${free[0]}`] })).d;
  const fcmTok = 'cQ3_x-Yz:APA91b' + 'Ab9_Zx-'.repeat(20), deadTok = 'dEaD:APA91b' + 'Qq'.repeat(60), ios = 'e5'.repeat(32);
  assert.equal((await api('POST', 'push', { ...a, token: r.token, push: 'bad token!', os: 'android' })).status, 400);
  let o = await api('POST', 'push', { ...a, token: r.token, push: fcmTok, os: 'android' });
  assert.equal(o.status, 200); assert.equal(o.d.live, false);   // no Firebase account yet: kept, nothing sent
  await api('POST', 'push', { ...a, token: r.token, push: deadTok, os: 'android' });
  await api('POST', 'push', { ...a, token: r.token, push: ios });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM push_tokens WHERE token = ?').get('fcm:' + fcmTok).n, 1);   // case kept, marked
  const fcm = [], apple = [], tokenAsks = [];
  const before = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url.startsWith('https://oauth2.googleapis.com/token')) {
      tokenAsks.push(new URLSearchParams(String(init.body)).get('assertion'));
      return new Response(JSON.stringify({ access_token: 'fcm-access', expires_in: 3600 }), { status: 200 });
    }
    if (url.startsWith('https://fcm.googleapis.com/')) {
      const body = JSON.parse(init.body);
      fcm.push({ url, auth: init.headers.authorization, body });
      return body.message.token === deadTok
        ? new Response(JSON.stringify({ error: { code: 404, status: 'NOT_FOUND', message: 'Requested entity was not found.', details: [{ errorCode: 'UNREGISTERED' }] } }), { status: 404 })
        : new Response(JSON.stringify({ name: 'projects/fb-proj/messages/1' }), { status: 200 });
    }
    if (url.startsWith('https://api.push.apple.com/3/device/')) { apple.push(url.split('/').pop()); return new Response('', { status: 200 }); }
    return before(input, init);
  };
  try {
    env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify(fb);
    const st = (await api('GET', 'admin/push?studio=burgas', null, H(admin))).d;
    assert.equal(st.live, true); assert.equal(st.android, true); assert.equal(st.ios, false);
    assert.ok(st.byOs.android >= 2 && st.byOs.ios >= 1);
    o = await api('POST', 'push', { ...a, token: r.token, push: fcmTok, os: 'android' });
    assert.equal(o.d.live, true);
    const id = db.prepare("SELECT id FROM bookings WHERE phone = '+359877200001' AND status = 'booked'").get().id;
    await api('POST', 'admin/booking', { studio: 'burgas', id, action: 'cancel' }, H(admin));
    await Promise.all(waits.splice(0));
    assert.equal(fcm.length, 2); assert.equal(apple.length, 0);   // no APNs key: the iPhone is skipped, not dropped
    const m = fcm.find((x) => x.body.message.token === fcmTok);
    assert.equal(m.url, 'https://fcm.googleapis.com/v1/projects/fb-proj/messages:send');
    assert.equal(m.auth, 'Bearer fcm-access');
    assert.match(m.body.message.notification.body, /^Часът ти .+ е отменен/);
    assert.equal(m.body.message.data.kind, 'canceled'); assert.equal(m.body.message.data.studio, 'burgas');
    assert.ok(Object.values(m.body.message.data).every((v) => typeof v === 'string'));   // FCM: data values are strings
    assert.equal(m.body.message.android.notification.channel_id, 'news');
    assert.equal(m.body.message.android.notification.icon, 'ic_stat_studio');
    assert.equal(m.body.message.android.priority, 'HIGH');
    const [h, pl, sig] = tokenAsks[0].split('.');
    const claims = JSON.parse(Buffer.from(pl, 'base64url'));
    assert.equal(claims.iss, fb.client_email); assert.equal(claims.scope, 'https://www.googleapis.com/auth/firebase.messaging');
    assert.ok(createVerify('RSA-SHA256').update(`${h}.${pl}`).verify(rsa.publicKey, Buffer.from(sig, 'base64url')));
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM push_tokens WHERE token = ?').get('fcm:' + deadTok).n, 0);   // UNREGISTERED → forgotten
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM push_tokens WHERE token = ?').get(ios).n, 1);
    // both kinds of keys: an offer to the one who said yes goes to Apple and to Google
    env.APNS_KEY_P8 = ec.privateKey.export({ type: 'pkcs8', format: 'pem' }); env.APNS_KEY_ID = 'KEY1234567'; env.APNS_TEAM_ID = 'TEAM123456';
    await api('POST', 'inbox', { ...a, token: r.token, optin: true });
    fcm.length = 0;
    const g = await api('POST', 'admin/promo', { studio: 'burgas', kind: 'offer', title: 'Промо', body: '−20% този месец.', push: true, days: 7,
      audience: { type: 'phones', phones: [a.phone] } }, H(admin));
    assert.equal(g.status, 200); assert.equal(g.d.pushed, 2);
    assert.equal(fcm.length, 1); assert.equal(fcm[0].body.message.data.kind, 'promo'); assert.equal(fcm[0].body.message.notification.title, 'Промо');
    assert.deepEqual(apple, [ios]);
    await api('POST', 'push', { ...a, token: r.token, push: fcmTok, os: 'android', on: false });   // the client turned it off
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM push_tokens WHERE token = ?').get('fcm:' + fcmTok).n, 0);
    // the one-time set-up: only with the one-use code from KV
    const { fcmSetup } = await import('../studio-platform/push.js');
    const req = (n) => new Request('https://x/api/system/studio-fcm', { method: 'POST', headers: n ? { 'X-Bridge-Nonce': n } : {}, body: '{}' });
    assert.equal((await fcmSetup(req(''), env)).status, 403);
    store.set('bridge_nonce:studio_fcm', 'n1');
    assert.equal((await fcmSetup(req('n2'), env)).status, 403);
  } finally {
    globalThis.fetch = before;
    delete env.FIREBASE_SERVICE_ACCOUNT; delete env.APNS_KEY_P8; delete env.APNS_KEY_ID; delete env.APNS_TEAM_ID;
    store.delete('bridge_nonce:studio_fcm');
    db.prepare("DELETE FROM push_tokens WHERE phone = '+359877200001'").run();
    db.prepare("DELETE FROM bookings WHERE phone = '+359877200001'").run();
    db.prepare("DELETE FROM clients WHERE phone = '+359877200001'").run();
    db.prepare("DELETE FROM promos").run();
  }
});

await t('calendars: Тренировки and Процедури apart — one person at a time in each, a client never two hours at once; the day limit per calendar', async () => {
  const M = { 'X-Master-Key': 'm'.repeat(20) };
  await api('POST', 'master/studio', { id: 'twocal', name: 'Две', pin: '33333' }, M);
  const tok = (await api('POST', 'admin/login', { studio: 'twocal', pin: '33333' })).d.token;
  const h = [['08:00', '20:00']];
  const s = await api('POST', 'admin/settings', { studio: 'twocal', settings: { brand: { name: 'Две' }, guarantee: 'none', slot: { minutes: 30 },
    hours: { mon: h, tue: h, wed: h, thu: h, fri: h, sat: h, sun: h }, rules: { minNoticeMin: 60, daysAhead: 60, maxPerDay: 1, maxUpcoming: 8 },
    calendars: [{ id: 'gym', name: 'Тренировки' }, { id: 'proc', name: 'Процедури' }],
    services: [{ id: 'ems', name: 'EMS', minutes: 30, price: 30, calendar: 'gym' }, { id: 'lim', name: 'Лимфодренаж', minutes: 30, price: 25, calendar: 'proc' }] } }, H(tok));
  assert.deepEqual(s.d.settings.calendars.map((c) => c.id), ['gym', 'proc']);
  const cfg = (await api('GET', 'config?studio=twocal')).d;
  assert.deepEqual(cfg.calendars, [{ id: 'gym', name: 'Тренировки' }, { id: 'proc', name: 'Процедури' }]);   // no Google ids to the app
  const who = (n, ph) => ({ studio: 'twocal', phone: ph, name: n, terms: true });
  const A = who('Ана', '0877 300 001'), B = who('Борис', '0877 300 002'), C = who('Цвети', '0877 300 003');
  const a1 = await api('POST', 'book', { ...A, service: 'ems', times: [`${next} 10:00`] });
  assert.equal(a1.d.booked.length, 1);
  const tA = a1.d.token;
  assert.equal((await api('POST', 'book', { ...B, service: 'lim', times: [`${next} 10:00`] })).d.booked.length, 1);   // another calendar: free
  const c1 = await api('POST', 'book', { ...C, service: 'ems', times: [`${next} 10:00`] });
  assert.equal(c1.status, 409); assert.equal(c1.d.failed[0].error, 'taken');   // the same calendar: one at a time
  const av = (svc) => api('GET', `availability?studio=twocal&month=${next.slice(0, 7)}&service=${svc}`).then((r) => r.d.days[next] || []);
  assert.ok(!(await av('ems')).includes('10:00')); assert.ok(!(await av('lim')).includes('10:00')); assert.ok((await av('lim')).includes('10:30'));
  // Ана: a procedure at the time of her training — never; right after it — yes (a training and a procedure the same day)
  const own = await api('POST', 'book', { ...A, token: tA, service: 'lim', times: [`${next} 10:00`] });
  assert.equal(own.status, 409); assert.equal(own.d.failed[0].error, 'yours');
  assert.equal((await api('POST', 'book', { ...A, token: tA, service: 'lim', times: [`${next} 10:30`] })).d.booked.length, 1);
  assert.equal((await api('POST', 'book', { ...A, token: tA, service: 'ems', times: [`${next} 15:00`] })).d.error, 'max_per_day');   // 1 a day in each
  // the admin's list: each hour with its calendar; the admin books a client who called — the same rules
  const list = (await api('GET', 'admin/bookings?studio=twocal', null, H(tok))).d.bookings.filter((x) => x.status === 'booked');
  assert.deepEqual(list.map((x) => `${x.name} ${x.cal}`).sort(), ['Ана gym', 'Ана proc', 'Борис proc']);
  assert.equal((await api('POST', 'admin/book', { studio: 'twocal', phone: '0877 300 002', name: 'Борис', time: `${next} 10:15`, service: 'ems' }, H(tok))).d.error, 'client_busy');
  assert.equal((await api('POST', 'admin/book', { studio: 'twocal', phone: '0877 300 003', name: 'Цвети', time: `${next} 10:00`, service: 'lim' }, H(tok))).d.error, 'taken');
  assert.equal((await api('POST', 'admin/book', { studio: 'twocal', phone: '0877 300 003', name: 'Цвети', time: `${next} 11:00`, service: 'lim' }, H(tok))).d.ok, true);
  // a move stays in its own calendar: Борис's procedure to 10:30 is taken there (Ана), to 12:00 is free
  const bTok = (await api('POST', 'book', { ...B, service: 'lim', times: [`${next} 13:00`] })).d;   // no device token: only the hours
  void bTok;
  const anaLim = db.prepare("SELECT b.id FROM bookings b JOIN booking_cal k ON k.booking_id = b.id WHERE b.studio_id = 'twocal' AND b.phone = '+359877300001' AND k.calendar = 'proc'").get();
  assert.ok(anaLim);
  assert.equal((await api('POST', 'move', { ...A, token: tA, id: anaLim.id, time: `${next} 11:00` })).status, 409);   // Цвети there
  assert.equal((await api('POST', 'move', { ...A, token: tA, id: anaLim.id, time: `${next} 12:00` })).d.ok, true);
  // a studio without calendars: one line, as before (burgas)
  assert.equal((await api('GET', 'config?studio=burgas')).d.calendars.length, 0);
});

await t('cards: bought before booking (cash / card as the guarantee), its hours first, beyond them the single price; back on a cancel in time; the studio activates, charges, refunds, extends', async () => {
  const tok = (await api('POST', 'admin/login', { studio: 'twocal', pin: '33333' })).d.token;
  const st = (await api('GET', 'admin/state?studio=twocal', null, H(tok))).d.settings;
  st.cards = [{ id: 'ems2', name: '2 EMS', text: 'Две тренировки.', items: [{ service: 'ems', count: 2 }], price: 50, cashPrice: 45, days: 30 },
    { id: 'mix', name: 'Пакет Форма', items: [{ service: 'ems', count: 1 }, { service: 'lim', count: 1 }, { service: 'nope', count: 3 }], extra: 'подарък козметика', price: 60 },
    { id: 'old', name: 'Стара', items: [{ service: 'ems', count: 5 }], price: 100, active: false }];
  const saved = (await api('POST', 'admin/settings', { studio: 'twocal', settings: st }, H(tok))).d.settings;
  assert.deepEqual(saved.cards.find((c) => c.id === 'mix').items, [{ service: 'ems', count: 1 }, { service: 'lim', count: 1 }]);   // no such service: dropped
  assert.deepEqual((await api('GET', 'config?studio=twocal')).d.cards.map((c) => c.id), ['ems2', 'mix']);   // a stopped card is not offered
  const D = { studio: 'twocal', phone: '0877 300 004', name: 'Деси', terms: true };
  const first = await api('POST', 'book', { ...D, service: 'lim', times: [`${next} 16:00`] });   // her profile on this phone
  const tD = first.d.token;
  assert.equal((await api('POST', 'card-request', { ...D, token: 'x'.repeat(48), card: 'ems2', pay: 'cash' })).status, 401);
  assert.equal((await api('POST', 'card-request', { ...D, token: tD, card: 'old', pay: 'cash' })).status, 404);
  assert.equal((await api('POST', 'card-request', { ...D, token: tD, card: 'ems2', pay: 'card' })).status, 503);   // no Stripe in this studio
  const rq = await api('POST', 'card-request', { ...D, token: tD, card: 'ems2', pay: 'cash' });
  assert.equal(rq.status, 200);
  let mine = (await api('POST', 'mine', { ...D, token: tD })).d;
  assert.equal(mine.cards.length, 1); assert.equal(mine.cards[0].status, 'requested'); assert.equal(mine.cards[0].items[0].left, 2);
  assert.equal(mine.cards[0].cashPrice, 45);
  // three trainings: the card pays two, the third is at the single price (the app warns before)
  const days = [1, 2, 3].map((k) => new Date(Date.parse(`${next}T12:00:00Z`) + k * 864e5).toISOString().slice(0, 10));
  const bk = await api('POST', 'book', { ...D, token: tD, service: 'ems', times: days.map((d) => `${d} 09:00`) });
  assert.equal(bk.d.booked.length, 3);
  assert.deepEqual(bk.d.booked.map((x) => Boolean(x.onCard)), [true, true, false]);
  assert.equal(bk.d.cards[0].items[0].left, 0); assert.equal(bk.d.cards[0].items[0].booked, 2);
  const price = (id) => db.prepare('SELECT price FROM booking_meta WHERE booking_id = ?').get(id).price;
  assert.deepEqual(bk.d.booked.map((x) => price(x.id)), [0, 0, 30]);
  mine = (await api('POST', 'mine', { ...D, token: tD })).d;
  assert.equal(mine.hours.filter((x) => x.card === '2 EMS').length, 2);
  // "no card, thank you" for the procedure: kept, the app does not ask again
  assert.deepEqual((await api('POST', 'card-skip', { ...D, token: tD, service: 'lim' })).d.noAsk, ['lim']);
  assert.deepEqual((await api('POST', 'mine', { ...D, token: tD })).d.noAsk, ['lim']);
  // a cancel in time: the hour is back on the card; the next booking takes it
  await api('POST', 'cancel', { ...D, token: tD, id: bk.d.booked[0].id });
  mine = (await api('POST', 'mine', { ...D, token: tD })).d;
  assert.equal(mine.cards[0].items[0].left, 1);
  // a single hour by choice ("useCard: none") keeps the card's hour
  const single = await api('POST', 'book', { ...D, token: tD, service: 'ems', useCard: 'none', times: [`${days[0]} 11:00`] });
  assert.equal(single.d.booked[0].onCard, undefined);
  // the studio: the request, then activated (cash, the lower price): the days count from now
  let cards = (await api('GET', 'admin/cards?studio=twocal', null, H(tok))).d.cards;
  const mineCard = cards.find((c) => c.phone === '+359877300004');
  assert.equal(mineCard.status, 'requested'); assert.equal(mineCard.name, 'Деси');
  assert.equal((await api('POST', 'admin/card', { studio: 'twocal', id: mineCard.id, action: 'charge' }, H(tok))).d.error, 'no_card');   // paid in cash, no card
  cards = (await api('POST', 'admin/card', { studio: 'twocal', id: mineCard.id, action: 'activate' }, H(tok))).d.cards;
  const act = cards.find((c) => c.id === mineCard.id);
  assert.equal(act.status, 'active'); assert.equal(act.paid, 45); assert.equal(act.paidHow, 'cash');
  assert.ok(Math.abs(act.validTo - (Date.now() + 30 * 864e5)) < 60e3);
  cards = (await api('POST', 'admin/card', { studio: 'twocal', id: mineCard.id, action: 'extend', days: 7 }, H(tok))).d.cards;
  assert.ok(Math.abs(cards.find((c) => c.id === mineCard.id).validTo - (Date.now() + 37 * 864e5)) < 60e3);
  // sold at the desk: active at once; the admin books the client who called — on the card
  const sell = await api('POST', 'admin/card-sell', { studio: 'twocal', phone: '0877 300 003', card: 'mix' }, H(tok));
  assert.equal(sell.d.ok, true);
  const ab = await api('POST', 'admin/book', { studio: 'twocal', phone: '0877 300 003', name: 'Цвети', time: `${days[1]} 14:00`, service: 'lim' }, H(tok));
  assert.equal(ab.d.onCard, true);
  const evd = [...events.values()].pop();
  void evd;
  // cancel a card: its hours ahead stay booked, at the single price
  await api('POST', 'admin/card', { studio: 'twocal', id: sell.d.id, action: 'cancel' }, H(tok));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM card_uses WHERE card = ?').get(sell.d.id).n, 0);
  assert.equal(db.prepare("SELECT status FROM bookings WHERE id = ?").get(ab.d.id).status, 'booked');
  // with Stripe: the card as the guarantee (nothing taken), then the studio charges it — and refunds a part
  await api('POST', 'admin/stripe', { studio: 'twocal', publishableKey: 'pk_test_t', secretKey: 'sk_test_t' }, H(tok));
  const g = await api('POST', 'card-guarantee', { ...D, token: tD, card: 'mix' });
  assert.ok(g.d.clientSecret);
  const si = g.d.clientSecret.replace('_secret', '');
  const before = piCount;
  const rc = await api('POST', 'card-request', { ...D, token: tD, card: 'mix', pay: 'card', setupIntent: si });
  assert.equal(rc.status, 200); assert.equal(piCount, before);   // nothing taken
  assert.equal((await api('POST', 'card-request', { ...D, token: tD, card: 'mix', pay: 'card', setupIntent: si })).status, 402);   // used once
  cards = (await api('GET', 'admin/cards?studio=twocal', null, H(tok))).d.cards;
  const cc = cards.find((c) => c.id === rc.d.id);
  assert.equal(cc.status, 'requested'); assert.equal(cc.card.last4, '4242');
  cards = (await api('POST', 'admin/card', { studio: 'twocal', id: cc.id, action: 'charge' }, H(tok))).d.cards;
  assert.equal(piCount, before + 1);
  const ch = cards.find((c) => c.id === cc.id);
  assert.equal(ch.status, 'active'); assert.equal(ch.paid, 60); assert.equal(ch.paidHow, 'card'); assert.equal(ch.charged, true);
  assert.equal((await api('POST', 'admin/card', { studio: 'twocal', id: cc.id, action: 'charge' }, H(tok))).status, 409);   // never twice
  assert.equal((await api('POST', 'admin/card', { studio: 'twocal', id: cc.id, action: 'refund', amount: 100 }, H(tok))).status, 400);
  cards = (await api('POST', 'admin/card', { studio: 'twocal', id: cc.id, action: 'refund', amount: 20 }, H(tok))).d.cards;
  assert.equal(cards.find((c) => c.id === cc.id).refunded, 20);
  // the client takes a request back; "delete my data" leaves the studio's record without the name
  const r2 = await api('POST', 'card-request', { ...D, token: tD, card: 'ems2', pay: 'cash' });
  assert.equal((await api('POST', 'card-cancel', { ...D, token: tD, id: r2.d.id })).d.cards.some((c) => c.id === r2.d.id), false);
  await api('POST', 'forget', { ...D, token: tD });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM client_cards WHERE phone = '+359877300004'").get().n, 0);
  assert.equal(db.prepare('SELECT paid FROM client_cards WHERE id = ?').get(cc.id).paid, 60);
});

await t('activity for the trainer: a day summary from the phone, cleaned, at most every 5 min (the check-in always); with the hour in admin; the tablet; „Спри“ and "Изтрий данните ми" delete it', async () => {
  const M = { 'X-Master-Key': 'm'.repeat(20) };
  await api('POST', 'master/studio', { id: 'act', name: 'Акт', pin: '44444' }, M);
  const tok = (await api('POST', 'admin/login', { studio: 'act', pin: '44444' })).d.token;
  const h = [['00:00', '23:59']];
  await api('POST', 'admin/settings', { studio: 'act', settings: { brand: { name: 'Акт' }, guarantee: 'none', slot: { minutes: 30 }, timezone: DAY_TZ,
    hours: { mon: h, tue: h, wed: h, thu: h, fri: h, sat: h, sun: h }, rules: { minNoticeMin: 0, daysAhead: 30, maxPerDay: 4, maxUpcoming: 8 } } }, H(tok));
  assert.equal((await api('GET', 'config?studio=act')).d.activity, true);   // on by default
  const z = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: DAY_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms)).replace(', ', ' ');
  let at = Math.ceil((Date.now() + 2 * 3600e3) / 1800e3) * 1800e3;   // an hour later today-ish (the next half hour in 2 h)
  while ((z(at).slice(0, 10) !== z(Date.now()).slice(0, 10) || z(at).slice(11) >= '23:30') && at - 1800e3 > Date.now() + 300e3) at -= 1800e3;   // today, ending by 23:59   // the last slot ends by 23:59
  const E = { studio: 'act', phone: '0877 500 001', name: 'Ема', terms: true };
  const bk = await api('POST', 'book', { ...E, times: [z(at)] });
  assert.equal(bk.d.booked.length, 1, JSON.stringify(bk.d));
  const T = { studio: 'act', phone: E.phone, token: bk.d.token };
  assert.equal((await api('POST', 'activity', { studio: 'act', phone: E.phone, token: 'x', data: { steps: 1 } })).status, 401);
  const now = Date.now();
  const r1 = await api('POST', 'activity', { ...T, os: 'ios', data: { steps: 8450.4, steps1: 11200, steps7: 7300, kcal: 320, sleep: 6.54, sleep1: 5.04, rhr: 61, rhr14: 57, hrv: 38, hrv14: 46, weight: 72.35,
    workouts: [{ type: 'running', min: 42, kcal: 410, end: now - 20 * 3600e3 }, { type: 'x;drop', min: 0, end: now }], junk: 'no', steps2: 5 } });
  assert.equal(r1.status, 200); assert.ok(r1.d.at);
  const row = db.prepare("SELECT * FROM client_activity WHERE studio_id = 'act'").get();
  const d = JSON.parse(row.data);
  assert.equal(d.steps, 8450); assert.equal(d.sleep, 6.5); assert.equal(d.weight, 72.4); assert.equal(d.junk, undefined);
  assert.equal(d.steps1, 11200); assert.equal(d.sleep1, 5);   // the day and the night before
  assert.deepEqual(d.workouts, [{ type: 'running', min: 42, kcal: 410, end: now - 20 * 3600e3 }]);   // the empty one dropped
  // again within 5 minutes: not written; the check-in is
  const r2 = await api('POST', 'activity', { ...T, auto: true, data: { steps: 9000 } });   // the shortcut's automation: the hour is in 2 h → let through (then the 5 minutes)
  assert.equal(r2.d.kept, true); assert.equal(r2.d.skipped, undefined);
  db.prepare("UPDATE bookings SET start_ms = start_ms + 4 * 3600000 WHERE studio_id = 'act'").run();   // no hour within 3 h: an automation's send is dropped
  assert.equal((await api('POST', 'activity', { ...T, auto: 'Yes', checkin: true, data: { steps: 1 } })).d.skipped, 'no_hour');
  db.prepare("UPDATE bookings SET start_ms = start_ms - 4 * 3600000 WHERE studio_id = 'act'").run();
  db.prepare("UPDATE client_activity SET studio_id = 'act-x' WHERE studio_id = 'act'").run();   // as after „Спри и изтрий“: the automation's send does not bring it back
  assert.equal((await api('POST', 'activity', { ...T, auto: true, checkin: true, data: { steps: 1 } })).d.skipped, 'stopped');
  db.prepare("UPDATE client_activity SET studio_id = 'act' WHERE studio_id = 'act-x'").run();
  {   // the silent push 10 minutes before the hour (iPhone 1.4+): planned on booking through the queue, sent only when due
    const q = [];
    env.PLAN_QUEUE = { send: async (m, o) => { q.push([m, o]); } };
    const sentA = [], before = globalThis.fetch;
    globalThis.fetch = async (input, init = {}) => {
      if (!String(input).startsWith('https://api.push.apple.com/3/device/')) return before(input, init);
      sentA.push({ headers: init.headers, body: JSON.parse(init.body) }); return new Response('', { status: 200 });
    };
    const { privateKey: pk } = globalThis.process.getBuiltinModule('node:crypto').generateKeyPairSync('ec', { namedCurve: 'P-256' });
    try {
      const bk2 = await api('POST', 'book', { ...E, token: T.token, times: [z(at + 3600e3)] });
      assert.equal(bk2.d.booked.length, 1, JSON.stringify(bk2.d));
      const m = q.find((x) => x[0].type === 'studio_arrive' && x[0].id === bk2.d.booked[0].id);
      assert.ok(m, 'planned on booking'); assert.ok(m[1].delaySeconds > 0 && m[1].delaySeconds <= 12 * 3600);
      assert.equal(await studioArrive(env, m[0]), 'later');   // not due yet: back in the queue
      const ph = db.prepare('SELECT phone FROM bookings WHERE id = ?').get(m[0].id).phone;
      db.prepare("INSERT INTO push_tokens (studio_id, phone, token, created_at) VALUES ('act', ?, ?, ?)").run(ph, 'c3'.repeat(32), Date.now());
      const soon = Date.now() + 9 * 60e3;
      db.prepare('UPDATE bookings SET start_ms = ? WHERE id = ?').run(soon, m[0].id);
      assert.equal(await studioArrive(env, { ...m[0], start: soon + 30e3 }), 'gone');   // the hour is not at the message's time any more (moved): nothing
      env.APNS_KEY_P8 = pk.export({ type: 'pkcs8', format: 'pem' }); env.APNS_KEY_ID = 'KEY1234567'; env.APNS_TEAM_ID = 'TEAM123456';
      assert.equal(await studioArrive(env, { ...m[0], start: soon }), 'sent');
      assert.equal(sentA.length, 1); assert.equal(sentA[0].headers['apns-push-type'], 'background'); assert.equal(sentA[0].headers['apns-priority'], '5');
      assert.deepEqual(sentA[0].body.aps, { 'content-available': 1 }); assert.equal(sentA[0].body.xb, 'arrive');
      db.prepare("UPDATE client_activity SET studio_id = 'act-x' WHERE studio_id = 'act'").run();
      assert.equal(await studioArrive(env, { ...m[0], start: soon }), 'no_consent');   // after „Спри и изтрий“: nothing
      db.prepare("UPDATE client_activity SET studio_id = 'act' WHERE studio_id = 'act-x'").run();
      db.prepare('DELETE FROM bookings WHERE id = ?').run(m[0].id);   // out of the way of the checks below
      db.prepare("DELETE FROM push_tokens WHERE studio_id = 'act'").run();
    } finally {
      globalThis.fetch = before; delete env.PLAN_QUEUE; delete env.APNS_KEY_P8; delete env.APNS_KEY_ID; delete env.APNS_TEAM_ID;
    }
  }
  assert.equal(JSON.parse(db.prepare("SELECT data FROM client_activity WHERE studio_id = 'act'").get().data).steps, 8450);
  await api('POST', 'activity', { ...T, checkin: true, data: { steps: 9100 } });
  const r3 = db.prepare("SELECT * FROM client_activity WHERE studio_id = 'act'").get();
  assert.equal(JSON.parse(r3.data).steps, 9100); assert.ok(r3.checkin);
  // the trainer: with the hour in the schedule; the tablet: the client's days
  const list = (await api('GET', 'admin/bookings?studio=act', null, H(tok))).d.bookings;
  assert.equal(list[0].act.steps, 9100); assert.equal(list[0].act.rhr14, 57); assert.ok(list[0].act.checkin);
  const tab = await api('GET', `admin/activity?studio=act&phone=${encodeURIComponent('0877 500 001')}`, null, H(tok));
  assert.equal(tab.d.days.length, 1); assert.equal(tab.d.days[0].hrv, 38);
  assert.equal((await api('GET', 'admin/activity?studio=act&phone=0877500001', null, {})).status, 401);
  // the studio turned it off: nothing is taken
  await api('POST', 'admin/settings', { studio: 'act', settings: { ...(await api('GET', 'admin/state?studio=act', null, H(tok))).d.settings, activity: false } }, H(tok));
  assert.equal((await api('GET', 'config?studio=act')).d.activity, false);
  assert.equal((await api('POST', 'activity', { ...T, checkin: true, data: { steps: 1 } })).status, 403);
  // „Спри“ in the app deletes every day; "Изтрий данните ми" too
  await api('POST', 'activity-off', T);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM client_activity WHERE studio_id = 'act'").get().n, 0);
  db.prepare("INSERT INTO client_activity (studio_id, phone, day, data, at) VALUES ('act', '+359877500001', '2026-01-01', '{}', 1)").run();
  await api('POST', 'forget', T);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM client_activity WHERE studio_id = 'act'").get().n, 0);
});

await t('activity → the studio\'s tablet (XEMS code): the saved summary goes to license /v1/activity by the card hashes; not a kept one; „Спри“ and "Изтрий" forget it there too', async () => {
  const { createHash } = await import('node:crypto');
  const hx = (v) => createHash('sha256').update('xems-card:' + v).digest('hex');
  const M = { 'X-Master-Key': 'm'.repeat(20) };
  await api('POST', 'master/studio', { id: 'actx', name: 'АктX', pin: '44445' }, M);
  const tok = (await api('POST', 'admin/login', { studio: 'actx', pin: '44445' })).d.token;
  const h = [['00:00', '23:59']];
  await api('POST', 'admin/settings', { studio: 'actx', settings: { brand: { name: 'АктX' }, guarantee: 'none', slot: { minutes: 30 }, timezone: DAY_TZ, xems: 'xbody',
    hours: { mon: h, tue: h, wed: h, thu: h, fri: h, sat: h, sun: h }, rules: { minNoticeMin: 0, daysAhead: 30, maxPerDay: 4, maxUpcoming: 8 } } }, H(tok));
  const z = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: DAY_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms)).replace(', ', ' ');
  let at = Math.ceil((Date.now() + 2 * 3600e3) / 1800e3) * 1800e3;
  while ((z(at).slice(0, 10) !== z(Date.now()).slice(0, 10) || z(at).slice(11) >= '23:30') && at - 1800e3 > Date.now() + 300e3) at -= 1800e3;   // today, ending by 23:59
  const bk = await api('POST', 'book', { studio: 'actx', phone: '0877 500 002', name: 'Ива Петрова', email: 'Iva@Example.com', terms: true, times: [z(at)] });
  const T = { studio: 'actx', phone: '0877 500 002', token: bk.d.token };
  const sent = [];
  const before = globalThis.fetch;
  globalThis.fetch = async (u, init = {}) => { if (String(u).startsWith('https://license.biocode-bg.com/')) { sent.push({ u: String(u), b: JSON.parse(init.body) }); return new Response('{"ok":true}'); } return before(u, init); };
  try {
    const flush = async () => { await Promise.all(waits.splice(0)); };
    await api('POST', 'activity', { ...T, os: 'android', data: { steps: 6450, sleep: 5.5, rhr: 62, rhr14: 55 } }); await flush();
    assert.equal(sent.length, 1);
    assert.equal(sent[0].u, 'https://license.biocode-bg.com/v1/activity');
    assert.deepEqual(Object.keys(sent[0].b).sort(), ['data', 'day', 'ek', 'pk', 'studio']);
    assert.equal(sent[0].b.studio, 'xbody'); assert.equal(sent[0].b.ek, hx('iva@example.com')); assert.equal(sent[0].b.pk, hx('877500002'));
    assert.equal(sent[0].b.data.steps, 6450); assert.match(sent[0].b.day, /^\d{4}-\d\d-\d\d$/);
    await api('POST', 'activity', { ...T, data: { steps: 7000 } }); await flush();   // within 5 min: kept here, nothing to the tablet
    assert.equal(sent.length, 1);
    await api('POST', 'activity', { ...T, checkin: true, data: { steps: 7100 } }); await flush();
    assert.equal(sent.length, 2); assert.equal(sent[1].b.checkin, true); assert.equal(sent[1].b.data.sleep, 5.5);   // the merged day
    await api('POST', 'activity-off', T); await flush();
    assert.deepEqual(sent[2].b, { studio: 'xbody', ek: hx('iva@example.com'), pk: hx('877500002'), forget: true });
    await api('POST', 'forget', T); await flush();
    assert.equal(sent[3].b.forget, true);
    // a studio without a tablet code: nothing leaves (the 'act' studio of the test before)
    const n = sent.length;
    const bk2 = await api('POST', 'book', { studio: 'act', phone: '0877 500 003', name: 'Без Таблет', terms: true, times: [z(at + 3600e3)] });
    await api('POST', 'admin/settings', { studio: 'act', settings: { ...(await api('GET', 'admin/state?studio=act', null, H((await api('POST', 'admin/login', { studio: 'act', pin: '44444' })).d.token))).d.settings, activity: true } }, H((await api('POST', 'admin/login', { studio: 'act', pin: '44444' })).d.token));
    await api('POST', 'activity', { studio: 'act', phone: '0877 500 003', token: bk2.d.token, data: { steps: 1000 } }); await flush();
    assert.equal(sent.length, n);
  } finally { globalThis.fetch = before; }
});

await t('the page of a studio: banners (up to 3, only with a picture), each service its own page (text, effects, questions, up to 3 photos), messengers', async () => {
  const tok = (await api('POST', 'admin/login', { studio: 'twocal', pin: '33333' })).d.token;
  const st = (await api('GET', 'admin/state?studio=twocal', null, H(tok))).d.settings;
  const long = 'Текст. '.repeat(500);
  st.services = st.services.map((x) => (x.id === 'ems' ? { ...x, about: 'Цялото тяло за 20 минути', text: long, effects: 'Стягане\nСила',
    faq: [{ q: 'Боли ли?', a: 'Не.' }, { q: '', a: 'без въпрос' }], photos: [0, 0, 0, 5] } : x));
  st.social = { ...st.social, viber: '0888 123 456', whatsapp: '+359 888 123 456', telegram: 'https://t.me/studio_bg', instagram: 'https://evil.example/x' };
  st.banners = [{ id: 'b1', v: 0, link: 'svc:ems' }, { id: 'b2', v: 3, link: 'javascript:alert(1)' }, { id: 'b1', v: 9 }, { id: 'b3' }, { id: 'b4' }];
  const r = await api('POST', 'admin/settings', { studio: 'twocal', settings: st }, H(tok));
  assert.equal(r.status, 200);   // a long service page fits in one save
  const s = r.d.settings, ems = s.services.find((x) => x.id === 'ems');
  assert.equal(ems.about, 'Цялото тяло за 20 минути'); assert.equal(ems.text.length, 3499); assert.deepEqual(ems.faq, [{ q: 'Боли ли?', a: 'Не.' }]);
  assert.deepEqual(ems.photos, []);   // only three places, the empty ones at the end dropped
  assert.deepEqual(s.social.viber, '0888123456'); assert.equal(s.social.whatsapp, '+359888123456'); assert.equal(s.social.telegram, 'studio_bg'); assert.equal(s.social.instagram, '');
  assert.deepEqual(s.banners, [{ id: 'b1', v: 0, link: 'svc:ems' }, { id: 'b2', v: 3, link: '' }, { id: 'b3', v: 0, link: '' }]);
  assert.deepEqual((await api('GET', 'config?studio=twocal')).d.banners.map((x) => x.id), ['b2']);   // no picture, not in the app
  // pictures: a banner, a service photo; the app reads them by version
  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('PNGDATA')]);
  const png = 'data:image/png;base64,' + PNG.toString('base64');
  // bytes that are not what they claim to be: refused
  assert.equal((await api('POST', 'admin/image', { studio: 'twocal', kind: 'banner', id: 'b1', dataUrl: 'data:image/png;base64,' + Buffer.from('PNGDATA').toString('base64') }, H(tok))).status, 400);
  const up = await api('POST', 'admin/image', { studio: 'twocal', kind: 'banner', id: 'b1', dataUrl: png }, H(tok));
  assert.ok(up.d.v > 0); assert.equal(up.d.settings.banners.find((x) => x.id === 'b1').v, up.d.v);
  const ph = await api('POST', 'admin/image', { studio: 'twocal', kind: 'svc', id: 'ems', n: 1, dataUrl: png }, H(tok));
  assert.deepEqual(ph.d.settings.services.find((x) => x.id === 'ems').photos, [0, ph.d.v]);
  const icn = await api('POST', 'admin/image', { studio: 'twocal', kind: 'svc', id: 'ems', n: 3, dataUrl: png }, H(tok));   // n=3: the service's icon
  assert.equal(icn.d.settings.services.find((x) => x.id === 'ems').icon, icn.d.v); assert.deepEqual(icn.d.settings.services.find((x) => x.id === 'ems').photos, [0, ph.d.v]);
  assert.equal((await api('POST', 'admin/image', { studio: 'twocal', kind: 'svc', id: 'ems', n: 4, dataUrl: png }, H(tok))).status, 400);
  assert.equal((await api('POST', 'admin/image', { studio: 'twocal', kind: 'banner', id: 'b1', dataUrl: 'data:image/svg+xml;base64,PHN2Zz4=' }, H(tok))).status, 400);
  assert.equal((await api('POST', 'admin/image', { studio: 'twocal', kind: 'banner', id: 'b1', dataUrl: png })).status, 401);
  const get = (q) => handleStudioApi(new Request(`https://w.test/api/s/image?studio=twocal&${q}`), env, ctx, {});
  const img = await get('kind=svc&id=ems&n=1');
  assert.equal(img.status, 200); assert.equal(img.headers.get('Content-Type'), 'image/png'); assert.deepEqual(Buffer.from(await img.arrayBuffer()), PNG);
  assert.equal((await get('kind=svc&id=ems&n=2')).status, 404);
  assert.equal((await get('kind=../x&id=ems&n=0')).status, 404);
  // the original + its framing, for the editor: kept with the photo, read back as JSON; a bad framing is brought into range
  await api('POST', 'admin/image', { studio: 'twocal', kind: 'banner', id: 'b1', dataUrl: png, orig: png, crop: { s: 99, x: 0.4, y: 0.5, rot: 90, enh: 1 } }, H(tok));
  const o = await (await get('kind=banner&id=b1&n=0&o=1')).json();
  assert.equal(o.dataUrl, png); assert.deepEqual(o.crop, { s: 20, x: 0.4, y: 0.5, rot: 90, enh: true });
  assert.equal((await get('kind=svc&id=ems&n=1&o=1')).status, 404);   // uploaded without an original
  // a small copy for lists: read with &t=1; without one, &t=1 gives the picture itself
  const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from('THUMB')]);
  await api('POST', 'admin/image', { studio: 'twocal', kind: 'svc', id: 'ems', n: 1, dataUrl: png, thumb: 'data:image/jpeg;base64,' + JPG.toString('base64') }, H(tok));
  assert.deepEqual(Buffer.from(await (await get('kind=svc&id=ems&n=1&t=1')).arrayBuffer()), JPG);
  await api('POST', 'admin/image', { studio: 'twocal', kind: 'svc', id: 'ems', n: 1, dataUrl: png }, H(tok));   // a new picture without one: the old small copy goes
  assert.deepEqual(Buffer.from(await (await get('kind=svc&id=ems&n=1&t=1')).arrayBuffer()), PNG);
  // framed again: only the framing is sent, the kept original stays
  await api('POST', 'admin/image', { studio: 'twocal', kind: 'banner', id: 'b1', dataUrl: png, keepOrig: true, crop: { s: 2, x: 0.5, y: 0.5, rot: 180 } }, H(tok));
  const o2 = await (await get('kind=banner&id=b1&n=0&o=1')).json();
  assert.equal(o2.dataUrl, png); assert.equal(o2.crop.rot, 180); assert.equal(o2.crop.s, 2);
});

await t('Растеж: each client by their own rhythm, the groups, what to do today, the services and their tags; admin only', async () => {
  const D = 86400000, now = Date.UTC(2026, 11, 17, 12);
  const at = (d) => now - d * D;
  const b = (phone, days, extra = {}) => ({ phone, name: phone, start_ms: at(days), status: 'booked', service: 'ems', price: 30, ...extra });
  const bookings = [
    ...[3, 7, 11, 15, 19, 23, 27, 31, 35].map((d) => b('champ', d)),            // every 4 days, 9 times
    ...[30, 34, 38, 42].map((d) => b('slip', d)),                                // every 4 days, last 30 days ago: 7.5× late → risk
    ...[9, 13, 17].map((d) => b('lateish', d)),                                  // every 4 days, last 9 days ago: 2.25× → slipping
    ...[2, 23, 44, 65].map((d) => b('monthly', d)),                              // every 3 weeks, on time
    b('once', 40), b('fresh', 5), b('gone', 200), b('gone', 220),
    b('ahead', 1), b('ahead', -3),                                               // has an hour ahead
    b('champ', 1, { status: 'canceled' }), b('fresh', 2, { status: 'noshow' }),
  ];
  const g = growthStats({ bookings, now, clients: [{ phone: 'signed', name: 'Без час' }],
    cards: [{ phone: 'monthly', status: 'active', items: JSON.stringify([{ count: 5 }]), uses: 4, valid_to: at(-40), paid: 100, activated_at: at(10) }],
    services: [{ id: 'ems', name: 'EMS', tags: ['стягане'] }] });
  const seg = (ph) => Object.entries(g.segments).find(([, v]) => v.list.some((x) => x.phone === ph))[0];
  assert.equal(seg('champ'), 'champion'); assert.equal(seg('slip'), 'risk'); assert.equal(seg('lateish'), 'slipping');
  assert.equal(seg('monthly'), 'loyal'); assert.equal(seg('once'), 'tried'); assert.equal(seg('fresh'), 'new');
  assert.equal(seg('gone'), 'lost'); assert.equal(seg('ahead'), 'new'); assert.equal(seg('signed'), 'signed');
  assert.equal(g.segments.loyal.list[0].rhythm, 21);
  assert.equal(g.pulse.clients, 9); assert.equal(g.pulse.noshow30, 1);
  assert.equal(g.pulse.revenue30, 30 * 14 + 100);                                // 14 visits in 30 days + the card paid 10 days ago
  assert.deepEqual(g.cardEnd.map((x) => x.phone), ['monthly']);                  // 1 hour left
  assert.ok(g.actions.length <= 3 && g.actions.every((a) => a.phones.length === a.count && a.offer.title));
  assert.ok(g.actions.some((a) => a.id === 'cardEnd'));
  assert.equal(g.tags['стягане'] >= 3, true);
  assert.equal(segmentOf({ visits: 0, next: 0 }, now), 'signed');
  // through the API: tags kept from the fixed list only; admin/growth needs the admin; read again, the same (kept)
  const tok = (await api('POST', 'admin/login', { studio: 'twocal', pin: '33333' })).d.token;
  const st = (await api('GET', 'admin/state?studio=twocal', null, H(tok))).d.settings;
  st.services[0].tags = ['стягане', 'измислен', 'стягане', 'сила'];
  const saved = (await api('POST', 'admin/settings', { studio: 'twocal', settings: st }, H(tok))).d.settings;
  assert.deepEqual(saved.services[0].tags, ['стягане', 'сила']);
  assert.equal((await api('GET', 'admin/growth?studio=twocal')).status, 401);
  const r = await api('GET', 'admin/growth?studio=twocal', null, H(tok));
  assert.equal(r.status, 200); assert.ok(r.d.pulse.clients > 0); assert.ok(r.d.segments.new && r.d.services.find((x) => x.id === 'ems').tags.includes('сила'));
  assert.deepEqual((await api('GET', 'admin/growth?studio=twocal', null, H(tok))).d.at, r.d.at);
});

await t('Каса: goods, a service, a card in one basket; split pay; УНП in a row; stock down; storno puts it back; a used card is not taken back; shift and day report', async () => {
  const M = { 'X-Master-Key': 'm'.repeat(20) };
  await api('POST', 'master/studio', { id: 'kasa', name: 'Каса', pin: '44444' }, M);
  const tok = (await api('POST', 'admin/login', { studio: 'kasa', pin: '44444' })).d.token;
  const all = (h) => ({ mon: h, tue: h, wed: h, thu: h, fri: h, sat: h, sun: h });
  await api('POST', 'admin/settings', { studio: 'kasa', settings: { brand: { name: 'Каса' }, guarantee: 'none', price: 30, slot: { minutes: 30 }, hours: all([['00:00', '23:30']]),
    rules: { minNoticeMin: 0, daysAhead: 30, maxPerDay: 5, maxUpcoming: 10, freeCancelHours: 24 },
    services: [{ id: 'ems', name: 'EMS тренировка', minutes: 20, price: 30 }],
    cards: [{ id: 'ems2', name: '2 EMS', items: [{ service: 'ems', count: 2 }], price: 50, cashPrice: 45, days: 30 }, { id: 'mix', name: 'Пакет', items: [{ service: 'ems', count: 4 }], price: 90 }] } }, H(tok));
  const A = (m, p, b) => api(m, p, b && { studio: 'kasa', by: 'Ани', ...b }, H(tok));
  const G = (p) => api('GET', `${p}${p.includes('?') ? '&' : '?'}studio=kasa`, null, H(tok));
  assert.equal((await api('GET', 'admin/pos?studio=kasa')).status, 401);   // admin only
  const water = (await A('POST', 'admin/pos/product', { kind: 'good', name: 'Вода 0.5', grp: 'Напитки', price: 2, barcode: '3800000000011', stock: 10, minStock: 3 })).d.id;
  const visit = (await A('POST', 'admin/pos/product', { kind: 'service', name: 'Наем на кърпа', price: 30 })).d.id;
  assert.equal((await A('POST', 'admin/pos/product', { name: 'Друга', barcode: '3800000000011' })).status, 409);   // one barcode, one product
  let st = (await G('admin/pos')).d;
  assert.equal(st.products.find((p) => p.id === water).stock, 10); assert.equal(st.shift, null);
  assert.deepEqual(st.cards.map((c) => c.id), ['ems2', 'mix']);
  assert.deepEqual(st.services, [{ id: 'ems', name: 'EMS тренировка', price: 30 }]);   // the studio's services, no second list
  assert.equal((await A('POST', 'admin/pos/shift', { action: 'open', amount: 100 })).d.shift.openCash, 100);
  // the basket: 3 waters, a towel at a discount, a card for a new client; 50 cash (given 60) + the rest by card
  const items = [{ kind: 'good', ref: water, qty: 3 }, { kind: 'service', ref: visit, price: 25 }, { kind: 'card', ref: 'ems2' }];
  assert.equal((await A('POST', 'admin/pos/sale', { items, cash: 50, card: 0 })).d.error, 'pay');      // not the total
  assert.equal((await A('POST', 'admin/pos/sale', { items, cash: 50, card: 26 })).d.error, 'who');    // a card needs its client
  const s1 = (await A('POST', 'admin/pos/sale', { items, cash: 50, card: 26, given: 60, phone: '0877 700 001', name: 'Петя' })).d.sale;
  assert.equal(s1.total, 76); assert.equal(s1.change, 10); assert.equal(s1.no, 1); assert.equal(s1.by, 'Ани');
  assert.match(s1.unp, /^XBKASA00-0001-0000001$/);
  const cardId = s1.items.find((x) => x.kind === 'card').card;
  assert.equal(db.prepare('SELECT status FROM client_cards WHERE id = ?').get(cardId).status, 'active');
  assert.equal(db.prepare("SELECT name FROM clients WHERE studio_id = 'kasa' AND phone = '+359877700001'").get().name, 'Петя');
  const s2 = (await A('POST', 'admin/pos/sale', { items: [{ kind: 'good', ref: water }], cash: 2, card: 0 })).d.sale;
  assert.equal(s2.no, 2); assert.match(s2.unp, /-0000002$/);
  st = (await G('admin/pos')).d;
  assert.equal(st.products.find((p) => p.id === water).stock, 6); assert.equal(st.sales.length, 2);
  // stock: a delivery, a stocktake, a write-off — each in the product's log
  assert.equal((await A('POST', 'admin/pos/stock', { product: water, kind: 'in', qty: 12 })).d.stock, 18);
  assert.equal((await A('POST', 'admin/pos/stock', { product: water, kind: 'count', qty: 17 })).d.stock, 17);
  assert.equal((await A('POST', 'admin/pos/stock', { product: visit, kind: 'in', qty: 1 })).status, 404);   // a service has no stock
  assert.deepEqual((await G(`admin/pos/stock-log?product=${water}`)).d.moves.map((m) => m.kind), ['count', 'in', 'sale', 'sale', 'in']);
  // storno: needs a reason; the goods back; the card ended — unless it was used already
  assert.equal((await A('POST', 'admin/pos/storno', { id: s1.id })).d.error, 'reason');
  db.prepare("INSERT INTO card_uses (booking_id, studio_id, card) VALUES ('bk-pos', 'kasa', ?)").run(cardId);
  assert.equal((await A('POST', 'admin/pos/storno', { id: s1.id, reason: 'грешка' })).d.error, 'card_used');
  db.prepare("DELETE FROM card_uses WHERE booking_id = 'bk-pos'").run();
  const so = (await A('POST', 'admin/pos/storno', { id: s1.id, reason: 'грешка' })).d.sale;
  assert.equal(so.kind, 'storno'); assert.equal(so.total, -76); assert.equal(so.no, 3); assert.equal(so.stornoOf, s1.id);
  assert.equal(db.prepare('SELECT status FROM client_cards WHERE id = ?').get(cardId).status, 'canceled');
  assert.equal((await A('POST', 'admin/pos/storno', { id: s1.id, reason: 'пак' })).status, 409);   // once
  assert.equal((await G('admin/pos')).d.products.find((p) => p.id === water).stock, 20);
  // cash out, close: what should be in the drawer against the count
  await A('POST', 'admin/pos/shift', { action: 'cash', amount: -20, note: 'куриер' });
  const cl = (await A('POST', 'admin/pos/shift', { action: 'close', amount: 80 })).d.report;
  assert.equal(cl.expectedCash, 82); assert.equal(cl.diff, -2); assert.equal(cl.total, 2); assert.equal(cl.stornos, 1);   // 100 + 50 + 2 − 50 − 20
  // the day: by payment, by item, by operator, the discount
  const rep = (await G(`admin/pos/report?from=${Date.now() - 864e5}&to=${Date.now() + 1000}`)).d;
  assert.equal(rep.count, 2); assert.equal(rep.total, 2); assert.equal(rep.cash, 2); assert.equal(rep.card, 0); assert.equal(rep.stornoSum, 76);
  assert.equal(rep.byItem.find((x) => x.name === 'Вода 0.5').qty, 1); assert.equal(rep.byOp[0].name, 'Ани'); assert.equal(rep.discount, 0);
  assert.equal(rep.sales.length, 3); assert.equal(rep.cashOut, 20); assert.equal(rep.shifts.length, 1);
  assert.equal((await G(`admin/pos/report?from=${Date.now() - 500 * 864e5}`)).status, 400);
  // a sale with no shift open opens one (counted from 0); a walk-in visit of the studio's own service
  const walk = (await A('POST', 'admin/pos/sale', { items: [{ kind: 'svc', ref: 'ems' }], cash: 0, card: 30 })).d.sale;
  assert.equal(walk.items[0].name, 'EMS тренировка');
  assert.equal((await G('admin/pos')).d.shift.openCash, 0);
  // „Персонал“: no money, no device serial; the goods out of stock; its own line, not in the turnover; storno puts it back
  const rb = (await G('admin/pos/report?from=' + (Date.now() - 864e5) + '&to=' + (Date.now() + 6e4))).d;
  const stk = () => db.prepare('SELECT stock FROM pos_products WHERE id = ?').get(water).stock;
  const st0 = stk();
  const ps = (await A('POST', 'admin/pos/sale', { items: [{ kind: 'good', ref: water, qty: 2 }], pay: 'staff', staffName: 'Ива', cash: 9, card: 9, dev: 'DT778448' })).d.sale;
  assert.equal(ps.terminal, 'staff'); assert.equal(ps.cash, 0); assert.equal(ps.card, 0); assert.equal(ps.total, 4); assert.equal(ps.name, 'Ива'); assert.ok(!ps.unp.startsWith('DT'));
  assert.equal(stk(), st0 - 2);
  let ra = (await G('admin/pos/report?from=' + (Date.now() - 864e5) + '&to=' + (Date.now() + 6e4))).d;
  assert.equal(ra.total, rb.total); assert.equal(ra.cash, rb.cash); assert.equal(ra.count, rb.count); assert.equal(ra.staff, 4); assert.equal(ra.staffCount, 1);
  assert.equal((await A('POST', 'admin/pos/storno', { id: ps.id, reason: 'грешка' })).status, 200);
  assert.equal(stk(), st0);
  ra = (await G('admin/pos/report?from=' + (Date.now() - 864e5) + '&to=' + (Date.now() + 6e4))).d;
  assert.equal(ra.staff, 0); assert.equal(ra.staffCount, 0); assert.equal(ra.total, rb.total); assert.equal(ra.stornos, rb.stornos);
  // the fiscal device: its serial in the УНП, its answer kept (once printed, it stays); a failure is marked
  const s3 = (await A('POST', 'admin/pos/sale', { items: [{ kind: 'good', ref: water }], cash: 2, card: 0, dev: 'dt778448' })).d.sale;
  assert.match(s3.unp, /^DT778448-\d{4}-\d{7}$/);
  assert.equal((await A('POST', 'admin/pos/fiscal', { id: s3.id, ok: false })).d.sale.fiscal, 'failed');
  let fz = (await A('POST', 'admin/pos/fiscal', { id: s3.id, ok: true, no: '123', at: '2026-12-20T10:00:00', fm: '02778448' })).d.sale;
  assert.equal(fz.fiscal, 'printed'); assert.deepEqual(JSON.parse(fz.fiscalNo), { n: '123', at: '2026-12-20T10:00:00', fm: '02778448' });
  fz = (await A('POST', 'admin/pos/fiscal', { id: s3.id, ok: false })).d.sale;
  assert.equal(fz.fiscal, 'printed'); assert.equal(JSON.parse(fz.fiscalNo).n, '123');
  assert.equal((await A('POST', 'admin/pos/fiscal', { id: 'nope', ok: true })).status, 404);
  assert.equal((await A('POST', 'admin/pos/sale', { items: [{ kind: 'good', ref: water }], cash: 2, card: 0, dev: 'bad' })).d.sale.unp.slice(0, 8), 'XBKASA00');
});

await t('Каса ↔ the platform: a booked hour paid at the desk (once; storno → unpaid), „Карти“ money and Stripe in the register, the client\'s page, "delete my data"', async () => {
  const tok = (await api('POST', 'admin/login', { studio: 'kasa', pin: '44444' })).d.token;
  const A = (m, p, b) => api(m, p, b && { studio: 'kasa', by: 'Ани', ...b }, H(tok));
  const G = (p) => api('GET', `${p}${p.includes('?') ? '&' : '?'}studio=kasa`, null, H(tok));
  const at = Math.max(Date.now() - 2 * 3600e3, zonedMs(zonedParts(Date.now(), 'Europe/Sofia').ymd, '00:00', 'Europe/Sofia') + 60e3);   // an hour today, already held
  const bk = { id: 'bk-held' };
  await A('POST', 'admin/book', { phone: '0877 800 001', name: 'Влади', time: `${zonedParts(Date.now() + 3 * 864e5, 'Europe/Sofia').ymd} 10:00`, service: 'ems' });   // the client, as the desk books them
  db.prepare("INSERT INTO bookings (id, studio_id, start_ms, end_ms, status, phone, name, source, created_at, changed_at) VALUES ('bk-held', 'kasa', ?, ?, 'booked', '+359877800001', 'Влади', 'admin', ?, ?)").run(at, at + 20 * 60e3, at, at);
  db.prepare("INSERT INTO booking_meta (booking_id, studio_id, service, service_name, price) VALUES ('bk-held', 'kasa', 'ems', 'EMS тренировка', 30)").run();
  let pc = (await G('admin/pos/client?phone=0877800001')).d;
  assert.equal(pc.name, 'Влади'); assert.equal(pc.hours.length, 1); assert.equal(pc.hours[0].price, 30); assert.equal(pc.hours[0].service, 'EMS тренировка');
  const sv = (await A('POST', 'admin/pos/sale', { items: [{ kind: 'visit', ref: bk.id }], cash: 30, card: 0 })).d.sale;
  assert.equal(sv.phone, '+359877800001'); assert.match(sv.items[0].name, /^EMS тренировка · \d\d\.\d\d \d\d:\d\d$/);   // the client from the hour
  assert.equal((await A('POST', 'admin/pos/sale', { items: [{ kind: 'visit', ref: bk.id }], cash: 30, card: 0 })).d.error, 'paid');   // never twice
  let bks = (await G(`admin/bookings?from=${Date.now() - 864e5}&to=${Date.now() + 864e5}`)).d.bookings;
  assert.equal(bks.find((x) => x.id === bk.id).paid, true);
  assert.equal((await G('admin/pos/client?phone=0877800001')).d.hours.length, 0);
  await A('POST', 'admin/pos/storno', { id: sv.id, reason: 'грешен клиент' });
  bks = (await G(`admin/bookings?from=${Date.now() - 864e5}&to=${Date.now() + 864e5}`)).d.bookings;
  assert.equal(bks.find((x) => x.id === bk.id).paid, undefined);                       // unpaid again
  // „Карти“: sold there (by card on the desk's terminal), a request activated in cash — both in the register
  const before = (await G(`admin/pos/report?from=${Date.now() - 864e5}&to=${Date.now() + 1000}`)).d;
  const sold = (await A('POST', 'admin/card-sell', { phone: '0877 800 001', card: 'mix', how: 'card' })).d;
  assert.equal(sold.ok, true);
  const D = { studio: 'kasa', phone: '0877 800 002', name: 'Зори', terms: true };
  const tD = (await api('POST', 'hello', D)).d.token;
  const req = (await api('POST', 'card-request', { ...D, token: tD, card: 'ems2', pay: 'cash' })).d;
  await A('POST', 'admin/card', { id: req.id, action: 'activate' });
  const after = (await G(`admin/pos/report?from=${Date.now() - 864e5}&to=${Date.now() + 1000}`)).d;
  assert.equal(round(after.card - before.card), 90); assert.equal(round(after.cash - before.cash), 45);
  assert.equal(round(after.byKind.card - before.byKind.card), 135);
  const last = after.sales[0];
  assert.equal(last.items[0].card, req.id); assert.equal(last.by, 'Ани');
  // the client's page: the cards, what was bought, what was spent
  pc = (await G('admin/pos/client?phone=0877800001')).d;
  assert.ok(pc.cards.some((c) => c.title === 'Пакет')); assert.ok(pc.sales.length >= 3); assert.equal(pc.spent, 90);
  // "delete my data": the register keeps the sale, not who it was
  await api('POST', 'forget', { ...D, token: tD });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM pos_sales WHERE studio_id = 'kasa' AND phone = '+359877800002'").get().n, 0);
  assert.ok(db.prepare("SELECT COUNT(*) AS n FROM pos_sales WHERE studio_id = 'kasa' AND phone LIKE 'deleted:%' AND name = ''").get().n >= 1);
});

await t('the desk never stands in the way: with its tables missing (a deploy before the schema), cards, the schedule, the no-show fee and "delete my data" work as before', async () => {
  const tok = (await api('POST', 'admin/login', { studio: 'kasa', pin: '44444' })).d.token;
  const A = (m, p, b) => api(m, p, b && { studio: 'kasa', ...b }, H(tok));
  const T = ['pos_sales', 'pos_paid', 'pos_shifts', 'pos_cash', 'pos_stock', 'pos_products'];
  for (const x of T) db.exec(`ALTER TABLE ${x} RENAME TO ${x}_off`);
  const warn = console.warn; console.warn = () => {};
  try {
    assert.equal((await A('POST', 'admin/card-sell', { phone: '0877 900 001', name: 'Без каса', card: 'ems2' })).d.ok, true);
    const D = { studio: 'kasa', phone: '0877 900 002', name: 'Още', terms: true };
    const tD = (await api('POST', 'hello', D)).d.token;
    const req = (await api('POST', 'card-request', { ...D, token: tD, card: 'ems2', pay: 'cash' })).d;
    assert.equal((await A('POST', 'admin/card', { id: req.id, action: 'activate' })).status, 200);
    assert.equal(db.prepare('SELECT status FROM client_cards WHERE id = ?').get(req.id).status, 'active');
    assert.equal((await api('GET', `admin/bookings?studio=kasa&from=${Date.now() - 864e5}&to=${Date.now() + 864e5 * 5}`, null, H(tok))).status, 200);
    assert.equal((await api('POST', 'forget', { ...D, token: tD })).status, 200);
  } finally {
    console.warn = warn;
    for (const x of T) db.exec(`ALTER TABLE ${x}_off RENAME TO ${x}`);
  }
});

await t('PIN turned on later: an old client without a PIN signs in the old way (a code), is offered a PIN, is never locked out; a new client needs one', async () => {
  env.RESEND_API_KEY = 're_test';
  try {
    const M = { 'X-Master-Key': 'm'.repeat(20) };
    await api('POST', 'master/studio', { id: 'pinold', name: 'Стар', pin: '55555' }, M);
    const tok = (await api('POST', 'admin/login', { studio: 'pinold', pin: '55555' })).d.token;
    const set = async (pinLogin) => api('POST', 'admin/settings', { studio: 'pinold', settings: { brand: { name: 'Стар' }, guarantee: 'none', pinLogin } }, H(tok));
    await set(false);
    const old = { studio: 'pinold', phone: '0877 600 001', name: 'Стара Клиентка', email: 'stara@example.com', terms: true };
    const t1 = (await api('POST', 'hello', old)).d.token;
    assert.ok(t1);
    await set(true);
    assert.equal((await api('POST', 'hello', { ...old, token: t1 })).d.ok, true);   // her phone stays signed in
    const h = await api('POST', 'hello', old);                                       // a new phone: the old way, a code
    assert.equal(h.d.known, true); assert.deepEqual(h.d.via, ['email']); assert.equal(h.d.noPin, true);
    assert.equal((await api('POST', 'pin-login', { phone: old.phone, pin: '1234' })).status, 401);   // a stranger's guess: no
    mails.length = 0;
    await api('POST', 'verify/start', { studio: 'pinold', email: old.email });
    const v = await api('POST', 'verify/finish', { studio: 'pinold', email: old.email, pin: mails[0].subject.match(/\d{4}/)[0] });
    assert.ok(v.d.token); assert.equal(v.d.noPin, true);                              // in, and asked to choose a PIN
    assert.equal((await api('POST', 'pin', { studio: 'pinold', phone: old.phone, token: v.d.token, pin: '4321' })).status, 200);
    assert.equal((await api('POST', 'pin-login', { phone: old.phone, pin: '4321' })).status, 200);   // from now on the PIN too
    const nu = { studio: 'pinold', phone: '0877 600 002', name: 'Нова Клиентка', email: 'nova@example.com', terms: true };
    assert.equal((await api('POST', 'hello', nu)).status, 403);                      // a new client: the PIN is asked
    assert.ok((await api('POST', 'hello', { ...nu, pin: '2468' })).d.token);
  } finally { delete env.RESEND_API_KEY; }
});

await t('the app\'s first screen (find): no list; two of name / phone / e-mail; a PIN studio asks the PIN; an Acuity-only client is found; a stranger gets nothing', async () => {
  const F = (b) => api('POST', 'find', b);
  assert.equal((await F({ name: '', phone: '0877 800 001' })).status, 400);
  // Влади is a client of „kasa“ (the desk tests): phone + name, a wrong e-mail — still him
  let f = (await F({ name: 'Влади Петров', phone: '0877 800 001', email: 'typo@example.com' })).d.found;
  assert.deepEqual(f.map((x) => x.id), ['kasa']); assert.equal(f[0].pin, false); assert.equal(f[0].phone, undefined);   // nothing but the studio
  // his phone with another name and e-mail: nobody
  assert.deepEqual((await F({ name: 'Някой Друг', phone: '0877 800 001', email: 'x@example.com' })).d.found, []);
  // a PIN studio's client with a PIN: pin true (the app asks the client's code)
  f = (await F({ name: 'Нова Клиентка', phone: '0877 600 002', email: 'nova@example.com' })).d.found;
  assert.equal(f.length, 1); assert.equal(f[0].id, 'pinold'); assert.equal(f[0].pin, true);
  // known only from Acuity (booked on the site): found by its hours there
  acuityClientMock = { list: async (email, phone) => (email === 'site@example.com' || phone === '+359888000999' ? [{ id: 1, datetime: '2026-12-30T10:00:00+0200' }] : []) };
  try {
    f = (await F({ name: 'Сайт Клиент', phone: '0888 000 999', email: 'other@example.com' })).d.found;
    assert.ok(f.some((x) => x.id === 'acu'));
    assert.deepEqual((await F({ name: 'Сайт Клиент', phone: '0888 000 998', email: 'nope@example.com' })).d.found, []);
  } finally { acuityClientMock = null; }
  // the list of studios is not part of the app any more; the page never asks for it
  assert.ok(!readFileSync(new URL('../studio.html', import.meta.url), 'utf8').includes("api('GET', 'list')"));
  assert.ok(!readFileSync(new URL('../xb-studio.html', import.meta.url), 'utf8').includes('/api/s/list'));   // nor the public page
  // the phone alone: only whether a PIN is asked next, nothing about places
  assert.deepEqual((await F({ phone: '0877 600 002' })).d, { pin: true }); assert.deepEqual((await F({ phone: '0877 800 001' })).d, { pin: false });
  // the PIN of a client of one place goes straight in; with a second place (a studio without a PIN) — the choice; the old request stays as it was
  assert.ok((await api('POST', 'pin-login', { phone: '0877 600 002', pin: '2468', many: true })).d.token);
  await api('POST', 'hello', { studio: 'kasa', phone: '0877 600 002', name: 'Нова Клиентка', terms: true });
  const two = (await api('POST', 'pin-login', { phone: '0877 600 002', pin: '2468', many: true })).d;
  assert.equal(two.token, undefined); assert.deepEqual(two.places.map((x) => [x.id, x.pin]), [['pinold', true], ['kasa', false]]);
  assert.equal((await api('POST', 'pin-login', { phone: '0877 600 002', pin: '2468' })).d.studio, 'pinold');
  assert.equal((await api('POST', 'pin-login', { phone: '0877 600 002', pin: '9999', many: true })).status, 401);
});

await t('the staff\'s code (4 digits, set by the owner): only the schedule; no code set → no staff login; a new code signs the staff out; the owner unchanged', async () => {
  const M = { 'X-Master-Key': 'm'.repeat(20) };
  await api('POST', 'master/studio', { id: 'staffy', name: 'Staffy', pin: '55555' }, M);
  assert.equal((await api('POST', 'admin/login', { studio: 'staffy', pin: '0000' })).status, 401);   // none set: nothing to enter with
  const own = (await api('POST', 'admin/login', { studio: 'staffy', pin: '55555' })).d;
  assert.equal(own.role, 'admin');
  const O = { Authorization: 'Bearer ' + own.token };
  assert.equal((await api('POST', 'admin/staff-pin', { studio: 'staffy', pin: '12' }, O)).status, 400);
  assert.equal((await api('POST', 'admin/staff-pin', { studio: 'staffy', pin: '0000' }, O)).d.staffPin, true);
  assert.equal((await api('GET', 'admin/state?studio=staffy', null, O)).d.staffPin, true);
  const sf = (await api('POST', 'admin/login', { studio: 'staffy', pin: '0000' })).d;
  assert.equal(sf.role, 'staff');
  const S = { Authorization: 'Bearer ' + sf.token };
  const st = (await api('GET', 'admin/state?studio=staffy', null, S)).d;
  assert.equal(st.role, 'staff'); assert.deepEqual(st.codes, []); assert.equal(st.stripe.pk, undefined);
  assert.equal((await api('GET', 'admin/bookings?studio=staffy', null, S)).status, 200);
  for (const [m, p, b] of [['GET', 'admin/pos'], ['GET', 'admin/clients'], ['GET', 'admin/growth'], ['GET', 'admin/usage'], ['POST', 'admin/settings', { settings: {} }], ['POST', 'admin/pos/sale', { items: [] }],
    ['POST', 'admin/staff-pin', { pin: '1111' }], ['POST', 'admin/pin', { pin: '0000', newPin: '11111' }], ['POST', 'admin/charge', { id: 'x' }], ['POST', 'admin/booking', { id: 'x', action: 'charge' }]]) {
    assert.equal((await api(m, p + (m === 'GET' ? '?studio=staffy' : ''), m === 'GET' ? null : { studio: 'staffy', ...b }, S)).status, 403, p);
  }
  assert.equal((await api('POST', 'admin/booking', { studio: 'staffy', id: 'nope', action: 'noshow' }, S)).status, 404);   // allowed, the hour is not there
  assert.equal((await api('GET', 'admin/state?studio=staffy', null, O)).status, 200);   // the owner, unchanged
  await api('POST', 'admin/staff-pin', { studio: 'staffy', pin: '4321' }, O);   // a new code: the staff out
  assert.equal((await api('GET', 'admin/bookings?studio=staffy', null, S)).status, 401);
  assert.equal((await api('POST', 'admin/login', { studio: 'staffy', pin: '0000' })).status, 401);
  assert.equal((await api('POST', 'admin/login', { studio: 'staffy', pin: '4321' })).d.role, 'staff');
  assert.equal((await api('GET', 'admin/state?studio=staffy', null, O)).status, 200);
  assert.equal((await api('POST', 'admin/stripe', { studio: 'staffy', publishableKey: '', secretKey: '' }, O)).status, 200);   // Stripe off: the staff's code stays
  assert.equal((await api('POST', 'admin/login', { studio: 'staffy', pin: '4321' })).d.role, 'staff');
});

await t('an hour deleted in Google Calendar: gone here too, quietly; not within the first minute (its „Отмяна“), not when the calendar only stops answering', async () => {
  const before = globalThis.fetch;
  const q = [], calls = [];
  let items = [], status = 200;
  Object.assign(env, { PLAN_QUEUE: { send: async (m, o) => { q.push([m, o]); } }, STUDIO_LANDING_HOSTS: 'xbody.online' });
  let watch = null, n = 0;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (!url.startsWith('https://www.googleapis.com/calendar/')) return before(input, init);
    calls.push(`${init.method || 'GET'} ${url}`);
    const ok = (o) => new Response(JSON.stringify(o), { status: 200 });
    if (url.endsWith('/watch')) { watch = JSON.parse(init.body); return ok({ expiration: String(Date.now() + 30 * 864e5) }); }
    if (init.method === 'POST') return ok({ id: `g${++n}` });
    if (init.method === 'DELETE') return new Response(null, { status: 204 });
    return status === 200 ? ok({ items: url.includes('showDeleted=true') ? items : [] }) : new Response('{}', { status });
  };
  try {
    await api('POST', 'master/studio', { id: 'gdel', name: 'Г', pin: '66666' }, { 'X-Master-Key': 'm'.repeat(20) });
    const tok = (await api('POST', 'admin/login', { studio: 'gdel', pin: '66666' })).d.token;
    await api('POST', 'admin/settings', { studio: 'gdel', settings: { brand: { name: 'Г' }, viber: true, guarantee: 'none', price: 20, slot: { minutes: 30, buffer: 0 },
      hours: { [wd]: [['09:00', '18:00']] }, rules: { minNoticeMin: 60, daysAhead: 30, maxPerDay: 5, maxUpcoming: 9 }, google: { calendarId: 'g@x' } } }, H(tok));
    await api('POST', 'admin/code', { studio: 'gdel', code: 'PACK', usesLeft: 5 }, H(tok));
    const r = await api('POST', 'book', { studio: 'gdel', name: 'Ана', phone: '0888770011', terms: true, code: 'PACK', times: [`${day} 09:00`, `${day} 10:00`, `${day} 11:00`] });
    assert.equal(r.d.booked.length, 3);
    const st = (i) => db.prepare('SELECT status, gcal_event FROM bookings WHERE id = ?').get(r.d.booked[i].id);
    const uses = () => db.prepare("SELECT uses_left FROM codes WHERE studio_id = 'gdel' AND code = 'PACK'").get().uses_left;
    const out = (i) => [...store.keys()].filter((k) => k.startsWith('xbody:out:') && k.includes(`:s${r.d.booked[i].id}:`)).map((k) => k.split(':').pop());
    assert.equal(uses(), 2);
    assert.ok(out(0).includes('eve') || out(0).includes('soon'));
    // the subscription: asked once, when the free hours are read
    await api('GET', `availability?studio=gdel&month=${day.slice(0, 7)}`);
    assert.equal(watch.address, 'https://xbody.online/api/s/google-hook');
    assert.ok(watch.token.length <= 256);
    const reads = calls.length;
    await api('GET', `availability?studio=gdel&month=${day.slice(0, 7)}`);
    assert.equal(calls.length, reads, 'no second request');
    // Google's call: a wrong secret and the first "sync" do nothing; two changes in a row = one look
    q.length = 0;
    const hook = (token, state = 'exists') => api('POST', 'google-hook', null, { 'X-Goog-Channel-Token': token, 'X-Goog-Resource-State': state });
    await hook(`gdel|${'0'.repeat(32)}|g@x`); await hook(watch.token, 'sync'); await hook('');
    assert.equal(q.length, 0);
    await hook(watch.token); await hook(watch.token);
    assert.equal(q.length, 1); assert.ok(q[0][1].delaySeconds >= 60);
    const msg = q[0][0];
    // just deleted: waits (and looks again); after a minute: gone, quietly, its code use back
    items = [{ id: st(0).gcal_event, status: 'cancelled', updated: new Date().toISOString() }];
    q.length = 0;
    await studioGoogle(env, msg);
    assert.equal(st(0).status, 'booked'); assert.equal(q.length, 1);
    items[0].updated = new Date(Date.now() - 90e3).toISOString();
    assert.equal(await studioGoogle(env, q[0][0]), 'deleted 1');
    assert.equal(st(0).status, 'canceled'); assert.equal(uses(), 3);
    assert.ok(!out(0).some((k) => ['eve', 'soon', 'canceled'].includes(k)), 'no reminder, no message: ' + out(0));
    assert.equal(st(1).status, 'booked');
    await studioGoogle(env, msg);
    assert.equal(uses(), 3, 'once');
    // a missed call: the next read of the busy times brings it along (no extra request)
    items.push({ id: st(1).gcal_event, status: 'cancelled', updated: new Date(Date.now() - 90e3).toISOString() });
    await api('GET', 'admin/state?studio=gdel', null, H(tok));
    assert.equal(st(1).status, 'canceled');
    // an unshared calendar (404) deletes nothing
    status = 404;
    assert.match((await api('GET', 'admin/state?studio=gdel', null, H(tok))).d.google.calendarError, /404/);
    assert.equal(st(2).status, 'booked');
    status = 200;
    // „Изтрий“ in the admin: also an hour that has passed or a no-show; the client is not told
    const id = r.d.booked[2].id;
    db.prepare("UPDATE bookings SET status = 'noshow', start_ms = ?, end_ms = ? WHERE id = ?").run(Date.now() - 3 * 3600e3, Date.now() - 2 * 3600e3, id);
    assert.equal((await api('POST', 'admin/booking', { studio: 'gdel', id, action: 'delete' }, H(tok))).status, 200);
    assert.equal(st(2).status, 'canceled'); assert.equal(uses(), 5);
    assert.ok(!out(2).includes('canceled'));
    assert.equal((await api('POST', 'admin/booking', { studio: 'gdel', id, action: 'delete' }, H(tok))).status, 400);
  } finally { globalThis.fetch = before; delete env.PLAN_QUEUE; delete env.STUDIO_LANDING_HOSTS; }
});

await t('the admin stays signed in (keep): 90 days, prolonged; „Изход“ ends it; a new code signs the other devices out; its own manifest', async () => {
  const A = (await api('POST', 'admin/login', { studio: 'gdel', pin: '66666', keep: true })).d;
  const B = (await api('POST', 'admin/login', { studio: 'gdel', pin: '66666', keep: true })).d;
  assert.ok(A.expires > Date.now() + 89 * 864e5);
  db.prepare("UPDATE admin_sessions SET expires_ms = ? WHERE studio_id = 'gdel'").run(Date.now() + 20 * 864e5);
  assert.equal((await api('GET', 'admin/state?studio=gdel', null, H(A.token))).status, 200);
  assert.ok(db.prepare("SELECT MAX(expires_ms) AS m FROM admin_sessions WHERE studio_id = 'gdel'").get().m > Date.now() + 89 * 864e5);
  assert.equal((await api('POST', 'admin/pin', { studio: 'gdel', pin: '66666', newPin: '77777' }, H(A.token))).status, 200);
  assert.equal((await api('GET', 'admin/state?studio=gdel', null, H(B.token))).status, 401);
  assert.equal((await api('GET', 'admin/state?studio=gdel', null, H(A.token))).status, 200);
  await api('POST', 'admin/logout', { studio: 'gdel' }, H(A.token));
  assert.equal((await api('GET', 'admin/state?studio=gdel', null, H(A.token))).status, 401);
  const m = await (await handleStudioSite(new Request('https://gdel.xbody.online/admin.webmanifest'), { ...env, STUDIO_ROOT_DOMAIN: 'biocode-bg.com,xbody.online' })).json();
  assert.equal(m.start_url, '/admin'); assert.equal(m.name, 'Админ · Г');
});

console.log(`\n${passed} проверки минаха`);
