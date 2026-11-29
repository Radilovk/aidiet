/**
 * Server-side gamification analytics compression for admin client card (#AX v1).
 * Mirrors game-scoring.js logic (plan.html / game-analytics.html).
 */
// day-adherence.js е обикновен скрипт (и в браузъра): внася се заради глобалния NutriPlanDayAdherence —
// default import чупи модула в браузъра (client-card.js → контекстът на чата в plan.html).
import './day-adherence.js';
const DayAdh = { compute: (...a) => globalThis.NutriPlanDayAdherence.compute(...a) };
import './goal-focus.js';   // обикновен скрипт → глобалният NutriPlanGoalFocus (виж day-adherence.js по-горе)
const GoalFocus = {
  adherenceWeights: (...a) => globalThis.NutriPlanGoalFocus.adherenceWeights(...a),
  activityPolicy: (...a) => globalThis.NutriPlanGoalFocus.activityPolicy(...a),
  profileOf: (...a) => globalThis.NutriPlanGoalFocus.profileOf(...a),
};

const HEALTH_WEIGHTS = {
  engagement: 0.30,
  sleep: 0.22,
  balance: 0.18,
  activity: 0.18,
  water: 0.10,
  extraCals: 0.05,
};

const JUNK_MAX_POINTS = 20;
const JUNK_PENALTY_PER_MEAL = 7;

function zp(n) { return n < 10 ? `0${n}` : `${n}`; }

/** Клиентите са в България — денят се брои по софийско време, не по UTC на Worker-а. */
export const CLIENT_TIME_ZONE = 'Europe/Sofia';
const sofiaDate = new Intl.DateTimeFormat('en-CA', { timeZone: CLIENT_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
const sofiaHour = new Intl.DateTimeFormat('en-GB', { timeZone: CLIENT_TIME_ZONE, hour: '2-digit', hourCycle: 'h23' });

export function dateKey(d = new Date()) {
  return sofiaDate.format(d);
}

function localHour(d = new Date()) {
  return Number(sofiaHour.format(d)) || 0;
}

/** Ключ на деня, отместен с n дни (календарно, без часови зони). */
function shiftKey(key, n) {
  const [y, m, dd] = key.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, dd + n));
  return `${t.getUTCFullYear()}-${zp(t.getUTCMonth() + 1)}-${zp(t.getUTCDate())}`;
}

/** Слотове, които се броят за спазване на плана: без свободното хранене и сутрешната напитка. */
function planMealSlots(rec) {
  const freeKey = rec?.freeMeal?.mealKey || null;
  return getMealSlots(rec).filter((m) => m !== freeKey && !/^Напитка|^Свободно хранене/.test(m));
}

/**
 * Спазване на храненията за деня (0–100) — само ако денят има някаква отметка
 * или проверка; ден, който е само отворен, не е данни.
 */
function dayMealAdherence(rec) {
  if (!rec) return null;
  const slots = planMealSlots(rec);
  if (!slots.length) return null;
  const ticked = slots.filter((m) => rec.meals?.[m] === true).length;
  const touched = ticked > 0 || rec.morningCheck || rec.eveningCheck || (rec.extraMeals || []).length > 0;
  return touched ? Math.round(ticked / slots.length * 100) : null;
}

function emptyDayScore() {
  return { score: null, engPct: 0, junkCount: 0, calorieDelta: 0, calorieBalance: 'balanced' };
}

function getMealSlots(rec) {
  if (rec?.mealSlots?.length) return rec.mealSlots;
  return Object.keys(rec?.meals || {});
}

function getPlannedCalories(rec) {
  if (rec?.lockedPlannedCalories > 0) return rec.lockedPlannedCalories;
  return rec?.plannedCalories || null;
}

/**
 * @param {object|null} rec
 * @param {string} todayKey
 */
/** Активността на деня в % — същото правило като game-scoring.js (activityPctOf). */
export function activityPctOf(ec) {
  if (!ec) return null;
  if (ec.equivSteps > 0 && ec.stepTarget > 0) return Math.min(100, Math.round(ec.equivSteps / ec.stepTarget * 100));
  return ec.activityLevel != null ? Math.round((ec.activityLevel - 1) / 2 * 100) : null;
}

