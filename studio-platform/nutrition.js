/**
 * Хранене за целите на клиента (студиа с settings.nutrition): храни по цветове, денят, добавки.
 *
 * Входът са само категории (цели, пол, възрастова група, режим, непоносимости, състояния) — без име, телефон или
 * имейл. Еднакви категории → един и същ отговор от кеша (KV, 30 дни), затова повечето клиенти не струват нищо.
 * Текстът, който клиентът чете на български, е от Gemini Flash (правилото на проекта за CLIENT_TEXT). След AI правилата
 * тук махат всичко, което противоречи на непоносимостите и режима; без AI — готов резервен отговор.
 * Ориентир, не медицински съвет (App Store 1.4.1): без диагнози, лечение и дози.
 */

export const NUTRI_VERSION = 13;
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
/* which answer applies to whom (owner, 2026-12) — the same table as APPLIES in studio.html (scripts/test-studio-platform.mjs
   checks they match). The server has the sex and the age band, not the BMI: it drops what cannot be true for the person. */
export const APPLIES = {
  cellulite: { sex: 'F' },
  menopause: { sex: 'F', age: [38, 120] },
  pregnancy: { sex: 'F', age: [14, 52] },
  postpartum: { sex: 'F', age: [16, 52] },
  fat: { bmi: [18.5, 99] },
  belly: { bmi: [18.5, 99] },
  lactose: { diet: ['omni', 'vegetarian'] },
  eggs: { diet: ['omni', 'vegetarian'] },
  fish: { diet: ['omni'] },
};
const BAND = { '<25': [0, 24], '25-34': [25, 34], '35-44': [35, 44], '45-54': [45, 54], '55-64': [55, 64], '65+': [65, 120] };
export function appliesTo(id, who) {
  const r = APPLIES[id];
  if (!r) return true;
  if (r.sex && who.sex !== r.sex) return false;
  const b = BAND[who.age];
  if (r.age && b && (b[1] < r.age[0] || b[0] > r.age[1])) return false;
  if (r.diet && !r.diet.includes(who.diet || 'omni')) return false;
  return true;
}
const FIT = ['low', 'mid', 'high'];

const pickList = (v, allowed, max) => (Array.isArray(v) ? [...new Set(v.map(String).filter((x) => allowed.includes(x)))].slice(0, max) : []);

/** the client's categories, checked; null = not enough to say anything (no goal) */
export function normalizeNutriInput(b) {
  const goals = pickList(b && b.goals, Object.keys(GOALS), 3);
  for (const [a, c] of GOAL_CONFLICTS) if (goals.includes(a) && goals.includes(c)) goals.splice(goals.indexOf(c), 1);   // never both
  const who = {
    sex: ['F', 'M'].includes(b.sex) ? b.sex : '',
    age: AGE.includes(b.age) ? b.age : '',
    diet: Object.keys(DIETS).includes(b.diet) ? b.diet : 'omni',
  };
  const fits = (id) => appliesTo(id, who);   // a man's "cellulite", a vegan's "eggs": never kept, never sent to the AI
  const kept = goals.filter(fits);
  if (!kept.length) return null;
  return {
    goals: kept,
    sex: who.sex,
    age: who.age,
    fit: FIT.includes(b.fit) ? b.fit : '',
    diet: who.diet,
    intol: pickList(b.intol, Object.keys(INTOL), 5).filter(fits).sort(),
    cond: pickList(b.cond, Object.keys(FOOD_COND), 10).filter(fits).sort(),
    body: normalizeBody(b.body),
  };
}
/* the body: the studio's scale (from the trainer's tablet) or the profile — only bands and rounded targets */
function normalizeBody(x) {
  if (!x || typeof x !== 'object') return null;
  const one = (v, ok) => (ok.includes(v) ? v : '');
  const kcal = Math.round(Number(x.kcal) / 100) * 100, protein = Math.round(Number(x.protein) / 10) * 10;
  const body = {
    src: x.src === 'scale' ? 'scale' : 'profile',
    fat: one(x.fat, ['low', 'ok', 'high']), visc: one(x.visc, ['high']), water: one(x.water, ['low']), trend: one(x.trend, ['down', 'up', 'flat']),
    kcal: kcal >= 1200 && kcal <= 4500 ? kcal : 0,
    protein: protein >= 40 && protein <= 260 ? protein : 0,
  };
  // the client's phone (Apple Health / Health Connect): kept only when said — an empty key would change every cached answer's key
  const move = one(x.move, ['low', 'mid', 'high']), sleep = one(x.sleep, ['short']);
  if (move) body.move = move;
  if (sleep) body.sleep = sleep;
  if (body.src === 'profile') { body.fat = ''; body.visc = ''; body.water = ''; body.trend = ''; }   // only the scale measures these
  return body.kcal || body.fat || body.visc || body.water || body.trend || body.move || body.sleep ? body : null;
}
export const ageBand = (age) => (!age ? '' : age < 25 ? '<25' : age < 35 ? '25-34' : age < 45 ? '35-44' : age < 55 ? '45-54' : age < 65 ? '55-64' : '65+');

