/**
 * Измерванията на клиента за „Моето меню“ — едно място за всички източници:
 *  - кантарите на студиата (XEMS: settings.xems + settings.scales), по хеш на телефона и имейла, като картата в приложението;
 *  - въведеното на ръка от собственика или специалиста (таблица client_body).
 * Основните данни (пол, година, ръст) — от „Нов клиент“ (client_base) или от профила в XEMS. Клиентът не ги въвежда пак.
 * Място без свой кантар (Nutriin) не знае чий е телефонът: там данните от студиата се вземат само след потвърждение от специалиста
 * (`ok` в client_base; „Нов клиент“ го слага сам) — иначе с чужд номер би се видяло чуждо тегло.
 * Измерване не е задължително: без него менюто се съставя по въпросника, а щом се появи — се преизчислява (menu.js → byBody).
 */
import { XEMS_API, xemsKeys } from './activity.js';
import { zonedParts } from './slots.js';

const DAY = 864e5;
export const BODY_DAYS = 120;   // по-старо измерване не решава нищо
/* какво се пази и в какви граници: [от, до, знаци след запетаята]; същите полета и граници са в studio-menu.js → BODY */
export const BODY = { w: [35, 250, 1], fat: [3, 70, 1], mus: [10, 120, 1], visc: [1, 59, 0], water: [20, 80, 1], waist: [40, 200, 1] };
const XEMS_KEY = { mus: 'muscle' };   // как се казва показателят в XEMS
const val = (k, v) => { const [lo, hi, dec] = BODY[k], n = Number(String(v ?? '').replace(',', '.')); return n >= lo && n <= hi ? Math.round(n * 10 ** dec) / 10 ** dec : 0; };
const J = (v, d) => { try { return v ? JSON.parse(v) : d; } catch (_) { return d; } };

/** въведено измерване → само каквото е вярно; null без тегло; `bad` — полето, което е извън границите */
export function readMeasure(x = {}) {
  const out = {};
  for (const k of Object.keys(BODY)) {
    if (x[k] === undefined || x[k] === null || String(x[k]).trim() === '') continue;
    out[k] = val(k, x[k]);
    if (!out[k]) return { bad: k };
  }
  return out.w ? { m: out } : Object.keys(out).length ? { bad: 'w' } : { m: null };
}
export function readBase(x = {}, now = Date.now()) {
  const y = new Date(now).getUTCFullYear(), by = Number(x.by) | 0, h = Math.round(Number(x.h)) || 0;
  return { ...(['F', 'M'].includes(x.sex) ? { sex: x.sex } : {}), ...(by >= y - 95 && by <= y - 10 ? { by } : {}), ...(h >= 130 && h <= 220 ? { h } : {}) };
}

/* ── кантарите на студиата ── */
const post = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000) });
const codesOf = (studio) => [...new Set([studio.settings.xems, ...(studio.settings.scales || [])].filter(Boolean))];
export async function scaleOf(studio, client, fetchFn = fetch) {
  const codes = codesOf(studio), { ek, pk } = await xemsKeys(client);
  if (!codes.length || (!ek && !pk)) return [];
  const found = await Promise.all(codes.map(async (code) => {
    try {
      const r = await fetchFn(`${XEMS_API}/v1/card/find`, post({ studio: code, ...(ek ? { ek } : {}), ...(pk ? { pk } : {}) }));
      const url = r.ok ? (await r.json()).url : '';
      const id = (/\/c\/([A-Za-z0-9_-]+)/.exec(url || '') || [])[1];
      if (!id) return [];
      const h = await fetchFn(`${XEMS_API}/v1/history/${id}`, { signal: AbortSignal.timeout(5000) });
      const body = h.ok ? (await h.json()).body : [];
      const raw = Array.isArray(body) ? body : [];
      const gone = raw.filter((m) => m && m.del).map((m) => m.t);
      return raw.filter((m) => m && val('w', m.w) && m.t > 0 && !m.del && !gone.includes(m.t)).map((m) => {
        const more = Object.fromEntries(Object.keys(BODY).filter((k) => k !== 'w' && k !== 'fat').map((k) => [k, val(k, m[XEMS_KEY[k] || k])]).filter(([, v]) => v));
        return { t: m.t, w: val('w', m.w), fat: val('fat', m.fat), ...more, by: code };
      });
    } catch (e) { console.warn('[studio] scale:', code, e && e.message); return []; }
  }));
  return found.flat().sort((x, y) => x.t - y.t).slice(-12);
}
/* полът, годината и ръстът от профила в XEMS: само когато телефонът няма откъде да ги вземе сам (студио без свой код) */
async function xemsBase(studio, client, now, fetchFn) {
  if (studio.settings.xems) return {};
  const { ek, pk } = await xemsKeys(client);
  if (!ek && !pk) return {};
  const all = await Promise.all(codesOf(studio).map(async (code) => {
    try { const r = await fetchFn(`${XEMS_API}/v1/profile/find`, post({ studio: code, ...(ek ? { ek } : {}), ...(pk ? { pk } : {}) })); return r.ok ? readBase((await r.json()).profile || {}, now) : {}; } catch (_) { return {}; }
  }));
  return Object.assign({}, ...all.reverse());
}

