/**
 * KA-TRAINER — самостоятелен Cloudflare Worker за AI тренировъчни планове.
 *
 * Проектиран за максимална икономичност:
 *   - 1 AI заявка = 1 цял седмичен план (с прекомпютнати алтернативи за всяко
 *     упражнение, така че смяната на упражнение е 0 заявки към бекенда).
 *   - Upgrade/downgrade на сложност = детерминистични правила в клиента (0 заявки).
 *   - Базата с упражнения се тегли еднократно, компактира се и се кешира в KV +
 *     в паметта на isolate-а — matching-ът е изцяло локален, без външни API.
 *   - Медията (GIF/thumbnail) се сервира директно от CDN, не минава през Worker-а.
 *   - AI треньорът (чат) праща само компактен контекст (~600 токена) + последните
 *     няколко съобщения, с дневен лимит в KV.
 *   - Mini-RAG: харкодирани експертни насоки, извличани по тагове от профила —
 *     в промпта влизат само релевантните, не всички.
 *
 * Endpoints:
 *   GET  /api/health           — статус
 *   POST /api/plan/generate    — генерира план от отговорите на въпросника (1 AI заявка)
 *   GET  /api/plan/:id         — връща съхранен план (с актуални преводи от индекса)
 *   POST /api/coach            — AI персонален треньор (чат)
 *   GET  /api/exercises/search — търсене по дума+синоними и филтри (equipment/target/modality/diff/gf/gm); ползва се и от admin picker-а
 *   GET  /api/admin/fitplan/guidelines — админ: зарежда насоки за mini-RAG
 *   POST /api/admin/fitplan/guidelines — админ: записва насоки в KV
 *   POST /api/fitplan/consultation — скрит въпросник (консултация)
 *   GET  /api/admin/fitplan/consultations — админ: списък консултации
 *   GET  /api/admin/fitplan/consult-config — админ: линк с токен
 *   GET/POST /api/admin/fitplan/client-programs — админ: клиентски програми
 *   GET  /api/admin/fitplan/client-programs/:id/plan — админ: структуриран план за редактор
 *   POST /api/admin/fitplan/client-programs/:id/plan — админ: запис на ръчно редактиран план (без AI)
 *   GET  /api/admin/fitplan/client-programs/:id/plan/history — админ: версии на плана (KV snapshots)
 *   POST /api/admin/fitplan/client-programs/:id/plan/restore — админ: възстановяване на версия
 *   POST /api/admin/fitplan/translate-exercises — партида превод + KV индекс (resilient batches)
 *   GET/POST /api/admin/fitplan/classify-exercises — EFP класификация (diff/gf/gm) + KV индекс
 *   GET/PUT /api/admin/fitplan/exercise-catalog — редактируем каталог (метаданни + BG имена)
 *   GET/POST /api/admin/fitplan/exercise-catalog/export|import — експорт/импорт на каталога
 *
 * Bindings / vars (wrangler.toml + secrets):
 *   FITNESS_KV            — KV namespace (кеш на индекса, планове, rate limits)
 *   GEMINI_API_KEY        — secret, основен доставчик
 *   DEEPSEEK_API_KEY      — secret, DeepSeek (deepseek-flash): първи за плана (сглобяване по каталога в JSON —
 *                           ~5–6× по-евтин изход), резерва за чата; виж callAI
 *   DEEPSEEK_MODEL        — по избор (default deepseek-flash)
 *   OPENAI_API_KEY        — secret, fallback
 *   GEMINI_MODEL          — по избор (default gemini-3.6-flash; важи и за превода/класификацията)
 *   OPENAI_MODEL          — по избор (default gpt-4o-mini)
 *   EXERCISE_DATASET_URL  — по избор, override на URL на базата
 *   MEDIA_BASE_URL        — по избор, override на CDN базата за медия
 *   GEN_DAILY_LIMIT       — по избор (default 12 генерации/ден/IP)
 *   CHAT_DAILY_LIMIT      — по избор (default 30 съобщения/ден/план)
 */

import { localizeExerciseDisplayName, sanitizeBgText, sanitizePlanBulgarian } from './exercise-labels-bg.js';
import { buildTrainingProgram, ENGINE_VERSION } from './program-engine.js';
import { resolveGeminiModel, noThinking } from '../gemini-models.js';
import { resolveDeepSeekModel } from '../deepseek-models.js';
import { QUESTIONNAIRE_EQUIPMENT_MAP, EQUIPMENT_PICKER_OPTION } from './equipment-groups.js';
import { expandApparatusIds, passesApparatusFilter } from './equipment-apparatus.js';
import {
  buildPlanSystemInstruction,
  COMPACT_PLAN_RETRY_HINT,
  GENDER_FIT_RETRY_HINT,
  CONSTRAINT_RETRY_HINT,
  EQUIPMENT_RETRY_HINT,
  PLAN_RESPONSE_SCHEMA,
  PLAN_SYSTEM_ASSEMBLY,
  STRICT_ASSEMBLY_RETRY_HINT,
} from './plan-prompts.js';
import {
  WORKER_CLASSIFY_BATCH_SIZE,
  classifyBatchResilient,
  classificationStats,
  listPendingClassifications,
  DEFAULT_CLASSIFY_MODEL,
} from './exercise-classify-batch.js';
import {
  EXERCISE_METADATA_KV_KEY,
  effectiveKvMetadata,
  mergeMetadataStores,
  buildExerciseCatalogSnippet,
  computeExerciseFacets,
  exerciseProfileFromAnswers,
  exerciseProfileFromContext,
  fitsExerciseProfile,
  filterExercises,
  inferExerciseModality,
  modalityMatchesDay,
  mergeExerciseMetadata,
  passesEquipment,
  pickPreferredExercise,
  isSameAlternativeFamily,
  compareExercisePreference,
  compareAlternativeCloseness,
  searchExerciseIndex,
} from './exercise-metadata.js';
import { passesGearFilter, passesBeginnerSafety } from './exercise-tags.js';
import { isGenderDuplicateExerciseName } from './exercise-name-bg.js';
import {
  buildCatalogFromIndex,
  buildCatalogRecord,
  exportCatalogPayload,
  filterCatalogRecords,
  importCatalogPayload,
  normalizeCatalogPatch,
  applyCatalogPatchToStores,
  paginateCatalogRecords,
} from './exercise-catalog.js';
import { mergeExerciseTranslation } from './exercise-translations.js';
import {
  EXERCISE_TRANSLATIONS_KV_KEY,
  DEFAULT_BATCH_SIZE,
  DEFAULT_TRANSLATE_MODEL,
  WORKER_BATCH_SIZE,
  buildTranslateUserPayload,
  chunkBatches,
  fetchExerciseDataset,
  listPendingExercises,
  normalizeBatchResult,
  translationStats,
  translateBatchResilient,
} from './exercise-translate-batch.js';
import { normalizeText, tokenize, tokenOverlapScore, exerciseMatchesBodyHint } from './normalize.js';
import { buildProfileSummary } from './profile-summary.js';
import {
  GUIDELINE_CHUNKS,
  MAX_FOUNDATION_CHARS,
  MAX_GUIDELINE_ITEMS,
  MAX_GUIDELINE_CHARS,
  MAX_ARCHITECTURE_ITEMS,
  MAX_ARCHITECTURE_CHARS,
  buildTagsFromAnswers,
  extractTagsFromText,
  resolveGuidelineLayers,
  capGuidelineTexts,
  selectGuidelines,
  selectGuidelinesFromBrief,
  buildAdminPlanUserPrompt,
  buildBriefIdentityBlock,
  preparePlanGeneration,
  parseAdminBriefConstraints,
  allowedEquipmentFromBrief,
  auditPlanGenderFit,
  auditPlan,
  auditPlanConstraints,
  auditPlanSessionStructure,
  auditPlanExerciseProfile,
  auditRetryHint,
  classifySchemeInput,
  isStructuredScheme,
  buildTrainerSystemAddon,
  parseChunkTags,
  shouldIncludeAdminChunk,
  expandEquipmentAnswers,
  equipmentHintTokensFromText,
  constraintsFromAnswers,
  hasClientScheme,
  mergeAllowedEquipment,
  isStrictAssembly,
} from './plan-generation.js';
import {
  archiveClientProgramPlan,
  formatPlanHistoryEntry,
  getClientProgramPlanRevision,
  loadPlanHistoryIndex,
  PLAN_HISTORY_SOURCE_LABELS,
} from './plan-history.js';

export {
  normalizeText,
  tokenize,
  tokenOverlapScore,
  buildProfileSummary,
  GUIDELINE_CHUNKS,
  MAX_FOUNDATION_CHARS,
  MAX_GUIDELINE_ITEMS,
  MAX_GUIDELINE_CHARS,
  MAX_ARCHITECTURE_ITEMS,
  MAX_ARCHITECTURE_CHARS,
  buildTagsFromAnswers,
  extractTagsFromText,
  resolveGuidelineLayers,
  capGuidelineTexts,
  selectGuidelines,
  selectGuidelinesFromBrief,
  buildAdminPlanUserPrompt,
  buildBriefIdentityBlock,
  preparePlanGeneration,
  parseAdminBriefConstraints,
  allowedEquipmentFromBrief,
  auditPlanGenderFit,
  auditPlan,
  auditPlanConstraints,
  auditPlanSessionStructure,
  auditPlanExerciseProfile,
  auditRetryHint,
  classifySchemeInput,
  isStructuredScheme,
  GENDER_FIT_RETRY_HINT,
  CONSTRAINT_RETRY_HINT,
  EQUIPMENT_RETRY_HINT,
  buildTrainerSystemAddon,
  parseChunkTags,
  shouldIncludeAdminChunk,
  constraintsFromAnswers,
  hasClientScheme,
  mergeAllowedEquipment,
  isStrictAssembly,
};

// ============================================================================
// Константи
// ============================================================================

// Планът и чатът на треньора: 3.6 Flash — програмата е сложна (схема, натоварване, безопасност),
// а заявките са редки (GEN_DAILY_LIMIT). Преводът и класификацията на упражненията остават на
// Flash-Lite (DEFAULT_TRANSLATE_MODEL / DEFAULT_CLASSIFY_MODEL).
const DEFAULT_GEMINI_MODEL = 'gemini-3.6-flash';
const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';

// Упражнения: bryllim/workout-guide (302 × 3 SVG кадъра) + Everkinetic стъпки — CC BY-SA 4.0,
// позволява комерсиална употреба с посочване на автора. Кадрите се сервират от jsDelivr,
// закачени към commit (виж scripts/import-workout-guide.mjs → WG_COMMIT).
const DEFAULT_MEDIA_BASE = 'https://cdn.jsdelivr.net/gh/bryllim/workout-guide@aac599224bb9780305239607ef98540b7e0ce389/packages/workout-guide/assets/';

// v2: loadExerciseMetadata вече слива bundled класификация с KV (виж по-долу) —
// смяна на ключа изчиства стар кеш, изграден преди тази поправка (иначе 30-дневния
// TTL би задържал грешно недоклассифицирани записи чак до естествения му изтек).
// v3: детерминистичен класификатор EFP v3 (exercise-classifier.js) в bundled данните.
// v4: нова база (workout-guide) — старият кеш е с други id-та.
const EXERCISE_INDEX_KV_KEY = 'exidx:v4';
const EXERCISE_INDEX_TTL = 60 * 60 * 24 * 30; // 30 дни; при промяна на схемата — нов ключ
const PLAN_TTL = 60 * 60 * 24 * 90;           // планът живее 90 дни в KV

function clientPlanLinkPath(planId, planEditedAt) {
  if (!planId) return null;
  const base = `fitness/app.html?plan=${planId}`;
  return planEditedAt ? `${base}&rv=${encodeURIComponent(planEditedAt)}` : base;
}
const MATCH_THRESHOLD = 0.35;                 // под този score → fallback по категория
const MAX_ALTERNATIVES = 3;
const MAX_CHAT_HISTORY = 6;                   // последните 3 разменени реплики
const MAX_CHAT_MESSAGE_CHARS = 600;
const MAX_INSTRUCTION_CHARS = 1200;

// Admin mini-RAG: foundation + tagged chunks в KV (не в system prompt)
export const ADMIN_GUIDELINES_KV_KEY = 'admin:guidelines';
export const CONSULT_CONFIG_KV_KEY = 'admin:fitplan-consult';
export const CONSULTATIONS_LIST_KV_KEY = 'fitplan_consultations_list';
export const CLIENT_PROGRAMS_LIST_KV_KEY = 'fitplan_client_programs_list';
export const MAX_CONSULTATIONS = 200;
export const MAX_CLIENT_PROGRAMS = 100;
export const MAX_CLIENT_PROFILE_CHARS = 8000;
export const MAX_EXAMPLE_SCHEME_CHARS = 10000;
export const MAX_ADMIN_CHUNKS = 24;
const ADMIN_GUIDELINES_CACHE_TTL = 5 * 60 * 1000;

let adminGuidelinesCache = null;
let adminGuidelinesCacheTime = 0;

// Кеш в паметта на isolate-а — живее между заявките в рамките на един worker
// instance. Първата заявка след cold start чете от KV; всички следващи са безплатни.
let memoryIndex = null;

// ============================================================================
// Помощни: CORS / JSON отговори
// ============================================================================

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Secret',
};

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS, ...extraHeaders },
  });
}

function errorResponse(message, status = 400, code = 'error') {
  return jsonResponse({ success: false, code, message }, status);
}

// ============================================================================
// Нормализация и token matching (Част 2 от спецификацията)
// ============================================================================

/**
 * Намира най-добрия запис в индекса за подадено canonicalName + hints.
 * Bonus от hints разграничава близки имена (Bench Press с щанга vs с дъмбели).
 * Връща { entry, score, usedFallback } или null ако базата е празна.
 */
