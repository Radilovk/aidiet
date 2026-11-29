#!/usr/bin/env node
/**
 * Функциите на Nutriin като потребител — изцяло локално (npm run beta:features).
 * Сценарии: публичните страници → нов клиент (затваря приложението / чака на страницата) → писмо и
 * парола → вход → план, чат, снимка на храна, устройства/крачкомер, известия, профил, вход на друго
 * устройство, забравена парола, изтриване на профила; накрая — обхождане на всеки бутон във всеки таб.
 * AI е заместен (scripts/beta/local-stack.mjs → enableFakeAI) след генерирането на плана.
 * Отчет: beta-report/features.md (+ снимки в beta-report/features/).
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startStack } from './local-stack.mjs';
import { openBrowser, newPhone } from './driver.mjs';
import { fillQuestionnaire } from './questionnaire.mjs';
import { PERSONAS } from './personas.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'beta-report');
const SHOTS = path.join(OUT, 'features');
const PASS = 'beta-pass-123';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const sections = [];
let cur = null;
function section(name) { cur = { name, steps: [], log: [] }; sections.push(cur); return cur.log; }
function step(name, ok, note = '') { cur.steps.push({ name, ok: !!ok, note: String(note || '').replace(/\s+/g, ' ').slice(0, 220) }); }
async function shot(page, name) { try { await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } catch (_) {} }
const persona = (key, email) => { const p = PERSONAS.find((x) => x.key === key); return { ...p, answers: { ...p.answers, email } }; };

async function openLogin(page, stack) {
  await page.goto(stack.base + '/index.html?stay=1&login=1');
  await page.waitForFunction(() => typeof window.indexOpenLoginModal === 'function', null, { timeout: 20000 });
  await page.waitForTimeout(1200);
  await page.evaluate(() => window.indexOpenLoginModal());
}
async function login(page, stack, email, password) {
  await openLogin(page, stack);
  await page.fill('#loginEmailInput', email);
  await page.fill('#loginPasswordInput', password);
  await page.click('#loginPasswordBtn');
  await page.waitForURL(/tab=plan|plan\.html/, { timeout: 25000 }).catch(() => {});
  await stack.idle(); await page.waitForTimeout(3000);
  return /tab=plan|plan\.html/.test(page.url());
}
async function welcome(page) {
  for (const f of page.frames()) {
    const b = f.locator('button:has-text("Да започваме")');
    if (await b.count().catch(() => 0)) { await b.first().click().catch(() => {}); await page.waitForTimeout(800); return true; }
  }
  return false;
}
const planFrame = (page) => page.frames().find((f) => /plan\.html\?embedded/.test(f.url()));
async function tabFrame(page, tab, re) {
  await page.click(`.bottom-nav-item[data-tab-target="${tab}"]`).catch(() => {});
  await page.waitForTimeout(2500);
  let best = null; let n = 0;
  for (const f of page.frames().filter((fr) => re.test(fr.url()))) {
    const t = await f.evaluate(() => document.body.innerText.trim().length).catch(() => 0);
    if (t > n) { n = t; best = f; }
  }
  return best;
}
const jsErrors = (log, from = 0) => log.slice(from).filter((l) => l.kind === 'js');

/** Нов клиент от въпросника до плана в KV. */
async function questionnaire(page, stack, p) {
  await page.goto(stack.base + '/questionnaire2.html'); await page.waitForTimeout(1200);
  const q = await fillQuestionnaire(page, p);
  step('Въпросник до край', q.done, q.done ? `${q.trail.length} въпроса, после: ${new URL(page.url()).pathname}` : `спря на ${q.stuck?.id || '?'}`);
  if (!q.done) return null;
  await stack.idle(); await page.waitForTimeout(1500);
  // Въпросникът пита ли за парола някъде? (Не бива да е задънено: профил трябва да има после.)
  step('Въпросникът не пита за парола (профилът идва после)', !q.trail.some((t) => /pass/i.test(t.id)), '');
  const ids = JSON.parse((await stack.kv.get('clients_list')) || '[]');
  for (const id of ids) {
    const c = await stack.kv.get(`client:${id}`, 'json');
    if (c && (c.answers?.email || '').toLowerCase() === p.answers.email) return { id, c };
  }
  return null;
}

