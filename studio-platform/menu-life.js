/**
 * „Анализ“ и „Съвети“ на „Моето меню“: същите сметки и ръководство за храните като в Nutriin (без AI), само че кратко.
 * Смятат се веднъж за всяко ново меню и за всеки нов въпросник и се пазят на телефона.
 * Текстовете на ръководството са на Nutriin (food-guide.js); тук се изчистват за човека пред екрана: „Вие“, без
 * „свободно хранене“ (това меню няма такова) и без храни, които той не яде.
 */
import { buildNutritionPlan } from '../nutrition-engine/index.js';
import { buildFoodGuide } from '../nutrition-engine/food-guide.js';
import { waterNeedLiters } from '../analysis-deterministic.js';
import { condsOf, medsOf, mindOf, moveOf, supsOf, scoreOf, labRows } from './menu-habits.js';
import { calculateBMR, calculateActivityTDEE } from '../energy.js';

const LIFE = 2;   // друга версия: телефоните го вземат наново
export const lifeKey = (r) => `${LIFE}.${r.intake_at || 0}.${r.menu_at || 0}.${(/"supAt":(\d+)/.exec(r.opts || '') || [0, 0])[1]}`;

/* какво прави менюто за всяко състояние — по правилата и източниците в nutrition-engine/knowledge.js */
const CARE = {
  diabetes: ['drop', 'Кръвна захар', 'Въглехидратите са равномерно през деня, без добавена захар.'],
  bp: ['heart', 'Кръвно налягане', 'По-малко сол, повече зеленчуци и плодове.'],
  cholesterol: ['heart', 'Холестерол', 'По-малко наситени мазнини, повече овес и бобови.'],
  thyroid: ['pill', 'Щитовидна жлеза', 'Специална диета не е нужна. Соя и кафе — 4 часа след лекарството.'],
  reflux: ['moon', 'Рефлукс', 'Лека вечеря, 2–3 часа преди лягане.'],
  ibs: ['plate', 'Раздразнено черво', 'Без храни, които подуват. После се връщат една по една.'],
  celiac: ['shield', 'Целиакия', 'Без глутен във всички ястия.'],
  liver: ['shield', 'Черен дроб', 'Без добавена захар, сладки напитки и алкохол.'],
  gout: ['shield', 'Подагра', 'Без карантии, сардини и морски дарове. Без алкохол.'],
  anemia: ['bolt', 'Желязо', 'Храни с желязо заедно с витамин C. Чай и кафе — отделно.'],
  pcos: ['plate', 'СПКЯ', 'Повече пълнозърнести, по-малко бели храни.'],
  menopause: ['lift', 'Менопауза', 'Калций и белтъчини за костите и мускулите.'],
};
const SHOW = { fiber: 'Фибри', fe: 'Желязо', ca: 'Калций', mg: 'Магнезий', k: 'Калий', b12: 'Витамин B12', o3: 'Омега-3' };

/** какво се е променило от началото: кантарът и седмичните прегледи */
function progOf(weeks, scale) {
  const r1 = (x) => Math.round(x * 10) / 10, out = [], w = scale.filter((x) => x.w), f = scale.filter((x) => x.fat), v = weeks.filter((x) => x.waist), e = weeks.filter((x) => x.energy), h = weeks.filter((x) => x.hunger);
  const diff = (k, l, g) => { if (l.length > 1) out.push({ k, d: r1(g(l[l.length - 1]) - g(l[0])) }); };
  diff('w', w, (x) => x.w); diff('fat', f, (x) => x.fat); diff('waist', v, (x) => x.waist);
  if (e.length) out.push({ k: 'energy', v: e[e.length - 1].energy, ...(e.length > 1 ? { was: e[0].energy } : {}) });
  if (h.length) out.push({ k: 'hunger', v: h[h.length - 1].hunger, ...(h.length > 1 ? { was: h[0].hunger } : {}) });
  return weeks.length ? out : [];
}

