/**
 * „Моето меню“ (студиа с settings.menu): клиентът попълва въпросник, специалистът съставя седмично меню с двигателя на
 * Nutriin (nutrition-engine, без AI), преглежда го и го изпраща. Клиентът вижда само изпратеното меню.
 *
 * Примерно меню по цел и калории, не диета за болест и не лечение: при бременност, кърмене, бъбречно заболяване,
 * хранително разстройство и под 18 г. меню не се съставя — човекът се насочва към лекар.
 * Данните (вкл. здравните отговори, с отделно съгласие) са в таблицата menus; „Изтрий данните ми“ ги маха.
 */
import { buildNutritionPlan } from '../nutrition-engine/index.js';
import { foodByCatalogName } from '../nutrition-engine/knowledge.js';
import { calculateBMR, calculateActivityTDEE, calculateSafeDeficit } from '../energy.js';
import { interactionsFor } from '../drug-interactions.js';
import { XEMS_API, xemsKeys } from './activity.js';

const PICK = {
  goal: ['loss', 'keep', 'muscle', 'health'],
  move: ['low', 'mid', 'high'],
  sport: ['0', '1', '3', '5'],
  meals: ['3', '4', '5'],
  diet: ['omni', 'vegetarian', 'vegan'],
};
export const MENU_INTOL = ['lactose', 'gluten', 'nuts', 'eggs', 'fish', 'soy'];
export const MENU_COND = ['diabetes', 'bp', 'cholesterol', 'thyroid', 'reflux', 'ibs', 'celiac', 'liver', 'gout', 'anemia', 'pcos', 'menopause', 'postpartum',
  'pregnancy', 'kidney', 'eating'];
export const MENU_STOP = { pregnancy: 'бременност или кърмене', kidney: 'бъбречно заболяване', eating: 'хранително разстройство' };
/* which answer applies to whom — the same table as APPLIES in studio-menu.js (scripts/test-studio-menu.mjs checks it) */
export const MENU_APPLIES = {
  loss: { bmi: [18.5, 99] },
  muscle: { bmi: [0, 35] },
  pregnancy: { sex: 'F', age: [14, 52] },
  postpartum: { sex: 'F', age: [16, 52] },
  menopause: { sex: 'F', age: [38, 120] },
  pcos: { sex: 'F', age: [14, 52] },
  lactose: { diet: ['omni', 'vegetarian'] },
  eggs: { diet: ['omni', 'vegetarian'] },
  fish: { diet: ['omni'] },
};
export function menuApplies(id, a, now = Date.now()) {
  const r = MENU_APPLIES[id];
  if (!r) return true;
  const age = a.by ? new Date(now).getUTCFullYear() - a.by : 0;
  const bmi = a.h && a.w ? a.w / (a.h / 100) ** 2 : 0;
  if (r.sex && a.sex !== r.sex) return false;
  if (r.age && age && (age < r.age[0] || age > r.age[1])) return false;
  if (r.bmi && bmi && (bmi < r.bmi[0] || bmi > r.bmi[1])) return false;
  if (r.diet && !r.diet.includes(a.diet || 'omni')) return false;
  return true;
}

const numIn = (v, lo, hi, dec = 0) => { const n = Number(String(v ?? '').replace(',', '.')); return n >= lo && n <= hi ? Math.round(n * 10 ** dec) / 10 ** dec : 0; };
const text = (v, max) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const some = (v, allowed) => (Array.isArray(v) ? [...new Set(v.map(String).filter((x) => allowed.includes(x)))] : []);