async function main() {
  await mkdir(SHOTS, { recursive: true });
  const stack = await startStack();
  const browser = await openBrowser();

  // ── 1. Публичните страници ────────────────────────────────────────────────
  {
    const log = section('Публични страници (без вход)');
    const ctx = await newPhone(browser, stack, { log });
    const page = await ctx.newPage();
    for (const [file, must] of [['index.html', /въпросник|Започни|план/i], ['features.html', /функции/i], ['help.html', /въпрос/i],
      ['protocol-landing.html', /протокол/i], ['privacy-policy.html', /поверителност/i], ['terms.html', /услови/i], ['delete-account.html', /изтри/i]]) {
      const before = log.length;
      const resp = await page.goto(stack.base + '/' + file).catch(() => null);
      await page.waitForTimeout(1500);
      const text = await page.evaluate(() => document.body.innerText).catch(() => '');
      const errs = jsErrors(log, before);
      step(file, resp?.ok() && must.test(text) && !errs.length, `${text.length} знака${errs.length ? '; JS: ' + errs[0].msg : ''}`);
    }
    // Лендинг → въпросник: има ли път от началната страница до въпросника?
    await page.goto(stack.base + '/index.html'); await page.waitForTimeout(1500);
    const cta = await page.$$eval('a[href*="questionnaire"], button', (els) => els.filter((e) => /questionnaire|Започни|въпросник/i.test(e.getAttribute('href') || e.textContent || '') && e.offsetParent).length).catch(() => 0);
    step('Начална страница → въпросник (видим бутон/връзка)', cta > 0, `${cta}`);
    await shot(page, '01-landing');
    await ctx.close();
  }

  // ── 2. Нов клиент, затваря приложението преди одобрението ────────────────
  const EMAIL = 'nov.klient@example.test';
  let client = null;
  {
    const log = section('Нов клиент: затваря приложението, получава писмо');
    const ctx = await newPhone(browser, stack, { log });
    const page = await ctx.newPage();
    client = await questionnaire(page, stack, persona('elena_vegetarian', EMAIL));
    step('Планът е записан', !!client?.c?.plan, client?.c?.planStatus || 'няма');
    if (client) {
      await page.goto('about:blank');
      const act = await stack.admin('/api/admin/activate-client-plan', { clientId: client.id });
      step('Активиране', act.data?.success, act.data?.emailError || '');
      await stack.idle();
      const mail = stack.mailTo(EMAIL).at(-1);
      const link = stack.linksIn(mail).find((u) => u.includes('/__beta/reset'));
      step('Писмо „планът е готов“ с „Избери парола“', !!link, mail?.subject || 'няма писмо');
      if (link) {
        const rp = await ctx.newPage(); await rp.goto(link); await rp.fill('#newPassword', PASS); await rp.click('#resetSave');
        step('Парола от писмото', /сменена/.test(await rp.textContent('#resetResult').catch(() => '')));
        await rp.close();
      }
      step('Вход с имейл и парола', await login(page, stack, EMAIL, PASS), page.url().replace(stack.base, ''));
      step('Посрещане', await welcome(page));
      await shot(page, '02-first-plan');
    }
    await ctx.close();
  }

  // ── 3. Нов клиент, който чака на страницата до одобрението ───────────────
  {
    const log = section('Нов клиент: чака на страницата и си създава парола там');
    const email = 'chaka@example.test';
    const ctx = await newPhone(browser, stack, { log });
    const page = await ctx.newPage();
    const c = await questionnaire(page, stack, persona('georgi_athlete', email));
    if (c) {
      if (!/plan-pending/.test(page.url())) { await page.goto(stack.base + '/plan-pending.html'); await page.waitForTimeout(1500); }
      const act = await stack.admin('/api/admin/activate-client-plan', { clientId: c.id });
      step('Активиране', act.data?.success);
      await stack.idle();
      await page.evaluate(() => { try { checkPlanStatus(); } catch (_) {} });
      await page.waitForSelector('#ppSetupPassword, #ppGoToPlanBtn', { timeout: 30000 }).catch(() => {});
      const hasForm = !!(await page.$('#ppSetupPassword'));
      step('Страницата показва „Създай парола“', hasForm);
      await shot(page, '03-pending-ready');
      if (hasForm) {
        await page.fill('#ppSetupPassword', PASS);
        await page.click('#ppSetupBtn');
        await page.waitForTimeout(3000);
        const err = await page.$eval('#ppSetupError', (e) => e.innerText.trim()).catch(() => '');
        step('Паролата от страницата става (без „вече има профил“)', !err && /tab=plan|plan\.html/.test(page.url()), err || page.url().replace(stack.base, ''));
        await shot(page, '03-pending-after-password');
        step('Вход с тази парола (друго устройство)', await (async () => {
          const c2 = await newPhone(browser, stack, { log }); const p2 = await c2.newPage();
          const ok = await login(p2, stack, email, PASS); await c2.close(); return ok;
        })());
      }
    }
    await ctx.close();
  }

  // ── 4. Функциите след вход ────────────────────────────────────────────────
  if (client) {
    stack.enableFakeAI();
    const log = section('Функции след вход');
    const ctx = await newPhone(browser, stack, { log });
    await ctx.grantPermissions(['camera', 'notifications', 'geolocation'], { origin: stack.base }).catch(() => {});
    const page = await ctx.newPage();
    step('Вход', await login(page, stack, EMAIL, PASS));
    await welcome(page);
    let pf = planFrame(page);
    await pf?.waitForSelector('.meal-card', { timeout: 15000 }).catch(() => {});
    step('План: карти на храненията', (await pf?.$$eval('.meal-card', (e) => e.length).catch(() => 0)) > 0);

    // Отметка „изядох“ на хранене.
    {
      const before = log.length;
      const done = await pf.$('.meal-check-btn');
      if (done) { await done.click().catch(() => {}); await page.waitForTimeout(800); }
      step('Отметка на хранене', !!done && !jsErrors(log, before).length, done ? '' : 'не намерих бутон за отметка');
    }

    // Чат с асистента.
    {
      const before = log.length; const callsBefore = stack.fakeAI.calls.length;
      await pf.evaluate(() => openChat());
      await page.waitForTimeout(1500);
      let chat = null;
      for (const f of page.frames()) if (await f.$('#chatInput').then((e) => e && e.isVisible()).catch(() => false)) { chat = f; break; }
      const locked = await page.evaluate(() => !!document.querySelector('.access-lock, .np-access-lock, [data-access-lock]')).catch(() => false)
        || !!(await pf.$('.access-lock, .np-access-lock').catch(() => null));
      step('Чат се отваря', !!chat, chat ? '' : (locked ? 'заключен (достъп)' : 'няма поле за писане'));
      await shot(page, '04-chat');
      if (chat) {
        await chat.fill('#chatInput', 'Мога ли да хапна банан следобед?');
        await chat.press('#chatInput', 'Enter');
        await stack.idle();
        await chat.waitForFunction(() => /тестов отговор[^]*плана/i.test(document.getElementById('chatMessages')?.innerText || ''), null, { timeout: 20000 }).catch(() => {});
        const msgs = await chat.$$eval('#chatMessages > *', (els) => els.map((e) => e.innerText.trim()).filter(Boolean)).catch(() => []);
        const reply = msgs.find((m) => /тестов отговор/i.test(m));
        const ctxMs = await chat.evaluate(async () => { const t = Date.now(); await Promise.race([window.NutriPlanChatContextReady, new Promise((r) => setTimeout(r, 3500))]); return window.NutriPlanChatContext ? Date.now() - t : -1; }).catch(() => -1);
        step('Чат: контекстът на плана е зареден в браузъра', ctxMs >= 0, ctxMs < 0 ? 'NutriPlanChatContext липсва (всяко съобщение чака 3 сек)' : '');
        step('Чат: отговор на асистента', !!reply, reply ? '' : `AI извиквания: ${stack.fakeAI.calls.length - callsBefore}; последно: ${(msgs.at(-1) || '').slice(0, 140)}`);
        await shot(page, '05-chat-reply');
        await chat.evaluate(() => { try { closeChatWindow(); } catch (_) {} try { window.parent.postMessage({ type: 'NUTRIPLAN_CLOSE_CHAT' }, '*'); } catch (_) {} });
      }
      step('Чат без JS грешки', !jsErrors(log, before).length, jsErrors(log, before)[0]?.msg || '');
    }

    // Снимка на храна.
    pf = planFrame(page);
    {
      const before = log.length; const callsBefore = stack.fakeAI.calls.length;
      await pf.evaluate(() => { try { openFoodAnalysis(); } catch (e) { console.error('openFoodAnalysis', e.message); } });
      await page.waitForTimeout(1000);
      await shot(page, '06-food-open');
      const png = await page.screenshot({ type: 'jpeg', quality: 60 });
      const input = await pf.$('#foodImageInput');
      if (input) await input.setInputFiles({ name: 'food.jpg', mimeType: 'image/jpeg', buffer: png });
      await stack.idle(); await page.waitForTimeout(5000);
      const text = await pf.evaluate(() => (document.getElementById('foodAnalysisOverlay') || document.body).innerText).catch(() => '');
      step('Снимка на храна: разпознава и показва калории', /Пилешко|404/.test(text), /Пилешко|404/.test(text) ? '' : `AI извиквания: ${stack.fakeAI.calls.length - callsBefore}; екран: ${text.slice(0, 160)}`);
      step('Снимка без JS грешки', !jsErrors(log, before).length, jsErrors(log, before)[0]?.msg || '');
      await shot(page, '07-food-result');
      await pf.evaluate(() => { try { closeFoodAnalysis(); } catch (_) {} });
    }

    // Профил: устройства, крачкомер, известия.
    {
      const before = log.length;
      const prof = await tabFrame(page, 'profile', /profile/);
      step('Профил се отваря', !!prof);
      if (prof) {
        await prof.evaluate(() => document.getElementById('devicesSection')?.scrollIntoView());
        const head = await prof.$('#devicesSection summary, #devicesSection [onclick], #devicesChevron');
        if (head) { await head.click().catch(() => {}); await page.waitForTimeout(800); }
        const devText = await prof.$eval('#devicesSection', (e) => e.innerText).catch(() => '');
        step('Устройства: секцията се отваря', devText.length > 40, devText.slice(0, 140));
        await shot(page, '08-devices');
        const btns = await prof.$$eval('#devicesSection button', (bs) => bs.filter((b) => b.offsetParent).map((b) => b.innerText.trim()).filter(Boolean));
        step('Устройства: бутони за свързване', btns.length > 0, btns.join(' | ').slice(0, 200));
        // Снимка от екрана на часовник/приложение (импорт).
        const ph = await prof.$('#devicesPhoto');
        if (ph) {
          const img = await page.screenshot({ type: 'jpeg', quality: 50 });
          await ph.setInputFiles({ name: 'watch.jpg', mimeType: 'image/jpeg', buffer: img }).catch(() => {});
          await stack.idle(); await page.waitForTimeout(3000);
          const st = await prof.$eval('#devicesStatus', (e) => e.innerText.trim()).catch(() => '');
          step('Устройства: снимка от екрана се приема', !jsErrors(log, before).length, st.slice(0, 160));
        }
      }
      step('Профил без JS грешки', !jsErrors(log, before).length, jsErrors(log, before)[0]?.msg || '');
    }
    {
      // Известия (уеб): бутонът и разрешението.
      const before = log.length;
      const r = await page.evaluate(async () => {
        const b = document.getElementById('enableNotificationsBtn');
        return { has: !!b, perm: typeof Notification !== 'undefined' ? Notification.permission : 'n/a' };
      });
      // Разрешението се иска с банер след ~20 ч ползване (plan.html → showNotificationBanner); тук — само че има път.
      step('Известия: има бутон/банер за разрешение', r.has, `разрешение в теста: ${r.perm}`);
      step('Известия без JS грешки', !jsErrors(log, before).length);
    }
    // Крачкомер (уеб — без датчик): модулът зарежда и не чупи.
    {
      const r = await (planFrame(page) || page.mainFrame()).evaluate(() => ({
        tracker: typeof window.NutriPlanActivity !== 'undefined' || typeof window.ActivityTracker !== 'undefined' || typeof window.NutriPlanActivityTracker !== 'undefined',
        health: typeof window.NutriPlanHealthSync !== 'undefined' || typeof window.HealthSync !== 'undefined',
      })).catch(() => ({}));
      step('Крачкомер/здравни данни: модулите са заредени', r.tracker || r.health, JSON.stringify(r));
    }
    // Отделните страници на приложението след вход.
    for (const [file, must] of [['plan-book.html', /ден|закуска|план/i], ['food-picker.html', /храни|избер/i], ['quick-answer.html', /./], ['guidelines.html', /насок|вода|сън/i], ['game-analytics.html', /напредък|ден/i], ['help.html', /въпрос/i]]) {
      const pg = await ctx.newPage(); const before = log.length;
      const resp = await pg.goto(stack.base + '/' + file).catch(() => null);
      await pg.waitForTimeout(2500);
      const text = await pg.evaluate(() => document.body.innerText).catch(() => '');
      const errs = jsErrors(log, before);
      step(`Страница ${file} (с вход)`, resp?.ok() && must.test(text) && !errs.length, `${text.length} знака${errs.length ? '; JS: ' + errs[0].msg : ''}${/вход|влез/i.test(text.slice(0, 300)) ? '; иска вход' : ''}`);
      if (file === 'plan-book.html') await shot(pg, '09-plan-book');
      await pg.close();
    }
    await ctx.close();

    // ── 4б. Планът още чака одобрение, клиентът опитва да влезе ────────────
    {
      const logP = section('Планът чака одобрение — клиентът опитва да влезе');
      const em = 'chaka.odobrenie@example.test';
      const cP = await newPhone(browser, stack, { log: logP }); const pP = await cP.newPage();
      stack.disableFakeAI();
      const cl = await questionnaire(pP, stack, persona('anna_menopause', em));
      stack.enableFakeAI();
      step('Планът чака (рисков профил → нутриционист)', cl?.c?.planStatus === 'pending', cl?.c?.planStatus);
      const c2 = await newPhone(browser, stack, { log: logP }); const p2 = await c2.newPage();
      await openLogin(p2, stack); await p2.fill('#loginEmailInput', em); await p2.click('#loginForgotBtn'); await stack.idle(); await p2.waitForTimeout(1200);
      const lk = stack.linksIn(stack.mailTo(em).at(-1)).find((u) => u.includes('/__beta/reset'));
      step('„Забравена парола“ преди одобрението → писмо', !!lk, `${stack.mailTo(em).length} писма`);
      if (lk) {
        const rp = await c2.newPage(); await rp.goto(lk); await rp.fill('#newPassword', PASS); await rp.click('#resetSave'); await rp.close();
        const ok = await login(p2, stack, em, PASS);
        await p2.waitForTimeout(1500);
        const where = p2.url().replace(stack.base, '');
        const txt = await p2.evaluate(() => document.body.innerText.slice(0, 2000)).catch(() => '');
        const frameTxt = (await Promise.all(p2.frames().map((f) => f.evaluate(() => document.body.innerText.slice(0, 1500)).catch(() => '')))).join(' ');
        step('Вход преди одобрението: ясно, че планът чака', /чака|проверка|одобр|преглед/i.test(txt + frameTxt), `${ok ? 'вход' : 'без вход'} → ${where}`);
        await shot(p2, '10-pending-login');
      }
      await cP.close(); await c2.close();
    }

    // ── 5. Друго устройство, забравена парола ──────────────────────────────
    {
      const log2 = section('Друго устройство и забравена парола');
      const c2 = await newPhone(browser, stack, { log: log2 }); const p2 = await c2.newPage();
      step('Вход на ново устройство → планът е там', await login(p2, stack, EMAIL, PASS) && await (async () => {
        await welcome(p2); const f = planFrame(p2); await f?.waitForSelector('.meal-card', { timeout: 15000 }).catch(() => {});
        return (await f?.$$eval('.meal-card', (e) => e.length).catch(() => 0)) > 0;
      })());
      await c2.close();
      const c3 = await newPhone(browser, stack, { log: log2 }); const p3 = await c3.newPage();
      const mailsBefore = stack.mailTo(EMAIL).length;
      await openLogin(p3, stack);
      await p3.fill('#loginEmailInput', EMAIL);
      await p3.click('#loginForgotBtn'); await stack.idle(); await p3.waitForTimeout(1500);
      const ok = await p3.$eval('#loginModalSuccess', (e) => e.innerText.trim()).catch(() => '');
      const link = stack.linksIn(stack.mailTo(EMAIL).at(-1)).find((u) => u.includes('/__beta/reset'));
      step('Забравена парола: писмо с връзка', stack.mailTo(EMAIL).length > mailsBefore && !!link, ok);
      // Клиент с план, но без профил: „Забравена парола“ създава профила.
      const orphan = 'bez.profil@example.test';
      await stack.kv.put('client:orphan_1', JSON.stringify({ id: 'orphan_1', answers: { ...client.c.answers, email: orphan, name: 'Без Профил' }, plan: client.c.plan, planStatus: 'activated', planActivatedAt: new Date().toISOString() }));
      const list = JSON.parse((await stack.kv.get('clients_list')) || '[]'); list.push('orphan_1'); await stack.kv.put('clients_list', JSON.stringify(list));
      await p3.fill('#loginEmailInput', orphan);
      await p3.click('#loginForgotBtn'); await stack.idle(); await p3.waitForTimeout(1500);
      const link2 = stack.linksIn(stack.mailTo(orphan).at(-1)).find((u) => u.includes('/__beta/reset'));
      step('Забравена парола за клиент без профил → профил и писмо', !!link2 && stack.accounts.has(orphan), `${stack.mailTo(orphan).length} писма`);
      // Админ бутонът „Връзка за парола“.
      const adm = await stack.admin('/api/admin/client-password-link', { clientId: 'orphan_1' });
      step('Админ „Връзка за парола“', adm.data?.success && adm.data?.link && adm.data?.emailSent, JSON.stringify({ created: adm.data?.accountCreated, sent: adm.data?.emailSent, err: adm.data?.error || adm.data?.emailError }));
      await c3.close();
    }

    // ── 6. Обхождане: всеки видим бутон във всеки таб ──────────────────────
    {
      const log3 = section('Обхождане на бутоните по табовете');
      const c4 = await newPhone(browser, stack, { log: log3 });
      await c4.grantPermissions(['camera', 'notifications']).catch(() => {});
      const p4 = await c4.newPage();
      p4.on('dialog', (d) => d.dismiss().catch(() => {}));
      await login(p4, stack, EMAIL, PASS); await welcome(p4);
      const SKIP = /изтрий|изход|излез|delete|logout|sign ?out|плащ|купи|абонамент|stripe/i;
      for (const [tab, re] of [['plan', /plan\.html\?embedded/], ['guidelines', /guidelines/], ['analytics', /game-analytics/], ['profile', /profile/]]) {
        await p4.goto(`${stack.base}/index.html?app=1&tab=${tab}`); await p4.waitForTimeout(3500); await welcome(p4);
        const f = await tabFrame(p4, tab, re);
        if (!f) { step(`Таб ${tab}`, false, 'не се отвори'); continue; }
        const n = await f.evaluate(() => {
          let i = 0;
          for (const e of document.querySelectorAll('button, [onclick], summary, [role="button"]')) {
            const r = e.getBoundingClientRect();
            if (!e.offsetParent || r.width < 4 || r.height < 4 || e.disabled) continue;
            e.setAttribute('data-beta-id', String(i++));
          }
          return i;
        }).catch(() => 0);
        const broken = [];
        let clicked = 0;
        for (let i = 0; i < Math.min(n, 70); i++) {
          const el = await f.$(`[data-beta-id="${i}"]`).catch(() => null);
          if (!el) continue;
          const label = ((await el.innerText().catch(() => '')) || (await el.getAttribute('aria-label').catch(() => '')) || '').trim().replace(/\s+/g, ' ').slice(0, 40);
          if (SKIP.test(label)) continue;
          if (!(await el.isVisible().catch(() => false))) continue;
          const before = log3.length;
          await el.click({ timeout: 2000 }).catch(() => {});
          clicked++;
          await p4.waitForTimeout(450);
          const errs = log3.slice(before).filter((l) => l.kind === 'js' || (l.kind === 'api' && l.status >= 500));
          if (errs.length) broken.push(`„${label || '#' + i}“: ${errs[0].msg || errs[0].status + ' ' + errs[0].path}`);
          // Затваря отвореното и връща таба, ако е избягал.
          await f.evaluate(() => { try { window.NutriPlanHandleBack && window.NutriPlanHandleBack(); } catch (_) {} document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); }).catch(() => {});
          if (!re.test(f.url()) || f.isDetached()) break;
        }
        step(`Таб „${tab}“: ${clicked} бутона`, !broken.length, broken.slice(0, 5).join(' · '));
      }
      await c4.close();
    }

    // ── 7. Изтриване на профила (последно) ─────────────────────────────────
    {
      const log4 = section('Изтриване на профила');
      const c5 = await newPhone(browser, stack, { log: log4 }); const p5 = await c5.newPage();
      p5.on('dialog', (d) => d.accept().catch(() => {}));
      await login(p5, stack, EMAIL, PASS);
      const prof = await tabFrame(p5, 'profile', /profile/);
      const r = prof ? await prof.evaluate(async () => { try { await window.NutriPlanDeleteAccount(); return 'ok'; } catch (e) { return 'грешка: ' + e.message; } }).catch((e) => 'страницата се смени: ' + e.message.slice(0, 60)) : 'няма профил';
      await stack.idle(); await p5.waitForTimeout(1500);
      step('Изтриване от Профил (NutriPlanDeleteAccount)', !stack.accounts.has(EMAIL), r);
      step('След изтриване входът е отказан', !(await login(p5, stack, EMAIL, PASS)) && !stack.accounts.has(EMAIL), stack.accounts.has(EMAIL) ? 'профилът във Firebase остана' : '');
      await c5.close();
    }
  }

  await browser.close();
  const lines = ['# Функциите на Nutriin — отчет', '', `Дата: ${new Date().toISOString().slice(0, 16).replace('T', ' ')} · телефон Pixel 7 · локален стек, AI заместен`, ''];
  for (const s of sections) {
    const ok = s.steps.filter((x) => x.ok).length;
    lines.push(`## ${s.name} — ${ok}/${s.steps.length}`, '');
    for (const x of s.steps) lines.push(`- ${x.ok ? '✅' : '❌'} ${x.name}${x.note ? ` — ${x.note}` : ''}`);
    const js = [...new Set(s.log.filter((l) => l.kind === 'js' || l.kind === 'console').map((l) => `${l.page}: ${String(l.msg).split('\n')[0]}`))];
    const api = [...new Set(s.log.filter((l) => l.kind === 'api').map((l) => `${l.status} ${l.path}`))];
    if (js.length) lines.push('', '**JS грешки:**', ...js.slice(0, 15).map((x) => `- ${x}`));
    if (api.length) lines.push('', '**Отказани заявки:**', ...api.slice(0, 15).map((x) => `- ${x}`));
    lines.push('');
  }
  lines.push('## Външни заявки от сървъра (спрени)', '', ...[...new Set(stack.blocked)].slice(0, 30).map((u) => `- ${u}`), '');
  const md = lines.join('\n');
  await writeFile(path.join(OUT, 'features.md'), md);
  await stack.close();
  console.log(md);
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
