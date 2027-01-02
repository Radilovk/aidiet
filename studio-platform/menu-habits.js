/**
 * „Моето меню“: навиците, добавките, движението, изследванията и общата оценка — по правилата на Nutriin, без AI.
 *
 * Кое важи за човека решават неговите модули (profile-code.js, supplement-rules.js, drug-interactions.js,
 * enrichment-labs.js, analysis-deterministic.js, activity-guide.js). Тук са въпросите, които им трябват, и кратките
 * думи за екрана на студиото: „Вие“, едно изречение-две.
 */
import { compileProfile } from '../profile-code.js';
import { supplementsFor, supplementKey } from '../supplement-rules.js';
import { interactionsFor, applySupplementInteractions } from '../drug-interactions.js';
import { deriveLabs, labRange, LAB_MARKERS } from '../enrichment-labs.js';
import { analyzeProfile, detectProblems } from '../analysis-deterministic.js';
import ActivityGuide from '../activity-guide.js';

/* ── въпросите: нашите кодове → отговорите на Nutriin ── */
const SLEEP = { 4: 'Под 5', 5: '5–6', 6: '6–7', 7: '7–8', 8: 'Над 8' }, STRESS = { 1: 'Ниско', 2: 'Средно', 3: 'Високо' }, WATER = { 0: 'под 1 л', 1: '1–1.5 л', 2: '1.5–2 л', 3: 'над 2 л' };
const WANT = { sweet: 'Сладко', dough: 'Тестени храни', burger: 'Бургери / дюнери', salty: 'Чипс / Солети' };
const TRIG = { stress: 'Напрежение', bored: 'Скука', sad: 'Тъга', party: 'Социални събития' };
const HAB = { evening: 'Храня се предимно вечер', out: 'Поръчвам храна или ям навън', irregular: 'На периоди съм', run: 'Хапвам на крак', tv: 'Хапвам пред телевизора' };
export const MENU_HAB = [...Object.keys(HAB), 'over', 'drinks', 'alcohol', 'starve'], MENU_WANT = Object.keys(WANT), MENU_TRIG = Object.keys(TRIG);

/* извън тези граници е сбъркана мерната единица или числото; при двете с две единици в бланките единицата се избира */
export const LAB_IN = { glucose: [2, 30], hba1c: [3, 18], ldl: [0.3, 12], hdl: [0.2, 5], tchol: [1, 20], tg: [0.2, 30], uric: [50, 1200], ferritin: [1, 2000], hgb: [40, 220],
  vitd: [5, 400], b12: [30, 1500], alt: [1, 1000], ggt: [1, 1000], tsh: [0.01, 100], egfr: [5, 150], potassium: [2, 8] };
export const LAB_UNIT = { vitd: ['nmol/L', 'ng/mL'], b12: ['pmol/L', 'pg/mL'] };
const LAB_COND = { IR: 'diabetes', DYSL: 'cholesterol', GOUT: 'gout', ANEM: 'anemia', NAFLD: 'liver' };
const YEAR = 365 * 864e5;