/** Ниска активност: под половината от целта (измерено) или „Ниско“ (отговор). */
function isLowActivity(ec) {
  if (!ec) return false;
  if (ec.equivSteps > 0 && ec.stepTarget > 0) return ec.equivSteps < ec.stepTarget * 0.5;
  return ec.activityLevel === 1;
}

export function calcDayScore(rec, todayKey) {
  if (!rec) return emptyDayScore();
  // Звездите — по храненията от плана (без свободното и напитката), както ангажираността.
  const meals = planMealSlots(rec);
  let mealPts = 0;
  const mealMax = meals.length * 10;

  meals.forEach((m) => {
    if (rec.meals[m] === true) mealPts += 10;
  });

  let junkCount = 0;
  let extraCalSum = 0;
  (rec.extraMeals || []).forEach((em) => {
    const isConsumed = !em.isAddedToPlan || em.countCalories !== false;
    if (em.isJunk && isConsumed) junkCount++;
    if (!(em.isAddedToPlan && !em.countCalories)) extraCalSum += (em.calories || 0);
  });

  const mealCalMap = rec.mealCalories || {};
  // A described free meal replaces the plan's estimate for its slot. The estimate stays
  // in plannedCalories, so the difference surfaces as honest surplus instead of
  // cancelling itself out — the free meal is bounded, not exempt.
  const freeMeal = (rec.freeMeal && rec.freeMeal.calories > 0) ? rec.freeMeal : null;
  let completedPlanCals = 0;
  meals.forEach((mt) => {
    if (rec.meals[mt] !== true) return;
    if (freeMeal && freeMeal.mealKey === mt) { completedPlanCals += freeMeal.calories; return; }
    if (mealCalMap[mt]) completedPlanCals += mealCalMap[mt];
  });
  const totalConsumed = completedPlanCals + extraCalSum;
  const planned = getPlannedCalories(rec);
  let excessCalories = false;
  let calorieBalance = 'balanced';
  let calorieDelta = 0;

  if (totalConsumed > 0 && planned && planned > 0) {
    const excessPct = (totalConsumed - planned) / planned;
    calorieDelta = Math.round(totalConsumed - planned);
    if (excessPct > 0.10) { excessCalories = true; calorieBalance = 'surplus'; }
    else if (excessPct > 0) { calorieBalance = 'surplus'; }
    else if (excessPct < -0.10 && completedPlanCals > 0 && (rec.morningCheck || rec.eveningCheck)) {
      const recDate = rec.date || todayKey;
      const dayIsDone = recDate < todayKey || localHour() >= 20;
      if (dayIsDone) calorieBalance = 'deficit';
    }
  } else if (extraCalSum > 0 && (!planned || planned === 0)) {
    calorieDelta = extraCalSum;
    if (extraCalSum > 200) { excessCalories = true; calorieBalance = 'surplus'; }
    else if (extraCalSum > 50) { calorieBalance = 'surplus'; }
  }

  const sleepPts = rec.morningCheck ? (rec.morningCheck.sleptWell ? 10 : 0) : null;
  const waterPts = rec.eveningCheck?.waterIntake != null ? (rec.eveningCheck.waterIntake ? 10 : 0) : null;
  const actPctDay = activityPctOf(rec.eveningCheck);
  const activityPts = actPctDay != null ? Math.round(actPctDay / 10) : null;
  const balancePts = rec.eveningCheck?.emotionalBalance != null ? ([0, 0, 5, 10][rec.eveningCheck.emotionalBalance] || 0) : null;
  const wellnessEarned = (sleepPts || 0) + (waterPts || 0) + (activityPts || 0) + (balancePts || 0);
  // Само отговорените въпроси са в знаменателя; петата звезда иска поне една проверка.
  const answered = [sleepPts, waterPts, activityPts, balancePts].filter((v) => v != null).length;
  const wellnessMax = answered * 10;

  const allMealsOk = meals.length > 0 && meals.every((m) => rec.meals[m] === true);
  const has5StarBlocker = !allMealsOk || excessCalories || answered === 0 ||
    (rec.morningCheck?.sleptWell === false) ||
    (rec.eveningCheck?.waterIntake === false) ||
    isLowActivity(rec.eveningCheck) ||
    (rec.eveningCheck?.emotionalBalance === 1) ||
    junkCount > 0;

  // Половината от ангажираността са спазените хранения от плана (без
  // свободното и сутрешната напитка) — същото число, по което се коригира планът.
  const planMeals = planMealSlots(rec);
  const done = planMeals.filter((m) => rec.meals[m] === true).length;
  const mealEngPct = planMeals.length > 0 ? (done / planMeals.length) * 50 : 0;
  const mornEngPct = rec.morningCheck ? 15 : 0;
  const eveEngPct = (rec.eveningCheck && (
    rec.eveningCheck.activityLevel != null ||
    rec.eveningCheck.emotionalBalance != null ||
    rec.eveningCheck.waterIntake != null
  )) ? 15 : 0;
  const hasAnyEngagement = mealEngPct > 0 || mornEngPct > 0 || eveEngPct > 0 || junkCount > 0;
  const junkPct = hasAnyEngagement ? Math.max(0, JUNK_MAX_POINTS - junkCount * JUNK_PENALTY_PER_MEAL) : 0;
  const engPct = Math.round(mealEngPct + mornEngPct + eveEngPct + junkPct);

  const totalMax = mealMax + wellnessMax;
  const totalEarned = mealPts + wellnessEarned;
  const hasAnyActivity = totalEarned > 0 || meals.length > 0;
  let score = null;

  if (totalMax > 0 && hasAnyActivity) {
    const pct = totalEarned / totalMax;
    if (pct >= 1.00 && !has5StarBlocker) score = 5;
    else if (pct >= 0.80) score = 4;
    else if (pct >= 0.55) score = 3;
    else if (pct >= 0.30) score = 2;
    else if (pct > 0) score = 1;
    if (score === 5 && has5StarBlocker) score = 4;
    // A single slip already costs the top tier via has5StarBlocker. Only a compound,
    // repeated deviation drops further: when one biscuit scores the same as a collapsed
    // day, there is no reason left to stop at one biscuit.
    if (score != null && score > 3 && junkCount > 1 && excessCalories) score = 3;
  }

  return { score, engPct, junkCount, calorieDelta, calorieBalance, excessCalories };
}

