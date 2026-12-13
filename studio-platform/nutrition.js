/**
 * Хранене за целите на клиента (студиа с settings.nutrition): храни по цветове, денят, добавки.
 *
 * Входът са само категории (цели, пол, възрастова група, режим, непоносимости, състояния) — без име, телефон или
 * имейл. Еднакви категории → един и същ отговор от кеша (KV, 30 дни), затова повечето клиенти не струват нищо.
 * Текстът, който клиентът чете на български, е от Gemini Flash (правилото на проекта за CLIENT_TEXT). След AI правилата
 * тук махат всичко, което противоречи на непоносимостите и режима; без AI — готов резервен отговор.
 * Ориентир, не медицински съвет (App Store 1.4.1): без диагнози, лечение и дози.
 */

export const NUTRI_VERSION = 3;
export const NUTRI_TTL_SEC = 30 * 24 * 3600;

/* the goals of the studio app (studio.html, the XEMS module) and which cannot go together */
export const GOALS = {
  fat: 'отслабване', tone: 'стягане и тонус', belly: 'плосък корем', cellulite: 'антицелулитен ефект', drain: 'отводняване',
  muscle: 'мускулна маса и сила', back: 'здрав гръб и стойка', massage: 'възстановяване', energy: 'енергия и по-малко стрес', antiage: 'стегната кожа и подмладяване',
};
export const GOAL_CONFLICTS = [['muscle', 'fat'], ['muscle', 'belly'], ['muscle', 'drain']];
export const DIETS = { omni: 'eats everything', vegetarian: 'vegetarian (no meat or fish; dairy and eggs ok)', vegan: 'vegan (no animal products at all)' };
export const INTOL = { lactose: 'lactose', gluten: 'gluten', nuts: 'nuts', eggs: 'eggs', fish: 'fish and seafood' };
/* the conditions that change the food (the profile's "Какво да имаме предвид") */
export const FOOD_COND = {
  diabetes: 'diabetes or insulin resistance', bp: 'high blood pressure', thyroid: 'thyroid condition', gut: 'stomach issues, reflux or bloating',
  cholesterol: 'high cholesterol', anemia: 'anemia / low iron', menopause: 'menopause', postpartum: 'gave birth within the last year',
  stress: 'stress or poor sleep', desk: 'sedentary job',
};
const AGE = ['<25', '25-34', '35-44', '45-54', '55-64', '65+'];
const FIT = ['low', 'mid', 'high'];

const pickList = (v, allowed, max) => (Array.isArray(v) ? [...new Set(v.map(String).filter((x) => allowed.includes(x)))].slice(0, max) : []);

/** the client's categories, checked; null = not enough to say anything (no goal) */
export function normalizeNutriInput(b) {
  const goals = pickList(b && b.goals, Object.keys(GOALS), 3);
  for (const [a, c] of GOAL_CONFLICTS) if (goals.includes(a) && goals.includes(c)) goals.splice(goals.indexOf(c), 1);   // never both
  if (!goals.length) return null;
  return {
    goals,
    sex: ['F', 'M'].includes(b.sex) ? b.sex : '',
    age: AGE.includes(b.age) ? b.age : '',
    fit: FIT.includes(b.fit) ? b.fit : '',
    diet: Object.keys(DIETS).includes(b.diet) ? b.diet : 'omni',
    intol: pickList(b.intol, Object.keys(INTOL), 5).sort(),
    cond: pickList(b.cond, Object.keys(FOOD_COND), 10).sort(),
  };
}
export const ageBand = (age) => (!age ? '' : age < 25 ? '<25' : age < 35 ? '25-34' : age < 45 ? '35-44' : age < 55 ? '45-54' : age < 65 ? '55-64' : '65+');

/** the cache key: the same categories, the same answer */
export async function nutriKey(input) {
  const canon = JSON.stringify([NUTRI_VERSION, input.goals, input.sex, input.age, input.fit, input.diet, input.intol, input.cond]);
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canon));
  return 'studio:nutri:' + [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, 40);
}