const some = (v, l) => (Array.isArray(v) ? [...new Set(v.map(String))].filter((x) => l.includes(x)) : []);
const one = (v, o) => (v !== undefined && v !== null && Object.prototype.hasOwnProperty.call(o, String(v)) ? String(v) : '');
/** само каквото е отговорено: въпросникът отпреди тях остава валиден */
export function readHabits(x, now) {
  /** @type {Record<string, any>} */
  const h = { sleep: one(x.sleep, SLEEP), stress: one(x.stress, STRESS), water: one(x.water, WATER), want: some(x.want, MENU_WANT), trig: some(x.trig, MENU_TRIG), hab: some(x.hab, MENU_HAB) };
  if (h.sleep) h.wake = x.wake === true;
  const at = Date.parse(String(x.labAt || '') + 'T12:00:00Z'), labs = {};
  if (x.labs && typeof x.labs === 'object' && at > now - YEAR && at < now + 864e5) {
    for (const [k, [lo, hi]] of Object.entries(LAB_IN)) {
      const v = x.labs[k], n = Number(String((v && typeof v === 'object' ? v.v : v) ?? '').replace(',', '.')), u = LAB_UNIT[k] && v && v.u === LAB_UNIT[k][1] ? v.u : '';
      if (n >= lo * (u ? 0.4 : 1) && n <= hi * (u === 'pg/mL' ? 1.4 : 1)) labs[k] = { v: Math.round(n * 100) / 100, ...(u ? { u } : {}) };
    }
  }
  if (Object.keys(labs).length) Object.assign(h, { labs, labAt: String(x.labAt) });
  return h;
}
/** отговорите, както ги чете двигателят */
export function habitsTo(a, d) {
  if (a.sleep) { d.sleepHours = SLEEP[a.sleep]; d.sleepInterrupt = a.wake ? 'Да' : 'Не'; }
  if (a.stress) d.stressLevel = STRESS[a.stress];
  if (a.water) d.waterIntake = WATER[a.water];
  const hab = a.hab || [];
  d.eatingHabits = [...(d.eatingHabits || []), ...hab.filter((k) => HAB[k]).map((k) => HAB[k])];
  if ((a.want || []).length) d.foodCravings = a.want.map((k) => WANT[k]);
  if ((a.trig || []).length) d.foodTriggers = a.trig.map((k) => TRIG[k]);
  if (hab.includes('over')) d.overeatingFrequency = 'Често';
  if (hab.includes('drinks')) d.drinksSweet = 'Често';
  if (hab.includes('alcohol')) d.drinksAlcohol = 'Често';
  if (hab.includes('starve')) d.compensationMethods = ['Гладуване'];
  return d;
}

/* ── изследванията ── */
export function labsOf(a, now = Date.now()) {
  if (!a.labs) return null;
  return deriveLabs(Object.entries(a.labs).map(([key, x]) => ({ kind: 'biomarker', key, value: x.v, unit: x.u || '', at: a.labAt + 'T12:00:00Z' })), new Date(now), a.sex);
}
/** отбелязаните състояния и тези, за които менюто се съобразява заради изследванията (не е диагноза) */
export const condsOf = (a, now) => { const l = labsOf(a, now); return [...new Set([...a.cond, ...(l ? l.hints.clinical.map((c) => LAB_COND[c]).filter(Boolean) : [])])]; };
/** при тези стойности меню не се съставя: първо лекар */
export function labStops(a, now) {
  const l = labsOf(a, now); if (!l) return [];
  return l.findings.filter((f) => f.status !== 'normal' && ['egfr', 'potassium'].includes(f.key)).map((f) => (f.key === 'egfr' ? 'намалена бъбречна функция по изследване' : 'висок калий по изследване'));
}