export function computeHealthIndex(m) {
  let healthScore = 0;
  let totalWeight = HEALTH_WEIGHTS.engagement;
  healthScore += (m.engagementPct || 0) * HEALTH_WEIGHTS.engagement;

  if (m.sleepPct != null) { healthScore += m.sleepPct * HEALTH_WEIGHTS.sleep; totalWeight += HEALTH_WEIGHTS.sleep; }
  if (m.balancePct != null) { healthScore += m.balancePct * HEALTH_WEIGHTS.balance; totalWeight += HEALTH_WEIGHTS.balance; }
  if (m.actPct != null) { healthScore += m.actPct * HEALTH_WEIGHTS.activity; totalWeight += HEALTH_WEIGHTS.activity; }
  if (m.waterPct != null) { healthScore += m.waterPct * HEALTH_WEIGHTS.water; totalWeight += HEALTH_WEIGHTS.water; }

  // Извънплановите калории на ден (средно за записаните дни): 0 → 100, 350+ kcal/ден → 0.
  const perDay = m.extraCalsPerDay ?? ((m.totalExtraCals || 0) / 7);
  const extraCalsWeight = Math.max(0, 100 - Math.round(perDay / 350 * 100));
  healthScore += extraCalsWeight * HEALTH_WEIGHTS.extraCals;
  totalWeight += HEALTH_WEIGHTS.extraCals;

  return Math.round(Math.max(0, Math.min(100, healthScore / totalWeight)));
}

function buildLast7Days(allData, todayKey) {
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const key = shiftKey(todayKey, -i);
    days.push({ key, rec: allData?.[key] || null });
  }
  return days;
}

