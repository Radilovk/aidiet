/**
 * Studio platform API: many studios on one worker, each with its own subdomain, schedule, hour length, buffer, prices,
 * brand, codes, limits, Google Calendar and (optional) Stripe. Bookings live in D1 (env.STUDIO_DB); Viber messages go
 * through the same outbox as XBODY (viber-sender/ on the PC).
 *
 *   handleStudioApi(request, env, ctx, { rateLimit }) → a Response for /api/s/…, or null for any other path.
 *
 * The studio comes from ?studio= / the body's `studio`, else from the subdomain (burgas.<STUDIO_ROOT_DOMAIN>).
 * Traffic: the app keeps the settings (version), the month's free hours are cached (studio:rev bumps on every
 * change, Google's busy times 5 min in KV), and only "Запази" checks Google and the database live.
 */
import { TRAINER_MARK, TRAINER_ALLOWED, adminTrainers, trainerLogin, trainerOf, joinTrainer, inGroup } from './trainers.js';
import { publicCard, editPage, apply, applicants, decide, tellSpecialist, specialistPage, pageRow, SHOTS } from './specialist.js';
import { forgetPhone } from './menu-phone.js';
import { clientMenu, adminMenu, menuAtOf, forgetMenu } from './menu.js';
import { talkAtOf, askOf } from './menu-talk.js';
import { readMeasure, readBase, saveBase, saveMeasure } from './menu-body.js';
import { hoursMode, hoursOpen, openFor, throughFood, adminHours, setHours, foodPhones, forClient, setNamed, namedPhones } from './menu-access.js';
import { adminBill, unpaid } from './menu-bill.js';
import { normalizeSettings, publicSettings } from './settings.js';
import { AI_FIELDS, aiTextPrompt, cleanAiText, aiPagePrompt, cleanAiPage } from './ai-text.js';
import { slotsForMonth, zonedMs, zonedParts, isOfferedStart, inWindow, isFree, tzOffset } from './slots.js';
import { pushTo, pushReady, apnsReady, fcmReady, pushDevices, savePushToken, forgetPushTokens, wakeIos } from './push.js';
export { fcmSetup } from './push.js';
import { adminPromoCount, adminPromoCreate, adminPromoList, adminPromoStop, clientInbox, clientPromoSeen, clientPromoOptin, forgetPromos } from './promos.js';
import { busyTimes, addEvent, moveEvent, deleteEvent, updateEventInfo, deletedSince, watchCalendar, serviceAccountEmail } from './google.js';
import { adminGrowth } from './growth.js';
import { adminUsage } from './usage.js';
import { posState, posProduct, posStock, posShift, posSale, posStorno, posReport, posStockLog, posRecord, posClient, posPaidOf, forgetPos, posFiscal } from './pos.js';
import { normalizeNutriInput, nutritionFor, basicNutri } from './nutrition.js';
import { saveActivity, activityForBookings, activityOf, forgetActivity, toTablet } from './activity.js';
import { cardsOf, pickCards, useCard, releaseCard, cardOfBookings, cardSkips, cardSkip, clientCardRequest, clientCardGuarantee, clientCardCancel, adminCards, adminCard, adminCardSell, forgetCards } from './cards.js';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Master-Key',
  'Content-Type': 'application/json',
};
const json = (data, status = 200, extra = {}) => new Response(JSON.stringify(data), { status, headers: { ...CORS, 'Cache-Control': 'no-store', ...extra } });
const err = (error, status = 400) => json({ error }, status);

const MAX_TIMES = 8;
const ADMIN_SESSION_MS = 12 * 3600e3;
const ADMIN_KEEP_MS = 90 * 864e5;   // the admin's own phone (login with keep): open until „Изход“, prolonged while it is used
const BUSY_TTL = 300;        // s: Google's busy times kept in KV
const AVAIL_TTL = 300;       // s: a month's free hours, cached per change

/* ── small helpers ── */
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
async function sha256(s) { return hex(await crypto.subtle.digest('SHA-256', enc.encode(s))); }
function randomToken(bytes = 24) { return hex(crypto.getRandomValues(new Uint8Array(bytes))); }
function newId() { return randomToken(10); }

async function pinHash(pin, salt = randomToken(8)) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 100000 }, key, 256);
  return `${salt}:${hex(bits)}`;
}
async function pinOk(pin, stored) {
  const salt = String(stored || '').split(':')[0];
  if (!salt) return false;
  const got = await pinHash(pin, salt);
  let diff = got.length ^ stored.length;
  for (let i = 0; i < Math.min(got.length, stored.length); i++) diff |= got.charCodeAt(i) ^ stored.charCodeAt(i);
  return diff === 0;
}

/* the studio's Stripe secret key, sealed with STUDIO_SECRET_KEY (32 bytes, base64 or base64url) */
async function sealKey(env) {
  let raw = null;
  try {
    const b64 = String(env.STUDIO_SECRET_KEY || '').replace(/-/g, '+').replace(/_/g, '/');
    raw = b64 ? Uint8Array.from(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)), (c) => c.charCodeAt(0)) : null;
  } catch (_) { raw = null; }
  if (!raw || raw.length !== 32) return null;
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function seal(env, text) {
  const key = await sealKey(env);
  if (!key) throw new Error('no STUDIO_SECRET_KEY');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(text));
  return `${btoa(String.fromCharCode(...iv))}.${btoa(String.fromCharCode(...new Uint8Array(ct)))}`;
}
async function unseal(env, sealed) {
  const key = await sealKey(env);
  const [iv, ct] = String(sealed || '').split('.');
  if (!key || !iv || !ct) return '';
  try {
    const bytes = (b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(iv) }, key, bytes(ct)));
  } catch (_) {
    return '';
  }
}

/** a phone as Viber takes it: +359…, or '' */
export function normPhone(phone) {
  const d = String(phone || '').replace(/[^\d+]/g, '');
  if (/^\+\d{9,15}$/.test(d)) return d;
  if (/^00\d{9,15}$/.test(d)) return '+' + d.slice(2);
  if (/^0\d{8,9}$/.test(d)) return '+359' + d.slice(1);
  if (/^359\d{8,9}$/.test(d)) return '+' + d;
  return '';
}

async function readBody(request, max = 8192) {
  const raw = await request.text();
  if (raw.length > max) return null;
  try { const b = JSON.parse(raw); return b && typeof b === 'object' ? b : null; } catch (_) { return null; }
}

/* ── the studio ── */
const studioMemo = new Map();   // id → { at, row } (30 s: a settings change shows within that on every isolate)

function slugFrom(env, url, body) {
  const given = String((body && body.studio) || url.searchParams.get('studio') || '').toLowerCase();
  if (/^[a-z0-9-]{2,40}$/.test(given)) return given;
  const host = url.hostname.toLowerCase();
  const root = String(env.STUDIO_ROOT_DOMAIN || '').toLowerCase().split(',').map((x) => x.trim()).find((r) => r && host.endsWith('.' + r));
  if (root) {
    const sub = host.slice(0, -(root.length + 1));
    if (/^[a-z0-9-]{2,40}$/.test(sub)) return sub;
  }
  return '';
}

async function loadStudio(env, id, fresh = false) {
  const m = studioMemo.get(id);
  if (!fresh && m && Date.now() - m.at < 30e3) return m.row;
  const row = await env.STUDIO_DB.prepare('SELECT id, settings, secrets, pin_hash, version FROM studios WHERE id = ?').bind(id).first();
  const out = row ? {
    id: row.id, version: row.version, pinHash: row.pin_hash,
    settings: normalizeSettings(JSON.parse(row.settings || '{}')), secrets: JSON.parse(row.secrets || '{}'),
  } : null;
  // the owner's own studio may take cards with the Stripe keys already in the worker (studio-admin.mjs stripe-env);
  // the secret key is read from the worker's env at the moment of a call, never stored with the studio
  if (out && out.secrets.envStripe && env.STRIPE_PUBLISHABLE_KEY && env.STRIPE_SECRET_KEY) out.secrets = { pk: env.STRIPE_PUBLISHABLE_KEY, envSk: true };
  studioMemo.set(id, { at: Date.now(), row: out });
  return out;
}

function hasStripe(studio) { return Boolean(studio.secrets.pk && (studio.secrets.sk || studio.secrets.envSk)); }
/** what a booking needs: 'card' | 'card_or_code' | 'none' (no Stripe: a card cannot be taken, so none) */
function guaranteeOf(studio) { return hasStripe(studio) ? studio.settings.guarantee : 'none'; }

async function bumpRev(env, id) {
  if (!env.page_content) return;
  try { await env.page_content.put(`studio:rev:${id}`, String(Date.now())); } catch (_) {}
}

/* ── Stripe (the studio's own account) ── */
async function stripe(env, studio, method, path, params) {
  const sk = studio.secrets.envSk ? String(env.STRIPE_SECRET_KEY || '') : await unseal(env, studio.secrets.sk);
  if (!sk) throw new Error('stripe: no key');
  const form = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) if (v !== undefined && v !== null && v !== '') form.append(k, String(v));
  let url = `https://api.stripe.com/v1/${path}`;
  const init = { method, headers: { Authorization: `Bearer ${sk}` } };
  if (method === 'GET') { if (params) url += '?' + form; } else { init.body = form.toString(); init.headers['Content-Type'] = 'application/x-www-form-urlencoded'; }
  const resp = await fetch(url, init);
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(`stripe ${path.split('/')[0]} ${resp.status} ${(data.error && data.error.code) || ''}`);
  return data;
}
function cardLive(c) {
  const now = new Date();
  return c && !(c.exp_year < now.getUTCFullYear() || (c.exp_year === now.getUTCFullYear() && c.exp_month < now.getUTCMonth() + 1));
}

/* ── clients (by phone) and their device tokens ── */
async function getClient(env, studioId, phone) {
  return env.STUDIO_DB.prepare('SELECT * FROM clients WHERE studio_id = ? AND phone = ?').bind(studioId, phone).first();
}
async function tokenOk(client, token) {
  if (!client || !token) return false;
  const list = JSON.parse(client.token_hash || '[]');
  return Array.isArray(list) && list.includes(await sha256(String(token)));
}
/** a new device token for this client (the last 10 devices keep theirs) */
async function issueToken(env, studioId, phone) {
  const token = randomToken();
  const c = await getClient(env, studioId, phone);
  const list = JSON.parse((c && c.token_hash) || '[]');
  const next = [...(Array.isArray(list) ? list : []), await sha256(token)].slice(-10);
  await env.STUDIO_DB.prepare('UPDATE clients SET token_hash = ? WHERE studio_id = ? AND phone = ?').bind(JSON.stringify(next), studioId, phone).run();
  return token;
}
async function upsertClient(env, studioId, phone, fields) {
  await env.STUDIO_DB.prepare(
    `INSERT INTO clients (studio_id, phone, name, email, created_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (studio_id, phone) DO UPDATE SET name = excluded.name, email = CASE WHEN excluded.email <> '' THEN excluded.email ELSE clients.email END`,
  ).bind(studioId, phone, fields.name || '', fields.email || '', Date.now()).run();
}

/* ── the silent push 10 minutes before a booked hour (iPhone 1.4+ reads Apple Health and sends the day with the app
      closed): a delayed queue message per hour, re-sent while the hour is further than the queue's 12 hours — no cron
      (the project has none). Sent only if the hour still stands, the studio has the activity on and the client has sent
      before (the consent; nothing after „Спри и изтрий“). ── */
const ARRIVE_LEAD = 10 * 60e3, QUEUE_MAX_DELAY_S = 12 * 3600;
async function planArrive(env, studioId, id, start) {
  if (!env.PLAN_QUEUE) return;
  const wait = Math.floor((start - ARRIVE_LEAD - Date.now()) / 1000);
  if (wait < 30) return;
  await env.PLAN_QUEUE.send({ type: 'studio_arrive', jobId: 'arrive-' + id, studio: studioId, id, start }, { delaySeconds: Math.min(wait, QUEUE_MAX_DELAY_S) })
    .catch((e) => console.warn('[studio] arrive plan:', e.message));
}
/** the queue's message (worker.entry.js queue()) → 'later' | 'sent' | why not */
export async function studioArrive(env, m) {
  const now = Date.now();
  const wait = Math.floor((m.start - ARRIVE_LEAD - now) / 1000);
  if (wait > 60) { await env.PLAN_QUEUE.send(m, { delaySeconds: Math.min(wait, QUEUE_MAX_DELAY_S) }); return 'later'; }
  if (now > m.start) return 'late';
  const bk = await env.STUDIO_DB.prepare("SELECT phone FROM bookings WHERE id = ? AND studio_id = ? AND status = 'booked' AND start_ms = ?")
    .bind(m.id, m.studio, m.start).first();
  if (!bk) return 'gone';
  const studio = await loadStudio(env, m.studio);
  if (!studio || !studio.settings.activity) return 'off';
  const had = await env.STUDIO_DB.prepare('SELECT 1 AS y FROM client_activity WHERE studio_id = ? AND phone = ? LIMIT 1').bind(studio.id, bk.phone).first();
  if (!had) return 'no_consent';
  return (await wakeIos(env, studio, bk.phone)) ? 'sent' : 'no_device';
}

/* ── Хранене за целите (settings.nutrition): categories only, the answer cached for the same categories ── */
async function handleNutrition(env, studio, b) {
  if (!studio.settings.nutrition) return err('not_found', 404);
  const input = normalizeNutriInput(b);
  if (!input) return err('goals');
  if (b.tier === 'basic') return json({ ok: true, ...basicNutri(input) });   // before a weigh-in: no AI, at once
  const out = await nutritionFor(env, input, aiHook);
  return json({ ok: true, ...out });
}
/** GET /api/s/nutriin — where the Nutriin app is: its App Store page once it is out (Apple's lookup, a day in KV) */
async function handleNutriinLinks(env) {
  const web = 'https://nutriin.app/';
  let ios = '';
  const k = 'studio:nutriin:ios';
  const kv = env.page_content;
  const hit = kv ? await kv.get(k).catch(() => null) : null;
  if (hit !== null && hit !== undefined) ios = hit;
  else {
    try {
      const r = await fetch('https://itunes.apple.com/lookup?bundleId=com.biocode.nutriplan&country=bg');
      const d = r.ok ? await r.json() : null;
      const u = d && d.results && d.results[0] && d.results[0].trackViewUrl;
      ios = typeof u === 'string' && /^https:\/\/apps\.apple\.com\//.test(u) ? u.split('?')[0] : '';
      if (kv) await kv.put(k, ios, { expirationTtl: ios ? 7 * 86400 : 86400 }).catch(() => {});
    } catch (_) { /* not known now: no App Store button */ }
  }
  return json({ ios, web }, 200, { 'Cache-Control': 'public, max-age=3600' });
}

/* ── services (settings.services; [] = the studio's one kind of hour) ── */
function serviceOf(st, id) {
  if (!st.services.length) return null;
  return st.services.find((x) => x.id === String(id || '')) || st.services[0];
}
/** the settings as this service sees them: its length, on the studio's own grid of starts */
function stFor(st, svc) {
  if (!svc) return st;
  return { ...st, price: svc.price, slot: { minutes: svc.minutes, buffer: st.slot.buffer, step: st.slot.step || st.slot.minutes + st.slot.buffer } };
}
/** booking id → { service, service_name, price } (only a studio with services has such rows) */
async function metaFor(env, studio, ids) {
  const out = {};
  if (!studio.settings.services.length || !ids.length) return out;
  for (let i = 0; i < ids.length; i += 90) {
    const part = ids.slice(i, i + 90);
    const r = await env.STUDIO_DB.prepare(`SELECT booking_id, service, service_name, price FROM booking_meta WHERE booking_id IN (${part.map(() => '?').join(',')})`)
      .bind(...part).all();
    for (const x of r.results || []) out[x.booking_id] = x;
  }
  return out;
}
async function saveMeta(env, studio, id, svc, onCard = false) {
  if (!svc) return;
  await env.STUDIO_DB.prepare('INSERT OR REPLACE INTO booking_meta (booking_id, studio_id, service, service_name, price) VALUES (?, ?, ?, ?, ?)')
    .bind(id, studio.id, svc.id, svc.name, onCard ? 0 : svc.price).run();   // on a card: nothing more to pay for it
}
/**
 * one hour, inserted only when its calendar is free there (with the buffer) and the client holds nothing that overlaps —
 * one statement, so two phones cannot both win. The calendar's row goes first (a check that sees the booking sees it).
 * → 'ok' | 'taken' | 'yours' (the client's own hour overlaps)
 */
async function insertHour(env, studio, st, cal, f) {
  const db = env.STUDIO_DB;
  const pad = st.slot.buffer * 60000;
  const c = inCal(st, cal, 'x');
  if (cal !== null) await db.prepare('INSERT OR REPLACE INTO booking_cal (booking_id, studio_id, calendar) VALUES (?, ?, ?)').bind(f.id, studio.id, cal).run();
  const r = await db.prepare(
    `INSERT INTO bookings (id, studio_id, start_ms, end_ms, status, phone, name, code, card_pm, card_last4, stripe_customer, source, created_at, changed_at)
     SELECT ?, ?, ?, ?, 'booked', ?, ?, ?, ?, ?, ?, ?, ?, ?
     WHERE NOT EXISTS (SELECT 1 FROM bookings x WHERE x.studio_id = ? AND x.status = 'booked' AND x.start_ms < ? AND x.end_ms > ?${c.sql})${notMine}`,
  ).bind(f.id, studio.id, f.start, f.end, f.phone, f.name, f.code || '', f.card_pm || '', f.card_last4 || '', f.customer || '', f.source, f.now, f.now,
    studio.id, f.end + pad, f.start - pad, ...c.args, studio.id, f.phone, f.end, f.start).run();
  if (r.meta && r.meta.changes) { await planArrive(env, studio.id, f.id, f.start); return 'ok'; }
  if (cal !== null) await db.prepare('DELETE FROM booking_cal WHERE booking_id = ?').bind(f.id).run();
  const own = await db.prepare("SELECT 1 AS y FROM bookings WHERE studio_id = ? AND phone = ? AND status = 'booked' AND start_ms < ? AND end_ms > ?")
    .bind(studio.id, f.phone, f.end, f.start).first();
  return own ? 'yours' : 'taken';
}

/* ── the studio's own calendars (settings.calendars, e.g. Тренировки / Процедури): each service lives in one, one person
      at a time in each, an hour taken in one leaves the others free. [] = the one line of hours (as before: null). ── */
