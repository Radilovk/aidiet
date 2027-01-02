// „Моето меню“ (studio-platform/menu.js + studio-menu.js): правила, меню по персони, пътят клиент ↔ специалист, изтриване.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { readAvoid, portion, dishesFor, formal, normalizeIntake, makeMenu, menuApplies, menuUserData, menuKcal, MENU_APPLIES, MENU_COND, MENU_INTOL } from '../studio-platform/menu.js';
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
await t('what is not eaten is nowhere: the dish, its name, the steps of the recipe, the other dishes, the editor', () => {
  const all = (x, o = {}) => { const a = normalizeIntake({ ...base, ...x }).a, d = makeMenu(a, o); return [...d.days.flat().flatMap((m) => [m, ...m.alt]), ...(o.fast ? [] : dishesFor(a, o, d, 0, 1))]; };
  const says = (m) => [m.n, ...m.d, ...(m.r || []), m.tip || ''].join('\n').replace(/\u00a0/g, ' ').replace(/овесени ядки|индийско орехче/gi, '');
  const no = [[{ intol: ['lactose'] }, /кисело мляко|прясно мляко|сметана|кефир/i], [{ intol: ['eggs'] }, /яйц|яйч/i], [{ intol: ['soy'] }, /соев|соя|тофу/i], [{ intol: ['fish'] }, /(^|[^а-я])риб[аен]|сьомг/i], [{ intol: ['nuts'] }, /(^|[^а-я])(орех|бадем|кашу|лешн|фъстъ|ядки)/i],
    [{ cond: ['celiac'] }, /брашно|булгур|кус-кус|соев сос|хляб/i], [{ avoid: 'алергия към домати' }, /домат/i], [{ avoid: 'бобови' }, /леща|нахут|хумус|(^|[^а-я])боб(?![а-я])/i], [{ avoid: 'Не ям месо' }, /пиле|пуеш|говеж|телеш|свинск/i], [{ avoid: 'червено месо, лук' }, /говеж|телеш|свинск|(^|[^а-я])лук/i],
    [{ avoid: 'млечни и гъби' }, /кисело мляко|(^|[^а-я])гъб/i]];
  for (const [x, re] of no) { const bad = all(x).filter((m) => re.test(says(m))); assert.deepEqual(bad.map((m) => m.n), [], JSON.stringify(x)); }
  for (const x of [{ intol: ['lactose'] }, { intol: ['nuts'] }, { avoid: 'домати, гъби' }, { diet: 'vegan' }]) { const w = makeMenu(normalizeIntake({ ...base, ...x }).a).days; assert.ok(w.flat().every((m) => m.alt.length >= 1), 'no other choice: ' + JSON.stringify(x)); for (const y of w) assert.equal(new Set(y.map((m) => m.n)).size, y.length); }
  const brown = all({}, { exclude: 'Ориз (кафяв)' }).flatMap((m) => m.d); assert.ok(!brown.some((l) => l.startsWith('Ориз (кафяв)'))); assert.ok(brown.some((l) => /^Ориз \d/.test(l)));   // a tapped product: exactly that one
  assert.deepEqual(readAvoid('пържено, черен дроб, гъби').unread, ['пържено']); assert.deepEqual(readAvoid('няма').unread, []);
});
await t('the day has the meals that were asked for; the calories and the goal follow the weight that is used', () => {
  const n = (x, o) => { const d = makeMenu(normalizeIntake({ ...base, ...x }).a, o); return d.days[0].length; };
  for (const k of ['3', '4', '5']) assert.equal(n({ meals: k }), Number(k));
  for (const k of ['3', '4']) assert.equal(n({ meals: k, breakfast: false, move: 'low', sport: '0', w: 62 }), Number(k));
  assert.equal(makeMenu(normalizeIntake({ ...base, meals: '3', breakfast: false }).a).breakfast, true);   // the engine's portion ceiling: said to the specialist and to the client
  assert.equal(normalizeIntake({ ...base, meals: '5', breakfast: false }).a.meals, '4');
  const a = normalizeIntake({ ...base, tw: 62 }).a, at = (w, o = {}) => makeMenu(a, { w, ...o });
  assert.equal(at(61).goal, 'keep'); assert.equal(at(50).goal, 'health'); assert.equal(at(68).goal, undefined);
  assert.ok(at(50).kcal >= at(68).kcal - 200); const l = at(80, { level: 'less' }); assert.ok(l.kcal < l.auto && l.kcal >= l.lo); assert.ok(at(80, { level: 'more' }).kcal > l.auto);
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
  assert.equal(pub.menuName, ''); assert.equal(publicSettings(normalizeSettings({ menuName: ' Menu Lab ' }), 1, false).menuName, 'Menu Lab');
  assert.equal(pub.menu, 'first'); assert.equal(pub.scales, undefined);
});

/* the whole way, on the real API in memory */
const db = new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('../studio-platform/schema.sql', import.meta.url), 'utf8'));
const stmt = (sql, args = []) => ({ bind: (...a) => stmt(sql, a), first: async () => db.prepare(sql).get(...args) ?? null,
  all: async () => ({ results: db.prepare(sql).all(...args) }), run: async () => ({ meta: { changes: db.prepare(sql).run(...args).changes } }) });
const kv = new Map();
const env = { STUDIO_DB: { prepare: (s) => stmt(s), batch: async (l) => { for (const s of l) await s.run(); } },
  page_content: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => kv.set(k, v), delete: async (k) => kv.delete(k) }, STUDIO_MASTER_KEY: 'm'.repeat(20), STUDIO_SECRET_KEY: 's'.repeat(44) };