export function matchExercise(index, {
  canonicalName, equipmentHint, bodyPart, allowedEquipment = null, allowedGear = null, exerciseProfile = null, pickedApparatus = null,
}) {
  if (!index || !index.length) return null;

  const queryTokens = tokenize(canonicalName);
  const equipNorm = normalizeText(equipmentHint);
  const bodyHint = normalizeText(bodyPart);

  const passesFilters = (entry) =>
    !isGenderDuplicateExerciseName(entry?.name)
    && passesEquipment(entry, allowedEquipment)
    && passesApparatusFilter(entry, pickedApparatus)
    && passesGearFilter(entry, allowedGear)
    && (!exerciseProfile || fitsExerciseProfile(entry, exerciseProfile))
    && (!exerciseProfile || passesBeginnerSafety(entry, exerciseProfile));

  const scored = [];

  for (const entry of index) {
    if (!passesFilters(entry)) continue;
    let score = tokenOverlapScore(queryTokens, entry.tokens);
    if (score === 0) continue;
    if (equipNorm && entry.equipNorm && (entry.equipNorm.includes(equipNorm) || equipNorm.includes(entry.equipNorm))) {
      score += 0.15;
    }
    if (bodyHint) {
      if (exerciseMatchesBodyHint(bodyPart, entry)) score += 0.1;
      else score -= 0.25;
    }
    scored.push({ entry, score });
  }

  scored.sort((a, b) => b.score - a.score);

  if (scored.length && scored[0].score >= MATCH_THRESHOLD) {
    const bestScore = scored[0].score;
    const ties = scored
      .filter((s) => s.score >= bestScore - 0.02)
      .map((s) => s.entry);
    const best = pickPreferredExercise(ties, exerciseProfile) || scored[0].entry;
    return { entry: best, score: Math.min(1, Number(bestScore.toFixed(3))), usedFallback: false };
  }

  const fallbackPool = index.filter((e) =>
    passesFilters(e)
    && bodyHint && exerciseMatchesBodyHint(bodyPart, e)
    && (!equipNorm || e.equipNorm === equipNorm)
  );
  const withOverlap = fallbackPool.filter((e) => tokenOverlapScore(queryTokens, e.tokens) > 0);
  const hadStrongNameCandidate = index.some((e) => tokenOverlapScore(queryTokens, e.tokens) >= 0.5);
  const pool = withOverlap.length
    ? withOverlap
    : (hadStrongNameCandidate && !scored.length ? fallbackPool : []);
  const fallback = pickPreferredExercise(pool, exerciseProfile)
    || pool.find(Boolean);
  const broadPool = (hadStrongNameCandidate && !scored.length)
    ? index.filter((e) => passesFilters(e) && bodyHint && exerciseMatchesBodyHint(bodyPart, e))
    : [];
  const broadFallback = pickPreferredExercise(broadPool, exerciseProfile) || broadPool.find(Boolean);
  const resolvedFallback = fallback || broadFallback;

  if (resolvedFallback) return { entry: resolvedFallback, score: 0, usedFallback: true };
  if (bodyHint) {
    if (scored.length) {
      const top = scored[0];
      const nameScore = tokenOverlapScore(queryTokens, top.entry.tokens);
      const minName = queryTokens.length === 1 ? 0.3 : 0.5;
      if (nameScore >= minName) {
        const entry = pickPreferredExercise([top.entry], exerciseProfile) || top.entry;
        return { entry, score: Math.min(1, Number(nameScore.toFixed(3))), usedFallback: true };
      }
    }
    return null;
  }
  const weakBest = scored[0]?.entry;
  return weakBest
    ? { entry: pickPreferredExercise([weakBest], exerciseProfile) || weakBest, score: Math.min(1, Number(scored[0].score.toFixed(3))), usedFallback: true }
    : null;
}

/**
 * Алтернативи за замяна: същата целева мускулна група, само с наличното
 * оборудване, различно упражнение. Връща до `limit` записа, като предпочита
 * разнообразие в оборудването (за да има смислен избор при замяна).
 */
export function findAlternatives(index, matchedEntry, {
  allowedEquipment = null, equipmentFilter = null, limit = MAX_ALTERNATIVES, excludeIds = [], exerciseProfile = null, sessionType = null, pickedApparatus = null,
} = {}) {
  if (!index || !matchedEntry) return [];
  const equipFilter = equipmentFilter || allowedEquipment;
  const exclude = new Set([matchedEntry.id, ...excludeIds]);

  const candidates = [];
  for (const entry of index) {
    if (exclude.has(entry.id)) continue;
    if (entry.nameNorm === matchedEntry.nameNorm) continue;
    if (exerciseProfile && !fitsExerciseProfile(entry, exerciseProfile)) continue;
    if (!isSameAlternativeFamily(matchedEntry, entry, sessionType)) continue;
    if (!passesEquipment(entry, equipFilter)) continue;
    if (!passesApparatusFilter(entry, pickedApparatus)) continue;
    candidates.push(entry);
  }

  candidates.sort((a, b) => compareAlternativeCloseness(a, b, matchedEntry, exerciseProfile));

  return candidates.slice(0, limit);
}

// ============================================================================
// Компактен индекс на базата с упражнения
// ============================================================================

/**
 * Свежда суров запис от базата до компактен индексен запис.
 * Пази само необходимото за matching + рендериране (≈120 байта/запис без инструкции).
 * @param {object[]} rawList
 * @param {Record<string, object>} [translations]
 * @param {Record<string, object>} [metadata]
 */
export function buildCompactIndex(rawList, translations = {}, metadata = {}) {
  const index = [];
  for (const raw of rawList || []) {
    const name = raw.name || '';
    if (!name) continue;
    let entry = mergeExerciseTranslation({
      id: String(raw.id ?? index.length),
      name,
      nameNorm: normalizeText(name),
      tokens: tokenize(name),
      equipment: raw.equipment || '',
      equipNorm: normalizeText(raw.equipment),
      target: raw.target || raw.muscle_group || '',
      targetNorm: normalizeText(raw.target || raw.muscle_group),
      bodyPart: raw.body_part || raw.bodyPart || '',
      bodyNorm: normalizeText(raw.body_part || raw.bodyPart),
      muscleGroup: raw.muscle_group || '',
      muscleGroupNorm: normalizeText(raw.muscle_group || ''),
      secondary: Array.isArray(raw.secondary_muscles) ? raw.secondary_muscles.slice(0, 4) : [],
      image: raw.image || '',
      gif: raw.gif_url || raw.gifUrl || '',
      frames: Array.isArray(raw.frames) ? raw.frames : [],
      exerciseType: raw.exerciseType || '',
    }, raw, translations, MAX_INSTRUCTION_CHARS);
    entry = mergeExerciseMetadata(entry, raw, metadata);
    index.push(entry);
  }
  return index;
}

let bundledMetadata = null;
let bundledTranslations = null;

/** Build-time EFP (data/exercise-metadata.json) — пълна класификация на целия dataset. */
export async function loadBundledMetadata() {
  if (bundledMetadata !== null) return bundledMetadata;
  try {
    const mod = await import('./data/exercise-metadata.json', { with: { type: 'json' } });
    bundledMetadata = mod.default || mod;
  } catch {
    bundledMetadata = {};
  }
  return bundledMetadata;
}

/**
 * KV `exercise:metadata:v1` (админ batch-класификация) слято с bundled
 * fallback — KV печели за всеки id, bundled покрива всичко останало.
 * Преди тази поправка: ако KV имаше ПОНЕ 1 запис, целият bundled fallback
 * (пълна класификация 1324/1324, ~680 d1) се игнорираше изцяло — недовършена
 * batch-класификация в production водеше до грубия heuristic fallback
 * (почти без d1) за всичко извън тези няколко KV записа.
 */
export async function loadExerciseMetadata(env) {
  const bundled = await loadBundledMetadata();
  if (env?.FITNESS_KV) {
    try {
      const kv = await env.FITNESS_KV.get(EXERCISE_METADATA_KV_KEY, { type: 'json' });
      if (kv && typeof kv === 'object' && Object.keys(kv).length) {
        return mergeMetadataStores(bundled, kv);
      }
    } catch (e) {
      console.error('KV read за exercise metadata пропадна:', e.message);
    }
  }
  return bundled;
}

async function saveExerciseMetadata(env, metadata) {
  await env.FITNESS_KV.put(EXERCISE_METADATA_KV_KEY, JSON.stringify(metadata));
}

/** Build-time преводи: KV → bundled JSON fallback. */
export async function loadExerciseTranslations(env) {
  if (env?.FITNESS_KV) {
    try {
      const kv = await env.FITNESS_KV.get(EXERCISE_TRANSLATIONS_KV_KEY, { type: 'json' });
      if (kv && typeof kv === 'object' && Object.keys(kv).length) {
        bundledTranslations = kv;
        return kv;
      }
    } catch (e) {
      console.error('KV read за exercise translations пропадна:', e.message);
    }
  }
  return loadBundledTranslations();
}

/** Build-time преводи (data/exercise-translations-bg.json), ако са налични в bundle-а. */
export async function loadBundledTranslations() {
  if (bundledTranslations !== null) return bundledTranslations;
  try {
    const mod = await import('./data/exercise-translations-bg.json', { with: { type: 'json' } });
    bundledTranslations = mod.default || mod;
  } catch {
    bundledTranslations = {};
  }
  return bundledTranslations;
}

/**
 * Зарежда индекса: памет → KV → отдалечен fetch (еднократно).
 * Ако всичко пропадне, връща null — планът пак се генерира, само без медия.
 */
async function loadExerciseIndex(env, ctx) {
  if (memoryIndex) return memoryIndex;

  // 1. KV кеш
  if (env.FITNESS_KV) {
    try {
      const cached = await env.FITNESS_KV.get(EXERCISE_INDEX_KV_KEY, { type: 'json' });
      if (cached && Array.isArray(cached) && cached.length) {
        memoryIndex = cached;
        return memoryIndex;
      }
    } catch (e) {
      console.error('KV read за exercise index пропадна:', e.message);
    }
  }

  // 2. Вградената база (или override през EXERCISE_DATASET_URL) — без външна зависимост
  try {
    const list = await fetchExerciseDataset(env.EXERCISE_DATASET_URL || null);
    const translations = await loadExerciseTranslations(env);
    const metadata = await loadExerciseMetadata(env);
    const index = buildCompactIndex(list, translations, metadata);
    if (index.length > 50) {
      memoryIndex = index;
      if (env.FITNESS_KV) {
        const save = env.FITNESS_KV.put(EXERCISE_INDEX_KV_KEY, JSON.stringify(index), { expirationTtl: EXERCISE_INDEX_TTL });
        if (ctx) ctx.waitUntil(save); else await save;
      }
      return memoryIndex;
    }
  } catch (e) {
    console.error('Зареждане на базата упражнения пропадна:', e.message);
  }
  return null;
}