const mainCal = (st) => (st.calendars.length ? st.calendars[0].id : '');
/** the calendar this service books in (null: the studio has no split) */
function calOf(st, svc) {
  if (!st.calendars.length) return null;
  const id = svc && svc.calendar;
  return st.calendars.some((c) => c.id === id) ? id : mainCal(st);
}
/** SQL: the booking (table alias a) is in calendar `cal` — a booking without a row is in the main one */
function inCal(st, cal, a) {
  if (cal === null || cal === undefined) return { sql: '', args: [] };
  return { sql: ` AND COALESCE((SELECT k.calendar FROM booking_cal k WHERE k.booking_id = ${a}.id), ?) = ?`, args: [mainCal(st), cal] };
}
/** the calendar a booking is in (null: no split) */
async function calOfBooking(env, studio, id) {
  const st = studio.settings;
  if (!st.calendars.length) return null;
  const r = await env.STUDIO_DB.prepare('SELECT calendar FROM booking_cal WHERE booking_id = ?').bind(id).first();
  return r && st.calendars.some((c) => c.id === r.calendar) ? r.calendar : mainCal(st);
}
/** Google: the calendar's own one, else the studio's (events are written there; only the main calendar is blocked by it) */
function gcalWrite(st, cal) {
  const c = cal ? st.calendars.find((x) => x.id === cal) : null;
  return (c && c.calendarId) || st.google.calendarId;
}
function gcalBusy(st, cal) {
  const c = cal ? st.calendars.find((x) => x.id === cal) : null;
  if (c && c.calendarId) return c.calendarId;
  return cal === null || cal === undefined || cal === mainCal(st) ? st.google.calendarId : '';
}
/** Acuity (XBODY Burgas) holds the main calendar's hours only */
const acuityHere = (st, cal) => st.acuity && (cal === null || cal === undefined || cal === mainCal(st));
/** SQL: the client holds no other hour that overlaps (any calendar) */
const notMine = ` AND NOT EXISTS (SELECT 1 FROM bookings y WHERE y.studio_id = ? AND y.phone = ? AND y.status = 'booked' AND y.start_ms < ? AND y.end_ms > ?)`;

/* ── the client's own PIN (settings.pinLogin; other studios never touch client_pins) ── */
const PIN_RE = /^\d{4}$/;
async function getPin(env, studioId, phone) {
  return env.STUDIO_DB.prepare('SELECT pin_hash FROM client_pins WHERE studio_id = ? AND phone = ?').bind(studioId, phone).first();
}
async function setPin(env, studioId, phone, pin) {
  await env.STUDIO_DB.prepare(
    `INSERT INTO client_pins (studio_id, phone, pin_hash, changed_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (studio_id, phone) DO UPDATE SET pin_hash = excluded.pin_hash, changed_at = excluded.changed_at`,
  ).bind(studioId, phone, pin ? await pinHash(pin) : '', Date.now()).run();
}
/** may this phone sign in with this PIN? 'ok' | 'set' (no PIN yet — reset by the studio, or never given: this one becomes
 *  it) | 'bad' */
async function pinCheck(env, studioId, client, pin) {
  const row = await getPin(env, studioId, client.phone);
  if (row && row.pin_hash) return (await pinOk(pin, row.pin_hash)) ? 'ok' : 'bad';
  // no PIN: reset by the studio ('' row), or a client the studio wrote in itself (no device ever signed in)
  if (row || !JSON.parse(client.token_hash || '[]').length) return 'set';
  return 'bad';
}
/** 5 wrong PINs for a phone: 15 minutes before the next try (any studio) */
async function pinLocked(env, phone) {
  return env.page_content ? Number((await env.page_content.get(`studio:pinfail:c:${phone}`)) || 0) >= 5 : false;
}
async function pinFailed(env, phone) {
  if (!env.page_content) return;
  const k = `studio:pinfail:c:${phone}`;
  await env.page_content.put(k, String(Number((await env.page_content.get(k)) || 0) + 1), { expirationTtl: 900 });
}

/** POST /api/s/pin-login { phone, pin, studio? } — the client's phone + PIN → their studio and this device's token.
 *  Without a studio: the studios with "Вход с ПИН" where this phone is a client (the app's first screen). */
async function handlePinLogin(env, b) {
  const phone = normPhone(b.phone);
  const pin = String(b.pin || '');
  if (!phone || !PIN_RE.test(pin)) return err('pin');
  if (await pinLocked(env, phone)) return err('locked', 429);
  const only = /^[a-z0-9-]{2,40}$/.test(String(b.studio || '')) ? String(b.studio).toLowerCase() : '';
  const rows = (await env.STUDIO_DB.prepare(
    `SELECT c.studio_id FROM clients c WHERE c.phone = ? ${only ? 'AND c.studio_id = ?' : ''}
     ORDER BY (SELECT MAX(start_ms) FROM bookings x WHERE x.studio_id = c.studio_id AND x.phone = c.phone) DESC, c.created_at DESC LIMIT 20`,
  ).bind(...(only ? [phone, only] : [phone])).all()).results || [];
  const settable = [], ok = [], other = [];
  for (const r of rows) {
    const studio = await loadStudio(env, r.studio_id);
    if (!studio) continue;
    const client = await getClient(env, studio.id, phone);
    if (!studio.settings.pinLogin) { other.push({ studio, client }); continue; }
    const v = await pinCheck(env, studio.id, client, pin);
    if (v === 'ok') { if (b.many !== true || only) return pinSignedIn(env, studio, client); ok.push({ studio, client }); }
    if (v === 'set') settable.push({ studio, client });
  }
  if (ok.length) {   // the app's first screen (many): the phone and the PIN are theirs — straight in, or the choice when they are in more places
    if (ok.length + other.length === 1) return pinSignedIn(env, ok[0].studio, ok[0].client);
    const place = async (x, p) => ({ ...(await placeOf(env, x.studio, x.client)), pin: p });
    return json({ ok: true, name: ok[0].client.name, places: await Promise.all([...ok.map((x) => place(x, true)), ...other.map((x) => place(x, false))]) });
  }
  if (settable.length === 1) {   // the first sign-in after a reset (or of a client the studio wrote in): this PIN becomes theirs
    await setPin(env, settable[0].studio.id, phone, pin);
    return pinSignedIn(env, settable[0].studio, settable[0].client, true);
  }
  await pinFailed(env, phone);
  return err('pin', 401);   // the same answer whether the phone is a client or not
}
async function pinSignedIn(env, studio, client, isNew = false) {
  if (env.page_content) await env.page_content.delete(`studio:pinfail:c:${client.phone}`).catch(() => {});
  return json({ ok: true, studio: studio.id, token: await issueToken(env, studio.id, client.phone), phone: client.phone,
    name: client.name, email: client.email, pinSet: isNew || undefined });
}

/** POST /api/s/pin { phone, token, pin } — the client's own device sets / changes the PIN */
async function handlePinSet(env, studio, b) {
  if (!studio.settings.pinLogin) return err('not_found', 404);
  const client = await ownClient(env, studio, b);
  if (!client) return err('token', 401);
  const pin = String(b.pin || '');
  if (!PIN_RE.test(pin)) return err('pin');
  await setPin(env, studio.id, client.phone, pin);
  return json({ ok: true });
}

/* ── codes ── */
async function findCode(env, studioId, code, phone, count, now = Date.now()) {
  const c = await env.STUDIO_DB.prepare('SELECT * FROM codes WHERE studio_id = ? AND code = ? AND active = 1').bind(studioId, code).first();
  if (!c || (c.valid_to && c.valid_to < now)) return { error: 'code' };
  if (c.uses_left !== null && c.uses_left < count) return { error: 'code_used' };
  if (c.per_client !== null) {
    const used = await env.STUDIO_DB.prepare(
      "SELECT COUNT(*) AS n FROM bookings WHERE studio_id = ? AND phone = ? AND code = ? AND (status <> 'canceled' OR late_cancel = 1)",
    ).bind(studioId, phone, c.code).first();
    if ((used ? used.n : 0) + count > c.per_client) return { error: 'code_used' };
  }
  return { code: c };
}
function codeOut(c) { return { code: c.code, label: c.label, expires: c.valid_to || null, usesLeft: c.uses_left }; }

/* ── Viber (the shared outbox) ── */
const BG_DAYS = ['неделя', 'понеделник', 'вторник', 'сряда', 'четвъртък', 'петък', 'събота'];
function whenText(ms, tz) {
  const { ymd, hm } = zonedParts(ms, tz);
  const [y, m, d] = ymd.split('-').map(Number);
  return { day: `${BG_DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}, ${ymd.slice(8)}.${ymd.slice(5, 7)}`, hm, ymd };
}
const outKey = (at, id, kind) => `xbody:out:${String(Math.floor(at)).padStart(13, '0')}:${id}:${kind}`;
function viberOn(env, studio) { return Boolean(env.page_content) && studio.settings.viber && env.STUDIO_VIBER !== 'off'; }

/** event 'gone': the hour was deleted quietly — its reminders go, nothing is sent.
 *  a booking's messages: now, the evening before (19:00) and 2 h before (only 08:00–21:00); old reminders go */
async function viberBooking(env, studio, event, b, now = Date.now()) {
  if (!viberOn(env, studio)) return;
  const kv = env.page_content;
  const st = studio.settings;
  const id = `s${b.id}`;
  const w = whenText(b.start_ms, st.timezone);
  const first = String(b.name || '').trim().split(/\s+/)[0];
  const hi = first ? `Здравейте, ${first}!` : 'Здравейте!';
  const at = `${w.day} от ${w.hm} ч.`;
  const where = st.address ? ` (${st.address})` : '';
  const sign = `\n— ${st.brand.name}`;
  const free = st.rules.freeCancelHours;
  const msgs = [];
  if (event === 'gone') { /* nothing to say */ }
  else if (event === 'canceled') msgs.push({ kind: 'canceled', at: now, text: `${hi} Часът Ви в ${st.brand.name} за ${at} е отказан.${sign}` });
  else {
    msgs.push({ kind: event === 'moved' ? 'moved' : 'booked', at: now, text: event === 'moved'
      ? `${hi} Часът Ви в ${st.brand.name}${where} е преместен за ${at}${sign}`
      : `${hi} Вашият час в ${st.brand.name}${where} е запазен: ${at}${free ? ` Промяна или отказ — безплатно до ${free} ч преди часа, в приложението.` : ''}${sign}` });
    const prev = zonedMs(new Date(Date.parse(`${w.ymd}T12:00:00Z`) - 864e5).toISOString().slice(0, 10), '19:00', st.timezone);
    if (prev > now + 30 * 60e3 && b.start_ms - prev > 6 * 3600e3) {
      msgs.push({ kind: 'eve', at: prev, text: `${hi} Напомняне: утре (${at}) Ви очакваме в ${st.brand.name}${where}.${sign}` });
    }
    const soon = b.start_ms - 2 * 3600e3;
    const h = Number(zonedParts(soon, st.timezone).hm.slice(0, 2));
    if (soon > now + 15 * 60e3 && h >= 8 && h < 21) {
      msgs.push({ kind: 'soon', at: soon, text: `${hi} Напомняне: днес от ${w.hm} ч. е Вашият час в ${st.brand.name}.${sign}` });
    }
  }
  try {
    const old = JSON.parse((await kv.get(`xbody:outidx:${id}`)) || '[]');
    await Promise.all((Array.isArray(old) ? old : []).map((k) => kv.delete(k)));
    const keep = [];
    for (const m of msgs) {
      const key = outKey(m.at, id, m.kind);
      await kv.put(key, JSON.stringify({ to: b.phone, text: m.text, tries: 0 }), { expirationTtl: Math.max(86400, Math.ceil((m.at - now) / 1000) + 3 * 86400) });
      if (m.kind === 'eve' || m.kind === 'soon') keep.push(key);
    }
    if (keep.length) await kv.put(`xbody:outidx:${id}`, JSON.stringify(keep), { expirationTtl: 400 * 86400 });
    else await kv.delete(`xbody:outidx:${id}`);
  } catch (e) {
    console.warn('[studio-viber] queue failed:', e.message);
  }
}

/* ── availability ── */
/* the hours taken elsewhere: the studio's Google Calendar and, for XBODY Burgas while Acuity still takes bookings,
   every hour of our schedule that Acuity no longer offers (booked there) — so the two never give the same hour */
let acuityFree = null;   // set per request by the worker: (ym, acu) → { 'YYYY-MM-DD': ['…T08:00:00+0200', …] } | null
/** which Acuity calendar a studio mirrors: { calendar, type } ('' = the worker's default, XBODY Burgas) */
const acuOf = (studio) => ({ calendar: studio.settings.acuityCalendar || '', type: studio.settings.acuityType || '' });
/* XBODY Burgas: the client's own hours booked in Acuity (xbody.html, Acuity's page, the studio) — shown in "my hours"
   with the app's ones, cancelled / moved through Acuity. Set per request by the worker:
   { list(email, phone, acu) → [{ id, datetime, canceled, canCancel, canMove }] | null, cancel(email, phone, id, acu),
     move(email, phone, id, iso, acu) } — acu: acuOf(studio) */
let acuityClient = null;
let moveHook = null;     // set per request by the worker: a client's parcel → the one-time link of Nutriin (menu-move.js)
let aiHook = null;       // set per request by the worker: prompt → the model's text (Gemini Flash, the daily budget checked)
async function busyForMonth(env, studio, ym, cal = null) {
  const google = await googleBusy(env, studio, ym, gcalBusy(studio.settings, cal));
  return acuityHere(studio.settings, cal) ? google.concat(await acuityBusy(studio, ym)) : google;
}
async function acuityBusy(studio, ym) {
  if (!acuityFree) throw new Error('acuity: not wired');
  const free = await acuityFree(ym, acuOf(studio));
  if (!free) throw new Error('acuity: no answer');
  const st = studio.settings;
  const have = new Set(Object.values(free).flat().map((t) => `${String(t).slice(0, 10)} ${String(t).slice(11, 16)}`));
  const out = [];
  for (const [day, list] of Object.entries(slotsForMonth({ ...st, rules: { ...st.rules, minNoticeMin: 0 } }, ym, []))) {
    for (const hm of list) {
      if (have.has(`${day} ${hm}`)) continue;
      const start = zonedMs(day, hm, st.timezone);
      out.push({ start, end: start + st.slot.minutes * 60e3 });
    }
  }
  return out;
}
async function googleBusy(env, studio, ym, cal) {
  if (!cal) return [];
  const key = `studio:busy:${studio.id}:${ym}${cal === studio.settings.google.calendarId ? '' : ':' + cal}`;
  if (env.page_content) {
    const hit = await env.page_content.get(key).catch(() => null);
    if (hit) return JSON.parse(hit);
  }
  const tz = studio.settings.timezone;
  const [y, m] = ym.split('-').map(Number);
  const from = zonedMs(`${ym}-01`, '00:00', tz);
  const to = zonedMs(new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10), '00:00', tz);
  const busy = await readBusy(env, studio, cal, from, to, tz);
  await watchGoogle(env, studio);
  if (env.page_content) await env.page_content.put(key, JSON.stringify(busy), { expirationTtl: BUSY_TTL }).catch(() => {});
  return busy;
}

/* ── an hour deleted in Google Calendar is deleted here too, and the client is not messaged. Two ways, neither polls:
      1. Google calls /api/s/google-hook when the calendar changes; a minute later (so its „Отмяна“ is respected) one
         request reads what was deleted. The subscription is renewed when the free hours are read — no cron.
      2. every read of the busy times brings the deleted events along (the same request) — if a call was missed.
   Only an event Google itself says is deleted counts: a calendar that is unshared, changed or not answering deletes nothing. ── */
const GONE_WAIT = 60e3;
async function readBusy(env, studio, cal, from, to, tz) {
  const gone = [];
  const busy = await busyTimes(env, cal, from, to, tz, gone);
  await dropGone(env, studio, gone).catch((e) => console.warn('[studio] google deleted:', e.message));   // never in the way of a booking
  return busy;
}
/** the hours of these deleted events (ahead, or from the last 24 h) are canceled → { dropped, fresh: deleted just now, still waiting } */
async function dropGone(env, studio, gone) {
  const now = Date.now();
  const at = new Map(gone.map((g) => [g.id, g.updated]));
  const ids = [...at.keys()];
  let dropped = 0, fresh = 0;
  for (let i = 0; i < ids.length; i += 90) {
    const part = ids.slice(i, i + 90);
    const rows = (await env.STUDIO_DB.prepare(`SELECT * FROM bookings WHERE studio_id = ? AND status = 'booked' AND start_ms > ? AND gcal_event IN (${part.map(() => '?').join(',')})`)
      .bind(studio.id, now - 864e5, ...part).all()).results || [];
    for (const bk of rows) {
      if (at.get(bk.gcal_event) > now - GONE_WAIT) { fresh++; continue; }
      const r = await env.STUDIO_DB.prepare("UPDATE bookings SET status = 'canceled', changed_at = ? WHERE id = ? AND status = 'booked'").bind(now, bk.id).run();
      if (!r.meta || !r.meta.changes) continue;
      await giveBack(env, studio, bk);
      await viberBooking(env, studio, 'gone', bk);
      dropped++;
    }
  }
  if (dropped) await bumpRev(env, studio.id);
  return { dropped, fresh };
}
const googleCals = (st) => [...new Set([st.google.calendarId, ...st.calendars.map((c) => c.calendarId)].filter(Boolean))];
const watchKey = (studioId, cal) => `studio:gwatch:${studioId}:${cal}`;
const watchMemo = new Map();   // key → not looked at again before (ms), on this isolate
async function watchGoogle(env, studio) {
  const host = list(env.STUDIO_LANDING_HOSTS)[0];
  if (!host || !env.page_content || !env.PLAN_QUEUE) return;
  const now = Date.now();
  for (const cal of googleCals(studio.settings)) {
    const key = watchKey(studio.id, cal);
    if (watchMemo.get(key) > now) continue;
    watchMemo.set(key, now + 3600e3);
    try {
      const rec = JSON.parse((await env.page_content.get(key)) || 'null');
      if (rec && rec.next > now) continue;
      const secret = (rec && rec.secret) || randomToken(16);   // kept on a renewal: the last calls of the old subscription are good too
      let next = now + 6 * 3600e3;   // refused: again in 6 hours
      try {
        // kept first: Google's calls may come before its answer is read
        await env.page_content.put(key, JSON.stringify({ secret, next }), { expirationTtl: 60 * 86400 });
        const end = await watchCalendar(env, cal, randomToken(16), `https://${host}/api/s/google-hook`, `${studio.id}|${secret}|${cal}`);
        next = Math.max(next, end - Math.min(3 * 864e5, (end - now) / 3));
        await env.page_content.put(key, JSON.stringify({ secret, next }), { expirationTtl: 60 * 86400 });
      } catch (e) { console.warn('[studio] google watch failed:', e.message); }
    } catch (e) { console.warn('[studio] google watch:', e.message); }
  }
}
const hookMemo = new Map();   // studio + calendar → a look is already on its way until (ms)
/** POST /api/s/google-hook — Google's call: no body, only "this calendar changed" */
async function handleGoogleHook(env, request) {
  const [studio, secret, cal] = String(request.headers.get('X-Goog-Channel-Token') || '').split('|');
  const ok = json({ ok: true });
  if (request.headers.get('X-Goog-Resource-State') === 'sync' || !/^[a-z0-9-]{2,40}$/.test(studio) || !/^[0-9a-f]{32}$/.test(secret || '') || !cal || !env.page_content || !env.PLAN_QUEUE) return ok;
  const key = watchKey(studio, cal);
  if (hookMemo.get(key) > Date.now()) return ok;   // several changes in a row: one look
  const rec = JSON.parse((await env.page_content.get(key)) || 'null');
  if (!rec || rec.secret !== secret) return ok;
  await env.PLAN_QUEUE.send({ type: 'studio_google', jobId: 'google-' + studio, studio, cal }, { delaySeconds: GONE_WAIT / 1000 + 5 });
  hookMemo.set(key, Date.now() + GONE_WAIT - 5e3);
  return ok;
}
/** the queue's message (worker.entry.js queue()) → what happened */
export async function studioGoogle(env, m) {
  const studio = await loadStudio(env, m.studio);
  if (!studio || !googleCals(studio.settings).includes(m.cal)) return 'off';
  const r = await dropGone(env, studio, await deletedSince(env, m.cal, Date.now() - 3600e3));
  if (r.fresh && (m.n || 0) < 5) await env.PLAN_QUEUE.send({ ...m, n: (m.n || 0) + 1 }, { delaySeconds: GONE_WAIT / 1000 + 5 });
  return `deleted ${r.dropped}${r.fresh ? `, waiting ${r.fresh}` : ''}`;
}

