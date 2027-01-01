/**
 * Offers, gifts and news from the studio to its clients (admin → Оферти).
 *
 * Two ways to the client, one message:
 *  - a window in the app when it opens (every client the message is for; iPhone, Android and the web alike);
 *  - a phone notification (iPhone, APNs) — ONLY to clients who said yes to offers in the app (App Store 4.5.4:
 *    promotions by push need an explicit opt-in shown in the app and a way out). Android has no server push: there the
 *    window shows the message the next time the app opens.
 *
 * Who gets it: everybody (new clients too, while it runs), chosen clients, or clients by filters taken from their
 * hours (an hour ahead, new, not seen for N days, at least N visits, no visit yet). The filters are worked out when the
 * message is sent: those who match then are its clients.
 */
import { foodPhones } from './menu-access.js';
import { pushTo, pushReady } from './push.js';

export const PROMO_KINDS = ['gift', 'offer', 'news'];
export const PROMO_ACTIONS = ['none', 'book', 'code'];
const MAX_PHONES = 2000;

const clampInt = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const text = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);

/** the audience as the admin sent it, made safe: { type: all | filter | phones, filter: {...}, phones: [...] } */
export function normAudience(a, normPhone) {
  const type = ['all', 'filter', 'phones'].includes(a && a.type) ? a.type : 'all';
  const f = (a && a.filter) || {};
  const filter = {};
  if (f.ahead) filter.ahead = true;
  if (f.fresh != null && f.fresh !== false) filter.fresh = clampInt(f.fresh, 1, 365, 30);   // registered in the last N days
  if (f.away != null && f.away !== false) filter.away = clampInt(f.away, 7, 730, 30);      // last visit more than N days ago
  if (f.visits != null && f.visits !== false) filter.visits = clampInt(f.visits, 1, 500, 5); // at least N visits
  if (f.none) filter.none = true;                                                          // no visit yet
  const phones = type === 'phones' ? [...new Set((Array.isArray(a.phones) ? a.phones : []).map(normPhone).filter(Boolean))].slice(0, MAX_PHONES) : [];
  return { type, filter, phones };
}

/** the studio's clients with what the filters read: visits done, hours ahead, last visit */
async function clientFacts(env, studioId) {
  const now = Date.now();
  return (await env.STUDIO_DB.prepare(
    `SELECT c.phone, c.name, c.created_at,
       (SELECT COUNT(*) FROM bookings x WHERE x.studio_id = c.studio_id AND x.phone = c.phone AND x.status = 'booked' AND x.start_ms < ?) AS done,
       (SELECT COUNT(*) FROM bookings x WHERE x.studio_id = c.studio_id AND x.phone = c.phone AND x.status = 'booked' AND x.start_ms >= ?) AS ahead,
       (SELECT MAX(x.start_ms) FROM bookings x WHERE x.studio_id = c.studio_id AND x.phone = c.phone AND x.status = 'booked' AND x.start_ms < ?) AS last
     FROM clients c WHERE c.studio_id = ? LIMIT 5000`,
  ).bind(now, now, now, studioId).all()).results || [];
}

export function matches(c, filter, now = Date.now()) {
  if (filter.ahead && !c.ahead) return false;
  if (filter.fresh && !(c.created_at >= now - filter.fresh * 864e5)) return false;
  if (filter.away && !(c.done > 0 && !c.ahead && c.last < now - filter.away * 864e5)) return false;
  if (filter.visits && !(c.done >= filter.visits)) return false;
  if (filter.none && c.done > 0) return false;
  return true;
}

async function optedIn(env, studioId) {
  return new Set(((await env.STUDIO_DB.prepare('SELECT phone FROM promo_optin WHERE studio_id = ? AND yes = 1').bind(studioId).all()).results || []).map((r) => r.phone));
}
async function devicesOf(env, studioId) {
  return new Set(((await env.STUDIO_DB.prepare('SELECT DISTINCT phone FROM push_tokens WHERE studio_id = ?').bind(studioId).all()).results || []).map((r) => r.phone));
}

