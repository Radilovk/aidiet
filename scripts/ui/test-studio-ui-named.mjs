// Меню само за избрани клиенти (menu: named): включва се поименно от админа; за останалите студиото е без меню. UI_SCHEME=dark за тъмна.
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
const raw = (method, path, b, headers = {}) => handleStudioApi(new Request('https://w/api/s/' + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: method === 'GET' ? undefined : b }), env, { waitUntil: (p) => p }, { ai: async (prompt, kind) => { await new Promise((ok) => setTimeout(ok, 350)); return kind === 'plate'
  ? '{"food":true,"n":"паста със сирене и гъби","d":[{"n":"паста","g":220},{"n":"сирене","g":60},{"n":"гъби","g":50}],"k":700,"p":28,"c":80,"f":24,"sure":"mid"}' : '{"t":"Вземете печено пиле 150 г с ориз 180 г. Калориите остават почти същите.","m":1}'; } });
const call = async (method, path, b, h) => (await raw(method, path, JSON.stringify(b), h)).json();
await call('POST', 'master/studio', { id: 'food', name: 'Център за хранене', pin: '12345' }, { 'X-Master-Key': 'm'.repeat(20) });
const A = { Authorization: 'Bearer ' + (await call('POST', 'admin/login', { studio: 'food', pin: '12345' })).token };
const h = [['08:00', '20:00']];
const MODE = process.env.MENU_MODE || 'on';
await call('POST', 'admin/settings', { studio: 'food', settings: { brand: { name: 'Център за хранене', color: '#2E8B57' }, address: 'ул. Примерна 1', slot: { minutes: 30 }, pinLogin: true, xems: 'xbody', menu: 'named', menuAi: true, menuName: 'Menu Lab',
  hours: { mon: h, tue: h, wed: h, thu: h, fri: h, sat: h, sun: h } } }, A);

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined });
const newCtx = () => browser.newContext({ reducedMotion: 'reduce', colorScheme: DARK ? 'dark' : 'light', viewport: { width: 390, height: 844 } });
const hits = [];
const serve = async (route) => {
  const u = new URL(route.request().url());
  if (u.pathname === '/v1/profile/find') { await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify({ ok: true, profile: { sex: 'F', by: new Date().getFullYear() - 41, h: 168, w: 75, goal: 'fat', fit: 'mid', focus: ['abs'] } }) }); return; }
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
const shot = (n, full = true) => page.screenshot({ path: join(OUT, `named-${n}-${TAG}.png`), fullPage: full });
const noSideScroll = async (w) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.sheet')].every((x) => x.scrollWidth <= x.clientWidth + 1)), 'side scroll: ' + w);
const chip = (t) => page.locator('.sheet .xchip', { hasText: new RegExp(`^${t}$`) }).click();
const pic = (t) => page.locator('.sheet .mn-opt button', { hasText: new RegExp(`^${t}$`) }).click();
const next = () => page.click('.sheet [data-q=next]');



