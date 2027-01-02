import { readFileSync, mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
// over http, as the real page: Chromium may lose a file:// page's localStorage across a reload (the remembered studio
// vanished at random), and the page loads xems-advice.js next to itself
import { createServer } from 'node:http';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
const server = createServer((rq, rs) => {
  const p = decodeURIComponent(new URL(rq.url, 'http://x').pathname);
  try { const b = readFileSync(join(ROOT, p.replace(/^\/+/, '').replace(/\.\.+/g, ''))); rs.writeHead(200, { 'Content-Type': TYPES[p.slice(p.lastIndexOf('.'))] || 'application/octet-stream' }); rs.end(b); }
  catch (_) { rs.writeHead(404); rs.end(); }
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const PAGE = `http://127.0.0.1:${server.address().port}/studio.html`;
// Playwright: from node_modules (CI: npm i --no-save playwright) or from PLAYWRIGHT_MODULES (a folder with node_modules)
const { chromium } = createRequire(process.env.PLAYWRIGHT_MODULES ? process.env.PLAYWRIGHT_MODULES + '/' : import.meta.url)('playwright');
const launch = () => chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, timeout: 60000 });
const { handleStudioApi } = await import('../../studio-platform/index.js');
const { zonedMs, zonedParts } = await import('../../studio-platform/slots.js');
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
globalThis.fetch = async () => new Response('{}', { status: 404 });
const call = async (method, path, body, headers = {}) => {
  const r = await handleStudioApi(new Request('https://w/api/s/' + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: method === 'GET' ? undefined : JSON.stringify(body) }), env, { waitUntil() {} });
  return r.json();
};
const M = { 'X-Master-Key': 'm'.repeat(20) };
await call('POST', 'master/studio', { id: 'burgas', name: 'XBODY Бургас', pin: '12345' }, M);
await call('POST', 'master/studio', { id: 'plovdiv', name: 'EMS Пловдив', pin: '54321' }, M);
const tok = (await call('POST', 'admin/login', { studio: 'burgas', pin: '12345' })).token;
const h = [['08:00', '12:00'], ['15:00', '20:00']];
await call('POST', 'admin/settings', { studio: 'burgas', settings: { brand: { name: 'XBODY Бургас', color: '#d32f2f' }, address: 'бул. Демокрация 15', price: 25,
  slot: { minutes: 30 }, hours: { mon: h, tue: h, wed: h, thu: h, fri: h, sat: h, sun: h }, rules: { minNoticeMin: 60, daysAhead: 30, maxPerDay: 3, maxUpcoming: 6, freeCancelHours: 24, reminderHours: 4 }, guarantee: 'none' } }, { Authorization: 'Bearer ' + tok });
const A = { Authorization: 'Bearer ' + tok };

const browser = await launch();
// UI_PLATFORM=android|ios, UI_SCHEME=dark|light: the same run on the other phone / theme (screenshots for a design check)
const PLATFORM = process.env.UI_PLATFORM === 'android' ? 'android' : 'ios';
const OLD_APK = PLATFORM === 'android' && process.env.UI_OLD_APK === '1';
const ctx = await browser.newContext({ reducedMotion: 'reduce', colorScheme: process.env.UI_SCHEME === 'dark' ? 'dark' : 'light',
  viewport: PLATFORM === 'android' ? { width: 412, height: 915 } : { width: 390, height: 844 } });
// a fake phone: Capacitor + LocalNotifications that remember what was asked
await ctx.addInitScript(([plat, OLD]) => {
  const st = JSON.parse(localStorage.getItem('__ln') || '{"perm":"prompt","pending":[],"asked":0,"log":[]}');
  const save = () => localStorage.setItem('__ln', JSON.stringify(st));
  if (!localStorage.getItem('__ln')) save();
  const on = {};
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => plat, Plugins: {
  PushNotifications: {   // app 1.2: the same permission as the reminders; register → the device token
    checkPermissions: async () => ({ receive: st.perm }),
    addListener: (ev, fn) => { on[ev] = fn; return { remove() {} }; },
    // iPhone: an APNs hex token; Android (APK 1.3+, Firebase): an FCM token, case and colons kept
    register: async () => { st.registered = (st.registered || 0) + 1; save(); setTimeout(() => on.registration && on.registration({ value: plat === 'android' ? 'fG3k_Q:APA91b' + 'Xy9-Zq_'.repeat(20) : 'ab'.repeat(32) }), 10); },
    createChannel: async (c) => { st.channels = [...(st.channels || []), c.id]; save(); },
  },
  // Android only: our own plugin — full-screen reminders, and push(): built with Firebase (UI_OLD_APK=1: an APK before 1.3)
  ...(plat === 'android' ? { XbFullScreen: { check: async () => ({ granted: true }), openSettings: async () => {}, push: async () => ({ ready: !OLD }) } } : {}),
  LocalNotifications: {
    checkPermissions: async () => ({ display: st.perm }),
    requestPermissions: async () => { st.asked++; st.perm = 'granted'; save(); return { display: 'granted' }; },
    getPending: async () => ({ notifications: st.pending.map((n) => ({ id: n.id })) }),
    cancel: async ({ notifications }) => { st.pending = st.pending.filter((p) => !notifications.some((n) => n.id === p.id)); st.log.push('cancel:' + notifications.length); save(); },
    schedule: async ({ notifications }) => { notifications.forEach((n) => { st.pending.push({ id: n.id, at: new Date(n.schedule.at).getTime(), body: n.body, title: n.title, sound: n.sound, level: n.interruptionLevel }); }); st.log.push('schedule:' + notifications.length); save(); },
  } } };
}, [PLATFORM, process.env.UI_OLD_APK === '1']);
const page = await ctx.newPage();
// the calendar starts folded (the service + „Избери ден и час“); a fresh phone opens it first
async function slots(sel = '.slot') {
  await page.waitForSelector(`#cal-card.folded #cal-open, #cal-card:not(.folded) ${sel}`);
  if (await page.locator('#cal-card.folded').count()) await page.click('#cal-open');
  await page.waitForSelector(sel);
}
page.setDefaultTimeout(8000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
let slowNutri = 0;   // ms: the advice answers late, to see the waiting
await page.route('https://aidiet.radilov-k.workers.dev/**', async (route) => {
  const rq = route.request();
  if (slowNutri && rq.url().includes('/api/s/nutrition')) await new Promise((res) => setTimeout(res, slowNutri));
  const r = await handleStudioApi(new Request(rq.url(), { method: rq.method(), headers: rq.headers(), body: ['GET', 'HEAD'].includes(rq.method()) ? undefined : rq.postData() }), env, { waitUntil() {} });
  const headers = {}; r.headers.forEach((v, k) => { headers[k] = v; });
  await route.fulfill({ status: r.status, headers, body: Buffer.from(await r.arrayBuffer()) });
});
const ln = () => page.evaluate(() => JSON.parse(localStorage.getItem('__ln')));
let fails = 0;
const step = async (name, fn) => { try { await fn(); console.log('✓', name); } catch (e) { fails++; console.log('✗', name, '—', e.message.split('\n')[0], (String(e.stack).match(/test-studio-ui-app.mjs:\d+/) || [''])[0]); await page.screenshot({ path: `${OUT}/app-fail-${name.replace(/\W+/g, '_')}.png` });
  await page.evaluate(() => { try { window.StudioApp.closeSheet(); } catch (_) {} document.querySelectorAll('.viewer, .upcoming').forEach((x) => x.remove()); }).catch(() => {}); await page.waitForTimeout(400); } };   // one failure does not take the next steps with it
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: ${a} ≠ ${b}`); };

// the app's sign-in: the phone; the name only when there is no PIN for it
const phoneIn = async (phone, name) => { await page.waitForSelector('#pick-card:not(.hidden) #fd-go'); await page.fill('#fd-phone', phone); await page.click('#fd-go'); if (name) { await page.waitForSelector('#fd-name:visible'); await page.fill('#fd-name', name); await page.click('#fd-go'); } };
await page.goto(PAGE);
await step('app first screen: no studio is ever listed; a stranger is sent to the studio\'s site / QR; a code from the studio still opens it', async () => {
  db.exec("UPDATE studios SET settings = json_set(settings, '$.listed', json('true'))");   // even a studio that shows itself: not here
  await page.waitForSelector('#pick-card:not(.hidden) #fd-go');
  await page.screenshot({ path: `${OUT}/app-0-find.png` });
  if (!(await page.isVisible('#pick-code')) || !(await page.isVisible('#pick-go'))) throw new Error('the studio code (App Review: "demo" → Отвори) must be in sight on the first screen');
  if (await page.isVisible('#fd-email') || await page.isVisible('#fd-name')) throw new Error('only the phone is asked first');
  await phoneIn('0899 000 111', 'Непознат Човек'); await page.waitForSelector('#fd-none:not(.hidden)');
  if (await page.isVisible('#fd-email')) throw new Error('the e-mail is never asked by itself');
  await page.click('#fd-by-mail'); await page.fill('#fd-email', 'nobody@example.com'); await page.click('#fd-go');
  await page.waitForSelector('#fd-none:not(.hidden)');
  if (!(await page.innerText('#fd-none')).includes('уебсайта на вашето студио')) throw new Error('the message');
  eq(await page.locator('[data-pick], [data-fd]').count(), 0, 'a studio listed');
  await page.screenshot({ path: `${OUT}/app-0-none.png` });
  await page.emulateMedia({ colorScheme: 'dark' }); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/app-0-none-dark.png` }); await page.emulateMedia({ colorScheme: 'light' });
  await page.fill('#pick-code', 'nope'); await page.click('#pick-go');
  await page.waitForSelector('text=Няма такова студио.');
  await page.fill('#pick-code', 'plovdiv'); await page.click('#pick-go');
  await page.waitForURL(/[?&]s=plovdiv/); await page.waitForLoadState('load');
  await page.waitForSelector('#s-name:has-text("EMS Пловдив")');
});
await step('app first screen: a client of ours (the name and the phone are enough) → their own studio, its own first screen filled in', async () => {
  await call('POST', 'hello', { studio: 'burgas', name: 'Мария Иванова', phone: '0888 121 212', email: 'maria.iv@example.com', terms: true });
  await page.evaluate(() => localStorage.clear());
  await page.goto(PAGE);
  await phoneIn('0888121212', 'Мария Иванова');
  await page.waitForURL(/[?&]s=burgas/); await page.waitForLoadState('load');
  await page.waitForSelector('#s-name:has-text("XBODY Бургас")');
  eq(await page.evaluate(() => localStorage.getItem('studio:current')), 'burgas', 'remembered');
  await page.waitForSelector('#onb:not(.hidden)');
  eq(await page.inputValue('#onb-phone'), '0888121212', 'the phone filled in');
  await page.screenshot({ path: `${OUT}/app-1-found.png` });
  // only the name and the phone of somebody else: nothing shown
  await page.evaluate(() => localStorage.clear()); await page.goto(PAGE); 
  await phoneIn('0888 121 212', 'Друг Човек'); await page.waitForSelector('#fd-none:not(.hidden)');
  db.exec("DELETE FROM clients WHERE phone = '+359888121212'");   // the later steps count Бургас's clients from zero
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem('studio:current', 'burgas'); });
  await page.goto(PAGE);   // opens the last one without any address
  await page.waitForSelector('#s-name:has-text("XBODY Бургас")');
});

