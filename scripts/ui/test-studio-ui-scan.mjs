// The guest's weigh-in page (studio-scan.html), opened from the tablet's QR: the numbers first (the goal's own, the critical
// ones loud), the zones, every value, a short summary, then the sign-up into the studio that measured. Screenshots 390 px.
//   PLAYWRIGHT_MODULES=/opt/node-tools node scripts/ui/test-studio-ui-scan.mjs
import { mkdirSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const PAGE = pathToFileURL(join(ROOT, 'studio-scan.html')).href;
const { chromium } = createRequire(process.env.PLAYWRIGHT_MODULES ? process.env.PLAYWRIGHT_MODULES + '/' : import.meta.url)('playwright');
const OUT = process.env.UI_SHOTS || join(tmpdir(), 'studio-ui-shots');
mkdirSync(OUT, { recursive: true });

// a woman, 38, 72 kg, "Отслабване": fat high, visceral very high, muscle a little low — as the tablet sends it
const E = (a) => a;
const sample = { v: 1, k: 'ergo-line', t: 1766217600, x: 0, a: 38, h: 166, g: 'fat', m: {
  w: [72.4, 1, ' кг', E([40, 46, 51, 61, 69, 90]), 'B', 0, 2],
  fat: [36.2, 1, ' %', E([10, 16, 21, 31, 35, 50]), 'L', 2, 3, '26,2 кг'],
  visc: [11, 0, '', E([1, 4, 7, 9, 10, 20]), 'L', 2, 3],
  subc: [31.8, 1, ' %', E([8, 14, 18, 27, 34, 45]), 'L', 2, 2],
  muscle: [43.1, 1, ' кг', E([34, 38, 44, 52, 58, 64]), 'M', 1, 0],
  skel: [24.0, 1, ' кг', E([18, 21, 24, 29, 33, 37]), 'M', 1, 1],
  water: [47.1, 1, ' %', E([40, 44, 50, 60, 64, 70]), 'B', 0, 0],
  prot: [15.8, 1, ' %', E([12, 14, 16, 20, 22, 25]), 'M', 1, 0],
  bone: [2.4, 1, ' кг', E([1.6, 1.9, 2.2, 2.8, 3.2, 3.8]), 'M', 1, 1],
  bmi: [26.3, 1, '', E([15, 18.5, 18.5, 24.9, 30, 40]), 'B', 0, 2],
  bmr: [1388, 0, ' kcal', [], 'B', 0, -1],
  page: [44, 0, ' г.', E([20, 30, 36, 40, 46, 60]), 'L', 3, 2],
  score: [63, 0, '', [], 'B', 0, -1] },
  z: [[38.1, 2, 2.1, 1], [37.6, 2, 2.2, 1], [33.0, 3, 20.4, 0], [39.8, 2, 7.1, 1], [39.5, 2, 7.2, 1]] };
const hash = 'z' + deflateRawSync(Buffer.from(JSON.stringify(sample))).toString('base64url');

const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM } : {});
let fails = 0;
const ok = (c, m) => { console.log((c ? '✓ ' : '✗ ') + m); if (!c) fails++; };
for (const scheme of ['light', 'dark']) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: scheme });
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  await page.route('**/api/s/by-xems**', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' },
    body: JSON.stringify({ id: 'ergoline', name: 'Ergoline', color: '#1677b8', logo: 0, nutrition: true, services: [] }) }));
  await page.goto(PAGE + '#' + hash);
  await page.waitForSelector('.focus');
  const labs = await page.$$eval('.focus .lab', (l) => l.map((x) => x.textContent));
  ok(labs[0] === 'Телесни мазнини' && labs[1] === 'Висцерални мазнини', `${scheme}: целта „Отслабване“ води с мазнините (${labs.join(', ')})`);
  ok(await page.locator('.focus.crit').count() >= 2, `${scheme}: критичните са подчертани`);
  await page.waitForTimeout(1700);
  ok(/Създай безплатен профил/.test(await page.textContent('#cta')) && /кг мазнини/.test(await page.textContent('#cta p')), `${scheme}: бутонът е по целта`);
  const href = await page.getAttribute('#go', 'href');
  ok(href.startsWith('studio.html?s=ergoline&g=z'), `${scheme}: бутонът води към регистрация в студиото с данните`);
  ok(/До нормата: около \d/.test(await page.textContent('.sum')), `${scheme}: обобщението казва колко до нормата`);
  await page.screenshot({ path: join(OUT, `s1-scan-${scheme}.png`) });
  for (let y = 0; y < 6000; y += 500) { await page.mouse.wheel(0, 500); await page.waitForTimeout(120); }
  await page.waitForTimeout(1300);
  await page.screenshot({ path: join(OUT, `s2-scan-full-${scheme}.png`), fullPage: true });
  ok(!errs.length, `${scheme}: без грешки ${errs.join(' ')}`);
  await page.goto('about:blank'); await page.goto(PAGE + '#zbroken'); await page.waitForSelector('.empty');
  ok(true, `${scheme}: повредена връзка → кратко съобщение`);
  await page.close();
}
await browser.close();
console.log(fails ? `❌ ${fails}` : '✅ Резултатите от кантара: всичко мина');
process.exit(fails ? 1 : 0);