const text = (p = page) => p.evaluate(() => document.body.innerText);
await page.goto(PAGE + '?s=food'); await page.fill('#onb-name', 'Мария Иванова'); await page.fill('#onb-phone', '0888111222'); await page.fill('#onb-pin', '4321'); await page.check('#onb-terms'); await page.click('#onb-go'); await page.waitForFunction(() => window.StudioApp && StudioApp.me().token);
// not chosen: the usual studio, nothing of the menu is even loaded; the menu's link opens the same
for (const q of ['?s=food', '?s=food-menu']) { await page.goto(PAGE + q); await page.waitForSelector('#cal-card:not(.hidden)'); await page.waitForTimeout(700); assert.equal(await page.evaluate(() => Boolean(window.StudioMenu)), false); assert.doesNotMatch(await text(), /Menu Lab|Моето меню/); }
await shot('1-usual', false);
// the admin: no one chosen yet, then the client by name
const ad = await actx.newPage(); ad.on('pageerror', (e) => errors.push('admin: ' + e.message));
const ashot = (n) => ad.screenshot({ path: join(OUT, `named-${n}-${TAG}.png`) });
await ad.goto(PAGE + '?s=food&admin'); await ad.waitForSelector('.pin input'); await ad.keyboard.type('12345'); await ad.waitForSelector('.adm .tabs'); await ad.click('[data-tab=clients]');
await ad.waitForSelector('[data-clseg=menus]'); await ad.click('[data-clseg=menus]'); await ad.waitForSelector('.mn-none'); assert.match(await text(ad), /Включете менюто за клиент/); await ashot('2-empty');
await ad.click('[data-clseg=clients]'); await ad.waitForSelector('[data-cmenu]'); await ashot('2-list'); assert.equal(await ad.locator('[data-hours]').count(), 0);
await ad.click('[data-cmenu]'); await ad.waitForSelector('[data-hours]'); assert.match(await ad.textContent('[data-cmenu]'), /Спри Menu Lab/); await ashot('2-on');
// the next opening: the menu is beside the hours, and stays after a reopening
await page.goto(PAGE + '?s=food'); await page.waitForSelector('#menu-entry:not(.hidden)'); assert.equal(await page.isVisible('#cal-card'), true); await shot('3-entry', false);
await page.reload(); await page.click('#menu-entry'); await page.waitForSelector('#menu-home:not(.hidden)'); await page.waitForTimeout(500); await shot('3-open', false);
// who is already a client: what the studio knows is shown, not asked — the XEMS profile, the scale's weight, the hours that were held
const ins = db.prepare("INSERT INTO bookings (id, studio_id, start_ms, end_ms, status, phone, created_at, changed_at) VALUES (?, 'food', ?, ?, 'booked', '+359888111222', 0, 0)");
for (let k = 1; k <= 12; k++) ins.run('h' + k, now - (k * 2 + 1) * 864e5, now - (k * 2 + 1) * 864e5 + 18e5);
await page.reload(); await page.waitForTimeout(700); if (!(await page.isVisible('#menu-home'))) await page.click('#menu-entry');
const side = async (w) => assert.ok(await page.evaluate(() => [...document.querySelectorAll('.sheet')].every((x) => x.scrollWidth <= x.clientWidth + 1)), 'side scroll: ' + w);
const sheet = () => page.evaluate(() => document.querySelector('.sheet').innerText), err = () => page.textContent('#mn-err');
await page.click('#menu-home [data-mn=ask]'); await page.waitForSelector('.mn-kn'); await shot('5-known', false); await side('known');
const rows = await page.locator('.mn-kn').allTextContents(); assert.equal(rows.length, 4);
assert.match(rows[0], /Жена, 41 г\., 168 см/); assert.match(rows[1], /71,3 кг.*От кантара/); assert.match(rows[2], /Отслабване/); assert.match(rows[3], /3–4 тренировки седмично.*По часовете Ви/);
assert.equal(await page.locator('.sheet [data-f=by], .sheet [data-f=w], .sheet [data-k=sex], .sheet [data-k=sport]').count(), 0); assert.equal(await page.locator('.mn-prog i').count(), 5);
await next(); assert.match(await err(), /движите/);   // only what is not known
await page.click('[data-e=w]'); await page.fill('[data-f=w]', '30'); await pic('Предимно седя'); await next(); assert.match(await err(), /теглото/);
assert.equal(await page.locator('.sheet [data-k=move][aria-pressed=true]').count(), 1); assert.equal(await page.locator('[data-e=goal]').count(), 1);   // the wrong number took nothing else away
await page.fill('[data-f=w]', '48'); await next(); await page.waitForSelector('.sheet [data-k=goal]'); assert.equal(await page.locator('.sheet [data-k=goal][data-v=loss]').count(), 0); assert.match(await err(), /цел/);   // 48 kg at 168 cm: no weight loss
await page.fill('[data-f=w]', '70,9'); await pic('Предимно седя'); await pic('Отслабване'); await page.fill('[data-f=tw]', '64'); await shot('5-edit', false); await side('edit'); await next();
await chip('4'); await chip('Да'); await pic('Ям всичко'); await shot('5-food', false); await side('food'); await next();
await chip('7–8 ч'); await chip('Не'); await chip('Средно'); await chip('1,5–2 л'); await next(); await next(); await page.check('#mn-ok'); await next(); await page.click('.mk .mk-x'); await page.waitForSelector('text=Менюто се подготвя');
const got = JSON.parse(db.prepare('SELECT intake FROM menus').get().intake); assert.deepEqual([got.sex, got.h, got.w, got.goal, got.tw, got.sport, got.move, got.diet], ['F', 168, 70.9, 'loss', 64, '3', 'low', 'omni']);
// the second time: the full list with the answers, as before
await page.click('#menu-home [data-mn=ask]'); await page.waitForSelector('.sheet [data-f=by]'); assert.equal(await page.locator('.mn-prog i').count(), 7); await page.click('.sheet .x, .sheet [data-close]');
// only the menu for them, and back
await ad.click('[data-hours]'); await ad.waitForFunction(() => /Отключи часовете/.test(document.querySelector('[data-hours]').textContent)); await page.reload(); await page.waitForSelector('#tbar [data-tab=tips]'); assert.equal(await page.isVisible('#cal-card'), false);
// stopped while the menu is open: back to the studio, without a reload
await ad.click('[data-cmenu]'); await ad.waitForSelector('[data-hours]', { state: 'detached' }); await page.reload(); await page.waitForSelector('#cal-card:visible'); await page.waitForTimeout(500);
assert.equal(await page.isVisible('#menu-home'), false); assert.equal(await page.isVisible('#menu-entry'), false); assert.doesNotMatch(await text(), /Menu Lab|Моето меню/); await shot('4-stopped', false);
await page.reload(); await page.waitForTimeout(700); assert.equal(await page.evaluate(() => Boolean(window.StudioMenu)), false);
// the setting is in Настройки
await ad.click('[data-tab=settings]'); await ad.waitForSelector('#s-menu', { state: 'attached' }); assert.equal(await ad.inputValue('#s-menu'), 'named');
assert.deepEqual(errors, []);
console.log('✓ Меню само за избрани клиенти', TAG, '→', OUT);
await browser.close(); server.close();
