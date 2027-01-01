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
import { analyzeProfile } from '../analysis-deterministic.js';
import ActivityGuide from '../activity-guide.js';

/* ── въпросите: нашите кодове → отговорите на Nutriin ── */
const SLEEP = { 4: 'Под 5', 5: '5–6', 6: '6–7', 7: '7–8', 8: 'Над 8' }, STRESS = { 1: 'Ниско', 2: 'Средно', 3: 'Високо' }, WATER = { 0: 'под 1 л', 1: '1–1.5 л', 2: '1.5–2 л', 3: 'над 2 л' };
const WANT = { sweet: 'Сладко', dough: 'Тестени храни', burger: 'Бургери / дюнери', salty: 'Чипс / Солети' };
const TRIG = { stress: 'Напрежение', bored: 'Скука', sad: 'Тъга', party: 'Социални събития' };
const HAB = { evening: 'Храня се предимно вечер', between: 'Хапвам сладко между храненията', out: 'Поръчвам храна или ям навън', irregular: 'На периоди съм', run: 'Хапвам на крак', tv: 'Хапвам пред телевизора' };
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
  bored: ['clock', 'Скука', 'Ако последното хранене е било преди по-малко от 3 часа, сменете заниманието за 15 минути. После проверете дали гладът е останал.'],
  sad: ['heart', 'Тъга', 'Изберете предварително три неща, които Ви успокояват без храна: обаждане, музика, разходка. Ако тъгата не минава повече от две седмици, потърсете специалист.'],
  party: ['gift', 'Празници и гости', 'Хапнете нормално преди това. На масата започнете със салата и основно ястие.'],
  over: ['plate', 'Големи порции', 'Сервирайте порцията в чиния и приберете тенджерата. Хранете се около 20 минути: толкова е нужно, за да се усети ситостта.'],
  starve: ['shield', 'След преяждане', 'Гладуването засилва следващото преяждане. Върнете се към менюто още на следващото хранене. Ако преяждането се повтаря всяка седмица, говорете с лекар или психолог.'],
  evening: ['moon', 'Вечерен глад', 'Обикновено идва от твърде малко храна през деня. Не пропускайте дневните хранения.'],
  sweet: ['heart', 'Желание за сладко', 'Отслабва, когато храненията са редовни. Ако се появи, изберете плод веднага след хранене, не на гладно.'],
  between: ['clock', 'Сладко между храненията', 'Идва най-често при дълги паузи. Носете си плод и го изяждайте със закуската, не отделно.'],
  burger: ['fire', 'Бургер или дюнер', 'Желанието е по-силно, когато храната вкъщи е скучна. Добавете подправки и хрупкави зеленчуци.'],
  dough: ['cart', 'Тестени изделия', 'Не ги дръжте вкъщи като запас. Когато Ви се приискат, вземете една порция навън.'],
  salty: ['cart', 'Солено и хрупкаво', 'Често е навик пред екрана. Заменете чипса с моркови, краставица или оризови галети.'],
  tv: ['phone', 'Хранене пред екран', 'Хранете се на масата, без телефон и телевизор. Така ситостта се усеща навреме.'],
  run: ['steps', 'Хранене на крак', 'Отделете 10 минути само за храненето. Ястие, приготвено предната вечер, решава повечето забързани дни.'],
  irregular: ['cal', 'Нередовно хранене', 'Ако пропуснете хранене, продължете със следващото, без да компенсирате.'],
  drinks: ['drop', 'Сладки напитки', 'Носят калории без ситост. Заменете ги с вода или неподсладен чай.'],
  alcohol: ['drop', 'Алкохол', 'Решете предварително колко и пийте чаша вода след всяка напитка.'],
  tense: ['heart', 'Повече спокойствие', 'Високото напрежение засилва апетита. Спете 7–8 часа и се разходете след вечеря.'],
  sleep: ['moon', 'Недоспиване', 'След къса нощ гладът е по-силен. Лягайте по едно и също време и вечеряйте поне 2 часа преди това.'],
  scale: ['scale', 'Теглото се колебае', 'Водата и солта го променят всеки ден. Сравнявайте седмица със седмица.'],
  day: ['check', 'Пропуснат ден', 'Един ден не разваля седмицата. Важно е какво правите през повечето дни.'],
  slow: ['clock', 'Бавно хранене', 'Оставяйте вилицата между хапките. Ситостта се усеща след около 20 минути.'],
};
export function mindOf(a, p) {
  const k = [], hab = a.hab || [], want = a.want || [], noGluten = a.intol.includes('gluten') || a.cond.includes('celiac'), noFast = interactionsFor({ medications: a.meds || '' }).noFasting;
  k.push(...(a.trig || []));
  for (const x of ['over', 'starve', 'evening', 'sweet', 'between', 'burger', 'dough', 'salty', 'tv', 'run', 'irregular', 'drinks', 'alcohol']) if (hab.includes(x) || want.includes(x)) k.push(x);
  if (a.stress === '3' && !k.includes('stress')) k.push('tense');
  if ((p.sleepHours && p.sleepHours < 7) || p.sleepInterrupted) k.push('sleep');
  const l = k.filter((x) => !(x === 'dough' && noGluten) && !(x === 'between' && want.includes('sweet')));
  if (l.length < 3) l.push(...['scale', 'day', 'slow'].filter((x) => !(x === 'slow' && l.includes('over'))).slice(0, 3 - Math.min(l.length, 2)));
  return l.slice(0, 8).map((x) => {
    const [i, t, text] = MIND[x];
    return { i, t, x: x === 'irregular' && noFast ? 'При Вашето лекарство не пропускайте хранене. Носете си нещо за хапване.'
      : x === 'alcohol' && a.cond.some((c) => ['liver', 'gout', 'reflux'].includes(c)) ? 'При Вашето състояние е най-добре без алкохол.'
        : x === 'alcohol' && a.meds ? text + ' Попитайте фармацевт дали е съвместим с лекарството Ви.' : x === 'starve' && noFast ? 'При Вашето лекарство гладуването е опасно. Върнете се към менюто още на следващото хранене и говорете с лекаря си.' : text };
  });
}

