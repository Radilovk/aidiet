/**
 * Локален стек за бета-теста: страниците от корена + истинският worker (worker.entry.js) в Node.
 * База (KV) и опашка в паметта, тестови Firebase токени (собствен RSA ключ вместо Google), всяка
 * външна заявка на сървъра е спряна — без AI, имейли, плащания и без живата среда.
 */
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { webcrypto as crypto } from 'node:crypto';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const PROJECT_ID = 'nutriplan-c460a';
export const ADMIN_SECRET = 'beta-admin-secret';
const KID = 'beta-test-key';

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.xml': 'application/xml' };

/** KV в паметта (get/put/delete/list като Cloudflare). */
export function memoryKV() {
  const store = new Map();
  return {
    store,
    async get(k, t) {
      const e = store.get(k); if (!e) return null;
      if (e.exp && e.exp < Date.now()) { store.delete(k); return null; }
      const type = typeof t === 'string' ? t : t?.type;
      return type === 'json' ? JSON.parse(e.v) : e.v;
    },
    async getWithMetadata(k, t) { return { value: await this.get(k, t), metadata: store.get(k)?.meta ?? null }; },
    async put(k, v, o = {}) { store.set(k, { v: typeof v === 'string' ? v : JSON.stringify(v), meta: o.metadata, exp: o.expirationTtl ? Date.now() + o.expirationTtl * 1000 : 0 }); },
    async delete(k) { store.delete(k); },
    async list({ prefix = '', limit = 1000 } = {}) {
      const keys = [...store.keys()].filter((k) => k.startsWith(prefix)).sort().slice(0, limit).map((name) => ({ name, metadata: store.get(name)?.meta }));
      return { keys, list_complete: true, cursor: '' };
    },
  };
}

/** Служебен акаунт само за теста: истински RSA ключ, за да мине подписването в getFirebaseAdminToken. */
async function betaServiceAccount() {
  const k = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const der = Buffer.from(await crypto.subtle.exportKey('pkcs8', k.privateKey)).toString('base64').match(/.{1,64}/g).join('\n');
  return JSON.stringify({ client_email: 'beta@beta.iam.gserviceaccount.com', private_key: `-----BEGIN PRIVATE KEY-----\n${der}\n-----END PRIVATE KEY-----\n` });
}

