// „Моето меню“ (studio-platform/menu.js + studio-menu.js): правила, меню по персони, пътят клиент ↔ специалист, изтриване.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { formal, normalizeIntake, makeMenu, menuApplies, menuUserData, MENU_APPLIES, MENU_COND, MENU_INTOL } from '../studio-platform/menu.js';
import { normalizeSettings, publicSettings } from '../studio-platform/settings.js';
import { handleStudioApi } from '../studio-platform/index.js';

let n = 0;
const t = async (name, f) => { await f(); n++; console.log('✓', name); };
const Y = new Date().getUTCFullYear();
const base = { sex: 'F', by: Y - 30, h: 168, w: 68, goal: 'loss', move: 'mid', sport: '1', meals: '4', breakfast: true, diet: 'omni' };
const client = readFileSync(new URL('../studio-menu.js', import.meta.url), 'utf8');

await t('the same rules on the phone and on the server; each code is known to both', () => {
  const lit = /const APPLIES = (\{[\s\S]*?\n  \});/.exec(client)[1];
  assert.deepEqual(new Function('return ' + lit)(), MENU_APPLIES);
  for (const k of [...MENU_COND, ...MENU_INTOL]) assert.ok(client.includes(`['${k}', '`), k);
});
await t('nothing that cannot be true is kept (sex, age, BMI, diet)', () => {
  const a = (x) => normalizeIntake({ ...base, ...x });
  assert.deepEqual(a({ sex: 'M', cond: ['pregnancy', 'menopause', 'pcos', 'bp'] }).a.cond, ['bp']);
  assert.deepEqual(a({ by: Y - 60, cond: ['pregnancy', 'menopause'] }).a.cond, ['menopause']);
  assert.deepEqual(a({ cond: ['menopause'] }).a.cond, []);
  assert.deepEqual(a({ diet: 'vegan', intol: ['lactose', 'eggs', 'fish', 'nuts'] }).a.intol, ['nuts']);
  assert.equal(a({ w: 50, h: 172 }).error, 'goal');
  assert.equal(a({ by: Y - 16 }).error, 'adult');
  assert.equal(a({ breakfast: undefined }).error, 'breakfast');
  assert.equal(a({ tw: 45 }).a.tw, 0);   // below a healthy weight: not kept
  assert.equal(a({ tw: 62 }).a.tw, 62);
  assert.ok(!/[<>]/.test(a({ avoid: '<b>гъби</b>' }).a.avoid));
  assert.equal(menuApplies('loss', { h: 170, w: 90 }), true);
});