export function nutriPrompt(i) {
  const who = [i.sex === 'F' ? 'woman' : i.sex === 'M' ? 'man' : 'adult', i.age ? `age ${i.age}` : '',
    i.fit ? `exercise: ${{ low: 'rarely', mid: '1-2 times a week', high: 'regularly' }[i.fit]}` : ''].filter(Boolean).join(', ');
  return `You are a registered dietitian writing short, practical food guidance for a client of an EMS training studio (XBODY: 20-minute electro-muscle-stimulation sessions, usually 1-2 a week).
Client: ${who}. Goals (in order of priority): ${i.goals.map((g) => GOALS[g]).join('; ')}.
Diet: ${DIETS[i.diet]}. Intolerances / allergies: ${i.intol.length ? i.intol.map((x) => INTOL[x]).join(', ') : 'none'}.
To keep in mind: ${i.cond.length ? i.cond.map((x) => FOOD_COND[x]).join(', ') : 'nothing special'}.

Write in Bulgarian (Cyrillic), plain everyday words, foods that are easy to buy in Bulgaria. No diagnoses, no treatment, no medication advice, no doses in mg. Be concrete: name foods, not nutrients.
Return JSON only:
{
 "summary": "1-2 sentences: the one idea that matters most for these goals",
 "green": [{"name": "food", "why": "max 8 words"}],   // 8 foods to eat often
 "yellow": [{"name": "food", "why": "max 8 words"}],  // 6 foods in moderation
 "red": [{"name": "food", "why": "max 8 words"}],     // 6 foods to avoid for these goals
 "day": [{"title": "Закуска|Обяд|Вечеря|Междинно|Преди тренировка|След тренировка|Вода", "text": "max 22 words, concrete"}],  // 6-7 items
 "supplements": [{"name": "supplement", "why": "max 12 words", "caution": "when to ask a doctor first, max 12 words"}]  // 3-4 common, safe ones
}
Rules: never list a food the client cannot eat (intolerances, diet) in green or yellow. Fit every list to ALL the goals together. For the conditions, prefer what is generally advised and keep supplements conservative (a doctor first with thyroid, blood pressure, diabetes medication, pregnancy or breastfeeding).`;
}

/* ── the guard: what the client cannot eat never stays in green / yellow ── */
const STEMS = {
  lactose: ['мляко', 'млеч', 'кисело мляко', 'сирене', 'кашкавал', 'извара', 'айрян', 'кефир', 'сметана', 'моцарела', 'йогурт', 'рикота', 'скир', 'пармезан', 'масло от крав'],
  gluten: ['хляб', 'пшени', 'ръж', 'ечемик', 'паста', 'макарон', 'спагет', 'булгур', 'кус-кус', 'кускус', 'тестен', 'баница', 'бисквит', 'грис', 'пица', 'кифл', 'питка', 'спелта', 'овес', 'овесен'],
  nuts: ['ядки', 'орех', 'бадем', 'лешник', 'кашу', 'фъстък', 'шам-фъстък', 'макадамия', 'пекан', 'тахан'],
  eggs: ['яйц', 'яйчн', 'омлет'],
  fish: ['риба', 'рибн', 'сьомга', 'скумрия', 'сардин', 'тон ', 'тонът', 'пъстърва', 'скарид', 'миди', 'калмар', 'морски дарове', 'аншоа', 'херинга', 'хек', 'ципура', 'лаврак'],
};
const MEAT = ['месо', 'пилешк', 'пиле', 'пуешк', 'пуйка', 'говежд', 'свинск', 'телешк', 'агнешк', 'шунка', 'наденица', 'кренвирш', 'салам', 'бекон', 'луканка', 'кайма', 'дроб', 'черен дроб'];
const FREE = ['без лактоза', 'безлактоз', 'без глутен', 'безглутен', 'растителн', 'соево мляко', 'овесено мляко', 'бадемово мляко', 'кокосово мляко', 'оризово мляко'];