/** the cache key: the same categories, the same answer */
export async function nutriKey(input) {
  const canon = JSON.stringify([NUTRI_VERSION, input.goals, input.sex, input.age, input.fit, input.diet, input.intol, input.cond, input.body || null]);
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canon));
  return 'studio:nutri:' + [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, 40);
}

function bodyLines(i) {
  const b = i.body;
  if (!b) return '';
  const out = [];
  if (b.src === 'scale') {
    const m = [b.fat && `body fat ${{ low: 'below', ok: 'within', high: 'above' }[b.fat]} the healthy range`, b.visc && 'visceral fat high',
      b.water && 'body water low', b.trend && `weight ${{ down: 'going down', up: 'going up', flat: 'stable' }[b.trend]} over the last weeks`].filter(Boolean);
    if (m.length) out.push(`Measured on the studio's body-composition scale: ${m.join('; ')}. Let this shape the choices (e.g. visceral fat → fewer sugars and refined carbs, more fibre; low body water → water and watery foods; fat below range → no restriction).`);
  }
  if (b.move) out.push(`Measured by the client's phone (Apple Health / Health Connect): ${{ low: 'under 5,000 steps a day on average (a sedentary day — suggest easy ways to move more, e.g. walking)', mid: '5,000–10,000 steps a day on average', high: 'over 10,000 steps a day on average (an active day — enough carbohydrate and protein, no harsh cuts)' }[b.move]}.`);
  if (b.kcal) out.push(`Daily target (computed from ${b.src === 'scale' ? 'the scale' : 'height, weight, age and activity'}): about ${b.kcal} kcal${b.protein ? ` and ${b.protein} g protein` : ''}. The amounts in "day" must add up to roughly this.`);
  return out.length ? out.join('\n') + '\n' : '';
}

export function nutriPrompt(i) {
  const who = [i.sex === 'F' ? 'woman' : i.sex === 'M' ? 'man' : 'adult', i.age ? `age ${i.age}` : '',
    i.fit ? `exercise: ${{ low: 'rarely', mid: '1-2 times a week', high: 'regularly' }[i.fit]}` : ''].filter(Boolean).join(', ');
  return `You are a registered dietitian writing short, practical food guidance for a client of an EMS training studio (XBODY: 20-minute electro-muscle-stimulation sessions, usually 1-2 a week).
Client: ${who}. Goals (in order of priority): ${i.goals.map((g) => GOALS[g]).join('; ')}.
Diet: ${DIETS[i.diet]}. Intolerances / allergies: ${i.intol.length ? i.intol.map((x) => INTOL[x]).join(', ') : 'none'}.${i.intol.includes('lactose') ? ' It may be an allergy to the milk protein: no dairy at all, not even lactose-free products; plant alternatives instead.' : ''}
To keep in mind: ${i.cond.length ? i.cond.map((x) => FOOD_COND[x]).join(', ') : 'nothing special'}.
${bodyLines(i)}
Write in Bulgarian (Cyrillic) like a good coach talks: short, warm, exact everyday words; no filler, no "важно е да", no exclamation marks.
Every reason is a plain, true food fact a dietitian would sign (fibre fills you up, salt holds water, protein keeps muscle).
No promises or results («ще стопи мазнините», «ще изглади целулита»), no vague scare words («химия», «токсини», «детокс», «вредни»
without saying why), no claims about stress, hormones or organs that food alone does not do.
"why" and "caution": lowercase, no full stop at the end. A caution only when it concerns this client (no lactose warning for someone without
an intolerance, no pregnancy note for a man). No doses or dose changes.
Address the client formally, always: «Вие», plural imperatives («Яжте», «Комбинирайте», «Пийте») — never «ти» or singular imperatives («Яж», «Комбинирай»). Standard Bulgarian spelling (броколи, not брокколи). Foods that are easy to buy in Bulgaria. No diagnoses, no treatment, no medication advice, no doses. Name foods, not nutrients.
Return JSON only:
{
 "summary": "ONE sentence, max 14 words: the one thing that matters most for these goals",
 "green": [{"name": "food, 1-3 words", "why": "max 5 words"}],   // 8 foods to eat often
 "yellow": [{"name": "food, 1-3 words", "why": "max 5 words"}],  // 6 foods in moderation
 "red": [{"name": "food, 1-3 words", "why": "max 5 words"}],     // 6 foods to avoid for these goals
 "day": [{"title": "Закуска|Междинно|Обяд|Преди тренировка|След тренировка|Вечеря|Вода", "text": "max 12 words, concrete foods and amounts"}],  // 6-7 items, in the order of the day
 "supplements": [{"name": "supplement, 1-3 words", "why": "max 5 words", "caution": "max 8 words"}]  // 3-4 common, safe ones
}
Rules: never list a food the client cannot eat (intolerances, diet) in green or yellow. Fit every list to ALL the goals together. For the conditions, prefer what is generally advised and keep supplements conservative (a doctor first with thyroid, blood pressure, diabetes medication, pregnancy or breastfeeding).`;
}

