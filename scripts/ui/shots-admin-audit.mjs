import { readFileSync, mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const PAGE = pathToFileURL(join(ROOT, 'studio.html')).href;
// Playwright: from node_modules (CI: npm i --no-save playwright) or from PLAYWRIGHT_MODULES (a folder with node_modules)
const { chromium } = createRequire(process.env.PLAYWRIGHT_MODULES ? process.env.PLAYWRIGHT_MODULES + '/' : import.meta.url)('playwright');
const launch = () => chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, timeout: 60000 });
const { handleStudioApi } = await import('../../studio-platform/index.js');
const OUT = process.env.UI_SHOTS || join(tmpdir(), 'studio-ui-shots');
mkdirSync(OUT, { recursive: true });

const db = new DatabaseSync(':memory:');
db.exec(readFileSync(join(ROOT, 'studio-platform/schema.sql'), 'utf8'));
const stmt = (sql, args = []) => ({ bind: (...a) => stmt(sql, a), first: async () => db.prepare(sql).get(...args) ?? null,
  all: async () => ({ results: db.prepare(sql).all(...args) }), run: async () => ({ meta: { changes: db.prepare(sql).run(...args).changes } }) });
const store = new Map();
const env = { STUDIO_DB: { prepare: (s) => stmt(s), batch: async (l) => { for (const s of l) await s.run(); } },
  page_content: { get: async (k) => store.get(k) ?? null, put: async (k, v) => store.set(k, v), delete: async (k) => store.delete(k) },
  STUDIO_MASTER_KEY: 'm'.repeat(20) };
