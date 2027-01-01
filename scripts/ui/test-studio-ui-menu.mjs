// „Моето меню“ на екрана: въпросник → специалистът съставя и изпраща → Днес, Седмица, Пазаруване, ястие, смяна. UI_SCHEME=dark за тъмна.
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
const server = createServer((rq, rs) => {
  const p = decodeURIComponent(new URL(rq.url, 'http://x').pathname);
  try { const b = readFileSync(join(ROOT, p.replace(/^\/+/, '').replace(/\.\.+/g, ''))); rs.writeHead(200, { 'Content-Type': TYPES[p.slice(p.lastIndexOf('.'))] || 'application/octet-stream' }); rs.end(b); }
  catch (_) { rs.writeHead(404); rs.end(); }
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const PAGE = `http://127.0.0.1:${server.address().port}/studio.html`;
const { chromium } = createRequire(process.env.PLAYWRIGHT_MODULES ? process.env.PLAYWRIGHT_MODULES + '/' : import.meta.url)('playwright');
const { handleStudioApi } = await import('../../studio-platform/index.js');
const DARK = process.env.UI_SCHEME === 'dark', TAG = DARK ? 'dark' : 'light';
const OUT = process.env.UI_SHOTS || join(tmpdir(), 'studio-ui-shots');
mkdirSync(OUT, { recursive: true });

const db = new DatabaseSync(':memory:');
db.exec(readFileSync(join(ROOT, 'studio-platform/schema.sql'), 'utf8'));
const stmt = (sql, args = []) => ({ bind: (...a) => stmt(sql, a), first: async () => db.prepare(sql).get(...args) ?? null,
  all: async () => ({ results: db.prepare(sql).all(...args) }), run: async () => ({ meta: { changes: db.prepare(sql).run(...args).changes } }) });
const kv = new Map();
const env = { STUDIO_DB: { prepare: (s) => stmt(s), batch: async (l) => { for (const s of l) await s.run(); } },
  page_content: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => kv.set(k, v), delete: async (k) => kv.delete(k) }, STUDIO_MASTER_KEY: 'm'.repeat(20), STUDIO_SECRET_KEY: 's'.repeat(44) };
const now = Date.now(), body = [{ t: now - 42 * 864e5, w: 74.1, fat: 33 }, { t: now - 864e5, w: 71.3, fat: 31.2 }];
globalThis.fetch = async (u) => (String(u).endsWith('/v1/card/find') ? Response.json({ ok: true, url: 'https://license.biocode-bg.com/c/abc' }) : /\/v1\/history\//.test(u) ? Response.json({ ok: true, body, sessions: [] }) : new Response('{}', { status: 404 }));
const raw = (method, path, b, headers = {}) => handleStudioApi(new Request('https://w/api/s/' + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: method === 'GET' ? undefined : b }), env, { waitUntil: (p) => p });
const call = async (method, path, b, h) => (await raw(method, path, JSON.stringify(b), h)).json();
await call('POST', 'master/studio', { id: 'food', name: 'Център за хранене', pin: '12345' }, { 'X-Master-Key': 'm'.repeat(20) });
const A = { Authorization: 'Bearer ' + (await call('POST', 'admin/login', { studio: 'food', pin: '12345' })).token };
const h = [['08:00', '20:00']];
const MODE = process.env.MENU_MODE || 'first';
await call('POST', 'admin/settings', { studio: 'food', settings: { brand: { name: 'Център за хранене', color: '#2E8B57' }, address: 'ул. Примерна 1', slot: { minutes: 30 }, pinLogin: true, xems: 'xbody', menu: MODE,
  hours: { mon: h, tue: h, wed: h, thu: h, fri: h, sat: h, sun: h } } }, A);

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined });
const newCtx = () => browser.newContext({ reducedMotion: 'reduce', colorScheme: DARK ? 'dark' : 'light', viewport: { width: 390, height: 844 } });
const hits = [];
const serve = async (route) => {
  const u = new URL(route.request().url());
  if (!u.pathname.startsWith('/api/s/')) { await route.fulfill({ status: 404, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' }); return; }
  const m = route.request().method();
  hits.push(u.pathname.slice(7));
  const r = await raw(m, u.pathname.slice(7) + u.search, m === 'GET' ? undefined : route.request().postData(), { authorization: route.request().headers().authorization || '' });
  await route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: Buffer.from(await r.arrayBuffer()) });
};
const ctx = await newCtx(), actx = await newCtx();   // the client's phone and the specialist's
for (const c of [ctx, actx]) { c.setDefaultTimeout(8000); await c.route('https://**/*', serve); }
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const shot = (n, full = true) => page.screenshot({ path: join(OUT, `menu-${n}-${TAG}.png`), fullPage: full });
const noSideScroll = async (w) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.sheet')].every((x) => x.scrollWidth <= x.clientWidth + 1)), 'side scroll: ' + w);
const chip = (t) => page.locator('.sheet .xchip', { hasText: new RegExp(`^${t}$`) }).click();
const next = () => page.click('.sheet [data-q=next]');

await page.goto(PAGE + '?s=food');
await page.fill('#onb-name', 'Мария Иванова'); await page.fill('#onb-phone', '0888111222'); await page.fill('#onb-pin', '4321'); await page.check('#onb-terms');
await shot('0-signup', false);
await page.click('#onb-go');
if (MODE === 'on') { await page.waitForSelector('#menu-entry:not(.hidden)'); assert.ok(await page.isVisible('#cal-card')); await shot('1-home-on', false); await page.click('#menu-entry'); }
await page.waitForSelector('[data-mn=ask]');
assert.equal(await page.isVisible('#cal-card'), false);
await shot('1-empty', false);
await page.click('[data-mn=ask]');
await next(); assert.match(await page.textContent('#mn-err'), /пол/);
await chip('Жена'); await page.fill('[data-f=by]', String(new Date().getFullYear() - 34)); await page.fill('[data-f=h]', '168'); await page.fill('[data-f=w]', '72,5');
await shot('2-q1', false); await noSideScroll('q1'); await next();
await chip('Отслабване'); await page.fill('[data-f=tw]', '45'); await chip('Предимно седя'); await chip('1–2 пъти'); await next();
assert.match(await page.textContent('#mn-err'), /между/); await page.fill('[data-f=tw]', '65'); await shot('2-q2', false); await next();
await chip('4'); await chip('Да'); await chip('Вегетарианско'); await shot('2-q3', false); await next();
assert.equal(await page.locator('.sheet .xchip', { hasText: 'Риба и морски' }).count(), 0);   // a vegetarian is not asked about fish
await page.click('.sheet [data-q=back]'); await chip('Ям всичко'); await next();
await chip('Лактоза'); await page.fill('[data-f=avoid]', 'гъби'); await shot('2-q4', false); await next();
assert.equal(await page.locator('.sheet .xchip', { hasText: 'Менопауза' }).count(), 0);   // 34 years
await chip('Високо кръвно налягане'); await page.fill('[data-f=meds]', 'еналаприл'); await next();
assert.match(await page.textContent('#mn-err'), /съгласието/); await page.check('#mn-ok'); await shot('2-q5', false); await noSideScroll('q5'); await next();
await page.waitForSelector('text=Менюто се подготвя'); await shot('3-wait', false);

const ad = await actx.newPage(); ad.on('pageerror', (e) => errors.push('admin: ' + e.message));
await ad.goto(PAGE + '?s=food&admin'); await ad.waitForTimeout(600);
await ad.waitForSelector('.pin input'); await ad.keyboard.type('12345'); await ad.waitForSelector('.adm .tabs');
await ad.click('.adm [data-tab=clients]');  await ad.waitForTimeout(400); await ad.screenshot({ path: join(OUT, 'dbg.png') }); await ad.click('[data-clseg=menus]'); await ad.waitForSelector('[data-mc]');
const ashot = async (n) => { await ad.evaluate(() => { const x = document.getElementById('adm'); x.style.position = 'absolute'; x.style.height = 'auto'; x.style.overflow = 'visible'; x.style.inset = '0 0 auto 0'; document.body.style.overflow = 'visible'; }); await ad.screenshot({ path: join(OUT, `menu-${n}-${TAG}.png`), fullPage: true }); };
await ashot('4-adm-list'); await ad.click('[data-mc]'); await ad.waitForSelector('[data-ma=make]'); await ashot('4-adm-answers');
await ad.click('[data-ma=make]'); await ad.waitForSelector('[data-ma=send]'); await ashot('4-adm-menu');
const fold = async () => { if (!(await ad.isVisible('#ma-w'))) await ad.click('[data-fold=set] summary'); };
await fold(); await ashot('4-adm-settings'); await ad.click('[data-ma=calc]'); await ad.screenshot({ path: join(OUT, `menu-4-adm-info-${TAG}.png`) }); await ad.click('[data-ix]');
assert.equal(await ad.inputValue('#ma-w'), '71,3');
const k0 = await ad.inputValue('#ma-k');
await ad.fill('#ma-w', '90'); await ad.click('[data-ma=apply]'); await ad.waitForFunction((k) => document.getElementById('ma-k') && document.getElementById('ma-k').value !== k, k0);   // another weight → its own calories
await ad.click('[data-ma=scale]'); await ad.waitForFunction((k) => document.getElementById('ma-k') && document.getElementById('ma-k').value === k, k0);
await ad.fill('#ma-x', 'нахут'); await ad.click('[data-md="1"]'); assert.equal(await ad.inputValue('#ma-x'), 'нахут'); await ad.click('[data-md="0"]');   // typed, another day: it stays
await ad.fill('#ma-n', 'Пийте вода преди всяко хранене.'); await ad.click('[data-mm="1"]'); await ad.waitForSelector('.sheet [data-alt]'); await ad.screenshot({ path: join(OUT, `menu-4-adm-dish-${TAG}.png`) });
const other = await ad.textContent('.sheet [data-alt="0"] b'); await ad.click('.sheet [data-alt="0"]'); await ad.waitForSelector(`[data-mm="1"] >> text=${other}`);
assert.equal(await ad.inputValue('#ma-n'), 'Пийте вода преди всяко хранене.');
await ad.click('[data-ma=send]'); await ad.waitForSelector('text=Изпратено ·');
assert.equal(await ad.evaluate(() => document.getElementById('adm').scrollWidth <= innerWidth), true, 'admin: side scroll');

// the menu comes by itself: the client opens the app again — with the hours' answer, no waiting
await page.reload(); if (MODE === 'on') { await page.waitForSelector('#menu-entry >> text=kcal'); await page.click('#menu-entry'); }
await page.waitForSelector('.mn-ring'); await noSideScroll('today');
await page.click('[data-eat="0"]'); assert.equal(await page.getAttribute('[data-eat="0"]', 'aria-pressed'), 'true'); await shot('5-today');
const first = await page.textContent('[data-meal$=".1"] b');
await page.click('[data-meal$=".1"]'); await page.waitForSelector('.sheet .mn-rec'); await shot('6-dish', false); await noSideScroll('dish');
await page.click('.sheet [data-alt]'); await page.click('.sheet .btn.quiet[data-close], .sheet [data-close]');
assert.notEqual(await page.textContent('[data-meal$=".1"] b'), first);
await page.click('[data-tab2=week]'); await page.click('[data-day="2"]'); await shot('7-week');
await page.click('[data-tab2=shop]'); await page.click('[data-buy] >> nth=0'); await shot('8-shop'); await noSideScroll('shop');
const before = hits.filter((x) => x.startsWith('menu')).length;
await page.reload(); await page.waitForSelector(MODE === 'first' ? '.mn-ring' : '#menu-entry:not(.hidden)'); await page.waitForTimeout(500);
if (MODE === 'on') await page.click('#menu-entry');
assert.equal(await page.getAttribute('[data-eat="0"]', 'aria-pressed'), 'true');
assert.equal(hits.filter((x) => x.startsWith('menu')).length, before, 'a reopened app asks the server again only after hours');
await page.click('[data-mn=info]'); await shot('9-info', false); await page.click('[data-ix]');
await page.click('[data-mn=cal]'); assert.equal(await page.isVisible('#cal-card'), true); await shot('9-hours', false); await page.click('#menu-entry'); assert.equal(await page.isVisible('.mn-ring'), true);
// another menu while the first one is on the phone: it is there at the next opening, one request for it
const k1 = await page.evaluate(() => JSON.parse(localStorage.getItem('studio:food:menu:state')).menuAt);
await fold(); await ad.click('[data-ma=other]'); await ad.waitForTimeout(600); await ad.click('[data-ma=send]'); await ad.waitForTimeout(600);
const n1 = hits.filter((x) => x === 'menu').length;
await page.reload(); await page.waitForFunction((t) => JSON.parse(localStorage.getItem('studio:food:menu:state')).menuAt > t, k1);
await page.waitForTimeout(400); assert.equal(hits.filter((x) => x === 'menu').length, n1 + 1);
// the trainers: Настройки → Треньори → a code, shown once → the client in the group → the trainer's own screen
await ad.click('.adm [data-tab=settings]'); await ad.click('#s-coach summary'); await ad.click('#a-coach [data-t=""]');
await ad.fill('#mt-n', 'Иван Петров'); await ad.fill('#mt-p', 'XBody Младост'); await ad.click('[data-k=save]'); await ad.waitForSelector('.mn-code');
const code = (await ad.textContent('.mn-code')).replace(/\D/g, ''); assert.equal(code.length, 6); await ad.waitForTimeout(300); await ad.screenshot({ path: join(OUT, `menu-T1-code-${TAG}.png`) });
await ad.keyboard.press('Escape'); if (await ad.isVisible('.mn-code')) await ad.click('.sheet [data-close], .sheet .x');
await ad.click('.adm [data-tab=clients]'); await ad.click('[data-clseg=menus]'); await ad.waitForSelector('#ma-f'); await ad.click('[data-mc]'); await ad.waitForSelector('[data-fold=set]'); await fold();
await ad.selectOption('#ma-t', { index: 1 }); await ad.waitForSelector('.mn-who >> text=Иван Петров'); await ashot('T2-owner');
const tctx = await newCtx(); tctx.setDefaultTimeout(8000); await tctx.route('https://**/*', serve);
const tr = await tctx.newPage(); tr.on('pageerror', (e) => errors.push('trainer: ' + e.message));
await tr.goto(PAGE + '?s=food&trainer'); await tr.waitForSelector('.pin input'); assert.equal(await tr.locator('.pin input').count(), 6); await tr.screenshot({ path: join(OUT, `menu-T3-login-${TAG}.png`) });
await tr.keyboard.type(code); await tr.waitForSelector('[data-mc]'); assert.equal(await tr.isVisible('.adm .tabs'), false); await tr.screenshot({ path: join(OUT, `menu-T4-list-${TAG}.png`) });
await tr.click('[data-mc]'); await tr.waitForSelector('[data-ma=send]'); assert.equal(await tr.textContent('[data-ma=send]'), 'Изпрати за одобрение');
const all = await tr.textContent('#a-body'); assert.ok(!/еналаприл|кръвно/.test(all)); await tr.click('[data-fold=ans] summary'); await tr.screenshot({ path: join(OUT, `menu-T5-answers-${TAG}.png`), fullPage: true });
await tr.click('[data-fold=ans] summary'); await tr.click('[data-mm="1"]'); await tr.waitForSelector('.mn-por'); const kc = await tr.textContent('.sheet .mn-k');
await tr.click('.sheet [aria-label="Повече"]'); await tr.waitForSelector('.mn-por >> text=110%'); assert.notEqual(await tr.textContent('.sheet .mn-k'), kc); await tr.waitForTimeout(300); await tr.screenshot({ path: join(OUT, `menu-T6-edit-${TAG}.png`) });
await tr.click('[data-find]'); await tr.waitForSelector('#ma-q'); await tr.waitForTimeout(300); await tr.screenshot({ path: join(OUT, `menu-T7-find-${TAG}.png`) });
const pick = await tr.textContent('#ma-r [data-n] >> nth=0 >> b'); await tr.fill('#ma-q', pick.slice(0, 8)); await tr.click('#ma-r [data-n] >> nth=0'); await tr.waitForSelector(`[data-mm="1"] >> text=${pick}`);
await tr.fill('#ma-n', 'Браво!'); await tr.click('[data-ma=send]'); await tr.waitForSelector('.mn-s >> text=Чака одобрение');
assert.equal(await tr.evaluate(() => document.getElementById('adm').scrollWidth <= innerWidth), true, 'trainer: side scroll');
// the owner still looks at the old one: no silent overwrite; then approves
await ad.click('[data-ma=send]'); await ad.waitForSelector('text=Менюто вече е променено'); assert.equal(await ad.inputValue('#ma-n'), 'Браво!');
await ad.click('[data-ma=list]'); await ad.waitForSelector('text=За одобрение'); await ashot('T8-list'); await ad.click('[data-mc]'); await ad.click('[data-ma=send]'); await ad.waitForSelector('.mn-s >> text=Изпратено ·');
await page.reload(); if (MODE === 'on') { await page.waitForSelector('#menu-entry >> text=kcal'); await page.click('#menu-entry'); } await page.waitForSelector('text=Браво!');
await page.evaluate(() => StudioMenu.refresh()); await page.click('.mn-h [data-mn=ask]'); await page.waitForSelector('.sheet [data-f=coach]'); assert.match(await page.textContent('.sheet [data-f=coach] option:checked'), /Иван Петров/); await shot('T9-ask', false);
await tr.reload(); await tr.waitForSelector('[data-mc]');   // stays signed in
assert.deepEqual(errors, []);
console.log('✓ Моето меню на екрана', TAG, MODE, '→', OUT);
await browser.close(); server.close();
