// A service's own look (settings.services[].look — its brochure's page): Deep Wave, VR Play+, XBODY, on the page a QR
// opens and in the sheet over the studio; the taps (a goal lights its zones, a game hits, a group says what it is); the
// icons in the list; a service without a look keeps the plain page. Screenshots 390 px, light and dark.
//   PLAYWRIGHT_MODULES=/opt/node-tools node scripts/ui/test-studio-ui-looks.mjs
import { readFileSync, mkdirSync, existsSync } from 'node:fs';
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
globalThis.fetch = async () => new Response('{}', { status: 404 });
const call = async (method, path, body, headers = {}) => {
  const r = await handleStudioApi(new Request('https://w/api/s/' + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: method === 'GET' ? undefined : JSON.stringify(body) }), env, { waitUntil() {} });
  return r.json();
};
await call('POST', 'master/studio', { id: 'ergo', name: 'X-Body Ergoline', pin: '24680' }, { 'X-Master-Key': 'm'.repeat(20) });
const tok = (await call('POST', 'admin/login', { studio: 'ergo', pin: '24680' })).token;
const all = (h) => ({ mon: h, tue: h, wed: h, thu: h, fri: h, sat: h, sun: h });
const preset = JSON.parse(readFileSync(join(ROOT, 'studio-platform/presets/ergoline-services.json'), 'utf8')).services;
const saved = await call('POST', 'admin/settings', { studio: 'ergo', settings: { brand: { name: 'X-Body Ergoline', color: '#d32f2f' }, price: 25,
  slot: { minutes: 30, buffer: 0 }, hours: all([['09:00', '20:00']]), guarantee: 'none',
  services: [...preset, { id: 'lymph', name: 'Лимфен дренаж', minutes: 30, price: 30, about: 'Леко и приятно.', look: 'nope' }] } }, { Authorization: 'Bearer ' + tok });
const svcs = saved.settings ? saved.settings.services : (await call('GET', 'config?studio=ergo')).services;

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, timeout: 60000 });
let fails = 0;
const errors = [];
const step = async (name, fn) => { try { await fn(); console.log('✓', name); } catch (e) { fails++; console.log('✗', name, e.message.split('\n')[0]); } };
async function newPage(scheme) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: scheme });
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('https://aidiet.radilov-k.workers.dev/**', async (route) => {
    const rq = route.request();
    const r = await handleStudioApi(new Request(rq.url(), { method: rq.method(), headers: rq.headers(), body: ['GET', 'HEAD'].includes(rq.method()) ? undefined : rq.postData() }), env, { waitUntil() {} });
    const headers = {}; r.headers.forEach((v, k) => { headers[k] = v; });
    await route.fulfill({ status: r.status, headers, body: Buffer.from(await r.arrayBuffer()) });
  });
  // the look's pictures: from this checkout (live they are on biocode.website)
  const missing = [];
  await page.route('https://biocode.website/studio-app/**', async (route) => {
    const f = join(ROOT, new URL(route.request().url()).pathname);
    if (!existsSync(f)) { missing.push(f); return route.fulfill({ status: 404, body: '' }); }
    const type = f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.png') ? 'image/png' : 'image/webp';
    await route.fulfill({ status: 200, headers: { 'content-type': type, 'access-control-allow-origin': '*' }, body: readFileSync(f) });
  });
  page.missing = missing;
  return page;
}

await step('the server keeps a known look only', async () => {
  const by = Object.fromEntries(svcs.map((x) => [x.id, x.look]));
  if (by.deepwave !== 'deepwave' || by.vrplay !== 'vrplay' || by.ems !== 'xbody') throw new Error(JSON.stringify(by));
  if ('look' in svcs.find((x) => x.id === 'lymph')) throw new Error('an unknown look was kept');
});