/** @param {any} own отговорите @param {any} d същите за двигателя (menuUserData) @param {{ kcal: number, opts?: any, hasMenu: boolean, weeks?: any[], scale?: any[], now?: number }} o */
export function lifeOf(own, d, { kcal, opts = {}, hasMenu, weeks = [], scale = [], now = Date.now() }) {
  const a = { ...own, cond: condsOf(own, now) };
  const w = Number(d.weight), m2 = (a.h / 100) ** 2, { tdee } = calculateActivityTDEE(calculateBMR(d), d);
  const plan = buildNutritionPlan(d, { kcal, seed: String(opts.seed || 1), freeDayNumber: null, previousWeek: opts.prev || [], dishPreference: opts.pref || {} });
  const r1 = (x) => Math.round(x * 10) / 10, gap = tdee - kcal;
  const mp = /** @type {any} */ (plan.metabolicPlan || {}), q = [...((mp.quality || {}).items || []).filter((x) => x.code === 'fiber'), ...((mp.micro || {}).items || [])];
  const no = new Set(a.intol), vegan = a.diet === 'vegan', gluten = no.has('gluten') || a.cond.includes('celiac');
  const g = buildFoodGuide({ ...plan, policy: { ...plan.policy, allowsFreeMeal: false } }, d, { blockedTerms: d._engineBlockedTerms || [] });
  const fix = (t) => (t == null ? t : String(t).replace('не ги приемаш', 'по Ваш избор').replace('по твой избор', 'по Ваш избор')
    .replace(/сандвич с пълнозърнест хляб или кисело мляко вместо тестено/, gluten ? 'цял плод вместо тестено' : vegan || no.has('lactose') ? 'сандвич с пълнозърнест хляб вместо тестено' : '$&')
    .replace(/\(кутия с белтък, зеленчуци и зърнени\)/, `(кутия с ${a.diet === 'omni' ? 'месо или бобови' : 'бобови'}, зеленчуци и зърнени)`)
    .replace(/спазен план планът се коригира/, 'спазено меню то се коригира').replace(/плана?(?=[ ,.—]|$)/g, (x) => (x === 'плана' ? 'менюто' : x))
    .replace('ясен източник на белтък', a.diet === 'omni' ? 'месо, риба или бобови' : 'бобови').replace('салата и белтък', a.diet === 'omni' ? 'салата и месо или риба' : 'салата и бобови'));
  const whole = (t) => String(t || '').replace(/(\d+),5 порции/, (_, n) => `${n}–${Number(n) + 1} порции`);
  const clean = (l, keys) => l.map((x) => (typeof x === 'string' ? fix(x) : Object.fromEntries(keys.map((k) => [k, fix(x[k])]))));
  /* общите съвети, които при това състояние биха навредили или си противоречат с менюто */
  const has = (c) => a.cond.includes(c), ibs = has('ibs'), reflux = has('reflux'), sweet = !has('diabetes') && !has('liver');
  const moderate = g.moderate.map((x) => (/^Мазнини/.test(x.food) && no.has('nuts') ? { ...x, food: 'Мазнини', example: '1 порция = 1 ч.л. зехтин или ⅓ авокадо' }   // без бадеми в примера
    : /^Зърнени/.test(x.food) ? { ...x, amount: 'по грамажа в менюто', example: ibs ? '1 порция = 3–4 с.л. сварен ориз или елда, или 1 малък картоф' : x.example }
    : x.food === 'Плодове' && (ibs || reflux) ? { ...x, example: ibs ? '1 порция = 1 портокал, 1 киви или 1 чаша ягоди' : '1 порция = 1 средна ябълка, 1 круша или 1 малък банан' }
    : x.food === 'Плодове' && g.occasional.some((y) => /Банан/.test(y.food)) ? { ...x, example: '1 порция = 1 средна ябълка, 1 портокал или 1 чаша горски плодове' }
    : /^Мляко/.test(x.food) && ibs ? { ...x, example: '1 порция = 200 г кисело мляко без лактоза' } : x));
  const rare = g.occasional.filter((x) => !(reflux && /шоколад|газиран|Пържени/i.test(x.food)) && !(ibs && /хляб/i.test(x.food)) && !(!sweet && /Десерт|Сладолед|Сладка/.test(x.food)) && !(has('gout') && /Колбаси/.test(x.food)))
    .map((x) => (/баница/.test(x.food) && (vegan || no.has('lactose') || no.has('eggs')) ? { ...x, food: 'Бял хляб или кифла' } : gluten && /^Десерт/.test(x.food) ? { ...x, food: 'Десерт без глутен' } : x))
    .map((x) => (no.has('lactose') && !vegan ? { ...x, when: String(x.when || '').replace(/кисело мляко(?! без)/, 'кисело мляко без лактоза'), food: x.food.replace('сирене', 'сирене без лактоза'), portion: String(x.portion || '').replace('сирене', 'сирене без лактоза') } : x));
  const swaps = g.swaps.filter((x) => !(ibs && /^(Бял хляб|Колбас)/.test(x.from) && /ръжен|хумус/.test(x.to)) && !(reflux && (/шоколад/.test(x.to) || /кафе|Десерт/.test(x.from)))).map((x) => ({ from: x.from,
    to: reflux && /лимон и мента/.test(x.to) ? 'негазирана вода с краставица' : ibs && /нахут/.test(x.to) ? 'оризови галети' : reflux && /чесън/.test(x.to) ? 'кисело мляко с копър' : ibs && /чесън|хумус/.test(x.to) ? 'зехтин с копър и магданоз'
      : no.has('lactose') && /яйце или сирене/.test(x.to) ? 'яйце' : x.to }));
  const free = g.free.filter((x) => !(ibs && /гъби|зеле$/.test(x))).map((x) => (ibs && /карфиол/.test(x) ? 'броколи' : /подправки и овкусители/.test(x) ? (reflux ? 'магданоз, копър, босилек' : `подправки, ${ibs ? '' : 'чесън, '}лимон, оцет`) : reflux && /кафе/.test(x) ? 'вода и билков чай' : x))
    .filter((x) => !(reflux && /домати/.test(x)));
  const when = g.situations.filter((x) => x.title !== 'Когато теглото стои' || a.goal === 'loss').map((x) => ({ title: x.title, text: fix(x.text)
    .replace('хлябът — една филия или без него', gluten ? 'попитайте за глутен и за обща готварска повърхност' : ibs ? 'без лук и чесън, ако може' : '$&')
    .replace('Сладкото — малка порция или плод.', sweet && !gluten ? '$&' : 'За сладко — плод.') }));
  const LABEL = { 'Инсулинова резистентност': 'заради кръвната захар', 'Синдром на раздразненото черво': 'заради раздразненото черво', 'Гастроезофагеален рефлукс': 'заради рефлукса', 'цьолиакия': 'заради целиакията', 'Цьолиакия': 'заради целиакията', 'Дислипидемия': 'заради холестерола', 'Подагра': 'заради подаграта', 'Неалкохолна мастна чернодробна болест (MASLD)': 'заради черния дроб' };
  const source = (t) => { let x = fix(t); if (has('gout')) x = x.replace('червено месо 2 пъти седмично, ', '').replace('сьомга, скумрия, сардини', 'сьомга, чия, ленено семе, орехи'.replace(no.has('nuts') ? ', орехи' : '', '')); return ibs ? x.replace('леща, нахут, боб, ', '') : x; };
  const never = g.strict.filter((x, i, l) => !(x.food === 'глутен' && l.some((y) => /^глутен \(/.test(y.food)))).map((x) => ({ food: x.food.replace('храни с високо FODMAP (лук, чесън, пшеница, повечето бобови)', 'лук, чесън, пшеница, повечето бобови'), reason: LABEL[x.reason] || x.reason }));
  return {
    w, bmi: r1(w / m2), lo: Math.ceil(18.5 * m2), hi: Math.floor(24.9 * m2), need: Math.round(tdee / 10) * 10, kcal,
    water: waterNeedLiters(plan.profile),
    ...(a.goal === 'loss' && a.tw && a.tw < w && gap >= 100 ? { go: { w: a.tw, m: Math.max(1, Math.round(((w - a.tw) * 7700) / gap / 30.4)) } } : {}),   // 7700 kcal в килограм мазнини
    ...(hasMenu ? { q: q.filter((x) => SHOW[x.code] && x.target).map((x) => ({ c: x.code, n: SHOW[x.code], p: Math.round((100 * x.value) / x.target), ...(x.advice ? { t: source(x.advice) } : {}) })) } : {}),
    ...(a.sleep ? { score: scoreOf(plan.profile, { tdee, Final_Calories: kcal }) } : {}),
    ...(hasMenu ? { sup: supsOf(a, d, { off: opts.nosup || [], now }) } : {}), ...(a.meds ? { meds: 1 } : {}),
    mind: mindOf(a, plan.profile), move: moveOf(a, d), ...(a.labs ? { labs: labRows(a, now) } : {}), prog: progOf(weeks, scale),
    care: [...a.cond.filter((c) => CARE[c]).map((c) => CARE[c]), ...medsOf(a)],
    guide: { free: clean(free), moderate: clean(moderate.map((x) => ({ ...x, amount: whole(x.amount) })), ['food', 'amount', 'example']), rare: clean(rare, ['food', 'portion', 'frequency', 'when']),
      no: clean(never, ['food', 'reason']), swaps: clean(swaps, ['from', 'to']), when },
  };
}