async function bookedBetween(env, studio, from, to, exceptId = '', cal = null) {
  const c = inCal(studio.settings, cal, 'b');
  const r = await env.STUDIO_DB.prepare(
    `SELECT b.id, b.start_ms AS start, b.end_ms AS end FROM bookings b WHERE b.studio_id = ? AND b.status = 'booked' AND b.start_ms < ? AND b.end_ms > ? AND b.id <> ?${c.sql}`,
  ).bind(studio.id, to, from, exceptId, ...c.args).all();
  return r.results || [];
}

async function handleAvailability(env, ctx, studio, url) {
  const ym = String(url.searchParams.get('month') || '');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym)) return err('month');
  const rev = env.page_content ? (await env.page_content.get(`studio:rev:${studio.id}`).catch(() => '')) || '0' : '0';
  const svc = serviceOf(studio.settings, url.searchParams.get('service'));
  const cacheKey = new Request(`https://studio-cache.invalid/${studio.id}/${ym}/${studio.version}/${rev}${svc ? '/' + svc.id : ''}`);
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  if (cache) {
    const hit = await cache.match(cacheKey).catch(() => null);
    if (hit) return new Response(hit.body, { status: 200, headers: { ...CORS, 'Cache-Control': 'public, max-age=30' } });
  }
  const st = stFor(studio.settings, svc);
  const [y, m] = ym.split('-').map(Number);
  const from = zonedMs(`${ym}-01`, '00:00', st.timezone) - 864e5;
  const to = zonedMs(new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10), '00:00', st.timezone) + 864e5;
  let busy = [];
  let calendarOk = true;
  const cal = calOf(studio.settings, svc);
  try { busy = await busyForMonth(env, studio, ym, cal); } catch (e) { calendarOk = false; console.warn('[studio] google busy failed:', e.message); }
  const taken = [...(await bookedBetween(env, studio, from, to, '', cal)), ...busy];
  const body = JSON.stringify({ month: ym, days: calendarOk ? slotsForMonth(st, ym, taken) : {}, calendarOk, at: Date.now() });
  const resp = new Response(body, { status: 200, headers: { ...CORS, 'Cache-Control': 'public, max-age=30' } });
  if (cache && calendarOk) ctx.waitUntil(cache.put(cacheKey, new Response(body, { headers: { 'Cache-Control': `public, max-age=${AVAIL_TTL}` } })).catch(() => {}));
  return resp;
}

/* ── booking ── */
/** 'YYYY-MM-DD HH:MM' (the studio's clock) → ms of an hour the studio offers and a client may book now, or null */
function startOf(st, t, now) {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})$/.exec(String(t || ''));
  if (!m) return null;
  const ms = zonedMs(m[1], m[2], st.timezone);
  return isOfferedStart(st, ms) && inWindow(st, ms, now) ? ms : null;
}

const WD = ['неделя', 'понеделник', 'вторник', 'сряда', 'четвъртък', 'петък', 'събота'];
const MON = ['януари', 'февруари', 'март', 'април', 'май', 'юни', 'юли', 'август', 'септември', 'октомври', 'ноември', 'декември'];
/** "четвъртък, 12 ноември, 08:00" in the studio's time */
function hourLabel(st, ms) {
  const p = zonedParts(ms, st.timezone);
  const d = new Date(p.ymd + 'T12:00:00Z');
  return `${WD[d.getUTCDay()]}, ${d.getUTCDate()} ${MON[d.getUTCMonth()]}, ${p.hm}`;
}

/** POST /api/s/push — this phone's push token (studio app 1.2+): { phone, token (the client's), push, on } */
/** POST /api/s/inbox { phone, token, seen?: id, use?: id, optin?: bool } — the client's offers and gifts; marks one seen /
 *  used, or keeps their yes / no to offers as phone notifications; always answers with what runs for them now */
/* ── pictures (logo, banners, services' photos, cards' photos): cost-aware.
   A picture's address carries its version (&v=), so it never changes: the browser keeps it a year, and the worker keeps it
   in Cloudflare's edge cache (caches.default) — a repeat from any phone near that data centre costs no KV read and no work.
   New uploads are kept in KV as raw bytes (no base64 decoding when served); older ones (JSON with base64) are still read. ── */