for (const scheme of ['light', 'dark']) {
  const page = await newPage(scheme);
  const shot = async (name) => { await page.waitForTimeout(500); await page.screenshot({ path: join(OUT, `look-${name}${scheme === 'dark' ? '-dark' : ''}.png`), fullPage: false }); };
  const full = async (name) => {
    await page.waitForTimeout(600);
    const h = await page.evaluate(() => document.getElementById('svlp').scrollHeight);
    await page.setViewportSize({ width: 390, height: Math.min(h, 7000) });
    await page.evaluate(() => { const el = document.getElementById('svlp'); el.style.position = 'absolute'; el.style.height = el.scrollHeight + 'px'; });
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(OUT, `look-${name}${scheme === 'dark' ? '-dark' : ''}.png`), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
  };
  await step(`Deep Wave from its QR: logo, numbers, cards, the goals light the zones (${scheme})`, async () => {
    await page.goto(PAGE + '?s=ergo&u=deepwave');
    await page.waitForSelector('#svlp .lk-dw');
    const t = await page.innerText('#svlp');
    for (const w of ['докато си почивате', '25', 'ефекта наведнъж', 'Повдигнато седалище', '10 процедури', 'Aussie Wave', 'Чести въпроси']) if (!t.includes(w)) throw new Error('missing: ' + w);
    if (!(await page.locator('#svlp .dw-play.na').count())) throw new Error('the first goal (lift) has no abdomen');
    await page.click('#svlp [data-dwg="7"]');   // Стегнат корем: the abdomen only
    const cls = await page.getAttribute('#svlp .dw-play', 'class');
    if (/\bna\b/.test(cls) || !/\bng\b/.test(cls) || !/\bnt\b/.test(cls)) throw new Error('zones: ' + cls);
    if (!(await page.innerText('#dw-line')).includes('Стегнат корем')) throw new Error('the line');
    const op = await page.evaluate(() => getComputedStyle(document.querySelector('#svlp .dw-fg .z-glutes')).opacity);
    if (op !== '0') throw new Error('glutes still lit: ' + op);
    await page.click('#svlp [data-dwg="0"]');
    await full('deepwave');
  });
  await step(`VR Play+ from its QR: photo, games, the tap hits, big numbers (${scheme})`, async () => {
    await page.goto(PAGE + '?s=ergo&u=vrplay');
    await page.waitForSelector('#svlp .lk-vr');
    const t = await page.innerText('#svlp');
    for (const w of ['Импулсите тренират с Вас', 'Готвачът', 'Много повече калории', '2× седмично', 'Играете 20 минути']) if (!t.includes(w)) throw new Error('missing: ' + w);
    await page.click('#svlp [data-vrg="2"]');
    if (!(await page.locator('#svlp .vr-hit.go').count())) throw new Error('no hit');
    if ((await page.getAttribute('#svlp [data-vrg="2"]', 'aria-pressed')) !== 'true') throw new Error('not pressed');
    await full('vrplay');
  });
  await step(`XBODY (EMS тренировка): photo, numbers, groups (${scheme})`, async () => {
    await page.goto(PAGE + '?s=ergo&u=ems');
    await page.waitForSelector('#svlp .lk-xb');
    await page.click('#svlp [data-xbg="4"]');
    if (!(await page.innerText('#xb-line')).includes('стойката')) throw new Error('the group line');
    await full('xbody');
    await page.click('#svlp [data-go=svlp-studio]');
    await page.waitForSelector('#svlp', { state: 'detached' });
  });
  await step(`the list of services: each look has its icon, the plain one a spark; the sheet opens the look (${scheme})`, async () => {
    await page.click('#svc-main');
    await page.waitForSelector('.sheet .svl');
    const icons = await page.$$eval('.sheet .svl-ph img.own', (l) => l.map((i) => i.getAttribute('src').split('/svc/')[1]));
    if (icons.join() !== 'xbody/icon.png,deepwave/icon.png,vrplay/icon.png') throw new Error(icons.join());
    if (!(await page.locator('.sheet .svl-row:has-text("Лимфен дренаж") .svl-ph svg').count())) throw new Error('plain service icon');
    await shot('list');
    await page.click('.sheet [data-svc-info="vrplay"]');
    await page.waitForSelector('.sheet .lk-vr');
    await shot('sheet-vrplay');
    await page.click('.sheet [data-vrg="0"]');
    if (!(await page.locator('.sheet .lk-vr').count())) throw new Error('a tap closed the sheet');
    await page.click('.sheet [data-back]');
    await page.click('.sheet [data-svc-info="lymph"]');
    await page.waitForSelector('.sheet h3:has-text("Лимфен дренаж")');
    if (await page.locator('.sheet .lk').count()) throw new Error('the plain page got a look');
  });
  if (page.missing.length) { fails++; console.log('✗ missing pictures:', page.missing.join(', ')); }
  await page.close();
}
await browser.close();
const errs = [...new Set(errors)];
if (errs.length) { fails++; console.log('✗ page errors:', errs.join(' | ')); }
console.log(fails ? `\n❌ ${fails} проверки паднаха` : '\n✅ Видът на услугите (брошурите): всички проверки минаха');
console.log('снимки:', OUT);
process.exit(fails ? 1 : 0);
