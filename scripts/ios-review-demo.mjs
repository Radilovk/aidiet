#!/usr/bin/env node
/**
 * Демо акаунтът за App Review на Nutriin (iPhone) — по истинския път на клиент, от GitHub Actions
 * (.github/workflows/nutriin-review-demo.yml):
 *   въпросникът (save-client-data + generate-plan-async) → планът → автоматичното активиране (нерисков профил)
 *   → профилът се създава от сървъра → паролата се задава веднъж (claim-account) → ниво core за 90 дни (KV)
 *   → имейлът и паролата се записват в App Store Connect (App Review → Sign-in information).
 * Паролата се прави тук, случайна, и не се печата: вижда се само в App Store Connect.
 *
 * Env: DEMO_EMAIL (по подразбиране appreview@nutriin.app), CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID,
 *      APPSTORE_KEY_ID, APPSTORE_ISSUER_ID, APPSTORE_KEY_P8 (за apple-connect.mjs demo).
 * Демо акаунтът не е тестов профил (не е в IOS_TESTERS / app_ios_testers): вижда това, което виждат клиентите.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const API = 'https://aidiet.radilov-k.workers.dev';
const KV_NS = '81fc0991b2764918b682f9ca170abd4b';   // page_content (wrangler.toml)
const EMAIL = String(process.env.DEMO_EMAIL || 'appreview@nutriin.app').trim().toLowerCase();
const { CLOUDFLARE_API_TOKEN: CF_TOKEN, CLOUDFLARE_ACCOUNT_ID: CF_ACCOUNT } = process.env;

const fail = (msg) => { console.error(`::error::${msg}`); process.exit(1); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (!CF_TOKEN || !CF_ACCOUNT) fail('Липсват CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID.');

async function post(path, body) {
  const r = await fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, j };
}
const kvUrl = (key) => `https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT}/storage/kv/namespaces/${KV_NS}/values/${encodeURIComponent(key)}`;
async function kvGet(key) {
  const r = await fetch(kvUrl(key), { headers: { Authorization: `Bearer ${CF_TOKEN}` } });
  if (r.status === 404) return null;
  if (!r.ok) fail(`KV get ${key}: ${r.status}`);
  return r.text();
}
async function kvPut(key, value) {
  const r = await fetch(kvUrl(key), { method: 'PUT', headers: { Authorization: `Bearer ${CF_TOKEN}`, 'Content-Type': 'text/plain' }, body: value });
  if (!r.ok) fail(`KV put ${key}: ${r.status} ${(await r.text()).slice(0, 200)}`);
}

// Профил без заболявания и лекарства, 25–60 г. → планът се активира сам (plan-review.js → isRiskyProfile).
// Езикът е английски: ревюиращият чете плана и интерфейса на английски.
const answers = {
  name: 'Alex', email: EMAIL, lang: 'en',
  gender: 'Жена', age: '38', height: '168', weight: '70',
  goal: ['Отслабване'], lossKg: '6',
  sleepHours: '7–8', stressLevel: 'Умерено', sportActivity: 'Ниска (1–2 дни седмично)',
  eatingHabits: [], foodCravings: ['Сладко'],
  healthConditions: ['Нямам'], medications: 'Не',
};

console.log(`Демо акаунт: ${EMAIL.replace(/^(.).*(@.*)$/, '$1***$2')}`);

// 1. Въпросникът — както questionnaire2.html (записът на клиента, после задачата за плана)
const clientId = `client_${Date.now()}_${randomBytes(4).toString('hex')}`;
const saved = await post('/api/save-client-data', { id: clientId, timestamp: new Date().toISOString(), answers });
if (!saved.ok) fail(`save-client-data: ${saved.status} ${JSON.stringify(saved.j).slice(0, 200)}`);
const cid = saved.j.clientId || clientId;
const { healthConditions, goal, ...rest } = answers;
const payload = { ...rest, goal: goal[0], medicalConditions: healthConditions };
const jobId = randomUUID();
const started = await post('/api/generate-plan-async', { ...payload, _jobId: jobId, _clientId: cid });
if (!started.ok) fail(`generate-plan-async: ${started.status} ${JSON.stringify(started.j).slice(0, 300)}`);
console.log(`✓ въпросникът е приет (клиент ${cid})`);

// 2. Планът
for (let i = 0; ; i++) {
  if (i > 120) fail('Планът не стана готов за 10 минути.');
  await sleep(5000);
  const s = await (await fetch(`${API}/api/plan-job-status?jobId=${jobId}`)).json().catch(() => ({}));
  if (s.status === 'completed') { console.log('✓ планът е готов'); break; }
  if (s.status === 'failed' || s.status === 'not_found') fail(`Планът: ${s.status} ${s.error || ''}`);
}

// 3. Активирането (AI проверката за безопасност → автоматично за нерисков профил) и профилът, създаден от сървъра
let client = null;
for (let i = 0; ; i++) {
  if (i > 180) fail('Планът не се активира за 15 минути — провери го в админа (Клиенти).');
  await sleep(5000);
  client = JSON.parse((await kvGet(`client:${cid}`)) || 'null');
  if (client?.planStatus === 'activated' && String(client.userId || '').startsWith('fb_') && client.accountAutoCreatedAt) break;
}
console.log('✓ планът е активиран, профилът е създаден');

// 4. Паролата — веднъж, както от страницата за чакане (plan-pending.html → claim-account)
const password = `Nutriin-${randomBytes(9).toString('base64url')}`;
const claim = await post('/api/auth/claim-account', { clientId: cid, email: EMAIL, password });
if (!claim.ok) fail(`claim-account: ${claim.status} ${JSON.stringify(claim.j).slice(0, 200)}`);
console.log('✓ паролата е зададена');

// 5. Ниво core за 90 дни (както админ → Достъп; access-control.js → writeAccess)
const until = Date.now() + 90 * 86400000;
await kvPut(`access:${client.userId}`, JSON.stringify({ tier: 'core', until, source: 'admin', note: 'App Review demo', updatedAt: Date.now() }));
console.log(`✓ ниво core до ${new Date(until).toISOString().slice(0, 10)}`);

// 6. App Store Connect — Sign-in information на версията
const asc = spawnSync('node', ['scripts/apple-connect.mjs', 'demo'], {
  env: { ...process.env, APP_CONFIG: 'capacitor.config.json', DEMO_EMAIL: EMAIL, DEMO_PASSWORD: password },
  stdio: 'inherit',
});
if (asc.status !== 0) fail('App Store Connect: демо акаунтът не се записа.');
console.log('\nГотово. Паролата е в App Store Connect → версия 1.0 → App Review Information.');