/* ── the guard: what the client cannot eat never stays in green / yellow ── */
const STEMS = {
  lactose: ['мляко', 'млеч', 'кисело мляко', 'сирене', 'кашкавал', 'извара', 'айрян', 'кефир', 'сметана', 'моцарела', 'йогурт', 'рикота', 'скир', 'пармезан', 'масло от крав'],
  gluten: ['хляб', 'пшени', 'ръж', 'ечемик', 'паста', 'макарон', 'спагет', 'булгур', 'кус-кус', 'кускус', 'тестен', 'баница', 'бисквит', 'грис', 'пица', 'кифл', 'питка', 'спелта', 'овес', 'овесен',
    'сандвич', 'тост', 'филия', 'филии', 'кроасан', 'гевре', 'бургер', 'тортила', 'лаваш', 'палачинк', 'мюсли', 'гранола', 'сухар', 'кекс', 'торта', 'франзел', 'багет', 'соев сос'],
  nuts: ['ядки', 'орех', 'бадем', 'лешник', 'кашу', 'фъстък', 'шам-фъстък', 'макадамия', 'пекан', 'тахан'],
  eggs: ['яйц', 'яйчн', 'омлет'],
  fish: ['риба', 'рибн', 'сьомга', 'скумрия', 'сардин', 'тон ', 'тонът', 'пъстърва', 'скарид', 'миди', 'калмар', 'морски дарове', 'аншоа', 'херинга', 'хек', 'ципура', 'лаврак'],
};
const MEAT = ['месо', 'пилешк', 'пиле', 'пуешк', 'пуйка', 'говежд', 'свинск', 'телешк', 'агнешк', 'шунка', 'наденица', 'кренвирш', 'салам', 'бекон', 'луканка', 'кайма', 'дроб', 'черен дроб'];
// a plant "milk" is not milk; gluten-free is safe for gluten. "Lactose-free" dairy is still milk: the answer is
// "intolerance OR allergy", and with an allergy to the milk protein it is not safe — nor is it ever vegan
const PLANT = ['растителн', 'соево', 'соев ', 'соеви', 'овесено мляко', 'бадемово мляко', 'кокосово', 'оризово мляко'];
const GLUTEN_FREE = ['без глутен', 'безглутен'];

/** which of the client's limits this food breaks ('' = none) */
export function breaks(name, i) {
  // a sentence is read part by part: «соево мляко и бадеми» — the soy milk is fine, the almonds are not
  const parts = String(name || '').toLowerCase().replace(/овесени ядки/g, 'овесени зърна').split(/,|;|\s(?:и|или|с|със|без да)\s/);
  if (parts.length > 1) { for (const p of parts) { const b = breaks1(p, i); if (b) return b; } return ''; }
  return breaks1(parts[0], i);
}
function breaks1(name, i) {
  const n = ' ' + String(name || '').toLowerCase() + ' ';
  const has = (list) => list.some((s) => n.includes(s));
  const plant = has(PLANT) && !has(['безлактоз', 'без лактоза']);
  for (const k of i.intol) {   // each limit on its own: "безглутенов хляб с яйца" still breaks the eggs
    if (!has(STEMS[k])) continue;
    if (k === 'lactose' && plant) continue;   // "соево мляко", "кокосово кисело мляко"
    if (k === 'gluten' && has(GLUTEN_FREE)) continue;
    return k;
  }
  if (i.intol.includes('gluten') && has(['овес']) && !has(GLUTEN_FREE)) return 'gluten';
  if ((i.diet === 'vegetarian' || i.diet === 'vegan') && (has(MEAT) || has(STEMS.fish))) return i.diet;
  if (i.diet === 'vegan' && (has(STEMS.eggs) || (has(STEMS.lactose) && !plant) || has(['мед ', 'мед,', 'пчелен']))) return 'vegan';
  return '';
}
/* the day, safe for this person: the protein choices that break nothing (diet, intolerances) — used when the model's line
   names something the client cannot eat, and for the answer without AI */
