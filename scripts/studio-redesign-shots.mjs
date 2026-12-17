// Pictures of the studio client screen at 390 px, light and dark: SHOTS=<folder> node scripts/studio-redesign-shots.mjs
import { readFileSync, mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
const ROOT = fileURLToPath(new URL('../', import.meta.url));
const PAGE = pathToFileURL(join(ROOT, 'studio.html')).href;
// Playwright: from node_modules (CI: npm i --no-save playwright) or from PLAYWRIGHT_MODULES (a folder with node_modules)
const { chromium } = createRequire(import.meta.url)('playwright');
const launch = () => chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, timeout: 60000 });
const { handleStudioApi } = await import('../studio-platform/index.js');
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
const tok = (await call('POST', 'admin/login', { studio: 'burgas', pin: '12345' })).token;
const all = (h) => ({ mon: h, tue: h, wed: h, thu: h, fri: h, sat: h, sun: h });   // every day open: the test must not depend on today's date
await call('POST', 'admin/settings', { studio: 'burgas', settings: { brand: { name: 'XBODY Бургас', tagline: 'EMS тренировки · 20 минути', color: '#d32f2f' },
  address: 'бул. Демокрация 15, Бургас', phone: '0888 123 456', price: 25, texts: { hero: '20 минути EMS = 90 минути класическа тренировка.', message: 'Носете удобни дрехи и вода.' },
  slot: { minutes: 30, buffer: 0 }, hours: all([['08:00', '12:00'], ['15:00', '20:00']]), rules: { minNoticeMin: 60, daysAhead: 30, maxPerDay: 2, maxUpcoming: 6, freeCancelHours: 24 },
  guarantee: 'card_or_code' } }, { Authorization: 'Bearer ' + tok });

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
const step = async (name, fn) => { try { await fn(); console.log('✓', name); } catch (e) { fails++; console.log('✗', name, e.message.split('\n')[0]); await page.screenshot({ path: `${OUT}/fail-${name.replace(/\W+/g, '_')}.png` }); } };

const OUT2 = process.env.SHOTS; mkdirSync(OUT2, { recursive: true });
const pg0 = await browser.newPage();
const jpg = (c1, c2, h = 600, t = '-20% през декември') => pg0.evaluate(([a, b, h, t]) => { const c = document.createElement('canvas'); c.width = 1200; c.height = h; const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 1200, h); gr.addColorStop(0, a); gr.addColorStop(1, b); g.fillStyle = gr; g.fillRect(0, 0, 1200, h); g.fillStyle = '#fff'; g.font = 'bold 90px sans-serif'; g.fillText(t, 80, h / 2 + 30); return c.toDataURL('image/jpeg', 0.85); }, [c1, c2, h, t]);
const A = { Authorization: 'Bearer ' + tok };
const svcs = [{ id: 'ems', name: 'EMS тренировка', minutes: 20, price: 25, about: '20 минути, цялото тяло', text: 'Електрическа стимулация на мускулите под наблюдението на треньор.\n\nПодходяща за всяка възраст.', effects: 'Сила\nПо-добра стойка\nСтегнато тяло', faq: [{ q: 'Боли ли?', a: 'Не, усещането е като масаж.' }, { q: 'Колко често?', a: 'Два пъти седмично.' }] },
  { id: 'lymph', name: 'Лимфодренаж', minutes: 30, price: 30, about: 'Лекота в краката' }];
