/**
 * Пренасяне в самостоятелното приложение Nutriin (settings.menuMove): отговорите, измерванията и изследванията на клиента →
 * пратка за handoff.js („nutriin_menu“), от която въпросникът на Nutriin се попълва сам. Тръгва само по искане на клиента,
 * от неговия вход; пази се 30 дни под еднократен ключ. Известното не се пита втори път, здравето и алергиите се потвърждават.
 * Не тръгват: телефонът, ПИН-ът, съобщенията, данните от Apple Health / Health Connect (новото приложение пита телефона само).
 */
import { menuUserData, stopsOf } from './menu.js';

const GROUP = { 'Сърдечно-съдови_детайл': 'Сърдечно-съдови заболявания', 'Метаболитни_детайл': 'Метаболитни нарушения', 'Храносмилателни_детайл': 'Храносмилателни проблеми', 'Ендокринни_детайл': 'Ендокринни заболявания', 'Автоимунно': 'Автоимунни заболявания' };
const NAMES = { 'Хипертония': 'Хипертония (високо кръвно налягане)', 'СПКЯ': 'Синдром на поликистозните яйчници' };   // as the questionnaire of Nutriin writes them
const GOALS = { 'Мускулна маса': 'Стягане и оформяне на тялото', 'Поддържане': 'Подобряване на здравето' };
const COPY = ['gender', 'age', 'height', 'weight', 'lossKg', 'sleepHours', 'sleepInterrupt', 'dailyActivityLevel', 'stressLevel', 'sportActivity', 'waterIntake', 'drinksSweet', 'drinksAlcohol', 'overeatingFrequency', 'foodCravings', 'foodTriggers', 'eatingHabits', 'compensationMethods', 'dietPreference', 'dietLove'];

/** the questionnaire of Nutriin, answered from ours */
export function answersFor(a, { name = '', email = '', w = 0 } = {}, now = Date.now()) {
  const d = menuUserData({ ...a, ph: undefined }, { ...(w ? { w } : {}) }, now), out = /** @type {Record<string, any>} */ ({});
  for (const k of COPY) if (d[k] !== undefined && d[k] !== '' && !(Array.isArray(d[k]) && !d[k].length)) out[k] = d[k];
  if (name) out.name = name;
  if (email) out.email = email;
  const goal = [].concat(d.goal).map((g) => GOALS[g] || g); out.goal = [...new Set(goal)];
  const health = d.medicalConditions.filter((c) => c !== 'Алергии и хранителна непоносимост'), rest = [];
  for (const [k, g] of Object.entries(GROUP)) {
    const l = (d['medicalConditions_' + k] || []).map((x) => NAMES[x] || x);
    if (!l.length) continue;
    health.push(g); out['healthConditions_' + g] = l[0]; rest.push(...l.slice(1));   // one of each group has a place there; the others go to the notes
  }
  const intol = d['medicalConditions_Алергии'] || '', stop = stopsOf(a);
  if (intol) { health.push('Алергии и хранителна непоносимост'); out['healthConditions_Алергии и хранителна непоносимост'] = intol; }
  if (stop.length) { health.push('Друго'); out.healthConditions_other = stop.join(', '); }
  if (health.length) out.healthConditions = health;
  const not = [intol, a.avoid].filter(Boolean).join(', '); if (not) out.dietDislike = not;
  out.medications = a.meds ? 'Да' : 'Не'; if (a.meds) out.medicationsDetails = a.meds;
  const notes = [a.note, rest.length ? `Има и: ${rest.join(', ')}` : ''].filter(Boolean).join('. '); if (notes) out.additionalNotes = notes;
  return out;
}

/** @param {{ a: any, scale: any[], weeks: any[], client: { name?: string, email?: string }, w?: number }} x */
export function parcelOf({ a, scale = [], weeks = [], client, w = 0 }, now = Date.now()) {
  return { source: 'nutriin_menu', completedAt: new Date(now).toISOString(), answers: answersFor(a, { name: client.name, email: client.email, w }, now),
    body: scale.slice(-40).map(({ t, w: kg, fat, mus, visc, water }) => ({ t, w: kg, fat, mus, visc, water })),
    labs: a.labs ? { at: a.labAt, list: Object.entries(a.labs).map(([k, v]) => ({ k, v: v.v, u: v.u || '' })) } : null, weeks: weeks.length };
}
