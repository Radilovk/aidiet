/* The Google Play pictures from the real page (studio.html) against the real API in memory — a made-up "Demo Studio".
   Writes studio-app/play/: icon.png 512, feature.png 1024×500, shot-1…5.png 1080×2160 (Play: at most 2:1).
     PLAYWRIGHT_MODULES=/opt/node-tools PLAYWRIGHT_CHROMIUM=/opt/pw-browsers/chromium node studio-app/scripts/play-pictures.mjs */
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const ROOT = fileURLToPath(new URL('../../', import.meta.url)), OUT = join(ROOT, 'studio-app/play/');
// the phone, the studio and the API of the UI test, up to its first step — one harness to keep true
const T = join(ROOT, 'scripts/ui/test-studio-ui-activity.mjs'), tmp = join(ROOT, 'scripts/ui/.play-pictures.mjs');
let src = readFileSync(T, 'utf8');
src = src.slice(0, src.indexOf('await page.goto(PAGE);'))
  .replaceAll('XBODY Фит', 'Demo Studio').replace("const day = [['00:00', '23:30']];", "const day = [['08:00', '20:00']];").replace('timezone: DAY_TZ', "timezone: 'Europe/Sofia'")
  .replace('viewport: { width: 390, height: 844 }, deviceScaleFactor: 2', "viewport: { width: 390, height: 780 }, deviceScaleFactor: 1080 / 390, timezoneId: 'Europe/Sofia'");
src += `
const snap = async (n) => { await page.waitForTimeout(700); await page.screenshot({ path: ${JSON.stringify(OUT)} + 'shot-' + n + '.png' }); };
await page.goto(PAGE);
await page.waitForSelector('#onb:not(.hidden)');
await page.fill('#onb-name', 'Мария Иванова'); await page.fill('#onb-phone', '0888 123 456'); await page.fill('#onb-email', 'maria@example.com'); await page.check('#onb-terms'); await page.click('#onb-go');
await page.waitForSelector('#onb', { state: 'hidden' });
await page.waitForSelector('#cal-card.folded #cal-open, #cal-card:not(.folded) .day.has');
if (await page.locator('#cal-card.folded').count()) await page.click('#cal-open');
await page.locator('.day.has').nth(2).click();
await page.locator('[data-slot]').nth(3).click();
await snap('1-calendar');
await page.click('#bar-go');
await snap('2-book');
await page.click('[data-go=book]');
await page.waitForSelector('.pmodal [data-oa=yes]');
await snap('3-connect');
await page.click('.pmodal [data-oa=yes]');
await page.waitForSelector('.pmodal', { state: 'detached' });
await page.waitForTimeout(4500);
if (await page.locator('.sheet [data-close]').count()) await page.locator('.sheet [data-close]').first().click();
await page.click('[data-tab=profile]');
await snap('4-profile');
await page.click('.sheet [data-go=act]');
await snap('5-biometric');
if (errors.length) console.log(errors);
await browser.close(); server.close(); process.exit(0);
`;
writeFileSync(tmp, src);
const r = spawnSync(process.execPath, [tmp], { stdio: 'inherit' });
rmSync(tmp);
if (r.status) process.exit(r.status);

const { chromium } = createRequire((process.env.PLAYWRIGHT_MODULES || ROOT) + '/')('playwright');
const b = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined });
const svg = readFileSync(join(ROOT, 'studio-app/brand/xbody-logo.svg'), 'utf8').replace(/<!--[\s\S]*?-->\s*/, '').replace('<svg ', '<svg width="100%" height="100%" ');
const pic = async (file, w, h, html) => { const p = await b.newPage({ viewport: { width: w, height: h } }); await p.setContent(html); await p.waitForTimeout(300); await p.screenshot({ path: OUT + file }); await p.close(); };
await pic('icon.png', 512, 512, `<body style="margin:0;background:#f20019"><div style="position:absolute;inset:48px">${svg}</div>`);
const shot = readFileSync(OUT + 'shot-1-calendar.png').toString('base64');
await pic('feature.png', 1024, 500, `<body style="margin:0;background:linear-gradient(120deg,#c50016,#f20019 60%,#ff4152);font-family:Inter,'Noto Sans','DejaVu Sans',sans-serif;color:#fff;overflow:hidden">
  <div style="position:absolute;left:72px;top:150px;width:520px"><div style="font-size:72px;font-weight:800;letter-spacing:-2px">XB-Studio</div><div style="font-size:32px;line-height:1.3;margin-top:14px">Вашият час и напомнянето.<br>В телефона Ви.</div></div>
  <img src="data:image/png;base64,${shot}" style="position:absolute;right:84px;top:56px;width:290px;border-radius:30px;box-shadow:0 24px 60px rgba(0,0,0,.4);border:8px solid #1c1c1e">`);
await b.close();