await call('POST', 'admin/settings', { studio: 'burgas', settings: { ...JSON.parse(db.prepare("SELECT settings FROM studios WHERE id='burgas'").get().settings), services: svcs, social: { web: 'https://example.com', instagram: 'https://instagram.com/x', viber: '+359888123456' }, texts: { hero: '20 минути EMS = 90 минути класическа тренировка.', message: 'Носете удобни дрехи и вода.', about: 'Студио за EMS тренировки в центъра на Бургас.' } } }, A);
await call('POST', 'admin/image', { studio: 'burgas', kind: 'svc', id: 'ems', n: 0, dataUrl: await jpg('#d32f2f', '#6a1b9a', 900, 'EMS') }, A);
// the second service has its own icon (a PNG, clear background): a white lightning on a round green field
const iconPng = await pg0.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d'); g.fillStyle = '#2e7d32'; g.beginPath(); g.arc(256, 256, 240, 0, 7); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(290, 70); g.lineTo(150, 290); g.lineTo(250, 290); g.lineTo(220, 450); g.lineTo(360, 220); g.lineTo(260, 220); g.closePath(); g.fill(); return c.toDataURL('image/png'); });
await call('POST', 'admin/image', { studio: 'burgas', kind: 'svc', id: (JSON.parse(db.prepare("SELECT settings FROM studios WHERE id='burgas'").get().settings).services[1] || {}).id || 'x', n: 3, dataUrl: iconPng }, A);
await call('POST', 'admin/image', { studio: 'burgas', kind: 'banner', id: 'b1', dataUrl: await jpg('#d32f2f', '#ff8a65') }, A);
await call('POST', 'admin/image', { studio: 'burgas', kind: 'banner', id: 'b2', dataUrl: await jpg('#1565c0', '#26a69a') }, A);
const st = JSON.parse(db.prepare("SELECT settings FROM studios WHERE id='burgas'").get().settings);
console.log('banners', JSON.stringify(st.banners), 'photos', JSON.stringify((st.services||[])[0].photos));
const DESK = Boolean(process.env.DESK);   // DESK=1: the admin at 1440×900, each tab
for (const scheme of ['light', 'dark']) {
  const ctx = await browser.newContext({ viewport: DESK ? { width: 1440, height: 900 } : { width: 390, height: 844 }, deviceScaleFactor: DESK ? 1 : 2, colorScheme: scheme });
  const p = await ctx.newPage(); p.setDefaultTimeout(8000);
  await p.route('https://aidiet.radilov-k.workers.dev/**', async (route) => { const rq = route.request();
    const r = await handleStudioApi(new Request(rq.url(), { method: rq.method(), headers: rq.headers(), body: ['GET', 'HEAD'].includes(rq.method()) ? undefined : rq.postData() }), env, { waitUntil() {} });
    const h = {}; r.headers.forEach((v, k) => { h[k] = v; }); await route.fulfill({ status: r.status, headers: h, body: Buffer.from(await r.arrayBuffer()) }); });
  p.on('pageerror', (e) => console.log(scheme, 'ERR', e.message));
  await p.goto(PAGE + '?s=burgas');
  await p.waitForSelector('#onb:not(.hidden)');
  await p.fill('#onb-name', 'Иван Петров'); await p.fill('#onb-phone', scheme === 'dark' ? '0888 111 333' : '0888 111 222'); await p.fill('#onb-email', 'ivan@example.com'); await p.check('#onb-terms'); await p.click('#onb-go');
  await p.waitForSelector('#onb', { state: 'hidden' }); await p.waitForTimeout(1200);
  // one booked hour: the «Следващ час» row
  await p.click('#cal-open'); await p.waitForSelector('.slot');
  let days = p.locator('.day.has');
  if ((await days.count()) < 4) { await p.click('#next'); await p.waitForTimeout(700); days = p.locator('.day.has'); }
  await days.nth(Math.min(3, (await days.count()) - 1)).click();
  await p.locator('[data-slot]').nth(0).click(); await p.click('#bar-go'); await p.click('[data-go=book]');
  await p.waitForSelector('text=Записани'); await p.click('.sheet [data-close]');
  await p.goto(PAGE + '?s=burgas'); await p.waitForSelector('#next-btn:not(.hidden)'); await p.waitForTimeout(1000);
  const sh = (n) => p.screenshot({ path: `${OUT2}/${scheme}-${n}.png` });
  await sh('1-home'); await p.screenshot({ path: `${OUT2}/${scheme}-1-home-full.png`, fullPage: true });
  await p.click('[data-tab=hours]'); await p.waitForTimeout(700); await sh('1b-tab-hours');
  await p.click('[data-tab=profile]'); await p.waitForTimeout(700); await sh('1c-tab-profile');
  await p.click('[data-tab=profile]'); await p.waitForTimeout(500);
  await p.click('#svc-main'); await p.waitForSelector('.svl'); await p.waitForTimeout(500); await sh('2-services');
  await p.click('[data-svc-info=ems]'); await p.waitForSelector('.svp-meta'); await p.waitForTimeout(700); await sh('3-service');
  await p.evaluate(() => { const s = document.querySelector('.sheet'); s.scrollTop = s.scrollHeight; }); await p.waitForTimeout(300); await sh('3b-service-end');
  await p.click('.sheet [data-close], .sheet [data-back]').catch(() => {}); await p.keyboard.press('Escape').catch(() => {});
  await p.goto(PAGE + '?s=burgas'); await p.waitForTimeout(1200);
  await p.click('#sf-info'); await p.waitForSelector('.inf-head'); await p.waitForTimeout(500); await sh('4-info');
  // the admin: banners and a service's page
  await p.goto(PAGE + '?s=burgas'); await p.waitForTimeout(800);
  await p.evaluate((v) => sessionStorage.setItem('st:burgas:admin', v), JSON.stringify({ token: tok, expires: Date.now() + 3600e3 }));
  for (let i = 0; i < 7; i++) await p.click('#logo');
  await p.waitForSelector('#adm .stats'); await p.click('[data-tab=settings]');
  if (DESK) {
    for (const t of ['today', 'clients', 'codes', 'cards', 'promos', 'settings']) { await p.click(`[data-tab=${t}]`).catch(() => {}); await p.waitForTimeout(700); await sh('desk-' + t); }
    await p.click('.adm-idx a:has-text("Часове и график")'); await p.waitForTimeout(900); await sh('desk-settings-jump');
    await p.click('[data-tab=today]'); await p.waitForTimeout(500); await p.click('[data-a=add]'); await p.waitForTimeout(700); await sh('desk-sheet');
    await ctx.close(); continue;
  }
  await sh('5a-admin-settings');
  for (const t of ['Профил на студиото', 'Контакти и мрежи']) { await p.click(`summary:has-text("${t}")`); }
  await p.locator('summary:has-text("Профил на студиото")').scrollIntoViewIfNeeded(); await p.waitForTimeout(400); await sh('5b-admin-profile');
  await p.locator('summary:has-text("Контакти и мрежи")').scrollIntoViewIfNeeded(); await p.waitForTimeout(400); await sh('5c-admin-contacts');
  await p.click('summary:has-text("Вход и приложение")'); await p.locator('summary:has-text("Вход и приложение")').scrollIntoViewIfNeeded(); await p.waitForTimeout(400); await sh('5d-admin-app');
  await p.click('summary:has-text("Начален екран")');
  await p.locator('#bn-list').scrollIntoViewIfNeeded(); await p.evaluate(() => window.scrollBy(0, 120)); await p.waitForTimeout(600); await sh('5-admin-banners');
  await p.click('summary:has-text("Начален екран")');
  await p.click('summary:has-text("Услуги")');
  await p.locator('.svc-ed[data-id=ems] .svc-pg > summary').click();
  await p.locator('.svc-ed[data-id=ems] .svc-pg').scrollIntoViewIfNeeded(); await p.waitForTimeout(600); await sh('6-admin-service-page');
  await p.locator('.svc-ed[data-id=ems] .svc-ph:not(.svc-icr .svc-ph)').scrollIntoViewIfNeeded(); await p.waitForTimeout(400); await sh('6b-admin-service-photos');
  await ctx.close();
}
await browser.close();