const b64bytes = (b64) => { const t = atob(b64), u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return u; };
const sniffType = (u) => (u[0] === 0x89 && u[1] === 0x50 ? 'image/png' : u[0] === 0xff && u[1] === 0xd8 ? 'image/jpeg' : u[0] === 0x52 && u[1] === 0x49 && u[8] === 0x57 ? 'image/webp' : '');
/** a picture from a data URL: its bytes, or null when it is not one (or is too big) */
const pictureBytes = (v) => {
  const m = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(v || ''));
  if (!m || m[2].length > 760000) return null;
  const u = b64bytes(m[2]);
  return sniffType(u) === m[1] ? u : null;
};
async function readPicture(env, key) {
  if (!env.page_content) return null;
  const raw = await env.page_content.get(key, 'arrayBuffer');
  if (raw == null) return null;
  if (typeof raw === 'string') { const v = JSON.parse(raw); return { type: v.type, bytes: b64bytes(v.b64), crop: v.crop }; }
  const u = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  if (u[0] === 0x7b) { const v = JSON.parse(new TextDecoder().decode(u)); return { type: v.type, bytes: b64bytes(v.b64), crop: v.crop }; }   // the older JSON form
  const type = sniffType(u);
  return type ? { type, bytes: u } : null;
}
async function servePicture(env, ctx, request, url, path, id) {
  const q = (k) => String(url.searchParams.get(k) || '');
  let key = '';
  if (path === 'logo') key = `studio:logo:${id}`;
  else if (path === 'card-photo') { if (/^[a-z0-9-]{1,24}$/.test(q('card'))) key = `studio:cardimg:${id}:${q('card')}`; }
  else if (['banner', 'svc'].includes(q('kind')) && /^[a-z0-9-]{1,24}$/.test(q('id')) && /^[0-3]$/.test(q('n') || '0')) key = `studio:img:${id}:${q('kind')}:${q('id')}:${q('n') || '0'}`;   // svc n=3: its icon
  else if (q('kind') === 'spec' && /^[0-9a-f]{10}$/.test(q('id')) && /^\d$/.test(q('n')) && Number(q('n')) < SHOTS) key = `studio:img:${id}:spec:${q('id')}:${q('n')}`;   // the specialist's page
  if (!key) return new Response('', { status: 404, headers: CORS });
  if (path === 'image' && q('o') === '1') {   // the original + its framing, as JSON (the admin's editor; rare, never cached)
    const v = await readPicture(env, key + ':o');
    if (!v) return new Response('', { status: 404, headers: CORS });
    let bin = ''; for (let i = 0; i < v.bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, v.bytes.subarray(i, i + 0x8000));
    return new Response(JSON.stringify({ dataUrl: `data:${v.type};base64,${btoa(bin)}`, crop: v.crop || null }), { headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  }
  const cache = q('v') && typeof caches !== 'undefined' ? caches.default : null;   // only a versioned address is cached
  if (cache) { const hit = await cache.match(request).catch(() => null); if (hit) return hit; }
  const v = (path === 'image' && q('t') === '1' && (await readPicture(env, key + ':t'))) || (await readPicture(env, key));   // the small copy, else the picture
  if (!v) return new Response('', { status: 404, headers: CORS });
  const res = new Response(v.bytes, { headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': v.type, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' } });
  if (cache && ctx && ctx.waitUntil) ctx.waitUntil(cache.put(request, res.clone()).catch(() => {}));
  return res;
}

async function handleInbox(env, studio, b) {
  const client = await ownClient(env, studio, b);
  if (!client) return err('token', 401);
  if (b.seen) await clientPromoSeen(env, studio, client.phone, b.seen, 'seen');
  if (b.use) await clientPromoSeen(env, studio, client.phone, b.use, 'use');
  if (typeof b.optin === 'boolean') await clientPromoOptin(env, studio, client.phone, b.optin);
  return json(await clientInbox(env, studio, client.phone));
}

async function handlePush(env, studio, b) {
  const client = await ownClient(env, studio, b);
  if (!client) return err('token', 401);
  const os = b.os === 'android' ? 'android' : 'ios';   // an Android app sends os: 'android' (its FCM token); older iPhone apps send none
  if (!(await savePushToken(env, studio.id, client.phone, b.push, b.on !== false, os))) return err('push');
  return json({ ok: true, live: os === 'android' ? fcmReady(env) : apnsReady(env) });
}

/** the phone's activity for the trainer (activity.js): the app sends it only before a booked hour; „Спри“ deletes it */
async function handleActivity(env, studio, path, b, ctx) {
  const client = await ownClient(env, studio, b);
  if (!client) return err('token', 401);
  if (path === 'activity-off') {
    await forgetActivity(env, studio, client.phone);
    await forgetPhone(env, studio.id, client.phone);   // „Моето меню“ has the averages
    ctx.waitUntil(toTablet(studio, client, { forget: true }));
    return json({ ok: true });
  }
  if (!studio.settings.activity) return err('off', 403);
  const os = b.os === 'ios' || b.os === 'android' ? b.os : '';
  // a send the client did not start (marked auto): kept only before a booked hour
  // — from 3 hours before it to 15 minutes after its start, as the consent says; otherwise answered and dropped
  if (b.auto === true || b.auto === 'true' || b.auto === 'Yes') {
    const now = Date.now();
    const near = await env.STUDIO_DB.prepare("SELECT 1 AS y FROM bookings WHERE studio_id = ? AND phone = ? AND status = 'booked' AND start_ms <= ? AND start_ms >= ? LIMIT 1")
      .bind(studio.id, client.phone, now + 3 * 3600e3, now - 15 * 60e3).first();
    if (!near) return json({ ok: true, skipped: 'no_hour' });
    // after „Спри и изтрий“ nothing marked auto comes back until the app itself sends again (connecting again)
    const had = await env.STUDIO_DB.prepare('SELECT 1 AS y FROM client_activity WHERE studio_id = ? AND phone = ? LIMIT 1').bind(studio.id, client.phone).first();
    if (!had) return json({ ok: true, skipped: 'stopped' });
  }
  const r = await saveActivity(env, studio, client.phone, b.data, { checkin: b.checkin === true || b.checkin === 1 || b.checkin === 'true' || b.checkin === 'Yes', os });   // the iPhone shortcut may send checkin as text
  ctx.waitUntil(toTablet(studio, client, r));   // the studio's tablet (XEMS) takes it with its inbox poll
  return json({ ok: r.ok, at: r.at, kept: r.kept || undefined });
}

/** the client's cards: ask for one (cash / the card as the guarantee), take a request back, "no card for this service" */
async function handleClientCard(env, studio, path, b) {
  const client = await ownClient(env, studio, b);
  if (!client) return err('token', 401);
  const deps = { stripe, newId, hasStripe, cardLive };
  try {
    if (path === 'card-skip') {
      const svc = String(b.service || '');
      if (!/^[a-z0-9-]{0,24}$/.test(svc)) return err('service');
      await cardSkip(env, studio, client.phone, svc);
      return json({ ok: true, noAsk: await cardSkips(env, studio, client.phone) });
    }
    const r = path === 'card-request' ? await clientCardRequest(env, studio, client, b, deps)
      : path === 'card-guarantee' ? await clientCardGuarantee(env, studio, client, b, deps)
      : await clientCardCancel(env, studio, client, b);
    return r.error ? err(r.error, r.status) : json(r);
  } catch (e) {
    console.error('[studio] card failed:', e.message);
    return err('stripe', 502);
  }
}

function readWho(b) {
  return {
    phone: normPhone(b.phone),
    name: String(b.name || '').trim().slice(0, 80),
    email: String(b.email || '').trim().toLowerCase().slice(0, 120),
    token: String(b.token || '').slice(0, 64),
  };
}

/** POST /api/s/guarantee — the card for these hours: the saved one (this device's), else a new SetupIntent */
async function handleGuarantee(env, studio, b) {
  if (!hasStripe(studio)) return err('no_stripe', 503);
  const who = readWho(b);
  if (!who.phone || !who.name) return err('who');
  const times = (Array.isArray(b.times) ? b.times : []).slice(0, MAX_TIMES).map(String);
  if (!times.length) return err('times');
  const client = await getClient(env, studio.id, who.phone);
  if (!b.newCard && client && client.card_pm && (await tokenOk(client, who.token))) {
    try {
      const pm = await stripe(env, studio, 'GET', `payment_methods/${client.card_pm}`, {});
      if (pm.customer === client.stripe_customer && cardLive(pm.card)) {
        return json({ saved: { brand: pm.card.brand, last4: pm.card.last4 }, price: studio.settings.price });
      }
    } catch (e) { console.warn('[studio] saved card check failed:', e.message); }
  }
  try {
    let customer = client && client.stripe_customer;
    if (!customer) {
      const c = await stripe(env, studio, 'POST', 'customers', { name: who.name, phone: who.phone, email: who.email || undefined, 'metadata[studio]': studio.id });
      customer = c.id;
    }
    const si = await stripe(env, studio, 'POST', 'setup_intents', {
      customer, usage: 'off_session', 'payment_method_types[]': 'card',
      description: `${studio.settings.brand.name} — гаранция за ${times.length} ч.`,
      'metadata[studio]': studio.id, 'metadata[phone]': who.phone, 'metadata[times]': times.join(','),
    });
    return json({ clientSecret: si.client_secret, publishableKey: studio.secrets.pk, price: studio.settings.price });
  } catch (e) {
    console.error('[studio] guarantee failed:', e.message);
    return err('stripe', 502);
  }
}

/** POST /api/s/book { phone, name, email?, times[], code?, setupIntent?, useSaved?, token?, terms? } */
async function handleBook(env, ctx, studio, b) {
  const svc = serviceOf(studio.settings, b.service);
  const st = stFor(studio.settings, svc);
  const now = Date.now();
  const who = readWho(b);
  if (!who.phone || !who.name) return err('who');
  const raw = (Array.isArray(b.times) ? b.times : []).slice(0, MAX_TIMES).map(String);
  if (!raw.length) return err('times');
  const starts = raw.map((t) => ({ t, ms: startOf(st, t, now) }));
  let client = await getClient(env, studio.id, who.phone);
  if (!client && !b.terms) return err('terms', 403);
  if (!client && st.pinLogin && !PIN_RE.test(String(b.pin || ''))) return err('pin_required', 403);
  if (b.terms && typeof b.termsText === 'string' && b.termsText.length > 20 && env.page_content) {
    // the legal record of the consent: WHEN and to WHICH exact text (kept by its hash; the same text is stored once)
    const text = b.termsText.slice(0, 12000);
    const hash = String(await sha256(text)).slice(0, 16);
    await env.page_content.put(`studio:terms:${studio.id}:${hash}`, text);
    await env.page_content.put(`studio:consent:${studio.id}:${who.phone}`, JSON.stringify({ at: now, hash, name: who.name, ver: String(b.termsVer || '').slice(0, 20) }));
  }
  const ok = starts.filter((x) => x.ms);
  const failed = starts.filter((x) => !x.ms).map((x) => ({ time: x.t, error: 'not_offered' }));
  if (!ok.length) return json({ booked: [], failed }, 409);

  // the client's limits: hours ahead, hours a day (a day's limit is per calendar: a training and a procedure the same day)
  const cal = calOf(st, svc);
  const mc = inCal(st, cal, 'b');
  const mine = (await env.STUDIO_DB.prepare("SELECT b.start_ms FROM bookings b WHERE b.studio_id = ? AND b.phone = ? AND b.status = 'booked' AND b.start_ms > ?")
    .bind(studio.id, who.phone, now).all()).results || [];
  if (mine.length + ok.length > st.rules.maxUpcoming) return json({ error: 'max_upcoming', max: st.rules.maxUpcoming }, 409);
  const mineHere = mc.sql ? (await env.STUDIO_DB.prepare(`SELECT b.start_ms FROM bookings b WHERE b.studio_id = ? AND b.phone = ? AND b.status = 'booked' AND b.start_ms > ?${mc.sql}`)
    .bind(studio.id, who.phone, now, ...mc.args).all()).results || [] : mine;
  const perDay = {};
  for (const x of [...mineHere.map((r) => r.start_ms), ...ok.map((x) => x.ms)]) {
    const d = zonedParts(x, st.timezone).ymd;
    perDay[d] = (perDay[d] || 0) + 1;
    if (perDay[d] > st.rules.maxPerDay) return json({ error: 'max_per_day', max: st.rules.maxPerDay, day: d }, 409);
  }

  // the client's cards first (the one chosen, else the one that ends soonest); an hour beyond them: the single price
  const service = svc ? svc.id : '';
  const onCard = ok.map(() => null);
  if (st.cards.length && client && (await tokenOk(client, who.token))) {
    const order = ok.map((x, i) => ({ ms: x.ms, i })).sort((a, z) => a.ms - z.ms);
    const pick = await pickCards(env, studio, who.phone, service, order.map((o) => o.ms), b.useCard === 'none' || b.useCard === false ? 'none' : String(b.useCard || ''));
    order.forEach((o, k) => { onCard[o.i] = pick[k]; });
  }
  const allOnCard = onCard.every(Boolean);

  // the code (the studio's own), then the card
  let code = null;
  if (b.code) {
    const r = await findCode(env, studio.id, String(b.code).trim().slice(0, 40), who.phone, ok.length, now);
    if (r.error) return json({ error: r.error }, 400);
    code = r.code;
  }
  const need = guaranteeOf(studio);
  let card = null;
  if ((need === 'card' || (need === 'card_or_code' && !code)) && !allOnCard) {   // hours on the client's card need no guarantee
    if (b.useSaved && client && client.card_pm && (await tokenOk(client, who.token))) {
      card = { pm: client.card_pm, last4: client.card_last4, brand: client.card_brand, customer: client.stripe_customer };
    } else if (/^seti_\w+$/.test(String(b.setupIntent || ''))) {
      try {
        const si = await stripe(env, studio, 'GET', `setup_intents/${b.setupIntent}`, { 'expand[]': 'payment_method' });
        const chosen = String((si.metadata && si.metadata.times) || '').split(',');
        const good = si.status === 'succeeded' && si.metadata && si.metadata.studio === studio.id && si.metadata.phone === who.phone &&
          !si.metadata.used && ok.every((x) => chosen.includes(x.t)) && now / 1000 - (si.created || 0) < 3600;
        const pm = si.payment_method;
        if (good && pm && pm.card) card = { pm: pm.id, last4: pm.card.last4, brand: pm.card.brand, customer: si.customer, si: si.id };
      } catch (e) {
        console.error('[studio] setup intent check failed:', e.message);
        return err('stripe', 502);
      }
    }
    if (!card) return err('card_required', 402);
  }

  // Google: the hours checked live (a busy calendar never lets a booking through)
  let busy = [];
  const gBusy = gcalBusy(st, cal);
  if (gBusy) {
    try {
      busy = await readBusy(env, studio, gBusy, Math.min(...ok.map((x) => x.ms)) - 864e5, Math.max(...ok.map((x) => x.ms)) + 864e5, st.timezone);
    } catch (e) {
      console.error('[studio] google check failed:', e.message);
      return err('calendar', 503);
    }
  }
  if (acuityHere(st, cal)) {   // XBODY Burgas: an hour taken in Acuity meanwhile is not booked here
    try {
      for (const ym of [...new Set(ok.map((x) => zonedParts(x.ms, st.timezone).ymd.slice(0, 7)))]) busy = busy.concat(await acuityBusy(studio, ym));
    } catch (e) { console.error('[studio] acuity check failed:', e.message); return err('calendar', 503); }
  }

  // each hour: in its calendar only when that is free (with the buffer) and the client holds nothing that overlaps
  const len = st.slot.minutes * 60000;
  const booked = [];
  for (const [i, x] of ok.entries()) {
    if (!isFree(st, x.ms, busy)) { failed.push({ time: x.t, error: 'taken' }); continue; }
    const byCode = code && !onCard[i];   // an hour on a card does not spend the code
    if (byCode && code.uses_left !== null) {   // one use of the code, taken before the hour (given back if the hour fails)
      const u = await env.STUDIO_DB.prepare('UPDATE codes SET uses_left = uses_left - 1 WHERE studio_id = ? AND code = ? AND uses_left > 0')
        .bind(studio.id, code.code).run();
      if (!u.meta || !u.meta.changes) { failed.push({ time: x.t, error: 'code_used' }); continue; }
    }
    const id = newId();
    const g = onCard[i] ? null : card;
    const res = await insertHour(env, studio, st, cal, { id, start: x.ms, end: x.ms + len, phone: who.phone, name: who.name, code: byCode ? code.code : '',
      card_pm: g ? g.pm : '', card_last4: g ? g.last4 : '', customer: g ? g.customer : '', source: 'app', now });
    if (res === 'ok') {
      await saveMeta(env, studio, id, svc, Boolean(onCard[i]));
      if (onCard[i]) await useCard(env, studio, id, onCard[i], service);
      booked.push({ id, time: x.t, start_ms: x.ms, end_ms: x.ms + len, phone: who.phone, name: who.name, code: byCode ? code.code : '', card_last4: g ? g.last4 : '', onCard: Boolean(onCard[i]), cal });
    } else {
      failed.push({ time: x.t, error: res });
      if (byCode && code.uses_left !== null) await env.STUDIO_DB.prepare('UPDATE codes SET uses_left = uses_left + 1 WHERE studio_id = ? AND code = ?').bind(studio.id, code.code).run();
    }
  }
  const codeN = booked.filter((x) => x.code).length;

  // the client: kept (name, card, code); a device token on the first booking. Only the client's own device (or a new
  // client) changes the name and e-mail: the e-mail receives login codes, so an unproven device must not redirect it.
  const isNewClient = !client;
  if (!client || (await tokenOk(client, who.token))) await upsertClient(env, studio.id, who.phone, who);
  if (isNewClient && st.pinLogin && booked.length) await setPin(env, studio.id, who.phone, String(b.pin));
  if (card && booked.length) {
    await env.STUDIO_DB.prepare('UPDATE clients SET stripe_customer = ?, card_pm = ?, card_brand = ?, card_last4 = ? WHERE studio_id = ? AND phone = ?')
      .bind(card.customer, card.pm, card.brand, card.last4, studio.id, who.phone).run();
    if (card.si) await stripe(env, studio, 'POST', `setup_intents/${card.si}`, { 'metadata[used]': '1' }).catch(() => {});
  }
  if (code && booked.length) await env.STUDIO_DB.prepare('UPDATE clients SET code = ? WHERE studio_id = ? AND phone = ?').bind(code.code, studio.id, who.phone).run();
  client = await getClient(env, studio.id, who.phone);
  let token;
  if (booked.length && !(await tokenOk(client, who.token)) && JSON.parse(client.token_hash || '[]').length === 0) {
    token = await issueToken(env, studio.id, who.phone);   // a new client: this device is theirs
  }

  if (booked.length) {
    await bumpRev(env, studio.id);
    ctx.waitUntil((async () => {
      for (const bk of booked) {
        await viberBooking(env, studio, 'booked', bk);
        if (gcalWrite(st, cal)) {
          try {
            const ev = await addEvent(env, gcalWrite(st, cal), bk, st.brand.name, await calNotes(env, studio, bk));
            await env.STUDIO_DB.prepare('UPDATE bookings SET gcal_event = ? WHERE id = ?').bind(ev, bk.id).run();
          } catch (e) { console.warn('[studio] google event failed:', e.message); }
        }
      }
    })());
  }
  const login = booked.length && !token && !(await tokenOk(client, who.token)) ? (st.pinLogin ? ['pin'] : loginChannels(env, studio, client)) : undefined;
  return json({
    booked: booked.map((x) => ({ id: x.id, time: x.time, ...(x.onCard ? { onCard: true } : {}) })),
    failed,
    token,
    login,   // the hours are the client's, but this device is not yet: the app offers the code
    card: card && booked.some((x) => !x.onCard) ? { brand: card.brand, last4: card.last4 } : undefined,
    code: code && codeN ? codeOut({ ...code, uses_left: code.uses_left === null ? null : code.uses_left - codeN }) : undefined,
    cards: booked.some((x) => x.onCard) ? await cardsOf(env, studio, who.phone) : undefined,
  }, booked.length || !failed.length ? 200 : 409);
}

/** POST /api/s/code { phone, code } — is this code good here? */
async function handleCode(env, studio, b) {
  const phone = normPhone(b.phone);
  const code = String(b.code || '').trim().slice(0, 40);
  if (!phone || !/^[\p{L}\p{N}_-]{2,40}$/u.test(code)) return err('code');
  const r = await findCode(env, studio.id, code, phone, 1);
  return r.error ? err(r.error) : json({ ok: true, ...codeOut(r.code) });
}

/* ── the client's own hours (this device's token) ── */
async function ownClient(env, studio, b) {
  const who = readWho(b);
  const client = who.phone ? await getClient(env, studio.id, who.phone) : null;
  return (await tokenOk(client, who.token)) ? client : null;
}

/** POST /api/s/profile { phone, token, name, email } — the client's own device corrects the name / e-mail */
async function handleProfile(env, studio, b) {
  const client = await ownClient(env, studio, b);
  if (!client) return err('token', 401);
  const who = readWho(b);
  if (who.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(who.email)) return err('email');
  await env.STUDIO_DB.prepare('UPDATE clients SET name = ?, email = ? WHERE studio_id = ? AND phone = ?')
    .bind(who.name || client.name, who.email, studio.id, client.phone).run();
  return json({ ok: true });
}

async function handleMine(env, studio, b) {
  const client = await ownClient(env, studio, b);
  if (!client) return err('token', 401);
  const byName = studio.settings.menu === 'named';
  studio = await forClient(env, studio, client.phone);
  const st = studio.settings;
  const mode = b.food === true && !byName ? await throughFood(env, studio, client.phone) : await hoursMode(env, studio, client.phone);
  const rows = (await env.STUDIO_DB.prepare(
    "SELECT id, start_ms, end_ms, status FROM bookings WHERE studio_id = ? AND phone = ? AND start_ms > ? ORDER BY start_ms LIMIT 60",
  ).bind(studio.id, client.phone, Date.now() - 60 * 864e5).all()).results || [];
  const now = Date.now();
  let code = null;
  if (client.code) {
    const c = await env.STUDIO_DB.prepare('SELECT * FROM codes WHERE studio_id = ? AND code = ? AND active = 1').bind(studio.id, client.code).first();
    if (c && !(c.valid_to && c.valid_to < now) && c.uses_left !== 0) code = codeOut(c);
  }
  const meta = await metaFor(env, studio, rows.map((r) => r.id));
  const onCard = await cardOfBookings(env, rows.map((r) => r.id));
  const hours = rows.filter((r) => r.status !== 'canceled' || r.start_ms > now).map((r) => {
    const p = zonedParts(r.start_ms, st.timezone);
    const m = meta[r.id];
    return { id: r.id, time: `${p.ymd} ${p.hm}`, status: r.start_ms < now && r.status === 'booked' ? 'done' : r.status,
      late: r.start_ms - now < st.rules.freeCancelHours * 3600e3, minutes: Math.round((r.end_ms - r.start_ms) / 60000),
      ...(m ? { service: m.service, serviceName: m.service_name } : {}), ...(onCard[r.id] ? { card: onCard[r.id].title } : {}) };
  });
  for (const a of await acuityHours(studio, client)) if (!hours.some((h) => h.time === a.time)) hours.push(a);
  hours.sort((a, b) => (a.time < b.time ? -1 : 1));
  return json({
    name: client.name,
    email: client.email,
    phone: client.phone,
    card: client.card_pm ? { brand: client.card_brand, last4: client.card_last4 } : null,
    code,
    hours,
    ...(byName ? { menuMine: st.menu !== 'off' } : {}),   // „named“: has the studio switched the menu on for this client
    ...(st.menu !== 'off' ? { menuAt: await menuAtOf(env, studio.id, client.phone), ...(st.menuTalk ? { talkAt: await talkAtOf(env, studio.id, client.phone) } : {}), access: openFor(studio, mode) ? (mode === 1 ? 1 : null) : 0 } : {}),   // 0: only the menu, no hours
    cards: await cardsOf(env, studio, client.phone),   // also when the studio no longer sells that card: it is still the client's
    noAsk: st.cards.length ? await cardSkips(env, studio, client.phone) : [],   // the services the client said "no card" for
    // the gifts and offers too, when asked: one request (one token check) on opening instead of two — `inbox` stays for the rest
    // a failure there never takes the hours with it: without `inbox` the app asks for it on its own later
    ...(b.inbox && openFor(studio, mode) ? await clientInbox(env, studio, client.phone).then((inbox) => ({ inbox }), (e) => { console.error('[studio] inbox with mine failed:', e && e.message); return {}; }) : {}),
  });
}

/** the client's Acuity hours (XBODY Burgas), in the shape of the app's own; [] when Acuity is off or does not answer */
async function acuityHours(studio, client) {
  const st = studio.settings;
  if (!st.acuity || !acuityClient || (!client.email && !client.phone)) return [];   // matched by e-mail OR phone (worker.entry.js)
  let list = null;
  try { list = await acuityClient.list(client.email, client.phone, acuOf(studio)); } catch (e) { console.warn('[studio] acuity hours failed:', e.message); }
  const now = Date.now();
  const out = [];
  for (const a of Array.isArray(list) ? list : []) {
    const ms = Date.parse(String(a.datetime || '').replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
    if (!Number.isFinite(ms) || ms < now - 60 * 864e5 || (a.canceled && ms < now)) continue;
    const p = zonedParts(ms, st.timezone);
    out.push({ id: `a${a.id}`, time: `${p.ymd} ${p.hm}`, status: a.canceled ? 'canceled' : ms < now ? 'done' : 'booked',
      late: !a.canCancel || ms - now < st.rules.freeCancelHours * 3600e3, acuity: true });
  }
  return out;
}

/** cancel / move of an Acuity hour (id "a<acuity id>"): the client proved by this device's token, the change in Acuity */
async function acuityChange(env, studio, b, client, ms) {
  if (!studio.settings.acuity || !acuityClient || (!client.email && !client.phone)) return err('not_found', 404);
  const id = String(b.id).slice(1);
  let r;
  if (ms) {
    const off = tzOffset(studio.settings.timezone, ms);
    const p = zonedParts(ms, studio.settings.timezone);
    const iso = `${p.ymd}T${p.hm}:00${off < 0 ? '-' : '+'}${String(Math.floor(Math.abs(off) / 60)).padStart(2, '0')}:${String(Math.abs(off) % 60).padStart(2, '0')}`;
    r = await acuityClient.move(client.email, client.phone, id, iso, acuOf(studio));
  } else r = await acuityClient.cancel(client.email, client.phone, id, acuOf(studio));
  if (!r || r.error) return err((r && r.error) || 'calendar', (r && r.status) || 503);
  await bumpRev(env, studio.id);
  return json(ms ? { ok: true, time: String(b.time) } : { ok: true, late: false });
}

async function ownBooking(env, studio, b) {
  const client = await ownClient(env, studio, b);
  if (!client) return { error: err('token', 401) };
  const bk = await env.STUDIO_DB.prepare("SELECT * FROM bookings WHERE id = ? AND studio_id = ? AND phone = ? AND status = 'booked'")
    .bind(String(b.id || ''), studio.id, client.phone).first();
  if (!bk || bk.start_ms < Date.now()) return { error: err('not_found', 404) };
  return { client, bk };
}

/** the canceled hour goes back to the client's code and card */
async function giveBack(env, studio, bk) {
  if (bk.code) await env.STUDIO_DB.prepare('UPDATE codes SET uses_left = uses_left + 1 WHERE studio_id = ? AND code = ? AND uses_left IS NOT NULL').bind(studio.id, bk.code).run();
  await releaseCard(env, bk.id);
}
/** a canceled booking: its code use back (in time), Google's event and the reminders go; quiet: the client is not messaged */
async function afterCancel(env, ctx, studio, bk, late, quiet = false) {
  if (!late) await giveBack(env, studio, bk);
  const gcal = gcalWrite(studio.settings, await calOfBooking(env, studio, bk.id));
  await bumpRev(env, studio.id);
  ctx.waitUntil((async () => {
    await viberBooking(env, studio, quiet ? 'gone' : 'canceled', bk);
    if (bk.gcal_event && gcal) {
      await deleteEvent(env, gcal, bk.gcal_event).catch((e) => console.warn('[studio] google delete failed:', e.message));
    }
  })());
}

async function handleCancel(env, ctx, studio, b) {
  if (/^a\d{1,15}$/.test(String(b.id || ''))) {
    const client = await ownClient(env, studio, b);
    if (!client) return err('token', 401);
    return acuityChange(env, studio, b, client, 0);
  }
  const o = await ownBooking(env, studio, b);
  if (o.error) return o.error;
  const late = o.bk.start_ms - Date.now() < studio.settings.rules.freeCancelHours * 3600e3;
  const r = await env.STUDIO_DB.prepare("UPDATE bookings SET status = 'canceled', late_cancel = ?, changed_at = ? WHERE id = ? AND status = 'booked'")
    .bind(late ? 1 : 0, Date.now(), o.bk.id).run();
  if (!r.meta || !r.meta.changes) return err('not_found', 404);
  await afterCancel(env, ctx, studio, o.bk, late);
  return json({ ok: true, late });
}

async function handleMove(env, ctx, studio, b) {
  const st = studio.settings;
  if (/^a\d{1,15}$/.test(String(b.id || ''))) {   // an Acuity hour: only to a time this studio offers and nobody holds
    const client = await ownClient(env, studio, b);
    if (!client) return err('token', 401);
    const ms = startOf(st, b.time, Date.now());
    if (!ms) return err('not_offered', 409);
    try {
      let busy = await acuityBusy(studio, zonedParts(ms, st.timezone).ymd.slice(0, 7));
      if (st.google.calendarId) busy = busy.concat(await busyTimes(env, st.google.calendarId, ms - 864e5, ms + 864e5, st.timezone));
      if (!isFree(st, ms, busy)) return err('taken', 409);
    } catch (e) { return err('calendar', 503); }
    // the studio's rule: no move in the last hours before the hour (freeCancelHours), whatever Acuity allows
    const own = (await acuityHours(studio, client)).find((h) => h.id === String(b.id));
    if (!own) return err('not_found', 404);
    if (own.late) return err('too_late', 409);
    return acuityChange(env, studio, b, client, ms);
  }
  const o = await ownBooking(env, studio, b);
  if (o.error) return o.error;
  if (o.bk.start_ms - Date.now() < st.rules.freeCancelHours * 3600e3) return err('too_late', 409);
  const cal = await calOfBooking(env, studio, o.bk.id);
  if (st.services.length) {
    const m = (await metaFor(env, studio, [o.bk.id]))[o.bk.id];
    const svc = serviceOf(st, m ? m.service : '');
    return moveAs(env, ctx, studio, b, o, stFor(st, { ...svc, minutes: Math.round((o.bk.end_ms - o.bk.start_ms) / 60000) }), cal);
  }
  return moveAs(env, ctx, studio, b, o, st, cal);
}
/** the move itself, with the settings of the booking's own length */
async function moveAs(env, ctx, studio, b, o, st, cal = null) {
  const ms = startOf(st, b.time, Date.now());
  if (!ms) return err('not_offered', 409);
  const gBusy = gcalBusy(st, cal);
  if (gBusy) {
    try {
      if (!isFree(st, ms, await readBusy(env, studio, gBusy, ms - 864e5, ms + 864e5, st.timezone))) return err('taken', 409);
    } catch (e) { return err('calendar', 503); }
  }
  if (acuityHere(st, cal)) {
    try { if (!isFree(st, ms, await acuityBusy(studio, zonedParts(ms, st.timezone).ymd.slice(0, 7)))) return err('taken', 409); } catch (e) { return err('calendar', 503); }
  }
  const len = st.slot.minutes * 60000;
  const pad = st.slot.buffer * 60000;
  const c = inCal(st, cal, 'x');
  const r = await env.STUDIO_DB.prepare(
    `UPDATE bookings SET start_ms = ?, end_ms = ?, changed_at = ? WHERE id = ? AND status = 'booked'
     AND NOT EXISTS (SELECT 1 FROM bookings x WHERE x.studio_id = ? AND x.status = 'booked' AND x.id <> ? AND x.start_ms < ? AND x.end_ms > ?${c.sql})
     AND NOT EXISTS (SELECT 1 FROM bookings y WHERE y.studio_id = ? AND y.phone = ? AND y.status = 'booked' AND y.id <> ? AND y.start_ms < ? AND y.end_ms > ?)`,
  ).bind(ms, ms + len, Date.now(), o.bk.id, studio.id, o.bk.id, ms + len + pad, ms - pad, ...c.args, studio.id, o.bk.phone, o.bk.id, ms + len, ms).run();
  if (!r.meta || !r.meta.changes) return err('taken', 409);
  const moved = { ...o.bk, start_ms: ms, end_ms: ms + len };
  await planArrive(env, studio.id, o.bk.id, ms);   // the old one finds the hour moved and does nothing
  await bumpRev(env, studio.id);
  ctx.waitUntil((async () => {
    await viberBooking(env, studio, 'moved', moved);
    if (o.bk.gcal_event && gcalWrite(st, cal)) await moveEvent(env, gcalWrite(st, cal), o.bk.gcal_event, moved).catch(() => {});
  })());
  return json({ ok: true, time: String(b.time) });
}

/* ── "delete my data" (the app store asks for it): the client's own device token deletes them from this studio ── */
async function handleForget(env, ctx, studio, b) {
  const client = await ownClient(env, studio, b);
  if (!client) return err('token', 401);
  const now = Date.now();
  const db = env.STUDIO_DB;
  const upcoming = (await db.prepare("SELECT * FROM bookings WHERE studio_id = ? AND phone = ? AND status = 'booked' AND start_ms > ?")
    .bind(studio.id, client.phone, now).all()).results || [];
  for (const bk of upcoming) {   // the hours still ahead are released (a code's use, a card's hour come back); nobody is messaged
    await db.prepare("UPDATE bookings SET status = 'canceled', changed_at = ? WHERE id = ?").bind(now, bk.id).run();
    if (bk.code) await db.prepare('UPDATE codes SET uses_left = uses_left + 1 WHERE studio_id = ? AND code = ? AND uses_left IS NOT NULL').bind(studio.id, bk.code).run();
    await releaseCard(env, bk.id);
    bk.gcal = gcalWrite(studio.settings, await calOfBooking(env, studio, bk.id));
  }
  // what remains of the history (the studio's own records) no longer says who it was
  const anon = `deleted:${newId()}`;
  await db.prepare("UPDATE bookings SET name = '', phone = ?, card_pm = '', card_last4 = '', stripe_customer = '' WHERE studio_id = ? AND phone = ?")
    .bind(anon, studio.id, client.phone).run();
  await forgetCards(env, studio, client.phone, anon);
  await forgetPos(env, studio, client.phone, anon).catch((e) => console.warn('[studio] forget pos', e && e.message));
  await forgetActivity(env, studio, client.phone);
  await forgetMenu(env, studio.id, client.phone);
  ctx.waitUntil(toTablet(studio, client, { forget: true }));   // and on the studio's tablet
  await db.prepare('DELETE FROM clients WHERE studio_id = ? AND phone = ?').bind(studio.id, client.phone).run();
  if (studio.settings.pinLogin) await db.prepare('DELETE FROM client_pins WHERE studio_id = ? AND phone = ?').bind(studio.id, client.phone).run();
  await forgetPushTokens(env, studio.id, client.phone);
  await forgetPromos(env, studio.id, client.phone);
  if (env.page_content) await env.page_content.delete(`studio:consent:${studio.id}:${client.phone}`).catch(() => {});
  await bumpRev(env, studio.id);
  ctx.waitUntil((async () => {
    for (const bk of upcoming) {
      if (bk.gcal_event && bk.gcal) await deleteEvent(env, bk.gcal, bk.gcal_event).catch(() => {});
    }
    if (client.stripe_customer && hasStripe(studio)) await stripe(env, studio, 'DELETE', `customers/${client.stripe_customer}`).catch(() => {});
  })());
  return json({ ok: true, released: upcoming.length });
}

/**
 * POST /api/s/find { name, phone, email } — the app's first screen (owner, 2026-12): no list of studios, the client says
 * who they are and the app opens their own studio. A client of ours: two of the three must agree (a typo in one is fine,
 * a stranger's phone alone shows nothing). A client the studio knows only from Acuity (XBODY's site): their e-mail or phone
 * has hours there. The answer is only the client's own studios — and then each studio's own sign-in, as it always was.
 */
/** GET /api/s/by-xems?code=<the tablet's studio code>: the studio a body analysis from its scale belongs to — its
 * name, look and services (the page of the guest's weigh-in, studio-scan.html, shows them and leads to its sign-up).
 * Only what its own page shows anyway; an unknown code → 404. */
async function handleByXems(env, url) {
  const code = String(url.searchParams.get('code') || '').toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{3,23}$/.test(code)) return err('code', 400);
  // never the App Review demo: it shares a real code, and a guest's sign-up must land in a real studio
  const row = await env.STUDIO_DB.prepare("SELECT id FROM studios WHERE json_extract(settings, '$.xems') = ? AND id <> 'demo' ORDER BY created_at LIMIT 1").bind(code).first();
  const studio = row && (await loadStudio(env, row.id));
  if (!studio) return err('studio', 404);
  const st = studio.settings;
  return json({ id: studio.id, name: st.brand.name, color: st.brand.color, logo: st.brand.logo || 0, nutrition: st.nutrition !== false,
    services: (st.services || []).map((x) => ({ id: x.id, name: x.name, minutes: x.minutes, price: x.price, about: x.about || '', tags: x.tags || [], photo: (x.photos || [])[0] || 0 })) },
  200, { 'Cache-Control': 'public, max-age=300' });
}

/** a place in the answer of the app's first screen: food — only the menu there; mail — a code can go to the client's e-mail (they
 *  have a device already; without one the studio's own first screen lets them in at once) */
async function placeOf(env, studio, client) {
  const st = studio.settings;
  return { id: studio.id, ...(await hoursOpen(env, studio, client.phone) ? {} : { food: true }), name: st.brand.name, color: st.brand.color, logo: st.brand.logo || 0,
    ...(client.email && emailOn(env) && !viberOn(env, studio) && JSON.parse(client.token_hash || '[]').length ? { mail: true } : {}) };
}
/** POST /api/s/find { phone } → { pin }: is a PIN asked next, nothing else; { phone, name, email? } → { found } */
async function handleFind(env, b) {
  const phone = normPhone(b.phone);
  if (phone && b.name === undefined) {
    const rows = (await env.STUDIO_DB.prepare("SELECT studio_id FROM client_pins WHERE phone = ? AND pin_hash <> '' LIMIT 20").bind(phone).all()).results || [];
    for (const r of rows) { const studio = await loadStudio(env, r.studio_id); if (studio && studio.settings.pinLogin && (await getClient(env, studio.id, phone))) return json({ pin: true }); }
    return json({ pin: false });
  }
  const email = String(b.email || '').trim().toLowerCase().slice(0, 120);
  const name = String(b.name || '').trim().toLowerCase().slice(0, 80);
  if (!phone || name.length < 2) return err('who');
  const words = (x) => String(x || '').toLowerCase().split(/[\s.,-]+/).filter((w) => w.length >= 3);
  const nameOk = (x) => { const a = words(x), c = words(name); return a.some((w) => c.some((v) => v.startsWith(w.slice(0, 4)) || w.startsWith(v.slice(0, 4)))); };
  const rows = (await env.STUDIO_DB.prepare("SELECT studio_id, phone, name, email FROM clients WHERE phone = ? OR (? <> '' AND lower(email) = ?) LIMIT 50")
    .bind(phone, email, email).all()).results || [];
  const found = new Map();
  for (const r of rows) {
    const score = (r.phone === phone ? 1 : 0) + (email && String(r.email || '').toLowerCase() === email ? 1 : 0) + (nameOk(r.name) ? 1 : 0);
    if (score < 2 || found.has(r.studio_id)) continue;
    const studio = await loadStudio(env, r.studio_id);
    if (!studio) continue;
    const pin = Boolean(studio.settings.pinLogin && (await getPin(env, studio.id, r.phone).catch(() => null) || {}).pin_hash);
    const place = await placeOf(env, studio, (await getClient(env, studio.id, r.phone)) || { phone: r.phone });
    if (r.phone !== phone || (studio.settings.pinLogin && !pin)) delete place.mail;   // found by the e-mail: the code is asked there by the e-mail
    found.set(studio.id, { ...place, pin, phone: r.phone });
  }
  if (!found.size && acuityClient) {   // known to the studio only from its Acuity calendar (booked on the site)
    const all = (await env.STUDIO_DB.prepare('SELECT id FROM studios ORDER BY created_at LIMIT 500').all()).results || [];
    for (const r of all) {
      const studio = await loadStudio(env, r.id);
      if (!studio || !studio.settings.acuity) continue;
      if ((await acuityHours(studio, { phone, email })).length) found.set(studio.id, { id: studio.id, name: studio.settings.brand.name, color: studio.settings.brand.color, logo: studio.settings.brand.logo || 0, pin: false });
    }
  }
  return json({ found: [...found.values()].slice(0, 5).map(({ phone: _p, ...x }) => x) });
}

/** GET /api/s/list — answered empty for good (owner, 2026-12): nobody sees our studios without a link of ours; the old
    apps that still ask show their code field (a studio's code or link opens it) */
async function handleList() {
  return json({ studios: [] }, 200, { 'Cache-Control': 'public, max-age=300' });
}

/* ── the client's profile across devices ──
 * A client is (studio, phone). The first device that gives a phone gets its token at once (the profile is kept on the
 * server from the first screen, before any booking). Any other device proves it is the same person with a 4-digit
 * code — by Viber (the phone) and/or by e-mail (the address the client gave) — and then sees the same hours, card
 * and code. A matching name and e-mail alone are never enough: they are not a secret. */
function emailOn(env) { return Boolean(env.RESEND_API_KEY); }
function loginChannels(env, studio, client) {
  return [viberOn(env, studio) ? 'viber' : '', client && client.email && emailOn(env) ? 'email' : ''].filter(Boolean);
}
async function sendCodeEmail(env, studio, to, pin) {
  const name = studio.settings.brand.name;
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: mailFrom(env, studio),   // a place only for menus signs with its own name
      to: [to],
      subject: `Код за вход в ${name}: ${pin}`,
      html: `<div style="font-family:system-ui,sans-serif;font-size:16px;line-height:1.5"><p>Код за вход в <b>${esc(name)}</b>:</p>
        <p style="font-size:32px;font-weight:700;letter-spacing:6px;margin:12px 0">${pin}</p>
        <p style="color:#666">Важи 15 минути. Ако не сте го поискали, не правете нищо.</p></div>`,
    }),
  });
  if (!r.ok) throw new Error(`resend ${r.status}`);
}