function mediaUrl(env, relativePath) {
  if (!relativePath) return '';
  if (/^https?:\/\//.test(relativePath)) return relativePath;
  const base = env.MEDIA_BASE_URL || DEFAULT_MEDIA_BASE;
  return base.replace(/\/+$/, '/') + String(relativePath).replace(/^\/+/, '');
}

// ============================================================================
// Оборудване: mapping BG (въпросник) → EN (база)
// ============================================================================

export const EQUIPMENT_MAP = QUESTIONNAIRE_EQUIPMENT_MAP;

/**
 * Връща Set от позволени equipment стойности (EN, нормализирани) или null,
 * ако клиентът има пълна зала (без филтър).
 */
export function allowedEquipmentSet(equipmentAnswers, pickedItems = []) {
  const set = new Set(['body weight']);
  const pickerKey = normalizeText(EQUIPMENT_PICKER_OPTION);

  if (pickedItems?.length) {
    const { equipHints } = expandApparatusIds(pickedItems);
    for (const h of equipHints) set.add(h);
  }

  const items = expandEquipmentAnswers(equipmentAnswers);
  for (const answer of items) {
    const key = normalizeText(answer);
    if (key === pickerKey) continue;
    if (EQUIPMENT_MAP[key] === null || key.includes('зала') || key.includes('gym')) {
      return null;
    }
    if (key in EQUIPMENT_MAP) {
      for (const eq of EQUIPMENT_MAP[key] || []) set.add(normalizeText(eq));
      continue;
    }
    for (const hint of equipmentHintTokensFromText(answer)) set.add(hint);
  }
  return set;
}

// ============================================================================
// Mini-RAG: админ насоки в KV + зареждане (логиката е в plan-generation.js)
// ============================================================================

function normalizeAdminGuidelines(raw) {
  const foundation = String(raw?.foundation || '').trim().slice(0, MAX_FOUNDATION_CHARS);
  const chunks = (Array.isArray(raw?.chunks) ? raw.chunks : [])
    .slice(0, MAX_ADMIN_CHUNKS)
    .map((chunk) => {
      const tags = parseChunkTags(chunk?.tags);
      const text = String(chunk?.text || '').trim().slice(0, 500);
      return text ? { tags, text } : null;
    })
    .filter(Boolean);
  return { foundation, chunks, updatedAt: raw?.updatedAt || null };
}

export async function loadAdminGuidelines(env) {
  if (!env?.FITNESS_KV) return { foundation: '', chunks: [] };
  const now = Date.now();
  if (adminGuidelinesCache && (now - adminGuidelinesCacheTime) < ADMIN_GUIDELINES_CACHE_TTL) {
    return adminGuidelinesCache;
  }
  const raw = await env.FITNESS_KV.get(ADMIN_GUIDELINES_KV_KEY);
  if (!raw) {
    adminGuidelinesCache = { foundation: '', chunks: [] };
    adminGuidelinesCacheTime = now;
    return adminGuidelinesCache;
  }
  try {
    adminGuidelinesCache = normalizeAdminGuidelines(JSON.parse(raw));
    adminGuidelinesCacheTime = now;
    return adminGuidelinesCache;
  } catch {
    return { foundation: '', chunks: [] };
  }
}

/**
 * Проверка на admin тайната — fail-closed.
 * Ако ADMIN_SECRET липсва, достъпът се отказва (преди тук стоеше
 * `if (!secret) return true;`, което отваряше всички admin маршрути).
 * Този worker се деплойва и самостоятелно, затова проверката трябва да е
 * пълна тук, а не само в централния guard на основния worker.
 */
function checkAdminSecret(request, env) {
  const secret = env.ADMIN_SECRET;
  if (!secret) return false;
  const provided = request.headers.get('X-Admin-Secret') || '';
  // Сравнение в постоянно време — не издава префикс на тайната.
  const a = new TextEncoder().encode(provided);
  const b = new TextEncoder().encode(secret);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

// ============================================================================
// AI доставчици: Gemini (основен) + OpenAI (fallback)
// ============================================================================

async function callGemini(env, { system, user, temperature = 0.4, maxOutputTokens = 8192, jsonMode = true }) {
  const model = resolveGeminiModel(env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL);
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  // Без мислене: иначе то изяжда maxOutputTokens → отрязан JSON (Gemini 3 — ниво, 2.5 — бюджет 0).
  const thinking = noThinking(model);
  const generationConfig = /** @type {GeminiGenerationConfig} */ ({
    temperature,
    maxOutputTokens: maxOutputTokens + thinking.reserve,
    thinkingConfig: thinking.thinkingConfig,
    ...(jsonMode ? {
      responseMimeType: 'application/json',
      responseSchema: PLAN_RESPONSE_SCHEMA,
    } : {}),
  });
  const body = {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: user }] }],
    generationConfig,
  };
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gemini ${res.status}: ${errText.slice(0, 300)}`);
  }
  const data = await res.json();
  const candidate = data.candidates?.[0];
  const finishReason = candidate?.finishReason || '';
  const parts = candidate?.content?.parts || [];
  const text = parts
    .filter((p) => !p.thought && p.text)
    .map((p) => p.text)
    .join('') || parts.map((p) => p.text).filter(Boolean).join('');
  if (!text) {
    throw new Error(`Gemini: празен отговор${finishReason ? ` (${finishReason})` : ''}`);
  }
  if (finishReason === 'MAX_TOKENS') {
    const err = /** @type {WorkerError} */ (new Error('Gemini: отговорът е отрязан (MAX_TOKENS)'));
    err.truncated = true;
    throw err;
  }
  return text;
}

async function callOpenAI(env, { system, user, temperature = 0.4, maxOutputTokens = 8192, jsonMode = true }) {
  const model = env.OPENAI_MODEL || DEFAULT_OPENAI_MODEL;
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.OPENAI_API_KEY}`,
    },
    body: JSON.stringify({
      model,
      temperature,
      max_tokens: maxOutputTokens,
      ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`OpenAI ${res.status}: ${errText.slice(0, 300)}`);
  }
  const data = await res.json();
  const choice = data.choices?.[0];
  const text = choice?.message?.content || '';
  const finishReason = choice?.finish_reason || '';
  if (!text) throw new Error('OpenAI: празен отговор');
  if (finishReason === 'length') {
    const err = /** @type {WorkerError} */ (new Error('OpenAI: отговорът е отрязан (length)'));
    err.truncated = true;
    throw err;
  }
  return text;
}

/**
 * DeepSeek (формат OpenAI, api-docs.deepseek.com). Без мислене (то е включено по подразбиране) — бърз JSON.
 * JSON режимът иска думата „json“ в заявката; иначе връща само интервали.
 */
async function callDeepSeek(env, { system, user, temperature = 0.4, maxOutputTokens = 8192, jsonMode = true }) {
  const model = resolveDeepSeekModel(env.DEEPSEEK_MODEL);
  const sys = jsonMode && !/json/i.test(system + user) ? `${system}\n\nОтговори само с валиден JSON.` : system;
  const res = await fetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.DEEPSEEK_API_KEY}` },
    body: JSON.stringify({
      model,
      temperature,
      max_tokens: maxOutputTokens,
      thinking: { type: 'disabled' },
      ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
      messages: [
        { role: 'system', content: sys },
        { role: 'user', content: user },
      ],
    }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`DeepSeek ${res.status}: ${errText.slice(0, 300)}`);
  }
  const data = await res.json();
  const choice = data.choices?.[0];
  const text = String(choice?.message?.content || '');
  if (!text.trim()) throw new Error('DeepSeek: празен отговор');
  if (choice?.finish_reason === 'length') {
    const err = /** @type {WorkerError} */ (new Error('DeepSeek: отговорът е отрязан (length)'));
    err.truncated = true;
    throw err;
  }
  return text;
}

/**
 * Един AI call с fallback между доставчиците.
 * opts.prefer: 'deepseek' — DeepSeek първи (само за задачи без текст към клиента на български);
 * иначе Gemini първи (всичко, което клиентът чете — Gemini 3.6 Flash е по-силен на български по EuroEval).
 */
async function callAI(env, opts) {
  const errors = [];
  const order = opts.prefer === 'deepseek' ? ['deepseek', 'gemini'] : ['gemini', 'deepseek'];
  for (const p of order) {
    if (p === 'deepseek' && env.DEEPSEEK_API_KEY) {
      try { return await callDeepSeek(env, opts); } catch (e) { errors.push(e.message); }
    }
    if (p === 'gemini' && env.GEMINI_API_KEY) {
      try { return await callGemini(env, opts); } catch (e) { errors.push(e.message); }
    }
  }
  if (env.OPENAI_API_KEY) {
    try { return await callOpenAI(env, opts); } catch (e) { errors.push(e.message); }
  }
  throw new Error(`Всички AI доставчици отказаха: ${errors.join(' | ') || 'липсват API ключове'}`);
}

/** Издръжлив JSON parse: сваля markdown огради и изрязва до най-външните скоби. */
export function parseAiJson(text) {
  let t = String(text || '').trim();
  if (!t) throw new Error('AI отговорът е празен');
  t = t.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  try { return JSON.parse(t); } catch { /* опит с изрязване */ }
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try { return JSON.parse(t.slice(start, end + 1)); } catch { /* пада долу */ }
  }
  if (start >= 0 && end <= start) {
    throw new Error('AI отговорът е отрязан преди края на JSON');
  }
  throw new Error('AI отговорът не е валиден JSON');
}

function isPlanParseError(err) {
  return /JSON|Планът|дни|отрязан|MAX_TOKENS/i.test(String(err?.message || '')) || Boolean(err?.truncated);
}

// ============================================================================
// Валидация и нормализация на плана от AI
// ============================================================================

const DAY_NAMES = ['Понеделник', 'Вторник', 'Сряда', 'Четвъртък', 'Петък', 'Събота', 'Неделя'];

export function normalizePlan(plan) {
  if (!plan || typeof plan !== 'object') throw new Error('Планът липсва');
  const days = Array.isArray(plan.days) ? plan.days : [];
  if (!days.length) throw new Error('Планът няма дни');

  const normDays = days.slice(0, 7).map((d, i) => ({
    day: String(d.day || DAY_NAMES[i] || `Ден ${i + 1}`),
    focus: String(d.focus || ''),
    type: String(d.type || 'strength'),
    durationMin: Number(d.durationMin) || null,
    warmup: Array.isArray(d.warmup) ? d.warmup.map(String).slice(0, 8) : [],
    cooldown: Array.isArray(d.cooldown) ? d.cooldown.map(String).slice(0, 8) : [],
    exercises: (Array.isArray(d.exercises) ? d.exercises : []).slice(0, 12).map((ex) => ({
      displayName: localizeExerciseDisplayName(
        String(ex.canonicalName || ex.displayName || ''),
        String(ex.displayName || ex.canonicalName || ''),
        String(ex.equipmentHint || ''),
      ),
      canonicalName: String(ex.canonicalName || ex.displayName || ''),
      equipmentHint: String(ex.equipmentHint || ''),
      bodyPart: String(ex.bodyPart || ''),
      sets: Math.min(10, Math.max(1, Number(ex.sets) || 3)),
      reps: String(ex.reps || '10'),
      restSeconds: Math.min(300, Math.max(15, Number(ex.restSeconds) || 60)),
      tempo: String(ex.tempo || ''),
      rpe: String(ex.rpe || ''),
      notes: String(ex.notes || ''),
    })),
  }));

  // Допълни до 7 дни с почивки, ако AI е върнал по-малко.
  while (normDays.length < 7) {
    normDays.push({
      day: DAY_NAMES[normDays.length], focus: 'Почивка и възстановяване', type: 'rest',
      durationMin: null, warmup: [], cooldown: [], exercises: [],
    });
  }

  return {
    title: String(plan.title || 'Твоят седмичен тренировъчен план'),
    summary: String(plan.summary || ''),
    weeklySplit: String(plan.weeklySplit || ''),
    safetyNotes: Array.isArray(plan.safetyNotes) ? plan.safetyNotes.map(String).slice(0, 6) : [],
    days: normDays,
    guidelines: {
      progression: String(plan.guidelines?.progression || ''),
      recovery: String(plan.guidelines?.recovery || ''),
      nutrition: String(plan.guidelines?.nutrition || ''),
      adaptation: String(plan.guidelines?.adaptation || ''),
    },
  };
}

// ============================================================================
// Обогатяване: локален matching + медия + прекомпютнати алтернативи
// ============================================================================

function entryToClientExercise(env, entry, { includeInstructions = true } = {}) {
  const displayName = entry.nameBg || localizeExerciseDisplayName(entry.name, '', entry.equipment);
  const out = {
    id: entry.id,
    name: entry.name,
    displayName,
    nameBg: entry.nameBg || '',
    equipment: entry.equipment,
    target: entry.target,
    bodyPart: entry.bodyPart,
    imageUrl: mediaUrl(env, entry.image || entry.frames?.[1] || entry.frames?.[0]),
    gifUrl: mediaUrl(env, entry.gif),
    // 3 SVG кадъра (workout-guide) → клиентът ги върти като неонова анимация
    frames: (entry.frames || []).map((f) => mediaUrl(env, f)),
    category: entry.category || '',
    exerciseType: entry.exerciseType || '',
  };
  // instructions може да е до MAX_INSTRUCTION_CHARS на запис — излишно
  // трафик за списъчни резултати като search picker-а, който показва
  // само име+баджове, не пълни инструкции.
  if (includeInstructions) {
    out.instructions = entry.instructions || '';
    out.instructionsLang = entry.instructionsLang || '';
    if (entry.instructionsEn && entry.instructionsEn !== out.instructions) out.instructionsEn = entry.instructionsEn;
  }
  return out;
}

export function materializeExercisesFromMatch(plan) {
  if (!plan?.days) return plan;
  for (const day of plan.days) {
    for (const ex of day.exercises || []) {
      const m = ex.match;
      if (!m?.name) continue;
      ex.canonicalName = m.name;
      if (m.displayName) ex.displayName = m.displayName;
      if (m.equipment) ex.equipmentHint = m.equipment;
      if (m.bodyPart || m.target) ex.bodyPart = m.bodyPart || m.target;
    }
  }
  return plan;
}

/** Детерминистичен избор от eligible пул, когато AI име не match-ва или swap липсва. */
/** @param {object[]} eligible @param {{ bodyPart?: string, sessionType?: string, usedIds?: string[], exerciseProfile?: object|null }} [opts] */
function pickEligibleFallback(eligible, { bodyPart, sessionType, usedIds = [], exerciseProfile = null } = {}) {
  if (!eligible?.length) return null;
  const exclude = new Set(usedIds);
  const candidates = eligible.filter((e) => {
    if (exclude.has(e.id)) return false;
    if (sessionType && sessionType !== 'rest' && !modalityMatchesDay(sessionType, inferExerciseModality(e))) return false;
    if (bodyPart && !exerciseMatchesBodyHint(bodyPart, e)) return false;
    return true;
  });
  const pool = candidates.length ? candidates : eligible.filter((e) => !exclude.has(e.id));
  return pickPreferredExercise(pool, exerciseProfile) || pool[0] || null;
}

function buildEligiblePool(index, {
  exerciseProfile = null,
  allowedEquipment = null,
  allowedGear = null,
  pickedApparatus = null,
  programSpec = null,
  constraints = null,
} = {}) {
  if (!index?.length || !exerciseProfile) return index;
  const filtered = filterExercises(
    index,
    exerciseProfile,
    allowedEquipment,
    programSpec?.weekModalities || null,
    pickedApparatus,
    allowedGear,
    constraints?.exclusions || null,
  );
  return filtered.length ? filtered : index;
}

export function enrichPlanWithExercises(plan, index, {
  allowedEquipment = null, allowedGear = null, pickedApparatus = null, env = {}, exerciseProfile = null,
  materializeMatch = false, skipEquipmentSwap = false, eligibleIndex = null, constraints = null,
  programSpec = null,
} = {}) {
  if (!index) return plan; // без база: планът остава валиден, само без медия

  const matchEquipment = skipEquipmentSwap ? null : allowedEquipment;
  const eligible = skipEquipmentSwap
    ? null
    : (eligibleIndex || buildEligiblePool(index, {
      exerciseProfile, allowedEquipment, allowedGear, pickedApparatus, programSpec, constraints,
    }));
  const matchIndex = eligible?.length ? eligible : index;

  const byId = new Map(index.map((e) => [String(e.id), e]));
  for (const day of plan.days) {
    const usedIds = [];
    // Основните упражнения на деня не се предлагат като алтернативи на други упражнения
    const dayMainIds = new Set(day.exercises.map((ex) => ex.exerciseId && String(ex.exerciseId)).filter(Boolean));
    const altUsed = new Set();
    for (const ex of day.exercises) {
      const direct = ex.exerciseId ? byId.get(String(ex.exerciseId)) : null;
      if (direct) {
        ex.canonicalName = direct.name;
        ex.match = entryToClientExercise(env, direct);
        ex.matchScore = 1;
        ex.matchFallback = false;
        usedIds.push(direct.id);
        const altOpts = {
          allowedEquipment, pickedApparatus, limit: MAX_ALTERNATIVES, exerciseProfile, sessionType: day.type,
        };
        // Генераторът подава алтернативи, изчислени със същите ограничения (контузии, оборудване)
        let alts = Array.isArray(ex.alternativeIds)
          ? ex.alternativeIds.map((altId) => byId.get(String(altId))).filter(Boolean)
          : findAlternatives(matchIndex, direct, { ...altOpts, excludeIds: [...dayMainIds, ...altUsed] });
        if (!alts.length && !Array.isArray(ex.alternativeIds)) {
          alts = findAlternatives(matchIndex, direct, { ...altOpts, excludeIds: [...dayMainIds] });
        }
        ex.alternatives = alts.map((alt) => entryToClientExercise(env, alt));
        for (const a of alts) altUsed.add(a.id);
        ex.displayName = ex.match?.displayName || ex.displayName;
        continue;
      }
      let result = matchExercise(matchIndex, {
        canonicalName: ex.canonicalName,
        equipmentHint: ex.equipmentHint,
        bodyPart: ex.bodyPart,
        allowedEquipment: matchEquipment,
        allowedGear: skipEquipmentSwap ? null : allowedGear,
        exerciseProfile: skipEquipmentSwap ? null : exerciseProfile,
        pickedApparatus,
      });
      const needsSwap = !skipEquipmentSwap && result?.entry && (
        (allowedEquipment && !passesEquipment(result.entry, allowedEquipment))
        || (allowedGear && !passesGearFilter(result.entry, allowedGear))
        || (pickedApparatus?.length && !passesApparatusFilter(result.entry, pickedApparatus))
        || (exerciseProfile && !fitsExerciseProfile(result.entry, exerciseProfile))
        || (exerciseProfile && !passesBeginnerSafety(result.entry, exerciseProfile))
      );
      if (needsSwap) {
        const swap = findAlternatives(matchIndex, result.entry, {
          allowedEquipment, pickedApparatus, exerciseProfile, limit: 1, excludeIds: usedIds, sessionType: day.type,
        });
        if (swap.length) result = { entry: swap[0], score: 0, usedFallback: true };
        else result = null;
      }
      if (!skipEquipmentSwap && eligible?.length && !result?.entry) {
        const fallback = pickEligibleFallback(eligible, {
          bodyPart: ex.bodyPart,
          sessionType: day.type,
          usedIds,
          exerciseProfile,
        });
        if (fallback) result = { entry: fallback, score: 0, usedFallback: true };
      }
      if (result && result.entry) {
        if (materializeMatch) {
          ex.canonicalName = result.entry.name;
          ex.equipmentHint = result.entry.equipment || ex.equipmentHint;
          ex.bodyPart = result.entry.bodyPart || result.entry.target || ex.bodyPart;
        }
        ex.match = entryToClientExercise(env, result.entry);
        ex.matchScore = result.score;
        ex.matchFallback = result.usedFallback;
        usedIds.push(result.entry.id);
        // Алтернативите не „изяждат“ пула на следващите упражнения (иначе остават без замяна)
        let alts = findAlternatives(matchIndex, result.entry, {
          allowedEquipment, pickedApparatus, excludeIds: [...usedIds, ...altUsed], limit: MAX_ALTERNATIVES, exerciseProfile, sessionType: day.type,
        });
        if (!alts.length) {
          alts = findAlternatives(matchIndex, result.entry, {
            allowedEquipment, pickedApparatus, excludeIds: usedIds, limit: MAX_ALTERNATIVES, exerciseProfile, sessionType: day.type,
          });
        }
        ex.alternatives = alts.map((alt) => entryToClientExercise(env, alt));
        for (const a of alts) altUsed.add(a.id);
      } else {
        ex.match = null;
        ex.alternatives = [];
      }
      ex.displayName = ex.match?.displayName
        || localizeExerciseDisplayName(ex.canonicalName, ex.displayName, ex.equipmentHint);
    }
  }
  return plan;
}

// ============================================================================
// Компактен контекст за AI треньора (пази се с плана в KV)
// ============================================================================

export function buildCoachContext(profileSummary, plan) {
  const daysBrief = plan.days
    .map((d) => `${d.day.slice(0, 3)}: ${d.type === 'rest' ? 'почивка' : `${d.focus} (${d.exercises.length} упр.)`}`)
    .join('; ');
  const context = [
    'ПРОФИЛ:', profileSummary,
    '', `ПЛАН "${plan.title}" — ${plan.weeklySplit}`,
    daysBrief,
    plan.safetyNotes.length ? `Бележки за безопасност: ${plan.safetyNotes.join('; ')}` : '',
  ].filter(Boolean).join('\n');
  // Твърд таван (~800 токена), за да е предвидим разходът на чат заявка.
  return context.slice(0, 3200);
}

const COACH_SYSTEM_PROMPT = `Ти си личният AI треньор на клиента — подкрепящ, конкретен, на български. Отговаряй кратко (до 150 думи), практично и само по темите тренировки, техника, възстановяване, мотивация и обща активност.

