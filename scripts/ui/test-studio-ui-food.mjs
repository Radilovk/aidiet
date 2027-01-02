// Само меню: входът „-menu“ — приложение за хранене без часове, докато админът не ги отключи; Анализ, Съвети, Профил. UI_SCHEME=dark за тъмна.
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
const MODE = process.env.MENU_MODE || 'on', NAME = MODE === 'only' ? 'Nutriin' : 'Menu Lab';
await call('POST', 'admin/settings', { studio: 'food', settings: { brand: { name: 'Център за хранене', color: '#2E8B57' }, address: 'ул. Примерна 1', slot: { minutes: 30 }, pinLogin: true, xems: MODE === 'only' ? '' : 'xbody', menu: MODE, menuAi: true, menuTalk: true, menuName: MODE === 'only' ? 'Nutriin' : 'Menu Lab',
  hours: { mon: h, tue: h, wed: h, thu: h, fri: h, sat: h, sun: h } } }, A);

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined });
const newCtx = () => browser.newContext({ reducedMotion: 'reduce', colorScheme: DARK ? 'dark' : 'light', viewport: { width: 390, height: 844 } });
const hits = [];
const serve = async (route) => {
  const u = new URL(route.request().url());
  if (u.pathname.startsWith('/brand/')) { await route.fulfill({ contentType: 'image/svg+xml', body: readFileSync(join(ROOT, u.pathname.slice(1))) }); return; }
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
const shot = (n, full = true) => page.screenshot({ path: join(OUT, `food-${n}-${TAG}.png`), fullPage: full });
const noSideScroll = async (w) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.sheet')].every((x) => x.scrollWidth <= x.clientWidth + 1)), 'side scroll: ' + w);
const chip = (t) => page.locator('.sheet .xchip', { hasText: new RegExp(`^${t}$`) }).click();
const pic = (t) => page.locator('.sheet .mn-opt button', { hasText: new RegExp(`^${t}$`) }).click();
const next = () => page.click('.sheet [data-q=next]');


// nothing about hours, services, trainings or offers on any screen; MENU_MODE=only — a place only for menus (Nutriin): not a word of a studio, trainings, the scale or the app
const NOISE = MODE === 'only' ? /тренир|треньор|трениров|студио|кантар(?!ион)|XBody|XB-|XEMS|EMS|запаз(и|ете|ване) (на )?час|записан(ия)? час|часовете (?!Ви за хранене)|услуг|процедур|биометри|абонамент|промоци|приложението за телефона|смени студио/i : /запаз(и|ете|ване) (на )?(час|консултация)|записан(ия)? час|часовете|свободни часове|услуг|процедур|биометри|карта(та)? (ви|за)|абонамент|промоци|XBody|тренировка при/i;
const noisy = [];
const clean = async (w) => { const t = await page.evaluate(() => document.body.innerText); const m = NOISE.exec(t); if (m) noisy.push(w + ': …' + t.slice(Math.max(0, m.index - 50), m.index + 50).replace(/\s+/g, ' ')); await noSideScroll(w);
  for (const q of ['#cal-card', '#bnr', '#menu-entry', '#notice', '#next-btn', '#s-links']) assert.equal(await page.isVisible(q), false, w + ' ' + q); };
const tab = (k) => page.click(`#tbar [data-tab=${k}]`), close = () => page.click('.sheet .x, .sheet [data-close], .sheet [data-ix]');
await page.goto(PAGE + '?s=food-menu'); await page.waitForSelector('#onb-name'); assert.equal(await page.textContent('#onb-h'), NAME); assert.equal(await page.title(), NAME); await shot('0-signup', false); await clean('signup');
await page.click('#onb-rules'); await page.waitForSelector('.viewer'); await shot('0-terms', false); await clean('terms'); await page.keyboard.press('Escape'); if (await page.isVisible('.viewer')) await page.click('.viewer button >> nth=0'); await page.waitForSelector('.viewer', { state: 'detached' });
await page.click('#onb-login'); await page.waitForSelector('.sheet #v-pin'); await shot('0-pin', false); await clean('pin login'); await page.fill('#v-phone', '0888999000'); await page.fill('#v-pin', '1111'); await page.click('.sheet [data-go=pin]'); await page.waitForFunction(() => /Грешен/.test(document.querySelector('#v-err').textContent)); await clean('wrong pin'); await close(); await page.waitForSelector('.sheet', { state: 'detached' });
await page.fill('#onb-name', 'Мария Иванова'); await page.fill('#onb-phone', '0888111222'); await page.fill('#onb-pin', '4321'); await page.check('#onb-terms'); await page.click('#onb-go');
if (MODE === 'only') {   // the app is offered once, right after the sign-up; the only place that says its name in the store
  await page.waitForSelector('.sheet .sfa-s'); assert.equal(await page.locator('.sheet .sfa-s li').count(), 3); assert.ok(!/студио|час(?!т)/i.test(await page.innerText('.sheet'))); await page.waitForTimeout(300); await shot('0-app', false); await noSideScroll('app'); await close(); await page.waitForSelector('.sheet', { state: 'detached' });
} else assert.equal(await page.locator('.sfa-s').count(), 0);
await page.waitForSelector('#menu-home [data-mn=ask]'); assert.deepEqual(await page.locator('#tbar small').allTextContents(), ['Меню', 'Анализ', 'Съвети', 'Профил']); await shot('1-empty', false); await clean('empty');
for (const k of ['look', 'tips', 'me', 'day']) { await tab(k); await clean('empty ' + k); }
await page.click('#menu-home [data-mn=ask]');
await chip('Жена'); await page.fill('[data-f=by]', String(new Date().getFullYear() - 34)); await page.fill('[data-f=h]', '168'); await page.fill('[data-f=w]', '72,5'); await clean('q1'); await next();
await pic('Отслабване'); await page.fill('[data-f=tw]', '65'); await pic('Предимно седя'); await chip('1–2 пъти'); await clean('q2'); await next();
await chip('4'); await chip('Да'); await pic('Ям всичко'); await next();
await chip('Лактоза'); await page.fill('[data-f=avoid]', 'гъби'); await next();
await next(); assert.match(await page.textContent('.sheet .err'), /колко спите/); await chip('5–6 ч'); await chip('Да'); await chip('Високо'); await chip('Под 1 л'); await shot('1-sleep', false); await clean('q sleep'); await next();
await chip('Сладко'); await chip('Тестено'); await chip('При напрежение'); await chip('Храня се предимно вечер'); await chip('Често преяждам'); await shot('1-habits', false); await clean('q habits'); await next();
await chip('Високо кръвно налягане'); await page.check('#mn-ok'); await clean('q5'); await next();
// while it is made: each line is a number from the calculation; the end leads to the analysis
await page.waitForSelector('.mk.ok'); assert.equal(await page.locator('.mk-l > div').count(), 6); assert.match(await page.textContent('.mk-l'), /kcal.*65 кг.*кръвно налягане.*лактоза и гъби.*4 хранения.*На първо място/s); assert.ok(!/undefined|NaN|null/.test(await page.textContent('.mk'))); await shot('1-making', false); await clean('making');
await page.click('.mk [data-k=look]'); await page.waitForSelector('.ml-bd .man'); assert.equal(await page.locator('.ml-bd small').count(), 6); await page.waitForSelector('.ml-way polyline'); await tab('day'); await page.waitForSelector('text=Менюто се подготвя'); await shot('1-wait', false); await clean('wait');
await tab('look'); await page.waitForSelector('.ml-w'); assert.equal(await page.locator('.ml-g').count(), 0); await clean('look before'); await shot('2-look-before');   // already useful before the approval

const ad = await actx.newPage(); ad.on('pageerror', (e) => errors.push('admin: ' + e.message));
await ad.goto(PAGE + '?s=food&admin'); await ad.waitForSelector('.pin input'); await ad.keyboard.type('12345'); await ad.waitForSelector('.adm .tabs');
await ad.click('.adm [data-tab=clients]'); if (MODE === 'only') await ad.click('[data-clseg=clients]'); await ad.waitForSelector('text=само меню'); await ad.screenshot({ path: join(OUT, `food-A1-clients-${TAG}.png`) });
await ad.click('[data-clseg=menus]'); await ad.click('[data-mc]'); await ad.waitForSelector('.ml-sw[aria-checked=false]'); await ad.click('[data-ma=send]'); await ad.waitForSelector('.mn-ok'); await ad.locator('.ml-sw').scrollIntoViewIfNeeded(); await ad.screenshot({ path: join(OUT, `food-A2-menu-${TAG}.png`) });

await page.reload(); await page.waitForSelector('.mn-ring'); await shot('3-day'); await clean('day');
await page.click('[data-eat="0"]');
await tab('look'); await page.waitForSelector('.ml-g'); await shot('4-look'); await clean('look');
assert.equal(await page.locator('.ml-ot > div:not(.ml-bd)').count(), 3); assert.doesNotMatch(await page.textContent('#menu-home'), /от 100|оценка/i); for (const k of ['top', 'weight', 'week', 'energy', 'gives']) { await page.click(`[data-why=${k}]`); await page.waitForSelector('.ibox, .sheet, [data-ix]'); if (k === 'week') await shot('4-why', false); await page.click('[data-ix]'); }
if (await page.locator('[data-q1]').count()) { await page.click('[data-q1] >> nth=0'); await shot('4-low', false); await page.click('[data-ix]'); }
await tab('tips'); await page.waitForSelector('.ml-l'); await shot('5-tips'); await clean('tips');
for (const k of ['free', 'moderate', 'rare', 'no']) { await page.click(`[data-lv=${k}]`); await page.waitForSelector('.ml-v'); await shot('5-' + k, false); await clean(k); assert.equal(/гъби/i.test(await page.textContent('.ml-v')), k === 'no'); await close(); }
await page.click('[data-hd="0"]'); await shot('5-hard', false); await clean('hard'); await page.click('[data-ix]'); await page.click('[data-su="0"]'); await shot('5-sup', false); await clean('sup'); await page.click('[data-ix]');
for (const k of ['sup', 'move']) { await page.click(`[data-why=${k}]`); await page.click('[data-ix]'); }
await page.click('.ml-mv'); await page.waitForSelector('.ml-hw'); await shot('5-move', false); await clean('move'); await close();
// a phone with wider letters: nothing leaves the screen
const wide = await page.addStyleTag({ content: '* { font-family: "DejaVu Sans", Verdana, sans-serif !important; }' });
for (const k of ['day', 'look', 'tips', 'me']) { await tab(k); await page.waitForTimeout(150); if (k === 'tips') await shot('wide-tips'); await noSideScroll('wide ' + k); } await wide.evaluate((x) => x.remove()); await tab('tips');
// food besides the menu: three taps, no request; it counts for the day and can be taken back
await tab('day'); const h0 = hits.length, k0 = await page.textContent('.mn-rt b'); await page.click('[data-mn=else]'); await page.waitForSelector('[data-el]'); await shot('B1-else', false); await clean('else'); assert.equal(await page.locator('.sheet [data-el]').count(), 10); assert.equal(await page.locator('.sheet >> text=Сладолед').count(), 0);
await page.click('.sheet >> text=Чипс'); await page.waitForSelector('[data-hw]'); await shot('B2-how', false); await clean('how'); await chip('Много'); await page.click('.sheet [data-save]'); await page.waitForSelector('.ml-x >> text=Чипс'); assert.notEqual(await page.textContent('.mn-rt b'), k0);
await page.click('[data-mn=else]'); await page.click('.sheet >> text=Домашно ястие'); await page.locator('.sheet .xchip', { hasText: 'Вместо обяд' }).click(); await page.click('.sheet [data-save]'); await page.waitForSelector('.mn-list >> text=Домашно ястие'); await shot('B3-day'); await clean('else day');
await page.click('.mn-list >> text=Домашно ястие'); await page.waitForSelector('.sheet [data-alt]'); await shot('B4-own', false); await close(); await page.click('[data-eat="1"]'); await page.click('[data-px]'); assert.equal(await page.locator('.ml-x').count(), 0); assert.equal(await page.textContent('.mn-rt b'), k0); assert.equal(hits.length, h0);
// the free meal: Sunday's lunch, moved to Saturday, the dish is still there
const wd = (new Date(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Sofia' }).format(new Date()) + 'T12:00:00Z').getUTCDay() + 6) % 7, openDay = (i) => page.click(`[data-day="${i}"]`); assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('studio:food:menu:state')).menu.free), '6.1');
await openDay(6); await page.waitForSelector('.mn-list >> text=Свободно хранене'); await shot('B5-free-day', false); await page.click('.mn-list >> text=Свободно хранене'); await page.waitForSelector('[data-fd]'); await shot('B6-free', false); await clean('free'); await page.click('.sheet [data-fd=sat]');
await page.waitForSelector('.mn-list >> text=Свободно хранене'); await openDay(6); assert.equal(await page.locator('.mn-list >> text=Свободно хранене').count(), 0); await openDay(5); await page.click('.mn-list >> text=Свободно хранене'); await page.click('.sheet [data-dish]'); await page.waitForSelector('.sheet .mn-rec'); await close();
// cooking for more people: the amounts, not the calories; the same in the shopping
await openDay(wd); await page.click('.mn-list .mn-open >> nth=0'); const g0 = parseInt(await page.textContent('.sheet .mn-tiles.see small')), c0 = await page.textContent('.sheet .mn-kpi b'); await page.click('.sheet [data-pp="1"]'); await page.waitForSelector('.sheet >> text=двама'); assert.equal(parseInt(await page.textContent('.sheet .mn-tiles.see small')), 2 * g0); assert.equal(await page.textContent('.sheet .mn-kpi b'), c0); await shot('B7-two', false); await close();
await page.click('[data-mn=shop]'); await page.waitForSelector('.sheet >> text=двама'); await shot('B8-shop', false); await page.click('.sheet [data-pp="-1"]'); await page.waitForSelector('.sheet >> text=един човек'); await close();
// the hard hour: only then, nothing beside it, once a day
const clock = (t) => page.evaluate((x) => { const z = window.zp || (window.zp = StudioApp.zonedParts); StudioApp.zonedParts = (ms, tz) => ({ ...z(ms, tz), ...(Math.abs(ms - Date.now()) < 5000 ? { hm: x } : {}) }); StudioMenu.draw(); window.scrollTo(0, 0); }, t);
await clock('13:00'); assert.equal(await page.locator('.ml-so').count(), 0); await clock('22:30'); while (await page.locator('[data-dq]').count()) { assert.equal(await page.locator('.ml-so').count(), 0); await page.click('[data-dq] >> nth=0'); }
await page.waitForSelector('.ml-so'); await page.waitForTimeout(300); await shot('B9-sos', false); await clean('sos'); await page.click('[data-so]'); assert.equal(await page.locator('.ml-so').count(), 0); await clock('13:00');
// the specialist takes a supplement away: the client no longer sees it, the menu stays
await tab('tips'); const sups = await page.locator('[data-su]').count(); await ad.click('[data-ma=sups]'); await ad.waitForSelector('[data-sk]'); await ad.screenshot({ path: join(OUT, `food-A3-sups-${TAG}.png`) }); await ad.click('[data-sk] >> nth=0'); await ad.waitForSelector('[data-sk][aria-checked=false]'); await ad.click('.sheet .x, .sheet [data-close]');
await page.reload(); await page.waitForSelector('.mn-ring'); await page.waitForTimeout(900); await page.evaluate(() => StudioMenu.refresh(true)); await tab('tips'); await page.waitForFunction((n) => document.querySelectorAll('[data-su]').length === n, sups - 1);
// the tests: a wrong number is caught, the right ones are on their norm
await tab('me'); await page.click('[data-mn=labs]'); await page.fill('[data-lb=ldl]', '410'); await page.fill('#lb-at', new Date().toISOString().slice(0, 10)); await page.check('#lb-ok'); await page.click('.sheet [data-save]'); assert.match(await page.textContent('#lb-err'), /LDL/);
await page.fill('[data-lb=ldl]', '4,1'); await page.fill('[data-lb=hdl]', '1,5'); await page.fill('[data-lb=vitd]', '18'); await page.selectOption('[data-lu=vitd]', 'ng/mL'); await page.evaluate(() => document.querySelector('.sheet').scrollTo(0, 0)); await shot('6-labs', false); await clean('labs'); await page.click('.sheet [data-save]');
await page.waitForSelector('.ml-b'); assert.equal(await page.locator('.ml-b .low').count(), 2); await shot('6-labs-look'); await clean('labs look');
// the daily reminders: only on a phone; each one a switch
await page.evaluate(() => { StudioApp.phone = () => true; }); await tab('me'); await page.click('[data-mn=rem]'); await page.click('[data-rm=water]'); await page.click('[data-rm=meals]'); await page.fill('[data-tm="Обяд"]', '13:45'); await shot('6-rem', false); await clean('rem'); assert.ok(await page.evaluate(() => StudioMenu.daily().some((x) => x[0] === 13 && x[1] === 45))); assert.equal(await page.evaluate(() => StudioMenu.daily().length), 7); await page.click('[data-rm=water]'); await page.click('[data-rm=meals]'); assert.equal(await page.evaluate(() => StudioMenu.daily().length), 0); await close();
await tab('me'); await page.waitForSelector('.ml-me'); await shot('6-me', false); await clean('me');
await page.click('[data-mn=mine]'); await page.waitForSelector('.sheet'); await shot('6-data', false); await clean('data'); await page.click('.sheet [data-go=pin-change]'); await page.waitForSelector('#pc-pin'); await clean('pin change'); await close();
await page.click('[data-mn=about]'); await page.waitForSelector('.sheet'); await shot('6-about', false); await clean('about'); await close();
// the food door stays after a plain reopening and with the plain link
await page.goto(PAGE); await page.waitForSelector('#menu-home .mn-h'); await clean('reopened');
await page.goto(PAGE + '?s=food'); await page.waitForSelector('#menu-home .mn-h'); await page.waitForTimeout(400); await clean('plain link');
// the admin opens the hours: a fifth tab; closes them: gone
await ad.click('.ml-sw'); await ad.waitForSelector('.ml-sw[aria-checked=true]');
await page.goto(PAGE + '?s=food-menu'); await page.waitForSelector('#tbar [data-tab=hours]'); await shot('7-open', false); await tab('hours'); assert.equal(await page.isVisible('#cal-card'), true); assert.equal(await page.isVisible('#menu-home'), false); await shot('7-hours', false); await noSideScroll('hours');
await tab('look'); assert.equal(await page.isVisible('#cal-card'), false);
await ad.click('.ml-sw'); await ad.waitForSelector('.ml-sw[aria-checked=false]'); await page.reload(); await page.waitForSelector('#tbar [data-tab=hours]', { state: 'detached' }); await clean('closed again');
if (MODE === 'on') {
// someone of the studio without that door: the usual app; the menu has its three pages
const c2 = await newCtx(); c2.setDefaultTimeout(8000); await c2.route('https://**/*', serve); const p2 = await c2.newPage(); p2.on('pageerror', (e) => errors.push('usual: ' + e.message));
await p2.goto(PAGE + '?s=food'); await p2.fill('#onb-name', 'Иво'); await p2.fill('#onb-phone', '0888111333'); await p2.fill('#onb-pin', '4321'); await p2.check('#onb-terms'); await p2.click('#onb-go');
await p2.waitForSelector('#cal-card'); if (MODE === 'on') assert.equal(await p2.isVisible('#cal-card'), true); assert.equal(await p2.locator('#tbar [data-tab=look]').count(), 0);
}
// a code typed in the app: demo-menu
const c3 = await newCtx(); c3.setDefaultTimeout(8000); await c3.route('https://**/*', serve); const p3 = await c3.newPage(); p3.on('pageerror', (e) => errors.push('picker: ' + e.message));
await p3.goto(PAGE); await p3.waitForTimeout(500); await p3.screenshot({ path: join(OUT, `food-8-picker-${TAG}.png`) });
if (await p3.locator('#pick-code').count()) { if (!(await p3.isVisible('#pick-code'))) await p3.evaluate(() => document.getElementById('pick-code').closest('.hidden,details')?.classList.remove('hidden')); await p3.fill('#pick-code', 'food-menu'); await p3.click('#pick-go'); await p3.waitForFunction((n) => document.title === n, NAME); }
// today's steps, from the phone: beside the day, against the client's own goal; they never leave the phone
await page.evaluate(() => { const A = window.StudioApp; A.health = { ...A.health, offered: () => true, weeks: async () => null, today: async () => 6240 }; localStorage.setItem('studio:food:menu:feeton', 'true'); });
await tab('day'); await page.evaluate(() => StudioMenu.draw()); await page.waitForSelector('.ml-wk >> text=/6\\s?240/'); await shot('9-steps', false); await clean('steps');
if (MODE === 'only') {
// a specialist: made by the owner on the screen → the link for clients → a client signs up from it → the specialist has them, with nothing else in sight
const QR = process.env.UI_QR ? readFileSync(process.env.UI_QR, 'utf8') : 'window.QRCode = function (el, o) { const c = document.createElement("canvas"); c.width = c.height = 512; c.title = o.text; el.appendChild(c); }; window.QRCode.CorrectLevel = { M: 0 };';
const open1 = async (who) => { const c = await newCtx(); c.setDefaultTimeout(8000); await c.route('https://**/*', serve); await c.route('https://cdnjs.cloudflare.com/**', (rt) => rt.fulfill({ contentType: 'text/javascript', body: QR })); const p = await c.newPage(); p.on('pageerror', (e) => errors.push(who + ': ' + e.message)); p.on('dialog', (d) => d.accept()); p.shot = (n) => p.waitForTimeout(350).then(() => p.screenshot({ path: join(OUT, `food-S${n}-${TAG}.png`) })); return p; };
const ow = await open1('owner'); await ow.goto(PAGE + '?s=food&admin'); await ow.waitForSelector('.pin input'); await ow.keyboard.type('12345'); await ow.waitForSelector('[data-mc]'); assert.deepEqual(await ow.locator('.adm .tabs button:visible').allInnerTexts().then((l) => l.map((x) => x.trim())), ['Клиенти', 'Настройки']); await ow.shot('0-list'); await ow.click('.adm [data-tab=settings]');
assert.doesNotMatch(await ow.locator('.adm details.sec:visible > summary').allInnerTexts().then((l) => l.join()), /Услуги|график|Stripe|Calendar|записване/i);
assert.equal(await ow.textContent('#s-coach summary'), 'Специалисти'); await ow.click('#s-coach summary'); await ow.click('#a-coach [data-t=""]'); await ow.fill('#mt-n', 'Иван Петров'); await ow.fill('#mt-f', '0888 700 700'); await ow.click('[data-k=save]'); await ow.waitForSelector('.mn-code');
const code = (await ow.textContent('.mn-code')).replace(/\D/g, ''), tid = db.prepare('SELECT id FROM trainers').get().id; await ow.click('.sheet .x, .sheet [data-close]'); await ow.click(`#a-coach [data-t="${tid}"]`); await ow.waitForSelector('[data-k=qr]'); await ow.shot('1-owner'); await ow.click('.sheet .x, .sheet [data-close]'); await ow.waitForSelector('.sheet', { state: 'detached' }); await ow.click('#a-coach [data-all]'); await ow.waitForSelector('#svq canvas', { state: 'attached' }); assert.ok(!/[?&]t=/.test(await ow.textContent('.sheet .copy'))); await ow.click('.sheet .x, .sheet [data-close]'); await ow.waitForSelector('.sheet', { state: 'detached' }); await ow.click(`#a-coach [data-t="${tid}"]`); await ow.click('[data-k=qr]'); await ow.waitForSelector('#svq canvas', { state: 'attached' });
assert.ok((await ow.textContent('.sheet .copy')).includes(`t=${tid}`)); await ow.shot('2-qr');
const cl = await open1('client'); await cl.goto(PAGE + `?s=food&t=${tid}`); await cl.waitForSelector('#onb-who:not(.hidden) >> text=Иван Петров'); assert.ok(!cl.url().includes('t=')); await cl.shot('3-signup');
await cl.reload(); await cl.waitForSelector('#onb-who:not(.hidden)'); await cl.fill('#onb-name', 'Анна Колева'); await cl.fill('#onb-phone', '0888111555'); await cl.fill('#onb-pin', '4321'); await cl.check('#onb-terms'); await cl.click('#onb-go');
await cl.waitForSelector('.sheet .sfa-s'); await cl.click('.sheet .x, .sheet [data-close]'); await cl.click('#tbar [data-tab=me]'); await cl.waitForSelector('.mn-w >> text=Иван Петров'); assert.equal(await cl.getAttribute('.ml-tel', 'href'), 'tel:0888700700'); assert.equal(await cl.evaluate(() => localStorage.getItem('st:food:ref')), null); await cl.shot('4-profile');
const tr = await open1('specialist'); await tr.goto(PAGE + `?s=food&trainer=${tid}`); await tr.waitForSelector('.sheet >> text=Вход за специалисти'); await tr.keyboard.type(code); await tr.waitForSelector('.sp-ok'); await tr.shot('5-rules'); await tr.click('.sp-ok button');
await tr.click('.mn-seg [data-k=page]'); await tr.waitForSelector('.sp-ed'); await tr.shot('9-page-empty');
const PIC = await tr.evaluate(() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 900; const g = c.getContext('2d'), l = g.createLinearGradient(0, 0, 1200, 900); l.addColorStop(0, '#f4b860'); l.addColorStop(1, '#2f8f5b'); g.fillStyle = l; g.fillRect(0, 0, 1200, 900); g.fillStyle = '#fff8'; g.beginPath(); g.arc(600, 420, 240, 0, 7); g.fill(); return c.toDataURL('image/png').split(',')[1]; });
for (const n of [0, 1, 2, 3, 4]) { await tr.setInputFiles(`[data-pic="${n}"]`, { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from(PIC, 'base64') }); await tr.click('.ied [data-ie=ok], [data-ie=ok]'); await tr.waitForFunction((k) => document.querySelectorAll('.sp-cv img, .sp-av img, .sp-t img').length === k + 1, n); }
await tr.fill('[data-v=about]', 'Помагам на заети хора да се хранят добре без строги диети.\n\nРаботя с малки промени, които остават.'); await tr.fill('[data-v=creds]', 'Магистър по хранене, МУ Варна\n8 години практика'); await tr.fill('[data-v=city]', 'Бургас и онлайн'); await tr.fill('[data-v=insta]', 'грешно име'); for (const k of ['loss', 'habits', 'busy']) await tr.click(`[data-fo=${k}]`); await tr.check('[data-v=showTel]');
await tr.click('[data-sp=save]'); await tr.waitForFunction(() => /Instagram/.test(document.querySelector('[data-err]').textContent)); await tr.fill('[data-v=insta]', '@ivan.petrov'); await tr.click('[data-sp=save]'); await tr.waitForSelector('text=Запазено'); assert.equal(await tr.inputValue('[data-v=insta]'), 'ivan.petrov'); assert.equal(await tr.locator('[data-v=role], [data-v=hidden]').count(), 0); await tr.evaluate(() => scrollTo(0, 0)); await tr.screenshot({ path: join(OUT, `food-S9-page-${TAG}.png`), fullPage: true }); assert.ok(await tr.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
// what everybody sees on <host>/<slug>, and the button into the group
const { handleStudioSite } = await import('../../studio-platform/index.js'), pub = await open1('page'); await pub.route('https://food.xbody.online/**', async (rt) => { const q = new Request(rt.request().url()), x = (await handleStudioSite(q, { ...env, STUDIO_ROOT_DOMAIN: 'xbody.online' })) || (await handleStudioApi(q, env)); await rt.fulfill({ status: x.status, headers: Object.fromEntries(x.headers), body: Buffer.from(await x.arrayBuffer()) }); });
await pub.goto('https://food.xbody.online/ivan-petrov'); assert.equal(await pub.textContent('h1'), 'Иван Петров'); assert.equal(await pub.getAttribute('.go a', 'href'), `/?t=${tid}`); assert.equal(await pub.evaluate(() => [...document.images].filter((i) => i.src.includes('/api/s/image') && !i.naturalWidth && i.loading !== 'lazy').length), 0); assert.ok(await pub.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await pub.waitForTimeout(300); await pub.screenshot({ path: join(OUT, `food-S10-public-${TAG}.png`), fullPage: true }); await pub.shot('10-first');
await cl.click('[data-mn=coach]'); await cl.waitForSelector('.sheet .sp-cr'); assert.equal(await cl.locator('.sheet .sp-ga img').count(), 3); await cl.shot('11-card'); await cl.click('.sheet .x, .sheet [data-close]'); await cl.waitForSelector('.sheet', { state: 'detached' });
// applying: under the sign-up in a browser; the owner sees it first and says yes
const ap = await open1('apply'); await ap.goto(PAGE + '?s=food&apply'); await ap.waitForSelector('#sa-name'); await ap.shot('12-apply'); await ap.click('.sheet [data-go]'); await ap.waitForFunction(() => /име/.test(document.querySelector('#sa-err').textContent)); await ap.fill('#sa-name', 'Елена Димова'); await ap.fill('#sa-phone', '0888 123 999'); await ap.fill('#sa-email', 'elena@example.com'); await ap.selectOption('#sa-role', 'nutri'); await ap.fill('#sa-about', 'Магистър по хранене, 8 години практика.'); await ap.check('#sa-ok'); await ap.click('.sheet [data-go]'); await ap.waitForSelector('text=Кандидатурата е изпратена'); await ap.shot('13-sent');
await ow.goto(PAGE + '?s=food&admin'); await ow.waitForSelector('.pin input, .adm .tabs'); if (await ow.locator('.pin input').count()) await ow.keyboard.type('12345'); await ow.click('.adm [data-tab=clients]'); await ow.waitForSelector('[data-ap]'); await ow.shot('14-candidate'); await ow.click('[data-ap]'); await ow.waitForSelector('.sheet [data-ok="1"]'); await ow.shot('15-decide'); await ow.click('.sheet [data-ok="1"]'); await ow.waitForSelector('.mn-code'); await ow.shot('16-code'); await ow.waitForFunction(() => !document.querySelector('[data-ap]'));
await tr.click('.mn-seg [data-k=list]'); await tr.waitForSelector('[data-mw]'); assert.equal(await tr.locator('[data-mc]').count(), 0); await tr.shot('5-list');
await tr.click('[data-mw]'); await tr.waitForSelector('[data-w=pin]'); assert.equal(await tr.locator('#ma-t2').count(), 0); await tr.shot('6-who'); await tr.click('.sheet .x, .sheet [data-close]'); await tr.waitForSelector('.sheet', { state: 'detached' });
await tr.click('[data-ma=invite]'); await tr.waitForSelector('#svq canvas', { state: 'attached' }); await tr.click('.sheet .x, .sheet [data-close]'); await tr.waitForSelector('.sheet', { state: 'detached' });
const me1 = await cl.evaluate(() => JSON.parse(localStorage.getItem('st:food:me')));
assert.ok((await call('POST', 'menu/intake', { studio: 'food', phone: me1.phone, token: me1.token, consent: true, a: { sex: 'F', by: 1990, h: 168, w: 70, tw: 62, goal: 'loss', move: 'mid', sport: '1', meals: '4', breakfast: true, diet: 'omni', intol: [], cond: [] } })).ok);
await cl.evaluate(() => StudioMenu.refresh()); await cl.click('#tbar [data-tab=day]'); await cl.waitForSelector('text=Преглежда го Иван Петров.'); await cl.shot('7-wait');
await tr.reload(); await tr.waitForSelector('[data-mc]'); assert.equal(await tr.locator('[data-mw]').count(), 0); await tr.click('[data-mc]'); await tr.waitForSelector('.mn-send'); await tr.shot('8-menu'); await tr.click('[data-ma=send]'); await tr.waitForSelector('.mn-ok');
// „Нов клиент“: measured first; the questionnaire asks the rest; another measurement → the menu by it
const shut = async (p) => { await p.click('.sheet .x, .sheet [data-close]'); await p.waitForSelector('.sheet', { state: 'detached' }); };
await tr.click('[data-ma=body]'); await tr.waitForSelector('.sheet [data-b=w]'); await tr.click('.sheet [data-go]'); assert.match(await tr.textContent('.sheet [data-err]'), /теглото/); await tr.fill('.sheet [data-b=w]', '69'); await tr.fill('.sheet [data-b=fat]', '95'); await tr.click('.sheet [data-go]'); await tr.waitForFunction(() => /Мазнини: проверете/.test(document.querySelector('.sheet [data-err]').textContent));
for (const [k, v] of [['fat', '36,5'], ['mus', '24,2'], ['visc', '11'], ['water', '44'], ['waist', '84']]) await tr.fill(`.sheet [data-b=${k}]`, v); await tr.shot('20-measure'); await tr.click('.sheet [data-go]'); await tr.waitForSelector('.sheet', { state: 'detached' }); await tr.waitForSelector('[data-ma=body] b:has-text("мазнини 36,5%")'); await tr.locator('[data-ma=body]').scrollIntoViewIfNeeded(); await tr.shot('21-detail');
if (await tr.locator('[data-ma=send]').count()) { await tr.click('[data-ma=send]'); await tr.waitForSelector('.mn-ok'); }
await cl.evaluate(() => StudioMenu.refresh()); await cl.click('#tbar [data-tab=day]'); await cl.waitForSelector('.mn-rev'); await cl.shot('22-rev'); await cl.click('#tbar [data-tab=look]'); await cl.waitForSelector('.ml-bt'); assert.equal(await cl.locator('.ml-bt > div').count(), 5); await cl.locator('.ml-bt').scrollIntoViewIfNeeded(); await cl.shot('23-body');
await tr.click('[data-ma=list]'); await tr.click('[data-ma=new]'); await tr.waitForSelector('#nc-n'); await tr.fill('#nc-n', 'Силвия Нова'); await tr.fill('#nc-p', '0888 555 777'); await tr.click('.sheet [data-sx=F]'); await tr.fill('#nc-y', '1988'); await tr.fill('#nc-h', '170'); await tr.fill('.sheet [data-b=w]', '81,5'); await tr.fill('.sheet [data-b=fat]', '34'); await tr.click('.sheet [data-go]'); assert.match(await tr.textContent('.sheet [data-err]'), /съгласието/); await tr.click('#nc-ok'); await tr.shot('24-new');
await tr.click('.sheet [data-go]'); await tr.waitForSelector('.sheet .mn-code'); const pin1 = (await tr.textContent('.sheet .mn-code')).trim(); assert.match(pin1, /^\d{4}$/); await tr.shot('25-pin'); await shut(tr); await tr.waitForSelector('[data-mw]:has-text("Силвия Нова")');
await tr.click('[data-mw]:has-text("Силвия Нова")'); await tr.click('.sheet [data-w=body]'); await tr.waitForSelector('.sheet .mn-bl'); assert.match(await tr.textContent('.sheet .mn-bl'), /81,5 кг · мазнини 34%/); await shut(tr);
const nw = await open1('new'), h1 = await call('POST', 'hello', { studio: 'food', phone: '+359888555777', name: 'Силвия Нова', terms: true, pin: pin1 }), t1 = h1.token; assert.ok(t1);
await nw.addInitScript((t) => localStorage.setItem('st:food:me', JSON.stringify({ name: 'Силвия Нова', phone: '+359888555777', token: t })), t1); await nw.goto(PAGE + '?s=food'); await nw.click('[data-mn=ask]'); await nw.waitForSelector('.mn-kn'); assert.match(await nw.textContent('.mn-kns'), /Жена, \d+ г\., 170 см[\s\S]*81,5 кг[\s\S]*Измерено на/); await nw.shot('26-known'); assert.ok(!NOISE.test(await nw.evaluate(() => document.body.innerText)));
// a question to the specialist: from the adviser's sheet, answered, seen; to the team — the specialist does not see it
await cl.click('#tbar [data-tab=day]'); await cl.click('[data-mn=chat]'); await cl.click('.sheet [data-ok]'); await cl.waitForSelector('.sheet [data-tk=me]'); await cl.fill('#mn-in', 'Имам диабет, какво да ям?'); await cl.click('.sheet [data-say]'); await cl.waitForSelector('.sheet [data-pass]'); await cl.shot('30-pass');
await cl.click('.sheet [data-pass]'); await cl.waitForSelector('.sheet [data-fill]'); assert.equal(await cl.inputValue('#mn-tx'), 'Имам диабет, какво да ям?'); await cl.click('.sheet [data-fill] >> nth=0'); await cl.shot('31-ask'); await cl.click('.sheet [data-send]'); await cl.waitForSelector('.mn-me .me'); assert.equal(await cl.inputValue('#mn-tx'), '');
await cl.click('.sheet [data-own]'); await cl.fill('#mn-tx', 'Приложението е чудесно.'); await cl.click('.sheet [data-send]'); await cl.waitForSelector('.mn-me .me >> text=чудесно'); await cl.shot('32-own'); assert.ok(!NOISE.test(await cl.evaluate(() => document.querySelector('.sheet').innerText))); await shut(cl);
await tr.evaluate(() => 0); await tr.reload(); await tr.waitForSelector('.ml-nd:has-text("Чака отговор")'); await tr.shot('33-list'); await tr.click('[data-mc]'); await tr.waitForSelector('.mn-ask'); assert.doesNotMatch(await tr.textContent('.mn-ask'), /чудесно/); await tr.shot('34-card'); await tr.click('[data-ma=talk]'); await tr.waitForSelector('#mn-tx'); assert.doesNotMatch(await tr.textContent('.sheet'), /чудесно/); await tr.click('.sheet [data-l] >> nth=0'); await tr.shot('35-answer'); await tr.click('.sheet [data-send]'); await tr.waitForSelector('.sheet', { state: 'detached' }); assert.equal(await tr.locator('.mn-ask').count(), 0);
await cl.reload(); await cl.waitForSelector('[data-mn=talk]:has-text("Имате отговор")'); await cl.shot('36-got'); await cl.click('[data-mn=talk]'); await cl.waitForSelector('.mn-me .ai >> text=Ще го променя'); await cl.shot('37-read'); await shut(cl); assert.equal(await cl.locator('[data-mn=talk]:has-text("Имате отговор")').count(), 0);
// what the specialist pays: switched on in the settings, the own bill, the owner marks it; the client sees nothing of it
await shut(ow); await ow.click('.adm [data-tab=settings]'); await ow.click('summary:has-text("Вход и приложение")'); assert.equal(await ow.isChecked('#s-menufee'), false); await ow.check('#s-menufee'); await ow.fill('#s-feehow', 'Банкова сметка BG00 XXXX\nОснование: името Ви и месецът'); await ow.locator('#s-menufee').scrollIntoViewIfNeeded(); await ow.shot('40-fee-set'); await ow.click('#s-save'); await ow.waitForSelector('text=Запазено ✓');
const mon = (k) => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + k, 15)).toISOString().slice(0, 7); }, cfgOf = () => JSON.parse(db.prepare("SELECT settings FROM studios WHERE id = 'food'").get().settings);
assert.equal(cfgOf().menuFee, mon(1)); assert.ok(!(await call('POST', 'admin/settings', { studio: 'food', settings: { ...cfgOf(), menuFee: mon(-3) } }, A)).error);
for (const [m, n] of [[0, 7], [-1, 11], [-2, 3]]) for (let i = 0; i < n; i++) db.prepare('INSERT INTO menu_active VALUES (?, ?, ?, ?, 1)').run('food', mon(m), 'x' + i, tid);
await tr.reload(); await tr.click('.mn-seg [data-k=bill]'); await tr.waitForSelector('.mn-bill >> text=15'); assert.match(await tr.textContent('.mn-note.warn'), /неплатена сметка/); await tr.shot('41-bill'); await tr.click('.mn-bill [data-i]'); await tr.waitForSelector('.imodal >> text=1,50 €'); await tr.shot('42-how'); await tr.click('[data-ix]');
await tr.click('.mn-seg [data-k=list]'); await tr.click('[data-ma=new]'); await tr.fill('#nc-n', 'Още Една'); await tr.fill('#nc-p', '0888 555 778'); await tr.check('#nc-ok'); await tr.click('.sheet [data-go]'); await tr.waitForFunction(() => /неплатена сметка/.test(document.querySelector('.sheet [data-err]').textContent)); await shut(tr);
await ow.reload(); await ow.waitForSelector('.pin input, .adm .tabs'); if (await ow.locator('.pin input').count()) await ow.keyboard.type('12345'); await ow.click('.adm [data-tab=settings]'); await ow.click('#s-coach summary'); await ow.waitForSelector('#a-coach >> text=дължи 30 €'); await ow.shot('43-owes'); await ow.click(`#a-coach [data-t="${tid}"]`); await ow.click('[data-k=bill]'); await ow.waitForSelector('.sheet [data-m]'); await ow.shot('44-mark');
for (let i = 0; i < 2; i++) { await ow.click('.sheet [data-p="1"]'); await ow.waitForFunction((n) => document.querySelectorAll('.sheet [data-p=""]').length === n, i + 1); } await shut(ow);
await tr.click('.mn-seg [data-k=bill]'); await tr.waitForSelector('.mn-st:has-text("Платено")'); assert.equal(await tr.locator('.mn-note.warn').count(), 0); await cl.evaluate(() => StudioMenu.refresh()); assert.doesNotMatch(await cl.evaluate(() => document.body.innerText + JSON.stringify(StudioApp.cfg())), /неплатен|menuFee|BG00|такса/i);
await tr.click('.mn-seg [data-k=list]'); await tr.click('[data-mc]');
await tr.click('[data-ma=who]'); await tr.click('[data-w=off]'); await tr.waitForSelector('.mn-3k'); await tr.waitForFunction(() => !document.querySelector('[data-mc]'));
for (const p of [ow, tr]) { assert.ok(!/[Тт]реньор/.test(await p.evaluate(() => document.body.innerText))); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); }
}
assert.deepEqual(noisy, []); assert.deepEqual(errors, []);
console.log('✓ Само меню на екрана', TAG, MODE, '→', OUT);
await browser.close(); server.close();