/** whom it reaches: every client it is for, and of them those a phone notification may go to */
export async function resolveAudience(env, studioId, aud, menu = '') {
  const food = await foodPhones(env, studioId, menu);   // who uses only the menu gets no offers
  const all = (await clientFacts(env, studioId)).filter((c) => !food(c.phone));
  const now = Date.now();
  const list = aud.type === 'all' ? all : aud.type === 'phones' ? all.filter((c) => aud.phones.includes(c.phone)) : all.filter((c) => matches(c, aud.filter, now));
  const phones = list.map((c) => c.phone);
  const yes = await optedIn(env, studioId);
  const dev = await devicesOf(env, studioId);
  return { phones, push: phones.filter((p) => yes.has(p) && dev.has(p)) };
}

function readPromo(b) {
  return {
    kind: PROMO_KINDS.includes(b.kind) ? b.kind : 'offer',
    title: text(b.title, 60),
    body: text(b.body, 300),
    code: text(b.code, 40),
    action: PROMO_ACTIONS.includes(b.action) ? b.action : 'none',
    popup: b.popup !== false,
    push: Boolean(b.push),
    days: clampInt(b.days, 1, 90, 7),
  };
}

const promoOut = (r, seen) => ({
  id: r.id, kind: r.kind, title: r.title, body: r.body, code: r.code || '', action: r.action, popup: Boolean(r.popup),
  ends: r.ends_ms, at: r.created_at, ...(seen ? { seen: Boolean(seen.seen_at), used: seen.act === 'use' } : { seen: false, used: false }),
});

/** admin: { audience } → how many clients, how many of them may get a phone notification */
export async function adminPromoCount(env, studio, b, normPhone) {
  const r = await resolveAudience(env, studio.id, normAudience(b.audience, normPhone), studio.settings.menu);
  return { n: r.phones.length, push: pushReady(env) ? r.push.length : 0, pushLive: pushReady(env) };
}

/** admin: send. The window starts at once; the phone notification goes now, to those who said yes */
export async function adminPromoCreate(env, ctx, studio, b, normPhone, newId) {
  const p = readPromo(b);
  if (!p.title || !p.body) return { error: 'text' };
  if (p.action === 'code') {
    if (!p.code) return { error: 'code' };
    const c = await env.STUDIO_DB.prepare('SELECT active, valid_to FROM codes WHERE studio_id = ? AND code = ?').bind(studio.id, p.code).first();
    if (!c || !c.active || (c.valid_to && c.valid_to < Date.now())) return { error: 'code' };
  } else p.code = '';
  if (!p.popup && !p.push) return { error: 'channel' };
  const aud = normAudience(b.audience, normPhone);
  const r = await resolveAudience(env, studio.id, aud, studio.settings.menu);
  if (aud.type !== 'all' && !r.phones.length) return { error: 'nobody' };
  const id = newId();
  const now = Date.now();
  await env.STUDIO_DB.prepare(
    `INSERT INTO promos (id, studio_id, kind, title, body, code, action, audience, phones, popup, push, pushed, starts_ms, ends_ms, active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 1, ?)`,
  ).bind(id, studio.id, p.kind, p.title, p.body, p.code, p.action, JSON.stringify(aud), JSON.stringify(aud.type === 'all' ? null : r.phones),
    p.popup ? 1 : 0, p.push ? 1 : 0, now, now + p.days * 864e5, now).run();
  let pushed = 0;
  if (p.push && r.push.length && pushReady(env)) {
    const send = pushTo(env, studio, r.push, { title: p.title, body: p.body, extra: { kind: 'promo', id } })
      .then((n) => env.STUDIO_DB.prepare('UPDATE promos SET pushed = ? WHERE id = ?').bind(n, id).run().then(() => n));
    if (r.push.length <= 50) pushed = await send; else ctx.waitUntil(send);   // a big list goes on after the answer
  }
  return { id, n: r.phones.length, push: r.push.length, pushed };
}