Правила:
- Имаш контекста на плана и профила на клиента по-долу — позовавай се на тях.
- Медицински въпроси/болка: препоръчай преглед при специалист, не диагностицирай.
- Подробни хранителни планове не съставяш (отделна услуга) — само общи насоки.
- Ако клиентът иска промяна на плана, обясни как да ползва бутоните за замяна, олекотяване и утежняване в приложението, или дай конкретна устна корекция.`;

// ============================================================================
// Rate limiting (KV дневни броячи)
// ============================================================================

function todayStamp() {
  return new Date().toISOString().slice(0, 10).replace(/-/g, '');
}

function secondsToMidnightUTC() {
  const now = new Date();
  const midnight = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  return Math.max(60, Math.floor((midnight.getTime() - now.getTime()) / 1000));
}

/** Връща {allowed, remaining}. При липса на KV — always allow (dev режим). */
async function checkDailyLimit(env, bucket, id, max) {
  if (!env.FITNESS_KV) return { allowed: true, remaining: max };
  const key = `rl:${bucket}:${id}:${todayStamp()}`;
  const current = Number(await env.FITNESS_KV.get(key)) || 0;
  if (current >= max) return { allowed: false, remaining: 0 };
  await env.FITNESS_KV.put(key, String(current + 1), { expirationTtl: secondsToMidnightUTC() + 3600 });
  return { allowed: true, remaining: max - current - 1 };
}

function clientIp(request) {
  return request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || 'unknown';
}

// ============================================================================
// Handlers
// ============================================================================

async function executePlanGeneration(env, ctx, {
  userPrompt, coachProfileText, allowedEquipment = null, allowedGear = null, pickedApparatus = null, clientTags = null,
  adminConfig = null, guidelineLayers = null, hasScheme = false, strictAssembly = false,
  exerciseProfile = null, constraints = null, programSpec = null, dslSpec = null,
  answers = null, trainerBrief = false,
}) {
  const indexPromise = loadExerciseIndex(env, ctx);
  const tagSet = clientTags instanceof Set ? clientTags : new Set(clientTags || []);

  // Детерминистичен генератор (program-engine.js) — когато има само въпросник, без схема/бриф от треньор.
  if (answers?.gender && !strictAssembly && !hasScheme && !trainerBrief && env.PLAN_ENGINE !== 'ai') {
    const index = await indexPromise;
    if (index?.length) {
      const { plan, meta } = buildTrainingProgram({
        answers, index, exerciseProfile, allowedEquipment, allowedGear, pickedApparatus, constraints,
      });
      if (!meta.issues.some((i) => /празна сесия/.test(i))) {
        enrichPlanWithExercises(plan, index, {
          allowedEquipment, allowedGear, pickedApparatus, env, exerciseProfile, eligibleIndex: null, constraints, programSpec,
        });
        sanitizePlanBulgarian(plan);
        /** @type {any} */ (plan).engine = { version: ENGINE_VERSION, split: meta.split, weeklySets: meta.weeklySets };
        return { plan, coachContext: buildCoachContext(coachProfileText, plan), engineMeta: meta };
      }
      console.warn('Program engine: празни сесии, преминавам към AI', meta.issues.join('; '));
    }
  }
  const trainerAddon = strictAssembly
    ? ''
    : buildTrainerSystemAddon(adminConfig, tagSet, guidelineLayers, { schemeMode: hasScheme, strictAssembly });
  const system = strictAssembly ? PLAN_SYSTEM_ASSEMBLY : buildPlanSystemInstruction(trainerAddon);

  let catalogBlock = '';
  let eligibleIndex = null;
  if (!strictAssembly) {
    const index = await indexPromise;
    if (index?.length) {
      eligibleIndex = buildEligiblePool(index, {
        exerciseProfile,
        allowedEquipment,
        allowedGear,
        pickedApparatus,
        programSpec,
        constraints,
      });
      catalogBlock = buildExerciseCatalogSnippet(index, exerciseProfile, allowedEquipment, {
        modalities: programSpec?.weekModalities || null,
        pickedApparatus,
        allowedGear,
        constraintExclusions: constraints?.exclusions || null,
      });
    }
  }
  const baseUser = catalogBlock ? `${userPrompt}\n\n${catalogBlock}` : userPrompt;

  let plan;
  let rawText;
  const maxAttempts = 3;
  let lastFailure = 'parse';
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    let user = baseUser;
    if (attempt > 0) {
      if (strictAssembly) {
        user += STRICT_ASSEMBLY_RETRY_HINT;
      } else if (hasScheme) {
        user += COMPACT_PLAN_RETRY_HINT;
      } else if (lastFailure === 'gender') {
        user += GENDER_FIT_RETRY_HINT;
      } else {
        user += COMPACT_PLAN_RETRY_HINT;
      }
    }
    const aiOpts = {
      system,
      user,
      temperature: attempt === 0 ? 0.4 : 0.25,
      maxOutputTokens: 8192,
      jsonMode: true,
      // Gemini първи: планът носи текстове към клиента на български (Gemini 3.6 Flash е по-силен на български);
      // DeepSeek — резерва.
    };
    try {
      rawText = await callAI(env, aiOpts);
      plan = normalizePlan(parseAiJson(rawText));
      if (!strictAssembly) {
        const index = await indexPromise;
        const planAudit = auditPlan(plan, {
          clientTags: tagSet,
          constraints,
          allowedEquipment,
          allowedGear,
          pickedApparatus,
          programSpec,
          dslSpec,
          exerciseProfile,
          exerciseIndex: index,
        });
        if (!planAudit.ok) {
          console.warn('Plan audit issues (accepted):', planAudit.issues.join('; '));
        }
      }
      break;
    } catch (e) {
      const isLast = attempt === maxAttempts - 1;
      console.error(
        `AI план опит ${attempt + 1}/${maxAttempts} пропадна:`,
        e.message,
        `rawLen=${rawText?.length || 0}`,
        rawText ? `tail=${JSON.stringify(rawText.slice(-120))}` : '',
      );
      if (isLast) throw e;
      if (!isPlanParseError(e)) throw e;
      lastFailure = 'parse';
    }
  }

  const index = await indexPromise;
  enrichPlanWithExercises(plan, index, {
    allowedEquipment,
    allowedGear,
    pickedApparatus,
    env,
    exerciseProfile: strictAssembly ? null : exerciseProfile,
    materializeMatch: !strictAssembly,
    eligibleIndex: strictAssembly ? null : eligibleIndex,
    constraints: strictAssembly ? null : constraints,
    programSpec: strictAssembly ? null : programSpec,
  });
  sanitizePlanBulgarian(plan);
  const coachContext = buildCoachContext(coachProfileText, plan);
  return { plan, coachContext };
}

function compactExerciseProfile(profile) {
  if (!profile) return null;
  return {
    maxDiff: profile.maxDiff,
    minGf: profile.minGf,
    minGm: profile.minGm,
    isFemale: profile.isFemale,
    isMale: profile.isMale,
  };
}

async function handleGeneratePlan(request, env, ctx) {
  let body;
  try { body = await request.json(); } catch { return errorResponse('Невалиден JSON', 400); }
  const answers = body.answers;
  if (!answers || typeof answers !== 'object') return errorResponse('Липсват отговори от въпросника', 400);
  if (!answers.gender || !answers.age) return errorResponse('Непълни основни данни', 400);

  const genLimit = Number(env.GEN_DAILY_LIMIT) || 12;
  const rl = await checkDailyLimit(env, 'gen', clientIp(request), genLimit);
  if (!rl.allowed) {
    return errorResponse(`Достигнат е дневният лимит от ${genLimit} генерации. Опитай отново утре.`, 429, 'rate_limited');
  }

  const adminGuidelines = await loadAdminGuidelines(env);
  const { userPrompt, coachProfileText, allowedEquipment, allowedGear, pickedApparatus, clientTags, guidelineLayers, hasScheme, strictAssembly, exerciseProfile, constraints, programSpec, dslSpec, schemeKind } = preparePlanGeneration(
    { answers },
    adminGuidelines,
    { buildProfileSummary, allowedEquipmentSet },
  );

  let plan;
  let coachContext;
  try {
    ({ plan, coachContext } = await executePlanGeneration(env, ctx, {
      userPrompt,
      coachProfileText,
      allowedEquipment,
      allowedGear,
      pickedApparatus,
      clientTags,
      adminConfig: adminGuidelines,
      guidelineLayers,
      hasScheme,
      strictAssembly,
      exerciseProfile,
      constraints,
      programSpec,
      dslSpec,
      answers,
      trainerBrief: schemeKind === 'brief',
    }));
  } catch (e) {
    if (isPlanParseError(e)) {
      return errorResponse('AI върна невалиден план. Опитай отново.', 502, 'ai_invalid');
    }
    return errorResponse('AI услугата е временно недостъпна. Опитай отново след минута.', 502, 'ai_unavailable');
  }

  const planId = crypto.randomUUID();
  const record = {
    plan,
    coachContext,
    createdAt: new Date().toISOString(),
    clientRef: body.clientRef || null,
    allowedEquipment: allowedEquipment ? [...allowedEquipment] : null,
    pickedApparatus: pickedApparatus?.length ? [...pickedApparatus] : null,
    exerciseProfile: compactExerciseProfile(exerciseProfile),
  };

  if (env.FITNESS_KV) {
    ctx.waitUntil(env.FITNESS_KV.put(`plan:${planId}`, JSON.stringify(record), { expirationTtl: PLAN_TTL }));
  }

  return jsonResponse({
    success: true,
    planId,
    plan,
    coachContext,
    generationsRemaining: rl.remaining,
    planConstraints: {
      allowedEquipment: record.allowedEquipment,
      pickedApparatus: record.pickedApparatus,
      exerciseProfile: record.exerciseProfile,
    },
  });
}

async function handleGetPlan(planId, env, ctx) {
  if (!env.FITNESS_KV) return errorResponse('Хранилището не е конфигурирано', 500);
  const record = await env.FITNESS_KV.get(`plan:${planId}`, { type: 'json' });
  if (!record) return errorResponse('Планът не е намерен или е изтекъл', 404, 'not_found');

  let plan = record.plan;
  const index = await loadExerciseIndex(env, ctx);
  if (index && plan) {
    const allowed = record.allowedEquipment ? new Set(record.allowedEquipment) : null;
    plan = enrichPlanWithExercises(JSON.parse(JSON.stringify(plan)), index, {
      env,
      allowedEquipment: allowed,
      pickedApparatus: record.pickedApparatus || null,
      exerciseProfile: record.exerciseProfile || null,
      skipEquipmentSwap: true,
    });
  }

  return jsonResponse({
    success: true,
    planId,
    plan,
    coachContext: record.coachContext,
    createdAt: record.createdAt,
    regeneratedAt: record.regeneratedAt || null,
  }, 200, { 'Cache-Control': 'private, no-cache, no-store, must-revalidate' });
}

async function handleCoach(request, env) {
  let body;
  try { body = await request.json(); } catch { return errorResponse('Невалиден JSON', 400); }

  const message = String(body.message || '').trim().slice(0, MAX_CHAT_MESSAGE_CHARS);
  if (!message) return errorResponse('Празно съобщение', 400);
  const planId = String(body.planId || '').slice(0, 64);

  const chatLimit = Number(env.CHAT_DAILY_LIMIT) || 30;
  const rlId = planId || clientIp(request);
  const rl = await checkDailyLimit(env, 'chat', rlId, chatLimit);
  if (!rl.allowed) {
    return errorResponse(`Дневният лимит от ${chatLimit} съобщения е достигнат. AI треньорът ще е наличен отново утре.`, 429, 'rate_limited');
  }

  // Контекст: 1 KV read; ако планът е изтекъл, приемаме компактния контекст от клиента.
  let coachContext = '';
  if (planId && env.FITNESS_KV) {
    const record = await env.FITNESS_KV.get(`plan:${planId}`, { type: 'json' });
    if (record?.coachContext) coachContext = record.coachContext;
  }
  if (!coachContext && typeof body.contextFallback === 'string') {
    coachContext = body.contextFallback.slice(0, 3200);
  }

  // Историята се праща от клиента (пази се в localStorage) — 0 KV writes за чата.
  const history = (Array.isArray(body.history) ? body.history : [])
    .slice(-MAX_CHAT_HISTORY)
    .map((m) => `${m.role === 'assistant' ? 'Треньор' : 'Клиент'}: ${String(m.text || '').slice(0, MAX_CHAT_MESSAGE_CHARS)}`)
    .join('\n');

  const adminGuidelines = await loadAdminGuidelines(env);
  const coachTags = extractTagsFromText(coachContext);
  const trainerGuidelines = buildTrainerSystemAddon(adminGuidelines, coachTags);

  const system = [
    COACH_SYSTEM_PROMPT,
    trainerGuidelines ? `\n${trainerGuidelines}` : '',
    '\n=== КОНТЕКСТ ===',
    coachContext || '(няма зареден план — отговаряй общо)',
  ].filter(Boolean).join('\n');
  const user = history ? `${history}\nКлиент: ${message}` : `Клиент: ${message}`;

  let reply;
  try {
    reply = await callAI(env, { system, user, temperature: 0.6, maxOutputTokens: 1024, jsonMode: false });
  } catch (e) {
    console.error('Coach AI пропадна:', e.message);
    return errorResponse('AI треньорът е временно недостъпен. Опитай пак след минута.', 502, 'ai_unavailable');
  }

  return jsonResponse({ success: true, reply: reply.trim(), messagesRemaining: rl.remaining });
}

function csvParam(url, key) {
  const raw = url.searchParams.get(key) || '';
  return raw.split(',').map((s) => s.trim()).filter(Boolean);
}

function numParam(url, key) {
  const raw = url.searchParams.get(key);
  if (raw === null || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/**
 * Търсене в базата с упражнения — по дума (+синоними) и всички EFP филтри
 * (оборудване, мускулна група, модалност, трудност, gender-fit).
 * Ползва се и от admin picker-а (редактор на клиентски програми).
 */
async function handleExerciseSearch(url, env, ctx) {
  const index = await loadExerciseIndex(env, ctx);
  if (!index) return errorResponse('Базата с упражнения не е налична', 503);

  const { total, results } = searchExerciseIndex(index, {
    q: url.searchParams.get('q') || '',
    equipment: csvParam(url, 'equipment'),
    target: csvParam(url, 'target'),
    modality: csvParam(url, 'modality'),
    diffMin: numParam(url, 'diffMin'),
    diffMax: numParam(url, 'diffMax'),
    minGf: numParam(url, 'minGf'),
    minGm: numParam(url, 'minGm'),
    limit: Math.min(100, Math.max(1, numParam(url, 'limit') || 40)),
    offset: Math.max(0, numParam(url, 'offset') || 0),
  });

  const payload = {
    success: true,
    count: results.length,
    total,
    results: results.map(({ score, entry }) => ({
      score,
      ...entryToClientExercise(env, entry, { includeInstructions: false }),
      diff: entry.diff ?? 2,
      gf: entry.gf ?? 70,
      gm: entry.gm ?? 70,
      modality: inferExerciseModality(entry),
      flags: entry.flags || [],
    })),
  };
  if (url.searchParams.get('facets') === '1') {
    payload.facets = computeExerciseFacets(index);
  }
  return jsonResponse(payload, 200, { 'Cache-Control': 'public, max-age=1800' });
}

async function handleGetAdminGuidelines(request, env) {
  if (!checkAdminSecret(request, env)) return errorResponse('Неоторизиран достъп', 401, 'unauthorized');
  const config = await loadAdminGuidelines(env);
  const builtinTags = [...new Set(GUIDELINE_CHUNKS.flatMap((c) => c.tags))].sort();
  return jsonResponse({
    success: true,
    config,
    limits: {
      foundation: MAX_FOUNDATION_CHARS,
      chunkText: 500,
      maxChunks: MAX_ADMIN_CHUNKS,
      injectedItems: MAX_GUIDELINE_ITEMS,
      injectedChars: MAX_GUIDELINE_CHARS,
    },
    builtinTags,
    builtinChunkCount: GUIDELINE_CHUNKS.length,
  });
}

async function handleSaveAdminGuidelines(request, env) {
  if (!checkAdminSecret(request, env)) return errorResponse('Неоторизиран достъп', 401, 'unauthorized');
  if (!env.FITNESS_KV) return errorResponse('KV не е конфигурирано', 500);

  let body;
  try { body = await request.json(); } catch { return errorResponse('Невалиден JSON', 400); }

  const config = normalizeAdminGuidelines({
    foundation: body.foundation,
    chunks: body.chunks,
    updatedAt: new Date().toISOString(),
  });

  await env.FITNESS_KV.put(ADMIN_GUIDELINES_KV_KEY, JSON.stringify(config));
  adminGuidelinesCache = config;
  adminGuidelinesCacheTime = Date.now();

  return jsonResponse({ success: true, config });
}

async function saveExerciseTranslations(env, translations) {
  await env.FITNESS_KV.put(EXERCISE_TRANSLATIONS_KV_KEY, JSON.stringify(translations));
  bundledTranslations = translations;
}

async function rebuildExerciseIndexInKv(env, translations, metadata) {
  const all = await fetchExerciseDataset(env.EXERCISE_DATASET_URL || null);
  const meta = metadata ?? await loadExerciseMetadata(env);
  const index = buildCompactIndex(all, translations, meta);
  memoryIndex = index;
  await env.FITNESS_KV.put(EXERCISE_INDEX_KV_KEY, JSON.stringify(index), { expirationTtl: EXERCISE_INDEX_TTL });
  return {
    count: index.length,
    withBg: index.filter((e) => e.instructionsLang === 'bg').length,
    withMeta: index.filter((e) => e.diff).length,
  };
}

async function handleGetTranslateExercisesStatus(request, env) {
  if (!checkAdminSecret(request, env)) return errorResponse('Неоторизиран достъп', 401, 'unauthorized');

  const translations = await loadExerciseTranslations(env);
  let all = [];
  try {
    all = await fetchExerciseDataset(env.EXERCISE_DATASET_URL || null);
  } catch (e) {
    return errorResponse(`Dataset: ${e.message}`, 502, 'dataset_error');
  }

  const stats = translationStats(all, translations);
  return jsonResponse({
    success: true,
    hasGemini: Boolean(env.GEMINI_API_KEY),
    hasKv: Boolean(env.FITNESS_KV),
    batchSize: WORKER_BATCH_SIZE,
    ...stats,
  });
}

async function handleRunTranslateExercises(request, env) {
  if (!checkAdminSecret(request, env)) return errorResponse('Неоторизиран достъп', 401, 'unauthorized');
  if (!env.GEMINI_API_KEY) return errorResponse('Липсва GEMINI_API_KEY в worker', 503, 'no_gemini');
  if (!env.FITNESS_KV) return errorResponse('KV не е конфигурирано', 500, 'no_kv');

  let body = {};
  try { body = await request.json(); } catch { body = {}; }

  const maxBatches = Math.min(Math.max(Number(body.batches) || 1, 1), 2);
  const force = Boolean(body.force);
  const rebuildIndex = body.rebuildIndex !== false;
  const batchSize = WORKER_BATCH_SIZE;

  const translations = await loadExerciseTranslations(env);
  const all = await fetchExerciseDataset(env.EXERCISE_DATASET_URL || null);
  const pending = listPendingExercises(all, translations, { force });
  const batches = chunkBatches(pending, batchSize).slice(0, maxBatches);

  let addedThisRun = 0;
  for (const batch of batches) {
    const model = env.GEMINI_MODEL || DEFAULT_TRANSLATE_MODEL;
    const chunk = await translateBatchResilient(env.GEMINI_API_KEY, batch, model);
    Object.assign(translations, chunk);
    addedThisRun += Object.keys(chunk).length;
  }

  if (addedThisRun > 0) await saveExerciseTranslations(env, translations);

  const stats = translationStats(all, translations);
  let indexInfo = null;
  if (rebuildIndex && stats.remaining === 0) {
    indexInfo = await rebuildExerciseIndexInKv(env, translations);
  }

  return jsonResponse({
    success: true,
    addedThisRun,
    batchesProcessed: batches.length,
    complete: stats.remaining === 0,
    indexRebuilt: Boolean(indexInfo),
    index: indexInfo,
    ...stats,
  });
}

async function handleGetClassifyExercisesStatus(request, env) {
  if (!checkAdminSecret(request, env)) return errorResponse('Неоторизиран достъп', 401, 'unauthorized');

  const metadata = await loadExerciseMetadata(env);
  let all = [];
  try {
    all = await fetchExerciseDataset(env.EXERCISE_DATASET_URL || null);
  } catch (e) {
    return errorResponse(`Dataset: ${e.message}`, 502, 'dataset_error');
  }

  const stats = classificationStats(all, metadata);
  return jsonResponse({
    success: true,
    hasGemini: Boolean(env.GEMINI_API_KEY),
    hasKv: Boolean(env.FITNESS_KV),
    batchSize: WORKER_CLASSIFY_BATCH_SIZE,
    ...stats,
  });
}

async function handleRunClassifyExercises(request, env) {
  if (!checkAdminSecret(request, env)) return errorResponse('Неоторизиран достъп', 401, 'unauthorized');
  if (!env.GEMINI_API_KEY) return errorResponse('Липсва GEMINI_API_KEY в worker', 503, 'no_gemini');
  if (!env.FITNESS_KV) return errorResponse('KV не е конфигурирано', 500, 'no_kv');

  let body = {};
  try { body = await request.json(); } catch { body = {}; }

  const maxBatches = Math.min(Math.max(Number(body.batches) || 1, 1), 20);
  const force = Boolean(body.force);
  const rebuildIndex = body.rebuildIndex !== false;

  const metadata = await loadExerciseMetadata(env);
  const translations = await loadExerciseTranslations(env);
  const all = await fetchExerciseDataset(env.EXERCISE_DATASET_URL || null);
  const pending = listPendingClassifications(all, metadata, { force });
  const batches = chunkBatches(pending, WORKER_CLASSIFY_BATCH_SIZE).slice(0, maxBatches);

  let addedThisRun = 0;
  for (const batch of batches) {
    const model = env.GEMINI_MODEL || DEFAULT_CLASSIFY_MODEL;
    const chunk = await classifyBatchResilient(env.GEMINI_API_KEY, batch, model);
    Object.assign(metadata, chunk);
    addedThisRun += Object.keys(chunk).length;
  }

  if (addedThisRun > 0) await saveExerciseMetadata(env, metadata);

  const stats = classificationStats(all, metadata);
  let indexInfo = null;
  if (rebuildIndex && (stats.remaining === 0 || addedThisRun > 0)) {
    indexInfo = await rebuildExerciseIndexInKv(env, translations, metadata);
  }

  return jsonResponse({
    success: true,
    addedThisRun,
    batchesProcessed: batches.length,
    complete: stats.remaining === 0,
    indexRebuilt: Boolean(indexInfo),
    index: indexInfo,
    ...stats,
  });
}

function randomConsultToken() {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function loadConsultConfig(env) {
  if (!env.FITNESS_KV) return { token: '' };
  const raw = await env.FITNESS_KV.get(CONSULT_CONFIG_KV_KEY, { type: 'json' });
  return raw && typeof raw === 'object' ? raw : { token: '' };
}

async function ensureConsultToken(env) {
  const config = await loadConsultConfig(env);
  if (config.token) return config;
  const next = { token: randomConsultToken(), createdAt: new Date().toISOString() };
  await env.FITNESS_KV.put(CONSULT_CONFIG_KV_KEY, JSON.stringify(next));
  return next;
}

async function validateConsultAccess(env, accessKey) {
  const config = await ensureConsultToken(env);
  if (!accessKey || String(accessKey) !== config.token) {
    return { ok: false, message: 'Невалиден или изтекъл линк за консултация' };
  }
  return { ok: true };
}

async function handleSubmitConsultation(request, env) {
  if (!env.FITNESS_KV) return errorResponse('KV не е конфигурирано', 500);

  let body;
  try { body = await request.json(); } catch { return errorResponse('Невалиден JSON', 400); }

  const access = await validateConsultAccess(env, body.accessKey);
  if (!access.ok) return errorResponse(access.message, 403, 'forbidden');

  const answers = body.answers;
  if (!answers || typeof answers !== 'object') return errorResponse('Липсват отговори', 400);
  if (!answers.gender || !answers.age) return errorResponse('Непълни основни данни', 400);

  const client = body.client || {};
  const name = String(client.name || '').trim();
  const contact = String(client.contact || '').trim();
  if (!name || !contact) return errorResponse('Липсват данни за контакт', 400);

  const id = `fc_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  const record = {
    id,
    clientName: name,
    clientContact: contact,
    answers,
    formState: body.formState && typeof body.formState === 'object' ? body.formState : null,
    summary: buildProfileSummary(answers),
    status: 'new',
    timestamp: new Date().toISOString(),
    userAgent: request.headers.get('User-Agent') || '',
  };

  await env.FITNESS_KV.put(`fitplan_consultation:${id}`, JSON.stringify(record));

  const listRaw = await env.FITNESS_KV.get(CONSULTATIONS_LIST_KV_KEY);
  const list = listRaw ? JSON.parse(listRaw) : [];
  list.unshift(id);
  if (list.length > MAX_CONSULTATIONS) list.length = MAX_CONSULTATIONS;
  await env.FITNESS_KV.put(CONSULTATIONS_LIST_KV_KEY, JSON.stringify(list));

  return jsonResponse({ success: true, id });
}

