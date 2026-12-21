import { readFileSync, mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const PAGE = pathToFileURL(join(ROOT, 'studio.html')).href;
// Playwright: from node_modules (CI: npm i --no-save playwright) or from PLAYWRIGHT_MODULES (a folder with node_modules)
const { chromium, devices } = createRequire(process.env.PLAYWRIGHT_MODULES ? process.env.PLAYWRIGHT_MODULES + '/' : import.meta.url)('playwright');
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

await page.goto(PAGE + '?s=burgas');
await step('studio shown', async () => { await page.waitForSelector('text=XBODY Бургас'); await page.waitForSelector('#cal-card.folded #cal-open'); });
await step('first open: onboarding (name, phone, rules)', async () => {
  await page.waitForSelector('#onb:not(.hidden)');
  await page.screenshot({ path: `${OUT}/0-onboarding.png` });
  await page.fill('#onb-name', 'Иван Петров'); await page.fill('#onb-phone', '0888 111 222'); await page.fill('#onb-email', 'ivan@example.com'); await page.check('#onb-terms'); await page.click('#onb-go');
  await page.waitForSelector('#onb', { state: 'hidden' });
  await page.click('#cal-open'); await page.waitForSelector('.slot');   // the calendar opens from its folded card
});
await page.screenshot({ path: `${OUT}/1-client.png`, fullPage: true });
await step('the app: one quiet line at the very end (after „Информация“); a tap = the sheet (a computer — App Store and Android), the studio\'s code; the first screen too', async () => {
  await page.waitForSelector('#sf-app:not(.hidden)');
  if (!(await page.evaluate(() => { const a = document.getElementById('sf-app'), b = document.getElementById('sf-info'); return Boolean(b.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING); }))) throw new Error('the line is not after „Информация“');
  if ((await page.innerText('#sf-app')).length > 40) throw new Error('the line is not quiet: ' + (await page.innerText('#sf-app')));
  await page.click('#sf-app'); await page.waitForSelector('.sheet .sfa-b');
  const t = await page.innerText('.sheet');
  if (!/App Store/.test(t) || !/Android/.test(t) || !/burgas/.test(t)) throw new Error('app sheet: ' + t);
  if (!(await page.getAttribute('.sheet a[download]', 'href')).endsWith('XB-Studio.apk')) throw new Error('the APK link');
  await page.click('.sheet [data-close]'); await page.waitForSelector('.sheet', { state: 'detached' }).catch(() => {});
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const p = await ctx.newPage();
  await p.route('https://aidiet.radilov-k.workers.dev/**', async (route) => {
    const rq = route.request();
    const r = await handleStudioApi(new Request(rq.url(), { method: rq.method(), headers: rq.headers(), body: ['GET', 'HEAD'].includes(rq.method()) ? undefined : rq.postData() }), env, { waitUntil() {} });
    const headers = {}; r.headers.forEach((v, k) => { headers[k] = v; });
    await route.fulfill({ status: r.status, headers, body: Buffer.from(await r.arrayBuffer()) });
  });
  await p.goto(PAGE + '?s=burgas');
  await p.waitForSelector('#onb-app:not(.hidden)');
  await p.screenshot({ path: `${OUT}/0-onboarding-app.png` });
  await p.evaluate(() => { document.getElementById('onb').classList.add('hidden'); window.scrollTo(0, document.body.scrollHeight); });
  await p.waitForTimeout(300);
  await p.screenshot({ path: `${OUT}/1-app-line-android.png` });
  await p.click('#sf-app'); await p.waitForSelector('.sheet .sfa-b');
  if ((await p.innerText('.sheet')).includes('App Store')) throw new Error('Android: only Android');
  await p.click('.sheet .sfa-how summary');
  await p.waitForTimeout(300);
  await p.screenshot({ path: `${OUT}/1-app-sheet-android.png` });
  await p.emulateMedia({ colorScheme: 'dark' }); await p.waitForTimeout(300); await p.screenshot({ path: `${OUT}/1-app-sheet-android-dark.png` });
  await ctx.close();
});
await step('pick 2 hours, book (no Stripe → no card)', async () => {
  let days = page.locator('.day.has');
  if ((await days.count()) < 4) { await page.click('#next'); await page.waitForTimeout(700); days = page.locator('.day.has'); }   // end of the month
  await days.nth(Math.min(3, (await days.count()) - 1)).click();
  const slots = page.locator('[data-slot]');
  await slots.nth(0).click(); await slots.nth(1).click();
  await page.waitForSelector('#bar:not(.hidden)');
  await page.click('#bar-go');
  if (await page.locator('#b-name').count()) throw new Error('the booking sheet asks for the data again');
  await page.screenshot({ path: `${OUT}/2-book.png` });
  await page.click('[data-go=book]');
  await page.waitForSelector('text=Записани');
  await page.screenshot({ path: `${OUT}/3-done.png` });
  await page.click('.sheet [data-close]');
});
await step('my hours after reload; nothing asked again', async () => {
  await page.reload();
  await page.waitForSelector('#mine [data-own]', { state: 'attached' });
  if ((await page.locator('#mine [data-own]').count()) !== 2) throw new Error('not 2 hours');
  if (await page.isVisible('#old-client')) throw new Error('login link still shown');
});
await step('move one hour', async () => {
  await page.click('[data-tab=hours]'); await page.locator('.sheet [data-own]').first().click();
  await page.click('[data-go=move]');
  await page.waitForSelector('#move-banner:not(.hidden)');
  await page.locator('[data-slot]').last().click();
  await page.screenshot({ path: `${OUT}/3b-move.png` });
  await page.click('.sheet [data-go=ok]');
  await page.waitForSelector('text=Часът е преместен');
});
await step('cancel one hour (asks twice)', async () => {
  await page.click('[data-tab=hours]'); await page.locator('.sheet [data-own]').first().click();
  await page.click('[data-go=cancel]'); await page.click('[data-go=cancel]');
  await page.waitForSelector('text=Часът е отказан');
  await page.waitForFunction(() => document.querySelectorAll('#mine [data-own]').length === 1);
});
await step('admin: 7 taps, wrong code, right code', async () => {
  for (let i = 0; i < 7; i++) await page.click('#logo');
  await page.waitForSelector('.pin input');
  await page.keyboard.type('11111');
  await page.waitForSelector('text=Грешен код.');
  await page.keyboard.type('12345');
  await page.waitForSelector('#adm .stats');
  await page.screenshot({ path: `${OUT}/4-admin.png` });
});
await step('admin: book a client who called', async () => {
  await page.locator('.days button').nth(3).click();
  await page.click('[data-a=add]');
  await page.fill('#n-name', 'Мария'); await page.fill('#n-phone', '0899 333 444');
  await page.click('.sheet [data-go=save]');
  await page.waitForSelector('text=Записан ✓');
});
await step('admin: clients list', async () => {
  await page.click('[data-tab=clients]');
  await page.waitForSelector('text=Мария');
  await page.waitForSelector('text=Иван Петров');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#c-csv')]);   // the list as a table for Excel / Sheets
  const csv = readFileSync(await dl.path(), 'utf8');
  if (!csv.startsWith('\ufeff"Име";"Телефон"') || !csv.includes('"Мария"')) throw new Error('csv: ' + csv.slice(0, 120));
});
await step('admin: new code', async () => {
  await page.click('[data-tab=promos]'); await page.click('[data-prseg=codes]');   // Кодове: inside Оферти
  await page.click('#k-new');
  await page.fill('#k-label', 'Пакет 10'); await page.fill('#k-per', '10');
  await page.click('.sheet [data-go=save]');
  await page.waitForSelector('text=Пакет 10');
});
await step('admin: settings — rename, change hour length, save', async () => {
  await page.click('[data-tab=settings]');
  await page.screenshot({ path: `${OUT}/5-settings.png`, fullPage: true });
  // the Save bar: not there until something changes; «Откажи» brings the old values back
  if (await page.locator('#s-bar.on').count()) throw new Error('the Save bar shows with nothing changed');
  await page.click('summary:has-text("Часове и график")');   // every section starts folded: the list is the overview
  await page.fill('#s-buf', '7');
  await page.waitForSelector('#s-bar.on');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/5a-savebar.png` });
  await page.click('#s-undo');
  await page.waitForSelector('#s-bar:not(.on)', { state: 'attached' });
  if ((await page.inputValue('#s-buf')) === '7') throw new Error('«Откажи» kept the change');
  if (!(await page.isVisible('#s-min'))) await page.click('summary:has-text("Часове и график")');
  await page.fill('#s-min', '20');
  await page.click('summary:has-text("Профил на студиото")');
  await page.fill('#b-name2', 'XBODY Бургас Център');
  await page.click('#s-save');
  await page.waitForSelector('text=Запазено ✓');
  const st = JSON.parse(db.prepare("SELECT settings FROM studios WHERE id='burgas'").get().settings);
  if (st.slot.minutes !== 20 || st.brand.name !== 'XBODY Бургас Център') throw new Error('not saved ' + JSON.stringify(st.slot));
});
await step('admin: the invitation (code, link, message) for the clients', async () => {
  await page.click('summary:has-text("Покана на клиенти")');
  const link = await page.textContent('#inv-link');
  if (!link.includes('studio.html?s=burgas')) throw new Error('link: ' + link);
  const msg = await page.inputValue('#inv-msg');
  if (!msg.includes('код: burgas') || !msg.includes('Център')) throw new Error('message: ' + msg);   // the studio's current name
  await page.screenshot({ path: `${OUT}/5b-invite.png` });
});
await step('admin: an offer — a gift with a code to the clients with an hour ahead; the count before sending', async () => {
  await page.click('[data-tab=promos]');
  await page.waitForSelector('#pr-new');
  await page.screenshot({ path: `${OUT}/5c-promos-empty.png` });
  await page.click('#pr-new');
  await page.waitForSelector('.sheet .pk-tiles');
  await page.fill('#pd-title', 'Подарък за Вас');
  await page.fill('#pd-body', 'Следващата тренировка е от нас — вземете кода и запазете час.');
  await page.click('.sheet [data-aud=filter]');
  await page.check('.sheet [data-f=ahead]');
  await page.waitForFunction(() => /\d/.test((document.querySelector('.sheet .pd-n') || {}).textContent || '') && !/…/.test(document.querySelector('.sheet .pd-n').textContent));
  const n = Number((await page.textContent('.sheet .pd-n b')).trim());
  if (n < 1) throw new Error('nobody with an hour ahead: ' + n);
  if (!(await page.locator('#pd-push').isDisabled())) throw new Error('a phone notification offered without APNs');
  for (const [i, f] of [[1, 0], [2, 0.5], [3, 1]]) {   // the sheet in three views (a fixed sheet does not print as a full page)
    await page.evaluate((x) => { const sh = document.querySelector('.sheet'); sh.scrollTop = (sh.scrollHeight - sh.clientHeight) * x; }, f);
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${OUT}/5d-promo-new-${i}.png` });
  }
  await page.click('.sheet [data-go=pd-send]');
  await page.waitForSelector('text=Изпратено');
  await page.waitForSelector('#a-body .pm-row:has-text("Подарък за Вас") .pr-stats');
  await page.screenshot({ path: `${OUT}/5e-promos.png` });
});
await step('admin: close a day', async () => {
  await page.click('[data-tab=today]');
  await page.click('[data-a=close-day]');
  await page.waitForSelector('text=Почивен ден');
});
await step('back to the client: new name, new hour length', async () => {
  await page.click('#a-out');
  await page.waitForSelector('text=XBODY Бургас Център');
  await page.waitForSelector('text=20 мин');
});
await page.screenshot({ path: `${OUT}/6-client-after.png`, fullPage: true });
await step('the client: the gift as a window when the page opens; one tap takes the code; then it is in Моят профил', async () => {
  await page.reload();
  await page.waitForSelector('.pmodal .pm-card h3:has-text("Подарък за Вас")');
  if (await page.locator('.pm-ask').count()) throw new Error('the phone notification asked on the web (no push there)');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/7-gift.png` });
  await page.click('.pmodal [data-pm=code]');
  await page.waitForSelector('text=Подаръкът е при Вас');
  await page.waitForSelector('.pmodal', { state: 'detached' });
  const me = await page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.endsWith(':me')))));
  if (!me.code || !me.code.code) throw new Error('the code was not taken');
  const used = db.prepare("SELECT act FROM promo_seen").all();
  if (!used.some((x) => x.act === 'use')) throw new Error('not marked used: ' + JSON.stringify(used));
  await page.reload();   // seen: not again
  await page.waitForTimeout(1500);
  if (await page.locator('.pmodal').count()) throw new Error('the same gift twice');
  await page.click('[data-tab=hours]');
  await page.click('.sheet [data-p=promos]');
  await page.waitForSelector('.sheet .pm-row');
  await page.screenshot({ path: `${OUT}/8-gifts-list.png` });
});
await step('the client: a sheet is pulled down to close; no second «Затвори» under the × (the tab bar is there)', async () => {
  await page.goto(PAGE + '?s=burgas'); await page.waitForTimeout(800);
  await page.click('[data-tab=hours]'); await page.waitForSelector('.sheet');
  if (await page.locator('.sheet .btn.sec[data-close]:visible', { hasText: 'Затвори' }).count()) throw new Error('«Затвори» still shown');
  const pulled = await page.evaluate(async () => {
    const sh = document.querySelector('.sheet'), r = sh.getBoundingClientRect();
    const t = (y) => [new Touch({ identifier: 1, target: sh, clientX: r.left + 100, clientY: y })];
    const fire = (type, y) => sh.dispatchEvent(new TouchEvent(type, { touches: type === 'touchend' ? [] : t(y), changedTouches: t(y), bubbles: true, cancelable: true }));
    fire('touchstart', r.top + 20);
    for (let i = 1; i <= 10; i++) { fire('touchmove', r.top + 20 + i * 25); await new Promise((ok) => setTimeout(ok, 16)); }
    fire('touchend', r.top + 270);
    await new Promise((ok) => setTimeout(ok, 450));
    return !document.querySelector('.sheet');
  });
  if (!pulled) throw new Error('the sheet stayed');
  if (await page.locator('.tbar button.on').count()) throw new Error('the tab stayed lit');
});
console.log('page errors:', errors.length ? errors : 'none');
const rows = db.prepare("SELECT status, source, name FROM bookings").all();
console.log('bookings:', JSON.stringify(rows));
await browser.close();
process.exit(fails ? 1 : 0);
