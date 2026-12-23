/**
 * The phone's activity for the trainer: what Apple Health (iPhone) / Health Connect (Android) know about the client's
 * day, read by the studio app ONLY after the client said yes, and sent ONLY before a booked hour (studio.html: when the
 * app is opened in the 3 hours before it, at most every 90 minutes, and on „Пристигнах“) — a handful of requests per
 * training, never a stream. One summary per client and day; the trainer sees it in admin (the schedule) and the tablet
 * reads it with the studio's admin token (GET admin/activity?phone=…).
 *
 * Only day summaries are stored, never raw samples: steps and active kcal so far today, yesterday's steps (steps1), the
 * 7-day step average, last night's sleep and the night before (sleep1), resting heart rate and HRV with the client's own 14-day norm, workouts in the last 48 hours,
 * the latest weight. Kept 90 days; "Изтрий данните ми" and „Спри“ in the app delete them.
 */
import { zonedParts } from './slots.js';

const KEEP_DAYS = 90;
const MIN_GAP_MS = 5 * 60e3;   // two sends within 5 minutes: the second is not written (unless it is the check-in)

const num = (v, lo, hi, dec = 0) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < lo || n > hi) return undefined;
  const k = 10 ** dec;
  return Math.round(n * k) / k;
};
const ms = (v, now) => {
  const n = Number(v);
  return Number.isFinite(n) && n > now - 30 * 864e5 && n < now + 3600e3 ? Math.round(n) : undefined;
};
const WK_TYPE = /^[a-zA-Z_]{1,40}$/;

/** what the phone sent, cleaned: unknown fields dropped, every number in a sane range; null if nothing is left */
export function cleanActivity(raw, now = Date.now()) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const out = {
    steps: num(r.steps, 0, 100000),
    steps1: num(r.steps1, 0, 100000),
    steps7: num(r.steps7, 0, 100000),
    kcal: num(r.kcal, 0, 10000),
    sleep: num(r.sleep, 0, 16, 1),
    sleep1: num(r.sleep1, 0, 16, 1),
    rhr: num(r.rhr, 25, 150),
    rhr14: num(r.rhr14, 25, 150),
    hrv: num(r.hrv, 3, 300),
    hrv14: num(r.hrv14, 3, 300),
    weight: num(r.weight, 25, 350, 1),
    weightAt: ms(r.weightAt, now),
  };
  const wk = (Array.isArray(r.workouts) ? r.workouts : []).slice(0, 6).map((w) => ({
    type: WK_TYPE.test(String(w && w.type || '')) ? String(w.type) : 'other',
    min: num(w && w.min, 1, 600),
    kcal: num(w && w.kcal, 0, 5000),
    end: ms(w && w.end, now),
  })).filter((w) => w.min && w.end);
  if (wk.length) out.workouts = wk;
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return Object.keys(out).length ? out : null;
}

/** keep the client's summary for today (studio's time zone); → { ok, at } */
export async function saveActivity(env, studio, phone, raw, { checkin = false, os = '', now = Date.now() } = {}) {
  const data = cleanActivity(raw, now);
  const day = zonedParts(now, studio.settings.timezone).ymd;
  const db = env.STUDIO_DB;
  const prev = await db.prepare('SELECT at, checkin, data FROM client_activity WHERE studio_id = ? AND phone = ? AND day = ?').bind(studio.id, phone, day).first();
  if (!data && !checkin) return { ok: true, at: prev ? prev.at : null };
  if (prev && !checkin && now - prev.at < MIN_GAP_MS) return { ok: true, at: prev.at, kept: true };
  // the newer read wins; what it lacks (a watch not synced yet) stays from the earlier one of the same day
  const merged = { ...(prev ? JSON.parse(prev.data || '{}') : {}), ...(data || {}) };
  await db.prepare(
    `INSERT INTO client_activity (studio_id, phone, day, data, at, checkin, os) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (studio_id, phone, day) DO UPDATE SET data = excluded.data, at = excluded.at,
       checkin = COALESCE(excluded.checkin, client_activity.checkin), os = excluded.os`,
  ).bind(studio.id, phone, day, JSON.stringify(merged), now, checkin ? now : null, String(os || '').slice(0, 10)).run();
  if (Math.random() < 0.02) {   // the old days go now and then (no cron needed)
    await db.prepare('DELETE FROM client_activity WHERE studio_id = ? AND at < ?').bind(studio.id, now - KEEP_DAYS * 864e5).run().catch(() => {});
  }
  return { ok: true, at: now, day, data: merged, checkin: Boolean(checkin) };
}