async function handleGetConsultations(request, env) {
  if (!checkAdminSecret(request, env)) return errorResponse('Неоторизиран достъп', 401, 'unauthorized');
  if (!env.FITNESS_KV) return errorResponse('KV не е конфигурирано', 500);

  const listRaw = await env.FITNESS_KV.get(CONSULTATIONS_LIST_KV_KEY);
  const ids = listRaw ? JSON.parse(listRaw) : [];
  const items = [];
  for (const id of ids) {
    const raw = await env.FITNESS_KV.get(`fitplan_consultation:${id}`);
    if (raw) items.push(JSON.parse(raw));
  }
  return jsonResponse({ success: true, consultations: items });
}

async function handleGetConsultConfig(request, env) {
  if (!checkAdminSecret(request, env)) return errorResponse('Неоторизиран достъп', 401, 'unauthorized');
  if (!env.FITNESS_KV) return errorResponse('KV не е конфигурирано', 500);

  const config = await ensureConsultToken(env);
  return jsonResponse({
    success: true,
    token: config.token,
    path: `fitness/consultation.html?k=${config.token}`,
    createdAt: config.createdAt || null,
  });
}

async function handleRegenerateConsultToken(request, env) {
  if (!checkAdminSecret(request, env)) return errorResponse('Неоторизиран достъп', 401, 'unauthorized');
  if (!env.FITNESS_KV) return errorResponse('KV не е конфигурирано', 500);

  const config = { token: randomConsultToken(), createdAt: new Date().toISOString() };
  await env.FITNESS_KV.put(CONSULT_CONFIG_KV_KEY, JSON.stringify(config));
  return jsonResponse({
    success: true,
    token: config.token,
    path: `fitness/consultation.html?k=${config.token}`,
  });
}

