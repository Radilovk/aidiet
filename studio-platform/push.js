/**
 * Push notifications of the studio app, straight from the worker:
 *   iPhone  — Apple's APNs (the .p8 key);
 *   Android — Firebase Cloud Messaging, HTTP v1, with the Firebase project's service account (the APK carries that
 *             project's google-services.json, studio-app/android-extra/). An Android device's token is kept as "fcm:<token>".
 *
 * Only for what the client must know at once and could not learn otherwise: the studio booked, canceled an hour for them,
 * or sends a word to the clients who have hours ahead (closed tomorrow, …), and offers only to clients who said yes in
 * the app (App Store 4.5.4). The reminders of booked hours stay local on the phone (studio.html) — they work offline.
 *
 * Worker secrets (put by the deploy from the GitHub secrets of the same name, see deploy-worker.yml):
 *   APNS_KEY_P8  — the .p8 key from developer.apple.com → Keys → "Apple Push Notifications service (APNs)"
 *   APNS_KEY_ID  — its Key ID (10 characters)
 *   APNS_TEAM_ID — the Team ID
 *   FIREBASE_SERVICE_ACCOUNT — (already there for Nutriin) the key of the Firebase project; FCM API (V1) on in it
 * Without them nothing is sent and nothing breaks.
 */
import { googleToken, firebaseProject } from './google.js';

const TOPIC = 'com.biocode.studios';
const HOST = 'https://api.push.apple.com';
export const PUSH_SOUND = 'default';   // the phone's own notification sound — clearly audible (the studio chime was too quiet)
export const FCM = 'fcm:';   // an Android device's token in push_tokens
export const ANDROID_CHANNEL = 'news';   // created by the app (studio.html), the manifest's default; not 'studio' — that old channel (its quiet chime) is deleted
const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';

export const apnsReady = (env) => Boolean(env && env.APNS_KEY_P8 && env.APNS_KEY_ID && env.APNS_TEAM_ID);
export const fcmReady = (env) => Boolean(env && firebaseProject(env));
export const pushReady = (env) => apnsReady(env) || fcmReady(env);

const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64urlText = (s) => b64url(new TextEncoder().encode(s));

const id10 = (v) => String(v || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();   // a stray space or slash in a pasted ID does not matter

let jwtMemo = { kid: '', at: 0, jwt: '' };
async function providerToken(env) {   // ES256, kept 50 min (Apple: refresh between 20 and 60 min)
  const now = Math.floor(Date.now() / 1000);
  const kid = id10(env.APNS_KEY_ID);
  if (jwtMemo.jwt && jwtMemo.kid === kid && now - jwtMemo.at < 3000) return jwtMemo.jwt;
  const pem = String(env.APNS_KEY_P8).replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = b64urlText(JSON.stringify({ alg: 'ES256', kid }));
  const body = b64urlText(JSON.stringify({ iss: id10(env.APNS_TEAM_ID), iat: now }));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(`${head}.${body}`));
  jwtMemo = { kid, at: now, jwt: `${head}.${body}.${b64url(sig)}` };
  return jwtMemo.jwt;
}

/** the token as kept: an iPhone's in lower-case hex, an Android's (FCM, case matters) with "fcm:" before it; '' = not a token */
export function pushKey(token, os) {
  const t = String(token || '').trim();
  if (os === 'android') return /^[A-Za-z0-9_:-]{20,500}$/.test(t) ? FCM + t : '';
  return /^[0-9a-f]{32,200}$/.test(t.toLowerCase()) ? t.toLowerCase() : '';
}

/** a device of a client: kept per studio + phone; one device may serve several studios */
export async function savePushToken(env, studioId, phone, token, on, os = 'ios') {
  const t = pushKey(token, os);
  if (!t) return false;
  if (on === false) {
    await env.STUDIO_DB.prepare('DELETE FROM push_tokens WHERE studio_id = ? AND token = ?').bind(studioId, t).run();
    return true;
  }
  await env.STUDIO_DB.prepare(
    `INSERT INTO push_tokens (studio_id, phone, token, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (studio_id, token) DO UPDATE SET phone = excluded.phone, created_at = excluded.created_at`,
  ).bind(studioId, phone, t, Date.now()).run();
  return true;
}

export async function forgetPushTokens(env, studioId, phone) {
  await env.STUDIO_DB.prepare('DELETE FROM push_tokens WHERE studio_id = ? AND phone = ?').bind(studioId, phone).run();
}