function pctAvg(values) {
  const valid = values.filter((v) => v != null);
  return valid.length ? Math.round(valid.reduce((a, b) => a + b, 0) / valid.length) : null;
}

function calcStreak(days, todayKey) {
  let streak = 0;
  let streakStart = days.length - 1;
  if (streakStart >= 0 && days[streakStart].key === todayKey &&
      (!days[streakStart].rec || calcDayScore(days[streakStart].rec, todayKey).score == null)) {
    streakStart--;
  }
  for (let si = streakStart; si >= 0; si--) {
    const sc = days[si].rec ? calcDayScore(days[si].rec, todayKey).score : null;
    if (sc != null && sc >= 4) streak++;
    else break;
  }
  return streak;
}

function compactDayLine(d, todayKey) {
  if (!d.rec) return `${d.key.slice(5)}:—`;
  const s = calcDayScore(d.rec, todayKey);
  const bal = s.calorieBalance === 'surplus' ? '+' : s.calorieBalance === 'deficit' ? '-' : '=';
  return `${d.key.slice(5)}:${s.score ?? '—'}/${s.engPct}/${s.junkCount}/${bal}${Math.abs(s.calorieDelta)}`;
}

/**
 * Build compact analytics summary from raw gameData.
 * @param {Record<string, object>} gameData
 * @param {object} [gameWeeklyAI]
 */
/**
 * Личните тежести и правилото за движение за спазването на деня (същото като на телефона):
 * goal-focus.js → adherenceWeights / activityPolicy от профила на клиента.
 * С историята на дните (gameData) тежестите следват и реалните данни от последните 14 дни.
 * @param {object|null} userData
 * @param {Record<string, object>|null} [gameData]
 * @param {string} [todayKey]
 */
export function adherenceOptions(userData, gameData = null, todayKey = dateKey()) {
  if (!userData || typeof userData !== 'object') return {};
  try {
    return { weights: GoalFocus.adherenceWeights(userData, gameData, todayKey).weights, policy: GoalFocus.activityPolicy(userData), group: GoalFocus.profileOf(userData).group };
  } catch (_) { return {}; }
}

/**
 * Спазване на целия план за седмицата — както го вижда клиентът в Напредък (day-adherence.js):
 * последните 7 завършени дни (днешният — след вечерната проверка), ден без запис = 0, от първия запис нататък.
 * @param {Record<string, object>} gameData
 * @param {object} [opts] adherenceOptions(userData)
 * @param {string} [todayKey]
 */
export function weekPlanAdherence(gameData = {}, opts = {}, todayKey = dateKey()) {
  const keys = Object.keys(gameData || {}).filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k) && gameData[k]).sort();
  if (!keys.length) return null;
  const today = gameData[todayKey];
  const closed = !!(today && today.eveningCheck && today.eveningCheck.ts);
  const y = new Date(todayKey + 'T12:00:00'); y.setDate(y.getDate() - 1);
  const endKey = closed ? todayKey : dateKey(y);
  const days = buildLast7Days(gameData, endKey).filter((d) => d.key >= keys[0]);
  if (!days.length) return null;
  const sum = days.reduce((s, d) => s + (d.rec ? (DayAdh.compute(d.rec, { todayKey, key: d.key, ...opts })?.pct || 0) : 0), 0);
  return Math.round(sum / days.length);
}