/** which of the client's limits this food breaks ('' = none) */
export function breaks(name, i) {
  const n = ' ' + String(name || '').toLowerCase() + ' ';
  const has = (list) => list.some((s) => n.includes(s));
  if (has(FREE) && !has(MEAT)) {
    // "безлактозно кисело мляко", "безглутенов хляб", "овесено мляко": only the other limits count
  } else {
    for (const k of i.intol) if (has(STEMS[k])) return k;
  }
  if (i.intol.includes('gluten') && has(['овес']) && !has(['безглутен'])) return 'gluten';
  if ((i.diet === 'vegetarian' || i.diet === 'vegan') && (has(MEAT) || has(STEMS.fish))) return i.diet;
  if (i.diet === 'vegan' && (has(STEMS.eggs) || (has(STEMS.lactose) && !has(FREE)) || has(['мед ', 'мед,', 'пчелен']))) return 'vegan';
  return '';
}
const OWN = { lactose: 'Млечни продукти с лактоза', gluten: 'Храни с глутен (хляб, паста, тестени)', nuts: 'Ядки и тахан', eggs: 'Яйца', fish: 'Риба и морски дарове' };

const s = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
const items = (v, max, keys) => (Array.isArray(v) ? v : []).map((x) => Object.fromEntries(keys.map(([k, m]) => [k, s(x && x[k], m)]))).filter((x) => x.name || x.title).slice(0, max);

/** the model's answer → the checked shape, with the guard applied; null when unusable */
export function cleanNutri(raw, i) {
  let d = raw;
  if (typeof raw === 'string') {
    const m = raw.match(/\{[\s\S]*\}/);
    try { d = JSON.parse(m ? m[0] : raw); } catch (_) { return null; }
  }
  if (!d || typeof d !== 'object') return null;
  const F = [['name', 60], ['why', 90]];
  const out = {
    summary: s(d.summary, 300),
    green: items(d.green, 10, F), yellow: items(d.yellow, 8, F), red: items(d.red, 8, F),
    day: items(d.day, 8, [['title', 30], ['text', 200]]).filter((x) => x.text),
    supplements: items(d.supplements, 5, [['name', 60], ['why', 120], ['caution', 120]]),
  };
  if (out.green.length < 3 || out.red.length < 2 || out.day.length < 3) return null;
  // the guard: a food the client cannot eat leaves green / yellow; their own "не за вас" leads the red list
  out.green = out.green.filter((x) => !breaks(x.name, i));
  out.yellow = out.yellow.filter((x) => !breaks(x.name, i));
  const own = i.intol.map((k) => ({ name: OWN[k], why: 'Не за вас — посочихте непоносимост', own: true }));
  out.red = [...own, ...out.red.filter((x) => !own.length || !i.intol.some((k) => breaks(x.name, { ...i, intol: [k], diet: 'omni' })))];
  // no doses: a "500 mg" slipped in goes
  out.supplements = out.supplements.map((x) => ({ ...x, why: x.why.replace(/\d+\s*(mg|мг|mcg|мкг|iu|ме|г)\b/gi, '').trim() }));
  return out;
}