/* ── въведеното на ръка ── */
const typed = async (env, sid, phone) => ((await env.STUDIO_DB.prepare('SELECT t, data FROM client_body WHERE studio_id = ? AND phone = ? ORDER BY t DESC LIMIT 12').bind(sid, phone).all()).results || [])
  .map((x) => ({ t: x.t, fat: 0, ...J(x.data, {}), by: 'me' })).reverse();
const baseRow = async (env, sid, phone) => { const r = await env.STUDIO_DB.prepare('SELECT data FROM client_base WHERE studio_id = ? AND phone = ?').bind(sid, phone).first(); return r ? J(r.data, {}) : {}; };
const sure = (studio, base) => Boolean(studio.settings.xems || base.ok);
/** the studios' scales could be read for this client, but nobody has confirmed who it is */
export const unsure = async (env, studio, phone) => codesOf(studio).length > 0 && !sure(studio, await baseRow(env, studio.id, phone));
/** всички измервания, най-новото последно */
export async function bodyOf(env, studio, client, fetchFn = fetch) {
  const own = sure(studio, await baseRow(env, studio.id, client.phone));
  const [a, b] = await Promise.all([own ? scaleOf(studio, client, fetchFn) : [], typed(env, studio.id, client.phone)]);
  return [...a, ...b].sort((x, y) => x.t - y.t).slice(-12);
}
export async function baseOf(env, studio, client, now = Date.now(), fetchFn = fetch) {
  const { ok, ...own } = await baseRow(env, studio.id, client.phone);
  return (own.sex && own.by && own.h) || !sure(studio, { ok }) ? own : { ...(await xemsBase(studio, client, now, fetchFn)), ...own };
}
/** най-новото от всеки показател: мазнините може да са мерени последния път, а теглото — след това */
export function bodyNow(scale, now = Date.now()) {
  const out = {};
  for (const m of scale) if (now - m.t < BODY_DAYS * DAY) { for (const k of Object.keys(BODY)) if (m[k]) out[k] = m[k]; out.t = m.t; }
  return out;
}

export async function saveBase(env, sid, phone, base, by, now = Date.now()) {
  if (!Object.keys(base).length) return;
  const was = await baseRow(env, sid, phone);
  await env.STUDIO_DB.prepare('INSERT OR REPLACE INTO client_base (studio_id, phone, data, by_name, at) VALUES (?, ?, ?, ?, ?)').bind(sid, phone, JSON.stringify({ ...was, ...base }), by, now).run();
}
/** второ въвеждане в същия ден поправя първото */
export async function saveMeasure(env, studio, phone, m, by, now = Date.now()) {
  const tz = studio.settings.timezone, day = zonedParts(now, tz).ymd, old = (await typed(env, studio.id, phone)).filter((x) => zonedParts(x.t, tz).ymd === day);
  const q = (s, ...a) => env.STUDIO_DB.prepare(s).bind(...a);
  await env.STUDIO_DB.batch([...old.map((x) => q('DELETE FROM client_body WHERE studio_id = ? AND phone = ? AND t = ?', studio.id, phone, x.t)),
    q('INSERT OR REPLACE INTO client_body (studio_id, phone, t, data, by_name) VALUES (?, ?, ?, ?, ?)', studio.id, phone, now, JSON.stringify(m), by)]);
}
export const dropMeasure = (env, sid, phone, t) => env.STUDIO_DB.prepare('DELETE FROM client_body WHERE studio_id = ? AND phone = ? AND t = ?').bind(sid, phone, t).run();