async function handleMarkConsultationRead(request, env, id) {
  if (!checkAdminSecret(request, env)) return errorResponse('Неоторизиран достъп', 401, 'unauthorized');
  if (!env.FITNESS_KV) return errorResponse('KV не е конфигурирано', 500);

  const raw = await env.FITNESS_KV.get(`fitplan_consultation:${id}`);
  if (!raw) return errorResponse('Консултацията не е намерена', 404, 'not_found');
  const record = JSON.parse(raw);
  record.status = 'read';
  record.readAt = new Date().toISOString();
  await env.FITNESS_KV.put(`fitplan_consultation:${id}`, JSON.stringify(record));
  return jsonResponse({ success: true });
}

// ============================================================================
// Админ: клиентски програми (бриф → AI → одобрение → линк)
// ============================================================================

function clientProgramKvKey(id) {
  return `fitplan_client_program:${id}`;
}

function trimClientProgramFields(body = {}) {
  const exampleScheme = String(body.exampleScheme || '').trim();
  const strictScheme = Boolean(body.strictScheme);
  const clientAnswers = body.clientAnswers && typeof body.clientAnswers === 'object' ? body.clientAnswers : null;
  const clientFormState = body.clientFormState && typeof body.clientFormState === 'object' ? body.clientFormState : null;
  const clientProfile = clientAnswers?.gender && clientAnswers?.age
    ? buildProfileSummary(clientAnswers).slice(0, MAX_CLIENT_PROFILE_CHARS)
    : '';
  return {
    clientName: String(body.clientName || '').trim().slice(0, 120),
    clientContact: String(body.clientContact || '').trim().slice(0, 200),
    clientProfile,
    clientAnswers,
    clientFormState,
    exampleScheme: exampleScheme.slice(0, MAX_EXAMPLE_SCHEME_CHARS),
    strictScheme,
    consultationId: String(body.consultationId || '').trim().slice(0, 80) || null,
  };
}

async function loadClientProgram(env, id) {
  const raw = await env.FITNESS_KV.get(clientProgramKvKey(id));
  return raw ? JSON.parse(raw) : null;
}

async function saveClientProgram(env, record) {
  await env.FITNESS_KV.put(clientProgramKvKey(record.id), JSON.stringify(record));
  const listRaw = await env.FITNESS_KV.get(CLIENT_PROGRAMS_LIST_KV_KEY);
  const list = listRaw ? JSON.parse(listRaw) : [];
  if (!list.includes(record.id)) {
    list.unshift(record.id);
    if (list.length > MAX_CLIENT_PROGRAMS) list.length = MAX_CLIENT_PROGRAMS;
    await env.FITNESS_KV.put(CLIENT_PROGRAMS_LIST_KV_KEY, JSON.stringify(list));
  }
}

function clientProgramPublicView(record) {
  const planId = record.planId || null;
  return {
    id: record.id,
    clientName: record.clientName,
    clientContact: record.clientContact,
    clientProfile: record.clientProfile,
    clientAnswers: record.clientAnswers || null,
    clientFormState: record.clientFormState || null,
    hasStructuredProfile: Boolean(record.clientAnswers?.gender),
    exampleScheme: record.exampleScheme,
    strictScheme: Boolean(record.strictScheme),
    consultationId: record.consultationId,
    status: record.status === 'approved' ? 'approved' : 'draft',
    planId,
    planTitle: record.planTitle || null,
    hasPlan: Boolean(planId),
    planBriefStale: Boolean(record.planBriefStale),
    planEditedAt: record.planEditedAt || null,
    clientLinkPath: record.status === 'approved' && planId
      ? clientPlanLinkPath(planId, record.planEditedAt)
      : null,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    approvedAt: record.approvedAt || null,
  };
}

async function handleListClientPrograms(request, env) {
  if (!checkAdminSecret(request, env)) return errorResponse('Неоторизиран достъп', 401, 'unauthorized');
  if (!env.FITNESS_KV) return errorResponse('KV не е конфигурирано', 500);

  const listRaw = await env.FITNESS_KV.get(CLIENT_PROGRAMS_LIST_KV_KEY);
  const ids = listRaw ? JSON.parse(listRaw) : [];
  const items = [];
  for (const id of ids) {
    const record = await loadClientProgram(env, id);
    if (record) items.push(clientProgramPublicView(record));
  }
  return jsonResponse({ success: true, programs: items });
}