/** without AI (it failed or the budget is spent): a calm, safe answer for the first goal */
export function fallbackNutri(i) {
  const g = i.goals[0];
  const muscle = g === 'muscle';
  const base = {
    summary: muscle ? 'Мускулите растат от достатъчно храна и протеин във всяко хранене, не само от тренировката.'
      : g === 'drain' || g === 'cellulite' ? 'По-малко сол и готови храни, повече вода и зеленчуци — тялото задържа по-малко вода.'
      : 'Редовни хранения с протеин и зеленчуци, по-малко захар и тестени — това прави разликата.',
    green: [['Зеленчуци и салати', 'Обем и фибри с малко калории'], ['Пилешко или пуешко месо', 'Лесен постен протеин'], ['Риба (скумрия, сьомга)', 'Протеин и полезни мазнини'],
      ['Яйца', 'Протеин за закуска'], ['Кисело мляко', 'Протеин и полезни бактерии'], ['Боб, леща, нахут', 'Протеин и фибри'], ['Плодове', 'Сладко с фибри'], ['Вода', 'Основата на всичко']],
    yellow: [['Пълнозърнест хляб', 'Порцията има значение'], ['Ориз и картофи', 'Малка порция към протеин'], ['Ядки', 'Шепа на ден'], ['Сирене и кашкавал', 'Повече сол и мазнини'],
      ['Зехтин', 'Полезен, но калоричен'], ['Мед и сушени плодове', 'Много захар в малко']],
    red: [['Захар и сладкиши', muscle ? 'Празни калории' : 'Пречат на отслабването'], ['Газирани и сокове', 'Течна захар'], ['Тестени закуски', 'Бели брашна и мазнина'],
      ['Колбаси', 'Много сол'], ['Пържени храни', 'Много мазнини'], ['Алкохол', 'Бави възстановяването']],
    day: [['Закуска', 'Протеин още сутринта: яйца, кисело мляко или извара, с плод или зеленчук.'],
      ['Обяд', 'Половин чиния зеленчуци, четвърт протеин (месо, риба, бобови), четвърт ориз, картофи или хляб.'],
      ['Междинно', 'Кисело мляко, плод или шепа ядки — за да не стигате до вечерята гладни.'],
      ['Вечеря', 'По-леко: протеин и зеленчуци, 2–3 часа преди сън.'],
      ['Преди тренировка', 'Леко хапване 1–2 часа преди — не на гладно и не на пълен стомах.'],
      ['След тренировка', 'До час след нея — хранене с протеин: яйца, извара, риба или пилешко.'],
      ['Вода', 'Около 30 мл на кг тегло на ден, повече в деня на тренировка.']],
    supplements: [['Витамин D', 'Често е нисък през зимата', 'С лекар при хронично заболяване'], ['Магнезий', 'Мускули, сън и по-малко крампи', 'С лекар при бъбречен проблем'],
      ['Омега-3', 'Ако ядете риба по-рядко от 2 пъти седмично', 'С лекар при лекарства за кръвта'],
      [muscle ? 'Суроватъчен протеин' : 'Протеин на прах', 'Когато не стигате протеина с храна', 'Изберете без лактоза при непоносимост']],
  };
  const raw = {
    summary: base.summary,
    green: base.green.map(([name, why]) => ({ name, why })), yellow: base.yellow.map(([name, why]) => ({ name, why })), red: base.red.map(([name, why]) => ({ name, why })),
    day: base.day.map(([title, text]) => ({ title, text })), supplements: base.supplements.map(([name, why, caution]) => ({ name, why, caution })),
  };
  return { ...cleanNutri(raw, i), fallback: true };
}

/** the answer for these categories: the cache, else the model (ai: prompt → text), else the fallback */
export async function nutritionFor(env, input, ai) {
  const key = await nutriKey(input);
  const kv = env.page_content;
  if (kv) {
    const hit = await kv.get(key).catch(() => null);
    if (hit) { try { return { ...JSON.parse(hit), cached: true }; } catch (_) { /* a broken entry: made again */ } }
  }
  let out = null;
  if (ai) {
    try { out = cleanNutri(await ai(nutriPrompt(input)), input); } catch (e) { console.warn('[studio] nutrition ai failed:', e && e.message); }
  }
  if (!out) return fallbackNutri(input);   // not kept: the next client tries the model again
  out.at = Date.now();
  if (kv) await kv.put(key, JSON.stringify(out), { expirationTtl: NUTRI_TTL_SEC }).catch(() => {});
  return out;
}