export function buildAnalyticsSummary(gameData = {}, gameWeeklyAI = {}, opts = {}) {
  const todayKey = dateKey();
  const days = buildLast7Days(gameData, todayKey);
  const weekScores = days.map((d) => (d.rec ? calcDayScore(d.rec, todayKey) : null));
  const validScores = weekScores.filter((s) => s?.score != null);
  const avgScore = validScores.length
    ? Math.round(validScores.reduce((a, s) => a + s.score, 0) / validScores.length * 10) / 10
    : null;

  // Average over the days actually recorded, not over a fixed 7. Dividing by 7 made a
  // flawless first week read as ~43% adherence, which then tripped the "< 50%" rule and
  // forced an adaptation on every new client. How many days were recorded is reported
  // separately as daysRecorded, so the model can weigh the sample size itself.
  const engForAvg = days.filter((d) => d.rec).map((d) => calcDayScore(d.rec, todayKey).engPct);
  const engagementPct = engForAvg.length
    ? Math.round(engForAvg.reduce((a, b) => a + b, 0) / engForAvg.length)
    : 0;

  const extraCalsByDay = days.map((d) => {
    if (!d.rec?.extraMeals) return 0;
    return d.rec.extraMeals.reduce((s, em) => {
      if (em.isAddedToPlan && !em.countCalories) return s;
      return s + (em.calories || 0);
    }, 0);
  });
  const totalExtraCals = extraCalsByDay.reduce((s, v) => s + v, 0);

  // Само завършени дни с поне половината хранения отметнати: неотметнато не значи неизядено.
  const calBalanceByDay = days.map((d) => {
    const adh = d.key < todayKey ? dayMealAdherence(d.rec) : null;
    return adh != null && adh >= 50 ? calcDayScore(d.rec, todayKey).calorieDelta : 0;
  });
  const netCalBalance = calBalanceByDay.reduce((s, v) => s + v, 0);

  // Спазване на храненията (отметнати / планирани, без свободното и напитката) —
  // това е числото за седмичното решение; ангажираността е отделен показател.
  // Днешният ден още не е свършил: недоотметнатата вечеря не е пропусната вечеря.
  // Влиза само ако вече е изцяло отметнат (оттам нагоре няма накъде).
  const mealAdh = days.map((d) => {
    const v = dayMealAdherence(d.rec);
    return d.key < todayKey || v === 100 ? v : null;
  }).filter((v) => v != null);
  const mealAdherence = mealAdh.length ? Math.round(mealAdh.reduce((a, b) => a + b, 0) / mealAdh.length) : null;

  const sleepByDay = days.map((d) => (
    d.rec?.morningCheck?.sleptWell != null ? (d.rec.morningCheck.sleptWell ? 100 : 0) : null
  ));
  const balanceByDay = days.map((d) => (
    d.rec?.eveningCheck?.emotionalBalance != null
      ? Math.round((d.rec.eveningCheck.emotionalBalance - 1) / 2 * 100) : null
  ));
  const actByDay = days.map((d) => activityPctOf(d.rec?.eveningCheck));
  const waterByDay = days.map((d) => (
    d.rec?.eveningCheck?.waterIntake != null ? (d.rec.eveningCheck.waterIntake ? 100 : 0) : null
  ));

  const calAdherencePct = (() => {
    const vals = [];
    days.forEach((d) => {
      if (!d.rec) return;
      const mealCalMap = d.rec.mealCalories || {};
      const dayFreeMeal = (d.rec.freeMeal && d.rec.freeMeal.calories > 0) ? d.rec.freeMeal : null;
      const mealSlots = getMealSlots(d.rec);
      const consumed = mealSlots.reduce((sum, mt) => {
        if (!d.rec.meals[mt]) return sum;
        if (dayFreeMeal && dayFreeMeal.mealKey === mt) return sum + dayFreeMeal.calories;
        return sum + (mealCalMap[mt] || 0);
      }, 0);
      const extra = (d.rec.extraMeals || []).reduce((sum, em) => {
        if (em.isAddedToPlan && !em.countCalories) return sum;
        return sum + (em.calories || 0);
      }, 0);
      const total = consumed + extra;
      const plan = getPlannedCalories(d.rec);
      // Симетрично: 10% над плана тежи колкото 10% под него (таванът 100 криеше излишъка).
      if (total > 0 && plan) vals.push(Math.max(0, 100 - Math.round(Math.abs(total / plan - 1) * 100)));
    });
    return vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
  })();

  let junk7 = 0;
  days.forEach((d) => {
    (d.rec?.extraMeals || []).forEach((em) => {
      const isConsumed = !em.isAddedToPlan || em.countCalories !== false;
      if (em.isJunk && isConsumed) junk7++;
    });
  });

  const pastScores = weekScores.slice(0, -1);
  const firstHalf = pastScores.slice(0, Math.floor(pastScores.length / 2)).filter((s) => s?.score != null);
  const lastHalf = pastScores.slice(Math.ceil(pastScores.length / 2)).filter((s) => s?.score != null);
  let trend = 'flat';
  if (lastHalf.length && firstHalf.length) {
    const lh = lastHalf.reduce((a, s) => a + s.score, 0) / lastHalf.length;
    const fh = firstHalf.reduce((a, s) => a + s.score, 0) / firstHalf.length;
    if (lh > fh + 0.3) trend = 'up';
    else if (fh > lh + 0.3) trend = 'down';
  }

  const healthIndex = computeHealthIndex({
    engagementPct,
    sleepPct: pctAvg(sleepByDay),
    balancePct: pctAvg(balanceByDay),
    actPct: pctAvg(actByDay),
    waterPct: pctAvg(waterByDay),
    totalExtraCals,
    extraCalsPerDay: totalExtraCals / Math.max(1, days.filter((d) => d.rec).length),
  });

  const daysWithData = days.filter((d) => d.rec).length;
  if (daysWithData === 0) {
    return {
      status: 'empty',
      daysRecorded: 0,
      syncedAt: new Date().toISOString(),
    };
  }

  return {
    status: 'active',
    healthIndex,
    avgScore,
    streak: calcStreak(days, todayKey),
    adherence: engagementPct,
    // спазването на целия план, както го вижда клиентът (личните тежести); adherence — за правилата
    planAdherence: weekPlanAdherence(gameData, opts, todayKey),
    mealAdherence,
    mealDays: mealAdh.length,
    calAdherence: calAdherencePct,
    junk7,
    netCalBalance,
    trend,
    daysRecorded: daysWithData,
    dimensions: {
      eng: engagementPct,
      slp: pctAvg(sleepByDay),
      bal: pctAvg(balanceByDay),
      act: pctAvg(actByDay),
      wtr: pctAvg(waterByDay),
    },
    last7: days.map((d) => compactDayLine(d, todayKey)).join('|'),
    weeklyAI: {
      lastRun: gameWeeklyAI.lastRun || null,
      nextDue: gameWeeklyAI.nextDue || null,
      lastSummary: gameWeeklyAI.lastSummary || gameWeeklyAI.summary || null,
    },
    syncedAt: new Date().toISOString(),
  };
}