async function sendApns(env, token, payload, silent = false) {
  const r = await fetch(`${HOST}/3/device/${token}`, {
    method: 'POST',
    headers: {   // silent: a background push (no alert, no sound) — Apple wants priority 5 and a short life for it
      authorization: `bearer ${await providerToken(env)}`, 'apns-topic': TOPIC, 'apns-push-type': silent ? 'background' : 'alert', 'apns-priority': silent ? '5' : '10',
      'apns-expiration': String(Math.floor(Date.now() / 1000) + (silent ? 600 : 2 * 86400)), 'content-type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  if (r.status === 200) return 'ok';
  const why = await r.json().then((o) => o.reason).catch(() => '');
  return r.status === 410 || why === 'BadDeviceToken' || why === 'Unregistered' || why === 'DeviceTokenNotForTopic' ? 'gone' : `fail ${r.status} ${why}`;
}

/** one Android device through FCM HTTP v1 (message: the v1 "message" without its token) */
async function sendFcm(env, token, message) {
  const r = await fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(firebaseProject(env))}/messages:send`, {
    method: 'POST',
    headers: { authorization: `Bearer ${await googleToken(env, FCM_SCOPE, 'firebase')}`, 'content-type': 'application/json' },
    body: JSON.stringify({ message: { ...message, token } }),
  });
  if (r.ok) return 'ok';
  const e = await r.json().then((o) => o.error || {}).catch(() => ({}));
  const code = ((e.details || []).find((d) => d && d.errorCode) || {}).errorCode || e.status || '';
  // the app was removed / its data cleared, or the token is not this project's: forget it
  const gone = r.status === 404 || code === 'UNREGISTERED' || code === 'SENDER_ID_MISMATCH'
    || (code === 'INVALID_ARGUMENT' && /registration token/i.test(e.message || ''));
  return gone ? 'gone' : `fail ${r.status} ${code}`;
}

/**
 * to the devices of these phones in this studio: { title, body, extra } — returns how many devices got it
 * (a device that is no more is forgotten). iPhones through APNs, Android phones through FCM — each only if its keys are there.
 */
/** @param {{ title?: string, body: string, extra?: object }} msg */
export async function pushTo(env, studio, phones, msg) {
  const { title = '', body, extra = {} } = msg;
  const ios = apnsReady(env), android = fcmReady(env);
  if (!(ios || android) || !phones.length) return 0;
  const list = [...new Set(phones)].slice(0, 500);
  const rows = [];
  for (let i = 0; i < list.length; i += 50) {
    const part = list.slice(i, i + 50);
    rows.push(...(((await env.STUDIO_DB.prepare(`SELECT token FROM push_tokens WHERE studio_id = ? AND phone IN (${part.map(() => '?').join(',')})`)
      .bind(studio.id, ...part).all()).results) || []));
  }
  const head = title || studio.settings.brand.name;
  const apns = { aps: { alert: { title: head, body }, sound: PUSH_SOUND, 'thread-id': studio.id }, studio: studio.id, ...extra };
  const data = Object.fromEntries(Object.entries({ studio: studio.id, ...extra }).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]));
  const fcm = {
    notification: { title: head, body },
    data,
    android: {
      priority: 'HIGH', ttl: `${2 * 86400}s`,
      notification: { channel_id: ANDROID_CHANNEL, icon: 'ic_stat_studio', color: studio.settings.brand.color || '#d32f2f', sound: 'default' },
    },
  };
  let sent = 0;
  for (const { token } of rows) {
    const isFcm = token.startsWith(FCM);
    if (isFcm ? !android : !ios) continue;
    try {
      const r = isFcm ? await sendFcm(env, token.slice(FCM.length), fcm) : await sendApns(env, token, apns);
      if (r === 'ok') sent++;
      else if (r === 'gone') await env.STUDIO_DB.prepare('DELETE FROM push_tokens WHERE studio_id = ? AND token = ?').bind(studio.id, token).run();
      else console.warn('[studio] push:', r);
    } catch (e) { console.warn('[studio] push failed:', e.message); }
  }
  return sent;
}

/** devices of the studio by kind (admin) */
export async function pushDevices(env, studioId) {
  const r = await env.STUDIO_DB.prepare(
    `SELECT SUM(CASE WHEN token LIKE 'fcm:%' THEN 1 ELSE 0 END) AS android, SUM(CASE WHEN token LIKE 'fcm:%' THEN 0 ELSE 1 END) AS ios
       FROM push_tokens WHERE studio_id = ?`,
  ).bind(studioId).first();
  return { ios: (r && r.ios) || 0, android: (r && r.android) || 0 };
}

/**
 * One-time set-up of the Android app in the Firebase project (POST /api/system/studio-fcm + X-Bridge-Nonce, a one-use
 * code put in KV by whoever holds the Cloudflare key): finds — or with { create: true } registers — the Android app
 * com.biocode.studios and returns its google-services.json (client config, shipped inside every APK — not a secret),
 * and whether FCM answers for the project. Changes nothing else.
 */
export async function fcmSetup(request, env) {
  const out = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
  const nonce = request.headers.get('X-Bridge-Nonce') || '';
  const stored = env.page_content ? await env.page_content.get('bridge_nonce:studio_fcm') : null;
  if (!nonce || !stored || stored !== nonce) return out({ error: 'forbidden' }, 403);
  await env.page_content.delete('bridge_nonce:studio_fcm');
  const project = firebaseProject(env);
  if (!project) return out({ error: 'no FIREBASE_SERVICE_ACCOUNT' }, 500);
  const b = await request.json().catch(() => ({}));
  const tok = await googleToken(env, 'https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/firebase', 'firebase');
  const api = async (method, url, body) => {
    const r = await fetch(url, { method, headers: { authorization: `Bearer ${tok}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${method} ${url.replace(/^https:\/\/[^/]+/, '')} ${r.status} ${(d.error && d.error.message) || ''}`.trim());
    return d;
  };
  const base = `https://firebase.googleapis.com/v1beta1/projects/${encodeURIComponent(project)}`;
  try {
    const apps = (await api('GET', `${base}/androidApps?pageSize=100`)).apps || [];
    let app = apps.find((a) => a.packageName === TOPIC);
    let created = false;
    if (!app && b.create) {
      let op = await api('POST', `${base}/androidApps`, { packageName: TOPIC, displayName: 'XB-Studio' });
      for (let i = 0; i < 20 && !op.done; i++) {
        await new Promise((res) => setTimeout(res, 1500));
        op = await api('GET', `https://firebase.googleapis.com/v1beta1/${op.name}`);
      }
      if (!op.done || !op.response) return out({ error: 'create: not done', op: op.name || '' }, 502);
      app = op.response;
      created = true;
    }
    if (!app) return out({ project, app: null, apps: apps.map((a) => a.packageName) });
    const cfg = await api('GET', `https://firebase.googleapis.com/v1beta1/${app.name}/config`);
    const config = new TextDecoder().decode(Uint8Array.from(atob(cfg.configFileContents || ''), (c) => c.charCodeAt(0)));
    // FCM itself: a dry run to a token that cannot be — INVALID_ARGUMENT means the API is on and the account may send
    const probe = await fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(project)}/messages:send`, {
      method: 'POST',
      headers: { authorization: `Bearer ${await googleToken(env, FCM_SCOPE, 'firebase')}`, 'content-type': 'application/json' },
      body: JSON.stringify({ validate_only: true, message: { token: 'xb-studio-setup-probe', notification: { title: 't', body: 't' } } }),
    });
    const pe = await probe.json().then((o) => o.error || {}).catch(() => ({}));
    return out({ project, created, app: { appId: app.appId, packageName: app.packageName }, config, fcm: { status: probe.status, code: pe.status || 'OK', message: pe.message || '' } });
  } catch (e) {
    return out({ error: e.message }, 502);
  }
}

/**
 * the silent push before a booked hour (iPhone 1.4+, studio-app/ios-extra/XbArrive.swift): no alert, no sound — it only
 * wakes the app, which reads Apple Health and sends the day (its own window and consent rules). iPhones only: Android has
 * its own alarm. → how many devices it went to
 */
export async function wakeIos(env, studio, phone) {
  if (!apnsReady(env)) return 0;
  const rows = ((await env.STUDIO_DB.prepare("SELECT token FROM push_tokens WHERE studio_id = ? AND phone = ? AND token NOT LIKE 'fcm:%'")
    .bind(studio.id, phone).all()).results) || [];
  let sent = 0;
  for (const { token } of rows.slice(0, 5)) {
    try {
      const r = await sendApns(env, token, { aps: { 'content-available': 1 }, xb: 'arrive', studio: studio.id }, true);
      if (r === 'ok') sent++;
      else if (r === 'gone') await env.STUDIO_DB.prepare('DELETE FROM push_tokens WHERE studio_id = ? AND token = ?').bind(studio.id, token).run();
      else console.warn('[studio] wake:', r);
    } catch (e) { console.warn('[studio] wake failed:', e.message); }
  }
  return sent;
}