/** admin: the messages, newest first, with how many saw them and used them */
export async function adminPromoList(env, studio) {
  const rows = (await env.STUDIO_DB.prepare('SELECT * FROM promos WHERE studio_id = ? ORDER BY created_at DESC LIMIT 50').bind(studio.id).all()).results || [];
  const out = [];
  for (const r of rows) {
    const s = (await env.STUDIO_DB.prepare("SELECT COUNT(*) AS seen, SUM(CASE WHEN act = 'use' THEN 1 ELSE 0 END) AS used FROM promo_seen WHERE promo_id = ?").bind(r.id).first()) || {};
    const phones = JSON.parse(r.phones || 'null');
    out.push({ ...promoOut(r), push: Boolean(r.push), pushed: r.pushed || 0, live: Boolean(r.active) && r.ends_ms > Date.now(),
      audience: JSON.parse(r.audience || '{}'), to: phones ? phones.length : null, seenN: s.seen || 0, usedN: s.used || 0 });
  }
  return out;
}

export async function adminPromoStop(env, studio, id) {
  await env.STUDIO_DB.prepare('UPDATE promos SET active = 0 WHERE id = ? AND studio_id = ?').bind(String(id || ''), studio.id).run();
}

/** the client's own: what runs for them now (seen or not), and whether offers may come as a phone notification */
export async function clientInbox(env, studio, phone) {
  const now = Date.now();
  const rows = (await env.STUDIO_DB.prepare('SELECT * FROM promos WHERE studio_id = ? AND active = 1 AND starts_ms <= ? AND ends_ms > ? ORDER BY created_at DESC LIMIT 30')
    .bind(studio.id, now, now).all()).results || [];
  const mine = rows.filter((r) => { const ph = JSON.parse(r.phones || 'null'); return !ph || ph.includes(phone); });
  const seen = {};
  if (mine.length) {
    const s = (await env.STUDIO_DB.prepare(`SELECT promo_id, seen_at, act FROM promo_seen WHERE phone = ? AND promo_id IN (${mine.map(() => '?').join(',')})`)
      .bind(phone, ...mine.map((r) => r.id)).all()).results || [];
    for (const x of s) seen[x.promo_id] = x;
  }
  const o = await env.STUDIO_DB.prepare('SELECT yes FROM promo_optin WHERE studio_id = ? AND phone = ?').bind(studio.id, phone).first();
  return { promos: mine.map((r) => promoOut(r, seen[r.id])), optin: o ? Boolean(o.yes) : null };
}

/** the client saw it (closed the window) or used it (took the gift, booked) */
export async function clientPromoSeen(env, studio, phone, id, act) {
  const r = await env.STUDIO_DB.prepare('SELECT phones FROM promos WHERE id = ? AND studio_id = ?').bind(String(id || ''), studio.id).first();
  if (!r) return false;
  const ph = JSON.parse(r.phones || 'null');
  if (ph && !ph.includes(phone)) return false;
  await env.STUDIO_DB.prepare(
    `INSERT INTO promo_seen (promo_id, phone, seen_at, act) VALUES (?, ?, ?, ?)
     ON CONFLICT (promo_id, phone) DO UPDATE SET act = CASE WHEN excluded.act = 'use' THEN 'use' ELSE promo_seen.act END`,
  ).bind(id, phone, Date.now(), act === 'use' ? 'use' : 'seen').run();
  return true;
}

export async function clientPromoOptin(env, studio, phone, yes) {
  await env.STUDIO_DB.prepare(
    `INSERT INTO promo_optin (studio_id, phone, yes, at) VALUES (?, ?, ?, ?)
     ON CONFLICT (studio_id, phone) DO UPDATE SET yes = excluded.yes, at = excluded.at`,
  ).bind(studio.id, phone, yes ? 1 : 0, Date.now()).run();
}

export async function forgetPromos(env, studioId, phone) {
  await env.STUDIO_DB.prepare('DELETE FROM promo_optin WHERE studio_id = ? AND phone = ?').bind(studioId, phone).run();
  await env.STUDIO_DB.prepare('DELETE FROM promo_seen WHERE phone = ? AND promo_id IN (SELECT id FROM promos WHERE studio_id = ?)').bind(phone, studioId).run();
}