function b64url(buf) { return Buffer.from(buf).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_'); }

export async function startStack({ port = 0 } = {}) {
  const keys = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const jwk = { ...(await crypto.subtle.exportKey('jwk', keys.publicKey)), kid: KID, alg: 'RS256', use: 'sig' };
  const blocked = [];
  const fakeAI = { on: false, calls: [] };
  // Профилите (като Firebase Auth) и пощата (като Resend) — в паметта, общи за браузъра и сървъра.
  const accounts = new Map();          // email → { uid, password }
  const oobCodes = new Map();          // код → email (връзка за парола)
  const mailbox = [];                  // { to, subject, html, at }
  const uidOf = (email) => 'beta_' + String(email).toLowerCase().replace(/[^a-z0-9]/g, '_');
  let base = '';
  const newOob = (email) => { const c = Math.random().toString(36).slice(2) + Date.now().toString(36); oobCodes.set(c, email); return `${base}/__beta/reset?oobCode=${c}`; };
  const json = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json' } });
  const fbError = (message, status = 400) => json({ error: { code: status, message } }, status);
  async function bodyOf(input, init) { try { return JSON.parse(init?.body ?? (typeof input === 'string' ? '{}' : await input.clone().text())); } catch { return {}; } }

  // Сървърът не излиза навън: JWKS → нашият ключ, всичко друго → 503 (записва се за отчета).
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url.startsWith('https://www.googleapis.com/service_accounts/v1/jwk/securetoken')) {
      return new Response(JSON.stringify({ keys: [jwk] }), { headers: { 'content-type': 'application/json' } });
    }
    if (url.startsWith('http://127.0.0.1') || url.startsWith('http://localhost')) return realFetch(input, init);
    if (url.startsWith('https://oauth2.googleapis.com/token')) return json({ access_token: 'beta-admin-token', expires_in: 3600 });
    if (url.startsWith('https://identitytoolkit.googleapis.com/')) {
      const b = await bodyOf(input, init);
      const email = String(b.email && !Array.isArray(b.email) ? b.email : '').toLowerCase();
      if (/\/accounts:sendOobCode/.test(url)) {
        if (!accounts.has(email)) return fbError('EMAIL_NOT_FOUND');
        const link = newOob(email);
        if (b.returnOobLink) return json({ email, oobLink: link });
        mailbox.push({ to: email, subject: 'Firebase: reset password', html: `<a href="${link}">reset</a>`, at: Date.now(), from: 'firebase' });
        return json({ email });
      }
      if (/\/accounts:lookup/.test(url)) {
        const users = (b.email || []).map((e) => String(e).toLowerCase()).filter((e) => accounts.has(e)).map((e) => ({ localId: accounts.get(e).uid, email: e }));
        return json(users.length ? { users } : {});
      }
      if (/\/accounts:update/.test(url)) {
        for (const a of accounts.values()) if (a.uid === b.localId && b.password) a.password = b.password;
        return json({ localId: b.localId });
      }
      if (/\/accounts:delete/.test(url)) {
        for (const [e, a] of accounts) if (a.uid === b.localId) accounts.delete(e);
        return json({});
      }
      if (/\/projects\/[^/]+\/accounts$/.test(url)) {
        if (!email) return fbError('MISSING_EMAIL');
        if (accounts.has(email)) return fbError('EMAIL_EXISTS');
        accounts.set(email, { uid: uidOf(email), password: b.password || null });
        return json({ localId: uidOf(email), email });
      }
    }
    // Заместител на AI (stack.fakeAI = true): чат, снимка на храна/меню — без истински модел.
    if (fakeAI.on && url.startsWith('https://generativelanguage.googleapis.com/') && /:generateContent/.test(url)) {
      const b = await bodyOf(input, init);
      const prompt = JSON.stringify(b.contents || b).slice(0, 20000);
      fakeAI.calls.push(prompt.slice(0, 160));
      const text = /\\"foods\\"|"foods"/.test(prompt)
        ? JSON.stringify({ foods: [{ name: 'Пилешко филе', estimatedWeight: '150г', calories: 248, protein: 46, carbs: 0, fats: 5 }, { name: 'Ориз', estimatedWeight: '120г', calories: 156, protein: 3, carbs: 34, fats: 0 }],
            totalCalories: 404, totalProtein: 49, totalCarbs: 34, totalFats: 5, totalWeight: '270г',
            dietSuitability: { score: 4, verdict: 'Подходяща', explanation: 'Добре балансирано хранене.' }, suggestions: 'Добави зеленчуци.', confidence: 'high' })
        : 'Разбрах те. Това е тестов отговор на асистента: пий вода и следвай плана.';
      return json({ candidates: [{ content: { parts: [{ text }], role: 'model' }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 10 } });
    }
    if (url.startsWith('https://api.resend.com/emails')) {
      const b = await bodyOf(input, init);
      for (const to of [].concat(b.to || [])) mailbox.push({ to: String(to).toLowerCase(), subject: b.subject || '', html: b.html || '', at: Date.now(), from: 'resend' });
      return json({ id: 'beta-mail-' + mailbox.length });
    }
    blocked.push(url.split('?')[0]);
    return new Response(JSON.stringify({ error: 'beta: външните заявки са спрени' }), { status: 503, headers: { 'content-type': 'application/json' } });
  };

  // Cache API на Cloudflare — в паметта (worker-ът кешира дневниците и JWKS там).
  if (!globalThis.caches) {
    const mem = new Map();
    const cache = { async match(r) { const v = mem.get(typeof r === 'string' ? r : r.url); return v ? v.clone() : undefined; },
      async put(r, resp) { mem.set(typeof r === 'string' ? r : r.url, resp.clone()); }, async delete(r) { return mem.delete(typeof r === 'string' ? r : r.url); } };
    globalThis.caches = { default: cache, async open() { return cache; } };
  }
  // Заключването „планът е в редакция“ (PLAN_EDITING_LOCK_ENABLED) пуска само един клиент — тестът го заобикаля.
  globalThis.__EATOLOGIX_BETA_UNLOCK = true;
  const worker = (await import(path.join(ROOT, 'worker.entry.js'))).default;
  const kv = memoryKV();
  const pending = [];
  const env = {
    page_content: kv, FIREBASE_PROJECT_ID: PROJECT_ID, ADMIN_SECRET,
    FIREBASE_SERVICE_ACCOUNT: await betaServiceAccount(), FIREBASE_WEB_API_KEY: 'beta-web-key', RESEND_API_KEY: 'beta-resend-key',
    PLAN_QUEUE: {
      async send(body) {
        // Опашката: задачата тръгва веднага след отговора, както в Cloudflare.
        const job = (async () => {
          await new Promise((r) => setTimeout(r, 30));
          const msg = { body, id: String(Math.random()), attempts: 1, ack() {}, retry() {} };
          try { await worker.queue({ messages: [msg], queue: 'beta' }, env, ctx); } catch (e) { console.error('[beta queue]', e?.message); }
        })();
        pending.push(job);
      },
    },
  };
  const ctx = { waitUntil(p) { pending.push(Promise.resolve(p).catch(() => {})); }, passThroughOnException() {} };

  async function signToken({ uid, email, name = 'Beta Tester' }) {
    const now = Math.floor(Date.now() / 1000);
    const head = b64url(JSON.stringify({ alg: 'RS256', kid: KID, typ: 'JWT' }));
    const body = b64url(JSON.stringify({ sub: uid, user_id: uid, email, name, aud: PROJECT_ID, iss: `https://securetoken.google.com/${PROJECT_ID}`, iat: now, exp: now + 3600, auth_time: now, firebase: { sign_in_provider: 'password' } }));
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keys.privateKey, new TextEncoder().encode(`${head}.${body}`));
    return `${head}.${body}.${b64url(sig)}`;
  }

  // Заглавки до 128 KB — като Cloudflare (бисквитките на приложението стигат ~32 KB, виж отчета).
  const server = http.createServer({ maxHeaderSize: 131072 }, async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (url.pathname === '/__beta/token') {
        const tok = await signToken({ uid: url.searchParams.get('uid'), email: url.searchParams.get('email') });
        res.writeHead(200, { 'content-type': 'text/plain', 'access-control-allow-origin': '*' }); res.end(tok); return;
      }
      if (url.pathname.startsWith('/__beta/auth/')) {
        const chunks = []; for await (const c of req) chunks.push(c);
        const { email: rawEmail, password } = JSON.parse(Buffer.concat(chunks).toString() || '{}');
        const email = String(rawEmail || '').toLowerCase();
        const send = (st, d) => { res.writeHead(st, { 'content-type': 'application/json' }); res.end(JSON.stringify(d)); };
        const acc = accounts.get(email);
        if (url.pathname.endsWith('/signup')) {
          if (acc) return send(400, { code: 'auth/email-already-in-use' });
          if (!password || password.length < 6) return send(400, { code: 'auth/weak-password' });
          accounts.set(email, { uid: uidOf(email), password });
          return send(200, { uid: uidOf(email), email });
        }
        if (!acc || !acc.password || acc.password !== password) return send(400, { code: 'auth/invalid-credential' });
        return send(200, { uid: acc.uid, email });
      }
      if (url.pathname === '/__beta/reset') {
        // Страницата на Firebase за нова парола (action handler): GET — формата, POST — запис.
        const code = url.searchParams.get('oobCode') || '';
        const email = oobCodes.get(code);
        if (req.method === 'POST') {
          const chunks = []; for await (const c of req) chunks.push(c);
          const pw = new URLSearchParams(Buffer.concat(chunks).toString()).get('newPassword') || '';
          if (!email || pw.length < 6) { res.writeHead(400, { 'content-type': 'text/html; charset=utf-8' }); res.end('<p id="resetResult">Грешка</p>'); return; }
          accounts.get(email).password = pw; oobCodes.delete(code);
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end('<p id="resetResult">Паролата е сменена</p>'); return;
        }
        res.writeHead(email ? 200 : 400, { 'content-type': 'text/html; charset=utf-8' });
        res.end(email ? `<form method="post"><p>${email}</p><input type="password" name="newPassword" id="newPassword"><button id="resetSave">Запази</button></form>` : '<p id="resetResult">Невалидна или използвана връзка</p>');
        return;
      }
      if (url.pathname.startsWith('/__worker/')) {
        const chunks = []; for await (const c of req) chunks.push(c);
        const target = 'https://aidiet.radilov-k.workers.dev/' + url.pathname.slice('/__worker/'.length) + url.search;
        const headers = new Headers(); for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string' && k !== 'host') headers.set(k, v);
        if (!headers.get('cf-connecting-ip')) headers.set('cf-connecting-ip', '10.0.0.' + (1 + Math.floor(Math.random() * 250)));
        if (process.env.BETA_DEBUG && /auth\/social/.test(target)) console.log('[beta debug]', req.method, req.headers['content-type'], Buffer.concat(chunks).toString().slice(0, 80));
        const r = await worker.fetch(new Request(target, { method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks) }), env, ctx);
        const out = Buffer.from(await r.arrayBuffer());
        if (process.env.BETA_DEBUG) console.log('[beta api]', req.method, url.pathname.slice(9) + url.search.slice(0, 60), headers.get('authorization') ? 'auth' : 'noauth', r.status, out.toString().slice(0, 160).replace(/\s+/g, ' '));
        const h = {}; r.headers.forEach((v, k) => { h[k] = v; });
        res.writeHead(r.status, h); res.end(out); return;
      }
      let p = decodeURIComponent(url.pathname); if (p.endsWith('/')) p += 'index.html';
      const file = path.join(ROOT, p);
      if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
      const st = await stat(file).catch(() => null);
      if (!st || !st.isFile()) { res.writeHead(404); res.end('not found'); return; }
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(await readFile(file));
    } catch (e) {
      res.writeHead(500, { 'content-type': 'text/plain' }); res.end(String(e?.stack || e));
    }
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  return {
    base, env, kv, worker, blocked, signToken, accounts, mailbox, fakeAI,
    /** Писмата до адреса (най-новото последно); връзките в тях — без кодиране на HTML. */
    /** Включва заместителя на AI (ключът се появява чак тогава — генерирането на плана остава без AI). */
    enableFakeAI() { fakeAI.on = true; env.GEMINI_API_KEY = 'beta-gemini-key'; },
    disableFakeAI() { fakeAI.on = false; delete env.GEMINI_API_KEY; },
    mailTo(email) { return mailbox.filter((m) => m.to === String(email).toLowerCase()); },
    linksIn(mail) { return [...String(mail?.html || '').matchAll(/href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&')); },
    async idle() { while (pending.length) await pending.shift(); },
    async admin(pathname, body) {
      const r = await worker.fetch(new Request('https://aidiet.radilov-k.workers.dev' + pathname, {
        method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'X-Admin-Secret': ADMIN_SECRET, 'cf-connecting-ip': '10.0.1.1' }, body: body ? JSON.stringify(body) : undefined,
      }), env, ctx);
      return { status: r.status, data: await r.json().catch(() => null) };
    },
    close() { globalThis.fetch = realFetch; return new Promise((r) => server.close(r)); },
  };
}
