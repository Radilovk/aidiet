/**
 * „Моето меню“ (студиа с settings.menu): клиентът попълва въпросник, специалистът съставя седмично меню с двигателя на
 * Nutriin (nutrition-engine, без AI), преглежда го и го изпраща. Клиентът вижда само изпратеното меню.
 *
 * Примерно меню по цел и калории, не диета за болест и не лечение: при бременност, кърмене, бъбречно заболяване,
 * хранително разстройство и под 18 г. меню не се съставя — човекът се насочва към лекар.
 * Данните (вкл. здравните отговори, с отделно съгласие) са в таблицата menus; „Изтрий данните ми“ ги маха.
 */
import { buildNutritionPlan } from '../nutrition-engine/index.js';
import { recomputeMealFromDescription } from '../nutrition-engine/plan-shape.js';
import { FOODS, foodByCatalogName } from '../nutrition-engine/knowledge.js';
import { exclusionsFromText } from '../profile-code.js';
import { readPhone, readDaily, forgetPhone } from './menu-phone.js';
import { menuAi, aiOf } from './menu-ai.js';
import { clientTalk, adminTalk, waitingOf } from './menu-talk.js';
import { parcelOf } from './menu-move.js';
import { countActive, unpaid, unpaidFor } from './menu-bill.js';
import { WEEK_DUE, normalizeWeek, trainingOf, weighIn, weekBefore, reviewWeek } from './menu-week.js';
import { calculateBMR, calculateActivityTDEE, calculateSafeDeficit } from '../energy.js';
import { interactionsFor } from '../drug-interactions.js';
import { scaleOf, bodyOf, baseOf, bodyNow, readMeasure, saveMeasure, dropMeasure, saveBase, unsure } from './menu-body.js';
import { lifeOf, lifeKey } from './menu-life.js';
import { readHabits, habitsTo, condsOf, labStops, supsOf } from './menu-habits.js';
export { scaleOf };
import { trainerOf, anyTrainer, trainerFor, inGroup } from './trainers.js';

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
  if (!a.breakfast && a.meals === '5') a.meals = '4';   // without breakfast the day has four places at most
  if (year - a.by < 18) return { error: 'adult' };
  if (!menuApplies(a.goal, a, now)) return { error: 'goal' };
  a.tw = a.goal === 'loss' ? numIn(x.tw, Math.max(35, 18.5 * (a.h / 100) ** 2), a.w, 1) : 0;
  a.intol = some(x.intol, MENU_INTOL).filter((k) => menuApplies(k, a, now));
  a.cond = some(x.cond, MENU_COND).filter((k) => menuApplies(k, a, now));
  a.avoid = text(x.avoid, 200);      // foods the client does not eat (allergy to another food included)
  a.loves = text(x.loves, 200);
  a.meds = text(x.meds, 200);
  a.note = text(x.note, 300);
  return { a: { ...a, ...readHabits(x, now) } };
}
export const stopsOf = (a) => [...a.cond.filter((c) => MENU_STOP[c]).map((c) => MENU_STOP[c]), ...labStops(a)];

const COND_TO = {   // → Nutriin's own labels (profile-code.js)
  diabetes: ['', 'Диабет / Инсулинова резистентност'], thyroid: ['', 'Щитовидна жлеза (Хашимото и др.)'], anemia: ['', 'Анемия'], menopause: ['', 'Менопауза'],
  postpartum: ['', 'След бременност'], bp: ['Сърдечно-съдови_детайл', 'Хипертония'], cholesterol: ['Метаболитни_детайл', 'Дислипидемия (висок холестерол или триглицериди)'],
  liver: ['Метаболитни_детайл', 'Мастна чернодробна болест (стеатоза)'], gout: ['Метаболитни_детайл', 'Подагра'], reflux: ['Храносмилателни_детайл', 'Гастроезофагеален рефлукс'],
  ibs: ['Храносмилателни_детайл', 'Синдром на раздразненото черво'], celiac: ['Автоимунно', 'Целиакия (глутенова ентеропатия)'], pcos: ['Ендокринни_детайл', 'СПКЯ'],
};
const INTOL_TEXT = { lactose: 'лактоза', gluten: 'глутен', nuts: 'ядки', eggs: 'яйца', fish: 'риба и морски дарове', soy: 'соя' };
const GOAL_TO = { loss: 'Отслабване', keep: 'Поддържане', muscle: 'Мускулна маса', health: 'Подобряване на здравето' };
const GOAL_VISC = 'Изчистване на коремните мазнини';
const MOVE_TO = { low: 'Ниско', mid: 'Средно', high: 'Високо' };
const SPORT_TO = { 0: 'Никаква (0 дни седмично)', 1: 'Ниска (1–2 дни седмично)', 3: 'Средна (2–4 дни седмично)', 5: 'Висока (5–7 дни седмично)' };

