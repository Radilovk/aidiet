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
const tok = (await call('POST', 'admin/login', { studio: 'burgas', pin: '12345' })).token;   // the test's own: „Изход“ on the page ends the page's session on the server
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
  const r = await handleStudioApi(new Request(rq.url(), { method: rq.method(), headers: rq.headers(), body: ['GET', 'HEAD'].includes(rq.method()) ? undefined : rq.postData() }), env, { waitUntil() {} }, { ai: fakeAi });
  const headers = {}; r.headers.forEach((v, k) => { headers[k] = v; });
  await route.fulfill({ status: r.status, headers, body: Buffer.from(await r.arrayBuffer()) });
});
let fails = 0;
// the AI helper's model, faked: keeps the prompt, answers with a fixed text
let aiPrompt = '';
async function fakeAi(prompt, kind) {
  aiPrompt = prompt;
  if (kind === 'page') return JSON.stringify({ about: 'Цялото тяло за 20 мин.', text: '**EMS тренировката** трае 20 минути.\n\n\n\nПодходяща е за всеки.', effects: '- Сила.\n- Стойка', faq: [{ q: 'Боли ли?', a: 'Не — усещането е като масаж.' }, { q: 'Колко често?', a: 'Два пъти седмично.' }, { q: 'extra', a: 'extra' }] });
  if (kind === 'text') return '**За нас**: студио в центъра.';
  throw new Error('kind ' + kind);
}

const step = async (name, fn) => { try { await fn(); console.log('✓', name); } catch (e) { fails++; console.log('✗', name, e.message.split('\n')[0]); await page.screenshot({ path: `${OUT}/fail-${name.replace(/\W+/g, '_')}.png` }); } };


