// Calendars and cards in the studio page (studio.html), in a real browser against the real API (an in-memory D1):
// two calendars (Тренировки / Процедури), a client never two hours at once; the studio's cards bought before booking,
// the question once per service, the hours beyond a card at the single price; the admin's „Карти“ (request → paid in cash),
// the kinds editor, the schedule by calendar, the calendars in Настройки. Screenshots 390 px, light and dark.
//   PLAYWRIGHT_MODULES=/opt/node-tools node scripts/ui/test-studio-ui-cards.mjs
import { readFileSync, mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const PAGE = pathToFileURL(join(ROOT, 'studio.html')).href;
const { chromium } = createRequire(process.env.PLAYWRIGHT_MODULES ? process.env.PLAYWRIGHT_MODULES + '/' : import.meta.url)('playwright');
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
globalThis.fetch = async () => new Response('{}', { status: 404 });   // no Google, no Stripe here
const call = async (method, path, body, headers = {}) => {
  const r = await handleStudioApi(new Request('https://w/api/s/' + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: method === 'GET' ? undefined : JSON.stringify(body) }), env, { waitUntil() {} });
  return r.json();
};
await call('POST', 'master/studio', { id: 'ergo', name: 'Ergoline Студио', pin: '24680' }, { 'X-Master-Key': 'm'.repeat(20) });
const tok = (await call('POST', 'admin/login', { studio: 'ergo', pin: '24680' })).token;
const all = (h) => ({ mon: h, tue: h, wed: h, thu: h, fri: h, sat: h, sun: h });
await call('POST', 'admin/settings', { studio: 'ergo', settings: { brand: { name: 'Ergoline Студио', tagline: 'Тренировки и процедури', color: '#d32f2f' },
  address: 'ул. Александровска 10, Бургас', price: 25, slot: { minutes: 30, buffer: 0 }, hours: all([['09:00', '13:00'], ['15:00', '20:00']]),
  rules: { minNoticeMin: 60, daysAhead: 30, maxPerDay: 8, maxUpcoming: 20, freeCancelHours: 24 }, guarantee: 'none',
  calendars: [{ id: 'train', name: 'Тренировки' }, { id: 'proc', name: 'Процедури' }],
  services: [{ id: 'ems', name: 'EMS тренировка', minutes: 30, price: 25, calendar: 'train', about: '20 минути с личен треньор.', text: 'Костюмът с електроди включва дълбоките мускули.\n\nТренировката се води от треньор.', effects: 'Стягане\nПо-силен гръб', faq: [{ q: 'Колко често?', a: 'Два пъти седмично.' }] }, { id: 'sol', name: 'Солариум', minutes: 30, price: 12, calendar: 'proc' },
    { id: 'lymph', name: 'Лимфен дренаж', minutes: 30, price: 30, calendar: 'proc' }],
  cards: [{ id: 'ems8', name: 'Карта 8 тренировки', text: '8 EMS тренировки по 20 минути.', items: [{ service: 'ems', count: 8 }], price: 180, cashPrice: 160, days: 60 },
    { id: 'beauty', name: 'Пакет „Красота“', text: 'Солариум и лимфен дренаж — заедно.', items: [{ service: 'sol', count: 4 }, { service: 'lymph', count: 2 }], extra: 'Козметика за 20 € подарък', price: 100, cashPrice: 90, days: 45 }] } },
  { Authorization: 'Bearer ' + tok });

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, timeout: 60000 });
let fails = 0;
const errors = [];
async function newPage(scheme) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: scheme });
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/401/.test(m.text())) errors.push(m.text()); });
  page.on('dialog', (d) => d.accept(d.defaultValue()));   // the admin's prompts: the suggested amount
  await page.route('https://aidiet.radilov-k.workers.dev/**', async (route) => {
    const rq = route.request();
    const r = await handleStudioApi(new Request(rq.url(), { method: rq.method(), headers: rq.headers(), body: ['GET', 'HEAD'].includes(rq.method()) ? undefined : rq.postData() }), env, { waitUntil() {} });
    const headers = {}; r.headers.forEach((v, k) => { headers[k] = v; });
    await route.fulfill({ status: r.status, headers, body: Buffer.from(await r.arrayBuffer()) });
  });
  return page;
}
let page = await newPage('light');
const step = async (name, fn) => { try { await fn(); console.log('✓', name); } catch (e) { fails++; console.log('✗', name, e.message.split('\n')[0], '|', [...new Set(e.message.split('\n').filter((l) => /waiting for locator|intercepts|not visible|not stable|outside/.test(l)).map((l) => l.replace(/\x1b\[\d+m/g, '').trim()))].slice(0, 4).join(' / ')); await page.screenshot({ path: `${OUT}/fail-${name.replace(/\W+/g, '_')}.png` }); } };
const sheetText = () => page.locator('.sheet').innerText();
let day = '', emsTime = '';
const pickDay = async () => {   // the 3rd day with free hours (the same day for every service)
  await page.waitForSelector('.day.has');   // the month of a newly picked service is loaded first (CI is slow: 0 days counted → the next month)
  let days = page.locator('.day.has');
  if (!day && (await days.count()) < 4) { await page.click('#next'); await page.waitForTimeout(700); days = page.locator('.day.has'); }
  if (day && !(await page.locator(`[data-day="${day}"]`).count())) { await page.click('#prev'); await page.waitForSelector(`[data-day="${day}"]`); }
  if (!day) day = await days.nth(Math.min(2, (await days.count()) - 1)).getAttribute('data-day');
  await page.click(`[data-day="${day}"]`);
  await page.waitForSelector('[data-slot]');
};

await page.goto(PAGE + '?s=ergo');
await step('onboarding, then the cards under the service', async () => {
  await page.waitForSelector('#onb:not(.hidden)');
  await page.fill('#onb-name', 'Елена Иванова'); await page.fill('#onb-phone', '0888 222 333'); await page.fill('#onb-email', 'elena@example.com'); await page.check('#onb-terms'); await page.click('#onb-go');
  await page.waitForSelector('#onb', { state: 'hidden' });
  await page.waitForSelector('#cards-pick:not(.hidden)');
  const t = await page.innerText('#cards-pick');
  if (!/Карти и пакети/.test(t) || !/160/.test(t)) throw new Error('the cards line: ' + t);
  await page.waitForTimeout(450); await page.screenshot({ path: `${OUT}/k1-client-cards-line.png` });
});
await step('the cards sheet: the prices, cash cheaper', async () => {
  await page.click('#cards-pick');
  await page.waitForSelector('.kc-shop');
  const t = await sheetText();
  if (!/Карта 8 тренировки/.test(t) || /Красота/.test(t)) throw new Error('only the cards for EMS: ' + t);
  await page.waitForTimeout(450); await page.screenshot({ path: `${OUT}/k2-cards-sheet.png` });
  await page.click('.sheet [data-back]');
});
await step('EMS without a card: asked once — „Не, единично посещение“', async () => {
  await page.click('#cal-open'); await pickDay();
  emsTime = await page.locator('[data-slot]').nth(2).getAttribute('data-slot');
  await page.locator('[data-slot]').nth(2).click();
  await page.click('#bar-go');
  await page.click('.sheet [data-go=book]');
  await page.waitForSelector('text=Ползвате ли карта?');
  await page.waitForTimeout(450); await page.screenshot({ path: `${OUT}/k3-ask.png` });
  await page.click('.sheet [data-a=single]');
  await page.waitForSelector('text=Записани');
  await page.click('.sheet [data-close]');
});
await step('EMS again: not asked a second time', async () => {
  await pickDay();
  await page.locator('[data-slot]').nth(6).click();
  await page.click('#bar-go');
  await page.click('.sheet [data-go=book]');
  await page.waitForSelector('text=Записани');
  if (await page.locator('text=Ползвате ли карта?').count()) throw new Error('asked again');
  await page.click('.sheet [data-close]');
});
await step('Процедури: the EMS hour is not offered (one person, one time); own hour labelled', async () => {
  await page.waitForSelector('.sheet', { state: 'detached' });
  await page.click('#svc-main'); await page.waitForSelector('.sheet h3:has-text("Изберете услуга")');
  await page.click('.sheet [data-svc-pick=sol]'); await page.waitForSelector('.sheet', { state: 'detached' });
  await pickDay();
  const free = await page.locator('[data-slot]').evaluateAll((l) => l.map((x) => x.dataset.slot));
  if (free.includes(emsTime)) throw new Error('the client could book ' + emsTime + ' twice');
  const own = await page.locator('.slot.own small').allInnerTexts();
  if (!own.some((x) => /EMS/.test(x))) throw new Error('own hour label: ' + own.join(','));
  await page.waitForTimeout(450); await page.screenshot({ path: `${OUT}/k4-proc-day.png` });
});
await step('Солариум: asked — buy „Пакет Красота“ in cash, then back to the booking', async () => {
  await page.locator('[data-slot]').nth(0).click();
  await page.click('#bar-go');
  await page.click('.sheet [data-go=book]');
  await page.waitForSelector('text=Ползвате ли карта?');
  await page.click('.sheet [data-a=buy]');
  await page.waitForSelector('.kc-shop');
  await page.click('.kc-shop');
  await page.waitForSelector('.kc-pay');
  const t = await sheetText();
  if (!/90/.test(t) || !/Козметика/.test(t)) throw new Error('the package: ' + t);
  if (await page.locator('input[name=kc-pay][value=card]').count()) throw new Error('card offered without Stripe');
  await page.waitForTimeout(450); await page.screenshot({ path: `${OUT}/k5-buy.png` });
  await page.click('.sheet [data-go=ask]');
  await page.waitForSelector('text=Картата е заявена');
  await page.waitForTimeout(450); await page.screenshot({ path: `${OUT}/k6-requested.png` });
  await page.click('.sheet [data-go=book]');
  await page.waitForSelector('.bk-card');
  if (!/от картата/.test(await page.innerText('.bk-card'))) throw new Error('no card line');
  await page.waitForTimeout(450); await page.screenshot({ path: `${OUT}/k7-book-on-card.png` });
  await page.click('.sheet [data-go=book]');
  await page.waitForSelector('text=Записани');
  if (!/от картата/.test(await sheetText())) throw new Error('the done sheet does not say the card');
  await page.click('.sheet [data-close]');
});
await step('beyond the card: a warning and the single price', async () => {
  await pickDay();
  const n = await page.locator('[data-slot]').count();
  for (let i = 0; i < Math.min(4, n); i++) await page.locator('[data-slot]').nth(n - 1 - i).click();   // 4 more, 3 left on the card
  await page.click('#bar-go');
  await page.waitForSelector('.bk-card.warn');
  const w = await page.innerText('.bk-card.warn');
  if (!/единично посещение/.test(w) || !/12/.test(w)) throw new Error('the warning: ' + w);
  await page.waitForTimeout(450); await page.screenshot({ path: `${OUT}/k8-beyond.png` });
  await page.click('.sheet [data-close]');
});
await step('Моят профил → Карти и пакети: what is left', async () => {
  await page.click('[data-tab=hours]');
  await page.click('.sheet [data-p=cards]');
  await page.waitForSelector('.kc-mine');
  const t = await page.innerText('.kc-mine');
  if (!/3 от 4/.test(t) || !/2 от 2/.test(t)) throw new Error('the balance: ' + t);
  await page.waitForTimeout(450); await page.screenshot({ path: `${OUT}/k9-my-cards.png` });
  await page.click('.sheet [data-back]');
  await page.click('.sheet [data-close]');
});
await step('admin: the request, paid in cash → active', async () => {
  for (let i = 0; i < 7; i++) await page.click('#logo');
  await page.waitForSelector('.pin input');
  await page.keyboard.type('24680');
  await page.waitForSelector('#adm .stats');
  await page.click('[data-tab=cards]');
  await page.waitForSelector('text=Заявки · 1');
  await page.waitForTimeout(450); await page.screenshot({ path: `${OUT}/k10-admin-cards.png`, fullPage: true });
  await page.click('[data-c=activate]');
  await page.waitForSelector('text=Активирана ✓');
  if (!/Платени 90/.test(await page.innerText('#a-body'))) throw new Error('not paid 90');
});
await step('admin: a new kind with two services', async () => {
  await page.click('[data-c=new]');
  await page.fill('#kd-name', 'Карта 12 тренировки'); await page.fill('#kd-price', '250'); await page.fill('#kd-cash', '230');
  await page.locator('.kd-it [data-f=count]').fill('12');
  await page.waitForTimeout(450); await page.screenshot({ path: `${OUT}/k11-kind.png` });
  await page.click('.sheet [data-go=save]');
  await page.waitForSelector('text=Карта 12 тренировки');
});
await step('admin: the schedule by calendar', async () => {
  await page.click('[data-tab=today]');
  await page.waitForSelector('.cal-tabs');
  await page.click(`.days [data-day="${day}"]`);
  await page.click('.cal-tabs [data-cal=proc]');
  const t = await page.innerText('#a-body');
  if (/EMS/.test(t)) throw new Error('EMS in Процедури');
  await page.waitForTimeout(450); await page.screenshot({ path: `${OUT}/k12-admin-proc.png` });
});
await step('admin: calendars in Настройки', async () => {
  await page.click('[data-tab=settings]');
  await page.click('summary:has-text("Календари")');
  await page.click('summary:has-text("Услуги")');
  if ((await page.locator('#svc-list select[data-f=cal]:not(.hidden)').count()) !== 3) throw new Error('no calendar per service');
  await page.waitForTimeout(450); await page.screenshot({ path: `${OUT}/k13-settings-cals.png`, fullPage: true });
});
await page.close();

// dark: the same client, its cards and the question
page = await newPage('dark');
await step('dark: cards sheet and a booking on the card', async () => {
  await page.goto(PAGE + '?s=ergo');
  await page.waitForSelector('#onb:not(.hidden)');
  await page.fill('#onb-name', 'Георги Колев'); await page.fill('#onb-phone', '0888 444 555'); await page.fill('#onb-email', 'georgi@example.com'); await page.check('#onb-terms'); await page.click('#onb-go');
  await page.waitForSelector('#onb', { state: 'hidden' });
  await page.waitForSelector('#cards-pick:not(.hidden)');
  await page.waitForTimeout(450); await page.screenshot({ path: `${OUT}/k14-dark-line.png` });
  await page.click('#cal-open'); await pickDay();
  await page.locator('[data-slot]').nth(1).click();
  await page.click('#bar-go');
  await page.click('.sheet [data-go=book]');
  await page.waitForSelector('text=Ползвате ли карта?');
  await page.waitForTimeout(450); await page.screenshot({ path: `${OUT}/k15-dark-ask.png` });
  await page.click('.sheet [data-a=buy]');
  await page.click('.kc-shop');
  await page.waitForTimeout(450); await page.screenshot({ path: `${OUT}/k16-dark-buy.png` });
});
for (const scheme of ['light', 'dark']) {
  await step(`a service's QR (…&u=ems): its page first, „Запази час“ → the sign-up, then the hours of that service (${scheme})`, async () => {
    const p = await newPage(scheme);
    await p.goto(PAGE + '?s=ergo&u=ems');
    await p.waitForSelector('#svlp .svlp-in h3:has-text("EMS тренировка")');
    const t = await p.innerText('#svlp');
    if (!/20 минути с личен треньор/.test(t) || !/Запази час/.test(t)) throw new Error('the page: ' + t.slice(0, 200));
    if (await p.isVisible('#onb')) throw new Error('the sign-up covers the service page');
    await p.waitForTimeout(400); await p.screenshot({ path: `${OUT}/k20-landing-${scheme}.png` });
    await p.click('#svlp [data-go=svlp-book]');
    await p.waitForSelector('#svlp', { state: 'detached' });
    await p.waitForSelector('#onb:not(.hidden)');
    if (/[?&]u=/.test(p.url())) throw new Error('the u= stays in the address');
    await p.close();
  });
}
await step('a guest from the scale (…&g=<id>): the sign-up as usual, the profile filled from the weigh-in, the id leaves the address', async () => {
  const p = await newPage('light');
  await p.route('https://license.biocode-bg.com/v1/guest/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' },
    body: JSON.stringify({ ok: true, t: 1766217600000, studio: 'ergo-line', male: false, age: 38, h: 165, goal: 'fat', m: { t: 1766217600000, w: 74.04, fat: 30.6 } }) }));
  await p.goto(PAGE + '?s=ergo&g=Ab3dEf7hJk9mNp2q');
  await p.waitForSelector('#onb:not(.hidden)');
  await p.waitForFunction(() => localStorage.getItem('st:ergo:xems:guest'));
  const prof = await p.evaluate(() => JSON.parse(localStorage.getItem('st:ergo:xems:profile')));
  if (prof.sex !== 'F' || prof.by !== new Date().getFullYear() - 38 || prof.h !== 165 || prof.w !== 74 || prof.goals[0] !== 'fat') throw new Error('profile: ' + JSON.stringify(prof));
  if (/[?&]g=/.test(p.url())) throw new Error('the g= stays in the address');
  await p.close();
});
await browser.close();

const rows = db.prepare("SELECT c.title, c.status, c.paid, (SELECT COUNT(*) FROM card_uses u WHERE u.card = c.id) AS n FROM client_cards c").all();
console.log('cards:', JSON.stringify(rows));
if (errors.length) { console.log('page errors:', errors); fails++; }
console.log(fails ? `${fails} стъпки не минаха` : 'всички стъпки минаха', '· снимки:', OUT);
process.exit(fails ? 1 : 0);