/** the answers, checked; { error } names the first one that is missing */
export function normalizeIntake(b, now = Date.now()) {
  const x = b && typeof b === 'object' ? b : {};
  const year = new Date(now).getUTCFullYear();
  /** @type {Record<string, any>} */
  const a = {
    sex: ['F', 'M'].includes(x.sex) ? x.sex : '', by: numIn(x.by, year - 95, year - 10), h: numIn(x.h, 130, 220), w: numIn(x.w, 35, 250, 1),
    ...Object.fromEntries(Object.entries(PICK).map(([k, l]) => [k, l.includes(String(x[k])) ? String(x[k]) : ''])),
    breakfast: x.breakfast === true || x.breakfast === false ? x.breakfast : null,
  };
  for (const k of ['sex', 'by', 'h', 'w', 'goal', 'move', 'sport', 'meals', 'diet']) if (!a[k]) return { error: k };
  if (a.breakfast === null) return { error: 'breakfast' };
  if (year - a.by < 18) return { error: 'adult' };
  if (!menuApplies(a.goal, a, now)) return { error: 'goal' };
  a.tw = a.goal === 'loss' ? numIn(x.tw, Math.max(35, 18.5 * (a.h / 100) ** 2), a.w, 1) : 0;
  a.intol = some(x.intol, MENU_INTOL).filter((k) => menuApplies(k, a, now));
  a.cond = some(x.cond, MENU_COND).filter((k) => menuApplies(k, a, now));
  a.avoid = text(x.avoid, 200);      // foods the client does not eat (allergy to another food included)
  a.loves = text(x.loves, 200);
  a.meds = text(x.meds, 200);
  a.note = text(x.note, 300);
  return { a };
}
export const stopsOf = (a) => a.cond.filter((c) => MENU_STOP[c]).map((c) => MENU_STOP[c]);

const COND_TO = {   // → Nutriin's own labels (profile-code.js)
  diabetes: ['', 'Диабет / Инсулинова резистентност'], thyroid: ['', 'Щитовидна жлеза (Хашимото и др.)'], anemia: ['', 'Анемия'], menopause: ['', 'Менопауза'],
  postpartum: ['', 'След бременност'], bp: ['Сърдечно-съдови_детайл', 'Хипертония'], cholesterol: ['Метаболитни_детайл', 'Дислипидемия (висок холестерол или триглицериди)'],
  liver: ['Метаболитни_детайл', 'Мастна чернодробна болест (стеатоза)'], gout: ['Метаболитни_детайл', 'Подагра'], reflux: ['Храносмилателни_детайл', 'Гастроезофагеален рефлукс'],
  ibs: ['Храносмилателни_детайл', 'Синдром на раздразненото черво'], celiac: ['Автоимунно', 'Целиакия (глутенова ентеропатия)'], pcos: ['Ендокринни_детайл', 'СПКЯ'],
};
const INTOL_TEXT = { lactose: 'лактоза', gluten: 'глутен', nuts: 'ядки', eggs: 'яйца', fish: 'риба и морски дарове', soy: 'соя' };
const GOAL_TO = { loss: 'Отслабване', keep: 'Поддържане', muscle: 'Мускулна маса', health: 'Подобряване на здравето' };
const MOVE_TO = { low: 'Ниско', mid: 'Средно', high: 'Високо' };
const SPORT_TO = { 0: 'Никаква (0 дни седмично)', 1: 'Ниска (1–2 дни седмично)', 3: 'Средна (2–4 дни седмично)', 5: 'Висока (5–7 дни седмично)' };

