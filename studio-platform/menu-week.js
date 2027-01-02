/**
 * „Моето меню“, седмица след седмица: прегледът след 7 дни и какво се променя в следващото меню.
 *
 * Решенията са на двигателя на Nutriin (nutrition-engine/monitoring.js — кога и с колко се пипат калориите; dish-learning.js —
 * кои ястия клиентът сменя; health-essence.js — тенденцията на кантара и дали пада мускулна маса). Тук е само това, което ги
 * свързва със студиото: кантарът, записаните часове и кратките отговори от телефона. Без AI.
 */
import { zonedParts } from './slots.js';
import { readCheckin, decideWeeklyAdjustment } from '../nutrition-engine/monitoring.js';
import { learnDishPreference } from '../nutrition-engine/dish-learning.js';
import { computeEssence, trainingPattern } from '../health-essence.js';
import { compileProfile } from '../profile-code.js';
import { calculateActivityTDEE } from '../energy.js';
import { menuUserData, menuKcal, kcalLimits, goalFor, bmrOf } from './menu.js';
import { bodyNow } from './menu-body.js';

const DAY = 864e5;
export const WEEK_DUE = 6.5 * DAY;    // the same morning a week later is already a week
const FRESH = 4 * DAY;                // a weigh-in on the scale this recent is the week's weight: it is not asked