const P = {
  'мъж 30': { sex: 'M', h: 180, w: 86 }, 'жена 30': {}, 'жена 60': { by: Y - 60, w: 78, cond: ['menopause', 'bp', 'diabetes'], meds: 'метформин' },
  'веган': { diet: 'vegan', goal: 'keep', intol: ['nuts'], w: 60 }, 'ИТМ < 18,5': { w: 50, h: 172, goal: 'health' },
  'целиакия, без мляко': { goal: 'keep', cond: ['celiac'], intol: ['lactose'], avoid: 'гъби' }, 'вегетарианец без яйца': { sex: 'M', w: 74, h: 178, diet: 'vegetarian', intol: ['eggs'], goal: 'muscle', sport: '5' },
};
const BAN = {
  vegan: /пиле|пуеш|говежд|свинск|риба|сьомга|пъстърва|скумрия|хек|яйц|сирене|извара|кефир|кисело мляко|^мляко|скир|мед$|суроватка/i, vegetarian: /пиле|пуеш|говежд|свинск|риба|сьомга|пъстърва|скумрия|хек|скарид|сардин/i,
  nuts: /бадем|орех|лешник|кашу|шамфъст|^ядки/i, celiac: /пълнозърнест хляб|ръжен|булгур|кус-кус|^паста$|^хляб/i, lactose: /^мляко$|кефир|^извара|^кисело мляко$/i, eggs: /яйц/i, 'гъби': /гъб|еринги/i,
};
for (const [who, x] of Object.entries(P)) {
  await t(`menu: ${who}`, () => {
    const { a, error } = normalizeIntake({ ...base, ...x });
    assert.equal(error, undefined);
    const m = makeMenu(a);
    assert.equal(m.days.length, 7);
    assert.ok(m.kcal >= (a.sex === 'M' ? 1500 : 1200) && m.kcal >= m.lo && m.kcal <= m.hi);
    for (const d of m.days) {
      const k = d.reduce((s, y) => s + y.k, 0);
      assert.ok(Math.abs(k - m.kcal) / m.kcal < 0.1, `${k} / ${m.kcal}`);
      for (const meal of d) for (const y of [meal, ...meal.alt]) {
        assert.ok(y.n && y.d.length && y.k > 0 && y.r && y.r.length, y.n);
        for (const l of y.d) for (const b of [a.diet, ...a.intol, ...a.cond, a.avoid]) if (BAN[b]) assert.ok(!BAN[b].test(l.replace(/\s+\d+\s*g.*$/, '')), `${b}: ${l}`);
      }
    }
    assert.ok(Buffer.byteLength(JSON.stringify(m)) < 200000);
  });
}
await t('no menu with pregnancy, kidney disease, an eating disorder; the calories stay in the safe range', () => {
  for (const c of ['pregnancy', 'kidney', 'eating']) assert.throws(() => makeMenu(normalizeIntake({ ...base, cond: [c] }).a), /stop/);
  const a = normalizeIntake(base).a;
  const lo = makeMenu(a, { kcal: 1200 });
  assert.equal(lo.kcal, lo.lo); assert.ok(lo.lo >= 1200);
  assert.notEqual(makeMenu(a, { w: 82 }).auto, makeMenu(a).auto);   // another weight makes its own calories
  assert.equal(menuUserData(a, { exclude: 'скумрия' }).dietDislike, 'скумрия');
  assert.ok(!JSON.stringify(makeMenu(a, { exclude: 'сьомга' }).days).match(/сьомга/i));
});
await t('the recipes speak in „Вие“; what is not an order stays', () => {
  assert.equal(formal('Нарежи лука и го задуши. Внимавай да не загориш.'), 'Нарежете лука и го задушете. Внимавайте да не загорите.');
  assert.equal(formal('Остави да се разтопи, докато ври — той е най-вкусен с картофи и чай.'), 'Оставете да се разтопи, докато ври — той е най-вкусен с картофи и чай.');
  const { recipes } = JSON.parse(readFileSync(new URL('../data/engine/recipes.json', import.meta.url), 'utf8'));
  for (const r of Object.values(recipes)) for (const x of r.steps) {
    const w = /^[А-Яа-я]+/.exec(formal(x));
    if (w) assert.ok(!/(й|[^аеиоуъюя]и)$/.test(w[0]), `a verb that „formal“ does not know: ${w[0]} (${x})`);
  }
});
await t('settings: off unless turned on; the scales never go to the clients', () => {
  assert.equal(normalizeSettings({}).menu, 'off'); assert.equal(normalizeSettings({ menu: 'zzz' }).menu, 'off');
  const s = normalizeSettings({ menu: 'first', scales: ['xbody', 'ergoline', 'x', 'xbody'] });
  assert.deepEqual(s.scales, ['xbody', 'ergoline']);
  const pub = publicSettings(s, 1, false);
  assert.equal(pub.menu, 'first'); assert.equal(pub.scales, undefined);
});

/* the whole way, on the real API in memory */
const db = new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('../studio-platform/schema.sql', import.meta.url), 'utf8'));
const stmt = (sql, args = []) => ({ bind: (...a) => stmt(sql, a), first: async () => db.prepare(sql).get(...args) ?? null,
  all: async () => ({ results: db.prepare(sql).all(...args) }), run: async () => ({ meta: { changes: db.prepare(sql).run(...args).changes } }) });
const kv = new Map();
const env = { STUDIO_DB: { prepare: (s) => stmt(s), batch: async (l) => { for (const s of l) await s.run(); } },
  page_content: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => kv.set(k, v), delete: async (k) => kv.delete(k) }, STUDIO_MASTER_KEY: 'm'.repeat(20) };
const day = 864e5, asked = [];
const cards = { xbody: [{ t: Date.now() - 40 * day, w: 70.2, fat: 31 }], ergoline: [{ t: Date.now() - day, w: 66.4, fat: 29.5 }, { t: Date.now() - 2 * day, w: 99, del: 1 }] };
globalThis.fetch = async (u, o) => {
  u = String(u);
  if (u.endsWith('/v1/card/find')) { const b = JSON.parse(o.body); asked.push(b); return cards[b.studio] ? Response.json({ ok: true, url: `https://license.biocode-bg.com/c/${b.studio}` }) : Response.json({}, { status: 404 }); }
  const h = /\/v1\/history\/(\w+)$/.exec(u);
  return h ? Response.json({ ok: true, body: cards[h[1]] }) : new Response('{}', { status: 404 });
};
const api = async (method, path, body, headers = {}) => {
  const r = await handleStudioApi(new Request('https://w/api/s/' + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: method === 'GET' ? undefined : JSON.stringify(body) }), env, { waitUntil: (p) => p });
  return { status: r.status, d: await r.json() };
};
await api('POST', 'master/studio', { id: 'food', name: 'Център', pin: '12345' }, { 'X-Master-Key': 'm'.repeat(20) });
const tok = (await api('POST', 'admin/login', { studio: 'food', pin: '12345' })).d.token;
const A = { Authorization: 'Bearer ' + tok };
const S = (x) => api('POST', 'admin/settings', { studio: 'food', settings: x }, A);
const hello = (phone, name) => api('POST', 'hello', { studio: 'food', phone, name, terms: true, pin: '4321' });
const phone = '+359888111222';