/* ── the client's own words about foods ── „домати“ is the cherry ones and the purée in the recipe too, „бобови“ is a group */
const GROUPS = [
  [/бобов|варива/, /леща|нахут|боб$|грах|хумус/i, /леща|нахут|(^|[^а-я])боб(а|ът)?(?![а-я])|хумус/i], [/червен\S* мес/, /говежд|свинск|агнешк|телешк|кайма(?!.*суха)/i, /говежд|телешк|свинск|кайма/i],
  [/птич/, /пилешк|пуешк/i, /пиле|пуе/i], [/^(всякакво )?мес(о|а|ни)/, /говежд|свинск|агнешк|телешк|пилешк|пуешк|кайма(?!.*суха)/i, /говежд|телешк|свинск|пиле|пуе/i],
  [/морск\S* (хран|дар)/, /риба|сьомга|скумри|сардин|хек|тилапи|треска|пъстърв|скарид|лаврак|ципур/i, /(^|[^а-я])риб|сьомг|скарид/i], [/цитрус/, /портокал|мандарин|грейпфрут|лимон/i, /портокал|мандарин|грейпфрут|лимон/i],
  [/кръстоцвет/, /броколи|карфиол|зеле$/i, /броколи|карфиол|зеле(?!н)/i], [/тестен|макарон|спагет/, /^паста/i, /макарон|спагет/i], [/семк|семен/, /семе|семк/i, /семк|семена/i],
];
const stem = (w) => (w.length > 4 ? w.replace(/(ите|ата|ята|ето|ът|ят)$/, '').replace(/[аеиоуъюя]$/, '') : w.replace(/[аеиоуъюя]$/, ''));
const reOf = (t) => new RegExp('(^|[^а-я])' + t.split(/\s+/).map((w) => stem(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[а-я]*\\s+'), 'i');
/* in no dish at all: nothing to take out */
const NEVER = /дроб|дреболи|шкембе|агнешк|телешк|заешк|дивеч|кафе|алкохол|(^|\s)чай|газиран|сода/;
const CODE = { GLU: 'gluten', LAC: 'lactose', EGG: 'eggs', NUT: 'nuts', PNT: 'nuts', FSH: 'fish', SHF: 'fish', SOY: 'soy' };
/** what is not eaten → { foods: catalogue names, guard: words no dish or recipe may have, unread: what the algorithm does not know } */
export function readAvoid(t) {
  const out = { foods: /** @type {string[]} */ ([]), guard: /** @type {RegExp[]} */ ([]), unread: /** @type {string[]} */ ([]) };
  const names = [...FOODS.values()].map((f) => f.name);
  for (const raw of String(t || '').toLowerCase().split(/[,;.\n]+|\s+и\s+/)) {
    const w = raw.replace(/^\s*(и\s+)?(имам\s+)?(алерги\S*|непоносимост|чувствител\S*)\s+(към|от|на)\s+/, '').replace(/^\s*(не\s+(ям|обичам|понасям|мога|искам)|без|никак\S*)\s+/, '').replace(/[^а-яa-z\s-]/g, ' ').trim();
    if (w.length < 3 || /^(не|няма|нищо|нямам|всичко)$/.test(w)) continue;
    const g = GROUPS.find((x) => x[0].test(w)), one = w.replace(/(\S)\s+месо$/, '$1'), re = g ? g[1] : reOf(one), codes = exclusionsFromText(w), hit = /^сладк(о|и)$/.test(w) ? [] : names.filter((n) => re.test(n));
    out.foods.push(...hit); out.guard.push(g ? g[2] : re, ...codes.map((c) => SAYS[CODE[c]]).filter(Boolean));
    if (!hit.length && !codes.length && !NEVER.test(w) && !/чесън|джинджифил|кимион|копър|магданоз|босилек|риган|канела|къри|мента/.test(w)) out.unread.push(raw.trim());
  }
  return out;
}
/* what a recipe may not say with each of these: the engine takes the product out of the dish, a step can still mention it */
const SAYS = {
  lactose: /(?<!растително |соево |бадемово |кокосово |безлактозно )((кисело|прясно|краве) мляко)|сметана|извара|кефир|айран/i, gluten: /брашно|галета|соев сос|булгур|кус-кус|грис|ечемик/i, nuts: /(^|[^а-я])(орех|бадем|лешни|кашу|шамфъст|фъстъ)|(?<!овесени )ядки/i,
  eggs: /яйц|яйч|майонез/i, fish: /(^|[^а-я])риб[аен]|сьомг|аншоа|скарид/i, soy: /соев|(^|[^а-я])соя|тофу|мисо|темпе/i,
  vegetarian: /пиле|пуешк|(^|[^а-я])риб[аен]|(?<!соевото )(^|[^а-я])месото|телешк|свинск|говежд/i, vegan: /пиле|пуешк|(^|[^а-я])риб[аен]|яйц|сирене|кисело мляко|извара|пармезан|(^|[^а-я])мед(?![а-я])|телешк|свинск|говежд|кефир/i,
};
/** may this dish be given to this person: its name, its products and every step of the recipe */
function cleanFor(a, opts) {
  const own = readAvoid(a.avoid), names = [...FOODS.values()].map((f) => f.name), more = readAvoid(split(opts.exclude).filter((x) => !foodExact(x)).join(','));
  const one = split(opts.exclude).filter(foodExact).filter((x) => !/\(/.test(x)).map((x) => reOf(x.toLowerCase())).filter((re) => names.filter((n) => re.test(n)).length === 1);
  const ban = [...own.guard, ...more.guard, ...one, ...a.intol.map((k) => SAYS[k]), ...(a.cond.includes('celiac') ? [SAYS.gluten] : []), SAYS[a.diet]].filter(Boolean);
  return (m) => { const t = [m.n, ...(m.r || []), m.tip || ''].join('\n').replace(/\u00a0/g, ' '); return !ban.some((re) => re.test(t)); };
}
const split = (t) => String(t || '').split(/[,;]+/).map((x) => x.trim()).filter(Boolean);
const foodExact = (x) => { const f = foodByCatalogName(x); return Boolean(f && f.name === x); };   // tapped from the menu's own list: exactly that product
/* the goal for the weight that is used: the scale can say that there is nothing to lose any more */
export function goalFor(a, w, now) {
  if (!menuApplies(a.goal, { ...a, w }, now)) return 'health';
  return a.goal === 'loss' && a.tw && w <= a.tw ? 'keep' : a.goal;
}

/** @param {any} a @param {any} opts — the answers as Nutriin's engine reads them; opts: what the specialist changed */
export function menuUserData(a, opts = {}, now = Date.now()) {
  const w = opts.w || a.w, goal = goalFor(a, w, now), asked = Number(opts.meals || a.meals);
  /** @type {Record<string, any>} */
  const d = {
    gender: a.sex === 'F' ? 'Жена' : 'Мъж', age: String(new Date(now).getUTCFullYear() - a.by), height: String(a.h), weight: String(w),
    goal: [GOAL_TO[goal]], dailyActivityLevel: MOVE_TO[a.move], sportActivity: SPORT_TO[a.sport], mealsPerDay: String(a.breakfast ? asked : Math.min(5, asked + 1)),   // the engine counts the breakfast it then leaves out
   
    dietPreference: [{ omni: 'Нямам предпочитания', vegetarian: 'Вегетарианска', vegan: 'Веган' }[a.diet]],
    eatingHabits: a.breakfast ? [] : ['Не закусвам'], medicalConditions: [],
  };
  if (goal === 'loss' && opts.visc >= 10) d.goal.push(GOAL_VISC);   // high visceral fat: Nutriin's own goal for it
  if (goal === 'loss' && a.tw && a.tw < w) d.lossKg = String(Math.round((w - a.tw) * 10) / 10);
  const exact = split(opts.exclude).filter(foodExact), typed = [a.avoid, ...split(opts.exclude).filter((x) => !foodExact(x))].filter(Boolean).join(', ');
  if (typed) d.dietDislike = typed;
  const gone = [...new Set([...exact, ...readAvoid(typed).foods])];
  if (gone.length) d.userFoodExclude = gone;
  if (a.intol.length) { d.medicalConditions.push('Алергии и хранителна непоносимост'); d['medicalConditions_Алергии'] = a.intol.map((x) => INTOL_TEXT[x]).join(', '); }
  for (const c of condsOf(a, now)) {   // the tests count too: a value out of the norm → the same food rules
    const [field, label] = COND_TO[c] || [];
    if (!label) continue;
    if (field) (d['medicalConditions_' + field] ||= []).push(label); else d.medicalConditions.push(label);
  }
  if (a.meds) { d.medications = a.meds; d.medicationsDetails = a.meds; }
  if (a.loves) d.dietLove = a.loves;
  if (opts.mods && opts.mods.length) d.planModifications = opts.mods;   // what the last week asked for (menu-week.js)
  habitsTo(a, d);
  if (opts.ph && opts.ph.sleep) d.sleepHours = String(opts.ph.sleep);
  const moves = opts.ph && opts.ph.steps ? { activity: { steps: opts.ph.steps } } : null;   // the phone's steps instead of „Предимно седя“ (energy.js)
  if (moves) d._enrichment = moves;
  const metrics = { ...(opts.train ? { training: { perWeek: opts.train.days.length, usual: opts.train.days, regularity: 1, slot: opts.train.slot, kcal: opts.train.kcal } } : {}),   // the booked hours
    ...(opts.fat ? { bodyFat: { last: opts.fat, leanKg: Math.round(w * (100 - opts.fat)) / 100 } } : {}) };   // the measured fat: where Nutriin's own goes
  if (opts.train || opts.fat) d._enrichment = { ...moves, essence: { metrics } };
  return d;
}

/** the energy at rest: by the measured lean mass (Katch–McArdle, as in „Хранене за целите“), never more than 15% away from Nutriin's own formula */
export function bmrOf(d) {
  const all = calculateBMR(d), b = ((d._enrichment || {}).essence || {}).metrics, lean = b && b.bodyFat && b.bodyFat.leanKg;
  return lean ? Math.round(Math.min(all * 1.15, Math.max(all * 0.85, 370 + 21.6 * lean))) : all;
}
/** the day's energy: Nutriin's formulas and its floors (1200 / 1500 kcal, a deficit up to 25%) */
export function menuKcal(d) {
  const { tdee } = calculateActivityTDEE(bmrOf(d), d);
  const t = calculateSafeDeficit(tdee, d).targetCalories;
  return Math.round(Math.max(t, tdee * 0.75, d.gender === 'Мъж' ? 1500 : 1200) / 50) * 50;
}
export const kcalLimits = (d) => { const { tdee } = calculateActivityTDEE(bmrOf(d), d); return [Math.ceil(Math.max(d.gender === 'Мъж' ? 1500 : 1200, tdee * 0.75) / 50) * 50, Math.floor(tdee * 1.2 / 50) * 50]; };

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
const ALTS = 3, LEVEL = { less: 0.9, more: 1.1 };
const mealOut = (m) => ({
  ...(m.dishId ? { i: m.dishId } : {}), n: m.name, d: String(m.description || '').split('\n').map((s) => s.replace(/^[•\s]+/, '').trim()).filter(Boolean),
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
  const auto = Math.min(hi, Math.max(lo, menuKcal(d) + (opts.shift || 0)));   // shift: what the weekly reviews have added up to
  const want = opts.kcal ? Math.round(opts.kcal / 10) * 10 : LEVEL[opts.level] ? Math.round((auto * LEVEL[opts.level]) / 50) * 50 : 0;
  const kcal = want ? Math.min(hi, Math.max(lo, want)) : auto;
  const plan = buildNutritionPlan(d, { kcal, seed: String(opts.seed || 1), freeDayNumber: null, previousWeek: opts.prev || [], dishPreference: opts.pref || {} });
  const days = Object.keys(plan.weekPlan).sort((x, y) => Number(x.replace(/\D/g, '')) - Number(y.replace(/\D/g, ''))).map((k) => plan.weekPlan[k].meals.map((m) => ({
    s: SLOT[m.type] || m.type, ...mealOut(m), alt: (m.alternatives || []).slice(0, ALTS).map(mealOut),
  })));
  /* a recipe that speaks of something this person does not eat is not given: its place takes the nearest clean dish */
  const ok = cleanFor(a, opts), pool = new Map();
  for (const m of days.flat()) for (const { s, alt, ...y } of [m, ...m.alt]) if (ok(y)) pool.set(m.s + y.n + y.k, { ...y, s: m.s });
  const uses = (n) => days.flat().filter((x) => x.n === n).length;
  const near = (m, day) => [...pool.values()].filter((y) => y.s === m.s && !day.some((x) => x.n === y.n)).sort((x, y) => Math.abs(x.k - m.k) - Math.abs(y.k - m.k)).map(({ s, ...y }) => y);
  for (const day of days) day.forEach((m, i) => {
    const { s, alt, ...self } = m, good = alt.filter((y) => ok(y));
    if (ok(self)) { day[i] = { ...m, alt: good }; return; }
    const first = [...good.filter((y) => !day.some((x) => x.n === y.n)), ...near(m, day).sort((x, y) => uses(x.n) - uses(y.n))][0];
    if (!first) throw new Error('no clean dish');
    day[i] = { s, ...first, alt: good.filter((y) => y.n !== first.n) };
  });
  for (const day of days) for (const m of day) for (const y of near(m, day)) {   // the other choices that fell out are filled from the same week
    if (m.alt.length >= ALTS || Math.abs(y.k - m.k) > m.k * (m.alt.length ? 0.15 : 0.3)) break;
    if (!m.alt.some((x) => x.n === y.n)) m.alt.push(y);
  }
  const asked = Math.min(a.breakfast ? 5 : 4, Number(opts.meals || a.meals) + ((opts.mods || []).includes('smaller_portions') ? 1 : 0)), most = Math.max(0, ...days.map((x) => x.length)), goal = goalFor(a, opts.w || a.w, now);
  const train = opts.train ? Object.values(plan.weekPlan).map((x, i) => (x.energy && x.energy.kind === 'train' ? i : -1)).filter((i) => i >= 0) : [];
  /* the free meal: Sunday's lunch, by Nutriin's own rule (policy.allowsFreeMeal); not for who starves after overeating. The dish stays under it */
  const at = days.length === 7 ? days[6].findIndex((m) => m.s === 'Обяд') : -1, freeOk = at >= 0 && plan.policy.allowsFreeMeal && !(a.hab || []).includes('starve');
  return { kcal, auto, lo, hi, days, ...(freeOk ? { freeOk, ...(opts.nofree ? {} : { free: `6.${at}` }) } : {}), ...(train.length ? { train } : {}), shelf: shelves(days), unread: [...readAvoid(a.avoid).unread, ...split(opts.exclude).filter((x) => readAvoid(x).unread.length)], ...(goal !== a.goal ? { goal } : {}),
    more: most !== asked ? most : 0, breakfast: !a.breakfast && days.some((x) => x.some((m) => m.s === 'Закуска')) };   // the calories did not fit in what was asked: the specialist sees it
}

/* ── the editor: a dish's portion, another dish of the same kind ── */
const LINE = /^(.*?)\s+(\d+(?:[.,]\d+)?)\s*g(.*)$/;
const step = (g) => (g < 20 ? 1 : g < 50 ? 5 : 10);
const kcalOf = (d) => recomputeMealFromDescription({ description: d.join('\n') });
/** the dish at p % of its own amounts (50–150); `o` keeps the amounts it came with, so going back is exact */
export function portion(m, p) {
  const o = m.o || { d: m.d, k: m.k, m: m.m }, { o: _o, p: _p, ...rest } = m;
  p = Math.min(150, Math.max(50, Math.round(p / 10) * 10));
  if (p === 100) return { ...rest, d: o.d, k: o.k, m: o.m };
  const d = o.d.map((l) => {
    const x = LINE.exec(l);
    if (!x) return l;
    const g = (Number(x[2].replace(',', '.')) * p) / 100;
    const eggs = /—\s*(\d+)\s*яйц/.exec(x[3]);   // whole eggs
    if (eggs) { const was = Number(eggs[1]), n = Math.max(1, Math.round((was * p) / 100)); return `${x[1]} ${Math.round((Number(x[2].replace(',', '.')) / was) * n)}g — ${n} ${n === 1 ? 'яйце' : 'яйца'}`; }
    return `${x[1]} ${Math.max(1, Math.round(g / step(g)) * step(g))}g${x[3]}`;
  });
  const a = kcalOf(o.d), b = kcalOf(d);   // by the rounded grams, with Nutriin's own table
  const by = (v, x, y) => (x > 0 ? Math.round((v * y) / x) : Math.round((v * p) / 100));
  return { ...rest, d, k: by(o.k, a.calories, b.calories), m: [by(o.m[0], a.macros.protein, b.macros.protein), by(o.m[1], a.macros.carbs, b.macros.carbs), by(o.m[2], a.macros.fats, b.macros.fats)], p, o };
}
/** every other dish the engine allows this person in this meal: what the week already has, and two more weeks of the same settings */
export function dishesFor(a, opts, draft, day, i, now = Date.now()) {
  const m = draft.days[day][i], today = new Set(draft.days[day].map((x) => x.n)), out = new Map();
  const weeks = [draft.days, ...[101, 102].map((n) => makeMenu(a, { ...opts, seed: (opts.seed || 1) + n }, now).days)];
  for (const x of weeks.flat(2)) if (x.s === m.s) for (const { s, alt, ...y } of [x, ...x.alt]) if (!today.has(y.n) && !out.has(y.n)) out.set(y.n, portion(y, 100));
  return [...out.values()].sort((x, y) => Math.abs(x.k - m.k) - Math.abs(y.k - m.k));
}
const dayKcal = (day) => day.reduce((n, m) => n + m.k, 0);

/* ── the table ── */
const J = (v, d) => { try { return v ? JSON.parse(v) : d; } catch (_) { return d; } };
const load = (env, sid, phone) => env.STUDIO_DB.prepare(`SELECT m.*, g.trainer, g.by_name, g.by_at FROM menus m
  LEFT JOIN menu_group g ON g.studio_id = m.studio_id AND g.phone = m.phone WHERE m.studio_id = ? AND m.phone = ?`).bind(sid, phone).first();
const reply = (data, status = 200) => ({ status, data });
/* one field of the client's group row, made when missing */
const setGroup = (env, sid, phone, set) => {
  const k = Object.keys(set);
  return env.STUDIO_DB.prepare(`INSERT INTO menu_group (studio_id, phone, ${k.join(', ')}) VALUES (?, ?, ${k.map(() => '?').join(', ')})
    ON CONFLICT (studio_id, phone) DO UPDATE SET ${k.map((x) => `${x} = excluded.${x}`).join(', ')}`).bind(sid, phone, ...Object.values(set));
};
const weeksOf = async (env, sid, phone) => ((await env.STUDIO_DB.prepare('SELECT data FROM menu_weeks WHERE studio_id = ? AND phone = ? ORDER BY n DESC LIMIT 12').bind(sid, phone).all()).results || []).map((x) => J(x.data, {})).reverse();
/* which week the client is in: the menu they have says it; a menu from before the weeks is the first one */
const weekIn = (menu, menuAt) => (menu && menu.week) || { n: 1, at: menuAt };
/* what the client sees of the measurements: the studio's and the weight said in the weekly reviews; not whose scale it was */
const bodyRows = (scale, weeks) => [...scale.map(({ by, ...m }) => m), ...weeks.filter((x) => x.w && !x.scale).map((x) => ({ t: x.wt, w: x.w, fat: 0 }))].sort((x, y) => x.t - y.t).slice(-12);
/* what the client gets of a draft */
function sentMenu(draft, r, o, weeks, note, now) {
  const scale = J(r.scale, []), was = weekIn(J(r.menu, null), r.menu_at), n = o.week || 1, plain = ({ o: _o, p: _p, ...m }) => m, rev = weeks.find((x) => x.n === n - 1);
  return { kcal: draft.kcal, days: draft.days.map((d) => d.map((m) => ({ ...plain(m), alt: m.alt.map(plain) }))), ...(draft.train ? { train: draft.train } : {}), ...(draft.free ? { free: draft.free } : {}), shelf: draft.shelf, note, ...(draft.breakfast ? { breakfast: true } : {}),
    body: bodyRows(scale, weeks), week: { n, at: r.menu_at && was.n === n ? was.at : now }, ...(o.bm ? { rev: o.bm } : rev ? { rev: { h: rev.h, t: rev.t, c: rev.c } } : {}) };
}
const LOOK = 12 * 3600e3;   // the studios' scales are asked at most this often
/**
 * A new weigh-in → everything by the new numbers: the calories, the protein, the portions. The same week and (mostly) the same dishes;
 * where the weeks go by themselves (menuWeek „auto“) the client has it at once, elsewhere it waits for the specialist. Changes made by
 * hand are never thrown away: then only the specialist is told (`nb`).
 * @param {any} r the row with `weeks`; changed in place @returns {Promise<'' | 'body' | 'draft' | 'sent' | 'ask'>} what happened
 */
async function byBody(env, studio, r, scale, now, force = false) {
  const sid = studio.id, phone = r.phone, a = J(r.intake, null), o = J(r.opts, {}), cols = { scale: JSON.stringify(scale) };
  const put = async (/** @type {Record<string, any>} */ set, out) => {
    const done = await env.STUDIO_DB.prepare(`UPDATE menus SET ${Object.keys(set).map((k) => k + ' = ?').join(', ')} WHERE studio_id = ? AND phone = ? AND draft_at = ? AND menu_at = ? AND intake_at = ?`)
      .bind(...Object.values(set), sid, phone, r.draft_at, r.menu_at, r.intake_at).run();
    if (!done.meta.changes) return '';   // somebody else was first
    Object.assign(r, set);
    if (out === 'sent') await countActive(env, studio, phone, now);
    return out;
  };
  const opts = { ...o, looked: now };
  if (!a || stopsOf(a).length || r.intake_at > r.draft_at) return put(cols, '');   // new answers wait: the menu is made with it anyway
  const b = bodyNow(scale, now), last = scale[scale.length - 1];
  if (!force && (!b.w || b.t <= (o.wt || r.draft_at || 0))) return put({ ...cols, opts: JSON.stringify(opts) }, '');
  if (!r.menu_at) return put({ ...cols, opts: JSON.stringify(opts), ...(o.hand || !r.draft_at ? {} : { draft_at: 0 }) }, o.hand ? 'ask' : 'draft');   // not sent yet: made again when it is opened
  const next = { ...opts, w: b.w || a.w, fat: b.fat || 0, visc: b.visc || 0, wt: b.t || 0, w0: o.w0 || weekBefore({ scale: J(r.scale, []), intake_at: r.intake_at }, a, o, r.weeks) };
  const menu = J(r.menu, {}), diff = menuKcal(menuUserData(a, next, now)) - menuKcal(menuUserData(a, o, now)), turned = goalFor(a, next.w, now) !== goalFor(a, o.w || a.w, now);
  const same = { ...menu, body: bodyRows(scale, r.weeks) };
  const keep = (/** @type {any} */ x, out) => put({ ...cols, opts: JSON.stringify(x), menu: JSON.stringify(same), menu_at: Math.max(now, r.menu_at + 1) }, out);   // the same dishes, the new numbers in „Анализ“
  const moved = Math.abs(next.w - (o.w || a.w)) >= next.w * 0.03 || (next.visc >= 10) !== ((o.visc || 0) >= 10);   // the protein and the foods go by these, even when the calories stay
  if (Math.abs(diff) < menu.kcal * 0.03 && !turned && !moved) return ready(r) ? keep(next, 'body') : put({ ...cols, opts: JSON.stringify(next), menu: JSON.stringify(same) }, 'body');
  if (o.hand) return put({ ...cols, opts: JSON.stringify({ ...opts, nb: b.t }) }, 'ask');
  if (o.base) next.base = o.base + diff;
  if (o.kcal) next.kcal = o.kcal + diff;
  let draft = null;
  /* the products are already bought: this week's dishes come first, only this once */
  const now1 = Object.fromEntries(menu.days.flat().map((m) => m.i).filter(Boolean).map((i) => [i, 2 + ((next.pref || {})[i] || 0)]));
  try { draft = makeMenu(a, { ...next, pref: { ...next.pref, ...now1 } }, now); } catch (e) { console.error('[studio] by body:', e.message); }
  if (!draft || !draft.days.length || draft.days.some((d) => !d.length)) return put({ ...cols, opts: JSON.stringify({ ...opts, nb: b.t }) }, 'ask');
  next.bm = saidBody(draft.kcal - menu.kcal, now);
  const auto = studio.settings.menuWeek === 'auto' && ready(r) && !(await unpaidFor(env, studio, phone, now)), set = { ...cols, opts: JSON.stringify(auto ? { ...next, bm: undefined } : next), draft: JSON.stringify(draft), draft_at: now };
  return put({ ...set, ...(auto ? { menu: JSON.stringify(sentMenu(draft, { ...r, ...set }, next, r.weeks, menu.note || '', now)), menu_at: now, seen_at: 0 } : {}) }, auto ? 'sent' : 'draft');
}
/* what the client reads beside the menu; in `opts.bm` until it is sent */
const saidBody = (d, now) => ({ at: now, h: 'Преизчислено по новото измерване', c: d ? [`${d > 0 ? '+' : '−'}${Math.abs(d)} kcal на ден`] : [] });
/* the client has the newest version: nothing waits for the specialist */
const ready = (r) => r.menu_at && r.intake_at <= r.menu_at && r.draft_at <= r.menu_at;
/* has the client been on a scale since? asked at most twice a day */
async function lookBody(env, studio, client, r, now) {
  const o = J(r.opts, {}), a = J(r.intake, null);
  if (!a || stopsOf(a).length || !r.draft_at || now - (o.looked || r.draft_at) <= LOOK) return '';
  const got = await bodyOf(env, studio, client);
  return byBody(env, studio, r, got.length ? got : J(r.scale, []), now);
}
/** POST menu/week { look } — what is already known for the review; { a, swaps } — the answers → the next week's menu */
async function clientWeek(env, studio, client, b, now) {
  const sid = studio.id, phone = client.phone, r = await load(env, sid, phone), a = r && J(r.intake, null), menu = r && J(r.menu, null);
  if (!a || !menu || !r.menu_at || stopsOf(a).length) return reply({ error: 'none' }, 409);
  const o = J(r.opts, {}), wk = weekIn(menu, r.menu_at);
  if ((o.week || 1) > wk.n) return reply({ ok: true, next: true });   // already answered
  if (r.intake_at > r.menu_at) return reply({ error: 'changed' }, 409);
  if (now - wk.at < WEEK_DUE) return reply({ error: 'early' }, 409);
  const weeks = await weeksOf(env, sid, phone), old = J(r.scale, []), got = await bodyOf(env, studio, client), scale = got.length ? got : old;
  const prev = weekBefore({ scale: old, intake_at: r.intake_at }, a, o, weeks), last = weighIn(scale, prev, now), ph = b.look ? null : readPhone(b.health, now), daily = readDaily(b.daily, now);
  const trained = [...new Set([...(ph ? ph.trained : []), ...daily.trained])], { count, train } = await trainingOf(env, studio, phone, a.sport, (last && last.w) || o.w || a.w, now, trained);
  if (b.look) return reply({ ok: true, n: wk.n, was: prev.w, count, ...(last ? { w: last.w, t: last.t } : {}) });
  const x = normalizeWeek(b.a);
  x.energy ||= daily.energy;   // said day by day: not asked again
  if (!x.hunger || !x.energy || !x.hard || (!x.adh && x.eaten.days < 4)) return reply({ error: 'answers' }, 400);
  const { opts, keep, record } = reviewWeek({ a, o, r: { scale, intake_at: r.intake_at }, prev, menu, n: wk.n, x, weeks, swaps: b.swaps, count, ph, daily, now });
  Object.assign(opts, { train, trained });
  let draft = null, set = opts;
  for (const more of [{}, { shift: Math.max(opts.shift, keep) }, { shift: Math.max(opts.shift, keep), mods: [] }]) {   // it may not fit in less: then the calories stay
    set = { ...opts, ...more };
    try { draft = makeMenu(a, set, now); } catch (e) { console.error('[studio] week:', e.message); }
    if (draft && draft.days.length && draft.days.every((d) => d.length)) break;
    draft = null;
  }
  if (!draft) return reply({ error: 'engine' }, 422);
  const rec = record(draft.kcal), auto = studio.settings.menuWeek === 'auto' && !(await unpaidFor(env, studio, phone, now));
  const cols = { ...(ph ? { intake: JSON.stringify({ ...a, ph }) } : {}), scale: JSON.stringify(scale), opts: JSON.stringify(set), draft: JSON.stringify(draft), draft_at: now, ...(auto ? { menu: JSON.stringify(sentMenu(draft, { ...r, scale: JSON.stringify(scale) }, set, [...weeks, rec], '', now)), menu_at: now, seen_at: 0 } : {}) };
  const done = await env.STUDIO_DB.prepare(`UPDATE menus SET ${Object.keys(cols).map((k) => k + ' = ?').join(', ')} WHERE studio_id = ? AND phone = ? AND draft_at = ? AND menu_at = ? AND intake_at = ?`).bind(...Object.values(cols), sid, phone, r.draft_at, r.menu_at, r.intake_at).run();
  if (!done.meta.changes) return reply({ error: 'stale' }, 409);
  if (auto) await countActive(env, studio, phone, now);
  await env.STUDIO_DB.prepare('INSERT OR REPLACE INTO menu_weeks (studio_id, phone, n, at, data) VALUES (?, ?, ?, ?, ?)').bind(sid, phone, wk.n, now, JSON.stringify(rec)).run();
  return reply({ ok: true, next: !auto, menuAt: auto ? now : r.menu_at, rev: { h: rec.h, t: rec.t, c: rec.c } });
}

/** the client: POST menu { v } — what there is for me; POST menu/intake { a, consent, trainer }; POST menu/week */
/** @param {any} client @param {any} hook */
export async function clientMenu(env, studio, phone, sub, b, client = { phone }, hook = null) {
  const now = Date.now();
  if (sub === 'menu/phone') {   // „Движение и сън“: on (the days of the last 4 weeks → their averages) or off
    if (b.off) { await forgetPhone(env, studio.id, phone); return reply({ ok: true }); }
    const ph = readPhone(b.health, now), r = await load(env, studio.id, phone), a = r && J(r.intake, null);
    if (!a) return reply({ error: 'none' }, 409);
    if (!ph) return reply({ ok: true, ph: null });
    /* no menu sent yet and nothing changed by hand: the first one is made with it */
    const again = !r.menu_at && !J(r.opts, {}).hand;
    await env.STUDIO_DB.prepare(`UPDATE menus SET intake = ?${again ? ', draft_at = 0' : ''} WHERE studio_id = ? AND phone = ? AND intake_at = ?`).bind(JSON.stringify({ ...a, ph }), studio.id, phone, r.intake_at).run();
    return reply({ ok: true, ph });
  }
  if (['menu/ai', 'menu/ask', 'menu/photo'].includes(sub)) {
    const r = await load(env, studio.id, phone), a = r && J(r.intake, null), menu = a && !stopsOf(a).length && r.menu_at ? J(r.menu, null) : null, ok = menu ? cleanFor(a, J(r.opts, {})) : () => false;
    return menuAi(env, studio, client, sub, b, { a, menu, clean: (m) => ok({ n: m.n + '\n' + m.d.join('\n') }) }, hook, now);
  }
  if (sub === 'menu/move') {   // „Продължете в Nutriin“ → what goes there (index.js makes the one-time link)
    const r = studio.settings.menuMove ? await load(env, studio.id, phone) : null, a = r && J(r.intake, null);
    if (!a) return reply({ error: studio.settings.menuMove ? 'none' : 'off' }, studio.settings.menuMove ? 409 : 404);
    const scale = await bodyOf(env, studio, client);
    return reply({ ok: true, parcel: parcelOf({ a, scale, weeks: await weeksOf(env, studio.id, phone), client, w: bodyNow(scale, now).w || 0 }, now) });
  }
  if (sub === 'menu/known') {   // the newest weigh-in of this client, so the weight is not asked; nothing is kept
    const [scale, base] = await Promise.all([bodyOf(env, studio, client), baseOf(env, studio, client, now)]), { w, t } = bodyNow(scale, now);
    return reply({ ok: true, ...base, ...(w ? { w, t } : {}) });
  }
  if (sub === 'menu/talk') return clientTalk(env, studio, phone, b, Boolean(await trainerFor(env, studio.id, phone)), now);
  if (sub === 'menu/week') return clientWeek(env, studio, client, b, now);
  if (sub === 'menu/intake') {
    if (b.consent !== true) return reply({ error: 'consent' }, 403);
    const { a, error } = normalizeIntake(b.a, now);
    if (error) return reply({ error }, 400);
    const own = await trainerFor(env, studio.id, phone);   // never chosen here: a specialist's link or the owner puts the client in a group; without one — with the owner
    /* something new that is not eaten, or a reason to see a doctor: the menu the client has is no longer theirs */
    const old = await load(env, studio.id, phone), was = old ? J(old.intake, null) : null, ph = readPhone(b.health, now);
    if (ph) a.ph = ph;
    const off = Boolean(old && old.menu_at && (!was || stopsOf(a).length || a.intol.some((k) => !was.intol.includes(k)) || (a.cond.includes('celiac') && !was.cond.includes('celiac'))
      || PICK.diet.indexOf(a.diet) > PICK.diet.indexOf(was.diet) || split(a.avoid).some((x) => !split(was.avoid).includes(x))));
    await env.STUDIO_DB.batch([env.STUDIO_DB.prepare(`INSERT INTO menus (studio_id, phone, intake, intake_at, consent_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (studio_id, phone) DO UPDATE SET intake = excluded.intake, intake_at = excluded.intake_at, consent_at = excluded.consent_at`)
      .bind(studio.id, phone, JSON.stringify(a), now, now),
    ...(off ? [env.STUDIO_DB.prepare("UPDATE menus SET menu = '', menu_at = 0, seen_at = 0 WHERE studio_id = ? AND phone = ?").bind(studio.id, phone)] : [])]);
    return reply({ ok: true, a, at: now, stop: stopsOf(a), trainer: own ? own.id : '', menuAt: off || !old ? 0 : old.menu_at || 0 });
  }
  /* the client knows only the own one; `team`: somebody besides the owner may be given them (the words of the consent) */
  const own = await trainerFor(env, studio.id, phone), list = { ...(own ? { trainers: [own], trainer: own.id } : {}), ...(own || await anyTrainer(env, studio.id) ? { team: true } : {}) };
  const r = await load(env, studio.id, phone);
  if (!r) return reply({ at: 0, ...list });
  if (r.menu_at) { r.weeks = await weeksOf(env, studio.id, phone); await lookBody(env, studio, client, r, now).catch((e) => console.error('[studio] look:', e.message)); }
  const a = J(r.intake, null);
  if (a && stopsOf(a).length) r.menu_at = 0;   // no menu beside „see a doctor“
  if (r.menu_at && !r.seen_at && b.open !== false) await env.STUDIO_DB.prepare('UPDATE menus SET seen_at = ? WHERE studio_id = ? AND phone = ?').bind(now, studio.id, phone).run();
  const ai = studio.settings.menuAi && r.menu_at ? { ai: (await aiOf(env, studio.id, phone)).at } : {};
  const same = r.menu_at && Number(b.v) === r.menu_at;
  let life = {};   // „Анализ“ and „Съвети“: only when the phone does not have them for this menu and these answers
  if (a && !stopsOf(a).length && 'lf' in b && b.lf !== lifeKey(r)) {
    const opts = J(r.opts, {}), d = menuUserData(a, { ...opts, ...(a.ph ? { ph: a.ph } : {}) }, now), menu = r.menu_at ? J(r.menu, null) : null;
    try { life = { life: { v: lifeKey(r), ...lifeOf(a, d, { kcal: (menu && menu.kcal) || menuKcal(d), opts, hasMenu: Boolean(menu), weeks: menu ? await weeksOf(env, studio.id, phone) : [], scale: menu ? menu.body || [] : [], now }) } }; } catch (e) { console.error('[studio] menu life:', e.message); life = { life: { v: lifeKey(r) } }; }
  }
  return reply({ at: r.intake_at, a, stop: a ? stopsOf(a) : [], ...list, ...ai, ...life, menuAt: r.menu_at || 0, ...(r.menu_at && (J(r.opts, {}).week || 1) > weekIn(J(r.menu, null), r.menu_at).n ? { next: true } : {}), ...(r.menu_at ? (same ? { same: true } : { menu: J(r.menu, null) }) : {}) });
}

/* who the specialist should talk to, and why: from the last review and the days without one */
function needOf(a, r, w, now) {
  const D = 864e5, out = [];
  if (!a || !r.menu_at) return out;
  const since = Math.floor((now - Math.max(r.menu_at, r.week_at || 0)) / D);
  if (!r.seen_at && since >= 3) out.push('Не е отворено менюто');
  else if (since >= 10 && (r.week_at || 0) <= r.menu_at) out.push(`Без седмичен преглед от ${since} дни`);
  if (w && now - w.at < 14 * D) {
    if (w.chg != null && w.w && w.chg <= -Math.max(1, w.w * 0.012)) out.push('Теглото намалява твърде бързо');
    if (w.chg != null && a.goal === 'loss' && w.chg >= 1) out.push('Теглото се покачва');
    if (w.adh != null && w.adh < 50) out.push('Трудно спазва менюто');
    if (w.energy === 3) out.push('Ниска енергия');
    if (w.hunger === 3) out.push('Често огладнява');
  }
  return out.slice(0, 3);
}

const detail = (r, c) => {
  const a = J(r.intake, null);
  return { phone: r.phone, name: c ? c.name : '', a, at: r.intake_at, stop: a ? stopsOf(a) : [], scale: J(r.scale, []), opts: J(r.opts, {}),
    draft: J(r.draft, null), draftAt: r.draft_at || 0, menuAt: r.menu_at || 0, seenAt: r.seen_at || 0, cautions: a ? interactionsFor({ medications: a.meds }).cautions : [],
    note: r.menu_at && (J(r.opts, {}).week || 1) === weekIn(J(r.menu, null), r.menu_at).n ? (J(r.menu, null) || {}).note || '' : '',   // another week: its own note
    weeks: r.weeks || [], bad: r.bad || [], ...(a && !stopsOf(a).length ? { sups: supsOf(a, menuUserData(a, J(r.opts, {}))) } : {}), week: weekIn(J(r.menu, null), r.menu_at),
    trainer: r.trainer || '', by: r.by_name || '', byAt: r.by_at || 0 };
};

/** the owner and the trainers (`trainer` { id, name }: only the own group): menus (the list), menu (one), menu-make, menu-swap,
 *  menu-dishes, menu-pick, menu-portion, menu-send, menu-release (no more in the group); menu-trainer — only the owner. `v`: the draft the person is looking at. */
export async function adminMenu(env, studio, sub, method, b, phone, { client, push, trainer = null }) {
  const db = env.STUDIO_DB, sid = studio.id, now = Date.now();
  if (sub === 'menus' && method === 'GET') {   // without the big columns
    const rows = (await db.prepare(`SELECT m.phone, c.name, m.intake, m.intake_at, m.draft_at, m.menu_at, m.seen_at, g.trainer, (SELECT MAX(w.at) FROM menu_weeks w WHERE w.studio_id = m.studio_id AND w.phone = m.phone) AS week_at,
      (SELECT w.data FROM menu_weeks w WHERE w.studio_id = m.studio_id AND w.phone = m.phone ORDER BY w.n DESC LIMIT 1) AS week,
      CASE WHEN m.opts LIKE '{%' THEN json_extract(m.opts, '$.nb') END AS nb, CASE WHEN m.opts LIKE '{%' THEN json_extract(m.opts, '$.bm.h') END AS bm FROM menus m
      LEFT JOIN menu_group g ON g.studio_id = m.studio_id AND g.phone = m.phone
      LEFT JOIN clients c ON c.studio_id = m.studio_id AND c.phone = m.phone WHERE m.studio_id = ?${trainer ? ' AND g.trainer = ?' : ''}${studio.settings.menu === 'named' ? ' AND EXISTS (SELECT 1 FROM menu_named x WHERE x.studio_id = m.studio_id AND x.phone = m.phone)' : ''} ORDER BY m.intake_at DESC LIMIT 500`)
      .bind(...[sid, ...(trainer ? [trainer.id] : [])]).all()).results || [];
    /* registered, no answers yet: the own ones of the trainer; the owner sees everybody's (in a place for menus only — all such clients) */
    const wait = (await db.prepare(`SELECT c.phone, c.name, g.trainer FROM clients c LEFT JOIN menu_group g ON g.studio_id = c.studio_id AND g.phone = c.phone
      WHERE c.studio_id = ? AND NOT EXISTS (SELECT 1 FROM menus m WHERE m.studio_id = c.studio_id AND m.phone = c.phone) AND ${trainer ? 'g.trainer = ?' : studio.settings.menu === 'only' ? '1' : "g.trainer != ''"}${studio.settings.menu === 'named' ? ' AND EXISTS (SELECT 1 FROM menu_named x WHERE x.studio_id = c.studio_id AND x.phone = c.phone)' : ''} ORDER BY c.name LIMIT 300`)
      .bind(...[sid, ...(trainer ? [trainer.id] : [])]).all()).results || [];
    const asks = await waitingOf(env, sid, trainer, now), ASKS = { ask: 'Чака отговор', late: 'Без отговор от специалиста' };
    const names = trainer ? [] : (await db.prepare('SELECT id, name, place, active FROM trainers WHERE studio_id = ? ORDER BY place, name').bind(sid).all()).results || [];
    return reply({ menus: rows.map((r) => { const a = J(r.intake, null), stop = a ? stopsOf(a) : []; return { phone: r.phone, name: r.name || '', at: r.intake_at, draftAt: r.draft_at || 0, menuAt: r.menu_at || 0,
      seenAt: r.seen_at || 0, goal: a ? a.goal : '', stop, cond: Boolean(a && (a.cond.length || a.meds)), weekAt: r.week_at || 0, trainer: r.trainer || '', ...(r.bm && r.draft_at > r.menu_at ? { body: true } : {}), need: [...(asks.has(r.phone) ? [ASKS[asks.get(r.phone)]] : []), ...(stop.length ? [] : [...(r.nb ? ['Ново измерване'] : []), ...needOf(a, r, J(r.week, null), now)])].slice(0, 3) }; }), wait: wait.map((x) => ({ phone: x.phone, name: x.name || '', trainer: x.trainer || '', ...(asks.has(x.phone) ? { need: [ASKS[asks.get(x.phone)]] } : {}) })), trainers: names });
  }
  if (!phone) return reply({ error: 'phone' }, 400);
  if (sub === 'menu-trainer' && method === 'POST' && trainer) return reply({ error: 'staff' }, 403);
  if (sub === 'menu-talk' && method === 'POST') return !client || (trainer && !(await inGroup(env, sid, phone, trainer.id))) ? reply({ error: 'not_found' }, 404) : adminTalk(env, studio, phone, b, trainer, push, now);
  const r = await load(env, sid, phone);
  if (['menu-trainer', 'menu-release'].includes(sub) && method === 'POST') {   // another group (the owner), or none: the trainer stops working with the own client, who goes back to the owner
    const to = sub === 'menu-release' ? '' : String(b.trainer || ''), own = trainer ? await inGroup(env, sid, phone, trainer.id) : true;
    if (!own) return reply({ error: 'not_found' }, 404);
    if (to && !(await trainerOf(env, sid, to))) return reply({ error: 'trainer' }, 400);
    await setGroup(env, sid, phone, { trainer: to }).run();
    return reply(trainer || !r ? { ok: true } : detail({ ...r, trainer: to, weeks: await weeksOf(env, sid, phone) }, client));
  }
  if (!r && sub === 'menu-body' && client && (!trainer || await inGroup(env, sid, phone, trainer.id))) return measured(env, studio, client, null, b, trainer ? trainer.name : '', now, push);   // weighed before the questionnaire
  if (!r || (trainer && r.trainer !== trainer.id)) return reply({ error: 'not_found' }, 404);   // another group: as if there is no such client
  r.weeks = await weeksOf(env, sid, phone);
  r.bad = (await aiOf(env, sid, phone)).bad;
  const open = sub === 'menu' && method === 'GET';
  if (!open && method !== 'POST') return reply({ error: 'not_found' }, 404);
  if (b.v !== undefined && Number(b.v) !== r.draft_at) return reply({ error: 'stale' }, 409);   // somebody else has changed it meanwhile
  const a = J(r.intake, null), who = trainer ? trainer.name : '';
  const put = async (set, group = {}) => {
    const k = Object.keys(set), g = { by_name: who, by_at: now, ...group };
    if (k.length) {
      const done = await db.prepare(`UPDATE menus SET ${k.map((x) => x + ' = ?').join(', ')} WHERE studio_id = ? AND phone = ? AND draft_at = ? AND intake_at = ?`).bind(...Object.values(set), sid, phone, r.draft_at, r.intake_at).run();
      if (!done.meta.changes) return reply({ error: 'stale' }, 409);
    }
    await setGroup(env, sid, phone, g).run();
    return reply(detail({ ...r, ...set, ...g }, client));
  };
  if (open && !(r.intake_at > r.draft_at)) await lookBody(env, studio, client, r, now);   // on the scale since: by the new numbers
  if (sub === 'menu-body') return measured(env, studio, client, r, b, who, now, push);
  const fresh = !r.draft_at || r.intake_at > r.draft_at;   // nothing made from these answers yet
  const o = fresh ? (({ exclude, week, pref, prev, nosup, supAt, nofree }) => JSON.parse(JSON.stringify({ exclude, week, pref, prev, nosup, supAt, nofree })))(J(r.opts, {})) : J(r.opts, {});   // new answers: their own calories and meals
  if (open) {   // the menu is made by itself the first time somebody opens the client: there is always something ready to look at
    if (!a || stopsOf(a).length || !fresh) return reply(detail(r, client));
    b = { scale: true };
  }
  if (open || sub === 'menu-make') {
    if (!a) return reply({ error: 'intake' }, 400);
    if (stopsOf(a).length) return reply({ error: 'stop' }, 409);
    let scale = J(r.scale, []);
    if (b.scale || fresh) { const got = await bodyOf(env, studio, client); if (got.length) scale = got; }   // the scale does not answer: what is known stays
    const last = bodyNow(scale, now), now1 = last.w || 0;   // the scale before the client's own number
    const kept = Object.fromEntries(['shift', 'base', 'mods', 'pref', 'prev', 'week', 'trained', 'nosup', 'supAt', 'nofree', 'wt', 'w0', 'bm'].filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));   // what the weeks have taught it
    /** @type {Record<string, any>} */
    const opts = {
      ...kept, ...(last.fat ? { fat: last.fat } : {}), ...(last.visc ? { visc: last.visc } : {}), ...('w' in b && numIn(b.w, 35, 250, 1) !== (o.w || a.w) ? { wt: now } : b.scale || fresh ? { wt: last.t || 0 } : {}),
      w: 'w' in b ? numIn(b.w, 35, 250, 1) : b.scale || fresh ? now1 : o.w || 0,
      kcal: 'kcal' in b ? numIn(b.kcal, 1200, 5000) : b.scale || 'level' in b ? 0 : o.kcal || 0,
      level: 'level' in b ? (LEVEL[b.level] ? b.level : '') : 'kcal' in b ? '' : o.level || '',   // a share of the recommended: another weight moves it too
      meals: 'meals' in b ? (PICK.meals.includes(String(b.meals)) ? String(b.meals) : '') : o.meals || '',
      exclude: 'exclude' in b ? text(b.exclude, 200) : o.exclude || '',
      ...('nofree' in b ? { nofree: b.nofree === true } : {}),
      seed: b.other ? (o.seed || 1) + 1 : o.seed || 1,
    };
    if (a.ph && now - a.ph.at < 30 * 864e5) opts.ph = a.ph;
    opts.train = (await trainingOf(env, studio, phone, a.sport, opts.w || a.w, now, [...new Set([...((opts.ph || {}).trained || []), ...(o.trained || [])])])).train;
    let draft;
    try { draft = makeMenu(a, opts, now); } catch (e) { console.error('[studio] menu:', e.message); }
    if (!draft || !draft.days.length || draft.days.some((d) => !d.length)) return open ? reply({ ...detail({ ...r, draft: '', scale: JSON.stringify(scale) }, client), error: 'engine' }) : reply({ error: 'engine' }, 422);
    if (o.nb && b.scale) opts.bm = saidBody(draft.kcal - (J(r.menu, {}).kcal || draft.kcal), now);   // the measurement that waited for the hand-made changes
    return put({ scale: JSON.stringify(scale), opts: JSON.stringify(opts), draft: JSON.stringify(draft), draft_at: now }, open ? { by_name: r.by_name || '', by_at: r.by_at || 0 } : {});
  }
  if (sub === 'menu-sup') {   // a supplement the client should not see: off or on again; what was sent stays as it is
    const k = text(b.k, 60), off = (o.nosup || []).filter((x) => x !== k);
    return put({ opts: JSON.stringify({ ...o, nosup: b.on ? off : [...off, k].slice(-20), supAt: now }) });
  }
  const draft = J(r.draft, null);
  if (!draft) return reply({ error: 'draft' }, 400);
  if (['menu-swap', 'menu-dishes', 'menu-pick', 'menu-portion'].includes(sub)) {
    if (!a || stopsOf(a).length) return reply({ error: 'stop' }, 409);
    if (r.intake_at > r.draft_at) return reply({ error: 'changed' }, 409);
    const di = b.day | 0, i = b.i | 0, day = draft.days[di], m = day && day[i];
    if (!m) return reply({ error: 'dish' }, 400);
    const { s, alt, ...was } = m;
    if (sub === 'menu-dishes') return reply({ dishes: dishesFor(a, o, draft, di, i, now).map((x) => ({ n: x.n, k: x.k, d: x.d, ...(x.t ? { t: x.t } : {}) })) });
    const before = dayKcal(day);
    if (sub === 'menu-swap') {   // a dish ↔ one of its others
      const x = alt[b.alt | 0];
      if (!x) return reply({ error: 'dish' }, 400);
      day[i] = { s, ...x, alt: alt.map((y, j) => (j === (b.alt | 0) ? was : y)) };
    } else if (sub === 'menu-pick') {
      const x = dishesFor(a, o, draft, di, i, now).find((y) => y.n === String(b.n || ''));
      if (!x) return reply({ error: 'dish' }, 400);
      day[i] = { s, ...x, alt: [was, ...alt.filter((y) => y.n !== x.n)].slice(0, ALTS) };
    } else day[i] = { s, ...portion(was, Number(b.p) || 100), alt };
    const after = dayKcal(day);
    if ((after < draft.lo && after < before) || (after > draft.hi && after > before)) return reply({ error: 'range', lo: draft.lo, hi: draft.hi }, 409);   // the day stays in the safe range
    draft.shelf = shelves(draft.days);
    return put({ draft: JSON.stringify(draft), draft_at: now, opts: JSON.stringify({ ...o, hand: true }) });
  }
  if (sub === 'menu-send') {
    if (!a || stopsOf(a).length) return reply({ error: 'stop' }, 409);
    if (r.intake_at > r.draft_at) return reply({ error: 'changed' }, 409);   // new answers after this menu: it is made again first
    if (trainer && (await unpaid(env, studio, trainer.id, now))) return reply({ error: 'fee' }, 402);
    const note = text(b.note, 400);
    const menu = sentMenu(draft, r, o, r.weeks, note, now);
    const out = await put({ menu: JSON.stringify(menu), menu_at: now, seen_at: 0, ...(o.bm ? { opts: JSON.stringify({ ...o, bm: undefined }) } : {}) });
    if (out.status === 200) await countActive(env, studio, phone, now);
    if (out.status === 200) out.data.pushed = await push().catch(() => 0);
    return out;
  }
  return reply({ error: 'not_found' }, 404);
}

/** POST menu-body { x } — a measurement typed in; { del: t } — a wrong one; { link } — take the studios' scales; {} — what there is. With a menu: it follows at once */
async function measured(env, studio, client, r, b, who, now, push) {
  const sid = studio.id, phone = client.phone, old = r ? J(r.opts, {}).wt : 0;
  if (b.x) {
    const { m, bad } = readMeasure(b.x);
    if (!m) return reply({ error: 'measure', bad: bad || 'w' }, 400);
    await saveMeasure(env, studio, phone, m, who, now);
  } else if (b.del) await dropMeasure(env, sid, phone, Number(b.del) || 0);
  else if (b.link === true) await saveBase(env, sid, phone, { ok: 1 }, who, now);   // „this is the person who was weighed in the studio“
  const link = await unsure(env, studio, phone);
  const [scale, base] = await Promise.all([bodyOf(env, studio, client), baseOf(env, studio, client, now)]);
  if (!r) return reply({ phone, base, scale, link });
  const did = b.x || b.del || (b.link && scale.length) ? await byBody(env, studio, r, scale, now, Boolean(b.link || (b.del && Number(b.del) === old))) : '';
  if (did === 'sent') await push().catch(() => 0);
  return reply({ ...detail(r, client), did, link });
}

/** when the client's menu was last sent (0: none) — rides with their hours (POST mine), so the app knows at once without a request of its own */
export async function menuAtOf(env, sid, phone) {
  const r = await env.STUDIO_DB.prepare('SELECT menu_at FROM menus WHERE studio_id = ? AND phone = ?').bind(sid, phone).first();
  return r ? r.menu_at : 0;
}

export async function forgetMenu(env, sid, phone) {
  await env.STUDIO_DB.batch(['menus', 'menu_group', 'menu_weeks', 'menu_ai', 'menu_talk', 'menu_access', 'menu_named', 'client_body', 'client_base'].map((t) => env.STUDIO_DB.prepare(`DELETE FROM ${t} WHERE studio_id = ? AND phone = ?`).bind(sid, phone)));
}
