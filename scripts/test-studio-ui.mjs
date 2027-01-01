#!/usr/bin/env node
/**
 * The studio page (studio.html) in a real browser against the real API code (SQLite instead of D1, no Google/Stripe):
 * the web flow (client + admin) and the phone-app flow (a fake Capacitor: picker, reminders, notice, delete data).
 * This is the gate before any change to studio.html goes live — the store app loads that page.
 *
 *   npm i --no-save playwright && npx playwright install chromium     (once)
 *   node scripts/test-studio-ui.mjs
 * Locally with a browser already installed: PLAYWRIGHT_MODULES=<folder with node_modules/playwright> PLAYWRIGHT_CHROMIUM=<chrome>
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

let failed = 0;
// cards: calendars + cards and packages; looks: a service drawn as its brochure; activity: Health Connect (Android) and Apple Health (iPhone — the same background plan)
const SETS = ['test-studio-ui-web.mjs', 'test-studio-ui-guest.mjs', 'test-studio-ui-menu.mjs', 'test-studio-ui-food.mjs', 'test-studio-ui-food.mjs:only', 'test-studio-ui-named.mjs', 'test-studio-ui-admin.mjs', 'test-studio-ui-app.mjs', 'test-studio-ui-cards.mjs', 'test-studio-ui-looks.mjs', 'test-studio-ui-activity.mjs', 'test-studio-ui-activity.mjs:ios'];
for (const set of SETS) {
  const [name, plat] = set.split(':');
  console.log(`\n── ${set}`);
  const r = spawnSync(process.execPath, [fileURLToPath(new URL(`./ui/${name}`, import.meta.url))], { stdio: 'inherit', env: plat ? { ...process.env, ...(plat === 'only' ? { MENU_MODE: plat } : { STUDIO_ACT_PLATFORM: plat }) } : process.env });
  if (r.status !== 0) failed++;
}
console.log(failed ? `\n❌ ${failed} от ${SETS.length} набора паднаха` : '\n✅ Страницата за студиа: всички проверки в браузър минаха');
process.exit(failed ? 1 : 0);