/* the short answers → Nutriin's own options */
const ADH = { all: 'Почти всички', most: 'Повечето', half: 'Около половината', few: 'Малко' };
const HUNGER = { 1: 'Рядко', 2: 'Понякога', 3: 'Често' }, ENERGY = { 1: 'Добра', 2: 'Средна', 3: 'Ниска' };
const WORK = { 0: 'Нито една', 1: '1', 2: '2', 3: '3 и повече' };
export const HARD = { none: 'Нищо особено', time: 'Приготвянето отнема време', big: 'Порциите ми идват много', same: 'Липсваше ми разнообразие', gut: 'Храносмилането (подуване, тежест)' };
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, String(k));
const num = (v, lo, hi) => { const n = Number(String(v ?? '').replace(',', '.')); return n >= lo && n <= hi ? Math.round(n * 10) / 10 : 0; };
const line = (v, n) => String(v || '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

/** the client's answers, only what is known: an empty one stays empty */
export function normalizeWeek(x = {}) {
  const e = x.eaten && typeof x.eaten === 'object' ? x.eaten : {};
  return { w: num(x.w, 35, 250), waist: num(x.waist, 40, 200), adh: has(ADH, x.adh) ? String(x.adh) : '', hunger: has(HUNGER, x.hunger) ? Number(x.hunger) : 0, energy: has(ENERGY, x.energy) ? Number(x.energy) : 0,
    hard: has(HARD, x.hard) ? String(x.hard) : '', work: has(WORK, x.work) ? Number(x.work) : -1, drop: line(x.drop, 80), note: line(x.note, 300),
    eaten: { days: Math.min(7, Math.max(0, Number(e.days) | 0)), pct: Math.min(100, Math.max(0, Number(e.pct) | 0)), out: Math.min(3000, Math.max(0, Number(e.out) | 0)) } };
}

/** the hours booked in this studio → which days of the week are training days, and how many trainings there were in the last 7 days */
export async function trainingOf(env, studio, phone, sport, w, now, also = []) {
  const rows = (await env.STUDIO_DB.prepare("SELECT start_ms, end_ms FROM bookings WHERE studio_id = ? AND phone = ? AND status = 'booked' AND start_ms BETWEEN ? AND ? ORDER BY start_ms")
    .bind(studio.id, phone, now - 28 * DAY, now + 7 * DAY).all()).results || [];
  const tz = studio.settings.timezone;
  const list = rows.map((r) => { const p = zonedParts(r.start_ms, tz); return { t: r.start_ms, ymd: p.ymd, dow: new Date(p.ymd + 'T12:00:00Z').getUTCDay(), slot: Number(p.hm.slice(0, 2)) < 13 ? 'am' : 'pm', min: Math.round((r.end_ms - r.start_ms) / 60000) }; });
  const past = list.filter((x) => x.t <= now);
  for (const ymd of also) { const t = Date.parse(ymd + 'T12:00:00Z'); if (t > now - 28 * DAY && t < now + DAY / 2 && !past.some((x) => x.ymd === ymd)) past.push({ t: Math.min(t, now), ymd, dow: new Date(t).getUTCDay(), slot: 'mixed', min: 45 }); }   // trained elsewhere: the phone's workouts and the daily answers
  past.sort((x, y) => x.t - y.t);
  const need = { 3: 3, 5: 5 }[sport] || 1, next = list.filter((x) => x.t > now);
  const count = new Set(past.filter((x) => x.t > now - 7 * DAY).map((x) => x.ymd)).size;
  const slotOf = (l) => (l.every((x) => x.slot === 'am') ? 'am' : l.every((x) => x.slot === 'pm') ? 'pm' : 'mixed');
  let days = [...new Set(next.map((x) => x.dow))], slot = next.length ? slotOf(next) : '';
  if (days.length < need && past.length) {   // nothing booked ahead: the days of the last four weeks, if they repeat
    const yes = new Map(past.map((x) => [x.ymd, x])), facts = [];
    for (let t = past[0].t; t <= now; t += DAY) { const ymd = zonedParts(t, tz).ymd, x = yes.get(ymd); facts.push({ kind: 'train_check', value: x ? 1 : 0, slot: x ? x.slot : null, at: ymd + 'T12:00:00Z' }); }
    const p = trainingPattern(facts, new Date(now));
    if (p && p.usual.length) { days = [...new Set([...days, ...p.usual])]; slot = p.slot || slotOf(past); }
  }
  if (days.length < need) return { count, train: null };   // trains elsewhere too: those days are not known, so none is marked
  const all = next.length ? next : past, min = all.reduce((n, x) => n + x.min, 0) / all.length;
  return { count, train: { days: days.sort(), slot, kcal: Math.round((5 * w * min) / 60) } };   // about 6 MET without the rest
}

/** the weight before this week: the last review's, else the one the menu was made with */
export function weekBefore(r, a, o, weeks) {
  const h = [...weeks].reverse().find((x) => x.w);
  if (h) return { w: h.w, t: h.wt };
  if (o.w0) return o.w0;   // measured in the middle of the week: the change is counted from its beginning
  const w = o.w || a.w, s = [...r.scale].reverse().find((x) => x.w === w);
  return { w, t: s ? s.t : r.intake_at };
}
/** the week's weight from the scale: new since the last one, and recent */
export function weighIn(scale, prev, now) {
  const last = scale[scale.length - 1];
  return last && now - last.t < FRESH && last.t > prev.t ? last : null;
}
/* new steps → another energy for the day. As in Nutriin (recalibrateWeeklyEnergy): only when it is a real difference, at most 250 kcal at once */
const STEP = 250;
function byPhone(d, old, kcal) {
  const diff = menuKcal(d) - menuKcal(old);
  return Math.abs(diff) / kcal < 0.03 ? 0 : Math.max(-STEP, Math.min(STEP, diff));
}

/** what the client reads; „Вие“, nothing that sounds like a mark */
function words(d, x, kcal, goal, losing, moved) {
  if (goal === 'keep') return ['Желаното тегло е достигнато', 'Новото меню е за поддържане.'];
  if (goal === 'health') return ['Теглото вече е достатъчно ниско', 'Новото меню не е за отслабване.'];
  if (d.adherence != null && d.adherence < 60) return ['По-лесна седмица', 'Ястията са по-прости и по-бързи.'];
  if (kcal && moved && Math.sign(kcal) === Math.sign(moved)) return ['Според движението Ви', `Според крачките от телефона калориите са ${kcal > 0 ? 'повече' : 'по-малко'}.`];
  if (kcal && Math.sign(kcal) !== Math.sign(d.calorieAdjust)) return ['Нова седмица', 'Калориите са преизчислени по новото тегло.'];   // the safe range moved with the weight
  if (kcal < 0) return ['Малка корекция', losing ? 'Калориите намаляват леко, защото теглото пада по-бавно от очакваното.' : 'Калориите намаляват леко, защото теглото расте по-бързо от нужното.'];
  if (kcal > 0) return ['Малко повече храна', 'Калориите се увеличават леко, за да имате енергия и да запазите мускулите си.'];
  if (d.onTrack) return ['Вървите добре', 'Калориите остават същите. Ястията са нови.'];
  if (!d.weight && !x.weightKg) return ['Нова седмица', 'Без претегляне калориите остават същите.'];
  return ['Нова седмица', 'Калориите остават същите. Ястията са нови.'];
}
/** @type {Array<[RegExp, string]>} */
const CHANGE = [[/^По-прости/, 'По-прости ястия'], [/^По-бързи/, 'По-бързо готвене'], [/^Повече зеленчуци/, 'Повече зеленчуци'], [/^Повече разнообразие/, 'Повече разнообразие'], [/^Порциите/, 'По-малки порции'], [/^Щадящи/, 'Ястия, леки за стомаха'], [/^Повече белтък/, 'Повече белтъчини'], [/^По-лека седмица/, 'По-леки тренировки']];

/**
 * The review: what the week was → the settings of the next menu.
 * @param {{ a: any, o: any, r: any, prev: { w: number, t: number }, menu: any, n: number, x: ReturnType<typeof normalizeWeek>, weeks: any[], swaps: any, count: number, ph?: any, daily?: any, now: number }} c
 *   r.scale — the weigh-ins; menu — what the client had; n — which week it was; count — trainings in the studio in the last 7 days
 */
export function reviewWeek({ a, o: o0, r, prev, menu, n, x, weeks, swaps, count, ph = null, daily = {}, now }) {
  const { fat, visc } = bodyNow(r.scale, now), o = { ...o0, ...(fat ? { fat } : {}), ...(visc ? { visc } : {}) };   // the newest measured
  const got = weighIn(r.scale, prev, now) || (!x.w && ph && ph.w && now - ph.wt < FRESH && ph.wt > prev.t ? { t: ph.wt, w: ph.w, phone: true } : null), w = got ? got.w : x.w, used = w || o.w || a.w;
  const waist = x.waist || (got && got.waist) || 0;   // measured in the studio: the client is not asked to do it again
  const ans = [['weightKg', w], ['waistCm', waist], ['adherence', ADH[x.adh]], ['hunger', HUNGER[x.hunger]], ['energy', ENERGY[x.energy]], ['difficulty', HARD[x.hard]],
    ['workouts', count > 0 ? WORK[Math.min(3, Math.max(count, x.work))] : WORK[x.work]]].filter(([, v]) => v).map(([questionId, value]) => ({ questionId, value: String(value) }));
  const facts = r.scale.flatMap((m) => { const at = new Date(m.t).toISOString(); return [{ kind: 'weight', value: m.w, at }, ...(m.fat ? [{ kind: 'body_fat', value: m.fat, at }] : [])]; });
  /** @type {any} */
  const sig = facts.length ? computeEssence(facts, new Date(now)).checkin || {} : {};
  if (ph && ph.tired) ans.push({ questionId: 'recoveryLow', value: 'true' });
  if (got && !got.phone && sig.weightTrendKgWeek != null) ans.push({ questionId: 'weightTrendKgWeek', value: String(sig.weightTrendKgWeek) });
  if (sig.leanLoss) ans.push({ questionId: 'leanLoss', value: 'true' });
  const wt = got ? got.t : now, waist0 = ([...weeks].reverse().find((h) => h.waist) || [...r.scale].reverse().find((m) => m.waist && m.t <= prev.t) || {}).waist || null;
  const checkin = readCheckin(ans, { status: 'active', mealDays: x.eaten.days, mealAdherence: x.eaten.pct }, { prevWeightKg: prev.w, daysSincePrev: (wt - prev.t) / DAY, prevWaistCm: waist0 });

  const feet = ph || (o.ph && now - o.ph.at < 30 * DAY ? o.ph : null);   // not read this week: the last averages stay
  const d = menuUserData(a, { ...o, w: used, ph: feet }, now), p = compileProfile(d), { tdee } = calculateActivityTDEE(bmrOf(d), d), auto = menuKcal(d), [lo] = kcalLimits(d);
  const dec = decideWeeklyAdjustment({ checkin, goal: p.goal, direction: p.direction, kcal: menu.kcal, tdee, floorKcal: lo, weightKg: used, baseKcal: o.base || menu.kcal,
    history: weeks.map((h) => ({ weight: h.cls, followed: h.ok, calorieAdjust: h.d })) });
  if (dec.calorieAdjust < 0 && used / (a.h / 100) ** 2 < 18.5) Object.assign(dec, { calorieAdjust: 0, kcal: menu.kcal, reasoning: 'Теглото е под нормата: калориите не се намаляват, дори да расте по-бързо.', changeSummary: dec.changeSummary.filter((s) => !/^Калории/.test(s)) });
  /* the steps: the base itself moves, so the reviews' own limits stay as they were; a tired body is never given less */
  let walked = byPhone(d, menuUserData(a, { ...o, w: used }, now), menu.kcal);
  if (walked < 0 && ((ph && ph.tired) || sig.leanLoss || used / (a.h / 100) ** 2 < 18.5)) walked = 0;
  if (walked && Math.abs(walked + dec.calorieAdjust) > STEP) walked = Math.sign(walked) * STEP - dec.calorieAdjust;
  const goal = goalFor(a, used, now), turned = goal !== goalFor(a, o.w || a.w, now);   // the weight has reached what was wanted: another goal, its own calories
  /* the dishes: last week's are rarer, what the client chose instead of ours comes more often */
  const prevIds = menu.days.flat().map((m) => m.i).filter(Boolean);
  const moved = Object.entries(swaps && typeof swaps === 'object' ? swaps : {}).slice(0, 40).map(([k, j]) => { const [di, i] = k.split('.').map(Number), m = (menu.days[di] || [])[i], y = m && m.alt[Number(j)]; return m && y && m.i && y.i ? { from: m.i, to: y.i } : null; }).filter(Boolean);
  const opts = { ...o, w: used, wt: got && !got.phone ? got.t : o.wt, w0: undefined, bm: undefined, nb: undefined, kcal: 0, level: '', hand: false, shift: turned ? 0 : Math.round((dec.kcal + walked) / 10) * 10 - auto, base: turned ? 0 : (o.base || menu.kcal) + walked, ph: feet || undefined, mods: dec.modifications, pref: learnDishPreference(o.pref, moved), prev: prevIds,
    exclude: line([o.exclude, x.drop].filter(Boolean).join(', '), 200), seed: (o.seed || 1) + 1, week: n + 1, looked: now };
  /** the finished record, when the menu is made: `kcal` is what it came out with */
  const record = (kcal) => {
    const diff = kcal - menu.kcal, [h, t] = words(dec, checkin, diff, turned ? goal : '', p.direction === 'lose', walked);
    const short = (ph && ph.sleep && ph.sleep < 6.5) || (!(ph && ph.sleep) && daily.sleepBad);
    return { n, at: now, w: w || 0, wt: w ? wt : 0, scale: Boolean(got && !got.phone), ...(ph ? { ph: { steps: ph.steps, sleep: ph.sleep, rhr: ph.rhr, tired: ph.tired } } : {}), chg: checkin.weeklyChangeKg, waist, adh: checkin.adherence, hunger: x.hunger, energy: x.energy, hard: x.hard, drop: x.drop, note: x.note, trained: count, ...(x.eaten.out >= 50 ? { out: x.eaten.out } : {}),
      d: diff, kcal, cls: dec.weight, ok: dec.followed, h, t, why: (walked ? `Крачките от телефона са ~${(feet || {}).steps || 0} на ден: енергията е преизчислена с ${walked > 0 ? '+' : '−'}${Math.abs(walked)} kcal. ` : '') + dec.reasoning.replace(/претегли се/g, 'необходимо е претегляне'),
      c: [...(diff ? [`${diff > 0 ? '+' : '−'}${Math.abs(diff)} kcal на ден`] : []), ...dec.changeSummary.map((s) => (CHANGE.find(([re]) => re.test(s)) || ['', ''])[1]).filter(Boolean), ...(x.drop ? [`Без ${x.drop.toLowerCase()}`] : []), ...(short ? ['Повече сън'] : []), ...(daily.dry ? ['Повече вода'] : [])].slice(0, 5) };
  };
  return { opts, keep: turned ? 0 : menu.kcal - auto, record };
}