const realFetch = globalThis.fetch;
globalThis.fetch = async () => new Response('{}', { status: 404 });   // no Google, no Stripe here
const call = async (method, path, body, headers = {}) => {
  const r = await handleStudioApi(new Request('https://w/api/s/' + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: method === 'GET' ? undefined : JSON.stringify(body) }), env, { waitUntil() {} });
  return r.json();
};
await call('POST', 'master/studio', { id: 'burgas', name: 'XBODY Бургас', pin: '12345' }, { 'X-Master-Key': 'm'.repeat(20) });
const login = await call('POST', 'admin/login', { studio: 'burgas', pin: '12345' });
const tok = login.token;
const all = (h) => ({ mon: h, tue: h, wed: h, thu: h, fri: h, sat: h, sun: h });   // every day open: the test must not depend on today's date
await call('POST', 'admin/settings', { studio: 'burgas', settings: { brand: { name: 'XBODY Бургас', tagline: 'EMS тренировки · 20 минути', color: '#d32f2f' },
  address: 'бул. Демокрация 15, Бургас', phone: '0888 123 456', price: 25, texts: { hero: '20 минути EMS = 90 минути класическа тренировка.', message: 'Носете удобни дрехи и вода.' },
  slot: { minutes: 30, buffer: 0 }, hours: all([['08:00', '12:00'], ['15:00', '20:00']]), rules: { minNoticeMin: 60, daysAhead: 30, maxPerDay: 2, maxUpcoming: 6, freeCancelHours: 24 },
  guarantee: 'card_or_code', services: [{ id: 'ems', name: 'EMS тренировка', minutes: 20, price: 25 }, { id: 'lymph', name: 'Лимфодренаж', minutes: 30, price: 30 }] } }, { Authorization: 'Bearer ' + tok });

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }); page.setDefaultTimeout(8000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.route('https://aidiet.radilov-k.workers.dev/**', async (route) => {
  const rq = route.request();
  const r = await handleStudioApi(new Request(rq.url(), { method: rq.method(), headers: rq.headers(), body: ['GET', 'HEAD'].includes(rq.method()) ? undefined : rq.postData() }), env, { waitUntil() {} }, {});
  const headers = {}; r.headers.forEach((v, k) => { headers[k] = v; });
  await route.fulfill({ status: r.status, headers, body: Buffer.from(await r.arrayBuffer()) });
});
let fails = 0;
/* the admin's every screen and sheet, phone and desktop, light and dark — for a look by eye (not a test) */
const H = { Authorization: 'Bearer ' + tok };
await call('POST', 'admin/settings', { studio: 'burgas', settings: { ...JSON.parse(db.prepare("SELECT settings FROM studios WHERE id='burgas'").get().settings),
  cards: [{ id: 'ems8', name: '8 EMS тренировки', items: [{ service: 'ems', count: 8 }], price: 180, cashPrice: 170, days: 60 }, { id: 'lym4', name: 'Лимфодренаж ×4', items: [{ service: 'lymph', count: 4 }], price: 100, days: 45 }] } }, H);
const now = Date.now();
const people = [['+359888000001', 'Мария Петрова'], ['+359888000002', 'Иван Колев'], ['+359888000003', 'Петя Ангелова'], ['+359888000004', 'Георги Димитров-Стоянов'], ['+359888000005', 'Деница Илиева']];
let k = 0;
for (const [ph, nm] of people) db.prepare("INSERT OR IGNORE INTO clients (studio_id, phone, name, email, created_at) VALUES ('burgas', ?, ?, ?, ?)").run(ph, nm, 'x' + (k++) + '@example.com', now - 50 * 864e5);
const { zonedMs, zonedParts } = await import('../../studio-platform/slots.js');
const today = zonedParts(now, 'Europe/Sofia').ymd;
const bk = (id, ph, nm, hm, dayOff, svc, price, status = 'booked') => {
  const d = new Date(Date.parse(today + 'T12:00:00Z') + dayOff * 864e5).toISOString().slice(0, 10);
  const at = zonedMs(d, hm, 'Europe/Sofia');
  db.prepare("INSERT INTO bookings (id, studio_id, start_ms, end_ms, status, phone, name, source, created_at, changed_at) VALUES (?, 'burgas', ?, ?, ?, ?, ?, 'app', ?, ?)").run(id, at, at + 20 * 60e3, status, ph, nm, at, at);
  db.prepare("INSERT INTO booking_meta (booking_id, studio_id, service, service_name, price) VALUES (?, 'burgas', ?, ?, ?)").run(id, svc, svc === 'ems' ? 'EMS тренировка' : 'Лимфодренаж', price);
};
bk('b1', ...people[0], '08:00', 0, 'ems', 25); bk('b2', ...people[1], '09:30', 0, 'lymph', 30); bk('b3', ...people[3], '17:00', 0, 'ems', 25);
bk('b4', ...people[2], '10:00', 1, 'ems', 25); bk('b5', ...people[4], '11:00', -1, 'ems', 25, 'noshow');
for (let i = 2; i < 30; i += 3) bk('h' + i, ...people[i % 5], '12:00', -i, 'ems', 25);
await call('POST', 'admin/card-sell', { studio: 'burgas', phone: '+359888000001', card: 'ems8', by: 'Ани' }, H);
const w = (await call('POST', 'admin/pos/product', { studio: 'burgas', kind: 'good', name: 'Вода 0,5 л', grp: 'Напитки', price: 2, stock: 24, minStock: 6 }, H)).id;
await call('POST', 'admin/pos/product', { studio: 'burgas', kind: 'good', name: 'Протеинов бар шоколад', grp: 'Храни', price: 4.5, stock: 3, minStock: 5 }, H);
await call('POST', 'admin/pos/product', { studio: 'burgas', kind: 'good', name: 'Изотоник 0,75 л', grp: 'Напитки', price: 3.2, stock: 12, minStock: 4 }, H);
await call('POST', 'admin/pos/product', { studio: 'burgas', kind: 'service', name: 'Наем на кърпа', grp: 'Други', price: 2 }, H);
await call('POST', 'admin/pos/shift', { studio: 'burgas', action: 'open', amount: 100, by: 'Ани' }, H);
await call('POST', 'admin/pos/sale', { studio: 'burgas', items: [{ kind: 'good', ref: w, qty: 2 }, { kind: 'svc', ref: 'ems' }], cash: 29, card: 0, given: 50, by: 'Ани', phone: '+359888000002' }, H);
await call('POST', 'admin/promos', { studio: 'burgas' }, H).catch(() => {});

const shots = process.env.AUDIT_OUT; mkdirSync(shots, { recursive: true });
const sizes = [['p', 390, 844], ['d', 1280, 800]];
await page.addInitScript((v) => { try { sessionStorage.setItem('st:burgas:admin', v); localStorage.setItem('xb-pos-op', 'Ани'); } catch (_) {} }, JSON.stringify(login));
await page.goto(PAGE + '?s=burgas');
await page.waitForSelector('#logo, #onb-logo', { state: 'attached' });
const el = (await page.isVisible('#onb-logo')) ? '#onb-logo' : '#logo';
for (let i = 0; i < 7; i++) await page.click(el);
await page.waitForSelector('#adm .stats');
const snap = async (name, full = false) => {
  for (const [s, wd, ht] of sizes) {
    await page.setViewportSize({ width: wd, height: ht }); await page.waitForTimeout(350);
    for (const sc of ['light', 'dark']) { await page.emulateMedia({ colorScheme: sc }); await page.waitForTimeout(300); await page.screenshot({ path: `${shots}/${name}-${s}-${sc}.png`, fullPage: full }); }
  }
  await page.emulateMedia({ colorScheme: 'light' }); await page.setViewportSize({ width: 390, height: 844 });
};
const tab = async (t, sel) => { await page.click(`[data-tab=${t}]`); if (sel) await page.waitForSelector(sel); await page.waitForTimeout(300); };
const sheetSnap = async (name, open, sel) => {
  for (const [s, wd, ht] of sizes) {
    await page.setViewportSize({ width: wd, height: ht }); await page.waitForTimeout(300);
    await open(); await page.waitForSelector(sel); await page.waitForTimeout(600);
    await page.screenshot({ path: `${shots}/${name}-${s}-light.png` });
    await page.emulateMedia({ colorScheme: 'dark' }); await page.waitForTimeout(300); await page.screenshot({ path: `${shots}/${name}-${s}-dark.png` }); await page.emulateMedia({ colorScheme: 'light' });
    await page.evaluate(() => { try { window.StudioApp.closeSheet(); } catch (_) {} document.querySelector('.sheet [data-close]') && document.querySelector('.sheet [data-close]').click(); });
    await page.waitForSelector('.sheet', { state: 'detached' }).catch(() => {}); await page.waitForTimeout(300);
  }
  await page.setViewportSize({ width: 390, height: 844 });
};
await tab('today', '.bk'); await snap('01-today');
await sheetSnap('01b-add', () => page.click('[data-a=add]'), '.sheet #n-name');
await tab('pos', '.pos-tile'); await snap('02-pos-sell');
await page.click('.pos-tile.k-good'); await page.click('.pos-tile.k-service'); await snap('02b-pos-basket');
await sheetSnap('02c-pay', () => page.click('[data-pgo=pay]:visible'), '.sheet .pb-l');
await sheetSnap('02d-who', () => page.click('[data-pgo=who]'), '.sheet #pw-q');
await sheetSnap('02e-close', () => page.click('[data-pgo=close]'), '.sheet .pos-z');
await page.click('[data-pseg=goods]'); await page.waitForSelector('.pg-r'); await snap('03-goods');
await sheetSnap('03b-product', () => page.click('[data-pgo=new]'), '.sheet #pp-name');
await sheetSnap('03c-stock', () => page.click('.pg-s'), '.sheet #sk-qty');
await page.click('[data-pseg=report]'); await page.waitForSelector('.pos-kpi'); await snap('04-report', true);
await sheetSnap('04b-sale', () => page.click('.ps-r'), '.sheet .pos-rc');
await page.click('[data-pseg=sell]');
await tab('clients', '.bk'); await snap('05-clients');
await sheetSnap('05b-client', () => page.click('[data-cpos]'), '.sheet #cp-body .pos-z');
await tab('cards'); await page.waitForTimeout(800); await snap('06-cards');
await tab('promos'); await page.waitForTimeout(800); await snap('07-promos');
await page.click('[data-prseg=codes]'); await page.waitForTimeout(400); await snap('07b-codes');
await tab('growth'); await page.waitForTimeout(1000); await snap('08-growth');
await tab('settings', '#s-save'); await snap('09-settings');
await sheetSnap('10-tint', () => page.click('#a-tint'), '.sheet .tint');
console.log('page errors:', errors.length ? errors : 'none');
await browser.close();
