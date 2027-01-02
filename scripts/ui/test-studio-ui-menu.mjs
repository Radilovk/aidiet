// „Моето меню“ на екрана: въпросник → менюто е готово само, специалистът го одобрява → дните, ястие, смяна, пазаруване → треньорът. UI_SCHEME=dark за тъмна.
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
const MODE = process.env.MENU_MODE || 'first';
await call('POST', 'admin/settings', { studio: 'food', settings: { brand: { name: 'Център за хранене', color: '#2E8B57' }, address: 'ул. Примерна 1', slot: { minutes: 30 }, pinLogin: true, xems: 'xbody', menu: MODE, menuAi: true, menuName: 'Menu Lab',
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
const pic = (t) => page.locator('.sheet .mn-opt button', { hasText: new RegExp(`^${t}$`) }).click();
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
await pic('Отслабване'); await page.fill('[data-f=tw]', '45'); await pic('Предимно седя'); await chip('1–2 пъти'); await next();
assert.match(await page.textContent('#mn-err'), /между/); await page.fill('[data-f=tw]', '65'); await shot('2-q2', false); await next();
await chip('4'); await chip('Да'); await pic('Вегетарианско'); await shot('2-q3', false); await next();
assert.equal(await page.locator('.sheet .xchip', { hasText: 'Риба и морски' }).count(), 0);   // a vegetarian is not asked about fish
await page.click('.sheet [data-q=back]'); await pic('Ям всичко'); await next();
await chip('Лактоза'); await page.fill('[data-f=avoid]', 'гъби'); await shot('2-q4', false); await next();
await chip('7–8 ч'); await chip('Не'); await chip('Средно'); await chip('1,5–2 л'); await next(); await chip('Сладко'); await next();
assert.equal(await page.locator('.sheet .xchip', { hasText: 'Менопауза' }).count(), 0);   // 34 years
await chip('Високо кръвно налягане'); await page.fill('[data-f=meds]', 'еналаприл'); await next();
assert.match(await page.textContent('#mn-err'), /съгласието/); await page.check('#mn-ok'); await shot('2-q5', false); await noSideScroll('q5'); await next();
await page.waitForSelector('text=Менюто се подготвя'); await shot('3-wait', false);

const ad = await actx.newPage(); ad.on('pageerror', (e) => errors.push('admin: ' + e.message));
await ad.goto(PAGE + '?s=food&admin'); await ad.waitForTimeout(600);
await ad.waitForSelector('.pin input'); await ad.keyboard.type('12345'); await ad.waitForSelector('.adm .tabs');
await ad.click('.adm [data-tab=clients]');  await ad.waitForTimeout(400); await ad.screenshot({ path: join(OUT, 'dbg.png') }); await ad.click('[data-clseg=menus]'); await ad.waitForSelector('[data-mc]');
const ashot = async (n) => { await ad.evaluate(() => { const x = document.getElementById('adm'); x.style.position = 'absolute'; x.style.height = 'auto'; x.style.overflow = 'visible'; x.style.inset = '0 0 auto 0'; document.body.style.overflow = 'visible'; }); await ad.screenshot({ path: join(OUT, `menu-${n}-${TAG}.png`), fullPage: true }); };
const snap = async (w, n) => { await w.waitForTimeout(350); await w.screenshot({ path: join(OUT, `menu-${n}-${TAG}.png`) }); };
const sheetOk = async (w, n) => assert.ok(await w.evaluate(() => [...document.querySelectorAll('.sheet')].every((x) => x.scrollWidth <= x.clientWidth + 1)), 'side scroll: ' + n);
await snap(ad, '4-adm-list'); await ad.click('[data-mc]'); await ad.waitForSelector('[data-ma=send]'); await snap(ad, '4-adm-menu-top'); await ashot('4-adm-menu');   // opened = already made
const kcal = () => ad.textContent('.mn-rt b'), k0 = await kcal();
await ad.click('[data-ma=ans]'); await ad.waitForSelector('.mn-ans >> text=еналаприл'); await snap(ad, '4-adm-answers'); await sheetOk(ad, 'answers'); await ad.click('.sheet [data-close], .sheet .x');
await ad.click('[data-ma=set]'); await ad.waitForSelector('[data-kc]'); assert.equal(await ad.inputValue('#ma-w'), '71,3'); await snap(ad, '4-adm-settings'); await sheetOk(ad, 'settings'); await ad.locator('.sheet [data-nf]').count().then((n) => assert.equal(n, 1)); await ad.evaluate(() => document.querySelector('.sheet').scrollTo(0, 9999)); await snap(ad, '4-adm-settings2'); await ad.evaluate(() => document.querySelector('.sheet').scrollTo(0, 0));
await ad.click('.sheet [data-i]'); await snap(ad, '4-adm-info'); await ad.click('[data-ix]');
await ad.click('[data-kc=less]'); await ad.click('.sheet [data-ex] >> nth=0'); const gone = await ad.textContent('.sheet [data-ex] >> nth=0 >> b'); await ad.click('.sheet [data-go]');
await ad.waitForFunction((k) => !document.querySelector('.sheet') && document.querySelector('.mn-rt b').textContent !== k, k0); assert.ok(await ad.isVisible(`.mn-chk >> text=без ${gone.toLowerCase()}`));
await ad.click('[data-ma=set]'); await ad.click('.sheet [data-sc]'); await ad.waitForFunction(() => !document.querySelector('.sheet'));
await ad.click('[data-ma=note]'); await ad.click('.sheet [data-l] >> nth=0'); await snap(ad, '4-adm-note'); await ad.click('.sheet [data-go]'); await ad.waitForSelector('.mn-nt.on');
await ad.click('[data-mm="1"]'); await ad.waitForSelector('.sheet [data-alt]'); await snap(ad, '4-adm-dish'); await sheetOk(ad, 'dish');
const other = await ad.textContent('.sheet [data-alt="0"] b'); await ad.click('.sheet [data-alt="0"]'); await ad.waitForSelector(`[data-mm="1"] >> text=${other}`);
await ad.click('[data-ma=send]'); await ad.waitForSelector('.mn-ok');
assert.equal(await ad.evaluate(() => document.getElementById('adm').scrollWidth <= innerWidth), true, 'admin: side scroll');

// the menu comes by itself: the client opens the app again — with the hours' answer, no waiting
await page.reload(); if (MODE === 'on') { await page.waitForSelector('#menu-entry >> text=·'); await shot('5-home', false); await page.click('#menu-entry'); }
await page.waitForSelector('.mn-ring'); await noSideScroll('today');
await page.click('[data-eat="0"]'); assert.equal(await page.getAttribute('[data-eat="0"]', 'aria-pressed'), 'true'); assert.equal(await page.textContent('.mn-h span'), 'Menu Lab'); await shot('5-today-top', false); await shot('5-today'); assert.ok(await page.isVisible('text=Пийте вода преди всяко хранене.'));
const first = await page.textContent('[data-meal$=".1"] b');
await page.click('[data-meal$=".1"]'); await page.waitForSelector('.sheet .mn-rec'); await shot('6-dish', false); await noSideScroll('dish');
await page.click('.sheet [data-alt]'); await page.click('.sheet .btn.quiet[data-close], .sheet [data-close]');
assert.notEqual(await page.textContent('[data-meal$=".1"] b'), first);
const wd = (new Date(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Sofia' }).format(new Date()) + 'T12:00:00Z').getUTCDay() + 6) % 7, od = wd === 2 ? 3 : 2; await page.click(`[data-day="${od}"]`); assert.equal(await page.locator('[data-eat]').count(), 0); await shot('7-other-day', false); await page.click(`[data-day="${wd}"]`);
await page.click('[data-mn=shop]'); await page.click('.sheet [data-buy] >> nth=0'); await shot('8-shop', false); await noSideScroll('shop'); assert.match(await page.textContent('#mn-bn'), /^1 от/); await page.click('.sheet [data-close]'); assert.match(await page.textContent('[data-mn=shop] small'), /^1 от/);
const before = hits.filter((x) => x.startsWith('menu')).length;
await page.reload(); await page.waitForSelector(MODE === 'first' ? '.mn-ring' : '#menu-entry:not(.hidden)'); await page.waitForTimeout(500);
if (MODE === 'on') await page.click('#menu-entry');
assert.equal(await page.getAttribute('[data-eat="0"]', 'aria-pressed'), 'true');
assert.equal(hits.filter((x) => x.startsWith('menu')).length, before, 'a reopened app asks the server again only after hours');
await page.click('[data-mn=info]'); await shot('9-info', false); await page.click('[data-ix]');
await page.click('[data-mn=cal]'); assert.equal(await page.isVisible('#cal-card'), true); await shot('9-hours', false); await page.click('#menu-entry'); assert.equal(await page.isVisible('.mn-ring'), true);
// another menu while the first one is on the phone: it is there at the next opening, one request for it
const k1 = await page.evaluate(() => JSON.parse(localStorage.getItem('studio:food:menu:state')).menuAt);
ad.on('dialog', (d) => d.accept()); await ad.click('[data-ma=other]'); await ad.waitForTimeout(600); await ad.click('[data-ma=send]'); await ad.waitForTimeout(600);
const n1 = hits.filter((x) => x === 'menu').length;
await page.reload(); await page.waitForFunction((t) => JSON.parse(localStorage.getItem('studio:food:menu:state')).menuAt > t, k1);
await page.waitForTimeout(400); assert.equal(hits.filter((x) => x === 'menu').length, n1 + 1);
// the trainers: Настройки → Треньори → a code, shown once → the client in the group → the trainer's own screen
await ad.click('.adm [data-tab=settings]'); assert.equal(await ad.inputValue('#s-menuname'), 'Menu Lab'); await ad.click('#s-coach summary'); await ad.click('#a-coach [data-t=""]');
await ad.fill('#mt-n', 'Иван Петров'); await ad.fill('#mt-p', 'XBody Младост'); await ad.click('[data-k=save]'); await ad.waitForSelector('.mn-code');
const code = (await ad.textContent('.mn-code')).replace(/\D/g, ''); assert.equal(code.length, 6); await ad.waitForTimeout(300); await ad.screenshot({ path: join(OUT, `menu-T1-code-${TAG}.png`) });
await ad.keyboard.press('Escape'); if (await ad.isVisible('.mn-code')) await ad.click('.sheet [data-close], .sheet .x');
await ad.click('.adm [data-tab=clients]'); await ad.click('[data-clseg=menus]'); await ad.waitForSelector('#ma-f'); await ad.click('[data-mc]'); await ad.click('[data-ma=set]');
await ad.selectOption('#ma-t', { index: 1 }); await ad.click('.sheet [data-go]'); await ad.waitForSelector('.mn-top >> text=Иван Петров'); await snap(ad, 'T2-owner');
const tctx = await newCtx(); tctx.setDefaultTimeout(8000); await tctx.route('https://**/*', serve);
const tr = await tctx.newPage(); tr.on('pageerror', (e) => errors.push('trainer: ' + e.message));
const tid = db.prepare('SELECT id FROM trainers').get().id; await tr.goto(PAGE + '?s=food&trainer'); await tr.waitForSelector('text=Отворете личния си адрес'); await tr.goto(PAGE + '?s=food&trainer=' + tid); await tr.waitForSelector('.pin input'); assert.equal(await tr.locator('.pin input').count(), 6); await tr.screenshot({ path: join(OUT, `menu-T3-login-${TAG}.png`) });
await tr.keyboard.type(code); await tr.waitForSelector('[data-mc]'); assert.equal(await tr.isVisible('.adm .tabs'), false); await tr.screenshot({ path: join(OUT, `menu-T4-list-${TAG}.png`) });
await tr.click('[data-mc]'); await tr.waitForSelector('.mn-send'); assert.match(await tr.textContent('.mn-chk'), /еналаприл/); await snap(tr, 'T5-menu');
await tr.click('[data-ma=ans]'); await tr.waitForSelector('.mn-ans >> text=Високо кръвно'); await tr.click('.sheet [data-close], .sheet .x');   // everything, like the owner
await tr.click('[data-mm="1"]'); await tr.waitForSelector('.mn-por'); const kc = await tr.textContent('.sheet .mn-kpi b >> nth=0');
await tr.click('.sheet [aria-label="Повече"]'); await tr.waitForSelector('.mn-por >> text=110%'); assert.notEqual(await tr.textContent('.sheet .mn-kpi b >> nth=0'), kc); await snap(tr, 'T6-edit');
await tr.click('[data-find]'); await tr.waitForSelector('#ma-q'); await snap(tr, 'T7-find');
const pick = await tr.textContent('#ma-r [data-n] >> nth=0 >> b'); await tr.fill('#ma-q', pick.slice(0, 8)); await tr.click('#ma-r [data-n] >> nth=0'); await tr.waitForSelector(`[data-mm="1"] >> text=${pick}`);
await tr.click('[data-ma=note]'); await tr.fill('#ma-n', 'Браво!'); await tr.click('.sheet [data-go]'); assert.equal(await tr.textContent('[data-ma=send]'), 'Одобри и изпрати'); await tr.click('[data-ma=send]'); await tr.waitForSelector('.mn-ok');   // straight to the client
assert.equal(await tr.evaluate(() => document.getElementById('adm').scrollWidth <= innerWidth), true, 'trainer: side scroll');
// the owner still looks at the old one: no silent overwrite
await ad.click('[data-ma=other]'); await ad.waitForSelector('text=Менюто вече е променено'); await ad.click('[data-ma=list]'); await ad.waitForSelector('.mn-3k'); await snap(ad, 'T8-list');
await page.reload(); if (MODE === 'on') { await page.waitForSelector('#menu-entry >> text=·'); await page.click('#menu-entry'); } await page.waitForSelector('text=Браво!');
await page.evaluate(() => StudioMenu.refresh()); await page.click('#menu-home [data-mn=ask]'); await page.waitForSelector('.sheet [data-f=by]'); assert.equal(await page.locator('.sheet [data-f=coach]').count(), 0); await shot('T9-ask', false);   // who has a trainer is not asked again
await tr.reload(); await tr.waitForSelector('[data-mc]');   // stays signed in
// the specialist opens it again: the note that was sent is still there, nothing to send
await ad.click('[data-mc]'); await ad.waitForSelector('.mn-ok'); assert.ok(await ad.isVisible('.mn-nt.on'));
// other answers that forbid nothing new: the menu stays, a line says a new one is coming
const ask = async (edit) => { if (await page.isVisible('.sheet')) await page.click('.sheet [data-close], .sheet .x'); await page.click('#menu-home [data-mn=ask]'); for (let k = 0; k < 7; k++) { await edit(k); if (k === 6) await page.check('#mn-ok'); await next(); } await page.waitForFunction(() => !document.querySelector('.sheet')); };
await ask(async (k) => { if (k === 1) await chip('3–4 пъти'); if (k === 2) { await chip('Не'); assert.equal(await page.locator('.sheet [data-k=meals][data-v="5"]').count(), 0); await chip('Да'); } });
await page.waitForSelector('text=По новите Ви отговори се подготвя ново меню.'); await shot('U1-changed', false);
// a new allergy: the old menu goes at once, nothing loops
const n2 = hits.length; await ask(async (k) => { if (k === 3) await chip('Ядки'); });
await page.waitForSelector('text=Менюто се подготвя'); assert.equal(await page.locator('.mn-meal').count(), 0); await page.waitForTimeout(700); assert.ok(hits.length - n2 < 5, 'requests: ' + hits.slice(n2).join());
await ad.click('[data-ma=list]'); await ad.click('[data-mc]'); await ad.waitForSelector('[data-ma=send]'); assert.ok(await ad.isVisible('.mn-chk >> text=без ядки')); await ad.click('[data-ma=send]'); await ad.waitForSelector('.mn-ok');
await page.reload(); if (MODE === 'on') { await page.waitForSelector('#menu-entry >> text=·'); await page.click('#menu-entry'); } await page.waitForSelector('.mn-meal');
await page.click('.mn-meal .mn-open'); await page.waitForSelector('.sheet .mn-tiles'); await page.click('.sheet [data-close], .sheet .x');
// a week later: the scale's weight is not asked, three steps, the specialist sends the new menu
assert.equal(await page.locator('[data-mn=week]').count(), 0);
const older = async () => { db.prepare("UPDATE menus SET intake_at = intake_at - 604800000, draft_at = draft_at - 604800000, menu_at = menu_at - 604800000, menu = json_set(menu, '$.week.at', json_extract(menu, '$.week.at') - 604800000)").run();
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.endsWith(':menu:state')) { const s = JSON.parse(localStorage[k]); s.got = 0; s.menuAt = 0; s.menu = null; localStorage[k] = JSON.stringify(s); } }); await page.reload(); if (MODE === 'on') { await page.waitForSelector('#menu-entry >> text=Как мина седмицата?'); await shot('W0-entry', false); await page.click('#menu-entry'); } await page.waitForSelector('[data-mn=week]'); };
[1, 3, 5, -2].forEach((d, i) => db.prepare("INSERT INTO bookings (id, studio_id, start_ms, end_ms, status, phone, created_at, changed_at) VALUES (?, 'food', ?, ?, 'booked', '+359888111222', 0, 0)").run('tr' + i, now + d * 864e5, now + d * 864e5 + 12e5));   // three trainings ahead, as the client said; one behind
body.push({ t: now - 36e5, w: 70.4, fat: 30.8 }); await older(); await shot('W1-due', false);
await page.click('[data-mn=week]'); await page.waitForSelector('.mn-big >> text=70,4'); assert.equal(await page.locator('.sheet [data-f=w]').count(), 0); await shot('W2-body', false); await noSideScroll('w1'); await next();
await next(); assert.match(await page.textContent('#mn-err'), /по менюто/); await chip('Почти всички'); await chip('Рядко'); await chip('Добра'); await shot('W3-week', false); await next();
await pic('Еднообразни ястия'); await page.fill('[data-f=note]', 'В сряда пътувам.'); await shot('W4-next', false); await noSideScroll('w3'); await next();
await page.waitForSelector('.mn-okb'); await shot('W5-done', false); await page.click('.sheet [data-go]'); await page.waitForSelector('text=Менюто за следващата седмица се подготвя.'); assert.equal(await page.locator('[data-mn=week]').count(), 0); await shot('W6-wait', false);
await ad.click('[data-ma=list]'); await ad.waitForSelector('text=Нова седмица'); await snap(ad, 'W7-adm-list');
// who needs a word is first, with the reason
const wkRow = db.prepare('SELECT data FROM menu_weeks').get().data; db.prepare('UPDATE menu_weeks SET data = ?').run(JSON.stringify({ ...JSON.parse(wkRow), chg: -1.9, energy: 3 })); await ad.click('[data-mc]'); await ad.click('[data-ma=list]'); await ad.waitForSelector('.ml-nd >> text=Ниска енергия'); await ad.waitForTimeout(3200); await snap(ad, 'W7-need'); db.prepare('UPDATE menu_weeks SET data = ?').run(wkRow);
await ad.click('[data-mc]'); await ad.waitForSelector('.mn-wk'); await snap(ad, 'W8-adm'); await ad.click('.mn-wk'); await ad.waitForSelector('.mn-why'); await snap(ad, 'W9-adm-weeks'); await sheetOk(ad, 'weeks'); await ad.click('.sheet [data-close], .sheet .x');
await ad.click('[data-ma=send]'); await ad.waitForSelector('.mn-ok');
await page.reload(); if (MODE === 'on') { await page.waitForSelector('#menu-entry >> text=·'); await page.click('#menu-entry'); } await page.waitForSelector('.mn-rev'); await page.waitForSelector('text=Седмица 2'); assert.equal(await page.locator('.mn-strip .tr').count(), 3); await shot('W10-new', false);
await page.evaluate(() => StudioMenu.show('look')); await page.waitForSelector('.ml-pg'); await shot('W11-look'); await noSideScroll('look'); await page.evaluate(() => StudioMenu.show('day')); await page.waitForSelector('.mn-rev');
// the phone's numbers: an own switch; what is shown is the average
await page.evaluate(() => { window.feet = () => ({ days: Array.from({ length: 28 }, (_, i) => ({ d: new Date(Date.now() - (i + 1) * 864e5).toISOString().slice(0, 10), steps: 8200, sleep: 7.2, rhr: 58 })), w: 70.1, wt: Date.now() - 36e5 });
  Object.assign(StudioApp.health, { offered: () => true, allow: async () => '', weeks: async () => window.feet(), name: () => 'Apple Health' }); StudioMenu.draw(); });
await page.click('[data-mn=feet]'); await page.waitForSelector('[data-ft=on]'); await shot('F1-ask', false); await noSideScroll('feet'); await page.click('[data-ft=on]');
await page.waitForSelector('.mn-feet >> text=8'); assert.match((await page.textContent('.mn-feet')).replace(/\s/g, ' '), /8 200.*7,2 ч.*58/); await page.locator('.mn-feet').scrollIntoViewIfNeeded(); await shot('F2-on', false);
// the day's questions: in the morning the sleep, in the evening three, one at a time
const clock = (hm) => page.evaluate((t) => { const z = window.zp || (window.zp = StudioApp.zonedParts); StudioApp.zonedParts = (ms, tz) => ({ ...z(ms, tz), ...(Math.abs(ms - Date.now()) < 5000 ? { hm: t } : {}) }); StudioMenu.draw(); window.scrollTo(0, 0); }, hm);
await clock('08:10'); await page.waitForSelector('.mn-daily >> text=Как спахте?'); await shot('D1-morning', false); await page.click('.mn-daily >> text=Зле'); assert.equal(await page.locator('.mn-daily').count(), 0); await page.waitForSelector('text=След лош сън');
await clock('19:30'); await page.waitForSelector('.mn-daily'); await shot('D2-evening', false); assert.match(await page.textContent('.mn-daily'), /Тренирахте/); await page.click('.mn-daily button:text-is("Не")'); await page.click('.mn-daily button:text-is("Добра")'); await page.click('.mn-daily button:text-is("Да")'); assert.equal(await page.locator('.mn-daily').count(), 0);
// the adviser: the consent first, then a question, an answer with its dish, a health question answered by us, a report
await page.click('[data-mn=chat]'); await page.waitForSelector('.mn-goes'); await shot('A1-consent', false); await sheetOk(page, 'consent'); await page.click('.sheet [data-ok]'); await page.waitForSelector('.mn-try'); await shot('A2-empty', false);
await page.click('.mn-try button'); await page.waitForSelector('.mn-chat .wait'); await page.waitForSelector('.mn-chat .ai [data-go]');
await page.fill('#mn-in', 'Имам диабет, може ли банан?'); await page.keyboard.press('Enter'); await page.waitForSelector('text=попитайте лекаря си'); await shot('A3-chat', false); await sheetOk(page, 'chat'); await noSideScroll('chat');
await page.click('[data-bad]'); await page.waitForSelector('text=Докладвано'); await page.click('.mn-chat [data-go]'); await page.waitForSelector('.mn-dish'); await page.click('.sheet [aria-label="Затвори"]');
// the photo: read, a warning for what is not eaten, written in place of a meal, and back
const pic1 = { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from(await page.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 1600; const g = c.getContext('2d'); g.fillStyle = '#8a6'; g.fillRect(0, 0, 1600, 1600); g.fillStyle = '#fc6'; g.beginPath(); g.arc(800, 800, 500, 0, 7); g.fill(); return c.toDataURL().split(',')[1]; }), 'base64') };
await page.click('[data-mn=photo]'); await page.waitForSelector('.mn-cam'); await shot('P1-pick', false); await page.setInputFiles('#mn-pic', pic1); await page.waitForSelector('.mn-look'); await shot('P2-look', false);
await page.waitForSelector('.sheet [data-save]'); assert.match(await page.textContent('.sheet .mn-note.warn'), /гъби/); await shot('P3-plate', false); await sheetOk(page, 'plate'); await noSideScroll('plate');
await page.click('.sheet [data-at="1"]'); await page.click('.sheet [data-save]'); await page.waitForSelector('.mn-list >> text=Паста със сирене и гъби'); await page.evaluate(() => window.scrollTo(0, 0)); await shot('P4-day', false);
await page.click('[data-eat="1"]'); assert.equal(await page.locator('.mn-list >> text=Паста със сирене и гъби').count(), 0);
await ad.click('[data-ma=list]'); await ad.click('[data-mc]'); await ad.waitForSelector('text=докладван отговор'); await snap(ad, 'A4-adm');
await page.click('[data-mn=feet]'); await page.click('[data-ft=off]'); await page.waitForSelector('.mn-feet', { state: 'detached' });
// pregnancy: no menu beside „see a doctor“, on both sides
await ask(async (k) => { if (k === 6) await chip('Бременност или кърмене'); });
await page.waitForSelector('text=храненето се определя от лекар'); assert.equal(await page.locator('.mn-meal').count(), 0); await shot('U2-stop', false);
await ad.click('[data-ma=other]'); await ad.waitForSelector('text=Насочете към лекар'); assert.equal(await ad.locator('[data-ma=send]').count(), 0); await snap(ad, 'U3-adm-stop');
assert.deepEqual(errors, []);
console.log('✓ Моето меню на екрана', TAG, MODE, '→', OUT);
await browser.close(); server.close();
