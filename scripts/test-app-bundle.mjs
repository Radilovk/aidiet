#!/usr/bin/env node
/** Обновяването отвътре на iPhone (app-bundle.js): избор на пакет по версия на приложението, спиране, кеш. Без мрежа. */
import assert from 'node:assert/strict';
import { handleWebBundle, bundlesFromReleases, versionAtLeast, handleIosFlags, handleIosTestersAdmin } from '../app-bundle.js';

const sha = 'a'.repeat(64);
const rel = (v, min, extra = {}) => ({ tag_name: `ios-web-${v}`, prerelease: true, body: JSON.stringify({ version: String(v), sha256: sha, minAppVersion: min }), assets: [{ name: `nutriin-web-${v}.zip`, browser_download_url: `https://x/${v}.zip` }], ...extra });
const releases = [rel(300, '1.1.0'), rel(200, '1.0.0'), rel(100, '1.0.0'), { tag_name: 'v-build926-abc', body: 'APK', assets: [{ name: 'NutriPlan.apk' }] }, rel(400, '1.0.0', { draft: true }), { tag_name: 'ios-web-500', body: 'не е JSON', assets: [] }];

let ok = 0;
const check = async (name, fn) => { await fn(); ok++; console.log('✅', name); };
const respond = (d, s = 200) => new Response(JSON.stringify(d), { status: s });
let fetched = 0;
globalThis.fetch = async () => { fetched++; return new Response(JSON.stringify(releases)); };
const kv = new Map();
const env = { page_content: { get: async (k) => kv.get(k) ?? null } };
const ask = async (q) => (await handleWebBundle(new Request(`https://w/api/app/web-bundle?${q}`), env, { respond })).json();

await check('версии: 1.1.0 ≥ 1.0.0, 1.0 ≥ 1.0.0, 1.0.9 < 1.1', async () => {
  assert.ok(versionAtLeast('1.1.0', '1.0.0')); assert.ok(versionAtLeast('1.0', '1.0.0')); assert.ok(!versionAtLeast('1.0.9', '1.1'));
});
await check('само ios-web издания с валидно тяло и zip; без чернови; най-новото първо', async () => {
  assert.deepEqual(bundlesFromReleases(releases).map((b) => b.version), ['300', '200', '100']);
});
await check('приложение 1.0.0 → най-новият съвместим (200); 1.1.0 → 300', async () => {
  assert.equal((await ask('platform=ios&app=1.0.0')).version, '200');
  assert.equal((await ask('platform=ios&app=1.1.0')).version, '300');
  assert.equal((await ask('platform=ios&app=1.1.0')).sha256, sha);
});
await check('Android / без платформа → нищо', async () => {
  assert.deepEqual(await ask('platform=android&app=1.0.0'), {});
});
await check('спрени обновявания (KV app_web_bundle_paused) → нищо', async () => {
  kv.set('app_web_bundle_paused', '1');
  assert.deepEqual(await ask('platform=ios&app=1.0.0'), {});
  kv.delete('app_web_bundle_paused');
});
const kv2 = new Map();
const env2 = { page_content: { get: async (k) => kv2.get(k) ?? null, put: async (k, v) => { kv2.set(k, v); } } };
const post = (b) => new Request('https://w/x', { method: 'POST', body: JSON.stringify(b) });
const verify = async (t) => { if (t === 'bad') throw new Error('bad'); return { uid: t.split(':')[0], email: t.split(':')[1] }; };
const flags = async (b) => (await handleIosFlags(post(b), env2, { respond, verifyIdToken: verify })).json();
await check('тестов профил: постоянният имейл → full; чужд → не; грешен токен/без вход → не', async () => {
  assert.equal((await flags({ userId: 'fb_a', idToken: 'a:Radilov.K@gmail.com' })).full, true);
  assert.equal((await flags({ userId: 'fb_b', idToken: 'b:someone@x.bg' })).full, false);
  assert.equal((await flags({ userId: 'fb_a', idToken: 'bad' })).full, false);
  assert.equal((await flags({ userId: 'fb_c', idToken: 'a:radilov.k@gmail.com' })).full, false);
  assert.equal((await flags({ userId: 'anon', idToken: 'a:radilov.k@gmail.com' })).full, false);
});
await check('админ: списъкът се записва (с проверка на имейлите) и важи веднага', async () => {
  const r = await (await handleIosTestersAdmin(post({ emails: ['Team@Nutriin.app', 'не-имейл', 'team@nutriin.app'] }), env2, { respond })).json();
  assert.deepEqual(r.emails.sort(), ['radilov.k@gmail.com', 'team@nutriin.app']);
  assert.equal((await flags({ userId: 'fb_t', idToken: 't:team@nutriin.app' })).full, true);
});
console.log(`\nВсички ${ok} проверки минаха (заявки към GitHub: ${fetched})`);