const PICK = {   // with the amounts: a line of the day says how much, not only what
  breakfast: ['2–3 яйца', '200 г кисело мляко', '150 г тофу', '80 г хумус'],
  snack: ['плод', '150 г кисело мляко', '30 г ядки', 'моркови с 50 г хумус'],
  pre: ['банан', '150 г кисело мляко', 'ябълка', '2 оризови вафли'],
  post: ['200 г извара', '150 г риба', '150 г пилешко', '3 яйца', '150 г тофу', '200 г варени бобови храни'],
  main: ['150 г пилешко', '150 г риба', '150 г тофу', '200 г варени бобови храни'],
};
const pickFor = (slot, i, n) => PICK[slot].filter((x) => !breaks(x, i)).slice(0, n);
const orList = (l) => {   // the same amount is said once: «150 г пилешко или риба»
  const amt = (x) => (/^\d[\d–,]* г /.exec(x) || [''])[0];
  if (l.length > 1 && amt(l[0]) && l.every((x) => amt(x) === amt(l[0]))) l = [l[0], ...l.slice(1).map((x) => x.slice(amt(x).length))];
  return l.length > 1 ? l.slice(0, -1).join(', ') + ' или ' + l[l.length - 1] : l[0] || '';
};
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
/** @type {{ re: RegExp, text: (i: any) => string }[]} */
const SAFE_DAY = [
  { re: /закуск/i, text: (i) => cap(orList(pickFor('breakfast', i, 2))) + ', с плод или зеленчук.' },
  { re: /междин|снак/i, text: (i) => cap(orList(pickFor('snack', i, 3))) + '.' },
  { re: /обяд/i, text: (i) => 'Зеленчуци за половин чиния, ' + orList(pickFor('main', i, 2)) + ', 100 г варен ориз или 200 г картофи.' },
  { re: /преди/i, text: (i) => 'Леко хапване 1–2 часа преди: ' + orList(pickFor('pre', i, 2)) + '.' },
  { re: /след/i, text: (i) => 'Протеин до час след нея: ' + orList(pickFor('post', i, 3)) + '.' },
  { re: /вечер/i, text: (i) => cap(orList(pickFor('main', i, 2))) + ' със зеленчуци, 2–3 часа преди сън.' },
  { re: /вода/i, text: () => 'Около 33 мл на кг, повече в деня на тренировка.' },
];
function safeDayText(title, i) { const r = SAFE_DAY.find((x) => x.re.test(title)); return r ? r.text(i) : ''; }
/* the supplements, said for this person: no fish oil for a vegetarian, no whey for a vegan or with lactose */
function fitSupplement(x, i) {
  const plant = i.diet === 'vegetarian' || i.diet === 'vegan';
  if ((plant || i.intol.includes('fish')) && /омега|рибен/i.test(x.name)) return { name: 'Омега-3 от водорасли', why: 'без риба', caution: x.caution };
  if ((i.diet === 'vegan' || i.intol.includes('lactose')) && /суроват|протеин на прах|whey/i.test(x.name)) return { name: 'Растителен протеин', why: x.why, caution: 'грах, ориз или соя' };
  if (breaks(x.name, i)) return null;
  return x;
}
const OWN = { lactose: 'Мляко и млечни', gluten: 'Хляб и паста с глутен', nuts: 'Ядки и тахан', eggs: 'Яйца', fish: 'Риба и морски дарове' };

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
  const own = i.intol.map((k) => ({ name: OWN[k], why: 'непоносимост или алергия', own: true }));
  out.red = [...own, ...out.red.filter((x) => !own.length || !i.intol.some((k) => breaks(x.name, { ...i, intol: [k], diet: 'omni' })))];
  // the day and the supplements too: a line that names what the client cannot eat is said again safely (or goes)
  out.day = out.day.map((x) => (breaks(x.text, i) ? { ...x, text: safeDayText(x.title, i) } : x)).filter((x) => x.text);
  out.supplements = out.supplements.map((x) => fitSupplement(x, i)).filter(Boolean);
  // the polite form and the spelling, whatever the model wrote
  const low = (t) => String(t || '').replace(/^([А-ЯA-Z])(?=[а-яa-z])/, (c) => c.toLowerCase()).replace(/\.\s*$/, '');   // a reason is a phrase
  const fix = (t) => String(t || '').replace(/(\d)\.(\d+)(?=\s*(л|литра|литър|кг|г|мл|%)(?![а-я]))/g, '$1,$2').replace(/(\d) (литра|литър)(?![а-я])/g, '$1 л').replace(/([бБ])рокколи/g, '$1роколи').replace(/(^|[.!?]\s+)(Яж|Пий|Комбинирай|Избирай|Добавяй|Ограничи|Избягвай|Включи|Хапни|Опитай)(?=[\s,])/g, '$1$2те');
  out.summary = fix(out.summary);
  for (const k of ['green', 'yellow', 'red']) out[k] = out[k].map((x) => ({ ...x, name: fix(x.name), why: low(fix(x.why)) }));
  out.day = out.day.map((x) => ({ ...x, text: cap(fix(x.text).replace(/\.\s*$/, '')) }));   // a day line is a phrase, like the rest, from a capital
  if (out.summary && !/[.!?]$/.test(out.summary)) out.summary += '.';   // the lead is a sentence
  out.supplements = out.supplements.map((x) => ({ ...x, why: low(fix(x.why)), caution: low(fix(x.caution)) }));
  // no doses: a "500 mg" slipped in goes
  out.supplements = out.supplements.map((x) => ({ ...x, why: x.why.replace(/\d+\s*(mg|мг|mcg|мкг|iu|ме|г)(?![a-zа-я])/gi, '').trim() }));
  return out;
}