/** @param {any} a @param {any} opts — the answers as Nutriin's engine reads them; opts: what the specialist changed */
export function menuUserData(a, opts = {}, now = Date.now()) {
  /** @type {Record<string, any>} */
  const d = {
    gender: a.sex === 'F' ? 'Жена' : 'Мъж', age: String(new Date(now).getUTCFullYear() - a.by), height: String(a.h), weight: String(opts.w || a.w),
    goal: [GOAL_TO[a.goal]], dailyActivityLevel: MOVE_TO[a.move], sportActivity: SPORT_TO[a.sport], mealsPerDay: String(opts.meals || a.meals),
    dietPreference: [{ omni: 'Нямам предпочитания', vegetarian: 'Вегетарианска', vegan: 'Веган' }[a.diet]],
    eatingHabits: a.breakfast ? [] : ['Не закусвам'], medicalConditions: [],
  };
  const w = opts.w || a.w;
  if (a.goal === 'loss' && a.tw && a.tw < w) d.lossKg = String(Math.round((w - a.tw) * 10) / 10);
  const avoid = [a.avoid, opts.exclude].filter(Boolean).join(', ');
  if (avoid) d.dietDislike = avoid;
  if (a.intol.length) { d.medicalConditions.push('Алергии и хранителна непоносимост'); d['medicalConditions_Алергии'] = a.intol.map((x) => INTOL_TEXT[x]).join(', '); }
  for (const c of a.cond) {
    const [field, label] = COND_TO[c] || [];
    if (!label) continue;
    if (field) (d['medicalConditions_' + field] ||= []).push(label); else d.medicalConditions.push(label);
  }
  if (a.meds) { d.medications = a.meds; d.medicationsDetails = a.meds; }
  if (a.loves) d.dietLove = a.loves;
  return d;
}

/** the day's energy: Nutriin's formulas and its floors (1200 / 1500 kcal, a deficit up to 25%) */
export function menuKcal(d) {
  const { tdee } = calculateActivityTDEE(calculateBMR(d), d);
  const t = calculateSafeDeficit(tdee, d).targetCalories;
  return Math.round(Math.max(t, tdee * 0.75, d.gender === 'Мъж' ? 1500 : 1200) / 50) * 50;
}
export const kcalLimits = (d) => { const { tdee } = calculateActivityTDEE(calculateBMR(d), d); return [Math.ceil(Math.max(d.gender === 'Мъж' ? 1500 : 1200, tdee * 0.75) / 50) * 50, Math.floor(tdee * 1.2 / 50) * 50]; };

const SLOT = { 'Напитка': 'Напитка', 'Хранене 1': 'Закуска', 'Хранене 2': 'Обяд', 'Хранене 3': 'Следобедна закуска', 'Хранене 4': 'Вечеря', 'Хранене 5': 'Късна закуска', 'Свободно хранене': 'Свободно хранене' };
/* the recipes are written in "ти"; this app speaks in "Вие" (the verbs of data/engine/recipes.json; a new one fails the test) */
const DO = new Set(`подправи намажи изпечи задуши приготви свари поднеси остави нарежи овкуси накисни добави печи обърни запържи вари довърши сложи поръси извади върни смеси охлади
 затопли разрежи сгъсти посоли омеси оформи подсуши прехвърли обели запечи почисти напълни пълни попари изрежи затисни отстрани отцеди запази разпредели махни отлепи разреди
 пусни раздели изплакни сготви готви настържи натроши изсипи изцеди надупчи разтвори притисни препечи счупи плъзни изпържи подреди пържи разтопи затвори разклати отмери хапни покапи избери
 направи смели повтори завърши намали разстели режи соли сглоби наръси сгъни пести потопи нареди свали`.split(/\s+/));
export const formal = (t) => String(t || '')
  .replace(/(^|[^а-яА-Я])([А-Яа-я]{3,}й)(?![а-яА-Я])/g, (x, p, w) => (/^(най|той|чай|край|слой|брой)$/i.test(w) ? x : `${p}${w}те`))
  .replace(/(^|[^а-яА-Я])((?:се|да|може|докато) )?([А-Яа-я]{3,}и)(?![а-яА-Я])(?! се )/g, (x, p, no, w) => (no || !DO.has(w.toLowerCase()) ? x : `${p}${w.slice(0, -1)}ете`))
  .replace(/(^|[^а-яА-Я])дръж(?![а-яА-Я])/g, '$1дръжте').replace(/([а-я])ш(?![а-яА-Я])/g, (x, v) => (/[аяие]/.test(v) ? v + 'те' : x));
