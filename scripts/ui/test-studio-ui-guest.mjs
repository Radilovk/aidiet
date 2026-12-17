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
const OUT = process.env.UI_SHOTS || join(tmpdir(), 'studio-ui-shots');   // the guest set: «Разглеждане без профил» on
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
const tok = (await call('POST', 'admin/login', { studio: 'burgas', pin: '12345' })).token;
const all = (h) => ({ mon: h, tue: h, wed: h, thu: h, fri: h, sat: h, sun: h });   // every day open: the test must not depend on today's date
await call('POST', 'admin/settings', { studio: 'burgas', settings: { brand: { name: 'XBODY Бургас', tagline: 'EMS тренировки · 20 минути', color: '#d32f2f' },
  address: 'бул. Демокрация 15, Бургас', phone: '0888 123 456', price: 25, texts: { hero: '20 минути EMS = 90 минути класическа тренировка.', message: 'Носете удобни дрехи и вода.' },
  slot: { minutes: 30, buffer: 0 }, hours: all([['08:00', '12:00'], ['15:00', '20:00']]), rules: { minNoticeMin: 60, daysAhead: 30, maxPerDay: 2, maxUpcoming: 6, freeCancelHours: 24 },
  guarantee: 'none', guestBrowse: true } }, { Authorization: 'Bearer ' + tok });

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }); page.setDefaultTimeout(8000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.route('https://aidiet.radilov-k.workers.dev/**', async (route) => {
  const rq = route.request();
  const r = await handleStudioApi(new Request(rq.url(), { method: rq.method(), headers: rq.headers(), body: ['GET', 'HEAD'].includes(rq.method()) ? undefined : rq.postData() }), env, { waitUntil() {} });
  const headers = {}; r.headers.forEach((v, k) => { headers[k] = v; });
  await route.fulfill({ status: r.status, headers, body: Buffer.from(await r.arrayBuffer()) });
});
let fails = 0;
const step = async (name, fn) => { try { await fn(); console.log('✓', name); } catch (e) { fails++; console.log('✗', name, e.message.split('\n')[0]); await page.screenshot({ path: `${OUT}/fail-guest-${name.replace(/\W+/g, '_')}.png` }); } };

await page.goto(PAGE + '?s=burgas');
await step('a guest: the studio opens straight away — no first-open form', async () => {
  await page.waitForSelector('text=XBODY Бургас'); await page.waitForSelector('#cal-card #cal-open'); await page.waitForTimeout(800);
  if (await page.locator('#onb:not(.hidden)').count()) throw new Error('the first-open form came up');
  await page.screenshot({ path: `${OUT}/guest-0-open.png` });
});
await step('Профил for a guest: «Създай профил» opens the form, «Не сега» goes back to browsing', async () => {
  await page.click('[data-tab=profile]');
  await page.waitForSelector('.sheet:has-text("Разглеждате като гост")');
  await page.screenshot({ path: `${OUT}/guest-1-profile.png` });
  await page.click('.sheet [data-go=mk]');
  await page.waitForSelector('#onb:not(.hidden) #onb-skip:visible');
  await page.click('#onb-skip');
  await page.waitForSelector('#onb', { state: 'hidden' });
});
await step('the first booking asks name, phone, e-mail and the rules — then it is booked', async () => {
  await page.click('#cal-open'); await page.waitForSelector('.slot');
  let days = page.locator('.day.has');
  if ((await days.count()) < 4) { await page.click('#next'); await page.waitForTimeout(700); days = page.locator('.day.has'); }
  await days.nth(Math.min(3, (await days.count()) - 1)).click();
  await page.locator('[data-slot]').nth(0).click();
  await page.waitForSelector('#bar:not(.hidden)'); await page.click('#bar-go');
  await page.waitForSelector('#b-name'); await page.waitForSelector('#b-email');
  await page.fill('#b-name', 'Гост Петров'); await page.fill('#b-phone', '0888 777 888');
  await page.click('[data-go=book]');
  if (!/имейл/i.test(await page.locator('#b-err').textContent())) throw new Error('no e-mail asked: ' + await page.locator('#b-err').textContent());
  await page.fill('#b-email', 'gost@example.com');
  await page.click('[data-go=book]');
  if (!/правилата/.test(await page.locator('#b-err').textContent())) throw new Error('the rules were not asked');
  await page.check('#b-terms');
  await page.screenshot({ path: `${OUT}/guest-2-book.png` });
  await page.click('[data-go=book]');
  await page.waitForSelector('text=Записани');
  await page.click('.sheet [data-close]');
  const c = db.prepare("SELECT name, phone, email FROM clients WHERE studio_id='burgas'").all();
  if (!c.some((x) => x.name === 'Гост Петров')) throw new Error('no client stored: ' + JSON.stringify(c));
});
await step('after the booking: a profile, nothing asked on reload', async () => {
  await page.reload(); await page.waitForSelector('#mine [data-own]', { state: 'attached' }); await page.waitForTimeout(500);
  if (await page.locator('#onb:not(.hidden)').count()) throw new Error('the form came up');
  await page.click('[data-tab=profile]');
  await page.waitForSelector('.sheet:has-text("Лични данни")');
});
console.log('page errors:', errors.length ? errors : 'none');
await browser.close();
globalThis.fetch = realFetch;
process.exit(fails || errors.length ? 1 : 0);