let day = '';
await step('first open: the data once (name, phone, rules), then the calendar', async () => {
  await page.waitForTimeout(500);   // a late load of ?s=plovdiv (the step before) may still remember Пловдив: Бургас again
  await page.evaluate(() => localStorage.setItem('studio:current', 'burgas'));
  await page.goto(PAGE);
  await page.waitForSelector('#s-name:has-text("XBODY Бургас")');
  await page.waitForSelector('#onb:not(.hidden)');
  await page.screenshot({ path: `${OUT}/app-onb.png` });
  await page.click('#onb-go');
  if (!(await page.locator('#onb-err').textContent())) throw new Error('empty form accepted');
  await page.fill('#onb-name', 'Иван Петров'); await page.fill('#onb-phone', '0888 111 222'); await page.fill('#onb-email', 'ivan@example.com'); await page.click('#onb-go');
  if (!/правилата/.test(await page.locator('#onb-err').textContent())) throw new Error('the rules were not required');
  await page.check('#onb-terms'); await page.click('#onb-go');
  await page.waitForSelector('#onb', { state: 'hidden' });
  await slots();
});
await step('book 08:00 and 15:00 (3 days ahead): the notification permission is asked ONCE, after the booking', async () => {
  let days = page.locator('.day.has');
  if ((await days.count()) < 4) { await page.click('#next'); await page.waitForTimeout(700); days = page.locator('.day.has'); }   // end of the month
  await days.nth(Math.min(3, (await days.count()) - 1)).click();
  day = await page.locator('.day.sel').getAttribute('data-day');
  await page.click(`[data-slot="${day} 08:00"]`); await page.click(`[data-slot="${day} 15:00"]`);
  eq((await ln()).asked, 0, 'asked before booking');
  await page.click('#bar-go');
  await page.waitForSelector('[data-go=book]');
  eq(await page.locator('#b-name').count(), 0, 'the booking sheet asks for the data again');
  await page.click('[data-go=book]');
  await page.waitForSelector('text=Записани');
  await page.screenshot({ path: `${OUT}/app-2-done.png` });
  await page.waitForSelector('.pmodal [data-oa=yes]');   // one window, one button — the phone's own question only after it
  eq((await ln()).asked, 0, 'the phone asked before „Продължи“');
  const yes = () => (db.prepare("SELECT yes FROM promo_optin WHERE studio_id = 'burgas'").get() || {}).yes;
  eq(yes(), undefined, 'a yes before the tap');
  eq(/отстъпки/.test(await page.innerText('.pmodal')), !OLD_APK, 'the offers named (never on an APK without Firebase)');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/app-2b-connect.png` });
  await page.click('.pmodal [data-info]');   // the details behind (i), over the window
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/app-2c-info.png` });
  await page.click('.imodal [data-ix]');
  await page.click('.pmodal [data-oa=yes]');
  await page.waitForSelector('.pmodal', { state: 'detached' });
  eq((await ln()).asked, 1, 'asked');
  eq(yes(), OLD_APK ? undefined : 1, 'the yes kept');
  const ck = [...store.keys()].find((k) => k.startsWith('studio:consent:burgas:'));
  if (!ck) throw new Error('the acceptance of the rules was not recorded');
  const rec = JSON.parse(store.get(ck));
  const txt = store.get(`studio:terms:burgas:${rec.hash}`);
  if (!rec.at || !/Промяна, отказ и неявяване/.test(txt || '')) throw new Error('the consent record lacks the time or the exact rules text');
  await page.click('.sheet [data-close]');
});
await step('reminders: one the evening before (both hours), 4 h before each (08:00 → 07:00); with sound, a normal alert', async () => {
  const s = await ln();
  const at = (hm) => zonedMs(day, hm, 'Europe/Sofia');
  const prev = zonedParts(at('12:00') - 864e5, 'Europe/Sofia').ymd;
  const times = s.pending.map((n) => n.at).sort((a, b) => a - b);
  eq(JSON.stringify(times), JSON.stringify([zonedMs(prev, '19:00', 'Europe/Sofia'), at('07:00'), at('07:50'), at('11:00'), at('14:50')]), 'the reminders (+ „Пристигнах“ 10 min before each)');
  if (!s.pending.every((n) => n.sound === 'default' && n.level === 'active')) throw new Error('no sound / level');
  if (!/Утре в 08:00 и 15:00/.test(s.pending.find((n) => n.at === zonedMs(prev, '19:00', 'Europe/Sofia')).body)) throw new Error('evening text');
  if (!/Днес в 08:00/.test(s.pending.find((n) => n.at === at('07:00')).body)) throw new Error('text: ' + JSON.stringify(s.pending.map((n) => n.body)));
  if (await page.locator('a[download]').count()) throw new Error('.ics button shown in the app');
  if (OLD_APK) { await page.waitForTimeout(500); eq(db.prepare('SELECT COUNT(*) AS n FROM push_tokens').get().n, 0, 'an APK without Firebase registered'); }
  else {
    await page.waitForFunction(() => localStorage.getItem(Object.keys(localStorage).find((k) => k.endsWith('pushTok')) || '_'));
    eq(db.prepare('SELECT COUNT(*) AS n FROM push_tokens').get().n, 1, 'the phone registered for push');
  }
});
await step('move one hour → the reminder follows; cancel → it goes', async () => {
  await page.click('[data-tab=hours]'); await page.locator('.sheet [data-own]').last().click();
  await page.click('[data-go=move]');
  await page.click(`[data-slot="${day} 16:00"]`);
  await page.click('.sheet [data-go=ok]');
  await page.waitForSelector('text=Часът е преместен');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('__ln')).pending.some((n) => /16:00/.test(n.body)));
  let s = await ln();
  eq(s.pending.length, 5, 'still 5');
  if (!/08:00 и 16:00/.test(s.pending.map((n) => n.body).join('|'))) throw new Error('the evening text did not follow the move');
  await page.click('[data-tab=hours]'); await page.locator('.sheet [data-own]').last().click();
  await page.click('[data-go=cancel]'); await page.click('[data-go=cancel]');
  await page.waitForSelector('text=Часът е отказан');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('__ln')).pending.length === 3);
});
await step('the Sunday overview: off by default, on from Профил → Известия (the week\'s hours or the goal), off again', async () => {
  await page.click('[data-tab=profile]');
  await page.waitForSelector('#rp-week');
  if (await page.locator('#rp-week').isChecked()) throw new Error('weekly on by default');
  await page.screenshot({ path: `${OUT}/app-10-reminders.png` });
  await page.check('#rp-week');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('__ln')).pending.some((n) => n.id >= 1950000000));
  const wk = (await ln()).pending.filter((n) => n.id >= 1950000000);
  if (wk.length < 5 || wk.some((n) => new Date(n.at).getUTCDay() !== 0 || !n.body)) throw new Error('weekly: ' + JSON.stringify(wk));
  // a Sunday covers the week after it: the hour is listed only when it falls in one of those weeks (not in the current one)
  const hourAt = zonedMs(day, '08:00', 'Europe/Sofia');
  const covered = wk.some((n) => hourAt > n.at && hourAt <= n.at + 7 * 864e5);
  const sum = wk.find((n) => /08:00/.test(n.body));
  if (covered && (!sum || !/^(Пн|Вт|Ср|Чт|Пт|Сб|Нд) 08:00/.test(sum.body))) throw new Error('the week of the hour lacks it: ' + JSON.stringify(wk.map((n) => n.body)));
  if (!covered && sum) throw new Error('an hour of this week in a Sunday overview: ' + JSON.stringify(wk.map((n) => n.body)));
  if (!wk.some((n) => !/\d\d:\d\d/.test(n.body))) throw new Error('no nudge for an empty week');
  if (wk.some((n) => /Нова седмица|нова енергия|прави разлика/.test(n.body))) throw new Error('a stock phrase: ' + JSON.stringify(wk.map((n) => n.body)));
  await page.uncheck('#rp-week');
  await page.waitForFunction(() => !JSON.parse(localStorage.getItem('__ln')).pending.some((n) => n.id >= 1950000000));
  await page.click('.sheet [data-close]');
});
await step('held hours (as in XBody): a grey dot, a dashed "проведен" hour; pull down refreshes', async () => {
  const phone = db.prepare("SELECT phone FROM clients WHERE studio_id='burgas'").get().phone;
  const at = Date.now() - 2 * 864e5;
  db.prepare("INSERT INTO bookings (id, studio_id, start_ms, end_ms, status, phone, name, created_at, changed_at) VALUES ('past1','burgas',?,?,'booked',?,'Иван Петров',?,?)").run(at, at + 18e5, phone, at, at);
  const ymd = zonedParts(at, 'Europe/Sofia').ymd;
  await page.reload();
  await slots();
  if (!(await page.locator(`[data-day="${ymd}"]`).count())) await page.click('#prev');
  await page.waitForSelector(`[data-day="${ymd}"].done-day`);
  await page.click(`[data-day="${ymd}"]`);
  await page.waitForSelector('.slot.done');
  if (!/Проведени/.test(await page.locator('#day-title').textContent())) throw new Error('title');
  await page.screenshot({ path: `${OUT}/app-9-done-hours.png` });
});
await step('a notice from the studio: a banner only (no phone notification); closed → not again', async () => {
  const cur = JSON.parse(db.prepare("SELECT settings FROM studios WHERE id='burgas'").get().settings);
  await call('POST', 'admin/settings', { studio: 'burgas', settings: { ...cur, notice: { id: 1800000009, text: 'Утре сме затворени!', until: Date.now() + 864e5 } } }, A);
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('__ln')); s.log = []; localStorage.setItem('__ln', JSON.stringify(s)); });
  await page.goto(PAGE);
  await page.waitForSelector('#notice:not(.hidden)');
  await page.waitForTimeout(800);
  if ((await ln()).pending.some((n) => !(n.id >= 1e9 && n.id < 2e9))) throw new Error('the studio notice became a phone notification');
  await page.screenshot({ path: `${OUT}/app-3-notice.png` });
  await page.click('#notice-x');
  await page.goto(PAGE);
  await slots();
  if (!(await page.locator('#notice').evaluate((e) => e.classList.contains('hidden')))) throw new Error('shown again');
});
await step('no hidden admin in the app: 7 taps on the logo do nothing', async () => {
  for (let i = 0; i < 8; i++) await page.click('#logo');
  await page.waitForTimeout(400);
  if (await page.locator('.pin input').count()) throw new Error('the admin code form opened in the app');
});
await step('the tab bar (Часове · План · Анализ · Профил); „Информация“ holds the studio (hours, rules, help, privacy, another studio); the bar sits above the booking bar', async () => {
  await page.reload();
  await slots();
  await page.waitForSelector('#tbar:not(.hidden)');
  eq(await page.locator('#tbar [data-tab]').evaluateAll((a) => a.map((b) => b.textContent.trim()).join(' · ')), 'Часове · План · Анализ · Профил', 'tabs');
  await page.screenshot({ path: `${OUT}/app-4-tabs.png` });
  await page.click('[data-tab=hours]');
  await page.waitForSelector('.sheet h3:has-text("Моите часове")');
  eq(await page.locator('#tbar [data-tab=hours]').getAttribute('aria-current'), 'page', 'the open tab lit');
  await page.screenshot({ path: `${OUT}/app-5-hours.png` });
  await page.click('[data-tab=hours]');   // the same tab again closes it
  await page.waitForSelector('.sheet', { state: 'detached' });
  // the studio: one „Информация“ sheet — the icons, open now, the week, the pages
  await page.locator('#sf-info').scrollIntoViewIfNeeded();
  await page.click('#sf-info');
  await page.waitForSelector('.sheet .inf-head');
  for (const sel of ['.inf-links a[href*="maps"]', '[data-i=terms]', 'a[href*="studio-support"]', 'a[href*="studio-privacy"]', '[data-i=switch]']) {
    if (!(await page.locator('.sheet ' + sel).count())) throw new Error('„Информация“ lacks ' + sel);
  }
  await page.click('.sheet .inf-hours summary');
  eq(await page.locator('.sheet .hrs tr').count(), 7, 'hours rows');
  await page.screenshot({ path: `${OUT}/app-6-studio.png` });
  await page.click('.sheet .sheet-x');
  await page.waitForSelector('.sheet', { state: 'detached' });
  await page.click('[data-tab=profile]');
  await page.waitForSelector('.sheet h3:has-text("Лични данни и известия")');
  eq(await page.locator('.sheet [data-p=xems-data]').count(), 0, 'the goals are not in the personal data');
  await page.waitForSelector('#rp-hours');   // the notifications live in Профил
  await page.screenshot({ path: `${OUT}/app-7-mydata.png` });
  await page.click('.sheet [data-close]');
  await page.click('[data-slot]');
  await page.waitForSelector('#bar:not(.hidden)');
  await page.waitForTimeout(400);
  const tb = await page.locator('#tbar').boundingBox(), bar = await page.locator('#bar').boundingBox();
  if (bar.y + bar.height > tb.y + 1) throw new Error('the booking bar hides behind the tab bar: bar ' + bar.y + '+' + bar.height + ' tabs ' + tb.y);
  await page.screenshot({ path: `${OUT}/app-8-bar-tabs.png` });
});
await step('XEMS module: off by default; with the studio code — Моите цели и план (week, food advice, body analysis, trainings) with Моите цели as its first card (health only with its own consent)', async () => {
  await page.click('[data-tab=analysis]');   // without the studio code: the note, no analyses
  await page.waitForSelector('.sheet .an-root');
  await page.waitForSelector('.sheet p:has-text("Анализите идват от кантара")');
  await page.click('.sheet [data-close]');
  const sent = [];
  const BODY_AT = Date.now() - 2 * 864e5;
  await page.route('https://license.biocode-bg.com/**', async (route) => {
    const u = route.request().url();
    if (u.endsWith('/v1/card/find')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, url: 'https://license.biocode-bg.com/c/abc123', at: Math.floor(Date.now() / 1000), n: 3 }) });
    if (u.includes('/v1/history/abc123')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true,
      bodyReport: BODY_AT, body: [{ t: Date.now() - 20 * 864e5, w: 72 }, { t: BODY_AT, w: 71, fat: 24, water: 52, muscle: 44.5 }], sessions: [{ start: Date.now() - 12 * 864e5, programId: 'drain', program: 'Дренаж', modes: 8, scores: { kcal: 180 } },
        { start: Date.now() - 2 * 864e5, programId: 'drain', program: 'Дренаж', modes: 8, scores: { kcal: 190 } }] }) });
    if (/\/(b|c|r)\/abc123/.test(u)) return route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Отчет</h1>' });
    if (u.endsWith('/v1/profile/find')) return route.fulfill({ status: 200, contentType: 'application/json',
      body: JSON.stringify({ ok: true, profile: { sex: 'F', by: 1988, h: 166, w: 63, goal: 'tone', fit: 'mid', focus: ['glutes'] } }) });
    if (u.endsWith('/v1/profile')) { sent.push(JSON.parse(route.request().postData())); return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); }
    return route.fulfill({ status: 404, body: '{}' });
  });
  const cur = JSON.parse(db.prepare("SELECT settings FROM studios WHERE id='burgas'").get().settings);
  await call('POST', 'admin/settings', { studio: 'burgas', settings: { ...cur, xems: 'xbody' } }, A);
  await page.reload(); await page.waitForSelector('#cal-card:not(.folded) .slot');   // opened once → stays open
  await page.click('#cal-fold'); await page.waitForSelector('#cal-card.folded #cal-open');
  eq(await page.locator('#grid').isVisible(), false, 'folded again');
  await page.evaluate(() => scrollTo(0, 0)); await page.screenshot({ path: `${OUT}/app-1b-folded.png` });
  await page.click('#cal-open'); await page.waitForSelector('.slot');   // (a chosen hour waits in the bar: the calendar opens by itself after a reload)
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('__ln')).pending.some((n) => n.id === 1919999000));   // the profile is empty
  const pn = (await ln()).pending.find((n) => n.id === 1919999000);
  if (zonedParts(pn.at, 'Europe/Sofia').hm !== '19:00' || !/профил.* за тренировките/i.test(pn.body)) throw new Error('profile reminder: ' + JSON.stringify(pn));
  await page.click('[data-tab=plan]');   // the hub: the week, after the procedure, food, the report
  await page.waitForSelector('.sheet .xweek');
  await page.waitForSelector('.sheet .xbadge:has-text("Дренаж · 2 от 10")');
  await page.waitForSelector('.sheet .xadv summary:has-text("1,5–2 л вода")');   // the drain's "until the next one"
  await page.click('.sheet .xadvs .xadv summary');
  await page.waitForSelector('.sheet .xadvs .xadv[open] p');
  await page.waitForSelector('.sheet .xfood[data-go=nutri]:has-text("Съвети за хранене")');   // the food is one card (on for every studio)
  eq(await page.locator('.sheet h3').first().textContent(), 'План', 'the sheet\'s name');
  eq(await page.locator('.sheet .xfood').evaluateAll((a) => a.map((b) => b.dataset.go).join(' ')), 'mygoals nutri', 'goals, food');
  await page.screenshot({ path: `${OUT}/app-x2-progress.png`, fullPage: true });
  await page.click('[data-tab=analysis]');   // the body and the trainings: their own tab
  await page.waitForSelector('.sheet [data-go=body]:has-text("мазнини 24\u00a0% · мускули 44,5\u00a0кг")');
  await page.waitForSelector('.sheet [data-go=report]:has-text("Дренаж · 190 kcal")');
  await page.screenshot({ path: `${OUT}/app-x2-analysis.png` });
  await page.click('[data-go=body]');   // the tablet's detailed body analysis, inside the app
  await page.waitForSelector('.viewer iframe[src*="license.biocode-bg.com/b/abc123"]');
  await page.click('.viewer [data-vx]');
  await page.waitForSelector('.viewer', { state: 'detached' });
  await page.click('[data-go=report]');   // the trainings' analyses open inside the app, not in another screen
  await page.waitForSelector('.viewer iframe[src*="license.biocode-bg.com/r/abc123"]');
  await page.click('.viewer [data-vx]');
  await page.waitForSelector('.viewer', { state: 'detached' });
  await page.waitForSelector('.sheet .an-root');   // the tab is still there under the page
  await page.click('[data-tab=plan]');
  await page.waitForSelector('.sheet .xfood[data-go=mygoals]:has-text("Моите цели")');   // the goals' profile is the plan's first card
  await page.click('.sheet [data-go=mygoals]');
  await page.waitForFunction(() => document.getElementById('x-by') && document.getElementById('x-by').value === '1988');   // from the web profile
  await page.waitForSelector('.sheet .xtip:has-text("Попълнихме от предишния Ви профил")');
  eq(await page.locator('.xchip[data-k=focus][data-v=glutes]').getAttribute('aria-pressed'), 'true', 'focus from the web profile');
  await page.screenshot({ path: `${OUT}/app-x3-prefilled.png` });
  await page.click('.xchip[data-k=focus][data-v=glutes]');   // the test's own answers below
  await page.click('.xchip[data-k=sex][data-v=F]'); await page.click('.xchip[data-k=sex][data-v=F]'); await page.fill('#x-by', '1990'); await page.fill('#x-h', '168'); await page.fill('#x-w', '71');
  // goal and how often came from the web profile (a tap would clear them)
  await page.click('.xchip[data-k=focus][data-v=abs]');
  await page.click('.xchip[data-h="1"]'); await page.click('.xchip[data-k=contra][data-v=hernia]');
  await page.screenshot({ path: `${OUT}/app-x3-profile.png` });
  await page.click('[data-go=send]');
  if (!/съгласието/.test(await page.locator('#x-err').textContent())) throw new Error('health data went without its consent');
  eq(sent.length, 0, 'sent without consent');
  await page.check('#x-consent'); await page.click('[data-go=send]');
  await page.waitForSelector('text=Профилът е изпратен до студиото');
  eq(sent.length, 1, 'sent'); eq(sent[0].profile.healthConsent, true, 'consent flag'); eq(sent[0].studio, 'xbody', 'studio code');
  if (sent[0].key.length !== 64) throw new Error('the key is not a hash');
  await page.waitForFunction(() => !JSON.parse(localStorage.getItem('__ln')).pending.some((n) => n.id === 1919999000));   // sent: no reminder
  await page.click('.sheet [data-xb]');   // back to the plan, then the menu → Лични данни и известия: "Седмицата и съвети" adds the advice to the reminders
  await page.waitForSelector('.sheet .xweek');
  await page.click('.sheet [data-close]'); await page.click('[data-tab=profile]');
  await page.check('#rp-week');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('__ln')).pending.some((n) => n.id >= 1920000000 && n.id < 1950000000));
  const all = (await ln()).pending;
  const tips = all.filter((n) => n.id >= 1920000000 && n.id < 1950000000);
  const hour = db.prepare("SELECT start_ms, end_ms FROM bookings WHERE status = 'booked' AND name = 'Иван Петров' AND start_ms > ? ORDER BY start_ms LIMIT 1").get(Date.now());
  if (hour && !tips.some((n) => n.at === hour.end_ms + 45 * 60e3 && /1,5–2 л вода/.test(n.body))) throw new Error('no drain advice after the hour: ' + JSON.stringify(tips));
  if (tips.some((n) => { const hm = zonedParts(n.at, 'Europe/Sofia').hm; return hm < '08:00' || hm > '21:30'; })) throw new Error('advice at night');
  const first = all.filter((n) => n.id >= 1950000000).sort((x, y) => x.at - y.at)[0];
  if (!first || /нова енергия|прави разлика/.test(first.body)) throw new Error('the Sunday line is not from the data: ' + (first && first.body));
  await page.uncheck('#rp-week');
  await page.waitForFunction(() => !JSON.parse(localStorage.getItem('__ln')).pending.some((n) => n.id >= 1920000000));
  await page.click('.sheet [data-close]');
  // the scale (from the trainer's tablet, found by the phone) shapes the food advice: bands and targets go, no exact numbers
  await page.click('[data-tab=plan]'); await page.waitForSelector('.sheet .xfood');
  const [req] = await Promise.all([page.waitForRequest((r) => r.url().includes('/api/s/nutrition')), page.click('.sheet .xfood[data-go=nutri]')]);
  const body = JSON.parse(req.postData()).body;
  eq(body && body.src, 'scale', 'the scale in the advice'); eq(body.fat, 'ok', 'fat band (24% for a woman)');
  if (!body.kcal || body.kcal % 100 || JSON.stringify(body).includes('71')) throw new Error('exact numbers to the server: ' + JSON.stringify(body));
  await page.waitForSelector('.sheet .nf-scale');
  eq(JSON.parse(req.postData()).tier, 'full', 'measured on the scale: the detailed plan');
  eq(await page.locator('.sheet .nf-up').count(), 0, 'no "basic" note with the detailed plan');
  await page.screenshot({ path: `${OUT}/app-n-scale.png` });
  await page.evaluate(() => window.StudioApp.closeSheet());
  // before a weigh-in (the last one older than 120 days): the basic advice at once, a note for the scale, no Nutriin yet
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (/food$/.test(k)) { const f = JSON.parse(localStorage.getItem(k)); f.t = Date.now() - 200 * 864e5; localStorage.setItem(k, JSON.stringify(f)); } });
  await page.click('[data-tab=plan]');
  await page.waitForSelector('.sheet .xfood[data-go=nutri] .xf-tag:has-text("Основни")');
  await page.waitForSelector('.sheet .xfood[data-go=nutri] .xf-up:has-text("Подробен план — след измерване на кантара")');
  await page.screenshot({ path: `${OUT}/app-n-basic-hub.png` });
  const [rb] = await Promise.all([page.waitForRequest((r) => r.url().includes('/api/s/nutrition') && JSON.parse(r.postData()).tier === 'basic'), page.click('.sheet .xfood[data-go=nutri]')]);
  eq(JSON.parse(rb.postData()).body.src, 'profile', 'the profile, not the old scale');
  await page.waitForSelector('.sheet .nf-up:has-text("Основни съвети")');
  await page.waitForSelector('.sheet .nf-rules div');
  await page.waitForSelector('.sheet .nf-green .nf-f');
  eq(await page.locator('.sheet .nf-day, .sheet .nf-sup, .sheet .nb').count(), 0, 'no day plan, no supplements, no Nutriin in the basic advice');
  await page.screenshot({ path: `${OUT}/app-n-basic.png`, fullPage: true });
  await page.evaluate(() => window.StudioApp.closeSheet());
});
await step('every link stays in the app: rules, studio buttons, help — a full-screen page with Close; a sheet under it stays', async () => {
  await page.route('https://biocode.website/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Помощ</h1>' }));
  const cur = JSON.parse(db.prepare("SELECT settings FROM studios WHERE id='burgas'").get().settings);
  await call('POST', 'admin/settings', { studio: 'burgas', settings: { ...cur, links: [{ title: 'Чести въпроси', url: 'https://biocode.website/faq.html' }] } }, A);
  await page.reload(); await slots();
  const pages = ctx.pages().length;
  await page.locator('#sf-info').scrollIntoViewIfNeeded();
  await page.click('#sf-info');   // „Информация“ at the foot: one sheet
  await page.click('.sheet a[data-title="Чести въпроси"]');
  await page.waitForSelector('.viewer iframe[src="https://biocode.website/faq.html"]');
  eq(await page.locator('.viewer-top b').textContent(), 'Чести въпроси', 'title');
  await page.click('.viewer [data-vx]'); await page.waitForSelector('.viewer', { state: 'detached' });
  await page.click('.sheet [data-i=terms]');
  await page.waitForSelector('.viewer-body h4');
  await page.screenshot({ path: `${OUT}/app-rules.png` });
  await page.click('.viewer [data-vx]'); await page.waitForSelector('.viewer', { state: 'detached' });
  await page.click('.sheet a[href*="studio-support"]');
  await page.waitForSelector('.viewer iframe');
  await page.click('.viewer [data-vx]'); await page.waitForSelector('.viewer', { state: 'detached' });
  eq(ctx.pages().length, pages, 'a new browser tab/screen was opened');
});
await step('upcoming hour: a full screen on opening the app before the training; "Ще дойда" — not again', async () => {
  const phone = db.prepare("SELECT phone FROM clients WHERE studio_id='burgas'").get().phone;
  const at = Math.ceil((Date.now() + 2 * 3600e3) / 18e5) * 18e5;
  db.prepare("INSERT INTO bookings (id, studio_id, start_ms, end_ms, status, phone, name, created_at, changed_at) VALUES ('soon1','burgas',?,?,'booked',?,'Иван Петров',?,?)").run(at, at + 18e5, phone, Date.now(), Date.now());
  await page.reload();
  await page.waitForSelector('.upcoming .up-time');
  await page.screenshot({ path: `${OUT}/app-upcoming.png` });
  // a small phone: nothing cut — it scrolls, and the buttons can be reached
  await page.setViewportSize({ width: 360, height: 600 });
  await page.waitForTimeout(150);
  const fit = await page.evaluate(() => { const u = document.querySelector('.upcoming'); const r = u.querySelector('.up-ring').getBoundingClientRect();
    return { top: r.top, scroll: u.scrollHeight > u.clientHeight }; });
  if (fit.top < 0) throw new Error('the top is cut on a small phone: ' + JSON.stringify(fit));
  await page.locator('.upcoming [data-up=ok]').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}/app-upcoming-small.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  if (!/след/.test(await page.locator('#up-left').textContent())) throw new Error('no countdown');
  await page.click('.upcoming [data-up=ok]');
  await page.waitForSelector('.upcoming', { state: 'detached' });
  await page.reload(); await slots(); await page.waitForTimeout(600);
  eq(await page.locator('.upcoming').count(), 0, 'shown again after "Ще дойда"');
  db.prepare("DELETE FROM bookings WHERE id = 'soon1'").run();
});
await step('delete my data: server clean, reminders gone, the phone forgets', async () => {
  await page.click('[data-tab=profile]'); await page.click('[data-go=forget]');
  await page.click('.sheet [data-go=yes]');
  await page.waitForSelector('text=Данните са изтрити');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('__ln')).pending.filter((n) => n.id < 2e9 && n.id >= 1e9).length === 0);
  eq(db.prepare("SELECT COUNT(*) n FROM clients WHERE studio_id='burgas'").get().n, 0, 'clients');
  eq(db.prepare("SELECT COUNT(*) n FROM bookings WHERE name = 'Иван Петров'").get().n, 0, 'names');
  await page.waitForFunction(() => !Object.keys(localStorage).some((k) => k.startsWith('st:burgas:me')));
});
await step('Nutriin: регистрация от връзката, после приложението → телефон, ПИН → профилът в Nutriin, без ново попълване', async () => {
  await call('POST', 'master/studio', { id: 'menulab', name: 'Nutriin', pin: '33333' }, M);
  const mt = (await call('POST', 'admin/login', { studio: 'menulab', pin: '33333' })).token;
  await call('POST', 'admin/settings', { studio: 'menulab', settings: { brand: { name: 'Nutriin', color: '#13915F' }, pinLogin: true, menu: 'only', menuName: 'Nutriin' } }, { Authorization: 'Bearer ' + mt });
  await call('POST', 'hello', { studio: 'menulab', name: 'Ани Петрова', phone: '0888 313 131', terms: true, pin: '2468' });
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem('__ln', JSON.stringify({ perm: 'granted', pending: [], asked: 1, log: [] })); });
  await page.route('https://biocode.website/brand/**', (rt) => rt.fulfill({ contentType: 'image/svg+xml', body: readFileSync(ROOT + new URL(rt.request().url()).pathname.slice(1)) }));
  await page.goto(PAGE); await phoneIn('0888313131');
  await page.waitForSelector('#fd-pin:not(.hidden)'); eq(await page.isVisible('#fd-code'), false, 'the studio code next to the PIN'); await page.screenshot({ path: `${OUT}/app-nutriin-pin.png` });
  await page.fill('#fd-pin-v', '2468');   // the fourth digit signs in
  await page.waitForURL(/[?&]s=menulab/); await page.waitForLoadState('load');
  await page.waitForSelector('#menu-home [data-mn=ask]'); await page.waitForTimeout(300); await page.screenshot({ path: `${OUT}/app-menulab.png` });
  eq(await page.locator('#onb:not(.hidden)').count(), 0, 'the sign-up again'); eq(await page.locator('.sfa-s').count(), 0, 'the app offered inside the app');
  await page.click('#tbar [data-tab=me]'); await page.waitForSelector('.ml-who >> text=Ани Петрова'); eq(await page.locator('[data-mn=app]').count(), 0, 'the app offered inside the app');
  await page.click('#tbar [data-tab=day]');
  await page.waitForSelector('body.nu .logo.nu-l');
  // the same phone is a client of a studio too: the PIN is right, the person chooses where to
  await call('POST', 'hello', { studio: 'burgas', name: 'Ани Петрова', phone: '0888 313 131', terms: true });
  await page.evaluate(() => localStorage.clear()); await page.goto(PAGE); await phoneIn('0888313131'); await page.fill('#fd-pin-v', '2468');
  await page.waitForSelector('#fd-many:not(.hidden)'); eq(await page.locator('[data-fd]').count(), 2, 'the places'); await page.screenshot({ path: `${OUT}/app-nutriin-many.png` });
  await page.click('[data-fd]:has-text("XBODY Бургас")'); await page.waitForURL(/[?&]s=burgas/); await page.waitForSelector('#s-name:has-text("XBODY Бургас")');
  await page.evaluate(() => localStorage.clear()); await page.goto(PAGE); await phoneIn('0888313131'); await page.fill('#fd-pin-v', '2468');
  await page.click('[data-fd]:has-text("Nutriin")'); await page.waitForURL(/[?&]s=menulab/); await page.waitForSelector('#menu-home [data-mn=ask]');
  db.exec("DELETE FROM clients WHERE studio_id = 'burgas' AND phone = '+359888313131'");
  // the PIN is forgotten: the name, then the place's own way back in
  await page.evaluate(() => localStorage.clear()); await page.goto(PAGE); await phoneIn('0888313131'); await page.click('#fd-pin-code'); await page.fill('#fd-name', 'Ани Петрова'); await page.click('#fd-go');
  await page.waitForURL(/[?&]s=menulab/); await page.waitForLoadState('load'); await page.waitForSelector('#onb:not(.hidden)'); eq(await page.inputValue('#onb-phone'), '0888313131', 'the phone filled in');
});
// ── a studio with "Вход с ПИН", services and "само това студио" (presets/ergoline.json): registered on its web page,
//    the app after install opens it from phone + PIN alone — no studio to choose, no "Смени студио"
await step('ПИН студио: регистрация с ПИН, после приложението без студио → телефон + ПИН → само това студио, с услугите', async () => {
  await call('POST', 'master/studio', { id: 'ergoline', name: 'Xbody Studio Ergoline', pin: '22222' }, M);
  const et = (await call('POST', 'admin/login', { studio: 'ergoline', pin: '22222' })).token;
  const wk = [['08:00', '21:00']];
  await call('POST', 'admin/settings', { studio: 'ergoline', settings: { brand: { name: 'Xbody Studio Ergoline', color: '#d32f2f' }, slot: { minutes: 45 },
    hours: { mon: wk, tue: wk, wed: wk, thu: wk, fri: wk, sat: wk, sun: wk }, rules: { minNoticeMin: 60, daysAhead: 30, maxPerDay: 2, maxUpcoming: 6, freeCancelHours: 24, reminderHours: 4 },
    guarantee: 'none', pinLogin: true, locked: true, address: 'бул. „Джеймс Баучер“ 116, София', phone: '+359888414104',
    texts: { about: 'EMS тренировки с личен треньор в Лозенец.' }, social: { facebook: 'https://www.facebook.com/xbodystudiosofia/', instagram: 'https://www.instagram.com/x' },
    services: [{ id: 'ems', name: 'EMS тренировка', minutes: 45, price: 30 }, { id: 'drain', name: 'Лимфодренаж', minutes: 30, price: 20 }] } },
    { Authorization: 'Bearer ' + et });
  // the web page of the studio (the client registered there, before the app): the first screen asks for a PIN
  await call('POST', 'hello', { studio: 'ergoline', name: 'Елена', phone: '0888 414 104', terms: true, pin: '4321' });
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem('__ln', JSON.stringify({ perm: 'granted', pending: [], asked: 1, log: [] })); });
  await page.goto(PAGE);
  await phoneIn('0888 414 104');
  await page.waitForSelector('#fd-pin:not(.hidden)');   // registered with a PIN: the client's code is asked
  await page.screenshot({ path: `${OUT}/app-pin-ask.png` });
  await page.fill('#fd-pin-v', '1111');
  await page.waitForSelector('text=Грешен ПИН.');
  await page.fill('#fd-pin-v', '4321');
  await page.waitForURL(/[?&]s=ergoline/); await page.waitForLoadState('load');
  await page.waitForSelector('#s-name:has-text("Xbody Studio Ergoline")');
  await page.waitForSelector('#cal-card.folded #svc-pick:not(.hidden) ~ #cal-open');   // folded: the service and the button
  await page.screenshot({ path: `${OUT}/app-pin-folded.png` });
  await slots();
  eq(await page.locator('#onb:not(.hidden)').count(), 0, 'the first screen again after the PIN');
  eq(await page.locator('#switch-wrap:not(.hidden)').count(), 0, '"Смени студио" shown');
  eq(await page.evaluate(() => localStorage.getItem('studio:lock')), 'ergoline', 'locked');
  await page.waitForSelector('#svc-pick:not(.hidden) #svc-main');
  await page.screenshot({ path: `${OUT}/app-pin-studio.png` });
  // the top: the name, the icons (map · call · Facebook · Instagram), no tagline; no (i) there — the «Информация» card opens it
  eq(await page.locator('#s-tag:not(.hidden)').count(), 0, 'a tagline under the name');
  eq(await page.locator('#s-links a.s-link').count(), 4, 'icons: map · call · Facebook · Instagram');
  eq(await page.locator('#s-links a[href*="facebook.com"][data-out]').count(), 1, 'Facebook leaves the app');
  await page.locator('#sf-info').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}/app-foot.png` });
  eq(await page.locator('#s-links [data-info-open]').count(), 0, 'an (i) in the top row (the «Информация» card is below)');
  await page.click('#sf-info');
  await page.waitForSelector('.sheet .inf-head');
  eq(await page.locator('.sheet [data-i=switch]').count(), 0, '"Смени студио" in a locked app');
  await page.click('.sheet [data-i=svc]');   // Услуги → the list → a service's page
  await page.waitForSelector('.sheet .svl-row[data-svc]');
  eq(await page.locator('.sheet .svl-row').count(), 2, 'services');
  await page.click('.sheet [data-back]');
  await page.click('.sheet .inf-hours summary');   // the hours
  await page.waitForSelector('.sheet .hrs');
  await page.screenshot({ path: `${OUT}/app-foot-open.png` });
  await page.evaluate(() => window.StudioApp.closeSheet());
  // another studio's link does not move a locked app
  await page.goto(PAGE + '?s=burgas');
  await page.waitForSelector('#s-name:has-text("Xbody Studio Ergoline")');
  // a service: its own hours; booked → the service stays with the hour
  await page.click('#svc-main');   // the picker: a tap chooses
  await page.click('.sheet [data-svc-pick=drain]');
  await page.waitForSelector('#svc-name:has-text("Лимфодренаж")');
  await slots('.slot[data-slot]');
  await page.locator('.slot[data-slot]').first().click();
  if (!/Лимфодренаж/.test(await page.locator('#bar-txt').textContent())) throw new Error('the bar does not name the service');
  await page.click('#bar-go');
  await page.click('.sheet [data-go=book]');
  await page.waitForSelector('text=Записани');
  const m = db.prepare("SELECT b.end_ms - b.start_ms AS len, m.service_name FROM bookings b JOIN booking_meta m ON m.booking_id = b.id WHERE b.studio_id = 'ergoline'").get();
  eq(m.len, 30 * 60000, 'length'); eq(m.service_name, 'Лимфодренаж', 'service');
  if (!OLD_APK) {   // another studio, notifications already allowed: only the offers are asked; the answer is this studio's own
    await page.click('.pmodal [data-oa=no]');
    await page.waitForSelector('.pmodal', { state: 'detached' });
    eq(db.prepare("SELECT yes FROM promo_optin WHERE studio_id = 'ergoline'").get().yes, 0, 'the no kept');
    eq(db.prepare('SELECT COUNT(*) AS n FROM promo_optin WHERE yes = 1').get().n, 0, 'the yes went to another studio too');
  }
  await page.click('.sheet [data-close]');
  // the profile: no "Смени студио", a PIN to change
  await page.click('[data-tab=profile]');
  await page.waitForSelector('[data-go=pin-change]');
  await page.evaluate(() => window.StudioApp.closeSheet());
});

await step('ПИН студио: първият екран иска ПИН (имейлът — по желание); с него клиентът е записан', async () => {
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem('__ln', JSON.stringify({ perm: 'granted', pending: [], asked: 1, log: [] })); });
  await page.goto(PAGE + '?s=ergoline');
  await page.waitForSelector('#onb:not(.hidden) #onb-pin-row:not(.hidden)');
  await page.fill('#onb-name', 'Нов Клиент'); await page.fill('#onb-phone', '0888 555 666'); await page.check('#onb-terms');
  await page.click('#onb-go');
  if (!/ПИН/.test(await page.locator('#onb-err').textContent())) throw new Error('no PIN asked');
  await page.fill('#onb-pin', '8642'); await page.click('#onb-go');
  await page.waitForFunction(() => { const m = JSON.parse(localStorage.getItem('st:ergoline:me') || '{}'); return Boolean(m.token); });
  eq(db.prepare("SELECT COUNT(*) n FROM client_pins WHERE studio_id = 'ergoline' AND phone = '+359888555666' AND pin_hash <> ''").get().n, 1, 'PIN kept');
  await page.screenshot({ path: `${OUT}/app-pin-onb.png` });
});

await step('Хранене за целите (ergoline): до 3 съвместими цели, храни в три цвята, денят, добавки; Nutriin — на iPhone само App Store', async () => {
  const et = (await call('POST', 'admin/login', { studio: 'ergoline', pin: '22222' })).token;
  const cur = JSON.parse(db.prepare("SELECT settings FROM studios WHERE id='ergoline'").get().settings);
  await call('POST', 'admin/settings', { studio: 'ergoline', settings: { ...cur, nutrition: true } }, { Authorization: 'Bearer ' + et });
  store.set('studio:nutriin:ios', 'https://apps.apple.com/bg/app/nutriin/id1');
  await page.reload(); await slots();
  await page.click('[data-tab=plan]');   // the week and the advice work from the bookings; no tablet report without XEMS
  await page.waitForSelector('.sheet .xweek');
  eq(await page.locator('.sheet [data-go=report]').count(), 0, 'the tablet report without XEMS');
  await page.locator('.sheet .xfood[data-go=nutri]').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}/app-n-hub.png` });
  await page.click('.sheet .xfood[data-go=nutri]');   // no goals yet: the profile first, then straight to the advice
  // the sex first: until it is known, nothing that depends on it is offered
  await page.waitForSelector('.sheet .xwait');
  await page.waitForSelector('.sheet .xtip:has-text("Изберете целите си")');
  eq(await page.locator('.xchip[data-g]').count(), 0, 'goals before the sex');
  // what applies to whom: a man never sees cellulite, a birth, a pregnancy or the menopause
  await page.evaluate(() => { window.__sh = document.querySelector('.sheet'); window.__back = document.querySelector('.back'); window.__sex = document.querySelector('.xchip[data-k=sex][data-v=F]'); });
  await page.click('.xchip[data-k=sex][data-v=M]');
  await page.waitForSelector('.xchip[data-g=fat]');
  const womenOnly = '.xchip[data-g=cellulite], .xchip[data-v=postpartum], .xchip[data-v=pregnancy], .xchip[data-v=menopause]';
  eq(await page.locator(womenOnly).count(), 0, 'women-only answers offered to a man');
  await page.screenshot({ path: `${OUT}/app-n0-man.png` });
  await page.click('.xchip[data-k=sex][data-v=F]');
  await page.fill('#x-by', '1960'); await page.locator('#x-by').dispatchEvent('change');   // 66: the menopause, not a birth or a pregnancy
  await page.waitForSelector('.xchip[data-v=pregnancy]', { state: 'detached' });
  await page.waitForSelector('.xchip[data-v=menopause]');
  eq(await page.locator('.xchip[data-v=postpartum], .xchip[data-v=pregnancy]').count(), 0, 'a birth / pregnancy offered at 66');
  await page.fill('#x-by', '1990'); await page.locator('#x-by').dispatchEvent('change');   // 36: all of them
  await page.waitForSelector('.xchip[data-v=pregnancy]');
  await page.click('.xchip[data-k=diet][data-v=vegan]');   // a vegan: no lactose, eggs or fish to be intolerant to
  eq(await page.locator('.xchip[data-k=intol][data-v=lactose], .xchip[data-k=intol][data-v=eggs], .xchip[data-k=intol][data-v=fish]').count(), 0, 'animal foods as an intolerance for a vegan');
  await page.click('.xchip[data-k=diet][data-v=vegan]');
  await page.fill('#x-h', '170'); await page.fill('#x-w', '50'); await page.locator('#x-w').dispatchEvent('change');   // BMI 17: no weight loss
  await page.waitForSelector('.xchip[data-g=fat]', { state: 'detached' });   // the form follows the weight
  eq(await page.locator('.xchip[data-g=fat], .xchip[data-g=belly]').count(), 0, 'weight loss offered under BMI 18.5');
  await page.fill('#x-w', ''); await page.locator('#x-w').dispatchEvent('change');
  await page.waitForSelector('.xchip[data-g=fat]');
  if (await page.locator('.xchip[data-k=focus]').count() || await page.locator('.xchip[data-h]').count()) throw new Error('EMS questions without XEMS (they would go nowhere)');
  await page.click('.sheet .xphone [data-info=phone]');   // an "i": its own window over the sheet
  await page.waitForSelector('.imodal h4:has-text("Къде са данните")');
  await page.screenshot({ path: `${OUT}/app-n0-info.png` });
  await page.click('.imodal [data-ix]');
  await page.waitForSelector('.imodal', { state: 'detached' });
  await page.waitForSelector('.xchip[data-g=fat]');   // the sheet is still there
  await page.click('.xchip[data-g=fat]'); await page.click('.xchip[data-g=cellulite]');
  if (!(await page.locator('.xchip[data-g=muscle]').isDisabled())) throw new Error('muscle can go with weight loss');
  if (!/не върви/.test(await page.locator('.xhint').textContent())) throw new Error('no hint why');
  await page.click('.xchip[data-g=belly]');
  // every answer above changed the form in place: the same sheet, the same backdrop, the same chips — nothing blinks
  eq(await page.evaluate(() => document.querySelector('.sheet') === window.__sh && document.querySelector('.back') === window.__back
    && document.querySelector('.xchip[data-k=sex][data-v=F]') === window.__sex), true, 'the sheet was built again on a tap (a flash)');
  const y0 = await page.evaluate(() => { const sh = document.querySelector('.sheet'); sh.scrollTop = 200; return sh.scrollTop; });
  await page.click('.xchip[data-g=belly]'); await page.click('.xchip[data-g=belly]');
  eq(await page.evaluate(() => document.querySelector('.sheet').scrollTop), y0, 'the sheet scrolled on a tap');
  await page.locator('.xchip[data-g=fat]').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}/app-n0-goals.png` });
  if (!(await page.locator('.xchip[data-g=energy]').isDisabled())) throw new Error('a fourth goal');
  await page.fill('#x-by', '1990'); await page.fill('#x-h', '165'); await page.fill('#x-w', '68');
  await page.click('.xchip[data-k=diet][data-v=vegetarian]'); await page.click('.xchip[data-k=intol][data-v=lactose]'); await page.click('.xchip[data-k=fcond][data-v=bp]');
  if (await page.locator('#x-consent').count()) throw new Error('the XEMS consent without XEMS');
  await page.screenshot({ path: `${OUT}/app-n1-goals.png`, fullPage: true });
  slowNutri = 3500;
  await page.click('[data-go=send]');
  await page.waitForSelector('.sheet .nf-think .nf-orb');   // at once: the work is seen going on
  eq(await page.evaluate(() => document.querySelector('.sheet') === window.__sh), true, 'the sheet closed and opened again on save');
  await page.waitForSelector('.sheet .nf-steps li.done');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/app-n1b-think.png` });
  slowNutri = 0;
  await page.waitForSelector('.sheet .nf-tl .nf-green .nf-f', { timeout: 10000 });   // saved → the advice, no detour
  eq(await page.locator('.sheet .nf-think').count(), 0, 'the waiting stays after the answer');
  const p = await page.evaluate(() => Object.entries(localStorage).find(([k]) => /profile/.test(k) && /goals/.test(localStorage.getItem(k))));
  if (!p || JSON.parse(p[1]).goals.join() !== 'fat,cellulite,belly') throw new Error('goals not kept: ' + (p && p[1]));
  await page.click('.sheet [data-info=tiles]');
  await page.waitForSelector('.imodal h4:has-text("За деня")');
  await page.click('.imodal [data-ix]');
  const green = await page.locator('.sheet .nf-green .nf-f').allTextContents();
  if (green.some((x) => /Кисело мляко|Пилешко|Скумрия/.test(x))) throw new Error('lactose/meat in green: ' + green);
  eq(await page.locator('.sheet .nf-red .nf-f.own').count(), 1, 'their own intolerance');
  await page.click('.sheet .nf-green .nf-f >> nth=1');   // a tap tells why
  if (!(await page.locator('.sheet .nf-green .nf-why').textContent()).trim()) throw new Error('no reason on tap');
  await page.waitForSelector('.sheet .nf-day .ico');
  await page.screenshot({ path: `${OUT}/app-n2-food.png` });
  for (const [i, part] of [[1, 0.45], [2, 1]]) {
    await page.evaluate((f) => { const sh = document.querySelector('.sheet'); sh.scrollTop = (sh.scrollHeight - sh.clientHeight) * f; }, part);
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/app-n2-food-${i}.png` });
  }
  for (const im of ['.sheet .nb .nb-mark', '.sheet .nb .nb-word']) {   // the Nutriin mark and word are drawn, wherever the page is served from
    await page.waitForFunction((q) => { const el = document.querySelector(q); return el && el.complete && el.naturalWidth > 0; }, im);
  }
  await page.click('.sheet [data-go=nutriin]');
  await page.waitForSelector('.sheet .ni-grid');
  await page.waitForFunction(() => [...document.querySelectorAll('.sheet .ni-hero img')].every((el) => el.complete && el.naturalWidth > 0));
  if (/лв|€|EUR|цена/i.test(await page.locator('.sheet').textContent())) throw new Error('a price in the app');
  if (PLATFORM === 'ios') {
    await page.waitForSelector('.sheet a.btn.ni[href="https://apps.apple.com/bg/app/nutriin/id1"]');
    eq(await page.locator('[data-go=handoff]').count(), 0, 'a web link on iPhone');
  } else {
    let sent = null;
    await page.route('https://aidiet.radilov-k.workers.dev/api/handoff', (r) => { sent = JSON.parse(r.request().postData());
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, url: 'https://nutriin.app/handoff.html?t=abc' }) }); });
    await page.route('https://nutriin.app/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Nutriin</h1>' }));
    await page.waitForSelector('[data-go=handoff]');
    await page.screenshot({ path: `${OUT}/app-n3-nutriin-web.png` });
    await page.click('[data-go=handoff]');
    await page.waitForURL(/nutriin\.app\/handoff\.html\?t=abc&from=xbstudio/);
    eq(sent.source, 'xbstudio', 'source'); eq(sent.profile.goals.join(), 'fat,cellulite,belly', 'goals'); eq(sent.profile.diet, 'vegetarian', 'diet');
    if ('phone' in sent.profile) throw new Error('the phone goes to Nutriin');
    await page.goto(PAGE + '?s=ergoline'); await slots();
  }
  await page.screenshot({ path: `${OUT}/app-n3-nutriin.png`, fullPage: true });
  await page.evaluate(() => window.StudioApp.closeSheet());
});

await step('Оферта от студиото: прозорец при отваряне; въпрос за известия (веднъж) на iPhone и Android 1.3+, на по-старо APK — не; „Запази час“ води към календара', async () => {
  const et = (await call('POST', 'admin/login', { studio: 'ergoline', pin: '22222' })).token;
  const r = await call('POST', 'admin/promo', { studio: 'ergoline', kind: 'offer', title: '−20% на пакет 10', body: 'До края на месеца пакетът от 10 тренировки е с 20% отстъпка.',
    action: 'book', audience: { type: 'all' }, days: 7 }, { Authorization: 'Bearer ' + et });
  if (!r.ok) throw new Error('promo not sent: ' + JSON.stringify(r));
  db.prepare("DELETE FROM promo_optin WHERE studio_id = 'ergoline'").run();   // a client from before the offers' own screen: never asked
  await page.reload();
  await page.waitForSelector('.pmodal .pm-card.pm-offer h3:has-text("−20%")');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/app-p1-offer.png` });
  if (!OLD_APK) {   // iPhone and Android 1.3+: asked once, with the first offer
    await page.click('.pmodal [data-pm=yes]');
    await page.waitForSelector('.pm-ask.done');
    eq(db.prepare("SELECT yes FROM promo_optin WHERE studio_id = 'ergoline' AND phone = '+359888555666'").get().yes, 1, 'the yes kept');
    if (PLATFORM === 'android') {   // its FCM token is with the studio, marked as Android; the studio's channel is there
      await page.waitForFunction(() => (JSON.parse(localStorage.getItem('__ln')).channels || []).includes('news'));
      const t = db.prepare("SELECT token FROM push_tokens WHERE studio_id = 'ergoline' AND phone = '+359888555666'").all().map((x) => x.token);
      if (!t.some((x) => x.startsWith('fcm:fG3k_Q:APA91b'))) throw new Error('no Android token: ' + t.join(','));
    }
  } else eq(await page.locator('.pm-ask').count(), 0, 'push asked on an APK without Firebase');
  await page.click('.pmodal [data-pm=book]');
  await page.waitForSelector('.pmodal', { state: 'detached' });
  await page.waitForSelector('#cal-card:not(.folded)');
  await page.reload(); await page.waitForTimeout(1500);
  eq(await page.locator('.pmodal').count(), 0, 'the same offer again');
  await page.click('[data-tab=hours]'); await page.click('.sheet [data-p=promos]');
  await page.waitForSelector('.sheet .pm-row.pm-offer');
  if (!OLD_APK && !(await page.locator('#pm-optin').isChecked())) throw new Error('the yes not shown in the list');
  if (OLD_APK && (await page.locator('#pm-optin').count())) throw new Error('the push toggle on an APK without Firebase');
  await page.screenshot({ path: `${OUT}/app-p2-list.png` });
  await page.evaluate(() => window.StudioApp.closeSheet());
});

console.log('page errors:', errors.length ? errors : 'none');
await browser.close();
server.close();
process.exit(fails ? 1 : 0);