const ALTS = 3;
const mealOut = (m) => ({
  n: m.name, d: String(m.description || '').split('\n').map((s) => s.replace(/^[•\s]+/, '').trim()).filter(Boolean),
  k: m.calories, m: [m.macros?.protein || 0, m.macros?.carbs || 0, m.macros?.fats || 0],
  ...(m.recipeSteps ? { r: m.recipeSteps.map(formal) } : m.recipe ? { r: [formal(m.recipe)] } : {}), ...(m.prepTime ? { t: String(m.prepTime) } : {}), ...(m.recipeTip ? { tip: formal(m.recipeTip) } : {}),
});

/* the shopping list's shelves: 0 fruit and vegetables, 1 meat / fish / eggs, 2 dairy, 3 grains and pulses, 4 the rest */
const SHELF = { veg: 0, fruit: 0, pro: 1, dairy: 2, eng: 3, leg: 3 };
function shelves(days) {
  const out = {};
  for (const m of days.flat().flatMap((x) => [x, ...x.alt])) for (const line of m.d) {
    const n = line.replace(/\s+\d+\s*g.*$/, '');
    if (!(n in out)) { const f = foodByCatalogName(n); out[n] = (f && SHELF[f.id.split('_')[0]]) ?? 4; }
  }
  return out;
}

/** @param {any} a @param {any} opts — the week: 7 days of meals with their other dishes; [] → the engine could not make it */
export function makeMenu(a, opts = {}, now = Date.now()) {
  if (stopsOf(a).length) throw Object.assign(new Error('stop'), { code: 'stop' });
  const d = menuUserData(a, opts, now);
  const [lo, hi] = kcalLimits(d);
  const auto = menuKcal(d);
  const kcal = opts.kcal ? Math.min(hi, Math.max(lo, Math.round(opts.kcal / 10) * 10)) : auto;
  const plan = buildNutritionPlan(d, { kcal, seed: String(opts.seed || 1), freeDayNumber: null });
  const days = Object.keys(plan.weekPlan).sort((x, y) => Number(x.replace(/\D/g, '')) - Number(y.replace(/\D/g, ''))).map((k) => plan.weekPlan[k].meals.map((m) => ({
    s: SLOT[m.type] || m.type, ...mealOut(m), alt: (m.alternatives || []).slice(0, ALTS).map(mealOut),
  })));
  const asked = Number(opts.meals || a.meals), most = Math.max(0, ...days.map((x) => x.length));
  return { kcal, auto, lo, hi, days, shelf: shelves(days),
    more: most > asked ? most : 0, breakfast: !a.breakfast && days.some((x) => x.some((m) => m.s === 'Закуска')) };   // the calories did not fit in what was asked: the specialist sees it
}

/* ── the scale: the client's newest weigh-in in any of the studio's XEMS systems (settings.scales, else its own code) ── */
export async function scaleOf(studio, client, fetchFn = fetch) {
  const codes = [...new Set([studio.settings.xems, ...(studio.settings.scales || [])].filter(Boolean))];
  const { ek, pk } = await xemsKeys(client);
  if (!codes.length || (!ek && !pk)) return [];
  const post = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const found = await Promise.all(codes.map(async (code) => {
    try {
      const r = await fetchFn(`${XEMS_API}/v1/card/find`, post({ studio: code, ...(ek ? { ek } : {}), ...(pk ? { pk } : {}) }));
      const url = r.ok ? (await r.json()).url : '';
      const id = (/\/c\/([A-Za-z0-9_-]+)/.exec(url || '') || [])[1];
      if (!id) return [];
      const h = await fetchFn(`${XEMS_API}/v1/history/${id}`);
      const body = h.ok ? (await h.json()).body : [];
      const raw = Array.isArray(body) ? body : [];
      const gone = raw.filter((m) => m && m.del).map((m) => m.t);
      return raw.filter((m) => m && m.w >= 35 && m.w <= 250 && m.t > 0 && !m.del && !gone.includes(m.t))
        .map((m) => ({ t: m.t, w: Math.round(m.w * 10) / 10, fat: m.fat > 0 ? Math.round(m.fat * 10) / 10 : 0, by: code }));
    } catch (e) { console.warn('[studio] scale:', code, e && e.message); return []; }
  }));
  return found.flat().sort((x, y) => x.t - y.t).slice(-12);
}