/** without AI (it failed or the budget is spent): a calm, safe answer for the first goal */
export function fallbackNutri(i) {
  const g = i.goals[0];
  const muscle = g === 'muscle';
  const base = {
    summary: muscle ? 'Протеин във всяко хранене и без пропуснати хранения.'
      : g === 'drain' || g === 'cellulite' ? 'По-малко сол, повече вода и зеленчуци.'
      : 'Протеин и зеленчуци всеки път, по-малко захар и тестени.',
    green: [['Зеленчуци', 'обем с малко калории'], ['Пилешко и пуешко', 'постен протеин'], ['Скумрия, сьомга', 'протеин и омега-3'],
      ['Яйца', 'протеин за закуска'], ['Кисело мляко', 'протеин и пробиотик'], ['Боб, леща, нахут', 'протеин и фибри'], ['Плодове', 'сладко с фибри'], ['Вода', 'основата']],
    yellow: [['Пълнозърнест хляб', 'малка порция'], ['Ориз, картофи', 'към протеин'], ['Ядки', 'шепа на ден'], ['Сирене, кашкавал', 'сол и мазнини'],
      ['Зехтин', 'полезен, но калоричен'], ['Мед, сушени плодове', 'много захар']],
    red: [['Захар, сладкиши', 'празни калории'], ['Газирани, сокове', 'течна захар'], ['Тестени закуски', 'бяло брашно и мазнина'],
      ['Колбаси', 'много сол'], ['Пържени храни', 'много мазнини'], ['Алкохол', 'бави възстановяването']],
    day: ['Закуска', 'Междинно', 'Обяд', 'Преди тренировка', 'След тренировка', 'Вечеря', 'Вода'].map((t) => [t, safeDayText(t, i)]),   // with amounts, safe for this person
    supplements: [['Витамин D', 'често нисък зимата', 'с лекар при хронично заболяване'], ['Магнезий', 'мускули и сън', 'с лекар при бъбречен проблем'],
      ['Омега-3', 'ако рядко ядете риба', 'с лекар при лекарства за кръвта'],
      [muscle ? 'Суроватъчен протеин' : 'Протеин на прах', 'когато не стигате протеина', 'не замества храненето']],
  };
  const raw = {
    summary: base.summary,
    green: base.green.map(([name, why]) => ({ name, why })), yellow: base.yellow.map(([name, why]) => ({ name, why })), red: base.red.map(([name, why]) => ({ name, why })),
    day: base.day.map(([title, text]) => ({ title, text })), supplements: base.supplements.map(([name, why, caution]) => ({ name, why, caution })),
  };
  return { ...cleanNutri(raw, i), fallback: true };
}

/** the editor's pass: the same JSON back, only the Bulgarian corrected */
export function proofPrompt(d) {
  const { summary, green, yellow, red, day, supplements } = d;
  return `You are a native Bulgarian copy editor. Below is JSON with short texts a client will read in a fitness studio app.
Correct ONLY the Bulgarian: gender, number and article agreement (e.g. «един зелен ябълка» → «една зелена ябълка»; «10 броя бадема» →
«10 бадема»), prepositions («с задушени» → «със задушени»), spelling, punctuation, and the polite form (always «Вие» and plural
imperatives, never «ти»). "why" and "caution" start with a lowercase letter and have no full stop at the end.
Bulgarian words instead of anglicisms («таргет» → «дневната нужда», «изолат» only if needed); no unfinished phrases
(«лекарства за разреждане» → «лекарства за разреждане на кръвта»).
Write numbers with units the Bulgarian way («2,5 л», «30 г»). Do not change the meaning, the foods, the amounts, the order or the number of items;
do not add or remove anything. Keep every key. Return the JSON only.

${JSON.stringify({ summary, green: green.filter((x) => !x.own), yellow, red: red.filter((x) => !x.own), day, supplements })}`;
}
/** the editor kept the content: the same number of items and the same day titles */
function sameShape(a, b) {
  const n = (x) => [x.green.length, x.yellow.length, x.red.length, x.day.length, x.supplements.length].join();
  return n(a) === n(b) && a.day.map((x) => x.title).join() === b.day.map((x) => x.title).join();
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
    try { out = cleanNutri(await ai(nutriPrompt(input), 'write'), input); } catch (e) { console.warn('[studio] nutrition ai failed:', e && e.message); }
  }
  if (!out) return fallbackNutri(input);   // not kept: the next client tries the model again
  // the second pass: a Bulgarian editor reads every line (agreement, spelling, the polite form) before a client does
  try {
    const fixed = cleanNutri(await ai(proofPrompt(out), 'proof'), input);
    if (fixed && sameShape(out, fixed)) out = fixed;
    else console.warn('[studio] nutrition proof: changed the shape — the first text kept');
  } catch (e) { console.warn('[studio] nutrition proof failed:', e && e.message); }
  out.at = Date.now();
  if (kv) await kv.put(key, JSON.stringify(out), { expirationTtl: NUTRI_TTL_SEC }).catch(() => {});
  return out;
}