/**
 * Serialize analytics object to #AX v1 card line block.
 * @param {object|null} analytics
 */
export function serializeAnalyticsBlock(analytics) {
  if (!analytics || analytics.status === 'empty') {
    return '#AX v1 status=empty|note=няма_записани_дни';
  }
  if (analytics.status !== 'active') {
    return '#AX v1 status=pending|note=аналитичен_модул_не_синхронизиран';
  }
  const dim = analytics.dimensions || {};
  const lines = [
    '#AX v1 status=active',
    // days=N/7 is the denominator behind avg and adh — without it the model cannot tell a
    // solid week from two recorded days and has to guess at the confidence of the numbers.
    `days=${analytics.daysRecorded}/7|hi=${analytics.healthIndex}|avg=${analytics.avgScore ?? '—'}|str=${analytics.streak}|adh=${analytics.adherence}|pa=${analytics.planAdherence ?? '—'}|meal=${analytics.mealAdherence ?? '—'}`,
    `cal=${analytics.calAdherence ?? '—'}|junk7=${analytics.junk7}|net=${analytics.netCalBalance}|tr=${analytics.trend}`,
    `dim|eng=${dim.eng ?? '—'}|slp=${dim.slp ?? '—'}|bal=${dim.bal ?? '—'}|act=${dim.act ?? '—'}|wtr=${dim.wtr ?? '—'}`,
    `d7|${analytics.last7}`,
    analytics.syncedAt ? `sync=${analytics.syncedAt.slice(0, 10)}` : '',
  ];
  const wai = analytics.weeklyAI;
  if (wai?.nextDue) lines.push(`revDue=${wai.nextDue.slice(0, 10)}`);
  if (wai?.lastSummary) lines.push(`rev=${String(wai.lastSummary).replace(/\|/g, '/').slice(0, 280)}`);
  return lines.filter(Boolean).join('\n');
}