/* ── the table ── */
const J = (v, d) => { try { return v ? JSON.parse(v) : d; } catch (_) { return d; } };
const load = (env, sid, phone) => env.STUDIO_DB.prepare('SELECT * FROM menus WHERE studio_id = ? AND phone = ?').bind(sid, phone).first();
const reply = (data, status = 200) => ({ status, data });

/** the client: POST menu { v } — what there is for me; POST menu/intake { a, consent } */
export async function clientMenu(env, studio, phone, sub, b) {
  const now = Date.now();
  if (sub === 'menu/intake') {
    if (b.consent !== true) return reply({ error: 'consent' }, 403);
    const { a, error } = normalizeIntake(b.a, now);
    if (error) return reply({ error }, 400);
    await env.STUDIO_DB.prepare(`INSERT INTO menus (studio_id, phone, intake, intake_at, consent_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (studio_id, phone) DO UPDATE SET intake = excluded.intake, intake_at = excluded.intake_at, consent_at = excluded.consent_at`)
      .bind(studio.id, phone, JSON.stringify(a), now, now).run();
    return reply({ ok: true, a, at: now, stop: stopsOf(a) });
  }
  const r = await load(env, studio.id, phone);
  if (!r) return reply({ at: 0 });
  const a = J(r.intake, null);
  if (r.menu_at && !r.seen_at) await env.STUDIO_DB.prepare('UPDATE menus SET seen_at = ? WHERE studio_id = ? AND phone = ?').bind(now, studio.id, phone).run();
  const same = r.menu_at && Number(b.v) === r.menu_at;
  return reply({ at: r.intake_at, a, stop: a ? stopsOf(a) : [], menuAt: r.menu_at || 0, ...(r.menu_at ? (same ? { same: true } : { menu: J(r.menu, null) }) : {}) });
}

const detail = (r, c) => {
  const a = J(r.intake, null);
  return { phone: r.phone, name: c ? c.name : '', a, at: r.intake_at, stop: a ? stopsOf(a) : [], scale: J(r.scale, []), opts: J(r.opts, {}),
    draft: J(r.draft, null), draftAt: r.draft_at || 0, menuAt: r.menu_at || 0, seenAt: r.seen_at || 0,
    cautions: a ? interactionsFor({ medications: a.meds }).cautions : [] };
};