new Function('window', readFileSync(new URL('../studio-food-art.js', import.meta.url), 'utf8'))(globalThis);
await t('each product of a menu has its picture, each dish its plate', () => {
  const none = new Set();
  for (const x of Object.values(P)) for (const m of makeMenu(normalizeIntake({ ...base, ...x }).a).days.flat()) for (const y of [m, ...m.alt]) {
    const l = y.d.map((z) => /^(.*?)\s+(\d+)g/.exec(z) || [0, z, 0]);
    for (const z of l) if (globalThis.FoodArt.kind(z[1]) === 'food') none.add(z[1]);
    assert.ok(!/undefined|NaN/.test(globalThis.FoodArt.plate(l.map((z) => [z[1], Number(z[2])]))), y.n);
  }
  assert.deepEqual([...none], []);
});
const day = 864e5, asked = [];
const cards = { xbody: [{ t: Date.now() - 40 * day, w: 70.2, fat: 31 }], ergoline: [{ t: Date.now() - day, w: 66.4, fat: 29.5 }, { t: Date.now() - 2 * day, w: 99, del: 1 }] };
globalThis.fetch = async (u, o) => {
  u = String(u);
  if (u.endsWith('/v1/card/find')) { const b = JSON.parse(o.body); asked.push(b); return cards[b.studio] ? Response.json({ ok: true, url: `https://license.biocode-bg.com/c/${b.studio}` }) : Response.json({}, { status: 404 }); }
  const h = /\/v1\/history\/(\w+)$/.exec(u);
  return h ? Response.json({ ok: true, body: cards[h[1]] }) : new Response('{}', { status: 404 });
};
const AI = { fn: null };   // the worker's hook to Gemini
const api = async (method, path, body, headers = {}) => {
  const r = await handleStudioApi(new Request('https://w/api/s/' + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: method === 'GET' ? undefined : JSON.stringify(body) }), env, { waitUntil: (p) => p }, { ai: (...a) => AI.fn(...a) });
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
  db.prepare('UPDATE menus SET seen_at = 0').run(); await api('POST', 'menu', { ...me, v: c.menuAt, open: false }); assert.equal((await api('GET', 'admin/menus?studio=food', null, A)).d.menus[0].seenAt, 0);   // fetched, not opened
  const again = (await api('POST', 'menu', { ...me, v: c.menuAt })).d;
  assert.equal(again.same, true); assert.equal(again.menu, undefined);   // not sent twice
  assert.ok((await api('GET', 'admin/menus?studio=food', null, A)).d.menus[0].seenAt > 0);
  await new Promise((r) => setTimeout(r, 5));
  await api('POST', 'menu/intake', { ...me, a: { ...base, cond: ['bp'] }, consent: true });
  assert.equal((await q('menu-send')).d.error, 'changed');   // new answers: made again first
  const re = (await api('GET', 'admin/menu?studio=food&phone=' + encodeURIComponent(phone), null, A)).d;   // opening it is enough: made by itself, what the specialist took out stays out
  assert.ok(re.draftAt > re.at); assert.notEqual(re.draft.kcal, 1700); assert.equal(re.opts.exclude, 'скумрия'); assert.ok(!/скумрия/i.test(JSON.stringify(re.draft.days)));
  const re2 = (await api('GET', 'admin/menu?studio=food&phone=' + encodeURIComponent(phone), null, A)).d; assert.equal(re2.draftAt, re.draftAt);   // opened again: the same one
  assert.equal((await api('POST', 'menu', me)).d.menu.kcal, 1700);   // the client keeps the approved one
  // the scale says something new after the menu was made: made again by it, waits for the approval
  cards.ergoline.push({ t: Date.now() + 1000, w: 63.2 }); db.prepare("UPDATE menus SET draft_at = draft_at - 90000000, intake_at = intake_at - 90000000, opts = json_remove(opts, '$.looked')").run();
  const nw = (await api('GET', 'admin/menu?studio=food&phone=' + encodeURIComponent(phone), null, A)).d; assert.equal(nw.scale.at(-1).w, 63.2); assert.equal(nw.opts.w, 63.2); assert.deepEqual(nw.opts.w0.w, 66.4); assert.notEqual(nw.draft.kcal, re.draft.kcal); assert.equal((await api('POST', 'menu', me)).d.menu.kcal, 1700); assert.equal(nw.note, 'Повече вода.');
  const calls = asked.length; await api('GET', 'admin/menu?studio=food&phone=' + encodeURIComponent(phone), null, A); assert.equal(asked.length, calls);   // not asked at each opening
  cards.ergoline.pop();
  // a new intolerance: the menu the client has is taken back at once
  const tk = (await api('POST', 'menu/intake', { ...me, a: { ...base, cond: ['bp'], intol: ['nuts'] }, consent: true })).d; assert.equal(tk.menuAt, 0);
  assert.equal((await api('POST', 'menu', me)).d.menu, undefined); assert.equal((await api('POST', 'mine', me)).d.menuAt, 0);
  await api('POST', 'menu/intake', { ...me, a: { ...base, cond: ['pregnancy'] }, consent: true });
  assert.equal((await q('menu-make')).d.error, 'stop');
  assert.equal((await api('POST', 'menu', me)).d.menu, undefined);   // „see a doctor“ and a menu are never together
  assert.equal((await api('POST', 'forget', me)).status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM menus').get().n, 0);
});
await t('the staff code does not see the menus', async () => {
  await api('POST', 'admin/staff-pin', { studio: 'food', pin: '7777' }, A);
  const st = (await api('POST', 'admin/login', { studio: 'food', pin: '7777', staff: true })).d;
  if (st.token) assert.equal((await api('GET', 'admin/menus?studio=food', null, { Authorization: 'Bearer ' + st.token })).status, 403);
  else assert.fail('no staff login: ' + JSON.stringify(st));
});
await t('the editor: a portion changes the grams and the calories and goes back exactly; other dishes keep the restrictions', () => {
  const a = normalizeIntake({ ...base, diet: 'vegan', intol: ['gluten', 'nuts'] }).a, d = makeMenu(a), m = d.days[0][1];
  const { s, alt, ...x } = m, up = portion(x, 120), back = portion(up, 100);
  assert.ok(up.k > x.k * 1.1 && up.k < x.k * 1.3); assert.notDeepEqual(up.d, x.d); assert.deepEqual(back, x);
  assert.equal(portion(x, 999).p, 150); assert.equal(portion(x, 1).p, 50); assert.deepEqual(portion(portion(x, 130), 120), up);
  const egg = portion({ n: 'x', d: ['Яйца 120g — 2 яйца'], k: 180, m: [15, 1, 12] }, 140); assert.match(egg.d[0], /^Яйца 180g — 3 яйца$/);
  const l = dishesFor(a, {}, d, 0, 1); assert.ok(l.length > 12);
  assert.ok(!l.some((y) => d.days[0].some((z) => z.n === y.n)));
  assert.ok(!/пиле|пуеш|телеш|свин|риба|сьомг|яйц|сирене|пшенич|бадем|орех|булгур|кускус/i.test(l.flatMap((y) => y.d).join(' ').replace(/индийско орехче/gi, '')), l.flatMap((y) => y.d).join(' '));
});
await t('the week: the review makes the next menu — from the scale, the booked hours, the ticks and the answers', async () => {
  const ph = '+359888222333', me = { studio: 'food', phone: ph, token: (await hello(ph, 'Ани Седмична')).d.token }, D = 864e5;
  const q = (sub, b = {}) => api('POST', 'admin/' + sub, { studio: 'food', phone: ph, ...b }, A), see = async () => (await api('GET', 'admin/menu?studio=food&phone=' + encodeURIComponent(ph), null, A)).d;
  const ans = { adh: 'all', hunger: 1, energy: 1, hard: 'none' }, week = (a = ans, x = {}) => api('POST', 'menu/week', { ...me, a, ...x });
  /* everything of this client goes back in time */
  const later = (d) => { const ms = d * D; db.prepare("UPDATE menus SET intake_at = intake_at - ?, draft_at = draft_at - ?, menu_at = menu_at - ?, menu = CASE WHEN menu = '' THEN '' ELSE json_set(menu, '$.week.at', json_extract(menu, '$.week.at') - ?) END WHERE phone = ?").run(ms, ms, ms, ms, ph);
    for (const r of db.prepare('SELECT n, data FROM menu_weeks WHERE phone = ?').all(ph)) { const x = JSON.parse(r.data); if (x.wt) x.wt -= ms; x.at -= ms; db.prepare('UPDATE menu_weeks SET data = ? WHERE phone = ? AND n = ?').run(JSON.stringify(x), ph, r.n); } };
  const had = cards.ergoline, other = cards.xbody; cards.ergoline = []; cards.xbody = [];   // no scale: the client's own number
  await api('POST', 'menu/intake', { ...me, a: { ...base, w: 80, tw: 70 }, consent: true });
  assert.equal((await week()).status, 409);   // no menu yet
  await see(); await q('menu-send'); const m1 = (await api('POST', 'menu', me)).d.menu;
  assert.equal(m1.week.n, 1); assert.equal((await week()).d.error, 'early');
  later(7);
  await q('menu-portion', { day: 0, i: 0, p: 110 }); await q('menu-send'); assert.ok(Date.now() - (await api('POST', 'menu', me)).d.menu.week.at > 6.9 * D);   // a correction inside the week does not start it again
  const look = (await api('POST', 'menu/week', { ...me, look: true })).d; assert.equal(look.was, 80); assert.equal(look.w, undefined);
  assert.equal((await week({ adh: 'all' })).status, 400);
  // week 1: no change → the calories stay (one week is noise); what was swapped comes more often, the dropped food is gone
  const r1 = (await week({ ...ans, w: 80, drop: 'тиквички' }, { swaps: { '0.1': 0 } })).d; assert.equal(r1.next, true); assert.ok(r1.rev.h && !/undefined/.test(JSON.stringify(r1.rev)));
  assert.equal((await week()).d.next, true);   // twice: nothing happens
  const wait = (await api('POST', 'menu', me)).d; assert.equal(wait.next, true); assert.equal(wait.menu.week.n, 1);   // the old menu stays until the new one is sent
  let c = await see(); assert.equal(c.weeks.length, 1); assert.equal(c.weeks[0].d, 0); assert.equal(c.draft.kcal, m1.kcal); assert.equal(c.opts.pref[m1.days[0][1].alt[0].i], 1);
  assert.ok(!c.draft.days.flat().some((m) => [m, ...m.alt].some((y) => y.d.some((l) => /^Тиквички/.test(l))))); assert.ok((await api('GET', 'admin/menus?studio=food', null, A)).d.menus.find((x) => x.phone === ph).weekAt);
  const same = new Set(m1.days.flat().map((m) => m.i)), ids = [...new Set(c.draft.days.flat().map((m) => m.i))]; assert.ok(ids.filter((x) => !same.has(x)).length >= 5, 'new dishes');
  await q('menu-send'); const m2 = (await api('POST', 'menu', me)).d; assert.equal(m2.next, undefined); assert.equal(m2.menu.week.n, 2); assert.equal(m2.menu.rev.h, r1.rev.h);
  // week 2: again no change with the plan kept → a little less; never under the safe floor
  later(7); await week({ ...ans, w: 80 }); c = await see(); assert.equal(c.weeks[1].d, -100); assert.equal(c.draft.kcal, m1.kcal - 100); assert.ok(c.draft.kcal >= c.draft.lo); assert.equal(c.draft.auto, c.draft.kcal);
  { const { reviewWeek, normalizeWeek } = await import('../studio-platform/menu-week.js'); const thin = normalizeIntake({ ...base, goal: 'muscle', w: 50 }).a, menu = makeMenu(thin);   // underweight and gaining fast: never less food
    const v = reviewWeek({ a: thin, o: {}, r: { scale: [], intake_at: 0 }, prev: { w: 50, t: Date.now() - 7 * D }, menu, n: 1, x: normalizeWeek({ ...ans, w: 50.8 }), weeks: [], swaps: {}, count: 0, now: Date.now() }); assert.ok(makeMenu(thin, v.opts).kcal >= menu.kcal); }
  // the specialist's own change keeps what the weeks have taught
  const less = (await q('menu-make', { level: 'less' })).d; assert.equal(less.opts.shift, c.opts.shift); assert.equal(less.opts.week, 3); await q('menu-make', { level: '' });
  await q('menu-send');
  // week 3: hard to follow → simpler dishes, the same calories
  later(7); const r3 = (await week({ adh: 'few', hunger: 2, energy: 2, hard: 'time', w: 79.5 })).d; assert.deepEqual(r3.rev.c, ['По-прости ястия']); c = await see(); assert.equal(c.weeks[2].d, 0); await q('menu-send');
  // week 4: the wanted weight is on the scale → it is not asked; the goal turns; booked hours → training days; the setting sends it at once
  later(7); cards.ergoline = [{ t: Date.now() - D, w: 69.8, fat: 30 }]; await S({ menu: 'first', pinLogin: true, xems: 'xbody', scales: ['ergoline'], menuWeek: 'auto' });
  const book = (at, i) => db.prepare("INSERT INTO bookings (id, studio_id, start_ms, end_ms, status, phone, created_at, changed_at) VALUES (?, 'food', ?, ?, 'booked', ?, 0, 0)").run('w' + i, at, at + 20 * 60e3, ph);
  book(Date.now() - 2 * D, 1); book(Date.now() - 5 * D, 2); book(Date.now() + 2 * D, 3);
  const l4 = (await api('POST', 'menu/week', { ...me, look: true })).d; assert.equal(l4.w, 69.8); assert.equal(l4.count, 2);
  const r4 = (await week({ hunger: 1, energy: 1, hard: 'none', eaten: { days: 6, pct: 90 } })).d; assert.equal(r4.next, false); assert.match(r4.rev.h, /достигнато/);
  const m5 = (await api('POST', 'menu', me)).d; assert.equal(m5.menuAt, r4.menuAt); assert.equal(m5.menu.week.n, 5); assert.ok(m5.menu.kcal > m1.kcal); assert.deepEqual(m5.menu.train, [(new Date(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Sofia' }).format(Date.now() + 2 * D) + 'T12:00:00Z').getUTCDay() + 6) % 7]);
  const k = m5.menu.days.map((x) => x.reduce((n, m) => n + m.k, 0)), tr = m5.menu.train[0]; assert.ok(k[tr] > k.filter((_, i) => i !== tr).reduce((a, b) => a + b, 0) / 6, 'more on the training day');
  assert.ok(m5.menu.body.length >= 3);   // the typed weights are in the picture too
  await api('POST', 'forget', me); assert.equal(db.prepare('SELECT COUNT(*) n FROM menu_weeks WHERE phone = ?').get(ph).n, 0);
  cards.ergoline = had; cards.xbody = other; await S({ menu: 'first', pinLogin: true, xems: 'xbody', scales: ['ergoline', 'third-one'] });
});
await t('the phone: its days become averages; real steps move the calories within limits; a tired body is not given less; off deletes all', async () => {
  const { readPhone, readDaily } = await import('../studio-platform/menu-phone.js'), { reviewWeek, normalizeWeek } = await import('../studio-platform/menu-week.js');
  const now = Date.now(), D = 864e5, ymd = (i) => new Date(now - i * D).toISOString().slice(0, 10), days = (n, f) => Array.from({ length: n }, (_, i) => ({ d: ymd(i + 1), ...f(i) }));
  assert.equal(readPhone({}), null); assert.equal(readPhone({ days: [{ d: '2020-01-01', steps: 9000 }, { d: '<b>', steps: 5 }] }), null);
  const ph = readPhone({ days: days(28, (i) => ({ steps: 12000, sleep: 6, rhr: i < 7 ? 66 : 56, hrv: i < 7 ? 30 : 50, ...(i % 3 === 0 ? { work: 45 } : {}) })), w: 79.4, wt: now - D }, now);
  assert.equal(ph.steps, 12000); assert.equal(ph.sleep, 6); assert.equal(ph.tired, true); assert.ok(ph.work > 1.5); assert.equal(ph.w, 79.4); assert.equal(ph.days, undefined);   // the days themselves are not kept
  const a = normalizeIntake({ ...base, w: 80, move: 'low', sport: '1' }).a, calm = { at: now, steps: 12000, trained: [] };
  const sit = makeMenu(a), walk = makeMenu(a, { ph: calm }); assert.ok(walk.kcal >= sit.kcal + 150, sit.kcal + ' ' + walk.kcal);
  const rv = (menu, o, p, w = 80, x = {}) => reviewWeek({ a, o, r: { scale: [], intake_at: now - 8 * D }, prev: { w: 80, t: now - 7 * D }, menu, n: 1, x: normalizeWeek({ w, adh: 'all', hunger: 1, energy: 1, hard: 'none', ...x }), weeks: [], swaps: {}, count: 0, ph: p, daily: readDaily([]), now });
  let v = rv(sit, {}, calm), m = makeMenu(a, v.opts), rec = v.record(m.kcal); assert.ok(m.kcal > sit.kcal && m.kcal - sit.kcal <= 250); assert.equal(rec.h, 'Според движението Ви'); assert.match(rec.why, /Крачките от телефона са ~12000/);
  v = rv(m, v.opts, { ...calm }); assert.ok(Math.abs(makeMenu(a, v.opts).kcal - m.kcal) <= 50);   // the same steps again: nothing new
  const lazy = { at: now, steps: 2500, trained: [] }; v = rv(walk, { ph: calm }, lazy); assert.ok(makeMenu(a, v.opts).kcal < walk.kcal && walk.kcal - makeMenu(a, v.opts).kcal <= 250);
  v = rv(walk, { ph: calm }, { ...lazy, tired: true }); assert.ok(makeMenu(a, v.opts).kcal >= walk.kcal); assert.ok(v.record(walk.kcal).c.includes('По-леки тренировки'));
  v = rv(walk, { ph: calm }, null); assert.equal(v.opts.ph.steps, 12000);   // not read this week: the last averages stay
  const own = rv(sit, {}, { ...calm, w: 79.1, wt: now - D }, ''); assert.equal(own.opts.w, 79.1); assert.equal(own.record(sit.kcal).scale, false);   // the phone's own weight
  const dl = readDaily([...days(5, () => ({ e: 3, s: 3, w: 0, t: 1 })), { d: 'x', t: 1 }], now); assert.deepEqual([dl.energy, dl.sleepBad, dl.dry, dl.trained.length], [3, true, true, 5]); assert.equal(readDaily([{ d: ymd(1), e: 1 }]).energy, 0);
  // the way of a real client
  const p = '+359888333444', me = { studio: 'food', phone: p, token: (await hello(p, 'Иво Телефонов')).d.token }, see = async () => (await api('GET', 'admin/menu?studio=food&phone=' + encodeURIComponent(p), null, A)).d;
  const had = cards.ergoline, other = cards.xbody; cards.ergoline = []; cards.xbody = []; await S({ menu: 'on', pinLogin: true, xems: 'xbody', scales: ['ergoline'] });
  assert.equal((await api('POST', 'menu/phone', { ...me, health: {} })).status, 409);
  await api('POST', 'menu/intake', { ...me, a: { ...base, w: 80, move: 'low' }, consent: true }); const k0 = (await see()).draft.kcal;
  const health = { days: days(28, () => ({ steps: 13000, sleep: 7.5 })) }; assert.equal((await api('POST', 'menu/phone', { ...me, health })).d.ph.steps, 13000);
  let c = await see(); assert.ok(c.draft.kcal > k0); assert.equal(c.a.ph.sleep, 7.5); assert.ok(!JSON.stringify(c).includes(ymd(5)));   // the first menu is made with it
  await api('POST', 'admin/menu-send', { studio: 'food', phone: p }, A);
  db.prepare("UPDATE menus SET intake_at = intake_at - ?1, draft_at = draft_at - ?1, menu_at = menu_at - ?1, menu = json_set(menu, '$.week.at', json_extract(menu, '$.week.at') - ?1) WHERE phone = ?2").run(7 * D, p);
  const r = await api('POST', 'menu/week', { ...me, a: { adh: 'all', hunger: 1, hard: 'none', w: 79.5 }, health, daily: days(5, () => ({ e: 1, w: 0 })) }); assert.equal(r.status, 200); assert.ok(r.d.rev.c.includes('Повече вода'));   // the energy was said day by day
  c = await see(); assert.equal(c.weeks[0].ph.steps, 13000); assert.equal(c.weeks[0].energy, 1);
  await api('POST', 'activity-off', me); c = await see(); assert.equal(c.a.ph, undefined); assert.equal(c.opts.ph, undefined); assert.equal(c.weeks[0].ph, undefined); await api('POST', 'forget', me);
  cards.ergoline = had; cards.xbody = other; await S({ menu: 'first', pinLogin: true, xems: 'xbody', scales: ['ergoline', 'third-one'] });
});
await t('the adviser and the photo: only with consent, nothing about the person or the health goes out, a daily limit', async () => {
  const { ownAnswer, plainQuestion, readPlate, ASKS, PHOTOS } = await import('../studio-platform/menu-ai.js');
  for (const q of ['Имам диабет, може ли банан?', 'Вземам хапчета за кръвно', 'боли ме стомахът', 'Бременна съм', 'имам алергия към ядки', 'Какво е Оземпик', 'имам проблем с бъбреците']) assert.equal(ownAnswer(q), 'health', q);
  for (const q of ['повръщам след ядене', 'искам да гладувам 5 дни']) assert.equal(ownAnswer(q), 'danger', q);
  for (const q of ['С какво да заменя обяда?', 'Ще ям навън. Какво да избера?', 'Нямам време да готвя', 'Колко грама ориз?', 'Може ли ракия на празник', 'скариди вместо риба', 'телешки черен дроб с ориз', 'Какъв хляб да купя', 'пилешки сърца']) assert.equal(ownAnswer(q), '', q);
  assert.ok(!/Ива|0888|@|www/.test(plainQuestion('Аз съм Ива Петрова, 0888 123 456, iva@x.bg, www.x.bg: супа?', { name: 'Ива Петрова' })));
  const plate = { food: true, n: 'паста с яйца', d: [{ n: 'паста', g: 200 }, { n: 'яйца', g: 100 }], k: 9999, p: 25, c: 60, f: 15, sure: 'mid' };
  assert.equal(readPlate('```json\n' + JSON.stringify(plate) + '\n```').k, 475); assert.equal(readPlate('{"food":false}'), null); assert.equal(readPlate('няма'), null); assert.ok(!/</.test(readPlate({ ...plate, n: '<img>' }).n));
  const p = '+359888333555', me = { studio: 'food', phone: p, token: (await hello(p, 'Мила Съветникова')).d.token }, sent = [];
  let say = '{"t":"Сложете 150 г печено пиле с ориз.","m":1}'; AI.fn = async (prompt, kind, pic) => { sent.push({ prompt, kind, pic }); return kind === 'plate' ? JSON.stringify(plate) : say; };
  const ask = (q, x = {}) => api('POST', 'menu/ask', { ...me, q, ...x }), img = 'data:image/jpeg;base64,/9j/' + 'A'.repeat(300000);
  await api('POST', 'menu/intake', { ...me, a: { ...base, w: 77.7, cond: ['diabetes'], meds: 'метформин', intol: ['eggs'], avoid: 'гъби', note: 'тайна бележка' }, consent: true });
  assert.equal((await ask('супа?')).status, 404);   // the studio has not turned it on
  await S({ menu: 'first', pinLogin: true, xems: 'xbody', scales: ['ergoline'], menuAi: true });
  assert.equal((await api('POST', 'menu/ai', { ...me, on: true })).status, 409);   // no menu yet
  await api('GET', 'admin/menu?studio=food&phone=' + encodeURIComponent(p), null, A); await api('POST', 'admin/menu-send', { studio: 'food', phone: p }, A);
  assert.equal((await api('POST', 'menu', me)).d.ai, 0); assert.equal((await ask('супа?')).status, 403); assert.equal(sent.length, 0);
  assert.equal((await api('POST', 'menu/ai', { ...me, on: true })).status, 200);
  const a1 = (await ask('С какво да заменя обяда? Мила', { h: [{ q: 'имам диабет', t: 'x' }, { q: 'супа?', t: 'да' }] })).d; assert.match(a1.t, /150 г/); assert.equal(a1.m, 1);
  const out = sent[0].prompt; assert.ok(!/Мила|77[.,]7|диабет|diabet|метформин|тайна|888333|weight of/i.test(out), 'nothing about the person'); assert.match(out, /яйца; гъби/); assert.match(out, /specialist can change it/);
  assert.equal((await ask('Имам диабет, може ли банан?')).d.own, 'health'); assert.equal(sent.length, 1);   // did not leave
  const row = () => db.prepare('SELECT * FROM menu_ai WHERE phone = ?').get(p); db.prepare('UPDATE menu_ai SET asks = 0 WHERE phone = ?').run(p);
  say = '{"t":"","m":-1}'; assert.match((await ask('кой спечели мача')).d.t, /не мога да отговоря/); say = 'счупено'; assert.equal((await ask('супа?')).status, 200);
  const ph = (await api('POST', 'menu/photo', { ...me, img })).d; assert.equal(ph.meal.k, 475); assert.match(ph.no, /яйца/); assert.equal(sent.at(-1).pic.data.length, 300004);
  assert.equal((await api('POST', 'menu/photo', { ...me, img: 'data:image/svg+xml;base64,AAAA' })).status, 400);
  AI.fn = async () => { throw new Error('budget'); }; assert.equal((await ask('супа?')).status, 429); AI.fn = async () => { throw new Error('x'); }; assert.equal((await ask('супа?')).status, 503);
  assert.equal(row().photos, PHOTOS); assert.equal(row().asks, 2);   // what failed is not counted
  db.prepare('UPDATE menu_ai SET photos = 0 WHERE phone = ?').run(p); AI.fn = async () => '{"food":false}'; const shots = []; for (let i = 0; i < 5; i++) shots.push((await api('POST', 'menu/photo', { ...me, img })).status);
  assert.deepEqual(shots, [422, 422, 422, 422, 429]); assert.deepEqual([ASKS, PHOTOS], [3, 10]);   // an unclear picture can be taken again, not without end
  db.prepare('UPDATE menu_ai SET asks = ?, photos = ? WHERE phone = ?').run(ASKS, PHOTOS, p); assert.equal((await ask('супа?')).status, 429); assert.equal((await api('POST', 'menu/photo', { ...me, img })).status, 429);
  db.prepare("UPDATE menu_ai SET day = '2020-01-01' WHERE phone = ?").run(p); AI.fn = async () => '{"t":"Да.","m":9}'; assert.equal((await ask('супа?')).d.m, -1); assert.equal(row().asks, 1); assert.equal(row().photos, 0);   // a new day
  await api('POST', 'menu/ai', { ...me, bad: 'грешен отговор' }); assert.equal((await api('GET', 'admin/menu?studio=food&phone=' + encodeURIComponent(p), null, A)).d.bad[0].t, 'грешен отговор');
  assert.ok(!JSON.stringify(Object.values(row())).includes('супа'));   // the questions are not kept
  await api('POST', 'menu/ai', { ...me, off: true }); assert.equal((await ask('супа?')).status, 403); await api('POST', 'menu/ai', { ...me, on: true }); await api('POST', 'forget', me); assert.equal(row(), undefined);
  assert.equal(normalizeSettings({}).menuAi, false); await S({ menu: 'first', pinLogin: true, xems: 'xbody', scales: ['ergoline', 'third-one'] });
});
await t('the trainers: only the own group, everything about it, no approval by the owner, a stopped code is out at once', async () => {
  const own = (sub, b = {}) => api('POST', 'admin/' + sub, { studio: 'food', ...b }, A);
  const mk = async (name, place) => (await own('trainer', { name, place })).d;
  const ivan = await mk('Иван', 'Младост'), eva = await mk('Ева', 'Център');
  assert.match(ivan.code, /^\d{6}$/); assert.ok(!JSON.stringify(db.prepare('SELECT * FROM trainers').all()).includes(ivan.code));
  assert.equal((await own('trainer', { name: ' ' })).status, 400);
  const login = async (pin, t) => { const r = await api('POST', 'admin/login', { studio: 'food', pin, t }); return { r, H: { Authorization: 'Bearer ' + r.d.token } }; };
  const I = (await login(ivan.code, ivan.id)).H, E = (await login(eva.code, eva.id)).H;
  assert.equal((await login(ivan.code)).r.status, 401); assert.equal((await login(ivan.code, eva.id)).r.status, 401);   // a code alone, or somebody else's: no
  const client = async (ph, nm, a, trainer) => { const me = { studio: 'food', phone: ph, token: (await hello(ph, nm)).d.token }; await api('POST', 'menu', { ...me, t: trainer }); const r = await api('POST', 'menu/intake', { ...me, a, consent: true }); return { me, r }; };
  const plain = { ...base, cond: [], meds: '', note: '' };
  const c1 = await client('+359888000001', 'Ана', plain, ivan.id), c2 = await client('+359888000002', 'Петър', { ...plain, cond: ['bp'], meds: 'еналаприл', note: 'тайна' }, ivan.id), c3 = await client('+359888000003', 'Юлия', { ...plain, cond: ['pregnancy'] }, eva.id);
  assert.equal(c1.r.status, 200); assert.equal((await client('+359888000009', 'Без', plain, 'zzz')).r.d.trainer, ''); await api('POST', 'forget', { studio: 'food', phone: '+359888000009', token: (await hello('+359888000009', 'Без')).d.token });
  const seen = (await api('POST', 'menu', c1.me)).d; assert.equal(seen.trainer, ivan.id); assert.deepEqual(Object.keys(seen.trainers[0]).sort(), ['id', 'n', 'p']);
  const li = (await api('GET', 'admin/menus?studio=food', null, I)).d; assert.deepEqual(li.menus.map((m) => m.name).sort(), ['Ана', 'Петър']); assert.deepEqual(li.trainers, []);
  assert.equal((await api('GET', 'admin/menus?studio=food', null, A)).d.menus.length, 3);
  const one = (ph, H) => api('GET', `admin/menu?studio=food&phone=${encodeURIComponent(ph)}`, null, H);
  const p = await one(c2.me.phone, I); { const { hours, ...d } = (await one(c2.me.phone, A)).d; assert.equal(hours, true); assert.deepEqual(p.d, d); }   // the same as the owner (who alone opens the hours)
  assert.deepEqual(p.d.a.cond, ['bp']); assert.equal(p.d.a.meds, 'еналаприл'); assert.equal(p.d.a.note, 'тайна'); assert.ok(p.d.draft.days.length === 7); assert.equal(p.d.by, '');
  const c3d = (await one(c3.me.phone, E)).d; assert.match(c3d.stop.join(), /бремен/); assert.equal(c3d.draft, null);
  const as = (H) => (sub, ph, b = {}) => api('POST', 'admin/' + sub, { studio: 'food', phone: ph, ...b }, H), i = as(I), e = as(E), o = as(A);
  for (const sub of ['menu-make', 'menu-swap', 'menu-dishes', 'menu-pick', 'menu-portion', 'menu-send']) assert.equal((await e(sub, c1.me.phone)).status, 404, sub);   // another group
  assert.equal((await one(c1.me.phone, E)).status, 404);
  for (const [m, sub] of [['GET', 'clients'], ['GET', 'bookings'], ['GET', 'trainers'], ['GET', 'usage'], ['POST', 'trainer'], ['POST', 'settings'], ['POST', 'menu-trainer'], ['POST', 'pin'], ['POST', 'staff-pin']]) assert.equal((await api(m, `admin/${sub}?studio=food`, { studio: 'food', phone: c1.me.phone, trainer: eva.id }, I)).status, 403, sub);
  assert.deepEqual(Object.keys((await api('GET', 'admin/state?studio=food', null, I)).d.settings), ['menu']);
  let d = (await i('menu-make', c1.me.phone, { scale: true })).d; const v = d.draftAt;
  await new Promise((r) => setTimeout(r, 3));
  const list = (await i('menu-dishes', c1.me.phone, { day: 0, i: 1 })).d.dishes; assert.ok(list.length > 10);
  d = (await i('menu-pick', c1.me.phone, { day: 0, i: 1, n: list[0].n, v })).d; assert.equal(d.draft.days[0][1].n, list[0].n); assert.equal(d.by, 'Иван'); assert.equal(d.opts.hand, true);
  assert.equal((await o('menu-portion', c1.me.phone, { day: 0, i: 1, p: 110, v })).d.error, 'stale');   // the owner looked at the older one
  await i('menu-portion', c1.me.phone, { day: 0, i: 1, p: 110 });
  let low; for (let k = 0; k < 7; k++) { low = await i('menu-portion', c1.me.phone, { day: 0, i: k, p: 50 }); if (low.d.error === 'range') break; }
  assert.equal(low.d.error, 'range');   // the day never leaves the safe calories
  assert.equal((await i('menu-send', c1.me.phone)).status, 200);
  const got = (await api('POST', 'menu', c1.me)).d; assert.equal(got.menu.days[0][1].n, list[0].n); assert.ok(!/"[op]":/.test(JSON.stringify(got.menu.days)));
  // health answers: the trainer sends it alone as well
  d = (await i('menu-send', c2.me.phone, { note: 'Бележка' })).d; assert.ok(d.menuAt > 0); assert.equal(d.by, 'Иван'); assert.equal((await api('POST', 'menu', c2.me)).d.menu.note, 'Бележка');
  // moved to another trainer
  await o('menu-trainer', c1.me.phone, { trainer: eva.id }); assert.equal((await one(c1.me.phone, I)).status, 404); assert.equal((await one(c1.me.phone, E)).status, 200);
  // a new code, a stopped one
  const again = (await own('trainer', { id: ivan.id, code: true })).d; assert.equal((await one(c2.me.phone, I)).status, 401); assert.equal((await login(ivan.code, ivan.id)).r.status, 401);
  const I2 = (await login(again.code, ivan.id)).H; assert.equal((await one(c2.me.phone, I2)).status, 200);
  await own('trainer', { id: ivan.id, active: false }); assert.equal((await one(c2.me.phone, I2)).status, 401); assert.equal((await login(again.code, ivan.id)).r.status, 401);
  assert.equal((await api('POST', 'menu', c1.me)).d.trainers.length, 1);
  const mila = await mk('Мила', '');
  for (let k = 0; k < 6; k++) await login('000000', eva.id); assert.equal((await login(eva.code, eva.id)).r.status, 429); assert.equal((await login(mila.code, mila.id)).r.status, 200);   // only that person waits
  assert.equal((await login('12345')).r.status, 200);   // the owner is not locked by them
  await api('POST', 'forget', c2.me); assert.equal(db.prepare('SELECT COUNT(*) n FROM menu_group WHERE phone = ?').get(c2.me.phone).n, 0);
});

await t('a specialist\'s own link: who signs up from it is in that group at once, seen before the answers; nobody is taken over; call, PIN, leaving, moving', async () => {
  const own = (sub, b = {}) => api('POST', 'admin/' + sub, { studio: 'food', ...b }, A), mk = async (b) => (await own('trainer', b)).d;
  const lia = await mk({ name: 'Лия', phone: '0888 700 700' }), rad = await mk({ name: 'Радо' });
  assert.equal((await own('trainer', { name: 'Х', phone: '12' })).status, 400);
  const H = async (x) => ({ Authorization: 'Bearer ' + (await api('POST', 'admin/login', { studio: 'food', pin: x.code, t: x.id })).d.token }), L = await H(lia), R = await H(rad);
  assert.deepEqual((await api('GET', 'trainer?studio=food&t=' + lia.id)).d, { id: lia.id, n: 'Лия', p: '', slug: 'liya', role: 'Специалист по хранене', city: '', about: '', focus: [], creds: [], insta: '', pics: {} }); assert.equal((await api('GET', 'trainer?studio=food&t=0000000000')).status, 404);
  const reg = async (ph, nm, t) => ({ studio: 'food', phone: ph, token: (await api('POST', 'hello', { studio: 'food', phone: ph, name: nm, email: 'l@example.com', terms: true, pin: '2468', t })).d.token });
  const me = await reg('+359888000071', 'Нина', lia.id), list = async (h) => (await api('GET', 'admin/menus?studio=food', null, h)).d;
  assert.deepEqual((await list(L)).wait.map((x) => x.name), ['Нина']); assert.deepEqual((await list(R)).wait, []); assert.ok((await list(A)).wait.some((x) => x.trainer === lia.id));
  let m = (await api('POST', 'menu', me)).d; assert.equal(m.trainer, lia.id); assert.deepEqual(m.trainers, [{ id: lia.id, n: 'Лия', p: '', tel: '0888 700 700' }]);   // only the own one
  await api('POST', 'menu', { ...me, t: rad.id }); await api('POST', 'menu/intake', { ...me, a: { ...base }, consent: true, trainer: rad.id });
  m = (await api('POST', 'menu', me)).d; assert.equal(m.trainer, lia.id);   // another link, another choice, an old page: still Лия's
  let l = await list(L); assert.deepEqual([l.wait.length, l.menus.map((x) => x.name)], [0, ['Нина']]);
  // somebody registered without a link opens one
  const old = await reg('+359888000072', 'Оля'); assert.equal((await api('POST', 'menu', { ...old, t: rad.id })).d.trainer, rad.id);
  // the PIN and leaving: the own clients only
  const as = (h) => (sub, ph) => api('POST', 'admin/' + sub, { studio: 'food', phone: ph }, h);
  assert.equal((await as(R)('pin-reset', me.phone)).status, 404); assert.notEqual((await as(L)('pin-reset', me.phone)).d.error, 'staff'); assert.equal((await as(R)('menu-release', me.phone)).status, 404); assert.equal((await as(R)('menu-trainer', old.phone)).status, 403);
  assert.equal((await as(R)('menu-release', old.phone)).status, 200); assert.equal((await list(R)).wait.length, 0); assert.equal((await api('POST', 'menu', old)).d.trainer, undefined);
  // the owner: a client without answers can be given to somebody; a stopped specialist's group moves in one step; the stopped link gives nobody
  assert.equal((await own('menu-trainer', { phone: old.phone, trainer: lia.id })).status, 200);
  const t2 = (await own('trainer', { id: lia.id, active: false, move: rad.id })).d.trainers; assert.equal(t2.find((x) => x.id === rad.id).clients, 2); assert.equal((await list(R)).menus[0].name, 'Нина');
  assert.equal((await api('GET', 'trainer?studio=food&t=' + lia.id)).status, 404); const last = await reg('+359888000073', 'Ема', lia.id); assert.equal((await api('POST', 'menu', last)).d.trainer, undefined);
  for (const c of [me, old, last]) await api('POST', 'forget', c);
});
await t('a specialist\'s page: applying, the owner\'s yes, edited by themselves only, safe HTML on <host>/<slug>, the e-mail without a name', async () => {
  const { handleStudioSite } = await import('../studio-platform/index.js'), { ROLES, FOCUS, slugOf } = await import('../studio-platform/specialist.js'), { readFileSync } = await import('node:fs');
  const ui = readFileSync(new URL('../studio-menu.js', import.meta.url), 'utf8'); for (const [k, v] of Object.entries(ROLES)) assert.ok(ui.includes(`${k}: '${v}'`), k);   // the form's list is the server's
  assert.ok(!/диабет|лечение|бъбре/i.test(Object.values(FOCUS).join())); assert.equal(slugOf('Иван Щерев-Йотов'), 'ivan-shterev-yotov');
  const own = (sub, b = {}) => api('POST', 'admin/' + sub, { studio: 'food', ...b }, A), set = (menu) => own('settings', { settings: { menu } });
  const form = { studio: 'food', name: 'Елена Петрова', phone: '0888 123 999', email: 'Elena@Example.com', role: 'nutri', about: 'Магистър по хранене, 8 години практика.', agree: true };
  assert.equal((await api('POST', 'apply', form)).status, 404);   // only in a place for menus
  await set('only');
  for (const [k, v] of Object.entries({ name: 'Е', phone: '12', email: 'x', role: 'king', about: 'кратко', agree: false })) assert.equal((await api('POST', 'apply', { ...form, [k]: v })).d.error, k);
  assert.equal((await api('POST', 'apply', form)).status, 200); assert.equal((await api('POST', 'apply', { ...form, about: 'Магистър по хранене, 9 години практика.' })).status, 200);   // again: the same one
  const li = (await api('GET', 'admin/menus?studio=food', null, A)).d.apply; assert.equal(li.length, 1); assert.match(li[0].about, /9 години/); assert.equal(li[0].role, 'Нутриционист');
  const yes = (await own('spec-apply', { id: li[0].id, ok: true })).d; assert.match(yes.code, /^\d{6}$/); assert.deepEqual(yes.apply, []); const el = yes.trainers.find((x) => x.id === yes.id); assert.equal(el.slug, 'elena-petrova');
  const two = (await own('trainer', { name: 'Елена Петрова' })).d; assert.equal(two.trainers.find((x) => x.id === two.id).slug, 'elena-petrova-2');
  const H = async (x) => ({ Authorization: 'Bearer ' + (await api('POST', 'admin/login', { studio: 'food', pin: x.code, t: x.id })).d.token }), E = await H(yes), F = await H(two), as = (h) => (sub, b = {}) => api('POST', 'admin/' + sub, { studio: 'food', ...b }, h);
  assert.equal((await api('GET', 'admin/state?studio=food', null, E)).d.agreed, true); assert.equal((await api('GET', 'admin/state?studio=food', null, F)).d.agreed, false); await as(F)('spec-agree'); assert.equal((await api('GET', 'admin/state?studio=food', null, F)).d.agreed, true);
  // the own page; role and hidden are the owner's; another one's id changes nothing
  const body = { about: 'Помагам <script>alert(1)</script> "спокойно"\n\nбез диети', focus: ['loss', 'nope', 'veg'], creds: ['МУ Варна', '', '<b>8</b> години'], city: 'Бургас', insta: 'https://instagram.com/elena.p/?x=1', phone: '0888 123 999', showTel: true, email: 'elena@example.com' };
  const sv = await as(E)('spec-page', { ...body, t: two.id, role: 'doctor', hidden: true }); assert.equal(sv.status, 200); assert.deepEqual([sv.d.id, sv.d.role, sv.d.hidden, sv.d.insta, sv.d.focus, sv.d.creds.length], [yes.id, 'nutri', false, 'elena.p', ['loss', 'veg'], 2]);
  assert.equal((await api('GET', `admin/spec-page?studio=food&t=${two.id}`, null, E)).d.id, yes.id); assert.equal((await as(E)('spec-page', { ...body, insta: 'a b' })).d.error, 'insta'); assert.equal((await as(E)('spec-page', { ...body, email: 'zz' })).d.error, 'email'); assert.equal((await as(E)('spec-apply', { id: 'x', ok: true })).status, 403);
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  assert.equal((await as(E)('spec-photo', { n: 0, dataUrl: png })).status, 200); assert.equal((await as(E)('spec-photo', { n: 8, dataUrl: png })).status, 400); assert.equal((await as(E)('spec-photo', { n: 2, dataUrl: 'data:image/svg+xml;base64,PHN2Zz4=' })).status, 400);
  const card = (await api('GET', 'trainer?studio=food&t=' + yes.id)).d; assert.ok(card.pics[0]); assert.equal(card.tel, '0888 123 999'); assert.ok(!JSON.stringify(card).includes('example.com'));   // the e-mail is not public
  const site = (path) => handleStudioSite(new Request('https://food.xbody.online' + path), { ...env, STUDIO_ROOT_DOMAIN: 'xbody.online' });
  const p = await site('/elena-petrova'), h = await p.text(); assert.equal(p.status, 200); assert.ok(!/<script|<b>8/.test(h)); assert.match(h, /Елена Петрова — Нутриционист/); assert.match(h, new RegExp(`href="/\\?t=${yes.id}"`)); assert.match(p.headers.get('Content-Security-Policy'), /default-src 'none'/); assert.ok(!h.includes('noindex'));
  assert.match(await (await site('/elena-petrova-2')).text(), /noindex/); assert.equal((await site('/specialist')).status, 302);
  // hidden: the name and the button stay; stopped: no page, no card
  await own('spec-page', { ...body, t: yes.id, role: 'diet', hidden: true }); const hid = await (await site('/elena-petrova')).text(); assert.ok(!hid.includes('спокойно') && hid.includes('Диетолог') && hid.includes('?t=' + yes.id)); await own('spec-page', { ...body, t: yes.id, hidden: false });
  // the e-mail: to the specialist, once in 2 hours, nothing about the client in it
  const sent = [], real = globalThis.fetch; globalThis.fetch = async (u, o) => (String(u).includes('resend') ? (sent.push(JSON.parse(o.body)), Response.json({ id: '1' })) : real(u, o)); env.RESEND_API_KEY = 'k';
  const me = { studio: 'food', phone: '+359888000081', token: (await api('POST', 'hello', { studio: 'food', phone: '+359888000081', name: 'Тайна Клиентка', email: 't@example.com', terms: true, pin: '2468', t: yes.id })).d.token };
  for (let i = 0; i < 2; i++) assert.equal((await api('POST', 'menu/intake', { ...me, a: { ...base }, consent: true })).status, 200);
  globalThis.fetch = real; delete env.RESEND_API_KEY; assert.equal(sent.length, 1); assert.deepEqual(sent[0].to, ['elena@example.com']); assert.ok(!/Тайна|359|t@example/.test(JSON.stringify(sent[0]))); assert.ok(sent[0].html.includes('trainer=' + yes.id));
  await own('trainer', { id: yes.id, active: false }); assert.equal((await api('GET', 'trainer?studio=food&t=' + yes.id)).status, 404);
  await api('POST', 'forget', me); await set('on');
});
await t('само меню: без часове, докато админът не ги отключи; анализ и съвети по човека', async () => {
  const { lifeOf } = await import('../studio-platform/menu-life.js');
  const { resolveAudience } = await import('../studio-platform/promos.js');
  await api('POST', 'admin/settings', { studio: 'food', settings: { brand: { name: 'Храна' }, menu: 'on' } }, A);
  const sign = async (ph, name, food) => { const r = await api('POST', 'hello', { studio: 'food', phone: ph, name, terms: true, ...(food ? { food: true } : {}) }); return { studio: 'food', phone: ph, token: r.d.token }; };
  const f = await sign('+359888100001', 'Само Меню', true), g = await sign('+359888100002', 'Тренира', false);
  assert.ok(f.token && g.token);
  const mine = async (m, x = {}) => (await api('POST', 'mine', { ...m, inbox: true, ...x })).d;
  assert.equal((await mine(f)).access, 0); assert.equal('inbox' in (await mine(f)), false); assert.equal((await mine(g)).access, null);
  for (const p of ['book', 'guarantee', 'move', 'card-request', 'card-guarantee']) {   // refused by the server, whatever the page shows
    const no = await api('POST', p, { ...f, name: 'Само Меню', times: ['2030-01-07 10:00'] }); assert.equal(no.status, 403, p); assert.equal(no.d.error, 'food_only');
    assert.notEqual((await api('POST', p, { ...g, name: 'Тренира', times: ['2030-01-07 10:00'] })).d.error, 'food_only', p);
  }
  const reach = async () => (await resolveAudience(env, 'food', { type: 'all' }, 'on')).phones;
  assert.ok(!(await reach()).includes(f.phone)); assert.ok((await reach()).includes(g.phone));
  const own = (on, ph, H = A) => api('POST', 'admin/client-hours', { studio: 'food', phone: ph, on }, H);
  assert.equal((await own(true, f.phone, {})).status, 401);
  assert.equal((await api('GET', 'admin/clients?studio=food', null, A)).d.clients.find((c) => c.phone === f.phone).food, true);
  assert.equal((await own(true, f.phone)).d.hours, 1); assert.equal((await mine(f)).access, 1); assert.notEqual((await api('POST', 'book', { ...f, name: 'Само Меню', times: ['2030-01-07 10:00'] })).d.error, 'food_only');
  // an hour ahead: not closed over it; the studio books someone with only the menu: opened
  const hour = (id, ph) => db.prepare("INSERT INTO bookings (id, studio_id, start_ms, end_ms, status, phone, created_at, changed_at) VALUES (?, 'food', ?, ?, 'booked', ?, 0, 0)").run(id, Date.now() + 864e5, Date.now() + 9e7, ph);
  hour('ac1', f.phone); assert.equal((await own(false, f.phone)).status, 409); db.prepare("DELETE FROM bookings WHERE id = 'ac1'").run(); assert.equal((await own(false, f.phone)).d.hours, 0);
  // who trains already and opens the menu's door keeps the hours; who does not — only the menu
  hour('ac2', g.phone); assert.equal((await mine(g, { food: true })).access, 1); db.prepare("DELETE FROM bookings WHERE id = 'ac2'").run();
  const u = await sign('+359888100003', 'Нов', false); assert.equal((await mine(u, { food: true })).access, 0); assert.equal((await mine(u)).access, 0);
  await api('POST', 'forget', f); assert.equal(db.prepare('SELECT COUNT(*) n FROM menu_access WHERE phone = ?').get(f.phone).n, 0);
  // the whole studio only for the menu; without the menu nothing changes
  const conf = (menu) => api('POST', 'admin/settings', { studio: 'food', settings: { brand: { name: 'Храна' }, menu } }, A);
  await conf('only'); const w = await sign('+359888100004', 'Клиент', false); assert.equal((await mine(w)).access, 0); assert.equal((await api('POST', 'book', { studio: 'food', phone: '+359888100009', name: 'Чужд', terms: true, times: ['2030-01-07 10:00'] })).d.error, 'food_only');
  await conf('off'); assert.equal('access' in (await mine(w)), false); assert.notEqual((await api('POST', 'book', { ...w, name: 'Клиент', times: ['2030-01-07 10:00'] })).d.error, 'food_only'); await conf('on');
  // what the studio has is not asked: the newest weigh-in, only for the own device, nothing kept
  { const n0 = db.prepare('SELECT COUNT(*) n FROM menus').get().n; const k = await api('POST', 'menu/known', g); assert.equal(k.status, 200); assert.ok(k.d.w === undefined || k.d.w > 35); assert.equal(db.prepare('SELECT COUNT(*) n FROM menus').get().n, n0); assert.equal((await api('POST', 'menu/known', { ...g, token: 'x' })).status, 401); }
  // „само за избрани“: off for everybody, on for the one the admin chose; the page is told so, the address of the menu gives nothing
  await conf('named'); const cf = (await api('GET', 'config?studio=food')).d; assert.equal(cf.menu, 'off'); assert.equal(cf.menuNamed, true);
  const pick = (ph, on, H = A) => api('POST', 'admin/client-menu', { studio: 'food', phone: ph, on }, H), list = async () => (await api('GET', 'admin/menus?studio=food', null, A)).d.menus.map((m) => m.phone);
  const a1 = { ...base, cond: [], meds: '', note: '' };
  for (const x of [{}, { food: true }]) { const d = await mine(w, x); assert.equal(d.menuMine, false); assert.equal('access' in d, false); assert.equal('menuAt' in d, false); assert.ok('inbox' in d); }
  assert.equal((await api('POST', 'menu', w)).status, 404); assert.equal((await api('POST', 'menu/intake', { ...w, a: a1, consent: true })).status, 404);
  assert.notEqual((await api('POST', 'book', { ...w, name: 'Клиент', times: ['2030-01-07 10:00'] })).d.error, 'food_only');
  assert.equal((await pick(w.phone, true, {})).status, 401); assert.equal((await pick('+359888999999', true)).status, 400); assert.equal((await own(false, w.phone)).status, 400);
  const nw = await sign('+359888100005', 'През входа', true); assert.equal((await mine(nw, { food: true })).menuMine, false); assert.equal(db.prepare('SELECT COUNT(*) n FROM menu_access WHERE phone = ?').get(nw.phone).n, 0);   // the menu's door opens nothing here
  assert.equal((await pick(w.phone, true)).d.menu, true); assert.equal((await pick(w.phone, true)).d.menu, true);
  { const d = await mine(w, { food: true }); assert.equal(d.menuMine, true); assert.equal(d.access, null); }   // the hours stay as they were
  assert.equal((await api('POST', 'menu/intake', { ...w, a: a1, consent: true })).status, 200); assert.deepEqual(await list(), [w.phone]); assert.equal((await api('GET', 'admin/menu?studio=food&phone=' + encodeURIComponent(w.phone), null, A)).status, 200);
  const cl = (await api('GET', 'admin/clients?studio=food', null, A)).d.clients, at = (p) => cl.find((c) => c.phone === p); assert.equal(at(w.phone).menu, true); assert.equal(at(w.phone).food, false); assert.equal(at(g.phone).menu, false); assert.equal('food' in at(g.phone), false);
  const to = async () => (await resolveAudience(env, 'food', { type: 'all' }, 'named')).phones;
  assert.ok((await to()).includes(w.phone)); await own(false, w.phone); assert.equal((await mine(w)).access, 0); assert.ok(!(await to()).includes(w.phone)); assert.equal((await api('POST', 'book', { ...w, name: 'Клиент', times: ['2030-01-07 10:00'] })).d.error, 'food_only');
  // stopped: the hours are back, what was answered is kept for the next time
  await pick(w.phone, false); assert.equal((await mine(w)).menuMine, false); assert.ok((await to()).includes(w.phone)); assert.notEqual((await api('POST', 'book', { ...w, name: 'Клиент', times: ['2030-01-07 10:00'] })).d.error, 'food_only'); assert.deepEqual(await list(), []);
  assert.equal((await api('GET', 'admin/menu?studio=food&phone=' + encodeURIComponent(w.phone), null, A)).status, 404); await pick(w.phone, true); assert.ok((await api('POST', 'menu', w)).d.a);
  await pick(nw.phone, true); await api('POST', 'forget', nw); assert.equal(db.prepare('SELECT COUNT(*) n FROM menu_named WHERE phone = ?').get(nw.phone).n, 0);
  await conf('on'); assert.equal('menuMine' in (await mine(w)), false); assert.equal((await pick(w.phone, true)).status, 404);
  // „Анализ“ and „Съвети“: sent once for these answers, and never what the person does not eat
  const a0 = { ...base, cond: [], meds: '', note: '' }; await api('POST', 'menu/intake', { ...w, a: a0, consent: true });
  const r1 = (await api('POST', 'menu', { ...w, lf: '' })).d; assert.ok(r1.life.guide.swaps.length > 5); assert.equal(r1.life.q, undefined); assert.equal((await api('POST', 'menu', { ...w, lf: r1.life.v })).d.life, undefined); assert.equal((await api('POST', 'menu', w)).d.life, undefined);
  const Y = new Date().getFullYear(), P = { m30: { sex: 'M', by: Y - 30, h: 180, w: 84, goal: 'muscle' }, f30: { sex: 'F', by: Y - 30, h: 168, w: 72, goal: 'loss', tw: 63, intol: ['nuts'], cond: ['bp'] }, f60: { sex: 'F', by: Y - 60, h: 162, w: 80, goal: 'loss', tw: 70, cond: ['menopause', 'celiac', 'diabetes'], intol: ['lactose'] },
    vegan: { sex: 'F', by: Y - 28, h: 170, w: 60, goal: 'keep', diet: 'vegan' }, thin: { sex: 'F', by: Y - 25, h: 172, w: 52, goal: 'muscle', cond: ['ibs'] }, gerd: { sex: 'M', by: Y - 45, h: 178, w: 92, goal: 'loss', tw: 82, cond: ['reflux', 'gout'] } };
  const NOT = { f30: /бадем|ядки \(20|Мазнини и ядки/, f60: /една филия|кисело мляко с чесън|баница|ръжен|сирене(?! без)/, vegan: /баница|кисело мляко|с месо|месо или|месо,/, thin: /с чесън|печен нахут|ръжен|Силен глад/, gerd: /лимон и мента|чесън|скумрия|Черен шоколад/ };
  for (const [k, b] of Object.entries(P)) {
    const { a } = normalizeIntake({ move: 'low', sport: '1', meals: '4', breakfast: true, diet: 'omni', ...b }), d = menuUserData(a), l = lifeOf(a, d, { kcal: menuKcal(d), hasMenu: true }), gd = l.guide;
    const say = JSON.stringify([gd.free, gd.moderate, gd.rare, gd.swaps, l.hard, l.q]);
    if (NOT[k]) assert.doesNotMatch(say, NOT[k], k);
    assert.doesNotMatch(JSON.stringify(l), /приемаш|твой|свободното хранене|undefined|FODMAP|[Пп]лан[аъ]/, k);
    assert.ok(l.lo < l.hi && l.kcal >= 1200 && l.need > 1000 && l.water >= 1.5, k); assert.equal(Boolean(l.go), ['f30', 'f60', 'gerd'].includes(k), k); if (l.go) assert.ok(l.go.m >= 2 && l.go.m < 30, k + l.go.m);
  }
});
await t('навици, добавки, движение, изследвания: правилата на Nutriin, на „Вие“, без опасни съвети', async () => {
  const H = await import('../studio-platform/menu-habits.js'), { lifeOf } = await import('../studio-platform/menu-life.js'), I = await import('../drug-interactions.js');
  const { analyzeProfile } = await import('../analysis-deterministic.js'), { compileProfile } = await import('../profile-code.js');
  for (const k of [...H.MENU_HAB, ...H.MENU_WANT, ...H.MENU_TRIG]) assert.ok(client.includes(`['${k}', '`), k);
  assert.deepEqual(new Function('return ' + /const LAB_IN = (\{.*?\});/.exec(client)[1])(), H.LAB_IN); for (const k of Object.keys(H.LAB_IN)) assert.ok(client.includes(`['${k}', '`), k);
  const now = Date.now(), day = new Date(now).toISOString().slice(0, 10), make = (x) => { const a = normalizeIntake({ ...base, sleep: '7', wake: false, stress: '1', water: '2', ...x }).a, d = menuUserData(a); return { a, d, l: lifeOf(a, d, { kcal: menuKcal(d), hasMenu: true }) }; };
  // an intake from before these questions still works
  const old = normalizeIntake(base).a; assert.equal(lifeOf(old, menuUserData(old), { kcal: 1700, hasMenu: true }).top, undefined);
  // the picture of the person agrees with the words under it: nothing to change — all green; too thin or too heavy, little sleep and water — theirs are marked
  const ar = (x) => make(x).l.ar; assert.deepEqual(ar({ sex: 'F', h: 170, w: 50, tw: undefined, goal: 'keep', sport: '3', water: '3' }), { food: 0, sleep: 0, move: 0, water: 0, mind: 0, body: 2 });
  const poor = ar({ sleep: '4', water: '0', stress: '3' }); assert.ok(poor.sleep === 2 && poor.water > 0 && poor.mind > 0);
  // every problem Nutriin can name has a short form here
  const all = { sleep: '4', wake: true, stress: '3', water: '0', want: H.MENU_WANT, trig: H.MENU_TRIG, hab: H.MENU_HAB, move: 'low', sport: '0', w: 90 };
  for (const x of [all, { ...all, trig: [] }, { ...all, sleep: '7', w: 50, goal: 'muscle', diet: 'vegan' }, { goal: 'keep', diet: 'vegan' }, {}]) { const { d } = make(x); for (const q of analyzeProfile({ ...compileProfile(d), clinical: [] }, { tdee: 2000, Final_Calories: 1600 }).keyProblems) assert.ok(H.TOP.some(([re]) => re.test(q.title)), q.title); }
  const sup = (x) => make(x).l.sup.map((s) => s.n + ' ' + s.d + ' ' + s.t + ' ' + s.x).join('; ');
  assert.match(sup({ diet: 'vegan', goal: 'keep' }), /B12/); assert.doesNotMatch(sup({ diet: 'vegan', goal: 'keep' }), /EPA\+DHA|рибе/i);
  assert.match(sup({ meds: 'метформин', cond: ['diabetes'] }), /B12/); assert.match(sup({ cond: ['anemia'] }), /Желязо.*след изследване/);
  for (const [who, x] of Object.entries({ m30: { sex: 'M', h: 180, w: 84 }, f30: { ...all, cond: ['bp', 'anemia'] }, f60: { ...all, by: Y - 60, cond: ['menopause', 'celiac', 'diabetes'], meds: 'инсулин, варфарин' }, vegan: { diet: 'vegan', goal: 'keep' }, thin: { h: 172, w: 52, goal: 'muscle' }, labs: { labAt: day, labs: { ferritin: 20, vitd: { v: 18, u: 'ng/mL' }, ldl: 4.1 } } })) {
    const { l } = make(x), say = JSON.stringify([l.hard, l.sup, l.move, l.care, l.top]);
    assert.doesNotMatch(say, /(^|[^а-я])(ти|те|теб|твой|твоя|твоето|твоите)([^а-я]|$)|undefined|NaN|null|приемаш|[а-я]еш[ .,]|Затлъстяване/i, who); assert.ok(l.hard.length >= 4 && l.hard.length <= 8 && new Set(l.hard.map((h) => h.t)).size === l.hard.length && l.top.every((q) => q && q.x) && !('score' in l) && l.sup.length <= 5, who); assert.equal(new Set(l.sup.map((s) => s.n)).size, l.sup.length, who);
  }
  assert.match(JSON.stringify(make({ hab: ['starve'], meds: 'инсулин' }).l.hard), /опасно/); assert.doesNotMatch(JSON.stringify(make({ want: ['dough'], cond: ['celiac'] }).l.hard), /Тестени/);
  const page = readFileSync(new URL('../studio.html', import.meta.url), 'utf8'), src = readFileSync(new URL('../studio-platform/menu-habits.js', import.meta.url), 'utf8');
  for (const m of src.matchAll(/(?:\[|\/, )'([a-z]+)', '[А-Я]/g)) assert.ok(new RegExp(`\\b${m[1]}: '<`).test(page), 'icon ' + m[1]);
  // each medicine the engine knows has its line
  for (const k of I.INTERACTION_RULES.map((r) => r.id)) assert.ok(H.MEDS[k], k);
  // the tests: an impossible number is not kept; low kidney function or high potassium → a doctor, not a menu; the units are converted
  assert.equal(make({ labAt: day, labs: { ldl: 400 } }).a.labs, undefined); assert.equal(make({ labAt: '2019-01-01', labs: { ldl: 4 } }).a.labs, undefined);
  const { stopsOf } = await import('../studio-platform/menu.js'), lab = (labs) => normalizeIntake({ ...base, labAt: day, labs }).a;
  assert.equal(stopsOf(lab({ egfr: 45 })).length, 1); assert.equal(stopsOf(lab({ potassium: 5.9 })).length, 1); assert.equal(stopsOf(lab({ egfr: 95, potassium: 4.2 })).length, 0);
  const r = H.labRows(lab({ vitd: { v: 18, u: 'ng/mL' }, hdl: 1.6 })); assert.deepEqual(r.l.map((x) => [x.k, x.s]).sort(), [['hdl', 0], ['vitd', 1]]); assert.equal(r.l.find((x) => x.k === 'vitd').lo, 20);
  assert.ok(H.condsOf(lab({ uric: 480 })).includes('gout'));
  // the specialist takes one away
  const v = make({ diet: 'vegan', goal: 'keep' }), k0 = v.l.sup[0].k; assert.ok(!lifeOf(v.a, v.d, { kcal: 1800, hasMenu: true, opts: { nosup: [k0] } }).sup.some((x) => x.k === k0));
});
await t('свободно хранене, труден час, храна извън менюто, кой има нужда от внимание', async () => {
  const { lifeOf } = await import('../studio-platform/menu-life.js'), { hardHour } = await import('../studio-platform/menu-habits.js'), { normalizeWeek } = await import('../studio-platform/menu-week.js');
  const A1 = (x) => normalizeIntake({ ...base, cond: [], meds: '', ...x }).a, free = (x, o) => makeMenu(A1(x), o).free;
  // the rule is Nutriin's own; the dish stays under it and the specialist may take it away
  assert.equal(free({}), '6.1'); assert.equal(makeMenu(A1({})).days[6][1].s, 'Обяд'); assert.ok(makeMenu(A1({})).days[6][1].d.length);
  for (const x of [{ cond: ['diabetes'] }, { cond: ['celiac'] }, { intol: ['nuts'] }, { hab: ['starve'] }]) assert.equal(free(x), undefined, JSON.stringify(x));
  assert.equal(free({}, { nofree: true }), undefined); assert.equal(makeMenu(A1({}), { nofree: true }).freeOk, true);
  // the hard hour: only who has said so; never where waiting with the food is a risk
  assert.deepEqual([hardHour(A1({ hab: ['evening'] })).from, hardHour(A1({ want: ['sweet'] })).from, hardHour(A1({}))], [20, 15, null]);
  assert.equal(hardHour(A1({ hab: ['evening'], meds: 'инсулин' })), null); assert.equal(hardHour(A1({ hab: ['evening'], w: 48, goal: 'keep' })), null);
  const a = A1({ hab: ['evening'], sleep: '5', wake: false, stress: '3', water: '0' }), d = menuUserData(a); assert.equal(lifeOf(a, d, { kcal: 1700, hasMenu: true }).sos.from, 20);
  assert.equal(normalizeWeek({ eaten: { days: 5, pct: 80, out: 260 } }).eaten.out, 260); assert.equal(normalizeWeek({ eaten: { out: -9 } }).eaten.out, 0);
  // the list: who needs a word, and why
  await api('POST', 'master/studio', { id: 'need', name: 'Н', pin: '12345' }, { 'X-Master-Key': 'm'.repeat(20) }); const H1 = { Authorization: 'Bearer ' + (await api('POST', 'admin/login', { studio: 'need', pin: '12345' })).d.token }, D = 864e5, now = Date.now();
  await api('POST', 'admin/settings', { studio: 'need', settings: { menu: 'on' } }, H1);
  const put = (p, { at = 2, seen = 1, week = null }) => { db.prepare('INSERT INTO menus (studio_id, phone, intake, intake_at, consent_at, draft_at, menu_at, seen_at) VALUES (?, ?, ?, 1, 1, 2, ?, ?)').run('need', p, JSON.stringify(A1({ goal: 'loss' })), now - at * D, seen); if (week) db.prepare('INSERT INTO menu_weeks (studio_id, phone, n, at, data) VALUES (?, ?, 1, ?, ?)').run('need', p, now - D, JSON.stringify({ at: now - D, ...week })); };
  put('1', {}); put('2', { at: 12 }); put('3', { at: 4, seen: 0 }); put('4', { week: { w: 70, chg: -1.6, adh: 40, energy: 3, hunger: 1 } }); put('5', { week: { w: 70, chg: -0.5, adh: 90, energy: 1, hunger: 1 } });
  const l = Object.fromEntries((await api('GET', 'admin/menus?studio=need', null, H1)).d.menus.map((m) => [m.phone, m.need]));
  assert.deepEqual(l, { 1: [], 2: ['Без седмичен преглед от 12 дни'], 3: ['Не е отворено менюто'], 4: ['Теглото намалява твърде бързо', 'Трудно спазва менюто', 'Ниска енергия'], 5: [] });
});
await t('measured in the studio first, the questionnaire later; a new measurement → the whole menu by it', async () => {
  const { bmrOf, menuUserData } = await import('../studio-platform/menu.js'), { readMeasure, BODY } = await import('../studio-platform/menu-body.js');
  assert.deepEqual(readMeasure({ w: '72,4', fat: '28' }), { m: { w: 72.4, fat: 28 } }); assert.equal(readMeasure({ w: 72, fat: 99 }).bad, 'fat'); assert.equal(readMeasure({ fat: 20 }).bad, 'w'); assert.equal(readMeasure({}).m, null);
  const src = readFileSync(new URL('../studio-menu.js', import.meta.url), 'utf8');   // the same numbers and limits on the phone
  for (const [k, [lo, hi]] of Object.entries(BODY)) assert.match(src, new RegExp(`\\['${k}', '[^']+', ${lo}, ${hi}\\]`), k);
  // more fat at the same weight → less energy; never more than 15% from Nutriin's own formula
  const n = normalizeIntake(base).a, e = (fat) => bmrOf(menuUserData(n, { fat })); assert.ok(e(22) > e(40)); assert.ok(e(60) >= e(0) * 0.84); assert.ok(e(5) <= e(0) * 1.16);
  const sid = 'body', O = async () => ({ Authorization: 'Bearer ' + (await api('POST', 'admin/login', { studio: sid, pin: '12345' })).d.token });
  await api('POST', 'master/studio', { id: sid, name: 'Nutriin', pin: '12345' }, { 'X-Master-Key': 'm'.repeat(20) });
  const B = await O(), set = (x) => api('POST', 'admin/settings', { studio: sid, settings: { menu: 'only', menuWeek: 'auto', pinLogin: true, ...x } }, B), adm = (sub, b = {}, H = B) => api('POST', 'admin/' + sub, { studio: sid, ...b }, H);
  await set({});
  const mk = (await adm('trainer', { name: 'Ива Диет', code: true })).d, T = { Authorization: 'Bearer ' + (await api('POST', 'admin/login', { studio: sid, pin: mk.code, t: mk.id })).d.token };
  const ph = '+359888700001', N = { name: 'Нова Клиентка', phone: ph, base: { sex: 'F', by: 1985, h: 168 }, x: { w: 78, fat: 36, mus: 27, visc: 11, water: 44 }, ok: true };
  assert.equal((await adm('menu-client', { ...N, ok: false }, T)).d.error, 'consent'); assert.equal((await adm('menu-client', { ...N, x: { w: 78, fat: 90 } }, T)).d.bad, 'fat');
  const made = (await adm('menu-client', N, T)).d; assert.match(made.pin, /^\d{4}$/); assert.equal((await adm('menu-client', N, T)).d.error, 'known');
  // only the PIN opens it: somebody who knows the phone gets nothing
  const hi = (pin) => api('POST', 'hello', { studio: sid, phone: ph, name: 'Нова Клиентка', terms: true, pin }); assert.equal((await hi(made.pin === '1111' ? '2222' : '1111')).d.token, undefined);
  const me = { studio: sid, phone: ph, token: (await hi(made.pin)).d.token }; assert.ok(me.token);
  const k = (await api('POST', 'menu/known', me)).d; assert.deepEqual([k.sex, k.by, k.h, k.w], ['F', 1985, 168, 78]);
  const row = async (H = T) => (await api('GET', `admin/menus?studio=${sid}`, null, H)).d; assert.equal((await row()).wait[0].phone, ph);   // the specialist's own
  // the answers: the menu is made from the measurement, high visceral fat is its own goal
  await api('POST', 'menu/intake', { ...me, a: { ...base, w: 75 }, consent: true });
  const get = async (H = T) => (await api('GET', `admin/menu?studio=${sid}&phone=` + encodeURIComponent(ph), null, H)).d;
  let c = await get(); assert.equal(c.opts.w, 78); assert.equal(c.opts.fat, 36); assert.equal(c.opts.visc, 11); assert.equal(c.scale.at(-1).mus, 27);
  assert.ok(menuUserData(n, c.opts).goal.includes('Изчистване на коремните мазнини'));
  // a new one before it is sent: made again when opened
  db.prepare("UPDATE client_body SET t = t - 172800000").run(); await adm('menu-body', { phone: ph, x: { w: 77, fat: 30 } }, T); c = await get(); assert.equal(c.opts.w, 77); assert.equal(c.opts.fat, 30); assert.equal(c.opts.visc, 11);   // what was not measured again stays
  await adm('menu-send', { phone: ph }, T); const m0 = (await api('POST', 'menu', me)).d.menu; assert.equal(m0.body.at(-1).w, 77); assert.equal(m0.body.at(0).by, undefined);
  // a small change: the same dishes; a big one: by itself and at once, mostly the same dishes, with a word why
  const wait = () => new Promise((r) => setTimeout(r, 4)); await wait();
  let r = (await adm('menu-body', { phone: ph, x: { w: 76.8, fat: 30 } }, T)).d; assert.equal(r.did, 'body'); const m1 = (await api('POST', 'menu', me)).d.menu; assert.deepEqual(m1.days, m0.days); assert.equal(m1.body.at(-1).w, 76.8); await wait();
  r = (await adm('menu-body', { phone: ph, x: { w: 70, fat: 42 } }, T)).d; assert.equal(r.did, 'sent'); assert.equal(r.opts.w0.w, 77); const m2 = (await api('POST', 'menu', me)).d.menu;
  assert.notEqual(m2.kcal, m0.kcal); assert.match(m2.rev.h, /новото измерване/); const ids = (m) => m.days.flat().map((x) => x.n), old = new Set(ids(m0)), kept = ids(m2).filter((x) => old.has(x)).length / ids(m2).length; console.log('  same dishes', Math.round(kept * 100) + '%', m0.kcal, '→', m2.kcal); assert.ok(kept > 0.4); await wait();
  // corrected the same day: one row, and the calories come back
  r = (await adm('menu-body', { phone: ph, x: { w: 77, fat: 30 } }, T)).d; assert.equal(r.scale.length, 2); assert.ok(Math.abs(r.draft.kcal - m0.kcal) <= 50); await wait();
  // changed by hand: never thrown away, the specialist is told
  const p = await adm('menu-portion', { phone: ph, day: 0, i: 1, p: 110 }, T); assert.equal(p.status, 200); await adm('menu-send', { phone: ph }, T); await wait();
  r = (await adm('menu-body', { phone: ph, x: { w: 70, fat: 42 } }, T)).d; assert.equal(r.did, 'ask'); assert.equal(r.draft.days[0][1].p, 110); assert.ok((await row()).menus[0].need.includes('Ново измерване'));
  r = (await adm('menu-make', { phone: ph, scale: true }, T)).d; assert.equal(r.opts.w, 70); assert.equal(r.opts.nb, undefined);
  await adm('menu-body', { phone: ph, del: r.scale.at(-1).t }, T); assert.equal((await get()).scale.length, 1);
  // another specialist sees nothing; a place without „auto“ waits for the approval
  const mk2 = (await adm('trainer', { name: 'Друг', code: true })).d, T2 = { Authorization: 'Bearer ' + (await api('POST', 'admin/login', { studio: sid, pin: mk2.code, t: mk2.id })).d.token }; assert.equal((await adm('menu-body', { phone: ph }, T2)).status, 404);
  await adm('menu-make', { phone: ph, scale: true }, T); await adm('menu-send', { phone: ph }, T); await set({ menuWeek: '' }); await wait(); const mine = async () => (await api('POST', 'menu', me)).d.menu, was = await mine(); assert.match(was.rev.h, /измерване/);   // after the hand-made ones too
  r = (await adm('menu-body', { phone: ph, x: { w: 64, fat: 22 } }, T)).d; assert.equal(r.did, 'draft'); assert.equal((await row()).menus[0].body, true); assert.equal((await mine()).kcal, was.kcal); await adm('menu-send', { phone: ph }, T); assert.ok((await mine()).rev.at > was.rev.at);
  await wait(); await adm('menu-send', { phone: ph }, T); assert.equal((await mine()).rev, undefined);   // said once
  // weighed on a studio's scale: read at the next opening, without anybody typing it
  await set({ scales: ['ergoline'] }); cards.ergoline = [{ t: Date.now() + 5, w: 74, fat: 33, muscle: 26.1, visc: 9 }]; await wait(); await wait();
  db.prepare("UPDATE menus SET opts = json_set(opts, '$.looked', 1) WHERE studio_id = ?").run(sid); const m3 = (await api('POST', 'menu', me)).d.menu; assert.equal(m3.body.at(-1).w, 74); assert.equal(m3.kcal === r.draft.kcal, false); assert.equal(m3.body.at(-1).mus, 26.1);
  // somebody who signs up alone with a phone that was weighed in a studio sees nothing, until the specialist says it is the same person
  const own = (await api('POST', 'hello', { studio: sid, phone: '+359888700002', name: 'Някой', terms: true, pin: '4321', t: mk.id })).d, me2 = { studio: sid, phone: '+359888700002', token: own.token };
  assert.equal((await api('POST', 'menu/known', me2)).d.w, undefined); let z = (await adm('menu-body', { phone: me2.phone }, T)).d; assert.equal(z.link, true); assert.equal(z.scale.length, 0);
  z = (await adm('menu-body', { phone: me2.phone, link: true }, T)).d; assert.equal(z.link, false); assert.equal(z.scale.at(-1).w, 74); assert.equal((await api('POST', 'menu/known', me2)).d.w, 74);
  // „Изтрий данните ми“: nothing is left
  await api('POST', 'forget', me); assert.equal(db.prepare('SELECT (SELECT COUNT(*) FROM client_body WHERE phone = ?1) + (SELECT COUNT(*) FROM client_base WHERE phone = ?1) AS n').get(ph).n, 0);
});

await t('a question to the specialist: who sees it, who is told, the answer, the limit, nothing left after „Изтрий данните ми“', async () => {
  const { SENDS } = await import('../studio-platform/menu-talk.js'), sid = 'talk', login = async (pin, t) => ({ Authorization: 'Bearer ' + (await api('POST', 'admin/login', { studio: sid, pin, ...(t ? { t } : {}) })).d.token });
  await api('POST', 'master/studio', { id: sid, name: 'Nutriin', pin: '12345' }, { 'X-Master-Key': 'm'.repeat(20) });
  const O = await login('12345'), set = (x) => api('POST', 'admin/settings', { studio: sid, settings: { menu: 'only', pinLogin: true, ...x } }, O), adm = (b, H) => api('POST', 'admin/menu-talk', { studio: sid, ...b }, H);
  const sent = [], real = globalThis.fetch; globalThis.fetch = async (u, o) => (String(u).includes('resend') ? (sent.push(JSON.parse(o.body)), Response.json({ id: '1' })) : real(u, o)); env.RESEND_API_KEY = 'x';
  try {
    await set({}); const mk = async (name) => { const x = (await api('POST', 'admin/trainer', { studio: sid, name, code: true }, O)).d; return { id: x.id, H: await login(x.code, x.id) }; }, one = await mk('Ива Диет'), two = await mk('Друг Човек');
    db.prepare("INSERT OR REPLACE INTO trainer_page (studio_id, id, slug, data, email) VALUES (?, ?, 'iva', '{}', 'iva@example.com')").run(sid, one.id);
    const join = async (ph, t) => ({ studio: sid, phone: ph, token: (await api('POST', 'hello', { studio: sid, phone: ph, name: 'Тайна Клиентка', terms: true, pin: '4321', ...(t ? { t } : {}) })).d.token });
    const a = await join('+359888800001', one.id), b = await join('+359888800002'), say = (me, t, k) => api('POST', 'menu/talk', { ...me, ...(t === undefined ? {} : { t }), ...(k ? { k } : {}) });
    assert.equal((await say(a, 'Здравейте')).status, 404);   // off by default
    await set({ menuTalk: true, noticeEmail: 'owner@example.com' }); const pub = (await api('GET', `config?studio=${sid}`)).d; assert.equal(pub.menuTalk, true); assert.equal(pub.noticeEmail, undefined);
    assert.equal((await say({ ...a, token: 'x' }, 'Здравейте')).status, 401); assert.equal((await say(a, ' ')).status, 400);
    const r = (await say(a, 'Искам <b>друга</b> закуска')).d; assert.equal(r.l.length, 1); assert.ok(!/[<>]/.test(r.l[0].t)); assert.equal((await say(a, 'Мнение за специалиста', 'own')).d.l[1].k, 'own'); await say(b, 'Кога ще е готово?', 'own');
    assert.deepEqual(sent.map((x) => x.to[0]), ['iva@example.com', 'owner@example.com']); assert.ok(sent.every((x) => x.subject.includes('имате въпрос от клиент') && !/закуска|Мнение|Тайна|359/.test(JSON.stringify(x)))); assert.ok(sent[1].html.includes('admin=1'));   // once in two hours; not a word of it
    const list = async (H) => { const d = (await api('GET', `admin/menus?studio=${sid}`, null, H)).d; return Object.fromEntries([...d.menus, ...d.wait].map((x) => [x.phone, (x.need || [])[0] || ''])); };
    assert.deepEqual(await list(one.H), { [a.phone]: 'Чака отговор' }); assert.deepEqual(await list(O), { [a.phone]: 'Чака отговор', [b.phone]: 'Чака отговор' }); assert.deepEqual(await list(two.H), {});
    assert.equal((await adm({ phone: a.phone }, two.H)).status, 404); assert.equal((await adm({ phone: b.phone, t: 'Здравейте' }, one.H)).status, 404);
    assert.deepEqual((await adm({ phone: a.phone, k: 'own' }, one.H)).d.l.map((x) => x.t), ['Искам b друга /b закуска']);   // what is written to the owner is not theirs to see
    const ans = (await adm({ phone: a.phone, t: 'Ще го променя.', k: 'own' }, one.H)).d; assert.equal(ans.l.at(-1).by, 'Ива Диет'); assert.ok(!ans.l.some((x) => x.w)); assert.deepEqual(await list(one.H), { [a.phone]: '' }); assert.equal((await list(O))[a.phone], 'Чака отговор');
    assert.equal((await adm({ phone: a.phone, done: true, k: 'own' }, O)).d.l.filter((x) => x.w).length, 0); assert.equal((await list(O))[a.phone], '');
    assert.ok((await api('POST', 'mine', a)).d.talkAt > 0); assert.equal((await api('POST', 'mine', b)).d.talkAt, 0); assert.equal((await say(a)).d.l.length, 3);
    // the owner is told when the specialist is silent for two days
    await say(a, 'Още чакам'); assert.equal((await list(O))[a.phone], ''); db.prepare("UPDATE menu_talk SET at = at - 260000000 WHERE phone = ? AND done = 0").run(a.phone); assert.equal((await list(O))[a.phone], 'Без отговор от специалиста');
    for (let i = 0; i < SENDS + 2; i++) await say(b, 'Въпрос ' + i); assert.equal((await say(b, 'още')).status, 429); assert.equal((await say(b)).d.l.length, SENDS); assert.equal((await adm({ phone: b.phone, t: 'Отговор' }, O)).status, 200);   // the limit is the client's
    await api('POST', 'forget', a); assert.equal(db.prepare('SELECT COUNT(*) n FROM menu_talk WHERE phone = ?').get(a.phone).n, 0);
  } finally { globalThis.fetch = real; delete env.RESEND_API_KEY; }
});

await t('moving to the app Nutriin: its own questionnaire is filled, the scale and the tests go along, nothing else', async () => {
  const { parcelOf } = await import('../studio-platform/menu-move.js'), { normalizeHandoff, prefillFor, handoffToFacts, handoffPreview } = await import('../handoff.js'), { normalizeFact } = await import('../enrichment.js');
  const html = readFileSync(new URL('../questionnaire2.html', import.meta.url), 'utf8'), groups = new Function('return ' + /const CONDITION_GROUPS = (\{[\s\S]*?\n {8}\});/.exec(html)[1])();
  const Q = Object.fromEntries([...html.matchAll(/^\s*(\{ "id": ".*\}),?\s*$/gm)].map((m) => JSON.parse(m[1])).map((q) => [q.id, q.options]));
  const all = { ...base, cond: ['diabetes', 'bp', 'cholesterol', 'gout', 'reflux', 'celiac', 'pcos', 'thyroid', 'anemia', 'menopause', 'liver', 'ibs'], intol: ['lactose', 'nuts'], meds: 'Метформин', note: 'Работя на смени', sleep: '6', wake: true, stress: 'high', water: '1', hab: ['over', 'drinks', 'alcohol'], labs: { ldl: { v: 4.1 }, vitd: { v: 18, u: 'ng/mL' } }, labAt: new Date().toISOString().slice(0, 10) };
  for (const [who, x] of [['woman', all], ['man', { ...base, sex: 'M', by: 1996, h: 182, w: 90, goal: 'muscle' }], ['vegan', { ...base, diet: 'vegan', intol: [] }], ['woman 60', { ...base, by: 1966, cond: ['menopause'] }]]) {
    const { a } = normalizeIntake({ ...base, ...x }); assert.ok(a, who);
    const ph = { steps: 9000 }, h = normalizeHandoff(JSON.parse(JSON.stringify(parcelOf({ a: { ...a, ph }, scale: [{ t: Date.now() - 864e5, w: 71.3, fat: 31.2, mus: 27, visc: 8 }], weeks: [1, 2], client: { name: 'Ана', email: 'ana@example.com', phone: '+359888000111' }, w: 71.3 })))), p = prefillFor(h);
    assert.equal(p.weight, '71.3'); assert.equal(p.name, 'Ана'); assert.ok(!/359888|9000|steps/.test(JSON.stringify(h)), who);
    for (const [k, v] of Object.entries(p)) {
      if (k === 'healthConditions_other' || k === 'medicationsDetails' || k.endsWith('непоносимост')) continue;
      if (k.startsWith('healthConditions_')) { assert.ok(groups[k.slice(17)].includes(v), `${who}: ${k} = ${v}`); continue; }
      assert.ok(Q[k], `${who}: no question ${k}`); for (const y of Q[k].length ? [].concat(v) : []) assert.ok(Q[k].includes(y), `${who}: ${k} = ${y}`);   // the exact words of an answer there
    }
    const facts = handoffToFacts(h).map(normalizeFact); assert.ok(facts.length >= 4 && facts.every(Boolean)); assert.equal(facts.filter((f) => f.kind === 'biomarker').length, who === 'woman' ? 2 : 0);
    assert.ok(handoffPreview(h).lines.includes('1 измерване'));
    if (who === 'woman') { assert.match(p.additionalNotes, /на смени/); assert.match(p.additionalNotes, /Подагра/); assert.equal(p.medicationsDetails, 'Метформин'); assert.match(p.dietDislike, /лактоза, ядки/); }
  }
  assert.equal(normalizeHandoff({ source: 'nutriin_menu', answers: { name: 'x' } }), null);
  // only when it is on, only the client's own
  const me = { studio: 'food', phone: '+359888800009', token: (await api('POST', 'hello', { studio: 'food', phone: '+359888800009', name: 'Ани', terms: true, pin: '4321' })).d.token };
  await api('POST', 'menu/intake', { ...me, a: base, consent: true }); assert.equal((await api('POST', 'menu/move', me)).status, 404);
});

await t('what the specialists pay: active clients counted once a month, the bill, late = no new menus, only the owner marks it', async () => {
  const { feeOf, nextMonth, billOf } = await import('../studio-platform/menu-bill.js'), sid = 'fee';
  assert.deepEqual([0, 1, 3, 4, 10, 30, 100].map(feeOf), [0, 9, 9, 10.5, 19.5, 49.5, 154.5]); assert.equal(nextMonth('2026-12'), '2027-01'); assert.equal(normalizeSettings({ menuFee: '2027-13' }).menuFee, '');
  await api('POST', 'master/studio', { id: sid, name: 'Nutriin', pin: '12345' }, { 'X-Master-Key': 'm'.repeat(20) });
  const login = async (pin, t) => ({ Authorization: 'Bearer ' + (await api('POST', 'admin/login', { studio: sid, pin, ...(t ? { t } : {}) })).d.token }), O = await login('12345');
  const set = (x) => api('POST', 'admin/settings', { studio: sid, settings: { menu: 'only', pinLogin: true, menuWeek: 'auto', ...x } }, O), adm = (sub, b, H) => api('POST', 'admin/' + sub, { studio: sid, ...b }, H), bill = (H, q = '') => api('GET', `admin/menu-bill?studio=${sid}${q}`, null, H);
  const mk = async (name) => { const x = (await adm('trainer', { name, code: true }, O)).d; return { id: x.id, H: await login(x.code, x.id) }; };
  await set({}); const one = await mk('Ива Диет'), two = await mk('Друг Човек'), cur = new Date().toISOString().slice(0, 7), back = (k) => { const d = new Date(Date.UTC(Number(cur.slice(0, 4)), Number(cur.slice(5)) - 1 - k, 15)); return d.toISOString().slice(0, 7); };
  assert.equal((await bill(one.H)).status, 404); assert.equal((await api('GET', `admin/state?studio=${sid}`, null, one.H)).d.fee, '');   // off: nothing is counted
  await set({ menuFee: back(3), menuFeeHow: 'IBAN BG00' }); const pub = JSON.stringify((await api('GET', `config?studio=${sid}`)).d); assert.ok(!/menuFee|IBAN/.test(pub), 'the clients know nothing');
  const join = async (ph, t) => { const me = { studio: sid, phone: ph, token: (await api('POST', 'hello', { studio: sid, phone: ph, name: 'Клиент', terms: true, pin: '4321', ...(t ? { t } : {}) })).d.token }; await api('POST', 'menu/intake', { ...me, a: base, consent: true }); return me; };
  const a = await join('+359888700001', one.id), b = await join('+359888700002'), open = async (c, H) => (await api('GET', `admin/menu?studio=${sid}&phone=${encodeURIComponent(c.phone)}`, null, H)).d, send = async (c, H) => adm('menu-send', { phone: c.phone, v: (await open(c, H)).draftAt }, H);
  assert.equal((await send(a, one.H)).status, 200); assert.equal((await send(a, one.H)).status, 200); assert.equal((await send(b, O)).status, 200);   // twice is one; the owner's own client is nobody's bill
  let d = (await bill(one.H)).d; assert.deepEqual([d.now.n, d.now.sum, d.late, d.how], [1, 9, false, 'IBAN BG00']); assert.equal((await bill(two.H)).d.now.sum, 0);
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM menu_active').all()).includes('888700001')); await adm('menu-release', { phone: a.phone }, one.H); assert.equal((await bill(one.H)).d.now.n, 1);   // leaving the group does not make it cheaper
  await adm('menu-trainer', { phone: a.phone, trainer: two.id }, O); await send(a, two.H); assert.equal((await bill(two.H)).d.now.n, 0); await adm('menu-trainer', { phone: a.phone, trainer: one.id }, O);
  // last month: to be paid by the 10th; the month before it is late
  const put = (m, n) => { for (let i = 0; i < n; i++) db.prepare('INSERT INTO menu_active VALUES (?, ?, ?, ?, 1)').run(sid, m, 'x' + i, one.id); }, studio = { id: sid, settings: normalizeSettings({ menuFee: back(3) }) };
  put(back(1), 5); const at = (day) => billOf(env, studio, one.id, Date.parse(`${cur}-${day}T12:00:00Z`));
  assert.deepEqual([(await at('10')).late, (await at('11')).late, (await at('05')).list[0].sum], [false, true, 12]); assert.equal((await at('05')).list[0].due, `${cur}-10`);
  put(back(4), 9); assert.equal((await at('05')).late, false);   // before the fee began
  put(back(2), 1); d = (await bill(one.H)).d; assert.equal(d.late, true); assert.equal((await api('GET', `admin/state?studio=${sid}`, null, one.H)).d.fee, 'late');
  assert.equal((await send(a, one.H)).status, 402); assert.equal((await adm('menu-client', { name: 'Нова', phone: '0888700009', ok: true }, one.H)).status, 402);
  assert.ok((await api('POST', 'menu', a)).d.menu, 'the client keeps the menu'); assert.equal((await send(a, O)).status, 200); await join('+359888700003', one.id);   // the owner can; a client from the link is not turned away
  // a week that goes by itself waits as well
  db.prepare('UPDATE menus SET menu_at = menu_at - 800000000, draft_at = draft_at - 800000000, intake_at = intake_at - 800000000 WHERE studio_id = ?').run(sid); const wk = (me) => api('POST', 'menu/week', { ...me, a: { adh: 'all', hunger: 1, energy: 1, hard: 'none' } });
  for (const r of db.prepare('SELECT phone, menu FROM menus WHERE studio_id = ? AND menu_at > 0').all(sid)) { const m = JSON.parse(r.menu); if (m.week) { m.week.at -= 800000000; db.prepare('UPDATE menus SET menu = ? WHERE studio_id = ? AND phone = ?').run(JSON.stringify(m), sid, r.phone); } }
  const w1 = await wk(a), w2 = await wk(b); assert.deepEqual([w1.status, w2.status], [200, 200], JSON.stringify([w1.d, w2.d])); assert.deepEqual([w1.d.next, w2.d.next], [true, false]);
  // who marks it
  assert.equal((await adm('menu-bill', { t: one.id, month: back(2), paid: true }, one.H)).status, 403); assert.equal((await adm('menu-bill', { t: one.id, month: cur, paid: true }, O)).status, 400);
  const all = (await bill(O)).d.all; assert.deepEqual([all[one.id].owes, all[one.id].late, all[two.id].owes], [21, true, 0]);
  for (const m of [back(1), back(2)]) d = (await adm('menu-bill', { t: one.id, month: m, paid: true }, O)).d; assert.equal(d.late, false); assert.ok(d.list[0].paid); assert.equal((await send(a, one.H)).status, 200);
  put(back(2), 0); d = (await adm('menu-bill', { t: one.id, month: back(2), paid: false }, O)).d; assert.ok(!d.list[1].paid); d = (await adm('menu-bill', { t: one.id, free: true }, O)).d; assert.deepEqual([d.free, d.late, d.now.sum], [true, false, 0]);
  assert.equal((await adm('menu-bill', { t: one.id, free: false }, O)).d.now.sum, 9);
});

console.log(`\nМоето меню: ${n} проверки`);
