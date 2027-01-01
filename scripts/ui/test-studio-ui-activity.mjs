// The phone's activity for the trainer (studio.html, the store app) in a real browser against the real API (an in-memory D1):
// a fake phone with Capacitor + the Health plugin (Apple Health / Health Connect). The offer once after a booking, the
// consent sheet, the first send right away (the hour is near); NO second send within 90 minutes on reopening, one after;
// the reminder 10 minutes before with „Пристигнах“; the admin's line under the hour (the warning for a weaker recovery) and its detail with the days; „Спри и
// изтрий“; the studio's switch off → nothing offered; a browser without the plugin → nothing offered. Screenshots 390 px.
// An iPhone without the Health plugin (a build before 1.3): nothing offered.
//   PLAYWRIGHT_MODULES=/opt/node-tools node scripts/ui/test-studio-ui-activity.mjs
import { readFileSync, mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { createServer } from 'node:http';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
const server = createServer((rq, rs) => {
  const p = decodeURIComponent(new URL(rq.url, 'http://x').pathname);
  try { const b = readFileSync(join(ROOT, p.replace(/^\/+/, '').replace(/\.\.+/g, ''))); rs.writeHead(200, { 'Content-Type': TYPES[p.slice(p.lastIndexOf('.'))] || 'application/octet-stream' }); rs.end(b); }
  catch (_) { rs.writeHead(404); rs.end(); }
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const PAGE = `http://127.0.0.1:${server.address().port}/studio.html?s=fit`;
const { chromium } = createRequire(process.env.PLAYWRIGHT_MODULES ? process.env.PLAYWRIGHT_MODULES + '/' : import.meta.url)('playwright');
const { handleStudioApi } = await import('../../studio-platform/index.js');
const OUT = process.env.UI_SHOTS || join(tmpdir(), 'studio-ui-shots');
mkdirSync(OUT, { recursive: true });
const PLATFORM = process.env.STUDIO_ACT_PLATFORM || 'android';   // ios: the same background plan (XbArrive.swift, 1.4+)
const HNAME = PLATFORM === 'ios' ? 'Apple Health' : 'Health Connect';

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
await call('POST', 'master/studio', { id: 'fit', name: 'XBODY Фит', pin: '13579' }, { 'X-Master-Key': 'm'.repeat(20) });
const tok = (await call('POST', 'admin/login', { studio: 'fit', pin: '13579' })).token;
// a zone where it is daytime now: late evening in Sofia leaves no hour today, and the activity is the day's
const DAY_TZ = ['Europe/Sofia', 'Asia/Tokyo', 'America/Los_Angeles', 'Pacific/Auckland'].find((tz) => {
  const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(new Date()));
  return h >= 2 && h < 20;
});
const day = [['00:00', '23:30']];   // open all day: the first free hour is always within the next 45 minutes
const SETTINGS = { brand: { name: 'XBODY Фит', color: '#d32f2f' }, address: 'ул. Пробна 1', price: 25,
  slot: { minutes: 30 }, hours: { mon: day, tue: day, wed: day, thu: day, fri: day, sat: day, sun: day },
  rules: { minNoticeMin: 15, daysAhead: 14, maxPerDay: 3, maxUpcoming: 6, freeCancelHours: 24 }, guarantee: 'none', timezone: DAY_TZ };
await call('POST', 'admin/settings', { studio: 'fit', settings: SETTINGS }, { Authorization: 'Bearer ' + tok });

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, timeout: 60000 });
let fails = 0;
const errors = [];
let posts = 0;   // POST /api/s/activity — what the server gets from the phone
async function newPage(phone, plat = PLATFORM, noHealth = false) {
  const ctx = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  if (phone) await ctx.addInitScript(({ plat, noHealth }) => {
    const H = Date.now(), h = 3600e3;
    const at = (ms) => new Date(ms).toISOString();
    const t0 = new Date(); t0.setHours(0, 0, 0, 0);
    window.__hc = { reads: 0, asked: 0 };
    window.__ln = { sched: [], types: [], on: {} };
    window.__xa = { plans: [], bg: 0, cancels: 0 };
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => plat, Plugins: {
      XbArrive: { status: async () => ({ available: true, granted: window.__xa.bg > 0 }), background: async () => { window.__xa.bg++; return { granted: true }; },
        plan: async (o) => { window.__xa.plans.push(o); return { planned: o.at.length }; }, cancel: async () => { window.__xa.cancels++; } },
      LocalNotifications: { checkPermissions: async () => ({ display: localStorage.getItem('__perm') || 'prompt' }), requestPermissions: async () => { window.__asks = (window.__asks || []).concat('ln'); localStorage.setItem('__perm', 'granted'); return { display: 'granted' }; }, getPending: async () => ({ notifications: [] }), cancel: async () => {},
        schedule: async ({ notifications }) => { window.__ln.sched = notifications; }, registerActionTypes: async ({ types }) => { window.__ln.types = types; },
        addListener: (ev, fn) => { window.__ln.on[ev] = fn; return { remove() {} }; } },
      Health: {
        isAvailable: async () => ({ available: true }),
        requestAuthorization: async ({ read }) => { window.__hc.asked++; window.__asks = (window.__asks || []).concat('health'); return { readAuthorized: read, readDenied: [] }; },
        queryAggregated: async ({ dataType, startDate, endDate }) => {
          window.__hc.reads++;
          const a = Date.parse(startDate), b = Date.parse(endDate);
          if (dataType === 'steps' && b - a > 30 * h) return { samples: Array.from({ length: 7 }, (_, i) => ({ startDate: at(a + i * 864e5 + 12 * h), value: 8000 })) };   // the week: 8 000 a day
          if (dataType === 'steps') return { samples: [{ startDate: at(t0.getTime()), value: 4000 }, { startDate: at(t0.getTime() + h), value: 2450 }] };   // today 6 450
          if (dataType === 'calories') return { samples: [{ startDate: at(t0.getTime()), value: 310 }] };
          return { samples: [] };
        },
        readSamples: async ({ dataType }) => {
          window.__hc.reads++;
          if (dataType === 'sleep') return { samples: [{ startDate: at(H - 10 * h), endDate: at(H - 3 * h), value: 420, hasStageData: true,
            stages: [{ stage: 'deep', durationMinutes: 90 }, { stage: 'light', durationMinutes: 250 }, { stage: 'awake', durationMinutes: 20 }, { stage: 'rem', durationMinutes: 50 }] },
            { startDate: at(H - 34 * h), endDate: at(H - 28 * h), value: 300 }] };   // 6,5 h asleep, 5 h the night before
          const norm = (v, last) => ({ samples: [...Array.from({ length: 10 }, (_, i) => ({ startDate: at(H - (i + 2) * 864e5), value: v })), { startDate: at(H - 2 * h), value: last }] });
          if (dataType === 'restingHeartRate') return norm(55, 62);   // +7 over the norm: the warning
          if (dataType === 'heartRateVariability') return norm(50, 45);   // −10%: no warning
          if (dataType === 'weight') return { samples: [{ startDate: at(H - 2 * 864e5), value: 72.4 }] };
          return { samples: [] };
        },
        queryWorkouts: async () => { window.__hc.reads++; return { workouts: [{ workoutType: 'running', duration: 1800, totalEnergyBurned: 280, startDate: at(H - 5.5 * h), endDate: at(H - 5 * h) }] }; },
      } } };
    if (noHealth) delete window.Capacitor.Plugins.Health;
  }, { plat, noHealth });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept(d.defaultValue()));
  await page.route('https://aidiet.radilov-k.workers.dev/**', async (route) => {
    const rq = route.request();
    if (rq.method() === 'POST' && /\/api\/s\/activity\b/.test(rq.url()) && !/activity-off/.test(rq.url())) posts++;
    const r = await handleStudioApi(new Request(rq.url(), { method: rq.method(), headers: rq.headers(), body: ['GET', 'HEAD'].includes(rq.method()) ? undefined : rq.postData() }), env, { waitUntil() {} });
    const headers = {}; r.headers.forEach((v, k) => { headers[k] = v; });
    await route.fulfill({ status: r.status, headers, body: Buffer.from(await r.arrayBuffer()) });
  });
  return page;
}
let page = await newPage(true);
const step = async (name, fn) => { try { await fn(); console.log('✓', name); } catch (e) { fails++; console.log('✗', name, '—', e.message.split('\n')[0], (String(e.stack).match(/test-studio-ui-activity.mjs:\d+/) || [''])[0]); await page.screenshot({ path: `${OUT}/act-fail-${name.replace(/\W+/g, '_')}.png` }).catch(() => {}); } };
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: ${a} ≠ ${b}`); };
const row = () => { const r = db.prepare("SELECT * FROM client_activity WHERE studio_id = 'fit' ORDER BY at DESC").get(); return r ? { ...r, data: JSON.parse(r.data) } : null; };
const shot = async (name, dark) => { await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light' }); await page.waitForTimeout(450); await page.screenshot({ path: `${OUT}/${name}.png` }); };
const waitFor = async (fn, what, ms = 6000) => { const t = Date.now(); while (!(await fn())) { if (Date.now() - t > ms) throw new Error('timed out: ' + what); await page.waitForTimeout(100); } };

await page.goto(PAGE);
await step('book the nearest hour in the app → one window for the notifications and the biometric data', async () => {
  await page.waitForSelector('#onb:not(.hidden)');
  await page.fill('#onb-name', 'Иван Петров'); await page.fill('#onb-phone', '0888 111 222'); await page.fill('#onb-email', 'ivan@example.com'); await page.check('#onb-terms'); await page.click('#onb-go');
  await page.waitForSelector('#onb', { state: 'hidden' });
  await page.waitForSelector('#cal-card.folded #cal-open, #cal-card:not(.folded) .day.has');
  if (await page.locator('#cal-card.folded').count()) await page.click('#cal-open');
  await page.locator('.day.has').first().click();
  await page.locator('[data-slot]').first().click();
  await page.click('#bar-go');
  await page.click('[data-go=book]');
  await page.waitForSelector('text=Записани');
  await page.waitForSelector('.pmodal [data-oa=yes]');
  const w = await page.innerText('.pmodal');
  for (const x of ['Известия', 'Вашите часове', 'Биометрични данни', 'Сън, пулс и движение', HNAME]) if (!w.includes(x)) throw new Error('the window lacks: ' + x);
  if (w.length > 210) throw new Error('the window says too much: ' + w.length);
  eq(posts, 0, 'sent before the consent');
  eq(await page.evaluate(() => window.__hc.asked), 0, 'the phone asked before „Продължи“');
  await shot('act-1-connect');
  await shot('act-1-connect-dark', true);
  await page.emulateMedia({ colorScheme: 'light' });
});
await step('the one button: connected; the sheet in the profile says what, when, who → asked once, sent right away (the hour is near)', async () => {
  await page.click('.pmodal [data-oa=yes]');
  await page.waitForSelector('.pmodal', { state: 'detached' });
  eq((await page.evaluate(() => window.__asks)).join(), 'ln,health', 'one button → both of the phone\'s questions, in order');
  await page.click('.sheet [data-close]');
  await page.click('[data-tab=profile]');
  await page.click('.sheet [data-go=act]');
  await page.waitForSelector('.sheet [data-a=off]');
  const t = await page.innerText('.sheet');
  for (const w of ['Сън', 'пулс', 'движение', HNAME]) if (!t.includes(w)) throw new Error('the sheet lacks: ' + w);
  if (t.length > 330) throw new Error('the sheet says too much: ' + t.length);   // 185: Apple wants "also with the app closed" in sight, not only behind (i)
  await page.click('.sheet [data-info=act]');   // the details only behind (i)
  const it = await page.innerText('.imodal');
  for (const w of ['Крачки', 'сънят', 'пулсът в покой', 'преди Ваш час', '10 минути', 'Спри']) if (!it.includes(w)) throw new Error('the (i) lacks: ' + w);
  await page.click('.imodal [data-ix]');
  eq(await page.evaluate(() => window.__hc.asked), 1, 'the permission asked');
  {   // „Движение и сън“ of the menu: the days of the last weeks, from the same plugin; nothing is sent by the reading itself
    const before = posts, w = await page.evaluate(async () => { const n = window.__hc.reads, r = await StudioApp.health.weeks(); window.__hc.reads = n; return r; });
    eq(posts, before, 'reading sends nothing'); eq(w.w, 72.4, 'the weight');
    eq(w.days.filter((x) => x.steps === 8000).length >= 6, true, 'steps by day'); eq(w.days.some((x) => x.sleep === 6.5), true, 'sleep without the awake part'); eq(w.days.filter((x) => x.rhr === 55).length >= 9, true, 'pulse by day'); eq(w.days.filter((x) => x.work === 30).length, 1, 'the workout');
  }
  await waitFor(() => posts === 1 && row(), 'the first send');
  const r = row();
  const d = r.data;
  eq(d.steps, 6450, 'steps'); eq(d.steps7, 8000, 'steps7'); eq(d.kcal, 310, 'kcal'); eq(d.sleep, 6.5, 'sleep'); eq(d.sleep1, 5, 'the night before'); eq(d.steps1, 8000, 'yesterday');
  eq(d.rhr, 62, 'rhr'); eq(d.rhr14, 55, 'rhr14'); eq(d.hrv, 45, 'hrv'); eq(d.hrv14, 50, 'hrv14'); eq(d.weight, 72.4, 'weight');
  eq(d.workouts && d.workouts[0].type, 'running', 'workout'); eq(d.workouts[0].min, 30, 'workout minutes');
  eq(r.os, PLATFORM, 'os'); if (r.checkin) throw new Error('a check-in');
  const xa = await page.evaluate(() => window.__xa);   // Android: "in the background" asked once, the alarm 10 min before the hour
  eq(xa.bg, 1, 'the background permission asked');
  const plan = xa.plans[xa.plans.length - 1];
  const hs = db.prepare("SELECT start_ms FROM bookings WHERE studio_id='fit' AND status='booked' ORDER BY start_ms").get().start_ms;
  if (!plan || plan.at[0] !== hs - 10 * 60e3 || !plan.token || !/\/api\/s\/activity/.test(plan.url)) throw new Error('the background alarm: ' + JSON.stringify(plan));
  if (!/Последно:/.test(await page.innerText('.sheet')) || !/6\u00a0450 крачки/.test(await page.innerText('.sheet'))) throw new Error('the sheet does not say what was sent');
  await shot('act-3-connected');
  await page.click('.sheet [data-a=back]');
});
await step('reopening the app within 90 minutes: no second send; after 90 minutes: one', async () => {
  await page.reload();
  await page.waitForSelector('#s-name:has-text("XBODY Фит")');
  await page.waitForTimeout(1500);
  eq(await page.locator('.pmodal').count(), 0, 'asked a second time');
  eq(posts, 1, 'a second send within 90 minutes');
  await page.evaluate(() => { const k = 'st:fit:act'; const v = JSON.parse(localStorage.getItem(k)); v.at = Date.now() - 100 * 60e3; localStorage.setItem(k, JSON.stringify(v)); });
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));   // back to the app (the 2-minute refresh may skip a reload)
  await page.reload();
  await page.waitForSelector('#s-name:has-text("XBODY Фит")');
  await waitFor(() => posts === 2, 'the send after 90 minutes');
  await page.waitForTimeout(800);
  eq(posts, 2, 'more than one send on reopening');
});
await step('the reminder 10 minutes before: „Тренировката Ви започва след 10 минути“ with „Пристигнах“ → sends with the check-in; no button on the main screen', async () => {
  await page.waitForSelector('.upcoming');
  await page.click('.upcoming [data-up=ok]');
  await page.waitForSelector('.upcoming', { state: 'detached' });
  if (await page.locator('#checkin-btn, [data-checkin]').count()) throw new Error('„Пристигнах“ still on the main screen');
  await waitFor(() => page.evaluate(() => window.__ln.sched.some((n) => n.actionTypeId === 'ARRIVE')), 'the 10-minute reminder scheduled');
  const n = await page.evaluate(() => window.__ln.sched.find((x) => x.actionTypeId === 'ARRIVE'));
  eq(n.title, 'Тренировката Ви започва след 10 минути', 'title');
  const start = db.prepare("SELECT start_ms FROM bookings WHERE studio_id='fit' AND status='booked' ORDER BY start_ms").get().start_ms;
  eq(new Date(n.schedule.at).getTime(), start - 10 * 60e3, '10 minutes before');
  const types = await page.evaluate(() => window.__ln.types);
  const ar = types.find((t) => t.id === 'ARRIVE');
  if (!ar || ar.actions[0].title !== 'Пристигнах' || !ar.actions[0].foreground) throw new Error('the „Пристигнах“ button');
  eq(posts, 2, 'sent before the tap');
  await page.evaluate((x) => window.__ln.on.localNotificationActionPerformed({ actionId: 'here', notification: x }), n);
  await page.waitForSelector('text=Добре дошли');
  await waitFor(() => row().checkin > 0, 'the check-in');
  eq(posts, 3, 'the sends');
  await page.waitForTimeout(3600);   // the toast goes
});

// the admin (a browser on the tablet / the computer: no Health plugin there → nothing offered to a client)
const app = page;
page = await newPage(false);
await step('a browser without the plugin: no offer, no menu row', async () => {
  await page.goto(PAGE);
  await page.waitForSelector('#onb:not(.hidden)');
  await page.fill('#onb-name', 'Мария Колева'); await page.fill('#onb-phone', '0888 333 444'); await page.fill('#onb-email', 'maria@example.com'); await page.check('#onb-terms'); await page.click('#onb-go');
  await page.waitForSelector('#onb', { state: 'hidden' });
  await page.click('[data-tab=profile]');
  await page.waitForSelector('.sheet h3:has-text("Лични данни и известия")');
  if (await page.locator('.sheet [data-go=act]').count()) throw new Error('offered without the plugin');
  await page.click('.sheet [data-close]').catch(() => {});
});
await step('admin: the line under the hour (steps / the week, sleep, the pulse against the norm, the warning, arrived)', async () => {
  for (let i = 0; i < 7; i++) await page.click('#logo');
  await page.waitForSelector('.pin input');
  await page.keyboard.type('13579');
  await page.waitForSelector('#adm .stats');
  const hourDay = db.prepare("SELECT start_ms FROM bookings WHERE studio_id='fit' AND status='booked' ORDER BY start_ms").get().start_ms;
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: DAY_TZ }).format(hourDay);
  await page.click(`.days [data-day="${ymd}"]`);
  await page.waitForSelector('.act-line');
  const t = (await page.innerText('.act-line')).replace(/\u00a0/g, ' ');
  for (const w of ['6 450', '8 000', '6,5 ч', '62', 'норма 55', 'бягане 30 мин', 'Внимание: пулс в покой +7', 'пристигна']) if (!t.includes(w)) throw new Error(`the line lacks "${w}": ${t}`);
  if (/HRV/.test(t)) throw new Error('HRV −10% is not a warning');
  await shot('act-5-admin-line');
  await shot('act-5-admin-line-dark', true);
  await page.emulateMedia({ colorScheme: 'light' });
});
await step('admin: the detail — the level, the norm, the recovery hint, the days', async () => {
  await page.click('.act-line');
  await page.waitForSelector('.sheet .act-days li');
  const t = (await page.innerText('.sheet')).replace(/\u00a0/g, ' ');
  for (const w of ['умерена · 6 450 крачки (средно 8 000 на ден) · 310 активни kcal', '62 уд/мин · норма 55', '45 ms · норма 50', '72,4 кг', 'По-слабо възстановяване', apple()]) if (!t.includes(w)) throw new Error(`the detail lacks "${w}"`);
  eq(await page.locator('.sheet .act-days li').count(), 1, 'the days');
  await shot('act-6-admin-detail');
  await shot('act-6-admin-detail-dark', true);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.click('.sheet [data-close]');
});
const adminPage = page;
function apple() { return PLATFORM === 'ios' ? 'Apple Health' : 'Health Connect'; }

await step('the client: „Спри и изтрий“ → the server forgets it, nothing more is sent', async () => {
  page = app;
  await page.click('[data-tab=profile]');
  await page.waitForSelector(`.sheet [data-go=act]:has-text("Синхронизирани")`);
  await page.click('.sheet [data-go=act]');
  await page.click('.sheet [data-a=off]');
  await page.waitForSelector('text=Спряно');
  if (!(await page.evaluate(() => window.__xa.cancels))) throw new Error('the background alarms not cancelled');
  await page.waitForSelector(`.sheet [data-a=on]`);
  eq(db.prepare("SELECT COUNT(*) AS n FROM client_activity WHERE studio_id='fit'").get().n, 0, 'rows left');
  const before = posts;
  await page.reload();
  await page.waitForSelector('#s-name:has-text("XBODY Фит")');
  await page.waitForTimeout(1200);
  eq(posts, before, 'sent after stop');
  if (await page.locator('.upcoming [data-up=here]').count()) throw new Error('„Пристигнах“ after stop');
});
await step('the studio switches it off (Настройки → Вход и приложение) → the app offers nothing', async () => {
  page = adminPage;
  await page.click('[data-tab=settings]');
  await page.click('summary:has-text("Вход и приложение")');
  if (!(await page.isChecked('#s-act'))) throw new Error('off by default');
  await page.uncheck('#s-act');
  await page.click('#s-save');
  await page.waitForSelector('text=Запазено');
  eq((await call('GET', 'config?studio=fit')).activity, false, 'config');
  page = app;
  await page.reload();
  await page.waitForSelector('#s-name:has-text("XBODY Фит")');
  await page.click('[data-tab=profile]');
  await page.waitForSelector('.sheet h3:has-text("Лични данни и известия")');
  if (await page.locator('.sheet [data-go=act]').count()) throw new Error('offered while the studio has it off');
});

await step('iPhone without the Health plugin: no offer after booking, no menu row, nothing sent', async () => {
  page = await newPage(true, 'ios', true);
  const before = posts;
  await page.goto(PAGE);
  await page.waitForSelector('#onb:not(.hidden)');
  await page.fill('#onb-name', 'Петя Илиева'); await page.fill('#onb-phone', '0888 555 666'); await page.fill('#onb-email', 'petya@example.com'); await page.check('#onb-terms'); await page.click('#onb-go');
  await page.waitForSelector('#onb', { state: 'hidden' });
  await call('POST', 'admin/settings', { studio: 'fit', settings: { ...SETTINGS, activity: true } }, { Authorization: 'Bearer ' + tok });   // on again for the studio
  eq((await call('GET', 'config?studio=fit')).activity, true, 'on again');
  await page.reload();
  await page.waitForSelector('#s-name:has-text("XBODY Фит")');
  await page.waitForSelector('#cal-card.folded #cal-open, #cal-card:not(.folded) .day.has');
  if (await page.locator('#cal-card.folded').count()) await page.click('#cal-open');
  await page.locator('.day.has').first().click();
  await page.locator('[data-slot]').first().click();
  await page.click('#bar-go');
  await page.click('[data-go=book]');
  await page.waitForSelector('text=Записани');
  await page.waitForTimeout(600);
  if (/Биометрични/.test(await page.locator('.pmodal').innerText().catch(() => ''))) throw new Error('offered on iPhone');
  await page.click('.pmodal [data-oa=no]').catch(() => {});
  await page.click('.sheet [data-close], .sheet .btn').catch(() => {});
  await page.evaluate(() => { try { window.StudioApp.closeSheet(); } catch (_) {} document.querySelectorAll('.upcoming').forEach((x) => x.remove()); });
  for (let i = 0; i < 3 && !(await page.locator('.sheet h3:has-text("Лични данни и известия")').count()); i++) {   // a closing sheet can eat the first tap (slow CI)
    await page.waitForTimeout(400);
    await page.click('[data-tab=profile]').catch(() => {});
    await page.waitForSelector('.sheet h3:has-text("Лични данни и известия")', { timeout: 4000 }).catch(() => {});
  }
  await page.waitForSelector('.sheet h3:has-text("Лични данни и известия")');
  if (await page.locator('.sheet [data-go=act]').count()) throw new Error('the menu row on iPhone');

  eq(posts, before, 'sent from iPhone');
});

await step('„Не сега“: the phone asks nothing, and the window does not come again on opening', async () => {
  page = await newPage(true);
  await page.goto(PAGE);
  await page.waitForSelector('#onb:not(.hidden)');
  await page.fill('#onb-name', 'Ани Колева'); await page.fill('#onb-phone', '0888 777 888'); await page.fill('#onb-email', 'ani@example.com'); await page.check('#onb-terms'); await page.click('#onb-go');
  await page.waitForSelector('#onb', { state: 'hidden' });
  await page.waitForSelector('#cal-card.folded #cal-open, #cal-card:not(.folded) .day.has');
  if (await page.locator('#cal-card.folded').count()) await page.click('#cal-open');
  await page.locator('.day.has').first().click();
  await page.locator('[data-slot]').first().click();
  await page.click('#bar-go');
  await page.click('[data-go=book]');
  await page.click('.pmodal:has-text("Биометрични данни") [data-oa=no]');
  await page.waitForSelector('.pmodal', { state: 'detached' });
  eq(await page.evaluate(() => (window.__asks || []).length), 0, 'the phone asked after „Не сега“');
  await page.reload();
  await page.waitForSelector('#s-name:has-text("XBODY Фит")');
  await page.waitForTimeout(1500);
  eq(await page.locator('.pmodal').count(), 0, 'asked again');
  // a client from before the window: a booked hour, never asked → once on opening
  await page.evaluate(() => localStorage.removeItem('st:fit:connected'));
  await page.reload();
  await page.waitForSelector('#s-name:has-text("XBODY Фит")');
  await page.waitForTimeout(800);
  if (await page.locator('.upcoming [data-up=ok]').count()) await page.click('.upcoming [data-up=ok]');
  await page.waitForSelector('.upcoming', { state: 'detached' });
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForSelector('.pmodal:has-text("Биометрични данни")');
});

await step('our own APK is offered only outside Google Play', async () => {
  for (const play of [false, true]) {
    page = await newPage(true, 'android');
    await page.addInitScript((play) => {
      window.Capacitor.Plugins.App = { getInfo: async () => ({ version: '1.0.0' }), addListener: () => ({ remove() {} }) };
      localStorage.setItem('st:fit:apkRel', JSON.stringify({ v: '9.9.9', at: Date.now() }));
      if (play) { const ua = navigator.userAgent + ' XBStudioPlay'; Object.defineProperty(navigator, 'userAgent', { get: () => ua }); }
    }, play);
    await page.goto(PAGE);
    await page.waitForSelector('#s-name:has-text("XBODY Фит")', { state: 'attached' });
    await page.waitForTimeout(1500);
    eq(await page.locator('#apk-up').count(), play ? 0 : 1, play ? 'offered in the Play build' : 'not offered in our own APK');
  }
});

if (errors.length) { fails++; console.log('✗ page errors:', errors.slice(0, 5).join(' | ')); }
await browser.close();
server.close();
console.log(fails ? `\n❌ ${fails} проверки на активността паднаха` : `\n✅ Биометрични данни (${HNAME}): всички проверки минаха`);
process.exit(fails ? 1 : 0);