const mailFrom = (env, studio) => (studio.settings.menu === 'only' ? `${String(studio.settings.brand.name).replace(/[<>"\r\n,;]/g, '')} <${(/<([^>]+)>/.exec(env.STUDIO_MAIL_FROM || '') || [])[1] || 'info@biocode.online'}>` : env.STUDIO_MAIL_FROM || 'XB-Studio <info@biocode.online>');
async function sendWaitEmail(env, studio, to, id, ask = false) {   // no name, nothing about the client
  const at = studio.id === 'menulab' ? 'https://nutriin.xbody.online/?' : `https://biocode.website/studio.html?s=${studio.id}&`, name = studio.settings.menuName || studio.settings.brand.name;
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: mailFrom(env, studio), to: [to], subject: `${String(name).replace(/[<>\r\n]/g, '')}: ${ask ? 'имате въпрос от клиент' : 'имате клиент за преглед'}`,
      html: `<div style="font-family:system-ui,sans-serif;font-size:16px;line-height:1.5"><p>${ask ? 'Клиент Ви е писал и чака отговор.' : 'Имате попълнен въпросник за преглед.'}</p><p><a href="${at}${id ? `trainer=${id}` : 'admin=1'}" style="display:inline-block;padding:12px 20px;border-radius:12px;background:#13915F;color:#fff;font-weight:700;text-decoration:none">Отворете клиентите си</a></p><p style="color:#666;font-size:14px">Ако не искате тези писма, изтрийте имейла от „Моята страница“.</p></div>` }) });
  if (!r.ok) throw new Error(`resend ${r.status}`);
}

/** the client by phone, else by e-mail (the one with the latest booking) */
async function findClient(env, studioId, phone, email) {
  if (phone) return getClient(env, studioId, phone);
  if (!email) return null;
  return env.STUDIO_DB.prepare(
    `SELECT c.* FROM clients c WHERE c.studio_id = ? AND c.email = ?
     ORDER BY (SELECT MAX(start_ms) FROM bookings x WHERE x.studio_id = c.studio_id AND x.phone = c.phone) DESC, c.created_at DESC LIMIT 1`,
  ).bind(studioId, email).first();
}

/** POST /api/s/hello { phone, name, email?, terms, termsText?, termsVer? } — the first screen, kept on the server.
 *  A new phone: the client is saved and this device gets its token. A known phone: { known, via } — the device logs in
 *  with a code (nothing of the client's is shown or changed before that). */
async function handleHello(env, studio, b) {
  const who = readWho(b);
  if (!who.phone || !who.name) return err('who');
  const client = await getClient(env, studio.id, who.phone);
  if (client && (await tokenOk(client, who.token))) return json({ ok: true });
  const pinOn = studio.settings.pinLogin;
  // a client from before the PIN (a device, no PIN of their own): the old way, a code by e-mail / Viber — never locked out
  if (pinOn && client && JSON.parse(client.token_hash || '[]').length && !((await getPin(env, studio.id, who.phone)) || {}).pin_hash && !PIN_RE.test(String(b.pin || ''))) {
    const via = loginChannels(env, studio, client);
    if (via.length) return json({ known: true, via, noPin: true });
  }
  if (pinOn && client) {   // "Вход с ПИН": a known phone signs in with its PIN on any device
    const pin = String(b.pin || '');
    if (PIN_RE.test(pin)) {
      if (await pinLocked(env, who.phone)) return err('locked', 429);
      const v = await pinCheck(env, studio.id, client, pin);
      if (v === 'set') await setPin(env, studio.id, who.phone, pin);
      if (v !== 'bad') { await keepTerms(env, studio, who, b); return pinSignedIn(env, studio, client, v === 'set'); }   // made by the studio: the terms are agreed to now
      await pinFailed(env, who.phone);
    }
    return json({ known: true, via: ['pin'], bad: PIN_RE.test(pin) || undefined });
  }
  if (client && JSON.parse(client.token_hash || '[]').length) return json({ known: true, via: loginChannels(env, studio, client) });
  if (!client && !b.terms) return err('terms', 403);
  if (!client && pinOn && !PIN_RE.test(String(b.pin || ''))) return err('pin_required', 403);
  await upsertClient(env, studio.id, who.phone, who);
  if (!client && pinOn) await setPin(env, studio.id, who.phone, String(b.pin));
  if (!client && b.food === true && !['off', 'named'].includes(studio.settings.menu)) await setHours(env, studio.id, who.phone, false);   // came for the menu: no hours until the admin opens them
  if (!client && b.t) await joinTrainer(env, studio, who.phone, b.t);   // signed up from a specialist's link
  await keepTerms(env, studio, who, b);
  return json({ ok: true, token: await issueToken(env, studio.id, who.phone) });
}
async function keepTerms(env, studio, who, b) {
  if (b.terms && typeof b.termsText === 'string' && b.termsText.length > 20 && env.page_content) {
    const text = b.termsText.slice(0, 12000);
    const hash = String(await sha256(text)).slice(0, 16);
    await env.page_content.put(`studio:terms:${studio.id}:${hash}`, text);
    await env.page_content.put(`studio:consent:${studio.id}:${who.phone}`, JSON.stringify({ at: Date.now(), hash, name: who.name, ver: String(b.termsVer || '').slice(0, 20) }));
  }
}

/** POST /api/s/menu { v }, menu/intake { a, consent }, menu/week { look | a, swaps } — „Моето меню“ (menu.js), the client's own device only */
async function handleMenu(env, studio, path, b, ctx) {
  if (studio.settings.menu === 'off') return err('not_found', 404);
  const client = await ownClient(env, studio, b);
  if (!client) return err('token', 401);
  if ((await forClient(env, studio, client.phone)).settings.menu === 'off') return err('not_found', 404);
  if (path === 'menu' && b.t) await joinTrainer(env, studio, client.phone, b.t);   // the link, opened by somebody already registered
  const r = await clientMenu(env, studio, client.phone, path, b, client, aiHook);
  if (path === 'menu/move') {
    const url = r.status === 200 && moveHook ? await moveHook(r.data.parcel).catch(() => '') : '';
    return r.status === 200 ? (url ? json({ ok: true, url }) : err('move', 503)) : json(r.data, r.status);
  }
  const ask = path === 'menu/talk' && r.data.sent ? r.data.l[r.data.l.length - 1].k === 'own' ? 'own' : 'ask' : '';
  if ((path === 'menu/intake' || ask) && r.status === 200 && emailOn(env)) {   // the specialist learns that somebody waits
    const tell = tellSpecialist(env, studio, client.phone, (to, id) => sendWaitEmail(env, studio, to, id, Boolean(ask)), ask).catch((e) => console.error('[studio] tell:', e.message));
    if (ctx && ctx.waitUntil) ctx.waitUntil(tell); else await tell;
  }
  return json(r.data, r.status);
}
/** POST admin/menu-client { name, phone, base, x, ok } — „Нов клиент“: the person is in the studio, measured first; the rest is answered later from the phone.
 *  The first PIN is made here and shown once: nobody else with the phone number can open the measurements. */