/* ── навиците → кратък съвет ── */
/** @type {Record<string, [string, string, string]>} */
const MIND = {
  stress: ['bolt', 'Напрежение', 'Пет бавни вдишвания или 10 минути ходене често намаляват желанието за храна.'],
  bored: ['clock', 'Скука', 'Ако сте яли преди по-малко от 3 часа, заемете се с друго за 15 минути. После преценете дали наистина сте гладни.'],
  sad: ['heart', 'Тъга', 'Изберете предварително три неща, които Ви успокояват: обаждане, музика, разходка. Ако тъгата продължава повече от две седмици, потърсете специалист.'],
  party: ['gift', 'Празник или гости', 'Преди това се хранете както обикновено. На масата започнете със салата и основно ястие.'],
  over: ['plate', 'Големи порции', 'Сипете порцията в чиния и приберете останалото. Хранете се бавно: ситостта се усеща след около 20 минути.'],
  starve: ['shield', 'След преяждане', 'Не гладувайте: това засилва следващото преяждане. Продължете по менюто още от следващото хранене. Ако преяждате всяка седмица, говорете с лекар или психолог.'],
  evening: ['moon', 'Вечерен глад', 'Обикновено идва, когато през деня сте яли малко. Не пропускайте дневните хранения.'],
  sweet: ['heart', 'Желание за сладко', 'Намалява, когато се храните редовно. Ако Ви се прияде сладко, изберете плод веднага след хранене.'],
  burger: ['fire', 'Бургер или дюнер', 'Желанието е по-силно, когато храната вкъщи е еднообразна. Опитайте нови подправки и хрупкави зеленчуци.'],
  dough: ['cart', 'Тестени изделия', 'Не ги дръжте вкъщи. Когато Ви се приядат, купете само една порция.'],
  salty: ['cart', 'Чипс и солено', 'Често е навик пред екрана. Вместо чипс опитайте моркови, краставица или оризовки.'],
  tv: ['phone', 'Хранене пред екрана', 'Хранете се на масата, без телефон и телевизор. Така усещате навреме, че сте сити.'],
  run: ['steps', 'Хранене набързо', 'Отделете поне 10 минути само за хранене. Пригответе обяда от предната вечер.'],
  irregular: ['cal', 'Пропуснато хранене', 'Продължете със следващото хранене, без да увеличавате порцията.'],
  drinks: ['drop', 'Сладки напитки', 'Съдържат много калории, но не засищат. Заменете ги с вода или неподсладен чай.'],
  alcohol: ['drop', 'Алкохол', 'Решете предварително колко ще пиете и редувайте с вода.'],
  tense: ['heart', 'Напрегнато ежедневие', 'Напрежението засилва апетита. Спете 7–8 часа и се разходете след вечеря.'],
  sleep: ['moon', 'Недоспиване', 'След кратък сън гладът е по-силен. Лягайте по едно и също време и вечеряйте поне 2 часа по-рано.'],
};
export function mindOf(a, p) {
  const k = [], hab = a.hab || [], want = a.want || [], noGluten = a.intol.includes('gluten') || a.cond.includes('celiac'), noFast = interactionsFor({ medications: a.meds || '' }).noFasting;
  k.push(...(a.trig || []));
  for (const x of ['over', 'starve', 'evening', 'sweet', 'burger', 'dough', 'salty', 'tv', 'run', 'irregular', 'drinks', 'alcohol']) if (hab.includes(x) || want.includes(x)) k.push(x);
  if (a.stress === '3' && !k.includes('stress')) k.push('tense');
  if ((p.sleepHours && p.sleepHours < 7) || p.sleepInterrupted) k.push('sleep');
  return k.filter((x) => !(x === 'dough' && noGluten)).slice(0, 6).map((x) => {
    const [i, t, text] = MIND[x];
    return { k: x, i, t, x: x === 'irregular' && noFast ? 'При Вашето лекарство не пропускайте хранене. Носете си нещо за ядене.'
      : x === 'alcohol' && a.cond.some((c) => ['liver', 'gout', 'reflux'].includes(c)) ? 'При Вашето здравословно състояние е най-добре да не пиете алкохол.'
        : x === 'alcohol' && a.meds ? text + ' Попитайте фармацевт дали може да се съчетава с лекарството Ви.' : x === 'starve' && noFast ? 'При Вашето лекарство гладуването е опасно. Продължете по менюто още от следващото хранене и говорете с лекаря си.' : text };
  });
}