/* ── the studio's tablet (XEMS, studio.settings.xems = its code): the same day summary goes to the tablet's server
      (license.biocode-bg.com /v1/activity), which hands it to the tablets with their usual inbox poll. One request per
      saved summary (a few per training), never for a "kept" one; found there by the same e-mail / phone hashes the
      client card uses ("xems-card:" + e-mail / the phone's last 9 digits). ── */
export const XEMS_API = 'https://license.biocode-bg.com';
async function xemsHash(v) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('xems-card:' + v));
  return Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, '0')).join('');
}
export async function xemsKeys(client) {
  const email = String(client.email || '').trim().toLowerCase();
  let d = String(client.phone || '').replace(/\D/g, '');
  if (d.length > 9) d = d.slice(-9);
  return { ek: email.indexOf('@') > 0 ? await xemsHash(email) : '', pk: d.length >= 7 ? await xemsHash(d) : '' };
}
/** saved (`r` from saveActivity) → the tablet; or forget: true. Never throws: the tablet is a bonus, not the booking. */
export async function toTablet(studio, client, r, fetchFn = fetch) {
  const code = studio.settings.xems;
  if (!code || !client) return false;
  if (!r.forget && (!r.data || r.kept)) return false;
  try {
    const { ek, pk } = await xemsKeys(client);
    if (!ek && !pk) return false;
    const body = r.forget ? { studio: code, ek, pk, forget: true } : { studio: code, ek, pk, day: r.day, data: r.data, checkin: r.checkin || undefined };
    const res = await fetchFn(XEMS_API + '/v1/activity', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return res.ok;
  } catch (_) { return false; }
}

const row = (r) => ({ day: r.day, at: r.at, checkin: r.checkin || null, os: r.os || '', ...JSON.parse(r.data || '{}') });

/** the summary for each booking: the client's row of that day, read before the hour ended (else none) */
export async function activityForBookings(env, studio, bookings) {
  const tz = studio.settings.timezone;
  const want = bookings.filter((b) => b.phone && !String(b.phone).startsWith('deleted:'));
  const out = {};
  if (!want.length) return out;
  const days = [...new Set(want.map((b) => zonedParts(b.start_ms, tz).ymd))];
  const found = {};
  for (let i = 0; i < days.length; i += 60) {
    const part = days.slice(i, i + 60);
    const r = await env.STUDIO_DB.prepare(`SELECT * FROM client_activity WHERE studio_id = ? AND day IN (${part.map(() => '?').join(',')})`)
      .bind(studio.id, ...part).all();
    for (const x of r.results || []) found[`${x.phone}|${x.day}`] = x;
  }
  for (const b of want) {
    const x = found[`${b.phone}|${zonedParts(b.start_ms, tz).ymd}`];
    if (x && x.at <= (b.end_ms || b.start_ms) + 3600e3) out[b.id] = row(x);
  }
  return out;
}

/** one client's days (the newest first) — the trainer's detail and the tablet */
export async function activityOf(env, studio, phone, days = 30) {
  const r = await env.STUDIO_DB.prepare('SELECT * FROM client_activity WHERE studio_id = ? AND phone = ? AND at > ? ORDER BY day DESC LIMIT 60')
    .bind(studio.id, phone, Date.now() - Math.min(KEEP_DAYS, days) * 864e5).all();
  return (r.results || []).map(row);
}

/** „Спри“ in the app, or "Изтрий данните ми": every day of the client goes */
export async function forgetActivity(env, studio, phone) {
  await env.STUDIO_DB.prepare('DELETE FROM client_activity WHERE studio_id = ? AND phone = ?').bind(studio.id, phone).run();
}