// a 1600×900 PNG made in the page (a banner gets cropped to 2:1, 1200×600)
const png = Buffer.from((await (async () => { const p = await browser.newPage(); const d = await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 1600; c.height = 900; const g = c.getContext('2d'); g.fillStyle = '#2e7d32'; g.fillRect(0, 0, 1600, 900); g.fillStyle = '#fff'; g.fillRect(200, 200, 400, 300); return c.toDataURL('image/png'); }); await p.close(); return d; })()).split(',')[1], 'base64');
const file = (name) => ({ name, mimeType: 'image/png', buffer: png });
// Save, and wait for this save's own «Запазено ✓» (an earlier one can still be on screen) and the re-drawn settings
const saveAll = async () => {
  await page.waitForSelector('text=Запазено ✓', { state: 'detached', timeout: 10000 });
  await page.click('#s-save'); await page.waitForSelector('text=Запазено ✓');
};
const stored = () => JSON.parse(db.prepare("SELECT settings FROM studios WHERE id='burgas'").get().settings);
await page.addInitScript((v) => { try { sessionStorage.setItem('st:burgas:admin', v); } catch (_) {} }, JSON.stringify(login));
await page.goto(PAGE + '?s=burgas');
await step('admin opens (saved token, 7 taps)', async () => {
  await page.waitForSelector('#logo, #onb-logo', { state: 'attached' });
  const el = (await page.isVisible('#onb-logo')) ? '#onb-logo' : '#logo';
  for (let i = 0; i < 7; i++) await page.click(el);
  await page.waitForSelector('#adm .stats');
  await page.click('[data-tab=settings]');
});
await step('banner: upload → cropped 1200×600, kept on the server, linked to a service, saved', async () => {
  await page.click('summary:has-text("Начален екран")');
  await page.setInputFiles('#bn-add', file('b.png'));
  // the editor: drag, the wheel, the buttons; «Подобри» on by itself
  await page.waitForSelector('.ied .ied-frame canvas');
  if ((await page.getAttribute('.ied [data-ie=enh]', 'aria-pressed')) !== 'true') throw new Error('auto-enhance not on');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/a0-editor.png` });
  const fb = await page.locator('.ied-frame').boundingBox();
  await page.mouse.move(fb.x + fb.width / 2, fb.y + fb.height / 2); await page.mouse.wheel(0, -400);
  await page.mouse.down(); await page.mouse.move(fb.x + fb.width / 2 + 60, fb.y + fb.height / 2 + 20, { steps: 5 }); await page.mouse.up();
  await page.click('.ied [data-ie=in]'); await page.click('.ied [data-ie=out]');
  // two fingers apart = closer (pointer events, as on a phone)
  const zoomed = await page.evaluate(async () => {
    const fr = document.querySelector('.ied-frame'), r = fr.getBoundingClientRect(), rng = document.querySelector('.ied input[type=range]'), z0 = Number(rng.value);
    const ev = (type, id, x) => fr.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', isPrimary: id === 1, clientX: r.left + x, clientY: r.top + r.height / 2, bubbles: true, cancelable: true }));
    ev('pointerdown', 1, r.width * 0.45); ev('pointerdown', 2, r.width * 0.55);
    for (let i = 1; i <= 8; i++) { ev('pointermove', 1, r.width * (0.45 - i * 0.03)); ev('pointermove', 2, r.width * (0.55 + i * 0.03)); }
    ev('pointerup', 1, 0); ev('pointerup', 2, 0);
    await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
    return Number(rng.value) - z0;
  });
  if (!(zoomed > 50)) throw new Error('pinch did not zoom: ' + zoomed);
  await page.click('.ied [data-ie=ok]');
  await page.waitForSelector('.ied', { state: 'detached' });
  await page.waitForSelector('#bn-list .bn-ed img');
  await page.waitForFunction(() => { const i = document.querySelector('#bn-list .bn-ed img'); return i && i.complete && i.naturalWidth > 0; });
  const size = await page.evaluate(() => { const i = document.querySelector('#bn-list .bn-ed img'); return [i.naturalWidth, i.naturalHeight]; });
  if (size[0] !== 1200 || size[1] !== 600) throw new Error('banner size ' + size);
  if (![...store.keys()].some((k) => k.startsWith('studio:img:burgas:banner:b1:0'))) throw new Error('not in KV: ' + [...store.keys()]);
  const o = JSON.parse(store.get('studio:img:burgas:banner:b1:0:o') || 'null');
  if (!o || !o.crop || !(o.crop.s > 1) || !o.crop.enh) throw new Error('no original/framing: ' + JSON.stringify(o && o.crop));
  // framed again from the kept original: the editor opens where it was left; a turn → a new version
  const v0 = await page.getAttribute('#bn-list .bn-ed', 'data-v');
  await page.click('#bn-list [data-bn-edit]');
  await page.waitForSelector('.ied .ied-frame canvas');
  await page.click('.ied [data-ie=rot]'); await page.click('.ied [data-ie=ok]');
  await page.waitForSelector('.ied', { state: 'detached' });
  await page.waitForFunction((v) => document.querySelector('#bn-list .bn-ed').dataset.v !== v, v0);
  if (JSON.parse(store.get('studio:img:burgas:banner:b1:0:o')).crop.rot !== 90) throw new Error('the turn was not kept');
  await page.selectOption('#bn-list .bn-ed select', 'svc:ems');
  await page.waitForSelector('#s-bar.on');
  await saveAll();
  const b = stored().banners || [];
  if (b.length !== 1 || b[0].id !== 'b1' || b[0].link !== 'svc:ems' || !b[0].v) throw new Error('banners: ' + JSON.stringify(b));
});
await step('service page: texts, FAQ, a photo — saved', async () => {
  await page.click('summary:has-text("Услуги")');
  const row = page.locator('#svc-list .svc-ed[data-id=ems]');
  await row.locator('summary:has-text("Страница на услугата")').click();
  await row.locator('[data-f=about]').fill('20 минути, цялото тяло');
  await row.locator('[data-f=text]').fill('Електрическа стимулация на мускулите с треньор.');
  await row.locator('[data-f=effects]').fill('Сила\nСтойка');
  for (const [q, an] of [['Боли ли?', 'Не, усещането е като масаж.'], ['Колко често?', 'Два пъти седмично.'], ['Махнат', 'този ред се маха']]) {
    await row.locator('[data-faq-add]').click();
    await row.locator('.faq-ed').last().locator('[data-q]').fill(q); await row.locator('.faq-ed').last().locator('[data-a]').fill(an);
  }
  await row.locator('.faq-ed').last().locator('[data-faq-rm]').click();
  await row.locator('[data-svc-photo="0"]').setInputFiles(file('p.png'));
  await page.waitForSelector('.ied .ied-frame canvas'); await page.click('.ied [data-ie=ok]');
  await row.locator('.svc-ph-it img').first().waitFor();
  await page.waitForFunction(() => { const i = document.querySelector('.svc-ph-it img'); return i && i.complete && i.naturalWidth > 0; });
  const ps = await page.evaluate(() => { const i = document.querySelector('.svc-ph-it img'); return [i.naturalWidth, i.naturalHeight]; });
  if (ps[0] !== 320 || ps[1] !== 240) throw new Error('tile (small copy) size ' + ps);   // the tile shows the small copy, 4:3
  const big = await page.evaluate(async (u) => { const i = new Image(); i.src = u; await i.decode(); return [i.naturalWidth, i.naturalHeight]; }, (await page.getAttribute('.svc-ph-it img', 'src')).replace('&t=1', ''));
  if (big[0] !== 1200 || big[1] !== 900) throw new Error('photo size ' + big);   // cropped to 4:3, as the service page shows it
  if (![...store.keys()].some((k) => k.startsWith('studio:img:burgas:svc:ems:0'))) throw new Error('photo not in KV');
  await page.screenshot({ path: `${OUT}/a1-svc-page.png` });
  await saveAll();
  const s = (stored().services || []).find((x) => x.id === 'ems') || {};
  if (s.about !== '20 минути, цялото тяло' || !/стимулация/.test(s.text) || !/Стойка/.test(s.effects)) throw new Error('texts: ' + JSON.stringify(s));
  if ((s.faq || []).length !== 2 || s.faq[1].a !== 'Два пъти седмично.') throw new Error('faq: ' + JSON.stringify(s.faq));
  if (!(s.photos || [])[0]) throw new Error('photos: ' + JSON.stringify(s.photos));
  // a photo taken off with ×
  await page.click('summary:has-text("Услуги")'); await row.locator('summary:has-text("Страница на услугата")').click();
  await row.locator('.svc-ph-it[data-n="0"] [data-ph=rm]').click();
  await row.locator('.svc-ph-it[data-n="0"] [data-svc-photo]').waitFor({ state: 'attached' });
  await saveAll();
  if (((stored().services || []).find((x) => x.id === 'ems').photos || [])[0]) throw new Error('the photo is still there');
});
await step('services: the second moved up with ↑, saved in that order', async () => {
  if (!(await page.evaluate(() => document.querySelector('#svc-list').closest('details').open))) await page.click('summary:has-text("Услуги")');
  const up = page.locator('#svc-list .svc-ed[data-id=lymph] [data-up]');
  await up.scrollIntoViewIfNeeded(); await page.waitForTimeout(300); await up.click();
  await saveAll();
  const ids = (stored().services || []).map((x) => x.id).join(',');
  if (ids !== 'lymph,ems') throw new Error('order: ' + ids);
});
await step('banner: removed and saved', async () => {
  await page.click('summary:has-text("Начален екран")').catch(() => {});
  await page.click('#bn-list [data-bn-rm]');
  await saveAll();
  if ((stored().banners || []).length) throw new Error('banner still there');
});
await step('service icon: a square PNG 512×512, saved with the service', async () => {
  if (!(await page.evaluate(() => document.querySelector('#svc-list').closest('details').open))) await page.click('summary:has-text("Услуги")');
  const row = page.locator('#svc-list .svc-ed[data-id=ems]');
  if (!(await row.locator('details.svc-pg').evaluate((d) => d.open))) await row.locator('summary:has-text("Страница на услугата")').click();
  await row.locator('[data-svc-photo="3"]').setInputFiles(file('i.png'));
  await page.waitForSelector('.ied .ied-frame canvas'); await page.click('.ied [data-ie=ok]'); await page.waitForSelector('.ied', { state: 'detached' });
  await page.waitForSelector('#svc-list .svc-ed[data-id=ems] .svc-icr .svc-ph-it.has');
  const v = (stored().services || []).find((x) => x.id === 'ems').icon;
  if (!v) throw new Error('no icon in the settings');
  const raw = store.get('studio:img:burgas:svc:ems:3'); const b = raw instanceof Uint8Array ? raw : Buffer.from(raw);
  if (!(b[0] === 0x89 && b[1] === 0x50)) throw new Error('not a PNG');
  const w = b.readUInt32BE ? b.readUInt32BE(16) : new DataView(b.buffer, b.byteOffset).getUint32(16);
  if (w !== 512) throw new Error('width ' + w);
  await saveAll();
  if (!(stored().services || []).find((x) => x.id === 'ems').icon) throw new Error('the icon lost on Save');
});
await step('AI editor: the whole service page in one go — parts filled, cleaned, «Върни» undoes', async () => {
  if (!(await page.evaluate(() => document.querySelector('#svc-list').closest('details').open))) await page.click('summary:has-text("Услуги")');
  const row = page.locator('#svc-list .svc-ed[data-id=ems]');
  if (!(await row.locator('details.svc-pg').evaluate((d) => d.open))) await row.locator('summary:has-text("Страница на услугата")').click();
  if (await row.locator('.svc-pg label .ai-btn').count()) throw new Error('a button per field is still there');
  const before = await row.locator('[data-f="text"]').inputValue();
  const btn = row.locator('.ai-page .ai-btn');
  if (!/Подобри страницата/.test(await btn.textContent())) throw new Error('label: ' + await btn.textContent());
  await btn.click();
  await page.waitForFunction(() => document.querySelector('.svc-ed[data-id=ems] [data-f="about"]').value === 'Цялото тяло за 20 мин');
  const v = await row.locator('[data-f="text"]').inputValue(), ef = await row.locator('[data-f="effects"]').inputValue();
  if (v.includes('**') || /\n{3}/.test(v)) throw new Error('not cleaned: ' + JSON.stringify(v));
  if (ef !== 'Сила\nСтойка') throw new Error('effects: ' + JSON.stringify(ef));
  if ((await row.locator('.faq-ed [data-a]').first().inputValue()) !== 'Не — усещането е като масаж.') throw new Error('faq not written');
  if (!/EMS/.test(aiPrompt) || !/THE PAGE NOW/.test(aiPrompt)) throw new Error('prompt lacks the page or the service');
  if (!(await page.locator('#adm.dirty').count())) throw new Error('no Save bar after the AI text');
  await row.locator('.ai-page .ai-undo').click();
  if ((await row.locator('[data-f="text"]').inputValue()) !== before) throw new Error('undo did not restore');
});
await step('AI helper: one field («За нас») — «Подобри», cleaned', async () => {
  await page.click('summary:has-text("Начален екран")').catch(() => {});
  const ta = page.locator('#t-about'); await ta.scrollIntoViewIfNeeded();
  await ta.fill('ние сме студио');
  await page.locator('.ai-lab:has(#t-about) .ai-btn').click();
  await page.waitForFunction(() => document.querySelector('#t-about').value.includes('центъра'));
  if ((await ta.inputValue()).includes('**')) throw new Error('markdown left');
  if (!/About us/.test(aiPrompt)) throw new Error('the field is not named to the model');
});
await step('service tags: «За какво е» — picked, saved with the service', async () => {
  if (await page.isVisible('#s-undo').catch(() => false)) await page.click('#s-undo');
  await page.click('[data-tab=today]'); await page.click('[data-tab=settings]');   // a fresh settings page
  await page.click('summary:has-text("Услуги")');
  const row = page.locator('#svc-list .svc-ed[data-id=ems]');
  if (!(await row.locator('.tag-pick').isVisible())) await row.locator('summary:has-text("Страница на услугата")').click();
  await row.locator('.tag-c[data-tag="стягане"]').click(); await row.locator('.tag-c[data-tag="сила"]').click();
  if ((await row.locator('.tag-c[data-tag="сила"]').getAttribute('aria-pressed')) !== 'true') throw new Error('not pressed');
  await saveAll();
  const t = (stored().services || []).find((x) => x.id === 'ems').tags;
  if (JSON.stringify(t) !== JSON.stringify(['стягане', 'сила'])) throw new Error('tags: ' + JSON.stringify(t));
});
await step('Растеж: pulse, what to do today → Оферти with the group and a draft; a group opens its list', async () => {
  // a year of visits: regulars, one who came once, one slipping behind their rhythm
  const D = 864e5, now = Date.now();
  let i = 0;
  const visit = (phone, name, days, svc = 'ems') => {
    const id = 'gb' + (++i), t = now - days * D;
    db.prepare("INSERT INTO bookings (id, studio_id, start_ms, end_ms, status, phone, name, created_at, changed_at) VALUES (?, 'burgas', ?, ?, 'booked', ?, ?, ?, ?)").run(id, t, t + 20 * 6e4, phone, name, t, t);
    db.prepare("INSERT INTO booking_meta (booking_id, studio_id, service, service_name, price) VALUES (?, 'burgas', ?, '', 25)").run(id, svc);
  };
  for (const d of [2, 6, 10, 14, 18, 22, 26, 30, 34]) visit('+359888000001', 'Мария Петрова', d);
  for (const d of [3, 10, 17, 24]) visit('+359888000002', 'Иван Колев', d, 'lymph');
  for (const d of [20, 24, 28]) visit('+359888000003', 'Петя Ангелова', d);
  for (const d of [12, 16, 20]) visit('+359888000005', 'Георги Димов', d);
  visit('+359888000004', 'Никола Стоев', 35);
  visit('+359888000006', 'Деница Илиева', 4);
  await page.click('[data-tab=growth]');
  await page.waitForSelector('.g-pulse');
  if (!(await page.isVisible('.g-act'))) throw new Error('no actions');
  await page.screenshot({ path: `${OUT}/a-growth.png` });
  await page.evaluate(() => { document.getElementById('adm').scrollTop = 1e5; });
  await page.screenshot({ path: `${OUT}/a-growth-2.png` });
  await page.emulateMedia({ colorScheme: 'dark' }); await page.screenshot({ path: `${OUT}/a-growth-dark.png` }); await page.evaluate(() => { document.getElementById('adm').scrollTop = 0; }); await page.emulateMedia({ colorScheme: 'light' });
  const act = page.locator('.g-act').first();
  const n = Number((await act.locator('.chip').innerText()).match(/\d+/)[0]);
  await act.locator('[data-gsend]').click();
  await page.waitForSelector('.sheet #pd-title');
  if (!(await page.inputValue('#pd-title'))) throw new Error('no draft title');
  await page.waitForFunction((k) => /Избрани: (\d+)/.test(document.querySelector('.sheet').innerText) && Number(document.querySelector('.sheet').innerText.match(/Избрани: (\d+)/)[1]) === k, n);
  await page.screenshot({ path: `${OUT}/a-growth-send.png` });
  await page.click('.sheet [data-close]');
  await page.waitForSelector('.sheet', { state: 'detached' }).catch(() => {});
  await page.click('[data-gseg=champion]');
  await page.waitForSelector('.sheet .g-row');
  if (!(await page.innerText('.sheet')).includes('Мария Петрова')) throw new Error('champion list');
  await page.screenshot({ path: `${OUT}/a-growth-group.png` });
  await page.click('.sheet [data-close]');
});
await step('Каса: a product from Стоки, a sale (basket, cash, change), the stock down, the day report, a storno; Кодове inside Оферти', async () => {
  const A = { Authorization: 'Bearer ' + tok };
  await call('POST', 'admin/pos/product', { studio: 'burgas', kind: 'service', name: 'Единично посещение', price: 25 }, A);
  await page.click('[data-tab=pos]');
  await page.waitForSelector('.pos-shift');
  await page.click('[data-pseg=goods]');
  await page.click('[data-pgo=new]');
  await page.fill('#pp-name', 'Вода 0,5 л'); await page.fill('#pp-price', '2'); await page.fill('#pp-grp', 'Напитки');
  await page.fill('#pp-bar', '3800123'); await page.fill('#pp-stock', '10'); await page.fill('#pp-min', '3');
  await page.click('.sheet [data-go=save]');
  await page.waitForSelector('.pg-s');
  if ((await page.innerText('.pg-s')).replace(/\D/g, '') !== '10') throw new Error('stock 10');
  await page.screenshot({ path: `${OUT}/a-pos-goods.png` });
  await page.click('[data-pseg=sell]');
  await page.waitForSelector('.pos-tile');
  await page.fill('#pos-q', '3800123'); await page.press('#pos-q', 'Enter');   // a scanner
  await page.click('.pos-tile.k-good'); await page.click('.pos-tile >> text=Единично посещение');
  await page.waitForSelector('.pos-bar.on');
  if (!(await page.innerText('.pos-bar')).includes('29')) throw new Error('total 29: ' + await page.innerText('.pos-bar'));
  await page.screenshot({ path: `${OUT}/a-pos-sell.png` });
  await page.emulateMedia({ colorScheme: 'dark' }); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/a-pos-sell-dark.png` }); await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 1280, height: 800 }); await page.waitForTimeout(300); await page.screenshot({ path: `${OUT}/a-pos-desk.png` }); await page.setViewportSize({ width: 390, height: 844 });   // the reception's PC
  await page.click('[data-pgo=pay]');
  await page.waitForSelector('.sheet #po-name');   // who is at the desk: asked once, before the payment
  await page.fill('#po-name', 'Ани'); await page.click('.sheet [data-go=ok]');
  await page.waitForSelector('.sheet .pb-l');
  await page.click('.sheet [data-given="50"]');
  if (!(await page.innerText('.sheet .pos-change')).includes('21')) throw new Error('change 21');
  await page.screenshot({ path: `${OUT}/a-pos-pay.png` });
  await page.click('.sheet [data-go=pay]');
  await page.waitForSelector('.sheet .pos-ok');
  if (!(await page.innerText('.sheet .pos-change')).includes('21')) throw new Error('change on the receipt');
  await page.waitForTimeout(450);
  if (!(await page.innerText('.sheet')).includes('УНП')) throw new Error('no УНП');
  await page.screenshot({ path: `${OUT}/a-pos-done.png` });
  await page.click('.sheet [data-close]');
  await page.waitForSelector('.sheet', { state: 'detached' }).catch(() => {});
  const w = db.prepare("SELECT stock FROM pos_products WHERE barcode = '3800123'").get();
  if (w.stock !== 8) throw new Error('stock 8: ' + w.stock);
  await page.click('[data-pseg=report]');
  await page.waitForSelector('.ps-r');
  if (!(await page.innerText('.pos-kpi')).includes('29')) throw new Error('report total');
  await page.screenshot({ path: `${OUT}/a-pos-report.png` });
  await page.emulateMedia({ colorScheme: 'dark' }); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/a-pos-report-dark.png` }); await page.emulateMedia({ colorScheme: 'light' });
  await page.click('.ps-r');
  await page.click('.sheet .pos-sto summary');
  await page.fill('#so-why', 'грешка'); await page.click('.sheet [data-go=sto]');
  await page.waitForSelector('.ps-r.st');
  if (db.prepare("SELECT stock FROM pos_products WHERE barcode = '3800123'").get().stock !== 10) throw new Error('storno stock');
  await page.click('[data-tab=promos]');
  await page.waitForSelector('[data-prseg=codes]');
  await page.click('[data-prseg=codes]'); await page.waitForSelector('#k-new');
  if (!(await page.isVisible('[data-tab=promos].on'))) throw new Error('Оферти on');
});
await step('Каса ↔ the fiscal device (ErpNet.FP on the PC, faked): found, a sale prints its receipt (№ kept, serial in the УНП), a failure → „Печатай пак“, a storno prints the storno receipt', async () => {
  const fp = []; let fail = 0;
  await page.route('http://localhost:8001/**', async (route) => {
    const rq = route.request(); const u = new URL(rq.url()).pathname; const b = rq.postData() ? JSON.parse(rq.postData()) : null;
    fp.push({ u, b });
    const json = (o) => route.fulfill({ status: 200, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(o) });
    if (u === '/printers') return json({ dt778448: { uri: 'bg.dt.c.isl.com://COM3', serialNumber: 'DT778448', fiscalMemorySerialNumber: '02778448', model: 'DP-150' } });
    if (u.endsWith('/status')) return json({ ok: true, deviceDateTime: '2026-12-20T10:00:00', messages: [] });
    if (u.endsWith('/rawrequest')) return json({ ok: true, rawResponse: b.rawRequest === '79\t' ? 'P' : 'F', messages: [] });
    if (fail) { fail--; return json({ ok: false, messages: [{ type: 'error', code: 'E301', text: 'Няма хартия' }] }); }
    return json({ ok: true, receiptNumber: u.endsWith('/reversalreceipt') ? '0000102' : '0000101', receiptDateTime: '2026-12-20T10:01:00', receiptAmount: 2, fiscalMemorySerialNumber: '02778448', messages: [] });
  });
  await page.click('[data-tab=pos]'); await page.waitForSelector('.pos-shift');
  await page.click('[data-pgo=fp]'); await page.waitForSelector('.sheet #fp-on');
  await page.click('.sheet [data-fp=find]'); await page.waitForSelector('.sheet [data-fp-id="dt778448"][aria-pressed=true]');
  await page.check('.sheet #fp-on');
  await page.click('.sheet [data-fp=pp]'); await page.waitForSelector('.sheet #fp-msg.ok');   // the paired bank terminal
  if (!(await page.innerText('#fp-msg')).includes('Терминалът е свързан')) throw new Error('terminal test');
  await page.click('.sheet [data-fp=test]'); await page.waitForSelector('.sheet #fp-msg.ok');
  await page.screenshot({ path: `${OUT}/a-pos-fp.png` });
  await page.emulateMedia({ colorScheme: 'dark' }); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/a-pos-fp-dark.png` }); await page.emulateMedia({ colorScheme: 'light' });
  await page.click('.sheet [data-fp=save]'); await page.waitForSelector('.sheet', { state: 'detached' }).catch(() => {});
  if (!(await page.innerText('.pos-shift')).includes('dt778448')) throw new Error('the device on the shift bar');
  const sell = async () => {
    await page.click('[data-pseg=sell]'); await page.waitForSelector('.pos-tile');
    await page.click('.pos-tile.k-good'); await page.waitForSelector('.pos-bar.on');
    await page.click('[data-pgo=pay]'); await page.waitForSelector('.sheet .pb-l');
    await page.click('.sheet [data-go=pay]'); await page.waitForSelector('.sheet .pos-ok');
  };
  fail = 1; await sell();
  await page.waitForSelector('.sheet #fp-now.bad');
  if (!(await page.innerText('#fp-now')).includes('Няма хартия')) throw new Error('the device\'s error');
  await page.click('#fp-now [data-fp-again]'); await page.waitForSelector('.sheet #fp-now.ok');
  if (!(await page.innerText('#fp-now')).includes('0000101')) throw new Error('receipt №');
  await page.waitForTimeout(450); await page.screenshot({ path: `${OUT}/a-pos-fp-done.png` });
  const rc = fp.filter((x) => x.u.endsWith('/receipt')).pop().b;
  if (!/^DT778448-\d{4}-\d{7}$/.test(rc.uniqueSaleNumber) || rc.items[0].taxGroup !== 2 || rc.items[0].unitPrice !== 2 || rc.payments[0].paymentType !== 'cash') throw new Error('receipt body ' + JSON.stringify(rc));
  const row = db.prepare("SELECT id, fiscal, fiscal_no FROM pos_sales WHERE unp LIKE 'DT778448-%'").get();
  if (row.fiscal !== 'printed' || JSON.parse(row.fiscal_no).n !== '0000101') throw new Error('kept: ' + JSON.stringify(row));
  await page.click('.sheet [data-close]'); await page.waitForSelector('.sheet', { state: 'detached' }).catch(() => {});
  await page.click('[data-pseg=report]'); await page.waitForSelector('.ps-r');
  await page.click('.ps-r'); await page.waitForSelector('.sheet .fp-st.ok');
  await page.click('.sheet .pos-sto summary');
  await page.fill('#so-why', 'върнат'); await page.click('.sheet [data-go=sto]');
  await page.waitForSelector('.sheet #fp-sto.ok');
  const rv = fp.find((x) => x.u.endsWith('/reversalreceipt'));
  if (!rv || rv.b.receiptNumber !== '0000101' || rv.b.fiscalMemorySerialNumber !== '02778448' || rv.b.uniqueSaleNumber !== rc.uniqueSaleNumber) throw new Error('storno receipt ' + JSON.stringify(rv && rv.b));
  await page.click('.sheet [data-close]'); await page.waitForSelector('.sheet', { state: 'detached' }).catch(() => {});
  // „Персонал“: no money, no receipt (even with the device on), its own line in the report
  const nReceipts = fp.filter((x) => x.u.endsWith('/receipt')).length;
  await page.click('[data-pseg=sell]'); await page.waitForSelector('.pos-tile');
  await page.click('.pos-tile.k-good'); await page.waitForSelector('.pos-bar.on');
  await page.click('[data-pgo=pay]'); await page.waitForSelector('.sheet .pb-l');
  await page.click('.sheet [data-how=staff]'); await page.waitForSelector('.sheet #pp-staff');
  if (await page.inputValue('#pp-staff') !== 'Ани') throw new Error('the operator by default');
  await page.fill('#pp-staff', 'Ива');
  await page.screenshot({ path: `${OUT}/a-pos-staff.png` });
  await page.emulateMedia({ colorScheme: 'dark' }); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/a-pos-staff-dark.png` }); await page.emulateMedia({ colorScheme: 'light' });
  await page.click('.sheet [data-go=pay]'); await page.waitForSelector('.sheet .pos-ok');
  if (!(await page.innerText('.sheet h3')).includes('Персонал') || await page.$('#fp-now')) throw new Error('staff: no receipt');
  await page.waitForTimeout(600);
  if (fp.filter((x) => x.u.endsWith('/receipt')).length !== nReceipts) throw new Error('a receipt was printed for staff');
  const sr = db.prepare("SELECT terminal, cash, card, name FROM pos_sales WHERE terminal = 'staff'").get();
  if (!sr || sr.cash || sr.card || sr.name !== 'Ива') throw new Error('staff row ' + JSON.stringify(sr));
  await page.click('.sheet [data-close]'); await page.waitForSelector('.sheet', { state: 'detached' }).catch(() => {});
  await page.click('[data-pseg=report]'); await page.waitForSelector('.pos-staff');
  await page.screenshot({ path: `${OUT}/a-pos-staff-report.png`, fullPage: true });
  await page.evaluate(() => localStorage.removeItem('xb-fp')); await page.unroute('http://localhost:8001/**');
});
await step('График → „Плати“ → Каса with the hour → paid; Клиенти → „Покупки и каса“', async () => {
  const { zonedMs: zm, zonedParts: zp } = await import('../../studio-platform/slots.js');
  const at = Math.max(Date.now() - 60 * 60e3, zm(zp(Date.now(), 'Europe/Sofia').ymd, '00:00', 'Europe/Sofia') + 60e3);   // today in Sofia, whatever the hour
  db.prepare("INSERT OR IGNORE INTO clients (studio_id, phone, name, created_at) VALUES ('burgas', '+359888777666', 'Стела Тодорова', ?)").run(at);
  db.prepare("INSERT INTO bookings (id, studio_id, start_ms, end_ms, status, phone, name, source, created_at, changed_at) VALUES ('bk-pay', 'burgas', ?, ?, 'booked', '+359888777666', 'Стела Тодорова', 'admin', ?, ?)").run(at, at + 20 * 60e3, at, at);
  db.prepare("INSERT INTO booking_meta (booking_id, studio_id, service, service_name, price) VALUES ('bk-pay', 'burgas', 'ems', 'EMS тренировка', 25)").run();
  await page.evaluate(() => { const d = new Date(); return d; });
  await page.click('[data-tab=today]');
  await page.click('[data-a=refresh]');
  await page.waitForSelector('[data-b=pay]');
  await page.screenshot({ path: `${OUT}/a-today-pay.png` });
  await page.click('[data-b=pay]');
  await page.waitForSelector('.pos-bar.on');
  await page.waitForFunction(() => /Стела/.test(document.getElementById('pos-who').innerText));
  if (!(await page.innerText('.pos-bar')).includes('25')) throw new Error('the hour in the basket');
  await page.screenshot({ path: `${OUT}/a-pos-hour.png` });
  await page.click('[data-pgo=pay]'); await page.waitForSelector('.sheet .pb-l');
  await page.click('.sheet [data-how=card]'); await page.click('.sheet [data-go=pay]');
  await page.waitForSelector('.sheet .pos-ok'); await page.click('.sheet [data-close]');
  await page.waitForSelector('.sheet', { state: 'detached' }).catch(() => {});
  if (!db.prepare("SELECT sale_id FROM pos_paid WHERE booking_id = 'bk-pay'").get()) throw new Error('not paid');
  await page.click('[data-tab=today]');
  await page.waitForSelector('.bk .chip.ok >> text=платено');
  if (await page.isVisible('[data-b=pay]')) throw new Error('still payable');
  await page.click('[data-tab=clients]');
  await page.fill('#c-q', 'Стела'); await page.click('[data-cpos]');
  await page.waitForSelector('#cp-body .pos-tbl');
  if (!(await page.innerText('#cp-body')).includes('EMS тренировка')) throw new Error('purchases');
  await page.screenshot({ path: `${OUT}/a-client-pos.png` });
  await page.emulateMedia({ colorScheme: 'dark' }); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/a-client-pos-dark.png` }); await page.emulateMedia({ colorScheme: 'light' });
  await page.click('.sheet [data-close]');
});
await step('admin color: sky blue by default, chosen per device; the clients\' page keeps the studio\'s red', async () => {
  const brand = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--brand').trim().toLowerCase());
  if (await brand() !== '#1677b8') throw new Error('default ' + await brand());
  await page.click('#a-tint'); await page.waitForSelector('.sheet [data-tint=sage]');
  await page.screenshot({ path: `${OUT}/a-tint.png` });
  await page.click('.sheet [data-tint=sage]');
  if (await brand() !== '#2f7d52') throw new Error('sage');
  await page.click('.sheet [data-close]'); await page.waitForSelector('.sheet', { state: 'detached' }).catch(() => {});
  await page.click('[data-tab=pos]'); await page.waitForSelector('.pos-tile');
  await page.click('.pos-tile.k-good');
  await page.setViewportSize({ width: 1280, height: 800 }); await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/a-pos-desk-side.png` });
  await page.emulateMedia({ colorScheme: 'dark' }); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/a-pos-desk-side-dark.png` }); await page.emulateMedia({ colorScheme: 'light' });
  if (!(await page.isVisible('#pos-side .ps-l'))) throw new Error('the basket beside the tiles');
  await page.click('#pos-side [data-srm="0"]');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('[data-tab=promos]');
  await page.evaluate(() => localStorage.setItem('xb-adm-tint', 'sky'));
  await page.click('#a-out');
  await page.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--brand').trim().toLowerCase() === '#d32f2f');
});
// a fresh tab (no saved token put in by the test): signed in with the code, as at the desk
const freshPage = async () => {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }); p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => errors.push(e.message));
  await p.route('https://aidiet.radilov-k.workers.dev/**', async (route) => {
    const rq = route.request();
    const r = await handleStudioApi(new Request(rq.url(), { method: rq.method(), headers: rq.headers(), body: ['GET', 'HEAD'].includes(rq.method()) ? undefined : rq.postData() }), env, { waitUntil() {} }, { ai: fakeAi });
    const headers = {}; r.headers.forEach((v, k) => { headers[k] = v; });
    await route.fulfill({ status: r.status, headers, body: Buffer.from(await r.arrayBuffer()) });
  });
  await p.goto(PAGE + '?s=burgas');
  await p.waitForSelector('#logo, #onb-logo', { state: 'attached' });
  const el = (await p.isVisible('#onb-logo')) ? '#onb-logo' : '#logo';
  for (let i = 0; i < 7; i++) await p.click(el);
  await p.waitForSelector('.sheet .pin input');
  return p;
};
await step('F5 keeps the admin open (and its tab); „Изход“ then F5 — the client page', async () => {
  const p = await freshPage();
  await p.keyboard.type('12345');
  await p.waitForSelector('#adm .stats');
  await p.click('[data-tab=pos]'); await p.waitForSelector('.pos-shift');
  await p.reload(); await p.waitForSelector('#adm:not(.hidden) .pos-shift');
  if (!(await p.isVisible('[data-tab=pos].on'))) throw new Error('the tab after F5');
  await p.click('#a-out'); await p.waitForSelector('#adm', { state: 'hidden' });
  await p.reload(); await p.waitForTimeout(800);
  if (await p.isVisible('#adm')) throw new Error('signed out, yet the admin after F5');
  await p.close();
});
await step('Персонал: the 4-digit code (Настройки) → only the schedule; F5 keeps it; „Изход“ signs them out', async () => {
  const A = { Authorization: 'Bearer ' + tok };
  await call('POST', 'admin/staff-pin', { studio: 'burgas', pin: '0000' }, A);
  const p2 = await freshPage();
  await p2.click('#p-who'); await p2.waitForSelector('.sheet .pin input[data-i="3"]');
  if (await p2.$('.sheet .pin input[data-i="4"]')) throw new Error('4 boxes');
  await p2.screenshot({ path: `${OUT}/a-staff-login.png` });
  await p2.keyboard.type('0000');
  await p2.waitForSelector('#adm .stats');
  if (await p2.isVisible('#adm .tabs')) throw new Error('the staff see no tabs');
  if (await p2.$('[data-a=close-day]')) throw new Error('no closing the day');
  if (!(await p2.innerText('#adm h2')).includes('персонал')) throw new Error('персонал in the title');
  await p2.screenshot({ path: `${OUT}/a-staff.png` });
  await p2.emulateMedia({ colorScheme: 'dark' }); await p2.waitForTimeout(400); await p2.screenshot({ path: `${OUT}/a-staff-dark.png` }); await p2.emulateMedia({ colorScheme: 'light' });
  await p2.reload(); await p2.waitForSelector('#adm:not(.hidden) .stats');
  if (await p2.isVisible('#adm .tabs')) throw new Error('F5: still the staff');
  await p2.click('#a-out'); await p2.waitForSelector('#adm', { state: 'hidden' });
  if (await p2.evaluate(() => sessionStorage.getItem('st:burgas:admin'))) throw new Error('the staff signed out');
  await p2.close();
});
await step('„Изтрий“: one tap, „Върни“ takes it back, else gone without a word; the admin is still open in a new tab; /admin install card', async () => {
  const A = { Authorization: 'Bearer ' + tok };
  const now = Date.now();
  const add = (id, name, at, status = 'booked') => db.prepare("INSERT INTO bookings (id, studio_id, start_ms, end_ms, status, phone, name, created_at, changed_at) VALUES (?, 'burgas', ?, ?, ?, '+359888112233', ?, ?, ?)").run(id, at, at + 12e5, status, name, now, now);
  db.prepare("DELETE FROM bookings WHERE studio_id = 'burgas'").run();
  // around now, on today's date in the studio (near midnight one of them may fall on the next day: then only the near one)
  add('d1', 'Мария Иванова', now - 60e3); add('d2', 'Петър Димитров', now + 60e3);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const open = async () => {
    const p = await ctx.newPage(); p.setDefaultTimeout(8000); p.on('pageerror', (e) => errors.push(e.message));
    await p.route('https://aidiet.radilov-k.workers.dev/**', async (route) => {
      const rq = route.request();
      const r = await handleStudioApi(new Request(rq.url(), { method: rq.method(), headers: rq.headers(), body: ['GET', 'HEAD'].includes(rq.method()) ? undefined : rq.postData() }), env, { waitUntil() {} }, {});
      const headers = {}; r.headers.forEach((v, k) => { headers[k] = v; });
      await route.fulfill({ status: r.status, headers, body: Buffer.from(await r.arrayBuffer()) });
    });
    await p.goto(PAGE + '?s=burgas&admin');
    return p;
  };
  const p = await open();
  await p.waitForSelector('.sheet .pin input'); await p.keyboard.type('12345');
  await p.waitForSelector('#adm .bk [data-b=delete]');
  await p.screenshot({ path: `${OUT}/a-del-1.png`, fullPage: true });
  const st = (id) => db.prepare('SELECT status FROM bookings WHERE id = ?').get(id).status;
  const box = await p.locator('[data-b=delete][data-id=d1]').boundingBox();
  if (box.width < 44 || box.height < 44) throw new Error('small target');
  await p.click('[data-b=delete][data-id=d1]');
  await p.waitForSelector('.toast button'); if (await p.$('[data-id=d1]')) throw new Error('still in the list');
  await p.screenshot({ path: `${OUT}/a-del-2.png` });
  await p.click('.toast button'); await p.waitForSelector('[data-b=delete][data-id=d1]');
  await p.click('[data-b=delete][data-id=d1]');
  await p.waitForSelector('.bk-gone', { timeout: 9000 });
  if (st('d1') !== 'canceled' || st('d2') !== 'booked') throw new Error(st('d1') + st('d2'));
  await p.emulateMedia({ colorScheme: 'dark' }); await p.waitForTimeout(400); await p.screenshot({ path: `${OUT}/a-del-dark.png` });
  await p.close();
  const p2 = await open();   // opened again: no code
  await p2.waitForSelector('#adm .stats'); if (await p2.$('.sheet .pin')) throw new Error('asked for the code again');
  await p2.click('[data-a=inst]'); await p2.waitForSelector('.sheet a[href="https://burgas.xbody.online/admin"]');
  await p2.screenshot({ path: `${OUT}/a-inst.png` }); await p2.click('.sheet [data-close]');
  await p2.waitForSelector('.sheet', { state: 'detached' });
  await p2.click('#a-out'); await p2.waitForSelector('#adm', { state: 'hidden' }); await p2.close();
  const p3 = await open(); await p3.waitForSelector('.sheet .pin input'); await ctx.close();
});
await step('<studio>.xbody.online/admin (the real address, a local server): its manifest, the address stays; a delete is sent even when the page closes at once', async () => {
  const { createServer } = await import('node:http');
  const { handleStudioSite } = await import('../../studio-platform/index.js');
  const html = readFileSync(join(ROOT, 'studio.html')), siteEnv = { ...env, STUDIO_ROOT_DOMAIN: 'xbody.online' };
  const srv = createServer(async (q, a) => {
    const url = `http://burgas.xbody.online${q.url}`;
    if (q.url.startsWith('/api/') || q.url.startsWith('/admin.webmanifest')) {
      const parts = []; for await (const c of q) parts.push(c);
      const rq = new Request(url, { method: q.method, headers: q.headers, body: ['GET', 'HEAD'].includes(q.method) ? undefined : Buffer.concat(parts) });
      const r = await (q.url.startsWith('/api/') ? handleStudioApi(rq, env, { waitUntil() {} }, {}) : handleStudioSite(rq, siteEnv));
      a.writeHead(r.status, Object.fromEntries(r.headers)); a.end(Buffer.from(await r.arrayBuffer())); return;
    }
    a.writeHead(q.url.endsWith('.js') ? 404 : 200, { 'Content-Type': 'text/html; charset=utf-8' }); a.end(q.url.endsWith('.js') ? '' : html);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const b2 = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-proxy-server', `--host-resolver-rules=MAP burgas.xbody.online 127.0.0.1:${srv.address().port}`] });
  try {
    db.exec("INSERT INTO studios (id, settings, secrets, pin_hash, version, created_at) SELECT 'xbody', settings, secrets, pin_hash, 1, created_at FROM studios WHERE id = 'burgas'");   // the address' alias: burgas → xbody
    const now = Date.now();
    db.prepare("INSERT INTO bookings (id, studio_id, start_ms, end_ms, status, phone, name, created_at, changed_at) VALUES ('d9', 'xbody', ?, ?, 'booked', '+359888112233', 'Ани', ?, ?)").run(now - 6e4, now + 6e5, now, now);
    const c = await b2.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    const p = await c.newPage(); p.setDefaultTimeout(8000); p.on('pageerror', (e) => errors.push(e.message));
    await p.goto('http://burgas.xbody.online/admin');
    await p.waitForSelector('.sheet .pin input'); await p.keyboard.type('12345');
    await p.waitForSelector('[data-b=delete][data-id=d9]');
    if (new URL(p.url()).pathname !== '/admin') throw new Error('address ' + p.url());
    const m = await p.evaluate(async () => (await fetch(document.querySelector('link[rel=manifest]').href)).json());
    if (m.start_url !== '/admin' || !m.name.includes('XBODY')) throw new Error(JSON.stringify(m));
    await p.click('[data-a=inst]'); await p.waitForSelector('.sheet h3'); await p.waitForTimeout(400); await p.screenshot({ path: `${OUT}/a-inst-own.png` });
    await p.click('.sheet [data-close]'); await p.waitForSelector('.sheet', { state: 'detached' });
    await p.click('[data-b=delete][data-id=d9]'); await p.waitForSelector('.toast button');
    await p.close({ runBeforeUnload: false }); await new Promise((r) => setTimeout(r, 800));
    const s = db.prepare("SELECT status FROM bookings WHERE id = 'd9'").get().status;
    if (s !== 'canceled') throw new Error('lost when the page closed: ' + s);
    const p2 = await c.newPage(); await p2.goto('http://burgas.xbody.online/admin');   // the icon opened again: no code
    await p2.waitForSelector('#adm .stats'); if (await p2.$('.sheet .pin')) throw new Error('asked for the code again');
  } finally { await b2.close(); srv.close(); }
});
console.log('page errors:', errors.length ? errors : 'none');
await browser.close();
process.exit(fails ? 1 : 0);