async function handleSaveClientProgram(request, env) {
  if (!checkAdminSecret(request, env)) return errorResponse('Неоторизиран достъп', 401, 'unauthorized');
  if (!env.FITNESS_KV) return errorResponse('KV не е конфигурирано', 500);

  let body;
  try { body = await request.json(); } catch { return errorResponse('Невалиден JSON', 400); }

  if (body?.action === 'delete') {
    const id = String(body.id || '').trim();
    if (!id) return errorResponse('Липсва ID на програмата', 400);
    return deleteClientProgramRecord(env, id);
  }

  const fields = trimClientProgramFields(body);
  if (!fields.clientName) return errorResponse('Моля, въведи име на клиента', 400);
  if (fields.strictScheme) {
    if (!fields.exampleScheme) {
      return errorResponse('При „Само сглобяване“ попълни пълната програма в схемата', 400);
    }
  } else if (!fields.clientAnswers?.gender) {
    return errorResponse('Попълни въпросника (поне пол и основни данни)', 400);
  }

  const now = new Date().toISOString();
  let record = body.id ? await loadClientProgram(env, body.id) : null;

  if (record && record.status === 'approved') {
    return errorResponse('Одобрената програма не може да се редактира. Създай нова.', 400, 'locked');
  }

  if (!record) {
    record = {
      id: `fcp_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
      status: 'draft',
      planId: null,
      planTitle: null,
      createdAt: now,
      approvedAt: null,
    };
  } else {
    const briefChanged = fields.clientProfile !== record.clientProfile
      || fields.exampleScheme !== record.exampleScheme
      || Boolean(fields.strictScheme) !== Boolean(record.strictScheme)
      || JSON.stringify(fields.clientAnswers || null) !== JSON.stringify(record.clientAnswers || null)
      || JSON.stringify(fields.clientFormState || null) !== JSON.stringify(record.clientFormState || null);
    if (briefChanged && record.planId) {
      // Не изтриваме ръчно редактирания план — само маркираме, че схемата/профилът
      // вече не съвпадат с генерирания план. Планът остава за редакция/преглед,
      // докато треньорът не натисне „Генерирай“ или не запише от редактора.
      record.planBriefStale = true;
    }
  }

  Object.assign(record, fields, { status: 'draft', updatedAt: now });
  await saveClientProgram(env, record);
  return jsonResponse({ success: true, program: clientProgramPublicView(record) });
}

async function handleGenerateClientProgram(request, env, ctx, id) {
  if (!checkAdminSecret(request, env)) return errorResponse('Неоторизиран достъп', 401, 'unauthorized');
  if (!env.FITNESS_KV) return errorResponse('KV не е конфигурирано', 500);

  const record = await loadClientProgram(env, id);
  if (!record) return errorResponse('Програмата не е намерена', 404, 'not_found');
  if (record.status === 'approved') return errorResponse('Програмата вече е одобрена', 400, 'locked');
  if (!record.strictScheme && !record.clientAnswers?.gender) {
    return errorResponse('Попълни въпросника преди генерация', 400);
  }
  if (record.strictScheme && !record.exampleScheme?.trim()) {
    return errorResponse('Попълни схемата с пълната програма', 400);
  }

  const adminGuidelines = await loadAdminGuidelines(env);
  const genSource = {
    clientAnswers: record.clientAnswers || {},
    exampleScheme: record.exampleScheme,
    strictScheme: record.strictScheme,
    clientName: record.clientName,
    clientContact: record.clientContact,
  };
  const { userPrompt, coachProfileText, allowedEquipment, allowedGear, pickedApparatus, clientTags, guidelineLayers, hasScheme, strictAssembly, exerciseProfile, constraints, programSpec, dslSpec, schemeKind } = preparePlanGeneration(
    genSource,
    adminGuidelines,
    { buildProfileSummary, allowedEquipmentSet },
  );

  let plan;
  let coachContext;
  try {
    ({ plan, coachContext } = await executePlanGeneration(env, ctx, {
      userPrompt,
      coachProfileText,
      allowedEquipment,
      allowedGear,
      pickedApparatus,
      clientTags,
      adminConfig: adminGuidelines,
      guidelineLayers,
      hasScheme,
      strictAssembly,
      exerciseProfile,
      constraints,
      programSpec,
      dslSpec,
      answers: record.clientAnswers || null,
      trainerBrief: schemeKind === 'brief',
    }));
  } catch (e) {
    if (isPlanParseError(e)) {
      return errorResponse('AI върна невалиден план. Опитай отново или редактирай брифа.', 502, 'ai_invalid');
    }
    return errorResponse('AI услугата е временно недостъпна. Опитай отново след минута.', 502, 'ai_unavailable');
  }

  const oldPlanId = record.planId || null;
  const planId = crypto.randomUUID();
  const now = new Date().toISOString();

  if (oldPlanId) {
    const oldRecord = await env.FITNESS_KV.get(`plan:${oldPlanId}`, { type: 'json' });
    if (oldRecord?.plan) {
      await archiveClientProgramPlan(env, record.id, oldRecord, {
        source: 'ai_replace',
        planId: oldPlanId,
        note: `Заменен с нов AI план ${planId}`,
      });
    }
    if (oldPlanId !== planId) {
      await env.FITNESS_KV.delete(`plan:${oldPlanId}`);
    }
  }

  await env.FITNESS_KV.put(`plan:${planId}`, JSON.stringify({
    plan,
    coachContext,
    createdAt: now,
    regeneratedAt: now,
    status: 'draft',
    clientProgramId: record.id,
    clientName: record.clientName,
    allowedEquipment: allowedEquipment ? [...allowedEquipment] : null,
    pickedApparatus: pickedApparatus?.length ? [...pickedApparatus] : null,
    exerciseProfile: compactExerciseProfile(exerciseProfile),
  }), { expirationTtl: PLAN_TTL });

  record.planId = planId;
  record.planTitle = plan.title || null;
  record.status = 'draft';
  record.updatedAt = now;
  record.planEditedAt = now;
  record.approvedAt = null;
  record.planBriefStale = false;
  await saveClientProgram(env, record);

  return jsonResponse({
    success: true,
    program: clientProgramPublicView(record),
    planId,
    replacedPlanId: oldPlanId,
  });
}

async function handleApproveClientProgram(request, env, id) {
  if (!checkAdminSecret(request, env)) return errorResponse('Неоторизиран достъп', 401, 'unauthorized');
  if (!env.FITNESS_KV) return errorResponse('KV не е конфигурирано', 500);

  const record = await loadClientProgram(env, id);
  if (!record) return errorResponse('Програмата не е намерена', 404, 'not_found');
  if (record.status === 'approved' && record.planId) {
    const path = clientPlanLinkPath(record.planId, record.planEditedAt);
    return jsonResponse({ success: true, planId: record.planId, path, program: clientProgramPublicView(record) });
  }
  if (!record.planId) return errorResponse('Първо генерирай програмата с AI', 400);

  const planRecord = await env.FITNESS_KV.get(`plan:${record.planId}`, { type: 'json' });
  if (!planRecord?.plan?.days?.length) return errorResponse('Планът не е намерен. Генерирай отново.', 404, 'not_found');

  const now = new Date().toISOString();
  planRecord.status = 'approved';
  planRecord.approvedAt = now;
  await env.FITNESS_KV.put(`plan:${record.planId}`, JSON.stringify(planRecord), { expirationTtl: PLAN_TTL });

  record.status = 'approved';
  record.approvedAt = now;
  record.updatedAt = now;
  if (!record.planEditedAt) {
    record.planEditedAt = planRecord.editedAt || planRecord.regeneratedAt || planRecord.createdAt || now;
  }
  await saveClientProgram(env, record);

  const path = clientPlanLinkPath(record.planId, record.planEditedAt);
  return jsonResponse({ success: true, planId: record.planId, path, program: clientProgramPublicView(record) });
}

function equipmentNormsFromPlan(plan) {
  const set = new Set();
  for (const day of plan?.days || []) {
    for (const ex of day.exercises || []) {
      const eq = normalizeText(ex.equipmentHint);
      if (eq) set.add(eq);
    }
  }
  return set.size ? set : null;
}

/** Същите ограничения като при GET /api/plan — за WYSIWYG в админ редактора. */
function planClientEnrichmentOptions(planRecord) {
  return {
    allowedEquipment: planRecord.allowedEquipment ? new Set(planRecord.allowedEquipment) : null,
    pickedApparatus: planRecord.pickedApparatus || null,
    exerciseProfile: planRecord.exerciseProfile || null,
  };
}

function enrichPlanForClientView(plan, index, planRecord, env) {
  if (!index) return plan;
  return enrichPlanWithExercises(JSON.parse(JSON.stringify(plan)), index, {
    env,
    ...planClientEnrichmentOptions(planRecord),
    skipEquipmentSwap: true,
  });
}

/**
 * Зарежда структурирания план (дни/упражнения) за ръчна редакция в админ
 * редактора. Работи независимо от draft/approved статус — одобрена
 * програма може да се коригира без нова AI генерация.
 */
async function handleAdminGetClientProgramPlan(request, env, ctx, id) {
  if (!checkAdminSecret(request, env)) return errorResponse('Неоторизиран достъп', 401, 'unauthorized');
  if (!env.FITNESS_KV) return errorResponse('KV не е конфигурирано', 500);

  const record = await loadClientProgram(env, id);
  if (!record) return errorResponse('Програмата не е намерена', 404, 'not_found');
  if (!record.planId) return errorResponse('Няма генериран план — генерирай първо с AI', 404, 'not_found');

  const planRecord = await env.FITNESS_KV.get(`plan:${record.planId}`, { type: 'json' });
  if (!planRecord?.plan) return errorResponse('Планът не е намерен. Генерирай отново.', 404, 'not_found');

  const index = await loadExerciseIndex(env, ctx);
  // Същото обогатяване като клиентския преглед — редакторът показва това, което вижда клиентът.
  const plan = enrichPlanForClientView(planRecord.plan, index, planRecord, env);

  return jsonResponse({
    success: true,
    planId: record.planId,
    plan,
    status: planRecord.status || 'draft',
  }, 200, { 'Cache-Control': 'private, no-cache, no-store, must-revalidate' });
}

/**
 * Записва ръчно редактиран план (упражнения/дни/пренареждане) — без AI.
 * Минава през същия детерминистичен pipeline като след AI генерация
 * (normalizePlan → enrichPlanWithExercises → sanitizePlanBulgarian), за
 * да излязат коректни BG имена, медия и алтернативи за новите/сменените
 * упражнения.
 */
async function handleAdminUpdateClientProgramPlan(request, env, ctx, id) {
  if (!checkAdminSecret(request, env)) return errorResponse('Неоторизиран достъп', 401, 'unauthorized');
  if (!env.FITNESS_KV) return errorResponse('KV не е конфигурирано', 500);

  const record = await loadClientProgram(env, id);
  if (!record) return errorResponse('Програмата не е намерена', 404, 'not_found');
  if (!record.planId) return errorResponse('Няма генериран план за редакция', 404, 'not_found');

  let body;
  try { body = await request.json(); } catch { return errorResponse('Невалиден JSON', 400); }
  if (!body?.plan) return errorResponse('Липсва план', 400);

  materializeExercisesFromMatch(body.plan);

  let plan;
  try {
    plan = normalizePlan(body.plan);
  } catch (e) {
    return errorResponse(`Невалиден план: ${e.message}`, 400);
  }

  const planRecord = await env.FITNESS_KV.get(`plan:${record.planId}`, { type: 'json' });
  if (!planRecord) return errorResponse('Планът не е намерен. Генерирай отново.', 404, 'not_found');

  await archiveClientProgramPlan(env, id, planRecord, {
    source: 'manual_edit',
    planId: record.planId,
  });

  sanitizePlanBulgarian(plan);

  const now = new Date().toISOString();
  planRecord.plan = plan;
  planRecord.editedAt = now;
  await env.FITNESS_KV.put(`plan:${record.planId}`, JSON.stringify(planRecord), { expirationTtl: PLAN_TTL });

  record.planTitle = plan.title || record.planTitle;
  record.updatedAt = now;
  record.planEditedAt = now;
  record.planBriefStale = false;
  await saveClientProgram(env, record);

  const index = await loadExerciseIndex(env, ctx);
  const displayPlan = enrichPlanForClientView(plan, index, planRecord, env);
  return jsonResponse({ success: true, plan: displayPlan, program: clientProgramPublicView(record) });
}

async function handleAdminListClientProgramPlanHistory(request, env, id) {
  if (!checkAdminSecret(request, env)) return errorResponse('Неоторизиран достъп', 401, 'unauthorized');
  if (!env.FITNESS_KV) return errorResponse('KV не е конфигурирано', 500);

  const record = await loadClientProgram(env, id);
  if (!record) return errorResponse('Програмата не е намерена', 404, 'not_found');

  const revisions = await loadPlanHistoryIndex(env, id);
  return jsonResponse({
    success: true,
    programId: id,
    planId: record.planId || null,
    revisions: revisions.map(formatPlanHistoryEntry),
    sourceLabels: PLAN_HISTORY_SOURCE_LABELS,
  }, 200, { 'Cache-Control': 'private, no-cache, no-store, must-revalidate' });
}

async function handleAdminRestoreClientProgramPlan(request, env, ctx, id) {
  if (!checkAdminSecret(request, env)) return errorResponse('Неоторизиран достъп', 401, 'unauthorized');
  if (!env.FITNESS_KV) return errorResponse('KV не е конфигурирано', 500);

  const record = await loadClientProgram(env, id);
  if (!record) return errorResponse('Програмата не е намерена', 404, 'not_found');
  if (!record.planId) return errorResponse('Няма активен план за възстановяване', 404, 'not_found');

  let body;
  try { body = await request.json(); } catch { return errorResponse('Невалиден JSON', 400); }
  const revisionId = String(body?.revisionId || '').trim();
  if (!revisionId) return errorResponse('Липсва revisionId', 400);

  const snapshot = await getClientProgramPlanRevision(env, id, revisionId);
  if (!snapshot?.plan) return errorResponse('Версията не е намерена', 404, 'not_found');

  const current = await env.FITNESS_KV.get(`plan:${record.planId}`, { type: 'json' });
  if (current?.plan) {
    await archiveClientProgramPlan(env, id, current, {
      source: 'before_restore',
      planId: record.planId,
      note: `Преди възстановяване на ${revisionId}`,
    });
  }

  const now = new Date().toISOString();
  const restored = {
    ...snapshot,
    editedAt: now,
    restoredAt: now,
    restoredFrom: revisionId,
  };
  await env.FITNESS_KV.put(`plan:${record.planId}`, JSON.stringify(restored), { expirationTtl: PLAN_TTL });

  record.planTitle = restored.plan?.title || record.planTitle;
  record.updatedAt = now;
  record.planEditedAt = now;
  record.planBriefStale = false;
  await saveClientProgram(env, record);

  const index = await loadExerciseIndex(env, ctx);
  const displayPlan = enrichPlanForClientView(restored.plan, index, restored, env);
  return jsonResponse({
    success: true,
    plan: displayPlan,
    program: clientProgramPublicView(record),
    restoredRevisionId: revisionId,
  });
}

async function deleteClientProgramRecord(env, id) {
  const record = await loadClientProgram(env, id);
  if (!record) return errorResponse('Програмата не е намерена', 404, 'not_found');

  if (record.planId) await env.FITNESS_KV.delete(`plan:${record.planId}`);
  await env.FITNESS_KV.delete(clientProgramKvKey(id));
  const listRaw = await env.FITNESS_KV.get(CLIENT_PROGRAMS_LIST_KV_KEY);
  const list = listRaw ? JSON.parse(listRaw) : [];
  await env.FITNESS_KV.put(CLIENT_PROGRAMS_LIST_KV_KEY, JSON.stringify(list.filter((x) => x !== id)));
  return jsonResponse({ success: true });
}

async function handleDeleteClientProgram(request, env, id) {
  if (!checkAdminSecret(request, env)) return errorResponse('Неоторизиран достъп', 401, 'unauthorized');
  if (!env.FITNESS_KV) return errorResponse('KV не е конфигурирано', 500);
  return deleteClientProgramRecord(env, id);
}

async function loadKvExerciseMetadata(env) {
  if (!env?.FITNESS_KV) return {};
  try {
    const kv = await env.FITNESS_KV.get(EXERCISE_METADATA_KV_KEY, { type: 'json' });
    return kv && typeof kv === 'object' ? kv : {};
  } catch {
    return {};
  }
}

async function loadKvExerciseTranslations(env) {
  if (!env?.FITNESS_KV) return {};
  try {
    const kv = await env.FITNESS_KV.get(EXERCISE_TRANSLATIONS_KV_KEY, { type: 'json' });
    return kv && typeof kv === 'object' ? kv : {};
  } catch {
    return {};
  }
}

async function loadExerciseCatalogContext(env) {
  const [all, bundledMeta, kvMetaRaw, bundledTr, kvTr] = await Promise.all([
    fetchExerciseDataset(env.EXERCISE_DATASET_URL || null),
    loadBundledMetadata(),
    loadKvExerciseMetadata(env),
    loadBundledTranslations(),
    loadKvExerciseTranslations(env),
  ]);
  // Само KV записите, които реално важат (ръчни или по-нова версия от bundled)
  const kvMeta = effectiveKvMetadata(bundledMeta, kvMetaRaw);
  const mergedMeta = { ...bundledMeta, ...kvMeta };
  const mergedTr = { ...(bundledTr || {}), ...kvTr };
  const index = buildCompactIndex(all, mergedTr, mergedMeta);
  const rawById = Object.fromEntries(all.map((row) => [String(row.id), row]));
  return { all, index, rawById, bundledMeta, kvMeta, bundledTr, kvTr, mergedMeta, mergedTr };
}

async function handleGetExerciseCatalog(request, env, url) {
  if (!checkAdminSecret(request, env)) return errorResponse('Неоторизиран достъп', 401, 'unauthorized');

  const ctx = await loadExerciseCatalogContext(env);
  const records = buildCatalogFromIndex(
    ctx.index,
    ctx.rawById,
    ctx.bundledMeta,
    ctx.kvMeta,
    ctx.bundledTr,
    ctx.kvTr,
  );
  const filtered = filterCatalogRecords(records, {
    q: url.searchParams.get('q') || '',
    diff: url.searchParams.get('diff') || '',
    equipment: url.searchParams.get('equipment') || '',
    excluded: url.searchParams.get('excluded') || '',
    overridden: url.searchParams.get('overridden') || '',
    category: url.searchParams.get('category') || '',
    pattern: url.searchParams.get('pattern') || '',
    mechanic: url.searchParams.get('mechanic') || '',
  });
  const page = paginateCatalogRecords(
    filtered,
    url.searchParams.get('page'),
    url.searchParams.get('limit'),
  );

  return jsonResponse({
    success: true,
    hasKv: Boolean(env.FITNESS_KV),
    totalInDataset: ctx.index.length,
    ...page,
  });
}

async function handleGetExerciseCatalogItem(request, env, id) {
  if (!checkAdminSecret(request, env)) return errorResponse('Неоторизиран достъп', 401, 'unauthorized');

  const ctx = await loadExerciseCatalogContext(env);
  const entry = ctx.index.find((row) => String(row.id) === String(id));
  if (!entry) return errorResponse('Упражнението не е намерено', 404, 'not_found');

  const record = buildCatalogRecord(
    entry,
    ctx.rawById[String(id)] || null,
    ctx.bundledMeta,
    ctx.kvMeta,
    ctx.bundledTr,
    ctx.kvTr,
  );

  return jsonResponse({ success: true, item: record });
}

async function handleUpdateExerciseCatalogItem(request, env, id) {
  if (!checkAdminSecret(request, env)) return errorResponse('Неоторизиран достъп', 401, 'unauthorized');
  if (!env.FITNESS_KV) return errorResponse('KV не е конфигурирано', 500, 'no_kv');

  let body;
  try { body = await request.json(); } catch { return errorResponse('Невалиден JSON', 400); }

  const ctx = await loadExerciseCatalogContext(env);
  const raw = ctx.rawById[String(id)];
  if (!raw) return errorResponse('Упражнението не е намерено', 404, 'not_found');

  const patch = normalizeCatalogPatch(body, raw);
  if (patch.errors.length && !patch.metadata && !patch.translation) {
    return errorResponse(patch.errors.join('; '), 400, 'invalid_patch');
  }

  const kvMeta = await loadKvExerciseMetadata(env);
  const kvTr = await loadKvExerciseTranslations(env);
  const applied = applyCatalogPatchToStores(id, patch, kvMeta, kvTr);

  if (patch.metadata) await saveExerciseMetadata(env, applied.metadata);
  if (patch.translation) await saveExerciseTranslations(env, applied.translations);

  const mergedMeta = mergeMetadataStores(ctx.bundledMeta, applied.metadata);
  const mergedTr = { ...(ctx.bundledTr || {}), ...applied.translations };
  const index = buildCompactIndex(ctx.all, mergedTr, mergedMeta);
  const entry = index.find((row) => String(row.id) === String(id));
  const indexInfo = await rebuildExerciseIndexInKv(env, mergedTr, mergedMeta);

  return jsonResponse({
    success: true,
    item: buildCatalogRecord(entry, raw, ctx.bundledMeta, effectiveKvMetadata(ctx.bundledMeta, applied.metadata), ctx.bundledTr, applied.translations),
    indexRebuilt: Boolean(indexInfo),
    index: indexInfo,
  });
}

async function handleExportExerciseCatalog(request, env) {
  if (!checkAdminSecret(request, env)) return errorResponse('Неоторизиран достъп', 401, 'unauthorized');

  const ctx = await loadExerciseCatalogContext(env);
  const records = buildCatalogFromIndex(
    ctx.index,
    ctx.rawById,
    ctx.bundledMeta,
    ctx.kvMeta,
    ctx.bundledTr,
    ctx.kvTr,
  );
  const payload = exportCatalogPayload(records);
  return jsonResponse({ success: true, ...payload });
}

async function handleImportExerciseCatalog(request, env) {
  if (!checkAdminSecret(request, env)) return errorResponse('Неоторизиран достъп', 401, 'unauthorized');
  if (!env.FITNESS_KV) return errorResponse('KV не е конфигурирано', 500, 'no_kv');

  let body;
  try { body = await request.json(); } catch { return errorResponse('Невалиден JSON', 400); }

  const kvMeta = await loadKvExerciseMetadata(env);
  const kvTr = await loadKvExerciseTranslations(env);
  const imported = importCatalogPayload(body, kvMeta, kvTr);
  await saveExerciseMetadata(env, imported.metadata);
  await saveExerciseTranslations(env, imported.translations);

  const ctx = await loadExerciseCatalogContext(env);
  const mergedMeta = mergeMetadataStores(ctx.bundledMeta, imported.metadata);
  const mergedTr = { ...(ctx.bundledTr || {}), ...imported.translations };
  const indexInfo = await rebuildExerciseIndexInKv(env, mergedTr, mergedMeta);

  return jsonResponse({
    success: true,
    updated: imported.updated,
    indexRebuilt: Boolean(indexInfo),
    index: indexInfo,
  });
}

async function handleBulkSaveExerciseCatalog(request, env) {
  if (!checkAdminSecret(request, env)) return errorResponse('Неоторизиран достъп', 401, 'unauthorized');
  if (!env.FITNESS_KV) return errorResponse('KV не е конфигурирано', 500, 'no_kv');

  let body;
  try { body = await request.json(); } catch { return errorResponse('Невалиден JSON', 400); }

  const items = Array.isArray(body?.items) ? body.items : [];
  if (!items.length) return errorResponse('Няма промени за запис', 400, 'empty');

  const ctx = await loadExerciseCatalogContext(env);
  let kvMeta = await loadKvExerciseMetadata(env);
  let kvTr = await loadKvExerciseTranslations(env);
  let updated = 0;

  for (const item of items) {
    const id = String(item?.id ?? '');
    const raw = ctx.rawById[id];
    if (!id || !raw) continue;
    const patch = normalizeCatalogPatch(item, raw);
    if (!patch.metadata && !patch.translation) continue;
    const applied = applyCatalogPatchToStores(id, patch, kvMeta, kvTr);
    kvMeta = applied.metadata;
    kvTr = applied.translations;
    updated += 1;
  }

  if (!updated) return errorResponse('Няма валидни промени', 400, 'invalid');

  await saveExerciseMetadata(env, kvMeta);
  await saveExerciseTranslations(env, kvTr);
  const mergedMeta = mergeMetadataStores(ctx.bundledMeta, kvMeta);
  const mergedTr = { ...(ctx.bundledTr || {}), ...kvTr };
  const indexInfo = await rebuildExerciseIndexInKv(env, mergedTr, mergedMeta);

  return jsonResponse({
    success: true,
    updated,
    indexRebuilt: Boolean(indexInfo),
    index: indexInfo,
  });
}

// ============================================================================
// Router
// ============================================================================

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: { ...CORS_HEADERS, 'Access-Control-Max-Age': '86400' } });
    }

    try {
      if (request.method === 'GET' && (path === '/' || path === '/api/health')) {
        return jsonResponse({
          success: true,
          service: 'aidiet-fitness',
          version: 1,
          providers: { gemini: Boolean(env.GEMINI_API_KEY), deepseek: Boolean(env.DEEPSEEK_API_KEY), openai: Boolean(env.OPENAI_API_KEY) },
          kv: Boolean(env.FITNESS_KV),
        });
      }
      if (request.method === 'POST' && path === '/api/plan/generate') {
        return await handleGeneratePlan(request, env, ctx);
      }
      const planMatch = path.match(/^\/api\/plan\/([A-Za-z0-9-]{8,64})$/);
      if (request.method === 'GET' && planMatch) {
        return await handleGetPlan(planMatch[1], env, ctx);
      }
      if (request.method === 'POST' && path === '/api/coach') {
        return await handleCoach(request, env);
      }
      if (request.method === 'GET' && path === '/api/exercises/search') {
        return await handleExerciseSearch(url, env, ctx);
      }
      if (request.method === 'GET' && path === '/api/admin/fitplan/guidelines') {
        return await handleGetAdminGuidelines(request, env);
      }
      if (request.method === 'POST' && path === '/api/admin/fitplan/guidelines') {
        return await handleSaveAdminGuidelines(request, env);
      }
      if (request.method === 'GET' && path === '/api/admin/fitplan/translate-exercises') {
        return await handleGetTranslateExercisesStatus(request, env);
      }
      if (request.method === 'GET' && path === '/api/admin/fitplan/classify-exercises') {
        return await handleGetClassifyExercisesStatus(request, env);
      }
      if (request.method === 'POST' && path === '/api/fitplan/consultation') {
        return await handleSubmitConsultation(request, env);
      }
      if (request.method === 'GET' && path === '/api/admin/fitplan/consultations') {
        return await handleGetConsultations(request, env);
      }
      if (request.method === 'GET' && path === '/api/admin/fitplan/consult-config') {
        return await handleGetConsultConfig(request, env);
      }
      if (request.method === 'POST' && path === '/api/admin/fitplan/consult-config') {
        return await handleRegenerateConsultToken(request, env);
      }
      const consultReadMatch = path.match(/^\/api\/admin\/fitplan\/consultations\/([A-Za-z0-9_-]+)\/read$/);
      if (request.method === 'POST' && consultReadMatch) {
        return await handleMarkConsultationRead(request, env, consultReadMatch[1]);
      }
      if (request.method === 'GET' && path === '/api/admin/fitplan/client-programs') {
        return await handleListClientPrograms(request, env);
      }
      if (request.method === 'POST' && path === '/api/admin/fitplan/client-programs') {
        return await handleSaveClientProgram(request, env);
      }
      const clientProgramGenerateMatch = path.match(/^\/api\/admin\/fitplan\/client-programs\/([A-Za-z0-9_-]+)\/generate$/);
      if (request.method === 'POST' && clientProgramGenerateMatch) {
        return await handleGenerateClientProgram(request, env, ctx, clientProgramGenerateMatch[1]);
      }
      const clientProgramApproveMatch = path.match(/^\/api\/admin\/fitplan\/client-programs\/([A-Za-z0-9_-]+)\/approve$/);
      if (request.method === 'POST' && clientProgramApproveMatch) {
        return await handleApproveClientProgram(request, env, clientProgramApproveMatch[1]);
      }
      const clientProgramPlanHistoryMatch = path.match(/^\/api\/admin\/fitplan\/client-programs\/([A-Za-z0-9_-]+)\/plan\/history$/);
      if (request.method === 'GET' && clientProgramPlanHistoryMatch) {
        return await handleAdminListClientProgramPlanHistory(request, env, clientProgramPlanHistoryMatch[1]);
      }
      const clientProgramPlanRestoreMatch = path.match(/^\/api\/admin\/fitplan\/client-programs\/([A-Za-z0-9_-]+)\/plan\/restore$/);
      if (request.method === 'POST' && clientProgramPlanRestoreMatch) {
        return await handleAdminRestoreClientProgramPlan(request, env, ctx, clientProgramPlanRestoreMatch[1]);
      }
      const clientProgramPlanMatch = path.match(/^\/api\/admin\/fitplan\/client-programs\/([A-Za-z0-9_-]+)\/plan$/);
      if (request.method === 'GET' && clientProgramPlanMatch) {
        return await handleAdminGetClientProgramPlan(request, env, ctx, clientProgramPlanMatch[1]);
      }
      if (request.method === 'POST' && clientProgramPlanMatch) {
        return await handleAdminUpdateClientProgramPlan(request, env, ctx, clientProgramPlanMatch[1]);
      }
      const clientProgramDeleteMatch = path.match(/^\/api\/admin\/fitplan\/client-programs\/([A-Za-z0-9_-]+)(?:\/delete)?$/);
      if (request.method === 'DELETE' && clientProgramDeleteMatch) {
        return await handleDeleteClientProgram(request, env, clientProgramDeleteMatch[1]);
      }
      const clientProgramDeletePostMatch = path.match(/^\/api\/admin\/fitplan\/client-programs\/([A-Za-z0-9_-]+)\/delete$/);
      if (request.method === 'POST' && clientProgramDeletePostMatch) {
        return await handleDeleteClientProgram(request, env, clientProgramDeletePostMatch[1]);
      }
      if (request.method === 'POST' && path === '/api/admin/fitplan/classify-exercises') {
        try {
          return await handleRunClassifyExercises(request, env);
        } catch (e) {
          console.error('classify-exercises:', e.stack || e.message);
          return errorResponse(e.message || 'Грешка при класификация', 500, 'classify_error');
        }
      }
      if (request.method === 'POST' && path === '/api/admin/fitplan/translate-exercises') {
        try {
          return await handleRunTranslateExercises(request, env);
        } catch (e) {
          console.error('translate-exercises:', e.stack || e.message);
          return errorResponse(e.message || 'Грешка при превод', 500, 'translate_error');
        }
      }
      if (request.method === 'GET' && path === '/api/admin/fitplan/exercise-catalog/export') {
        return await handleExportExerciseCatalog(request, env);
      }
      if (request.method === 'POST' && path === '/api/admin/fitplan/exercise-catalog/import') {
        return await handleImportExerciseCatalog(request, env);
      }
      if (request.method === 'POST' && path === '/api/admin/fitplan/exercise-catalog/save') {
        return await handleBulkSaveExerciseCatalog(request, env);
      }
      if (request.method === 'GET' && path === '/api/admin/fitplan/exercise-catalog') {
        return await handleGetExerciseCatalog(request, env, url);
      }
      const exerciseCatalogItemMatch = path.match(/^\/api\/admin\/fitplan\/exercise-catalog\/([A-Za-z0-9_-]+)$/);
      if (request.method === 'GET' && exerciseCatalogItemMatch) {
        return await handleGetExerciseCatalogItem(request, env, exerciseCatalogItemMatch[1]);
      }
      if (request.method === 'PUT' && exerciseCatalogItemMatch) {
        return await handleUpdateExerciseCatalogItem(request, env, exerciseCatalogItemMatch[1]);
      }
      return errorResponse('Не е намерено', 404, 'not_found');
    } catch (e) {
      console.error('Необработена грешка:', e.stack || e.message);
      return errorResponse('Вътрешна грешка', 500, 'internal');
    }
  },
};
