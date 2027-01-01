/**
 * „Моето меню“ и телефонът на клиента: движението, сънят и пулсът (Apple Health / Health Connect) и ежедневните въпроси.
 *
 * Клиентът ги включва за менюто отделно (studio-menu.js — „Движение и сън“); данните за треньора преди час (activity.js) са
 * друго съгласие. Телефонът праща дните, тук от тях остават само средните — дните не се записват. Правилата са на Nutriin:
 * enrichment.js (типичният ден по крачки, рязка промяна), health-essence.js (възстановяване по пулс и HRV). Без AI.
 */
import { stepsActivity } from '../enrichment.js';
import { computeEssence } from '../health-essence.js';

const DAY = 864e5;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
/** @type {Record<string, [string, number, number]>} */
const KIND = { steps: ['steps', 1, 100000], sleep: ['sleep', 1, 16], rhr: ['resting_hr', 25, 150], hrv: ['hrv', 3, 300], work: ['workout', 5, 600] };
const mean = (l) => l.reduce((a, b) => a + b, 0) / l.length;
const inDays = (d, now, n) => YMD.test(d) && Date.parse(d + 'T12:00:00Z') > now - (n + 1) * DAY && Date.parse(d + 'T12:00:00Z') < now + DAY;

/**
 * { days: [{ d, steps, sleep, rhr, hrv, work }], w, wt } from the phone → what the menu uses; null when there is too little of it.
 * @returns {null | { at: number, steps?: number, jump?: boolean, sleep?: number, rhr?: number, hrv?: number, tired?: boolean, work?: number, trained: string[], w?: number, wt?: number }}
 */
export function readPhone(raw, now = Date.now()) {
  const x = raw && typeof raw === 'object' ? raw : {}, seen = new Set(), facts = [];
  for (const r of (Array.isArray(x.days) ? x.days : []).slice(0, 40)) {
    if (!r || !inDays(String(r.d), now, 36) || seen.has(r.d)) continue;
    seen.add(r.d);
    for (const [k, [kind, lo, hi]] of Object.entries(KIND)) { const v = Number(r[k]); if (v >= lo && v <= hi) facts.push({ kind, value: Math.round(v * 10) / 10, at: r.d + 'T12:00:00Z', source: 'health_connect' }); }
  }
  const t = new Date(now), act = stepsActivity(facts, t);
  /** @type {any} */
  const ess = facts.length ? computeEssence(facts, t) : {}, m = ess.metrics || {};
  const last = (kind, n) => facts.filter((f) => f.kind === kind && Date.parse(f.at) > now - (n + 1) * DAY);
  const sleep = last('sleep', 7), pulse = last('resting_hr', 7), hrv = last('hrv', 7), trained = last('workout', 28).map((f) => f.at.slice(0, 10)).sort();
  const w = Number(x.w), wt = Number(x.wt), fresh = w >= 35 && w <= 250 && wt > now - 30 * DAY && wt <= now + 36e5;
  /** @type {any} */
  const out = { at: now, ...(act ? { steps: Math.round(act.steps / 100) * 100, ...(act.shift ? { jump: true } : {}) } : {}), ...(sleep.length >= 5 ? { sleep: Math.round(mean(sleep.map((f) => f.value)) * 10) / 10 } : {}),
    ...(pulse.length >= 4 ? { rhr: Math.round(mean(pulse.map((f) => f.value))) } : {}), ...(hrv.length >= 4 ? { hrv: Math.round(mean(hrv.map((f) => f.value))) } : {}),
    ...((ess.checkin || {}).recoveryLow ? { tired: true } : {}), ...(m.workouts ? { work: m.workouts.perWeek } : {}), trained, ...(fresh ? { w: Math.round(w * 10) / 10, wt: Math.round(wt) } : {}) };
  return ['steps', 'sleep', 'rhr', 'hrv', 'w'].some((k) => out[k]) || trained.length ? out : null;
}

/** the daily taps { d, s: sleep 1–3, e: energy 1–3, t: trained 0/1, w: enough water 0/1 } → the week in a few numbers */
export function readDaily(raw, now = Date.now()) {
  const seen = new Set(), rows = (Array.isArray(raw) ? raw : []).slice(0, 40).filter((r) => r && inDays(String(r.d), now, 28) && !seen.has(r.d) && seen.add(r.d));
  const week = rows.filter((r) => inDays(r.d, now, 7)), of = (k, lo, hi) => week.map((r) => r[k]).filter((v) => Number.isInteger(v) && v >= lo && v <= hi);
  const e = of('e', 1, 3), s = of('s', 1, 3), w = of('w', 0, 1);
  return { energy: e.length >= 4 ? Math.round(mean(e)) : 0, sleepBad: s.length >= 4 && mean(s) >= 2.3, dry: w.length >= 4 && mean(w) < 0.5, trained: rows.filter((r) => r.t === 1).map((r) => r.d).sort() };
}

/** „Изключи“ or „Спри и изтрий“: what came from the phone goes out of the answers, the settings and the weeks */
export async function forgetPhone(env, sid, phone) {
  const q = (s) => env.STUDIO_DB.prepare(s).bind(sid, phone);
  await env.STUDIO_DB.batch([
    q("UPDATE menus SET intake = json_remove(intake, '$.ph') WHERE studio_id = ? AND phone = ? AND intake != ''"),
    q("UPDATE menus SET opts = json_remove(opts, '$.ph', '$.trained') WHERE studio_id = ? AND phone = ? AND opts != ''"),
    q("UPDATE menu_weeks SET data = json_remove(data, '$.ph') WHERE studio_id = ? AND phone = ? AND data != ''"),
  ]);
}