/* ── добавките: веществото и причината са по правилата на Nutriin; дозите — в границите на EFSA (магнезий от добавки до 250 mg) ── */
/** @type {Array<[RegExp, string]>} */
const SUP_NAME = [[/^Псилиум/, 'Псилиум (живовлек)'], [/^Магнезий \(/, 'Магнезий'], [/^Магнезий би/, 'Магнезий'], [/^Желязо/, 'Желязо'], [/^Пробиотик/, 'Пробиотик']];
/** @type {Array<[RegExp, string]>} */
const SUP_WHY = [[/анемия по въпросника/, 'При анемия, само след изследване на феритин.'], [/магнезият бисглицинат/, 'При напрежение или кратък сън: магнезият подпомага нервната система.'], [/инсулинова резистентност/, 'Магнезият участва в усвояването на захарта.'],
  [/поликистозни/, 'При поликистозни яйчници подпомага действието на инсулина.'], [/високо кръвно/, 'Магнезият подпомага кръвоносните съдове.'], [/триглицериди\/сърд/, 'Омега-3 подпомага сърцето и триглицеридите.'], [/мастен черен/, 'Омега-3 намалява мазнините в черния дроб.'],
  [/метформин/, 'Метформинът намалява усвояването на B12.'], [/менопауза|костна/, 'За здрави кости.'], [/без млечни/, 'Без млечни храни калцият в менюто е по-малко.'], [/раздразнено черво/, 'Разтворимите фибри успокояват червата.'],
  [/веганско хранене: без риба|без риба/, 'Без риба омега-3 не стига от храната.'], [/хранене: B12/, 'B12 има почти само в животинските храни.'], [/креатинът/, 'Помага за сила и мускули при редовни тренировки.'], [/над 60/, 'След 60 години B12 се усвоява по-трудно.'], [/над 55/, 'След 55 години кожата образува по-малко витамин D.'],
  [/октомври/, 'През зимата слънцето не стига за витамин D.'], [/храносмилателни/, 'Подпомага храносмилането.']];
/** @returns {{ k: string, n: string, d: string, t: string, x: string }[]} */
export function supsOf(a, d, { off = [], now = Date.now() } = {}) {
  const p = compileProfile(d), l = labsOf(a, now), ix = interactionsFor(d);
  const list = applySupplementInteractions(supplementsFor(p, d, { labs: l ? l.supplements : [], now: new Date(now) }), ix).kept;
  const thin = ix.ids.some((x) => ['vka', 'doac'].includes(x)), seen = new Set();
  return list.filter((s) => !/^възпаление\/стави/.test(s.reason)).map((s) => {
    const why = (SUP_WHY.find(([re]) => re.test(s.reason)) || [null, ''])[1], lab = l && l.supplements.some((x) => x.name === s.name && s.reason.includes(x.reason || '-'));
    return { k: supplementKey(s.name), n: (SUP_NAME.find(([re]) => re.test(s.name)) || [null, s.name])[1], d: s.dosage.replace('200–400 mg магнезий', '200–250 mg').replace('200–400 mg', '200–250 mg').replace('25–50 mg', '25 mg').replace('1000–2000 mg EPA+DHA', '1000 mg EPA+DHA'),
      t: s.timing.replace(/ — (при дефицит )?по изследване.*$| — след изследване на феритин/, '').replace(', октомври–март', '').replace('; ', ', ') + (thin && /^Омега/.test(s.name) ? ', само с одобрение от лекаря' : ''),
      x: lab ? `По изследване. ${s.reason.replace(/ \(.*?\)/, '')}. Контрол след 3 месеца.` : why || s.reason.charAt(0).toUpperCase() + s.reason.slice(1) + '.' };
  }).filter((s) => !seen.has(s.n) && seen.add(s.n)).filter((s) => !off.includes(s.k));   // едно вещество веднъж, за да не се събират дозите
}

/* ── лекарствата: какво да не се съчетава с тях, с думи за клиента (таблицата е в drug-interactions.js) ── */
export const MEDS = {
  vka: ['Лекарство за съсирване', 'Спанак, броколи и зеле в еднакво количество всяка седмица. Без добавки с витамин K.'], doac: ['Лекарство за съсирване', 'Без добавки с гинко, куркума и жълт кантарион.'],
  levothyroxine: ['Лекарство за щитовидна жлеза', 'На гладно с вода. Кафе след 30–60 минути, соя и добавки с желязо или калций след 4 часа.'], statin: ['Статин', 'Без грейпфрут и сок от него.'], ccb: ['Лекарство за кръвно', 'Без грейпфрут и сок от него.'],
  immuno: ['Имуносупресор', 'Без грейпфрут, сурови яйца и непастьоризирано мляко.'], maoi: ['МАО инхибитор', 'Без отлежали сирена, колбаси, соев сос и кисело зеле.'], quinolone_tetracycline: ['Антибиотик', 'Млечните храни 2 часа преди него или 4 часа след него.'],
  bisphosphonate: ['Лекарство за кости', 'На гладно с вода, 30–60 минути преди храна.'], raas: ['Лекарство за кръвно', 'Без добавки с калий и без сол с калий.'], lithium: ['Литий', 'Еднакво количество сол и вода всеки ден.'], sglt2: ['Лекарство за захар', 'Без кето режим и без гладуване.'],
  hypoglycemic: ['Лекарство за захар', 'Без пропуснати хранения.'], serotonergic: ['Антидепресант', 'Без добавки с жълт кантарион, 5-HTP и триптофан.'], metformin: ['Метформин', 'Витамин B12 се проверява веднъж годишно.'],
};
export const medsOf = (a) => interactionsFor({ medications: a.meds || '' }).ids.filter((k) => MEDS[k]).map((k) => ['pill', ...MEDS[k]]);

/* ── движението: целите са същите като в Nutriin ── */
export function moveOf(a, d) {
  const c = ActivityGuide.contextOf(d), t = ActivityGuide.build(d).targets, g = c.group, low = c.joints || a.cond.includes('gout') || (c.bmi || 0) >= 35, noFast = interactionsFor(d).noFasting;
  return { st: c.p.stepTarget, ...(t.find((x) => /силови/.test(x)) ? { f: t.find((x) => /силови/.test(x)).split(' ')[0] } : {}), m: t.find((x) => /мин /.test(x)).split(' ')[0],
    how: [
      ['steps', 'Всеки ден', c.glucose ? 'Ходете 10–15 минути след хранене: помага на кръвната захар.' : c.daily === 1 ? 'Ставайте от стола поне веднъж на час за 2–3 минути.' : 'Ходете 10–15 минути след основните хранения.'],
      ['check', 'Начало', c.postpartum ? 'Разходка всеки ден и упражнения за тазовото дъно. Силовите започват след преглед при лекар.' : c.sportDays === 0 ? (low ? 'Започнете без удар: ходене, колело или плуване по 10 минути, няколко пъти на ден.' : g === 'gain' ? 'Започнете с две кратки тренировки за сила седмично у дома и добавяйте по малко.' : 'Започнете с 20–30 минути ходене пет дни в седмицата.')
        : c.sportDays >= 5 ? 'Оставете поне един лек ден за почивка.' : g === 'gain' ? 'Тренирайте всяка част на тялото два пъти седмично. Тежестта е правилна, когато последните 1–2 повторения са трудни.' : 'Запазете ритъма и увеличавайте натоварването постепенно.'],
      ...(c.postpartum ? [] : [['bolt', 'Сила', 'Клекове, повдигане на таза, лицеви опори от стена и планк: 2–3 серии по 8–12 повторения.']]),
      ['shield', 'Внимание', [c.bp ? 'Издишвайте при усилие, без да задържате дъха.' : '', noFast ? 'При Вашето лекарство измервайте захарта преди натоварване и носете бърза захар.' : '', c.reflux ? 'Движете се поне 2 часа след хранене.' : '', c.anemia ? 'Докато желязото се възстановява, движете се умерено.' : '', c.age >= 65 ? 'Добавете упражнения за баланс три дни седмично.' : '']
        .filter(Boolean).slice(0, 2).concat('Спрете при болка в гърдите, силен задух или замайване и потърсете лекар.').join(' ')],
    ] };
}

/* ── общата оценка: числото е на Nutriin; показва се само това, което човек може да промени (състоянията са в „Съобразено с Вас“) ── */
/** @type {Array<[RegExp, string, string, string]>} */
export const TOP = [
  [/^(Затлъстяване|Наднормено)/, 'scale', 'Тегло над здравословното', 'Всеки свален килограм облекчава сърцето и ставите.'], [/^Поднормено/, 'scale', 'Тегло под здравословното', 'Менюто дава повече енергия. Причината се изяснява с лекар.'],
  [/^Недостатъчен сън/, 'moon', 'Кратък сън', 'Повече сън: по-малко глад и желание за сладко.'], [/^Прекъсван/, 'moon', 'Прекъсван сън', 'По-дълбок сън: повече енергия сутрин.'],
  [/^(Стрес и емоц|Емоционално)/, 'heart', 'Хранене по настроение', 'Хранене по глад, не по настроение.'], [/^Високо ниво на стрес/, 'heart', 'Високо напрежение', 'По-спокойни дни: по-спокойни хранения.'],
  [/^Компенсиране/, 'shield', 'Гладуване след преяждане', 'Редовни хранения: без глад и преяждане.'], [/^Често преяждане/, 'plate', 'Големи порции', 'По-малки порции: повече лекота след хранене.'],
  [/вода$/, 'drop', 'Малко вода', 'Повече вода: по-малко фалшив глад.'], [/^Сладки напитки/, 'drop', 'Сладки напитки', 'Без скрити калории: по-стабилна енергия.'], [/^Чест алкохол/, 'drop', 'Чест алкохол', 'По-малко алкохол: по-добър сън.'],
  [/^Силно желание за сладко/, 'heart', 'Желание за сладко', 'Редовните хранения го намаляват.'], [/^Преработени/, 'cart', 'Преработени храни', 'Истинска храна: повече ситост.'],
  [/^Ниска физическа/, 'steps', 'Малко движение', 'Повече движение: здрави мускули и кости.'], [/^Хранене предимно вечер/, 'moon', 'Хранене вечер', 'Храна през деня: повече енергия.'], [/^Хаотичен/, 'cal', 'Нередовно хранене', 'Редовни часове: навреме усетена ситост.'],
  [/^Запазване на мускулите/, 'bolt', 'Мускулите при отслабване', 'Белтъчини и движение: слабеете от мазнини, не от мускули.'], [/^Риск от недостиг/, 'pill', 'Витамин B12 и желязо', 'При растително хранене се следят с изследване.'],
  [/^Фибри и електролити/, 'apple', 'Фибри', 'Повече зеленчуци: по-леко храносмилане.'], [/^Разнообразие/, 'apple', 'Разнообразие', 'Различни зеленчуци и плодове всяка седмица.'], [/^Ежедневно движение/, 'steps', 'Ежедневно движение', 'Крачките са голяма част от изразходваната енергия.'],
];
export function scoreOf(p, energy) {
  const n = analyzeProfile(p, energy).currentHealthStatus.score, l = analyzeProfile({ ...p, clinical: [] }, energy).keyProblems;
  return { n, top: l.map((x) => { const r = TOP.find(([re]) => re.test(x.title)); return r ? { i: r[1], t: r[2], x: r[3], s: x.preventive ? 0 : x.severityValue >= 66 ? 2 : 1 } : null; }).filter(Boolean).slice(0, 4) };
}

/** редовете за екрана: стойност и нормалната ѝ граница */
export function labRows(a, now) {
  const l = labsOf(a, now); if (!l) return null;
  return { at: a.labAt, l: l.findings.map((f) => { const [lo, hi] = labRange(f.key, a.sex) || [null, null]; const own = a.labs[f.key], by = own.u ? own.v / f.value : 1, r1 = (x) => (x === null ? null : Math.round(x * by * 10) / 10);   // в единицата от бланката
    return { k: f.key, n: LAB_MARKERS[f.key].label.replace(/ \(.*\)/, ''), v: own.v, u: own.u || f.unit, lo: r1(lo), hi: r1(hi), s: f.status === 'normal' && (lo === null || f.value >= lo) && (hi === null || f.value <= hi) ? 0 : 1 }; }) };
}