/* ── The basic advice: no AI, at once, from the profile (owner, 2026-12). The detailed plan (the day with amounts, the
   supplements, the summary for the body) comes from the model after a weigh-in on the studio's scale. ── */
const B = {   // per goal: [summary, green, yellow, red, rules]; foods as [name, why]
  fat: ['Протеин и зеленчуци във всяко хранене, по-малко захар и тестени — така се отслабва без глад.',
    [['Зеленчуци', 'обем с малко калории'], ['Пилешко и пуешко', 'постен протеин'], ['Яйца', 'засищат за дълго'], ['Кисело мляко', 'протеин'], ['Боб, леща, нахут', 'протеин и фибри'], ['Риба', 'протеин и омега-3'], ['Плодове', 'сладко с фибри']],
    [['Пълнозърнест хляб', 'малка порция'], ['Ориз, картофи', 'половин порция към протеина'], ['Ядки', 'шепа на ден'], ['Зехтин', 'полезен, но калоричен'], ['Сирене, кашкавал', 'сол и мазнини']],
    [['Захар, сладкиши', 'празни калории'], ['Газирани, сокове', 'течна захар'], ['Тестени закуски', 'бяло брашно и мазнина'], ['Пържени храни', 'много мазнини'], ['Алкохол', 'калории и апетит']],
    ['Половин чиния зеленчуци, една четвърт протеин, една четвърт въглехидрати.', 'Без пропуснати хранения — после идва преяждане.', 'Вода вместо сокове и газирани.', 'Бавно сваляне — около половин килограм седмично — се задържа.']],
  belly: ['По-малко захар, бяло брашно и алкохол — те се трупат най-лесно около корема.',
    [['Зеленчуци', 'фибри и обем'], ['Риба', 'омега-3'], ['Яйца', 'протеин'], ['Кисело мляко', 'протеин и пробиотик'], ['Боб, леща, нахут', 'фибри'], ['Овесени ядки', 'бавни въглехидрати']],
    [['Плодове', '1–2 на ден'], ['Пълнозърнест хляб', 'малка порция'], ['Ядки', 'шепа на ден'], ['Сирене', 'сол']],
    [['Захар, сладкиши', 'коремни мазнини'], ['Газирани напитки', 'захар и подуване'], ['Бяло тесто', 'бързи въглехидрати'], ['Алкохол', 'коремни мазнини'], ['Колбаси', 'сол']],
    ['Без сладко след 18 ч.', 'Фибри във всяко хранене — зеленчуци, бобови, овес.', 'Вечеря 2–3 часа преди сън.']],
  tone: ['Протеин, разделен в 3–4 хранения — така мускулите се стягат от тренировките.',
    [['Пилешко и пуешко', 'постен протеин'], ['Яйца', 'протеин'], ['Извара, кисело мляко', 'протеин'], ['Риба', 'протеин и омега-3'], ['Зеленчуци', 'витамини'], ['Боб, леща, нахут', 'протеин и фибри'], ['Овесени ядки', 'енергия']],
    [['Ориз, картофи', 'към протеин'], ['Пълнозърнест хляб', 'умерено'], ['Ядки', 'шепа на ден'], ['Плодове', '2 на ден']],
    [['Захар, сладкиши', 'празни калории'], ['Тестени закуски', 'бяло брашно и мазнина'], ['Пържени храни', 'много мазнини'], ['Алкохол', 'бави възстановяването']],
    ['Протеин във всяко хранене.', 'До час след тренировка — протеин.', 'Не гладувайте — мускулите се нуждаят от храна, за да се стегнат.']],
  cellulite: ['По-малко сол и готови храни, повече вода и зеленчуци.',
    [['Зеленчуци', 'вода и калий'], ['Краставици, диня', 'вода'], ['Риба', 'омега-3'], ['Плодове', 'витамин C'], ['Пилешко, яйца', 'протеин за кожата'], ['Вода', 'основата']],
    [['Сирене, кашкавал', 'сол'], ['Пълнозърнест хляб', 'умерено'], ['Ядки', 'несолени, шепа']],
    [['Колбаси', 'много сол'], ['Чипс, солени снаксове', 'сол'], ['Готови храни', 'скрита сол'], ['Захар, сладкиши', 'задържат вода'], ['Алкохол', 'отича']],
    ['Около 2 литра вода на ден.', 'Без досоляване на масата.', 'Готовите храни — рядко: в тях е повечето сол.']],
  drain: ['По-малко сол, повече вода, зеленчуци и плодове — тялото спира да задържа течности.',
    [['Зеленчуци', 'вода и калий'], ['Краставици, диня', 'вода'], ['Плодове', 'калий'], ['Риба, пилешко', 'протеин'], ['Вода', 'основата'], ['Билков чай', 'без захар']],
    [['Сирене', 'сол'], ['Пълнозърнест хляб', 'умерено'], ['Кафе', '1–2 на ден']],
    [['Колбаси', 'много сол'], ['Солени снаксове', 'сол'], ['Готови храни', 'скрита сол'], ['Алкохол', 'отича']],
    ['Вода по малко през целия ден.', 'Без досоляване.', 'Движение всеки ден — ходене 20–30 минути.']],
  muscle: ['Протеин във всяко хранене и достатъчно храна — мускулите растат, когато не им липсва.',
    [['Пилешко, говеждо', 'протеин'], ['Яйца', 'протеин'], ['Извара, кисело мляко', 'протеин'], ['Риба', 'протеин и омега-3'], ['Ориз, картофи', 'енергия за тренировка'], ['Овесени ядки', 'енергия'], ['Боб, леща, нахут', 'протеин и фибри'], ['Банани', 'преди тренировка']],
    [['Ядки', 'калорични — полезни'], ['Пълнозърнест хляб', 'към протеина'], ['Сирене', 'протеин, но сол']],
    [['Алкохол', 'спира растежа'], ['Пържени храни', 'тежки мазнини'], ['Енергийни напитки', 'захар и кофеин']],
    ['4 хранения на ден, без пропуснати.', 'Протеин до час след тренировка.', 'Въглехидрати преди тренировка — сила за нея.']],
  back: ['Протеин, риба и зеленчуци — за мускулите около гръбнака и по-малко възпаление.',
    [['Риба', 'омега-3'], ['Зеленчуци', 'витамини'], ['Кисело мляко, сирене', 'калций'], ['Яйца', 'протеин и витамин D'], ['Пилешко', 'протеин'], ['Ядки', 'магнезий']],
    [['Пълнозърнест хляб, ориз', 'умерено'], ['Кафе', '1–2 на ден']],
    [['Захар, сладкиши', 'възпаление'], ['Пържени храни', 'възпаление'], ['Алкохол', 'бави възстановяването']],
    ['Протеин във всяко хранене.', 'Вода — дисковете на гърба са предимно вода.', 'Здравословно тегло — по-малко натоварване на гръбнака.']],
  massage: ['Вода и протеин — помагат на тялото да се възстанови след процедурата.',
    [['Вода', 'основата'], ['Зеленчуци', 'витамини'], ['Риба, пилешко', 'протеин'], ['Яйца', 'протеин'], ['Плодове', 'витамини']],
    [['Кафе', '1–2 на ден'], ['Сирене', 'сол']],
    [['Алкохол', 'обезводнява'], ['Солени храни', 'задържат вода']],
    ['Чаша вода преди и след процедурата.', 'Без алкохол в деня на процедурата.']],
  energy: ['Редовни хранения и бавни въглехидрати — енергия през целия ден, без спадове.',
    [['Овесени ядки', 'бавна енергия'], ['Пълнозърнести', 'бавна енергия'], ['Яйца', 'протеин'], ['Риба', 'омега-3'], ['Ядки', 'магнезий'], ['Зеленчуци, плодове', 'витамини'], ['Боб, леща, нахут', 'желязо и фибри']],
    [['Кафе', 'до 2 на ден, преди 14 ч.'], ['Черен шоколад', 'няколко парчета']],
    [['Енергийни напитки', 'кофеин и захар'], ['Захар, сладкиши', 'бърз спад след тях'], ['Алкохол', 'лош сън']],
    ['Закуска до час след ставане.', 'Хранене на 3–4 часа.', 'Кафето — до 14 ч., за да спите добре.']],
  antiage: ['Цветни зеленчуци, риба и достатъчно протеин — за стегната кожа отвътре.',
    [['Цветни зеленчуци', 'антиоксиданти'], ['Риба', 'омега-3 за кожата'], ['Плодове, горски плодове', 'витамин C'], ['Яйца', 'протеин'], ['Ядки', 'витамин E'], ['Зехтин', 'полезни мазнини']],
    [['Червено месо', '1–2 пъти седмично'], ['Кафе', '1–2 на ден']],
    [['Захар, сладкиши', 'стареене на кожата'], ['Алкохол', 'обезводнява кожата'], ['Пържени храни', 'възпаление']],
    ['Вода — 1,5–2 литра на ден.', 'Протеин всеки ден — кожата се гради от него.', 'Цветен зеленчук във всяко хранене.']],
};
/* the conditions the profile names: one line each (no treatment — the advice of a doctor comes first) */
const COND_RULE = {
  diabetes: 'При диабет или инсулинова резистентност: без захар и бяло брашно, въглехидратите — с протеин и фибри; планът — с Вашия лекар.',
  bp: 'При високо кръвно: по-малко сол и готови храни, повече зеленчуци и плодове.',
  thyroid: 'При заболяване на щитовидната жлеза: храненето и добавките — според Вашия лекар.',
  gut: 'При проблеми със стомаха: по-малки порции, без пържено и люто, вечеря поне 3 часа преди сън.',
  cholesterol: 'При висок холестерол: риба, бобови и овес по-често, по-малко колбаси и пържено.',
  anemia: 'При анемия: месо, бобови и зелени листни зеленчуци, с плод (витамин C); без чай и кафе към храненето.',
  menopause: 'В менопаузата: протеин и калций всеки ден — за мускулите и костите.',
  postpartum: 'След раждане: без строги диети — достатъчно храна, протеин и вода, особено при кърмене.',
  stress: 'При стрес и лош сън: редовни хранения, кафе до 14 ч., вечеря не късно.',
  desk: 'При заседнала работа: ставайте и вървете по 5 минути всеки час.',
};
export function basicNutri(i) {
  const gs = i.goals.filter((g) => B[g]);
  const first = B[gs[0]] || B.tone;
  const seen = new Set();
  const merge = (k) => {   // the first goal's list, then what the others add (once each)
    const out = [];
    for (const g of gs.length ? gs : ['tone']) for (const [name, why] of B[g][k]) if (!seen.has(name)) { seen.add(name); out.push({ name, why }); }
    return out;
  };
  // a plant diet: the protein the goals' lists name is mostly meat, fish or dairy — its own sources lead the green
  const plant = i.diet === 'vegan' ? [['Тофу, темпе', 'растителен протеин'], ['Боб, леща, нахут', 'протеин и фибри'], ['Соево мляко и кисело мляко', 'протеин и калций'], ['Тиквени и слънчогледови семки', 'протеин и минерали']]
    : i.diet === 'vegetarian' ? [['Яйца', 'протеин'], ['Тофу, темпе', 'растителен протеин'], ['Боб, леща, нахут', 'протеин и фибри'], ['Тиквени и слънчогледови семки', 'протеин и минерали']] : [];
  for (const [name, why] of plant) seen.add(name);
  const ok = (l) => l.filter((x) => !breaks(x.name, i));   // what the person cannot eat goes before the lists are cut
  const green = ok([...plant.map(([name, why]) => ({ name, why })), ...merge(1)]), yellow = ok(merge(2)), red = merge(3);
  const move = i.body && i.body.move, sleep = i.body && i.body.sleep;
  const phone = [move === 'low' && 'По крачките от телефона се движите малко — 20–30 минути ходене на ден е най-лесният начин да изразходвате повече.',
    move === 'high' && 'По крачките от телефона се движите много — не режете храната рязко; въглехидратите и протеинът Ви трябват.',
    sleep === 'short' && 'Сънят снощи е кратък — тогава апетитът за сладко е по-силен; закуска с протеин и лягане по-рано помагат.'].filter(Boolean);
  const rules = [...phone, ...(i.diet === 'vegan' ? ['Протеин от бобови, тофу или семки във всяко хранене.', 'Витамин B12 — задължително като добавка при веганско хранене; попитайте лекар или фармацевт.']
    : i.diet === 'vegetarian' ? [`Протеин от ${[!i.intol.includes('eggs') && 'яйца', !i.intol.includes('lactose') && 'млечни', 'бобови', 'тофу'].filter(Boolean).join(', ').replace(/, ([^,]+)$/, ' или $1')} във всяко хранене.`] : []),
    ...first[4].filter((r) => !(i.diet !== 'omni' && /^Протеин във всяко хранене/.test(r))), ...gs.slice(1).map((g) => B[g][4][0]), ...i.cond.map((c) => COND_RULE[c]).filter(Boolean)];
  const raw = { summary: first[0], green, yellow, red,
    day: ['Закуска', 'Обяд', 'Вечеря'].map((t) => ({ title: t, text: safeDayText(t, i) })), supplements: [] };   // the day: only to pass the guard
  const out = cleanNutri(raw, i);
  return { summary: out.summary, green: out.green.slice(0, 10), yellow: out.yellow.slice(0, 8), red: out.red.slice(0, 8),
    day: [], supplements: [], rules: [...new Set(rules)].filter((r) => !(i.diet !== 'omni' && /^Протеин във всяко хранене/.test(r))).slice(0, 8), basic: true };
}