/** the specialist (admin only): menus (the list), menu (one), menu-make, menu-swap, menu-send, menu-stop */
export async function adminMenu(env, studio, sub, method, b, phone, { client, push }) {
  const db = env.STUDIO_DB, sid = studio.id, now = Date.now();
  if (sub === 'menus' && method === 'GET') {   // without the big columns
    const rows = (await db.prepare(`SELECT m.phone, c.name, m.intake, m.intake_at, m.draft_at, m.menu_at, m.seen_at FROM menus m
      LEFT JOIN clients c ON c.studio_id = m.studio_id AND c.phone = m.phone WHERE m.studio_id = ? ORDER BY m.intake_at DESC LIMIT 300`).bind(sid).all()).results || [];
    return reply({ menus: rows.map((r) => { const a = J(r.intake, null); return { phone: r.phone, name: r.name || '', at: r.intake_at, draftAt: r.draft_at || 0, menuAt: r.menu_at || 0,
      seenAt: r.seen_at || 0, goal: a ? a.goal : '', stop: a ? stopsOf(a) : [], cond: Boolean(a && (a.cond.length || a.meds)) }; }) });
  }
  if (!phone) return reply({ error: 'phone' }, 400);
  const r = await load(env, sid, phone);
  if (!r) return reply({ error: 'not_found' }, 404);
  if (sub === 'menu' && method === 'GET') return reply(detail(r, client));
  if (method !== 'POST') return reply({ error: 'not_found' }, 404);
  const a = J(r.intake, null);
  const put = async (set) => {
    const k = Object.keys(set);
    await db.prepare(`UPDATE menus SET ${k.map((x) => x + ' = ?').join(', ')} WHERE studio_id = ? AND phone = ?`).bind(...Object.values(set), sid, phone).run();
    return reply(detail({ ...r, ...set }, client));
  };
  if (sub === 'menu-make') {
    if (!a) return reply({ error: 'intake' }, 400);
    if (stopsOf(a).length) return reply({ error: 'stop' }, 409);
    const o = J(r.opts, {});
    let scale = J(r.scale, []);
    if (b.scale || !r.draft_at) scale = (await scaleOf(studio, client)) || [];
    const last = scale[scale.length - 1];
    const fresh = last && now - last.t < 120 * 864e5 ? last.w : 0;   // the scale before the client's own number
    const opts = {
      w: 'w' in b ? numIn(b.w, 35, 250, 1) : b.scale || !r.draft_at ? fresh : o.w || 0,
      kcal: 'kcal' in b ? numIn(b.kcal, 1200, 5000) : b.scale ? 0 : o.kcal || 0,
      meals: 'meals' in b ? (PICK.meals.includes(String(b.meals)) ? String(b.meals) : '') : o.meals || '',
      exclude: 'exclude' in b ? text(b.exclude, 200) : o.exclude || '',
      seed: b.other ? (o.seed || 1) + 1 : o.seed || 1,
    };
    let draft;
    try { draft = makeMenu(a, opts, now); } catch (e) { console.error('[studio] menu:', e.message); return reply({ error: 'engine' }, 422); }
    if (!draft.days.length || draft.days.some((d) => !d.length)) return reply({ error: 'engine' }, 422);
    return put({ scale: JSON.stringify(scale), opts: JSON.stringify(opts), draft: JSON.stringify(draft), draft_at: now });
  }
  const draft = J(r.draft, null);
  if (!draft) return reply({ error: 'draft' }, 400);
  if (sub === 'menu-swap') {   // a dish ↔ one of its others
    const m = draft.days[b.day | 0] && draft.days[b.day | 0][b.i | 0], x = m && m.alt[b.alt | 0];
    if (!x) return reply({ error: 'dish' }, 400);
    const { s, alt, ...was } = m;
    draft.days[b.day | 0][b.i | 0] = { s, ...x, alt: alt.map((y, j) => (j === (b.alt | 0) ? was : y)) };
    return put({ draft: JSON.stringify(draft), draft_at: now });
  }
  if (sub === 'menu-send') {
    if (!a || stopsOf(a).length) return reply({ error: 'stop' }, 409);
    if (r.intake_at > r.draft_at) return reply({ error: 'changed' }, 409);   // new answers after this menu: it is made again first
    const note = text(b.note, 400), scale = J(r.scale, []);
    const menu = { kcal: draft.kcal, days: draft.days, shelf: draft.shelf, note, body: scale.map(({ t, w, fat }) => ({ t, w, fat })) };
    const out = await put({ menu: JSON.stringify(menu), menu_at: now, seen_at: 0 });
    out.data.pushed = await push().catch(() => 0);
    return out;
  }
  return reply({ error: 'not_found' }, 404);
}

/** when the client's menu was last sent (0: none) — rides with their hours (POST mine), so the app knows at once without a request of its own */
export async function menuAtOf(env, sid, phone) {
  const r = await env.STUDIO_DB.prepare('SELECT menu_at FROM menus WHERE studio_id = ? AND phone = ?').bind(sid, phone).first();
  return r ? r.menu_at : 0;
}

export async function forgetMenu(env, sid, phone) {
  await env.STUDIO_DB.prepare('DELETE FROM menus WHERE studio_id = ? AND phone = ?').bind(sid, phone).run();
}