async function newClient(env, studio, b, trainer) {
  const sid = studio.id, phone = normPhone(b.phone), name = String(b.name || '').replace(/[<>\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60), { m, bad } = readMeasure(b.x || {});
  if (trainer && studio.settings.menu === 'named') return err('staff', 403);   // there the owner chooses who has the menu
  if (trainer && (await unpaid(env, studio, trainer.id, Date.now()))) return err('fee', 402);
  if (name.length < 2 || !phone) return err(name.length < 2 ? 'name' : 'phone');
  if (bad) return json({ error: 'measure', bad }, 400);
  if (b.ok !== true) return err('consent', 403);
  if (await getClient(env, sid, phone)) return err('known', 409);
  await upsertClient(env, sid, phone, { name });
  let pin = '';
  if (studio.settings.pinLogin) { pin = String(crypto.getRandomValues(new Uint32Array(1))[0] % 10000).padStart(4, '0'); await setPin(env, sid, phone, pin); }
  if (studio.settings.menu === 'named') await setNamed(env, sid, phone, true);
  if (trainer) await joinTrainer(env, studio, phone, trainer.id);
  const who = trainer ? trainer.name : '', now = Date.now();
  await saveBase(env, sid, phone, { ...readBase(b.base || {}, now), ok: 1 }, who, now);
  if (m) await saveMeasure(env, studio, phone, m, who, now);
  return json({ ok: true, phone, name, pin });
}
async function handleAdminMenu(env, studio, request, sub, b, url, trainer) {   // the owner, or a trainer with the own group; the staff code never gets here
  if (studio.settings.menu === 'off') return err('not_found', 404);
  if (sub === 'menu-bill') { const r = await adminBill(env, studio, request.method, request.method === 'GET' ? { t: url.searchParams.get('t') } : b, trainer); return json(r.data, r.status); }
  if (sub === 'menu-client' && request.method === 'POST') return newClient(env, studio, b, trainer);
  const phone = normPhone(request.method === 'GET' ? url.searchParams.get('phone') : b.phone);
  const client = phone ? await getClient(env, studio.id, phone) : null;
  if (phone && (!client || (await forClient(env, studio, phone)).settings.menu === 'off')) return err('not_found', 404);
  const r = await adminMenu(env, studio, sub, request.method, b, phone, { client, trainer,
    push: (talk) => pushTo(env, studio, [phone], { body: talk || 'Менюто Ви е готово.', extra: { kind: 'menu', ...(talk ? { to: 'talk' } : {}) } }) });
  if (!trainer && phone && r.status === 200 && r.data.phone) r.data.hours = await hoursOpen(env, studio, phone);
  if (studio.settings.menuTalk && phone && r.status === 200 && r.data.phone) r.data.ask = await askOf(env, studio.id, phone, trainer);
  if (!trainer && sub === 'menus' && r.status === 200 && studio.settings.menu === 'only') r.data.apply = await applicants(env, studio.id);
  return json(r.data, r.status);
}

/** POST /api/s/verify/start { phone } or { email } — a 4-digit code by Viber and/or e-mail */
async function handleVerifyStart(env, studio, b) {
  const phone = normPhone(b.phone);
  const email = String(b.email || '').trim().toLowerCase().slice(0, 120);
  if ((!phone && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) || !env.page_content) return err('who');
  const client = await findClient(env, studio.id, phone, email);
  if (!client) return json({ ok: true, via: [] });   // nothing said about who is a client
  const via = loginChannels(env, studio, client).filter((c) => !email || c === 'email');   // asked by e-mail: the code goes there
  if (!via.length) return err('no_channel', 409);
  const key = `studio:verify:${studio.id}:${client.phone}`;
  const prev = JSON.parse((await env.page_content.get(key)) || 'null');
  if (prev && Date.now() - prev.at < 60e3) return err('wait', 429);
  const pin = String(crypto.getRandomValues(new Uint32Array(1))[0] % 10000).padStart(4, '0');
  await env.page_content.put(key, JSON.stringify({ h: await sha256(`${client.phone}:${pin}`), tries: 0, at: Date.now() }), { expirationTtl: 900 });
  if (via.includes('viber')) {
    await env.page_content.put(outKey(Date.now(), `v${randomToken(6)}`, 'pin'),
      JSON.stringify({ to: client.phone, text: `Код за вход в ${studio.settings.brand.name}: ${pin}\nВажи 15 минути.`, tries: 0 }), { expirationTtl: 3600 });
  }
  if (via.includes('email')) {
    try { await sendCodeEmail(env, studio, client.email, pin); } catch (e) {
      console.warn('[studio] login e-mail failed:', e.message);
      if (via.length === 1) return err('email', 502);
    }
  }
  return json({ ok: true, via });
}

/** POST /api/s/verify/finish { phone | email, pin } → { token, phone, name, email } */
async function handleVerifyFinish(env, studio, b) {
  const email = String(b.email || '').trim().toLowerCase().slice(0, 120);
  const client = await findClient(env, studio.id, normPhone(b.phone), email);
  const pin = String(b.pin || '');
  if (!client || !/^\d{4}$/.test(pin) || !env.page_content) return err('pin');
  const phone = client.phone;
  const key = `studio:verify:${studio.id}:${phone}`;
  const v = JSON.parse((await env.page_content.get(key)) || 'null');
  if (!v || v.tries >= 5) return err('pin');
  if (v.h !== (await sha256(`${phone}:${pin}`))) {
    await env.page_content.put(key, JSON.stringify({ ...v, tries: v.tries + 1 }), { expirationTtl: 900 });
    return err('pin');
  }
  await env.page_content.delete(key);
  // a PIN studio, a client without one yet: the app offers to choose it now (for the next device)
  const noPin = studio.settings.pinLogin && !((await getPin(env, studio.id, phone)) || {}).pin_hash;
  return json({ ok: true, token: await issueToken(env, studio.id, phone), phone, name: client.name, email: client.email, noPin: noPin || undefined });
}

/* ── admin (7 taps on the logo → the 5-digit code) ── */
/* the staff (a 4-digit code, set by the owner in Настройки): only the schedule. Their sessions are in admin_sessions too,
   as '<studio>:staff' — no new column; an owner's session is never a staff one. */
/* what a client with only the menu cannot do until the admin opens the hours (menu-access.js) */
const HOURS_ONLY = new Set(['book', 'guarantee', 'move', 'card-request', 'card-guarantee']);
const STAFF_ALLOWED = new Set(['GET state', 'GET bookings', 'GET activity', 'POST booking', 'POST book']);
async function adminStudio(env, request, studio) {
  const token = String(request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!/^[0-9a-f]{48}$/.test(token)) return false;
  const s = await env.STUDIO_DB.prepare('SELECT studio_id, expires_ms FROM admin_sessions WHERE token_hash = ?').bind(await sha256(token)).first();
  if (!s || s.expires_ms <= Date.now()) return false;
  // a kept session (the admin's own phone): 90 days from its last use, written at most once a month
  const left = s.expires_ms - Date.now();
  if (left > ADMIN_SESSION_MS && left < ADMIN_KEEP_MS - 30 * 864e5) await env.STUDIO_DB.prepare('UPDATE admin_sessions SET expires_ms = ? WHERE token_hash = ?').bind(Date.now() + ADMIN_KEEP_MS, await sha256(token)).run();
  if (s.studio_id.startsWith(studio.id + TRAINER_MARK)) return s.studio_id;   // a trainer of „Моето меню“
  return s.studio_id === studio.id ? 'admin' : s.studio_id === `${studio.id}:staff` ? 'staff' : false;
}

async function handleLogin(env, studio, b) {
  const pin = String(b.pin || '');
  if (/^\d{6}$/.test(pin) && studio.settings.menu !== 'off') {   // a trainer's code, with whose it is (t, from the own address); the wrong ones are counted for that person only
    const t = await trainerLogin(env, studio.id, b.t, pin);
    if (t === 'locked') return err('locked', 429);
    if (!t) return err('pin', 401);
    const token = randomToken(), expires = Date.now() + ADMIN_KEEP_MS;
    await env.STUDIO_DB.batch([
      env.STUDIO_DB.prepare('DELETE FROM admin_sessions WHERE expires_ms < ?').bind(Date.now()),
      env.STUDIO_DB.prepare('INSERT INTO admin_sessions (token_hash, studio_id, expires_ms) VALUES (?, ?, ?)').bind(await sha256(token), studio.id + TRAINER_MARK + t.id, expires),
    ]);
    return json({ token, expires, role: 'trainer' });
  }
  const staff = /^\d{4}$/.test(pin);   // the staff's code: 4 digits, only where the owner set one
  if (!staff && !/^\d{5}$/.test(pin)) return err('pin');
  const failKey = `studio:pinfail:${studio.id}`;
  const fails = env.page_content ? Number((await env.page_content.get(failKey)) || 0) : 0;
  if (fails >= 5) return err('locked', 429);   // 5 wrong codes: 15 minutes for everybody
  if (!(staff ? Boolean(studio.secrets.staffPinHash) && (await pinOk(pin, studio.secrets.staffPinHash)) : await pinOk(pin, studio.pinHash))) {
    if (env.page_content) await env.page_content.put(failKey, String(fails + 1), { expirationTtl: 900 });
    return err('pin', 401);
  }
  if (env.page_content && fails) await env.page_content.delete(failKey);
  const token = randomToken();
  const expires = Date.now() + (b.keep === true && !staff ? ADMIN_KEEP_MS : ADMIN_SESSION_MS);   // the staff's desk is shared: 12 hours
  await env.STUDIO_DB.batch([
    env.STUDIO_DB.prepare('DELETE FROM admin_sessions WHERE expires_ms < ?').bind(Date.now()),
    env.STUDIO_DB.prepare('INSERT INTO admin_sessions (token_hash, studio_id, expires_ms) VALUES (?, ?, ?)').bind(await sha256(token), staff ? `${studio.id}:staff` : studio.id, expires),
  ]);
  return json({ token, expires, role: staff ? 'staff' : 'admin' });
}

async function adminState(env, studio, role = 'admin') {
  if (role === 'staff') return json({ role, settings: studio.settings, version: studio.version, stripe: { set: hasStripe(studio) }, google: { calendarError: 'none' }, codes: [] });
  const codes = (await env.STUDIO_DB.prepare('SELECT * FROM codes WHERE studio_id = ? ORDER BY created_at DESC LIMIT 200').bind(studio.id).all()).results || [];
  const cal = studio.settings.google.calendarId;
  let calendarError = cal ? '' : 'none';
  if (cal) {   // can we read it? (and the hours deleted there go at once)
    const now = Date.now();
    try { await readBusy(env, studio, cal, now - 864e5, now + 45 * 864e5, studio.settings.timezone); } catch (e) { calendarError = e.message; }
    if (!calendarError) await watchGoogle(env, studio);
  }
  return json({
    settings: studio.settings,
    version: studio.version,
    stripe: { set: hasStripe(studio), pk: studio.secrets.pk || '' },
    google: { serviceAccount: serviceAccountEmail(env), calendarError },
    codes,
    staffPin: Boolean(studio.secrets.staffPinHash),
    role,
  });
}

async function saveSettings(env, studio, next) {
  const st = normalizeSettings(next);
  await env.STUDIO_DB.prepare('UPDATE studios SET settings = ?, version = version + 1 WHERE id = ?').bind(JSON.stringify(st), studio.id).run();
  studioMemo.delete(studio.id);
  if (env.page_content) {   // Google's cache of this studio: another calendar maybe
    const now = new Date();
    for (let i = 0; i < 13; i++) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + i, 1)).toISOString().slice(0, 7);
      await env.page_content.delete(`studio:busy:${studio.id}:${d}`).catch(() => {});
    }
  }
  await bumpRev(env, studio.id);
  return st;
}

/**
 * the calendars just set or changed: each hour ahead goes to its service's calendar (a booking without a row would be in
 * the main one). An hour already in a calendar stays there.
 */
async function placeHoursAhead(env, studio, st) {
  if (!st.calendars.length || !st.services.length) return;
  // a calendar taken away: its hours ahead go back to the calendar of their service (the main one, when none) — never free
  const ids = st.calendars.map((c) => c.id);
  await env.STUDIO_DB.prepare(
    `DELETE FROM booking_cal WHERE studio_id = ? AND calendar NOT IN (${ids.map(() => '?').join(',')})
       AND booking_id IN (SELECT id FROM bookings WHERE studio_id = ? AND start_ms > ?)`,
  ).bind(studio.id, ...ids, studio.id, Date.now()).run();
  const rows = (await env.STUDIO_DB.prepare(
    `SELECT b.id, m.service FROM bookings b JOIN booking_meta m ON m.booking_id = b.id
     WHERE b.studio_id = ? AND b.status = 'booked' AND b.start_ms > ? AND NOT EXISTS (SELECT 1 FROM booking_cal k WHERE k.booking_id = b.id) LIMIT 1000`,
  ).bind(studio.id, Date.now()).all()).results || [];
  for (const r of rows) {
    const cal = calOf(st, st.services.find((x) => x.id === r.service));
    if (cal && cal !== mainCal(st)) await env.STUDIO_DB.prepare('INSERT OR IGNORE INTO booking_cal (booking_id, studio_id, calendar) VALUES (?, ?, ?)').bind(r.id, studio.id, cal).run();
  }
}

/** what the studio wants to know about the client, for the calendar event (no health data) */
async function calNotes(env, studio, bk) {
  const db = env.STUDIO_DB;
  const c = await db.prepare('SELECT email FROM clients WHERE studio_id = ? AND phone = ?').bind(studio.id, bk.phone).first().catch(() => null);
  const n = await db.prepare(
    `SELECT SUM(CASE WHEN status = 'booked' AND start_ms < ? THEN 1 ELSE 0 END) AS done,
            SUM(CASE WHEN status = 'noshow' OR late_cancel = 1 THEN 1 ELSE 0 END) AS missed
     FROM bookings WHERE studio_id = ? AND phone = ?`,
  ).bind(Date.now(), studio.id, bk.phone).first().catch(() => null);
  const done = (n && n.done) || 0, missed = (n && n.missed) || 0;
  const m = studio.settings.services.length ? (await metaFor(env, studio, [bk.id]))[bk.id] : null;
  const k = studio.settings.cards.length ? (await cardOfBookings(env, [bk.id]))[bk.id] : null;
  return [
    m ? `Услуга: ${m.service_name}` : '',
    k ? `С карта: ${k.title}` : '',
    c && c.email ? `Имейл: ${c.email}` : '',
    done ? `Проведени тренировки: ${done}` : 'Първа тренировка',
    missed ? `Неявявания / късни откази: ${missed}` : '',
  ].filter(Boolean);
}

/** every booked hour ahead without a Google event gets one (up to 200 at a time), in its own calendar's Google one */
async function backfillCalendar(env, studio, st) {
  if (!st.google.calendarId && !st.calendars.some((c) => c.calendarId)) return 0;
  const rows = (await env.STUDIO_DB.prepare(
    "SELECT * FROM bookings WHERE studio_id = ? AND status = 'booked' AND start_ms > ? AND (gcal_event IS NULL OR gcal_event = '') ORDER BY start_ms LIMIT 200",
  ).bind(studio.id, Date.now()).all()).results || [];
  let added = 0;
  for (const bk of rows) {
    const cal = gcalWrite(st, await calOfBooking(env, { ...studio, settings: st }, bk.id));
    if (!cal) continue;
    try {
      const ev = await addEvent(env, cal, bk, st.brand.name, await calNotes(env, studio, bk));
      await env.STUDIO_DB.prepare('UPDATE bookings SET gcal_event = ? WHERE id = ?').bind(ev, bk.id).run();
      added++;
    } catch (e) { console.warn('[studio] google backfill failed:', e.message); break; }
  }
  return added;
}

/* the admin's text helper: "Подобри" (the owner's text) or "Напиши" (a draft) for one field — see ai-text.js */
async function handleAiText(studio, b) {
  if (!AI_FIELDS[b.field] && b.field !== 'svcPage') return err('field');
  if (!aiHook) return err('ai', 503);
  try {
    if (b.field === 'svcPage') {
      const page = cleanAiPage(await aiHook(aiPagePrompt(studio.settings, b), 'page'), b.page);
      return page ? json({ page }) : err('ai', 502);
    }
    const text = cleanAiText(b.field, await aiHook(aiTextPrompt(studio.settings, b), 'text'));
    return text ? json({ text }) : err('ai', 502);
  } catch (e) {
    console.warn('[studio] ai-text failed:', e && e.message);
    return err(e && e.message === 'budget' ? 'budget' : 'ai', 503);
  }
}
/** what the desk (pos.js) needs from the rest of the platform */
function posDeps(studio) {
  return {
    newId, normPhone, cardsOf,
    dayStart: (ms) => zonedMs(zonedParts(ms, studio.settings.timezone).ymd, '00:00', studio.settings.timezone),
    sellCard: (e, s, x) => adminCardSell(e, s, x, { normPhone, newId, upsertClient }),
    endCard: (e, s, id) => e.STUDIO_DB.prepare("UPDATE client_cards SET status = 'canceled', changed_at = ? WHERE id = ? AND studio_id = ?").bind(Date.now(), id, s.id).run(),
  };
}
/** a card's money taken in „Карти“ → the register (the day's report), as one line of the card. Never in the way of the
    card itself: a failure here is logged, the card's action stands (the desk is an addition, not a gate) */
async function cardToPos(env, studio, row, x) {
  try { await cardToPosRaw(env, studio, row, x); } catch (e) { console.warn('[studio] card → pos', e && e.message); }
}
async function cardToPosRaw(env, studio, row, x) {
  const amount = Math.abs(x.amount);
  const item = { kind: 'card', ref: row.card_id, name: row.title, qty: 1, list: row.cash_price || row.price, price: amount, vat: 'Б', card: row.id };
  const sign = x.refund ? -1 : 1;
  await posRecord(env, studio, { kind: x.refund ? 'storno' : 'sale', reason: x.refund ? 'Върнати пари по карта (Stripe)' : '', phone: row.phone, name: row.name, items: [item],
    cash: x.how === 'cash' ? sign * amount : 0, card: x.how === 'cash' ? 0 : sign * amount, terminal: x.how === 'stripe' ? 'stripe' : '', by: x.by || '' }, posDeps(studio));
}