/* ── добавките: веществото и причината са по правилата на Nutriin; дозите — в границите на EFSA (магнезий от добавки до 250 mg) ── */
/** @type {Array<[RegExp, string]>} */
const SUP_NAME = [[/^Псилиум/, 'Псилиум (живовлек)'], [/^Магнезий \(/, 'Магнезий'], [/^Магнезий би/, 'Магнезий'], [/^Желязо/, 'Желязо'], [/^Пробиотик/, 'Пробиотик']];
/** @type {Array<[RegExp, string]>} */
const SUP_WHY = [[/анемия по въпросника/, 'При анемия. Приема се само след изследване на феритин.'], [/магнезият бисглицинат/, 'При напрежение и кратък сън магнезият подпомага нервната система.'], [/инсулинова резистентност/, 'Магнезият участва в усвояването на захарта.'],
  [/поликистозни/, 'При поликистозни яйчници подпомага действието на инсулина.'], [/високо кръвно/, 'Магнезият подпомага кръвоносните съдове.'], [/триглицериди\/сърд/, 'Омега-3 подпомага сърцето и намалява триглицеридите.'], [/мастен черен/, 'Омега-3 намалява мазнините в черния дроб.'],
  [/метформин/, 'Метформинът намалява усвояването на B12.'], [/менопауза|костна/, 'Подпомага здравината на костите.'], [/без млечни/, 'Без млечни храни менюто съдържа по-малко калций.'], [/раздразнено черво/, 'Разтворимите фибри успокояват червата.'],
  [/веганско хранене: без риба|без риба/, 'Без риба храната не осигурява достатъчно омега-3.'], [/хранене: B12/, 'Витамин B12 се съдържа почти само в животинските храни.'], [/креатинът/, 'Помага за сила и мускули при редовни упражнения.'], [/над 60/, 'След 60 години B12 се усвоява по-трудно.'], [/над 55/, 'След 55 години кожата образува по-малко витамин D.'],
  [/октомври/, 'През зимата слънцето не е достатъчно за витамин D.'], [/храносмилателни/, 'Подпомага храносмилането.']];
/** @returns {{ k: string, n: string, d: string, t: string, x: string }[]} */
export function supsOf(a, d, { off = [], now = Date.now() } = {}) {
  const p = compileProfile(d), l = labsOf(a, now), ix = interactionsFor(d);
  const list = applySupplementInteractions(supplementsFor(p, d, { labs: l ? l.supplements : [], now: new Date(now) }), ix).kept;
  const thin = ix.ids.some((x) => ['vka', 'doac'].includes(x)), seen = new Set();
  return list.filter((s) => !/^възпаление\/стави/.test(s.reason)).map((s) => {
    const why = (SUP_WHY.find(([re]) => re.test(s.reason)) || [null, ''])[1], lab = l && l.supplements.some((x) => x.name === s.name && s.reason.includes(x.reason || '-'));
    return { k: supplementKey(s.name), n: (SUP_NAME.find(([re]) => re.test(s.name)) || [null, s.name])[1], d: s.dosage.replace('200–400 mg магнезий', '200–250 mg').replace('200–400 mg', '200–250 mg').replace('25–50 mg', '25 mg').replace('1000–2000 mg EPA+DHA', '1000 mg EPA+DHA'),
      t: s.timing.replace(/ — (при дефицит )?по изследване.*$| — след изследване на феритин/, '').replace(', октомври–март', '').replace('; ', ', ') + (thin && /^Омега/.test(s.name) ? ', само след одобрение от лекаря' : ''),
      x: lab ? `Според изследването: ${s.reason.replace(/ \(.*?\)/, '').replace(':', '').replace(/^Феритин|^Хемоглобин|^Витамин/, (w) => w.toLowerCase())}. Повторете го след 3 месеца.` : why || s.reason.charAt(0).toUpperCase() + s.reason.slice(1) + '.' };
  }).filter((s) => !seen.has(s.n) && seen.add(s.n)).filter((s) => !off.includes(s.k));   // едно вещество веднъж, за да не се събират дозите
}

/* ── лекарствата: какво да не се съчетава с тях, с думи за клиента (таблицата е в drug-interactions.js) ── */
export const MEDS = {
  vka: ['Лекарство против съсирване', 'Яжте спанак, броколи и зеле в еднакво количество всяка седмица. Без добавки с витамин K.'], doac: ['Лекарство против съсирване', 'Без добавки с гинко, куркума и жълт кантарион.'],
  levothyroxine: ['Лекарство за щитовидна жлеза', 'Приема се на гладно с вода. Кафе може след 30–60 минути, а соя, желязо и калций: след 4 часа.'], statin: ['Статин', 'Без грейпфрут и сок от него.'], ccb: ['Лекарство за кръвно налягане', 'Без грейпфрут и сок от него.'],
  immuno: ['Имуносупресор', 'Без грейпфрут, сурови яйца и непастьоризирано мляко.'], maoi: ['МАО инхибитор', 'Без отлежали сирена, колбаси, соев сос и кисело зеле.'], quinolone_tetracycline: ['Антибиотик', 'Млечните храни се ядат 2 часа преди него или 4 часа след него.'],
  bisphosphonate: ['Лекарство за кости', 'Приема се на гладно с вода, 30–60 минути преди хранене.'], raas: ['Лекарство за кръвно налягане', 'Без добавки с калий и без сол с калий.'], lithium: ['Литий', 'Приемайте еднакво количество сол и вода всеки ден.'], sglt2: ['Лекарство за кръвна захар', 'Без кето режим и без гладуване.'],
  hypoglycemic: ['Лекарство за кръвна захар', 'Не пропускайте хранене.'], serotonergic: ['Антидепресант', 'Без добавки с жълт кантарион, 5-HTP и триптофан.'], metformin: ['Метформин', 'Витамин B12 се проверява веднъж годишно.'],
};
export const medsOf = (a) => interactionsFor({ medications: a.meds || '' }).ids.filter((k) => MEDS[k]).map((k) => ['pill', ...MEDS[k]]);

/* ── движението: целите са същите като в Nutriin ── */
export function moveOf(a, d) {
  const c = ActivityGuide.contextOf(d), t = ActivityGuide.build(d).targets, g = c.group, low = c.joints || a.cond.includes('gout') || (c.bmi || 0) >= 35, noFast = interactionsFor(d).noFasting;
  return { st: c.p.stepTarget, ...(t.find((x) => /силови/.test(x)) ? { f: t.find((x) => /силови/.test(x)).split(' ')[0] } : {}), m: t.find((x) => /мин /.test(x)).split(' ')[0],
    how: [
      ['steps', 'Всеки ден', c.glucose ? 'Ходете 10–15 минути след хранене. Това понижава кръвната захар.' : c.daily === 1 ? 'Ставайте от стола поне веднъж на час за 2–3 минути.' : 'Ходете 10–15 минути след основните хранения.'],
      ['check', c.sportDays === 0 || c.postpartum ? 'Как да започнете' : 'Как да продължите', c.postpartum ? 'Разхождайте се всеки ден и правете упражнения за тазовото дъно. Силовите упражнения започват след преглед при лекар.' : c.sportDays === 0 ? (low ? 'Изберете щадящо движение: ходене, колело или плуване по 10 минути, няколко пъти на ден.' : g === 'gain' ? 'Започнете с кратки упражнения за сила вкъщи два пъти седмично и увеличавайте постепенно.' : 'Ходете по 20–30 минути пет дни в седмицата.')
        : c.sportDays >= 5 ? 'Оставете поне един лек ден за почивка.' : g === 'gain' ? 'Натоварвайте всяка мускулна група два пъти седмично. Тежестта е подходяща, когато последните 1–2 повторения са трудни.' : 'Запазете ритъма и увеличавайте натоварването постепенно.'],
      ...(c.postpartum ? [] : [['bolt', 'Силови упражнения', 'Клекове, повдигане на таза и лицеви опори на стена: 2–3 серии по 8–12 повторения.']]),
      ['shield', 'Внимавайте', [c.bp ? 'Издишвайте при усилие и не задържайте дъха си.' : '', noFast ? 'При Вашето лекарство измервайте кръвната захар преди натоварване и носете глюкоза или сок.' : '', c.reflux ? 'Тренирайте поне 2 часа след хранене.' : '', c.anemia ? 'Докато желязото е ниско, се движете умерено.' : '', c.age >= 65 ? 'Правете упражнения за равновесие три дни седмично.' : '']
        .filter(Boolean).slice(0, 2).concat('При болка в гърдите, силен задух или замайване спрете и потърсете лекар.').join(' ')],
    ] };
}

/* ── „Какво да подобрим“: само това, което човек може да промени (състоянията са в „Съобразено с Вашето здраве“); без оценка ── */
/** @type {Array<[RegExp, string, string, string]>} */
export const TOP = [
  [/^(Затлъстяване|Наднормено)/, 'scale', 'Тегло над здравословното', 'Дори няколко килограма по-малко облекчават сърцето и ставите.'], [/^Поднормено/, 'scale', 'Тегло под здравословното', 'Менюто дава повече енергия. Потърсете причината с лекар.'],
  [/^Недостатъчен сън/, 'moon', 'Кратък сън', 'Когато спите повече, гладът и желанието за сладко намаляват.'], [/^Прекъсван/, 'moon', 'Прекъсван сън', 'По-спокойният сън дава повече енергия през деня.'],
  [/^(Стрес и емоц|Емоционално)/, 'heart', 'Хранене по настроение', 'В „Съвети“ ще намерите какво помага.'], [/^Високо ниво на стрес/, 'bolt', 'Високо напрежение', 'Кратката разходка всеки ден успокоява и намалява апетита.'],
  [/^Компенсиране/, 'shield', 'Гладуване след преяждане', 'Редовните хранения намаляват риска от ново преяждане.'], [/^Често преяждане/, 'plate', 'Големи порции', 'Когато се храните бавно, по-малката порция е достатъчна.'],
  [/вода$/, 'drop', 'Малко вода', 'Понякога жаждата прилича на глад.'], [/^Сладки напитки/, 'drop', 'Сладки напитки', 'Съдържат много калории, но не засищат.'], [/^Чест алкохол/, 'drop', 'Честа употреба на алкохол', 'Алкохолът влошава съня и засилва апетита.'],
  [/^Силно желание за сладко/, 'heart', 'Желание за сладко', 'Намалява, когато се храните редовно.'], [/^Преработени/, 'cart', 'Преработени храни', 'Домашно приготвената храна засища повече.'],
  [/^Ниска физическа/, 'steps', 'Малко движение', 'Движението пази мускулите и костите.'], [/^Хранене предимно вечер/, 'moon', 'Обилно хранене вечер', 'Когато ядете повече през деня, вечерният глад намалява.'], [/^Хаотичен/, 'cal', 'Нередовно хранене', 'Когато се храните редовно, гладът е по-слаб.'],
  [/^Запазване на мускулите/, 'bolt', 'Запазване на мускулите', 'С достатъчно белтъчини и движение намаляват мазнините, а не мускулите.'], [/^Риск от недостиг/, 'pill', 'Витамин B12 и желязо', 'При растително хранене се проверяват с изследване.'],
  [/^Фибри и електролити/, 'apple', 'Достатъчно фибри', 'Зеленчуците подпомагат храносмилането.'], [/^Разнообразие/, 'apple', 'Разнообразна храна', 'Избирайте различни плодове и зеленчуци всяка седмица.'], [/^Ежедневно движение/, 'steps', 'Движение всеки ден', 'Ходенето е голяма част от енергията, която изразходвате.'],
];
export function topOf(p, energy) {
  return analyzeProfile({ ...p, clinical: [] }, energy).keyProblems.map((x) => { const r = TOP.find(([re]) => re.test(x.title)); return r ? { i: r[1], t: r[2], x: r[3], s: x.preventive ? 0 : x.severityValue >= 66 ? 2 : 1 } : null; }).filter(Boolean).slice(0, 3);
}

/** картината на профила в „Анализ“: шестте области и колко спешни са (0 — добре, 1 — може по-добре, 2 — най-важно), по същите правила като topOf */
const AREA = /** @type {[string, RegExp][]} */ ([['body', /^Тегло/], ['sleep', /сън$/], ['mind', /настроение|напрежение/], ['move', /движение/], ['water', /вода$/], ['food', /./]]);
export function areasOf(p) {
  const s = { food: 0, sleep: 0, move: 0, water: 0, mind: 0, body: 0 };
  for (const x of detectProblems({ ...p, clinical: [] })) {
    const r = TOP.find(([re]) => re.test(x.title)); if (!r) continue;
    const k = AREA.find(([, re]) => re.test(r[2]))[0]; s[k] = Math.max(s[k], x.severityValue >= 66 ? 2 : 1);
  }
  return s;
}

/* ── трудният час: кога да се появят трите кратки стъпки. Без тях, когато чакането с храната е рисковано (лекарство, поднормено тегло) ── */
export function hardHour(a) {
  const hab = a.hab || [], want = a.want || [], trig = a.trig || [];
  if (interactionsFor({ medications: a.meds || '' }).noFasting || a.w / (a.h / 100) ** 2 < 18.5) return null;
  const at = hab.includes('evening') || want.includes('salty') ? [20, 24] : want.includes('sweet') ? [15, 18] : trig.some((x) => ['stress', 'bored', 'sad'].includes(x)) || hab.includes('over') ? [20, 24] : null;
  return at ? { from: at[0], to: at[1], x: a.cond.includes('diabetes') ? 'Ако още сте гладни, хапнете зеленчук.' : 'Ако още сте гладни, хапнете плод или зеленчук.' } : null;
}

/** редовете за екрана: стойност и нормалната ѝ граница */
export function labRows(a, now) {
  const l = labsOf(a, now); if (!l) return null;
  return { at: a.labAt, l: l.findings.map((f) => { const [lo, hi] = labRange(f.key, a.sex) || [null, null]; const own = a.labs[f.key], by = own.u ? own.v / f.value : 1, r1 = (x) => (x === null ? null : Math.round(x * by * 10) / 10);   // в единицата от бланката
    return { k: f.key, n: LAB_MARKERS[f.key].label.replace(/ \(.*\)/, ''), v: own.v, u: own.u || f.unit, lo: r1(lo), hi: r1(hi), s: f.status === 'normal' && (lo === null || f.value >= lo) && (hi === null || f.value <= hi) ? 0 : 1 }; }) };
}
