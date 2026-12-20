/* The machine's use vs the booked hours (admin → Отчет). The studio's XEMS tablet (marked "Отчетен" in the XEMS
   admin) sends every procedure once a day to the XEMS server; its VR headsets send their games by themselves. This
   reads that log for the studio (studio.settings.xems = its XEMS code + settings.xemsKey = the report code the XEMS
   admin shows for it, typed once in Настройки — no secret in any worker) and matches it with the bookings: each booked hour with the
   procedure run around it, procedures with no booking, bookings with no procedure. Read only — the log is append-only
   on the XEMS server; nothing here can change it. One request per opening (cached 5 min in the admin). */
import { XEMS_API } from './activity.js';
import { zonedMs } from './slots.js';

export const MATCH_BEFORE_MS = 30 * 60000;   // a procedure may start up to 30 min before the booked time …
export const MATCH_AFTER_MS = 30 * 60000;    // … or up to 30 min after the booked hour's end
export const MAX_DAYS = 92;

const DAY = 86400000;
const ymdOk = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const shift = (ymd, days) => new Date(Date.parse(ymd + 'T00:00:00Z') + days * DAY).toISOString().slice(0, 10);

/**
 * Bookings (booked / noshow; canceled are left out by the caller) ↔ procedures (the counted ones, short = tests
 * apart). Each booking takes the nearest free procedure in its window, earliest booking first.
 */
export function reconcile(bookings, procs) {
  const bs = bookings.slice().sort((a, b) => a.start_ms - b.start_ms);
  const counted = procs.filter((p) => !p.short).sort((a, b) => a.id - b.id);
  const used = new Set();
  const rows = bs.map((b) => {
    let best = -1, bestD = Infinity;
    for (let i = 0; i < counted.length; i++) {
      if (used.has(i)) continue;
      const p = counted[i];
      if (p.id < b.start_ms - MATCH_BEFORE_MS || p.id > b.end_ms + MATCH_AFTER_MS) continue;
      const d = Math.abs(p.id - b.start_ms);
      if (d < bestD) { best = i; bestD = d; }
    }
    if (best >= 0) used.add(best);
    return { booking: b, proc: best >= 0 ? counted[best] : null };
  });
  const matched = rows.filter((r) => r.proc);
  return {
    matched,
    missing: rows.filter((r) => !r.proc && r.booking.status !== 'noshow').map((r) => r.booking),
    noshow: rows.filter((r) => !r.proc && r.booking.status === 'noshow').map((r) => r.booking),
    extra: counted.filter((_, i) => !used.has(i)),
    tests: procs.filter((p) => p.short),
  };
}

/** The XEMS log for these local days (the request is a day wider each side: XEMS days are UTC). */
export async function fetchUsage(key, code, fromYmd, toYmd, fetchFn = fetch) {
  const q = new URLSearchParams({ studio: code, from: shift(fromYmd, -1), to: shift(toYmd, 1) });
  const res = await fetchFn(`${XEMS_API}/v1/usage/studio?${q}`, { headers: { Authorization: `Bearer ${key}` } });
  if (!res.ok) return { error: res.status === 401 ? 'key' : res.status === 404 ? 'studio' : res.status === 429 ? 'locked' : 'server' };
  const j = await res.json();
  return { usage: Array.isArray(j.usage) ? j.usage : [], vr: Array.isArray(j.vr) ? j.vr : [] };
}

const pick = (p) => ({ id: p.id, end: p.end_ms, work: p.work_s, mode: p.mode, program: p.program, client: p.client,
  guest: !p.client_id, stopped: !!p.stopped, short: !!p.short, tablet: String(p.device_id || '').slice(-4) });
const pickB = (b) => ({ id: b.id, start: b.start_ms, end: b.end_ms, name: b.name, status: b.status });

/** GET admin/usage?from=YYYY-MM-DD&to=YYYY-MM-DD (the studio's local days). */
export async function adminUsage(env, studio, url, fetchFn = fetch) {
  const code = studio.settings.xems;
  if (!code) return { off: 'xems' };
  if (!studio.settings.xemsKey) return { off: 'key' };
  const tz = studio.settings.timezone;
  let to = url.searchParams.get('to');
  let from = url.searchParams.get('from');
  if (!ymdOk(to)) to = new Date().toISOString().slice(0, 10);
  if (!ymdOk(from)) from = shift(to, -29);
  if (from > to) [from, to] = [to, from];
  if ((Date.parse(to) - Date.parse(from)) / DAY > MAX_DAYS) from = shift(to, -MAX_DAYS);
  const a = zonedMs(from, '00:00', tz);
  const z = zonedMs(shift(to, 1), '00:00', tz);
  const [log, bk] = await Promise.all([
    fetchUsage(studio.settings.xemsKey, code, from, to, fetchFn),
    env.STUDIO_DB.prepare(
      "SELECT id, start_ms, end_ms, status, name FROM bookings WHERE studio_id = ? AND status != 'canceled' AND start_ms >= ? AND start_ms < ? ORDER BY start_ms LIMIT 3000",
    ).bind(studio.id, a, Math.min(z, Date.now() + 60000)).all(),
  ]);
  if (log.error) return { from, to, error: log.error };
  const procs = log.usage.filter((p) => p.id >= a && p.id < z);
  const vr = log.vr.filter((v) => v.id >= a && v.id < z);
  const r = reconcile(bk.results || [], procs);
  const work = procs.filter((p) => !p.short).reduce((s, p) => s + (p.work_s || 0), 0);
  const games = {};
  for (const v of vr) {
    const k = v.label || v.pkg;
    const g = games[k] || (games[k] = { name: k, n: 0, secs: 0 });
    g.n++; g.secs += Math.round((v.end_ms - v.id) / 1000);
  }
  return {
    from, to,
    totals: { booked: (bk.results || []).length, done: r.matched.length, missing: r.missing.length, noshow: r.noshow.length,
      extra: r.extra.length, tests: r.tests.length, procs: procs.length - r.tests.length, work,
      vrSecs: vr.reduce((s, v) => s + Math.round((v.end_ms - v.id) / 1000), 0) },
    matched: r.matched.map((m) => ({ booking: pickB(m.booking), proc: pick(m.proc) })),
    missing: r.missing.map(pickB),
    noshow: r.noshow.map(pickB),
    extra: r.extra.map(pick),
    tests: r.tests.map(pick),
    games: Object.values(games).sort((x, y) => y.secs - x.secs).slice(0, 20),
  };
}