async function handleAdmin(env, ctx, studio, request, path, b, url) {
  if (path === 'state') return adminState(env, studio);
  if (path === 'settings') {
    const before = studio.settings.google.calendarId;
    const settings = await saveSettings(env, studio, b.settings);
    await placeHoursAhead(env, studio, settings);
    // a calendar just connected: the hours already booked ahead go into it too (once each — gcal_event is kept)
    if (settings.google.calendarId && settings.google.calendarId !== before) ctx.waitUntil(backfillCalendar(env, studio, settings));
    return json({ settings });
  }
  if (path === 'calendar-sync') {   // the same, on demand: every booked hour ahead that is not in Google yet
    if (!studio.settings.google.calendarId && !studio.settings.calendars.some((c) => c.calendarId)) return err('calendar');
    const added = await backfillCalendar(env, studio, studio.settings);
    // the events already there get the current title (the client first)
    const have = (await env.STUDIO_DB.prepare(
      "SELECT * FROM bookings WHERE studio_id = ? AND status = 'booked' AND start_ms > ? AND gcal_event <> '' ORDER BY start_ms LIMIT 300",
    ).bind(studio.id, Date.now()).all()).results || [];
    let renamed = 0;
    for (const bk of have) {
      const gc = gcalWrite(studio.settings, await calOfBooking(env, studio, bk.id));
      if (!gc) continue;
      try { await updateEventInfo(env, gc, bk.gcal_event, bk, studio.settings.brand.name, await calNotes(env, studio, bk)); renamed++; } catch (e) { console.warn('[studio] google update failed:', e.message); }
    }
    return json({ added, renamed });
  }
  if (path === 'logo') {
    const m = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(b.dataUrl || ''));
    if (!m || m[2].length > 560000) return err('logo');   // ≈ 400 KB; no SVG (it could carry a script)
    await env.page_content.put(`studio:logo:${studio.id}`, JSON.stringify({ type: m[1], b64: m[2] }));
    const st = { ...studio.settings, brand: { ...studio.settings.brand, logo: Date.now() % 1e9 } };
    return json({ settings: await saveSettings(env, studio, st) });
  }
  if (path === 'stripe') {
    const pk = String(b.publishableKey || '').trim();
    const sk = String(b.secretKey || '').trim();
    let secrets = studio.secrets.staffPinHash ? { staffPinHash: studio.secrets.staffPinHash } : {};   // the staff's code stays
    if (pk || sk) {
      if (!/^pk_(live|test)_\w+$/.test(pk) || !/^(sk|rk)_(live|test)_\w+$/.test(sk) || pk.split('_')[1] !== sk.split('_')[1]) return err('stripe_keys');
      try { secrets = { ...secrets, pk, sk: await seal(env, sk) }; } catch (e) { return err('no_secret_key', 503); }
      try { await stripe(env, { secrets }, 'GET', 'customers', { limit: 1 }); } catch (e) { return err('stripe_refused'); }
    }
    await env.STUDIO_DB.prepare('UPDATE studios SET secrets = ?, version = version + 1 WHERE id = ?').bind(JSON.stringify(secrets), studio.id).run();
    studioMemo.delete(studio.id);
    return json({ ok: true, set: Boolean(pk) });
  }
  if (path === 'staff-pin') {   // { pin: 4 digits | '' } — the staff's code (only the schedule); a new one signs the staff out
    const pin = String(b.pin || '');
    if (pin && !/^\d{4}$/.test(pin)) return err('pin');
    const secrets = { ...studio.secrets };
    if (pin) secrets.staffPinHash = await pinHash(pin); else delete secrets.staffPinHash;
    await env.STUDIO_DB.batch([
      env.STUDIO_DB.prepare('UPDATE studios SET secrets = ? WHERE id = ?').bind(JSON.stringify(secrets), studio.id),
      env.STUDIO_DB.prepare('DELETE FROM admin_sessions WHERE studio_id = ?').bind(`${studio.id}:staff`),
    ]);
    studioMemo.delete(studio.id);
    return json({ ok: true, staffPin: Boolean(pin) });
  }
  if (path === 'pin') {
    if (!/^\d{5}$/.test(String(b.newPin || '')) || !(await pinOk(String(b.pin || ''), studio.pinHash))) return err('pin');
    const mine = String(request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    await env.STUDIO_DB.batch([   // a new code signs every other device out (they stay open for months)
      env.STUDIO_DB.prepare('UPDATE studios SET pin_hash = ? WHERE id = ?').bind(await pinHash(String(b.newPin)), studio.id),
      env.STUDIO_DB.prepare('DELETE FROM admin_sessions WHERE studio_id = ? AND token_hash <> ?').bind(studio.id, await sha256(mine)),
    ]);
    studioMemo.delete(studio.id);
    return json({ ok: true });
  }
  if (path === 'bookings') {
    const from = Number(url.searchParams.get('from')) || Date.now() - 7 * 864e5;
    const to = Number(url.searchParams.get('to')) || Date.now() + 60 * 864e5;
    const rows = (await env.STUDIO_DB.prepare(
      'SELECT id, start_ms, end_ms, status, phone, name, code, card_last4, stripe_customer, card_pm, late_cancel, source FROM bookings WHERE studio_id = ? AND start_ms >= ? AND start_ms < ? ORDER BY start_ms LIMIT 1000',
    ).bind(studio.id, from, to).all()).results || [];
    const meta = await metaFor(env, studio, rows.map((r) => r.id));
    const st = studio.settings;
    const cals = {};
    if (st.calendars.length) {
      for (let i = 0; i < rows.length; i += 90) {
        const part = rows.slice(i, i + 90).map((r) => r.id);
        const rr = await env.STUDIO_DB.prepare(`SELECT booking_id, calendar FROM booking_cal WHERE booking_id IN (${part.map(() => '?').join(',')})`).bind(...part).all();
        for (const x of rr.results || []) cals[x.booking_id] = x.calendar;
      }
    }
    const cards = await cardOfBookings(env, rows.map((r) => r.id));   // also when the studio no longer sells that card
    const paid = await posPaidOf(env, rows.map((r) => r.id)).catch(() => ({}));   // paid at the desk (the schedule shows without it)
    const act = st.activity ? await activityForBookings(env, studio, rows.filter((r) => r.start_ms > Date.now() - 3 * 864e5 && r.status !== 'canceled')) : {};
    return json({ bookings: rows.map((r) => ({
      ...r,
      ...(meta[r.id] ? { service: meta[r.id].service, service_name: meta[r.id].service_name, price: meta[r.id].price } : {}),
      ...(st.calendars.length ? { cal: st.calendars.some((c) => c.id === cals[r.id]) ? cals[r.id] : mainCal(st) } : {}),
      ...(cards[r.id] ? { card: cards[r.id].title } : {}),
      ...(paid[r.id] ? { paid: true } : {}),
      ...(act[r.id] ? { act: act[r.id] } : {}),
    })) });
  }
  if (path === 'booking') {   // { id, action: cancel | delete | noshow | restore } — delete: the client is not told (also an hour that has passed)
    const bk = await env.STUDIO_DB.prepare('SELECT * FROM bookings WHERE id = ? AND studio_id = ?').bind(String(b.id || ''), studio.id).first();
    if (!bk) return err('not_found', 404);
    if (b.action === 'cancel' && bk.status === 'booked') {
      await env.STUDIO_DB.prepare("UPDATE bookings SET status = 'canceled', changed_at = ? WHERE id = ?").bind(Date.now(), bk.id).run();
      await afterCancel(env, ctx, studio, bk, false);
      if (bk.start_ms > Date.now() && b.push !== false) {
        ctx.waitUntil(pushTo(env, studio, [bk.phone], { body: `Часът ти ${hourLabel(studio.settings, bk.start_ms)} е отменен. Избери нов, когато ти е удобно.`, extra: { kind: 'canceled' } }));
      }
    } else if (b.action === 'delete' && ['booked', 'noshow'].includes(bk.status)) {
      const r = await env.STUDIO_DB.prepare("UPDATE bookings SET status = 'canceled', changed_at = ? WHERE id = ? AND status = ?").bind(Date.now(), bk.id, bk.status).run();
      if (r.meta && r.meta.changes) await afterCancel(env, ctx, studio, bk, false, true);
    } else if (b.action === 'noshow' && bk.status === 'booked') {
      await env.STUDIO_DB.prepare("UPDATE bookings SET status = 'noshow', changed_at = ? WHERE id = ?").bind(Date.now(), bk.id).run();
    } else if (b.action === 'restore' && bk.status === 'noshow') {
      await env.STUDIO_DB.prepare("UPDATE bookings SET status = 'booked', changed_at = ? WHERE id = ?").bind(Date.now(), bk.id).run();
    } else return err('action');
    return json({ ok: true });
  }
  if (path === 'charge') {   // { id, amount } — the studio charges a no-show / late cancel from the saved card
    const bk = await env.STUDIO_DB.prepare('SELECT * FROM bookings WHERE id = ? AND studio_id = ?').bind(String(b.id || ''), studio.id).first();
    const amount = Math.round(Number(b.amount) * 100);
    if (!bk || !bk.card_pm || !bk.stripe_customer || !(amount >= 50)) return err('charge');
    if (!(bk.status === 'noshow' || (bk.status === 'canceled' && bk.late_cancel))) return err('not_chargeable');
    try {
      const pi = await stripe(env, studio, 'POST', 'payment_intents', {
        amount, currency: studio.settings.currency.toLowerCase(), customer: bk.stripe_customer, payment_method: bk.card_pm,
        off_session: 'true', confirm: 'true', description: `${studio.settings.brand.name} — ${bk.status === 'noshow' ? 'неявяване' : 'късен отказ'}`,
        'metadata[booking]': bk.id,
      });
      if (pi.status === 'succeeded') {   // the fee into the register (never in the way of the charge)
        await posRecord(env, studio, { phone: bk.phone, name: bk.name, items: [{ kind: 'fee', ref: bk.id, name: bk.status === 'noshow' ? 'Такса неявяване' : 'Такса късен отказ', qty: 1, list: amount / 100, price: amount / 100, vat: 'Б' }],
          cash: 0, card: amount / 100, terminal: 'stripe', by: String(b.by || '').trim().slice(0, 40) }, posDeps(studio)).catch((e) => console.warn('[studio] fee → pos', e && e.message));
      }
      return json({ ok: pi.status === 'succeeded', status: pi.status });
    } catch (e) {
      return json({ error: 'stripe', detail: e.message }, 402);
    }
  }
  if (path === 'book') {   // { phone, name, time, service? } — a client who called: any free time, no card / code asked
    const svc = serviceOf(studio.settings, b.service);
    const st = stFor(studio.settings, svc);
    const phone = normPhone(b.phone);
    const name = String(b.name || '').trim().slice(0, 80);
    const m = /^(\d{4}-\d{2}-\d{2})[ T]([01]\d|2[0-3]):([0-5]\d)$/.exec(String(b.time || ''));
    if (!phone || !name || !m) return err('who');
    const ms = zonedMs(m[1], `${m[2]}:${m[3]}`, st.timezone);
    if (ms < Date.now() - 3600e3) return err('past');
    const len = st.slot.minutes * 60000;
    const id = newId();
    const now = Date.now();
    const cal = calOf(st, svc);
    const res = await insertHour(env, studio, st, cal, { id, start: ms, end: ms + len, phone, name, source: 'admin', now });
    if (res !== 'ok') return err(res === 'yours' ? 'client_busy' : 'taken', 409);
    // the client's card, if one holds this service (b.useCard: 'none' = the single price)
    const kc = st.cards.length ? (await pickCards(env, studio, phone, svc ? svc.id : '', [ms], b.useCard === 'none' ? 'none' : String(b.useCard || '')))[0] : null;
    await saveMeta(env, studio, id, svc, Boolean(kc));
    if (kc) await useCard(env, studio, id, kc, svc ? svc.id : '');
    await upsertClient(env, studio.id, phone, { name });
    if (!(await hoursOpen(env, studio, phone))) await setHours(env, studio.id, phone, true);   // the studio booked them an hour: they must see it
    await bumpRev(env, studio.id);
    const bk = { id, start_ms: ms, end_ms: ms + len, phone, name, source: 'admin' };
    ctx.waitUntil((async () => {
      if (b.viber !== false) await viberBooking(env, studio, 'booked', bk);
      if (b.push !== false) await pushTo(env, studio, [phone], { body: `Записахме те: ${hourLabel(st, ms)}. До скоро!`, extra: { kind: 'booked', id } });
      if (gcalWrite(st, cal)) {
        try {
          const ev = await addEvent(env, gcalWrite(st, cal), bk, st.brand.name, await calNotes(env, studio, bk));
          await env.STUDIO_DB.prepare('UPDATE bookings SET gcal_event = ? WHERE id = ?').bind(ev, id).run();
        } catch (e) { console.warn('[studio] google event failed:', e.message); }
      }
    })());
    return json({ ok: true, id, onCard: Boolean(kc) });
  }
  if (path === 'notify') {   // { text } — a phone notification to the clients with hours ahead (closed tomorrow, …); never marketing
    const text = String(b.text || '').trim().slice(0, 200);
    if (!text) return err('text');
    if (!pushReady(env)) return json({ ok: false, sent: 0, reason: 'push_off' });
    // { phone }: only that client (a test from the studio's own phone)
    const phones = b.phone ? [normPhone(b.phone)].filter(Boolean) : ((await env.STUDIO_DB.prepare("SELECT DISTINCT phone FROM bookings WHERE studio_id = ? AND status = 'booked' AND start_ms > ?")
      .bind(studio.id, Date.now()).all()).results || []).map((r) => r.phone);
    return json({ ok: true, sent: await pushTo(env, studio, phones, { body: text, extra: { kind: 'notice' } }) });
  }
  // offers, gifts and news (admin → Оферти): a window in the app; a phone notification only to clients who said yes
  if (path === 'promos') return json({ promos: await adminPromoList(env, studio), pushLive: pushReady(env), pushIos: apnsReady(env), pushAndroid: fcmReady(env) });
  if (path === 'promo-count') return json(await adminPromoCount(env, studio, b, normPhone));
  if (path === 'promo') {
    const r = await adminPromoCreate(env, ctx, studio, b, normPhone, newId);
    return r.error ? err(r.error) : json({ ok: true, ...r });
  }
  if (path === 'promo-stop') { await adminPromoStop(env, studio, b.id); return json({ ok: true }); }
  if (path === 'push') {
    const d = await pushDevices(env, studio.id);
    return json({ live: pushReady(env), ios: apnsReady(env), android: fcmReady(env), devices: d.ios + d.android, byOs: d });
  }
  if (path === 'clients') {   // the studio's clients, newest first, with their hours
    const rows = (await env.STUDIO_DB.prepare(
      `SELECT c.phone, c.name, c.email, c.card_last4, c.code, c.created_at,
         (SELECT COUNT(*) FROM bookings x WHERE x.studio_id = c.studio_id AND x.phone = c.phone AND x.status = 'booked' AND x.start_ms < ?) AS done,
         (SELECT COUNT(*) FROM bookings x WHERE x.studio_id = c.studio_id AND x.phone = c.phone AND x.status = 'booked' AND x.start_ms >= ?) AS ahead,
         (SELECT COUNT(*) FROM bookings x WHERE x.studio_id = c.studio_id AND x.phone = c.phone AND (x.status = 'noshow' OR x.late_cancel = 1)) AS missed
       FROM clients c WHERE c.studio_id = ? ORDER BY c.created_at DESC LIMIT 1000`,
    ).bind(Date.now(), Date.now(), studio.id).all()).results || [];
    if (studio.settings.pinLogin) {
      const pins = new Set(((await env.STUDIO_DB.prepare("SELECT phone FROM client_pins WHERE studio_id = ? AND pin_hash <> ''").bind(studio.id).all()).results || []).map((x) => x.phone));
      for (const c of rows) c.pin = pins.has(c.phone);
    }
    if (studio.settings.menu !== 'off') { const food = await foodPhones(env, studio.id, studio.settings.menu); for (const c of rows) c.food = food(c.phone); }
    if (studio.settings.menu === 'named') { const on = await namedPhones(env, studio.id); for (const c of rows) { c.menu = on.has(c.phone); if (!c.menu) delete c.food; } }
    return json({ clients: rows });
  }
  if (path === 'client-menu') {   // { phone, on } — „Само за избрани клиенти“: the menu for this client
    const phone = normPhone(b.phone);
    if (studio.settings.menu !== 'named') return err('not_found', 404);
    if (!phone || !(await getClient(env, studio.id, phone))) return err('who');
    return json(await setNamed(env, studio.id, phone, b.on === true));
  }
  if (path === 'client-hours') {   // { phone, on } — opens or closes the hours for a client who came for the menu
    const phone = normPhone(b.phone);
    if (studio.settings.menu === 'off') return err('not_found', 404);
    if (!phone || !(await getClient(env, studio.id, phone)) || (await forClient(env, studio, phone)).settings.menu === 'off') return err('who');
    const r = await adminHours(env, studio, phone, b.on === true);
    return r.error ? err(r.error, 409) : json(r);
  }
  if (path === 'pin-reset') {   // { phone } — the client forgot the PIN: the next sign-in with this phone sets a new one
    if (!studio.settings.pinLogin) return err('not_found', 404);
    const phone = normPhone(b.phone);
    if (!phone || !(await getClient(env, studio.id, phone))) return err('who');
    await setPin(env, studio.id, phone, '');
    return json({ ok: true });
  }
  // the phone's activity of one client (the trainer's detail; the tablet with the studio's admin token): ?phone=
  if (path === 'activity') {
    const phone = normPhone(url.searchParams.get('phone') || b.phone);
    if (!phone) return err('who');
    return json({ phone, days: await activityOf(env, studio, phone, Number(url.searchParams.get('days')) || 30) });
  }
  // cards and packages (admin → Карти): the clients' requests and cards; a card's photo
  if (path === 'cards') return json({ cards: await adminCards(env, studio), stripe: hasStripe(studio) });
  if (path === 'card') {
    const cardRowOf = () => env.STUDIO_DB.prepare('SELECT * FROM client_cards WHERE id = ? AND studio_id = ?').bind(String(b.id || ''), studio.id).first();
    const before = await cardRowOf().catch(() => null);
    const r = await adminCard(env, studio, b, { stripe });
    if (r.error) return err(r.error, r.status);
    const after = await cardRowOf().catch(() => null);
    // the money of the card into the register: paid in cash at the desk, taken from the card, given back
    const by = String(b.by || '').trim().slice(0, 40);
    if (after && before) {
      if (b.action === 'activate' && after.paid > 0) await cardToPos(env, studio, after, { amount: after.paid, how: 'cash', by });
      if (b.action === 'charge' && after.paid > 0) await cardToPos(env, studio, after, { amount: after.paid, how: 'stripe', by });
      if (b.action === 'refund' && after.refunded > before.refunded) await cardToPos(env, studio, after, { amount: after.refunded - before.refunded, how: 'stripe', refund: true, by });
    }
    return json({ ok: true, cards: await adminCards(env, studio) });
  }
  if (path === 'card-sell') {   // { card, phone, name, amount, how: cash | card } — through the register too
    const r = await adminCardSell(env, studio, b, { normPhone, newId, upsertClient });
    if (!r.error) {
      const row = await env.STUDIO_DB.prepare('SELECT * FROM client_cards WHERE id = ?').bind(r.id).first().catch(() => null);
      if (row && row.paid > 0) await cardToPos(env, studio, row, { amount: row.paid, how: b.how === 'card' ? 'card' : 'cash', by: String(b.by || '').trim().slice(0, 40) });
    }
    return r.error ? err(r.error, r.status) : json({ ok: true, id: r.id, cards: await adminCards(env, studio) });
  }
  // the desk (admin → Каса): goods, services and cards sold at the reception, the shift, the day's report (pos.js)
  if (path.startsWith('pos')) {
    const deps = posDeps(studio);
    const fn = { pos: () => posState(env, studio, deps), 'pos/product': () => posProduct(env, studio, b, deps), 'pos/stock': () => posStock(env, studio, b),
      'pos/shift': () => posShift(env, studio, b), 'pos/sale': () => posSale(env, studio, b, deps), 'pos/storno': () => posStorno(env, studio, b, deps),
      'pos/report': () => posReport(env, studio, url), 'pos/stock-log': () => posStockLog(env, studio, url), 'pos/client': () => posClient(env, studio, url, deps), 'pos/fiscal': () => posFiscal(env, studio, b) }[path];
    if (!fn) return err('not_found', 404);
    const r = await fn();
    return r.error ? err(r.error, r.status) : json(r);
  }
  if (path === 'image') {   // { kind: 'banner' | 'svc', id, n, dataUrl } — a banner at the top, a photo of a service (like the logo; no SVG)
    const m = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(b.dataUrl || ''));
    const kind = String(b.kind || ''), id = String(b.id || ''), n = kind === 'svc' ? Math.round(Number(b.n)) : 0;
    if (!m || m[2].length > 760000 || !['banner', 'svc'].includes(kind) || !/^[a-z0-9-]{1,24}$/.test(id) || !(n >= 0 && n < (kind === 'svc' ? 4 : 3))) return err('photo');   // svc n=3: the service's icon
    const bytes = b64bytes(m[2]);
    if (sniffType(bytes) !== m[1]) return err('photo');   // the bytes must be the picture they say they are
    await env.page_content.put(`studio:img:${studio.id}:${kind}:${id}:${n}`, bytes);   // raw bytes: served without decoding
    const th = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(b.thumb || ''));   // the small copy for lists (≤ 60 KB)
    if (th && th[1].length <= 80000) { const tb = b64bytes(th[1]); if (sniffType(tb) === 'image/jpeg') await env.page_content.put(`studio:img:${studio.id}:${kind}:${id}:${n}:t`, tb); }
    else await env.page_content.delete(`studio:img:${studio.id}:${kind}:${id}:${n}:t`);   // no old small copy of another picture
    // the original (smaller than 1600 px) and where it was framed: the admin can frame it again later without a new upload
    const o = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(b.orig || ''));
    if (o && o[2].length <= 900000) {
      const c = b.crop && typeof b.crop === 'object' ? b.crop : {};
      const num = (x, lo, hi) => Math.min(hi, Math.max(lo, Number(x) || 0));
      const crop = { s: num(c.s, 0.05, 20), x: num(c.x, -5, 5), y: num(c.y, -5, 5), rot: [0, 90, 180, 270].includes(Number(c.rot)) ? Number(c.rot) : 0, enh: Boolean(c.enh) };
      await env.page_content.put(`studio:img:${studio.id}:${kind}:${id}:${n}:o`, JSON.stringify({ type: o[1], b64: o[2], crop }));
    } else if (b.keepOrig && b.crop && typeof b.crop === 'object') {   // framed again: the kept original stays, only the framing is new (no 1 MB upload)
      const okey = `studio:img:${studio.id}:${kind}:${id}:${n}:o`, cur = await env.page_content.get(okey);
      if (cur) {
        const c = b.crop, num = (x, lo, hi) => Math.min(hi, Math.max(lo, Number(x) || 0)), v0 = JSON.parse(cur);
        v0.crop = { s: num(c.s, 0.05, 20), x: num(c.x, -5, 5), y: num(c.y, -5, 5), rot: [0, 90, 180, 270].includes(Number(c.rot)) ? Number(c.rot) : 0, enh: Boolean(c.enh) };
        await env.page_content.put(okey, JSON.stringify(v0));
      }
    }
    const v = Date.now() % 1e9;
    const st = studio.settings;
    if (kind === 'banner') {
      const list = st.banners.some((x) => x.id === id) ? st.banners.map((x) => (x.id === id ? { ...x, v } : x)) : [...st.banners, { id, v, link: '' }];
      return json({ v, settings: await saveSettings(env, studio, { ...st, banners: list.slice(0, 3) }) });
    }
    const svc = st.services.find((x) => x.id === id);
    if (!svc) return json({ v });   // a service not saved yet: its photo waits for it
    if (n === 3) return json({ v, settings: await saveSettings(env, studio, { ...st, services: st.services.map((x) => (x.id === id ? { ...x, icon: v } : x)) }) });
    const photos = [...svc.photos]; while (photos.length < n) photos.push(0); photos[n] = v;
    return json({ v, settings: await saveSettings(env, studio, { ...st, services: st.services.map((x) => (x.id === id ? { ...x, photos } : x)) }) });
  }
  if (path === 'card-photo') {   // { card, dataUrl } — the photo of a card in the app (like the logo; no SVG)
    const m = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(b.dataUrl || ''));
    const id = String(b.card || '');
    if (!m || m[2].length > 560000 || !/^[a-z0-9-]{1,24}$/.test(id)) return err('photo');
    await env.page_content.put(`studio:cardimg:${studio.id}:${id}`, JSON.stringify({ type: m[1], b64: m[2] }));
    const v = Date.now() % 1e9;
    const cards = studio.settings.cards.map((c) => (c.id === id ? { ...c, photo: v } : c));
    if (!cards.some((c) => c.id === id)) return json({ photo: v });   // a card not saved yet: its photo waits for it
    return json({ photo: v, settings: await saveSettings(env, studio, { ...studio.settings, cards }) });
  }
  if (path === 'code') {   // upsert { code, label, usesLeft, perClient, validTo, active }
    const code = String(b.code || '').trim();
    if (!/^[\p{L}\p{N}_-]{2,40}$/u.test(code)) return err('code');
    const n = (v) => (v === null || v === undefined || v === '' ? null : Math.max(0, Math.round(Number(v))));
    await env.STUDIO_DB.prepare(
      `INSERT INTO codes (studio_id, code, label, uses_left, per_client, valid_to, active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (studio_id, code) DO UPDATE SET label = excluded.label, uses_left = excluded.uses_left, per_client = excluded.per_client,
       valid_to = excluded.valid_to, active = excluded.active`,
    ).bind(studio.id, code, String(b.label || '').slice(0, 80), n(b.usesLeft), n(b.perClient), n(b.validTo), b.active === false ? 0 : 1, Date.now()).run();
    return json({ ok: true });
  }
  return err('not_found', 404);
}