await t('off: no endpoint answers', async () => {
  const c = (await hello('+359888999000', 'Проба Първа')).d;
  assert.equal('menuAt' in (await api('POST', 'mine', { studio: 'food', phone: '+359888999000', token: c.token })).d, false);
  assert.equal((await api('POST', 'menu', { studio: 'food', phone: '+359888999000', token: c.token })).status, 404);
  assert.equal((await api('GET', 'admin/menus?studio=food', null, A)).status, 404);
});
await t('client → answers (with consent) → the specialist makes it from the newest scale → approves → the client sees it', async () => {
  await S({ menu: 'first', pinLogin: true, xems: 'xbody', scales: ['ergoline', 'third-one'] });
  const me = { studio: 'food', phone, token: (await hello(phone, 'Мария Иванова')).d.token };
  assert.equal((await api('POST', 'menu', { ...me, token: 'x' })).status, 401);
  assert.deepEqual((await api('POST', 'menu', me)).d, { at: 0 });
  assert.equal((await api('POST', 'menu/intake', { ...me, a: base })).status, 403);   // no consent
  assert.equal((await api('POST', 'menu/intake', { ...me, a: { ...base, goal: '' }, consent: true })).d.error, 'goal');
  assert.equal((await api('POST', 'menu/intake', { ...me, a: base, consent: true })).status, 200);
  const l = (await api('GET', 'admin/menus?studio=food', null, A)).d.menus;
  assert.equal(l.length, 1); assert.equal(l[0].name, 'Мария Иванова'); assert.equal(l[0].menuAt, 0);
  const q = (sub, b = {}) => api('POST', 'admin/' + sub, { studio: 'food', phone, ...b }, A);
  assert.equal((await q('menu-send')).status, 400);   // nothing made yet
  let m = (await q('menu-make', { scale: true })).d;
  assert.deepEqual([...new Set(asked.map((x) => x.studio))].sort(), ['ergoline', 'third-one', 'xbody']);
  assert.ok(asked.every((x) => !JSON.stringify(x).includes('888111222')));   // only hashes leave
  assert.equal(m.opts.w, 66.4); assert.equal(m.scale.length, 2);
  assert.equal((await api('POST', 'menu', me)).d.menu, undefined);   // a draft is not shown to the client
  const was = m.draft.days[0][1];
  m = (await q('menu-swap', { day: 0, i: 1, alt: 0 })).d;
  assert.equal(m.draft.days[0][1].n, was.alt[0].n); assert.equal(m.draft.days[0][1].alt[0].n, was.n); assert.equal(m.draft.days[0][1].s, was.s);
  m = (await q('menu-make', { kcal: 1700, exclude: 'скумрия' })).d;
  assert.equal(m.draft.kcal, 1700); assert.ok(!/скумрия/i.test(JSON.stringify(m.draft.days)));
  const a1 = JSON.stringify(m.draft.days);
  m = (await q('menu-make', { other: true })).d;
  assert.equal(m.draft.kcal, 1700); assert.notEqual(JSON.stringify(m.draft.days), a1);
  const s = await q('menu-send', { note: 'Повече вода.' });
  assert.equal(s.status, 200);
  const c = (await api('POST', 'menu', me)).d;
  assert.equal(c.menu.kcal, 1700); assert.equal(c.menu.note, 'Повече вода.'); assert.equal(c.menu.days.length, 7); assert.equal(c.menu.body.length, 2); assert.equal(c.menu.body[0].by, undefined);
  assert.equal((await api('POST', 'mine', me)).d.menuAt, c.menuAt);   // rides with the hours
  const again = (await api('POST', 'menu', { ...me, v: c.menuAt })).d;
  assert.equal(again.same, true); assert.equal(again.menu, undefined);   // not sent twice
  assert.ok((await api('GET', 'admin/menus?studio=food', null, A)).d.menus[0].seenAt > 0);
  await new Promise((r) => setTimeout(r, 5));
  await api('POST', 'menu/intake', { ...me, a: { ...base, cond: ['bp'] }, consent: true });
  assert.equal((await q('menu-send')).d.error, 'changed');   // new answers: made again first
  await api('POST', 'menu/intake', { ...me, a: { ...base, cond: ['pregnancy'] }, consent: true });
  assert.equal((await q('menu-make')).d.error, 'stop');
  assert.equal((await api('POST', 'forget', me)).status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM menus').get().n, 0);
});
await t('the staff code does not see the menus', async () => {
  await api('POST', 'admin/staff-pin', { studio: 'food', pin: '7777' }, A);
  const st = (await api('POST', 'admin/login', { studio: 'food', pin: '7777', staff: true })).d;
  if (st.token) assert.equal((await api('GET', 'admin/menus?studio=food', null, { Authorization: 'Bearer ' + st.token })).status, 403);
  else assert.fail('no staff login: ' + JSON.stringify(st));
});
console.log(`\nМоето меню: ${n} проверки`);