/* ── the platform owner: studios are made here (X-Master-Key) ── */
async function handleMaster(env, request, b) {
  const want = String(env.STUDIO_MASTER_KEY || '');
  const got = String(request.headers.get('X-Master-Key') || '');
  if (want.length < 16 || got !== want) return err('unauthorized', 401);
  const id = String(b.id || '').toLowerCase();
  if (!/^[a-z0-9-]{2,40}$/.test(id) || !/^\d{5}$/.test(String(b.pin || ''))) return err('id_or_pin');
  const exists = await env.STUDIO_DB.prepare('SELECT id FROM studios WHERE id = ?').bind(id).first();
  if (exists) {
    await env.STUDIO_DB.prepare('UPDATE studios SET pin_hash = ? WHERE id = ?').bind(await pinHash(String(b.pin)), id).run();
  } else {
    const st = normalizeSettings({ ...(b.settings || {}), brand: { name: b.name || id } });
    await env.STUDIO_DB.prepare('INSERT INTO studios (id, settings, secrets, pin_hash, version, created_at) VALUES (?, ?, ?, ?, 1, ?)')
      .bind(id, JSON.stringify(st), '{}', await pinHash(String(b.pin)), Date.now()).run();
  }
  studioMemo.delete(id);
  return json({ ok: true, id, created: !exists });
}

/* ── a studio's own address (burgas.<STUDIO_ROOT_DOMAIN>): its page, from the site (cached at the edge) ── */
const ORIGIN = 'https://biocode.website';
// what the app's own domain shows from the site: the landing, the studio page and their files — nothing else of the site
const LANDING_PATHS = /^\/(studio\.html|studio-privacy\.html|studio-support\.html|xems-advice\.js|studio-menu\.js|studio-food-art\.js|studio-app\/landing\/[\w.-]+|\.well-known\/apple-app-site-association)$/;
const list = (v) => String(v || '').toLowerCase().split(',').map((x) => x.trim()).filter(Boolean);

/** xbody.online: the landing (/) and the studio page, served from the site; www.xbody.online → xbody.online */
async function handleLanding(request, env, url, host) {
  const bare = host.replace(/^www\./, '');
  if (!list(env.STUDIO_LANDING_HOSTS).includes(bare)) return null;
  if (host !== bare) return Response.redirect(`https://${bare}${url.pathname}${url.search}`, 301);
  if (url.pathname.startsWith('/api/')) return null;
  const path = url.pathname === '/' || url.pathname === '/index.html' ? '/xb-studio.html' : url.pathname;
  if (path !== '/xb-studio.html' && !LANDING_PATHS.test(path)) return Response.redirect(`https://${bare}/`, 302);
  const resp = await fetch(ORIGIN + path + url.search, { cf: { cacheTtl: 300, cacheEverything: true } });
  const headers = new Headers({ 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff' });
  const type = resp.headers.get('Content-Type');
  if (type) headers.set('Content-Type', type);
  return new Response(resp.body, { status: resp.status, headers });
}

export async function handleStudioSite(request, env) {
  const url = new URL(request.url);
  const host = url.hostname.toLowerCase();
  const landing = await handleLanding(request, env, url, host);
  if (landing) return landing;
  const root = list(env.STUDIO_ROOT_DOMAIN).find((r) => host.endsWith('.' + r));
  if (!root || url.pathname.startsWith('/api/')) return null;
  if (!/^[a-z0-9-]{2,40}$/.test(host.slice(0, -(root.length + 1))) || host.startsWith('www.')) return null;
  if (url.pathname === '/admin.webmanifest') {   // the admin as an app of its own on the phone's home screen (studio.html, /admin)
    const slug = host.slice(0, -(root.length + 1));
    const studio = env.STUDIO_DB ? await loadStudio(env, root === 'xbody.online' ? { burgas: 'xbody', nutriin: 'menulab' }[slug] || slug : slug).catch(() => null) : null;
    const icon = (n, purpose) => ({ src: `${ORIGIN}/studio-app/landing/admin-${n}.png`, sizes: `${n}x${n}`, type: 'image/png', purpose });
    return new Response(JSON.stringify({ id: '/admin', name: `Админ · ${studio ? studio.settings.brand.name : 'XB-Studio'}`, short_name: 'Студио Админ', lang: 'bg',
      start_url: '/admin', scope: '/admin', display: 'standalone', background_color: '#f2f2f7', theme_color: '#334155',
      icons: [icon(192, 'any'), icon(512, 'any'), icon(512, 'maskable')] }),
    { headers: { 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'public, max-age=300' } });
  }
  if (url.pathname === '/xems-advice.js' || url.pathname === '/studio-menu.js' || url.pathname === '/studio-food-art.js') {   // what the studio page loads next to itself: the advice (one file for the app, the PWA, the tablet), „Моето меню“
    const js = await fetch(ORIGIN + url.pathname, { cf: { cacheTtl: 300, cacheEverything: true } });
    return new Response(js.body, { status: js.status, headers: { 'Content-Type': 'text/javascript; charset=utf-8',
      'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff' } });
  }
  const slug = /^\/([a-z0-9][a-z0-9-]{1,39})\/?$/.exec(url.pathname.toLowerCase());
  if (slug && slug[1] === 'specialist') return Response.redirect(`https://${host}/?apply`, 302);
  if (slug && slug[1] !== 'admin' && env.STUDIO_DB && request.method === 'GET') {   // a specialist's own page
    const sub = host.slice(0, -(root.length + 1)), studio = await loadStudio(env, root === 'xbody.online' ? { burgas: 'xbody', nutriin: 'menulab' }[sub] || sub : sub).catch(() => null);
    const p = studio && (await specialistPage(env, studio, slug[1], { host, site: ORIGIN }).catch((e) => { console.error('[studio] specialist:', e.message); return null; }));
    if (p) return new Response(p.html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=60', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; img-src 'self' ${ORIGIN}; base-uri 'none'; form-action 'none'; frame-ancestors 'self'` } });
  }
  const page = env.STUDIO_PAGE_URL || 'https://biocode.website/studio.html';
  const resp = await fetch(page, { cf: { cacheTtl: 300, cacheEverything: true } });
  if (/^(menulab|nutriin)\./.test(host) && resp.ok && !url.pathname.startsWith('/admin')) {   // its own name and picture where the link is shared (Viber, Messenger)
    const t = 'Nutriin — меню по Вашите цели', d = 'Седмично меню, съобразено с целите, вкуса и здравето Ви.', pic = `${ORIGIN}/studio-app/landing/nutriin-menu-og.png`;
    return new Response((await resp.text()).replace('<title>Записване</title>', () => `<title>${t}</title>\n<meta name="description" content="${d}">\n<meta property="og:type" content="website">\n<meta property="og:title" content="${t}">\n<meta property="og:description" content="${d}">\n<meta property="og:url" content="https://${host}/">\n<meta property="og:image" content="${pic}">\n<meta name="twitter:card" content="summary_large_image">`),
      { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff' } });
  }
  return new Response(resp.body, {
    status: resp.status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff' },
  });
}

/* ── the router ── */
export async function handleStudioApi(request, env, ctx, opts = {}) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/s/')) return null;
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (!env.STUDIO_DB) return err('not_configured', 503);
  acuityFree = opts.acuityFree || null;
  aiHook = opts.ai || null;
  moveHook = opts.move || null;
  acuityClient = opts.acuityClient || null;
  const path = url.pathname.slice('/api/s/'.length);
  if (path === 'google-hook') return request.method === 'POST' ? handleGoogleHook(env, request).catch((e) => { console.error('[studio] google hook:', e.message); return err('server', 500); }) : err('not_found', 404);
  const limit = (name) => (opts.rateLimit ? opts.rateLimit(name) : null);
  try {
    const body = request.method === 'GET' ? {} : await readBody(request, path === 'admin/image' || path === 'admin/spec-photo' || path === 'menu/photo' ? 1800000 : path === 'menu/week' || path === 'menu/intake' || path === 'menu/phone' ? 40000 : path === 'admin/logo' || path === 'admin/card-photo' ? 800000 : path === 'admin/settings' ? 160000 : path === 'book' || path === 'admin/pos/sale' ? 20000 : 8192);   // settings: the services' own pages
    if (!body) return err('body');
    if (path === 'master/studio' && request.method === 'POST') return await handleMaster(env, request, body);

    if (request.method === 'GET' && path === 'list') return await handleList();
    if (request.method === 'POST' && path === 'find') return (await limit('STUDIO_VERIFY')) || (await handleFind(env, body));
    if (request.method === 'GET' && path === 'nutriin') return await handleNutriinLinks(env);
    if (request.method === 'GET' && path === 'by-xems') return (await limit('STUDIO_VERIFY')) || (await handleByXems(env, url));
    if (request.method === 'POST' && path === 'pin-login') return (await limit('STUDIO_VERIFY')) || (await handlePinLogin(env, body));

    const id = slugFrom(env, url, body);
    // pictures need no studio row: straight from the edge cache, else from KV (the key carries the studio's id)
    if (request.method === 'GET' && (path === 'logo' || path === 'image' || path === 'card-photo')) return id ? await servePicture(env, ctx, request, url, path, id) : err('studio', 404);
    const studio = id ? await loadStudio(env, id) : null;
    if (!studio) return err('studio', 404);

    if (request.method === 'GET' && path === 'config') {
      return json({ ...publicSettings(studio.settings, studio.version, hasStripe(studio)), emailLogin: emailOn(env) }, 200, { 'Cache-Control': 'public, max-age=60, stale-while-revalidate=86400' });   // shown at once from the browser, refreshed behind
    }
    if (request.method === 'GET' && path === 'trainer') { const t = await publicCard(env, studio, url.searchParams.get('t')); return t ? json(t) : err('not_found', 404); }
    if (request.method === 'POST' && path === 'apply') { const rl = await limit('STUDIO_VERIFY'); if (rl) return rl; const r = await apply(env, studio, body); return json(r.data, r.status); }
    if (request.method === 'GET' && path === 'availability') return await handleAvailability(env, ctx, studio, url);
    if (request.method === 'POST' && path === 'nutrition') return (await limit('STUDIO_MANAGE')) || (await handleNutrition(env, studio, body));

    if (path.startsWith('admin/')) {
      const sub = path.slice(6);
      if (sub === 'login' && request.method === 'POST') return (await limit('STUDIO_LOGIN')) || (await handleLogin(env, studio, body));
      const role = await adminStudio(env, request, studio);
      if (!role) return err('unauthorized', 401);
      if (sub === 'logout' && request.method === 'POST') {
        await env.STUDIO_DB.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').bind(await sha256(String(request.headers.get('Authorization')).replace(/^Bearer\s+/i, ''))).run();
        return json({ ok: true });
      }
      if (role.includes(TRAINER_MARK)) {   // only the menus of the own group
        const t = await trainerOf(env, studio.id, role.split(TRAINER_MARK)[1]);
        if (!t || !t.active) return err('unauthorized', 401);
        if (!TRAINER_ALLOWED.has(`${request.method} ${sub}`)) return err('staff', 403);
        if (sub === 'pin-reset') return (await inGroup(env, studio.id, normPhone(body && body.phone), t.id)) ? await handleAdmin(env, ctx, studio, request, sub, body, url) : err('not_found', 404);   // an own client forgot the PIN
        if (sub === 'state') { const p = await pageRow(env, studio.id, t); return json({ role: 'trainer', id: t.id, name: t.name, slug: p.slug, agreed: p.agreed_at > 0, fee: studio.settings.menuFee ? ((await unpaid(env, studio, t.id, Date.now())) ? 'late' : 'on') : '', settings: { menu: studio.settings.menu }, version: studio.version }); }
        if (sub.startsWith('spec-')) { const r = await editPage(env, studio, sub, request.method, body, t, false, { bytesOf: pictureBytes }); return json(r.data, r.status); }
        return await handleAdminMenu(env, studio, request, sub, body, url, t);
      }
      if (role === 'staff') {
        if (!STAFF_ALLOWED.has(`${request.method} ${sub}`) || (sub === 'booking' && !['cancel', 'noshow', 'restore'].includes(body && body.action))) return err('staff', 403);
        if (sub === 'state') return await adminState(env, studio, 'staff');
      }
      if (sub === 'growth' && request.method === 'GET') return json(await adminGrowth(env, studio));
      if (sub === 'usage' && request.method === 'GET') return json(await adminUsage(env, studio, url));
      if (sub === 'ai-text' && request.method === 'POST') return (await limit('STUDIO_AI')) || (await handleAiText(studio, body));
      if (sub === 'spec-apply' && request.method === 'POST') { const r = await decide(env, studio, body); for (const t of r.data.trainers || []) if (!t.slug) t.slug = (await pageRow(env, studio.id, t)).slug; return json({ ...r.data, apply: await applicants(env, studio.id) }, r.status); }
      if (sub.startsWith('spec-')) {
        const t = await trainerOf(env, studio.id, String((request.method === 'GET' ? url.searchParams.get('t') : body.t) || ''));
        if (!t) return err('not_found', 404);
        const r = await editPage(env, studio, sub, request.method, body, t, true, { bytesOf: pictureBytes }); return json(r.data, r.status);
      }
      if (/^trainers?$/.test(sub)) { const r = await adminTrainers(env, studio, sub, request.method, body || {});
        if (r.data.trainers) for (const t of r.data.trainers) if (!t.slug) t.slug = (await pageRow(env, studio.id, t)).slug;   // the address is there before the QR is printed
        return json(sub === 'trainers' && r.status === 200 ? { ...r.data, apply: await applicants(env, studio.id) } : r.data, r.status); }
      if (/^menus?(-|$)/.test(sub)) return await handleAdminMenu(env, studio, request, sub, body, url);
      return await handleAdmin(env, ctx, studio, request, sub, body, url);
    }
    if (request.method !== 'POST') return err('not_found', 404);
    if (HOURS_ONLY.has(path) && !(await hoursOpen(env, studio, normPhone(body && body.phone)))) return err('food_only', 403);
    const rl = await limit(path === 'book' || path === 'guarantee' ? 'STUDIO_BOOK' : path.startsWith('verify') ? 'STUDIO_VERIFY' : 'STUDIO_MANAGE');
    if (rl) return rl;
    switch (path) {
      case 'guarantee': return await handleGuarantee(env, studio, body);
      case 'book': return await handleBook(env, ctx, studio, body);
      case 'code': return await handleCode(env, studio, body);
      case 'mine': return await handleMine(env, studio, body);
      case 'cancel': return await handleCancel(env, ctx, studio, body);
      case 'move': return await handleMove(env, ctx, studio, body);
      case 'forget': return await handleForget(env, ctx, studio, body);
      case 'push': return await handlePush(env, studio, body);
      case 'inbox': return await handleInbox(env, studio, body);
      case 'card-request': case 'card-guarantee': case 'card-cancel': case 'card-skip': return await handleClientCard(env, studio, path, body);
      case 'activity': case 'activity-off': return await handleActivity(env, studio, path, body, ctx);
      case 'hello': return await handleHello(env, studio, body);
      case 'menu': case 'menu/intake': case 'menu/week': case 'menu/phone': case 'menu/known': case 'menu/talk': case 'menu/move': case 'menu/ai': return await handleMenu(env, studio, path, body, ctx);
      case 'menu/ask': case 'menu/photo': return (await limit('STUDIO_AI')) || (await handleMenu(env, studio, path, body, ctx));
      case 'pin': return await handlePinSet(env, studio, body);
      case 'profile': return await handleProfile(env, studio, body);
      case 'verify/start': return await handleVerifyStart(env, studio, body);
      case 'verify/finish': return await handleVerifyFinish(env, studio, body);
      default: return err('not_found', 404);
    }
  } catch (e) {
    console.error('[studio] failed:', path, e && e.message);
    return err('server', 500);
  }
}
