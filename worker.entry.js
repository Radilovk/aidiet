import {
  getPlanStepResponseSchema,
  getPlanSystemInstruction,
} from './plan-response-schemas.js';
import {
  serializeUserProfile,
  serializeBackendCalculations,
  formatPromptValue,
  estimateTokenCount,
} from './context-compression.js';
import { buildAnalyticsSummary, adherenceOptions } from './analytics-compression.js';
import { mergeGameData } from './game-data-merge.js';
import {
  applyJsonPatches,
  buildPatchDocument,
  mergePatchDocument,
} from './json-patch.js';
import { buildClientCard, buildChatContext } from './client-card.js';
import fitnessWorker from './fitness/worker.js';
import { handleStudioApi, handleStudioSite, fcmSetup as studioFcmSetup, studioArrive, studioGoogle } from './studio-platform/index.js';
import { handleAppDomain } from './app-domain.js';
import { handleI18nTranslate, languageDirective } from './i18n-server.js';
import { emailTemplateFor, localizeEmailHtml, RESET_SUBJECT } from './email-i18n.js';
import { MEAL_CARRY_MAX_DISTORTION } from './meal-day-sync.js';
import {
  parseMealDescription,
  calorieTolerance,
  MAX_MEAL_WEIGHT_GRAMS,
  mealWeightGramsFromDescription,
} from './food-nutrition.js';
import {
  validateDataAdequacyIssues,
  runDeterministicValidation,
  criticalGate,
} from './questionnaire-validation.mjs';
import {
  normalizeAnalysisOutput,
  enforceKetoMacroGuardrails,
  minMealWeightGrams,
  removeBreakfastSlotFromDay,
  userSkipsBreakfast,
  isMealCaloriesAdequate,
  slotCalorieTolerance,
  MAX_LATE_SNACK_CALORIES,
} from './plan-normalize.js';
import {
  validateProductNamesInCatalog,
  validateProductNamesAgainstProtocol,
  validateProductNamesAgainstDiet,
} from './food-catalog.js';
import {
  validateMealCombinations,
  validateWeekPlanDayCoherence,
  validateWeeklyDishVariety,
} from './meal-combinations.js';
import { setCatalogOverlay, setDishOverlay } from './food-registry.js';
import { ensurePlanSourceMeta } from './plan-source-meta.js';
import { DAYS_PER_CHUNK } from './step3-chunk.js';
import { buildPlanEngineMeta } from './plan-engine.js';
import {
  calculateBMR,
  calculateActivityTDEE,
  calculateTDEE,
  calculateMacronutrientRatios,
  calculateSafeDeficit,
} from './energy.js';
import { buildDeterministicAnalysis, mergeAnalysisNarrative, syncForecastToEnergy } from './analysis-deterministic.js';
import { buildPlanSummary } from './plan-summary.js';
import {
  buildNutritionPlan,
  isEnginePlan,
  reconcileEnginePlan,
  ENGINE_ID,
  PLAN_MODIFICATION_CODES,
  mergePlanModifications,
} from './nutrition-engine/index.js';
import { buildEngineStrategy } from './nutrition-engine/strategy.js';
import { choiceVocabulary, unresolvedChoiceNames, normalizeChoiceNames } from './nutrition-engine/food-choice.js';
import {
  VOCABULARY,
  collectFreeText,
  textHash,
  normalizeIntakeHints,
  normalizeFeedbackHints,
  collectQuestionAnswers,
  describeCodes,
  codeMeanings,
  normalizeSwaps,
  weekDigest,
  profileBrief,
} from './nutrition-engine/ai-assist.js';
import { compileProfile, reproductiveStatus } from './profile-code.js';
import {
  deliberate,
  normalizeGoalOpinion,
  reviewGoalOpinion,
  normalizeWeeklyOpinion,
  reviewWeeklyOpinion,
  weeklyLimits,
  councilSummary,
  weeklyCouncilNeeded,
  COUNCIL_MODIFICATION_CODES,
  councilOutcome,
  summarizeCouncilOutcomes,
  GOAL_SOFT_PCT,
  WEEKLY_SOFT_KCAL,
} from './nutrition-engine/council.js';
import GoalModel from './goal-model.js';
import { guardClientText } from './nutrition-engine/text-guard.js';
import { mealSwapsOf, learnDishPreference } from './nutrition-engine/dish-learning.js';
import { DISHES_BY_ID } from './nutrition-engine/knowledge.js';
import { planVoiceVars, normalizePlanVoice, applyPlanVoice, planDishIds, voiceSummary, voiceRepairPrompt, mergeVoiceRepair } from './nutrition-engine/ai-voice.js';
import { DEFAULT_PLAN_VOICE_PROMPT } from './nutrition-engine/plan-voice-prompt.js';
import {
  weeklyQuestionsFor,
  weightGapWeeks,
  readCheckin,
  decideWeeklyAdjustment,
  weeklyMessage,
  pickWeighIn,
  strengthOnly,
  workoutsAnswerOf,
  autoWeeklyAction,
  needsSafetyRebuild,
  WEEKLY_CYCLE_MS,
  WEEKLY_OVERDUE_GRACE_MS,
} from './nutrition-engine/monitoring.js';
import {
  buildEnergyContract,
  applyDeterministicEnergyContract,
  applyBoundedMetabolicReview,
} from './step1-deterministic.js';
import { enrichUserDataEngineContext } from './questionnaire-engine-map.js';
import { applyEnrichment, mergeFacts, normalizeFact, recalcLevel, deriveEnrichment, isUrgent, DEVICE_KINDS } from './enrichment.js';
import { essenceText, digestDue, normalizeDigest, DIGEST_APPROACH } from './health-essence.js';
import { irisText } from './enrichment-iris.js';
import { crossCheckText } from './cross-check.js';
import { sanitizeQuestions, relevantQuestion, clarifyPromptBlock, extractClarify } from './chat-clarify.js';
import Pricing from './pricing-config.js';
import { gateFeature, planUsesAI, resolveAccess, writeAccess, readAccess, readUsage, quotaMap, normalizeAccess, paywallEnabled, PAYWALL_KEY, usageWindow } from './access-control.js';
import { handleRewards, handleRewardsRedeem, handleRewardCodeStatus, handleInviteStatus, handlePartnerVerify, handleRewardsContent, handleRewardsImage, handleAdminRewardsContent, handleAdminRewardsImage, handleRewardsChallenge, handleRewardsEvent, handleAdminRewardsReport, noteInviteSignup } from './rewards.js';
import { handleBillingCheckout, handleBillingConfirm, handleBillingWebhook, handleVoucherStatus, billingReady, stripeMode, emoeatCredit, useEmoeatCredit } from './billing.js';
import { handleIrisTicket, handleIrisGemini, handleIrisStatus, handleIrisPass, handleIrisRedeem } from './iris-gate.js';
import { verifyTurnstile, turnstileSiteKey, BOT_MESSAGE } from './turnstile.js';
import { handleReviewGet, handleReviewApply, maybeFireReview, reviewOnPending, runPlanReview, isRiskyProfile, applyReviewCorrection, markAutoActivated } from './plan-review.js';
import { budgetOk, dailySpend, budgetLimit, noteSpend, addSpend, BUDGET_KEY } from './spend.js';
import { claudeReaderAvailable, readLabsWithClaude, assessDocumentWithClaude } from './document-reader.js';
import { resolveGeminiModel } from './gemini-models.js';
import { resolveDeepSeekModel, isDeepSeekModel, deepseekThinking, DEEPSEEK_VISION_MODEL, deepSeekAllowed, withoutDeepSeek } from './deepseek-models.js';

/** Известие до админа при 50% / 100% от дневния AI таван (push в админ панела). */
const adminSpendNotify = (env) => async (text) => {
  await sendPushNotificationToUser('admin', { title: 'AI разход', body: text, url: '/admin.html', notificationType: 'admin_budget' }, env);
};
import { siteQuizText } from './enrichment-site.js';
import { normalizeHandoff, handoffToFacts, prefillFor, handoffPreview, HANDOFF_TTL_SEC, HANDOFF_MAX_BYTES } from './handoff.js';
import { interactionsFor, applySupplementInteractions } from './drug-interactions.js';
import { LAB_MARKERS } from './enrichment-labs.js';
import { documentsText, normalizeDocumentValue } from './enrichment-documents.js';
import { reanalyze } from './analysis-reanalysis.js';
import { handleEmailDomain, emailEnvelope } from './email-domain.js';
import { PROVIDERS as LINK_PROVIDERS, LINK_SOURCES, enabledProviders, randomToken, authorizeUrl as linkAuthorizeUrl, exchangeCode as linkExchangeCode, pullFacts as linkPullFacts } from './device-links.js';
import {
  readOverlayFromKv,
  writeOverlayToKv,
  upsertOverlayEntry,
  deleteOverlayEntry,
  upsertDish,
  removeDish,
  restoreDish,
  filterOverlayEntries,
} from './admin-food-catalog.js';
import {
  buildFoodLedger,
  serializeFoodLedger,
  deserializeFoodLedger,
  buildAdherenceRatio,
  getLedgerVersion,
} from './food-ledger.js';


/**
 * Cloudflare Worker for AI Diet Application
 * Backend endpoint: https://aidiet.radilov-k.workers.dev/
 * 
 * AI LOAD DISTRIBUTION STRATEGY:
 * 
 * Problem: Sending all data in a single large request can overload AI model and reduce quality
 * Solution: Multi-step architecture that distributes work across focused requests
 * 
 * KEY PRINCIPLE: NO compromise on data completeness, precision, or individualization
 * 
 * TOKEN OPTIMIZATION (Jun 2026 — NPCF v1):
 * - Nutriin Context Format (context-compression.js) for plan generation steps
 * - Step 1: lossless pipe-serialized profile + backend calcs (deduped vs notes sections)
 * - Steps 2–4: tiered profile + compact analysis/strategy/weekly-scheme blocks
 * - Step 3: one week-at-once call (7 days) — compact targets + catalog + variety rules
 * - replacePromptVariables uses compact JSON (no pretty-print)
 * 
 * ARCHITECTURE - Plan Generation (Reorganized for efficiency):
 * Структура: 4 основни стъпки; Step 3 = 1 week-at-once заявка (7 дни)
 * 
 *   1. Analysis Request (4k token limit)
 *      - Input: Full user data (profile, habits, medical, preferences)
 *      - Output: Holistic health analysis with correlations
 *   
 *   2. Strategy Request (4k token limit)
 *      - Input: User data + COMPACT analysis results
 *      - Output: Personalized dietary strategy and approach
 *   
 *   3. Meal Plan Requests (4 sub-requests, 8k token limit each - SIMPLIFIED)
 *      - Progressive generation: 2 days per chunk
 *      - Input: MINIMAL context - only essential rules, no duplication
 *      - Output: Detailed meals with macros and descriptions
 *      - REORGANIZATION: Removed 150+ lines of repeated ADLE rules
 *      - Sub-steps: Day 1-2, Day 3-4, Day 5-6, Day 7
 *      - OPTIMIZATION: Food whitelist/blacklist cached once and reused
 *   
 *   4. Summary Request (2k token limit - LIGHTWEIGHT)
 *      - Input: Essential data only - health context, food lists
 *      - Output: Summary, recommendations, supplements
 *      - SIMPLIFICATION: Removed verbose guidelines, kept AI flexibility
 * 
 * Total: 1 (analysis) + 1 (strategy) + 7 (meal plan days) + 7 (enrichment days) + 1 (summary)
 * 
 * OPTIMIZATION STRATEGY (Reorganization, NOT just adding tokens):
 *   - Step 3: Removed ~200 lines of duplicate ADLE rules (70% prompt reduction)
 *   - Step 4: Removed ~50 lines of supplement guidelines (60% prompt reduction)
 *   - Kept token limits at 8k/2k - improvements through SIMPLIFICATION
 *   - Result: Same quality, dramatically less prompt bloat
 * 
 * ARCHITECTURE - Chat (1 request per message):
 *   - Input: Full user data + Full plan + Conversation history (2k tokens max)
 *   - Output: Response (2k token limit)
 *   - Uses full context for precise consultation
 * 
 * BENEFITS:
 *   ✓ Each request focused and lean - no unnecessary duplication
 *   ✓ Prompts simplified by 60-70% while maintaining quality
 *   ✓ Better error handling (chunk failures don't fail entire generation)
 *   ✓ Progressive refinement (later days build on earlier days)
 *   ✓ Full analysis quality maintained
 *   ✓ Cached food lists prevent redundant KV reads (4x → 1x per generation)
 *   ✓ AI has flexibility without over-prescription
 * 
 * AI PROMPTS ORGANIZATION (Feb 2026):
 *   All AI prompts are extracted to separate files for easier management:
 *   - Location: KV/prompts/ directory
 *   - Files: admin_analysis_prompt.txt, admin_strategy_prompt.txt, 
 *            admin_meal_plan_prompt.txt, admin_summary_prompt.txt,
 *            admin_consultation_prompt.txt, admin_modification_prompt.txt,
 *            admin_correction_prompt.txt
 *   - Upload: ./KV/upload-kv-keys.sh script uploads to Cloudflare KV
 *   - Runtime: requireKvPrompt() loads step prompts from KV (uploaded from KV/prompts/)
 *   - Small injected snippets (meal name format, sweets rule) live in worker.js — not separate KV keys
 *   - Admin panel shows prompts from KV via handleGetDefaultPrompt()
 */

// No default values - all calculations must be individualized based on user data

// Data Validation Configuration (hardcoded fallback defaults — overridable via admin panel KV)
const MIN_AGE = 13; // Minimum age for diet planning (GDPR/COPPA: under-13 users not permitted)
const MAX_AGE = 100;
const MIN_WEIGHT_KG = 20;
const MAX_WEIGHT_KG = 300;
const MIN_HEIGHT_CM = 100;
const MAX_HEIGHT_CM = 250;
const MIN_BMI = 10; // Medically possible minimum
const MAX_BMI = 80; // Medically possible maximum
const MAX_WEIGHT_LOSS_KG = 50; // Maximum weight loss per plan
const MAX_WEIGHT_LOSS_PERCENT = 0.5; // Maximum 50% of body weight

/**
 * Default validation configuration.
 * All values match the hardcoded constants above and can be overridden via admin panel.
 * Stored in KV under 'admin_validation_config' as a JSON string.
 */
const DEFAULT_VALIDATION_CONFIG = {
  dataValidation: {
    minAge: MIN_AGE,
    maxAge: MAX_AGE,
    minWeightKg: MIN_WEIGHT_KG,
    maxWeightKg: MAX_WEIGHT_KG,
    minHeightCm: MIN_HEIGHT_CM,
    maxHeightCm: MAX_HEIGHT_CM,
    minBmi: MIN_BMI,
    maxBmi: MAX_BMI,
    maxWeightLossKg: MAX_WEIGHT_LOSS_KG,
    maxWeightLossPercent: MAX_WEIGHT_LOSS_PERCENT
  },
  contradictionRules: {
    // Underweight person wanting to lose weight
    underweightLoss: {
      enabled: true,
      bmiThreshold: 18.5,   // BMI below this triggers the rule
      canProceed: true        // true = advisory warning; false = hard block
    },
    // Thyroid condition + user-requested calories below safe floor
    thyroidAggressiveDeficit: {
      enabled: true,
      tdeeFloor: 0.75,        // minimum safe ratio of TDEE (1.0 = 100% TDEE)
      canProceed: true
    },
    // Anemia + vegetarian/vegan diet
    anemiaPlanBased: {
      enabled: true,
      canProceed: true
    }
  }
};
const MIN_RECOMMENDED_CALORIES_FEMALE = 1200; // Hard floor - minimum safe calories for women
const MIN_RECOMMENDED_CALORIES_MALE = 1500;   // Hard floor - minimum safe calories for men
const MIN_FAT_GRAMS_PER_KG = 0.7; // Minimum dietary fat for hormonal function (g/kg body weight)

// Analysis Configuration
const WATER_PER_KG_MULTIPLIER = 0.035; // Liters per kg body weight
const BASE_WATER_NEED_LITERS = 0.5; // Base water need in liters
const ACTIVITY_WATER_BONUS_LITERS = 0.45; // Additional water for active individuals
const TEMPERAMENT_CONFIDENCE_THRESHOLD = 80; // Minimum confidence % to report temperament
const HEALTH_STATUS_UNDERESTIMATE_PERCENT = 10; // Underestimate health status by this %


// Offensive Content Patterns (for data validation)
const OFFENSIVE_PATTERNS = [
  // Vulgar words (Cyrillic - no word boundaries, no 'g' flag)
  /(педал|курв|мръсн|идиот|глупа[кц]|дебил|тъп[аи])/i,
  // Spam patterns
  /(viagra|casino|xxx|porn)/i,
  // Test/spam data
  /^(test|тест|asdf|qwerty|12345|aaa|zzz)$/i
];

// AI Communication Logging Configuration
// HYBRID APPROACH: Cache API for fast local reads + KV for global persistence
// Cache API is free and doesn't count against KV READ/WRITE quotas
// Logs are stored temporarily in Cache with 24-hour TTL
// KV keeps the combined session index and log entries so admin can read logs
// created inside queue-consumer invocations from any region/colo.
// MAX_LOG_ENTRIES controls how many sessions to keep (1 = only the most recent session)
// Increased to 10 to preserve error logs for debugging failed plan generations
const MAX_LOG_ENTRIES = 10; // Keep last 10 sessions to ensure error logs are preserved for debugging
const AI_LOG_CACHE_TTL = 24 * 60 * 60; // 24 hours - logs expire after 1 day
const AI_LOG_KV_TTL = 14 * 24 * 60 * 60; // 14 days - enough history for admin debugging
const AI_ERROR_LOG_KV_ENABLED = true; // Enable KV storage for errors (debugging capability)
const AI_LOG_COMBINED_INDEX_KEY = 'ai_log_combined_index';

// Built-in default validation prompt (used when no custom prompt is stored in KV).
// Also returned by handleGetDefaultPrompt so the admin "Виж Текущ Промпт" button works.
// Use {userData} as a placeholder — replaced at runtime with the formatted user data.
const DEFAULT_VALIDATION_PROMPT_TEMPLATE = `Ти си медицински AI валидатор за хранително-диетично приложение. Анализирай следните данни от въпросник и провери за проблеми.

{userData}

ПРОВЕРИ ЗА СЛЕДНИТЕ КАТЕГОРИИ ПРОБЛЕМИ:

1. НЕРЕАЛИСТИЧНИ ЦЕЛИ - напр. желание за загуба на 20+ кг за седмица, достигане на опасно ниско тегло, цел за BMI под 16
2. ОПАСНИ/НЕЗДРАВОСЛОВНИ ЦЕЛИ - напр. екстремен калориен дефицит при медицински състояния, отслабване при вече поднормено тегло (BMI < 18.5), комбинация от медикаменти и екстремни диети
3. РИСКОВИ КОМБИНАЦИИ - напр. некомпенсиран диабет + кетогенна диета, бременност + агресивно отслабване, тежко сърдечносъдово заболяване + интензивна спортна програма
4. НЕЛОГИЧНА ИНФОРМАЦИЯ - напр. физически невъзможни комбинации от тегло/ръст, очевидно невалидни данни
5. ПРОТИВОРЕЧИВА ИНФОРМАЦИЯ - напр. алергия към млечни продукти, но любимата храна е сирене; веган диета, но яде месо
6. РАЗМИНАВАНЕ В ДИЕТИЧНА ИСТОРИЯ - само ако потребителят е следвал конкретна диета с ясно негативен резултат И текущата цел предполага точно същия неуспешен подход

ВАЖНО:
- Бъди ЛИБЕРАЛЕН. Флагвай само ОЧЕВИДНИ и СЕРИОЗНИ опасности за здравето.
- Нормалните цели (отслабване, качване на тегло, поддържане, мускулна маса, тонизиране) НЕ са проблем.
- Цел за качване на мускулна маса при наднормено тегло НЕ е проблем — рекомпозицията е валидна цел.
- Недостатъчен сън НЕ е причина за блокиране — планът ще включва препоръки за сън.
- Щитовидни заболявания + отслабване НЕ е автоматичен проблем — само при изрично поискан екстремен дефицит.
- 1–2 кг отслабване на седмица е нормално и НЕ е нереалистично.
- Леки несъответствия и минорни противоречия НЕ са проблем.
- Докладвай само категории 1–6 при ЯСНИ и НЕДВУСМИСЛЕНИ рискове.

Отговори САМО в JSON формат:
{
  "hasIssues": true/false,
  "issues": [
    {
      "category": "НЕРЕАЛИСТИЧНА ЦЕЛ" | "ОПАСНА ЦЕЛ" | "РИСКОВА КОМБИНАЦИЯ" | "НЕЛОГИЧНА ИНФОРМАЦИЯ" | "ПРОТИВОРЕЧИВА ИНФОРМАЦИЯ" | "РАЗМИНАВАНЕ В ДИЕТИЧНА ИСТОРИЯ",
      "description": "Описание на проблема на български",
      "severity": "high" | "medium"
    }
  ]
}

Ако НЯМА проблеми, отговори: {"hasIssues": false, "issues": []}`;

// Error messages (Bulgarian)
const ERROR_MESSAGES = {
  PARSE_FAILURE: 'Имаше проблем с обработката на отговора. Моля опитай отново.',
  MISSING_FIELDS: 'Липсват задължителни полета',
  KV_NOT_CONFIGURED: 'KV хранилището не е конфигурирано',
  PEP_STORAGE_NOT_CONFIGURED: 'PEP бекендът не е конфигуриран',
  INVALID_PROVIDER: 'Невалиден AI доставчик',
  MISSING_CONTEXT: 'Липсват потребителски данни или план',
  MISSING_MESSAGE: 'Липсва съобщение',
  MISSING_TYPE_PROMPT: 'Липсва тип или промпт',
  MISSING_PROVIDER_MODEL: 'Липсва доставчик или модел',
  MISSING_SUBSCRIPTION: 'Липсва потребителски ID или subscription',
  NOT_FOUND: 'Не е намерено',
  PLAN_GENERATION_FAILED: 'Неуспешно генериране на план',
  CHAT_FAILED: 'Грешка в чата',
  PROMPT_SAVE_FAILED: 'Неуспешно запазване на промпт',
  PROMPT_GET_FAILED: 'Неуспешно получаване на промпт',
  MODEL_SAVE_FAILED: 'Неуспешно запазване на модел',
  CONFIG_GET_FAILED: 'Неуспешно получаване на конфигурация',
  PUSH_SUBSCRIBE_FAILED: 'Неуспешно абониране за известия',
  PUSH_SEND_FAILED: 'Неуспешно изпращане на известие',
  VAPID_KEY_FAILED: 'Неуспешно получаване на VAPID ключ'
};

const PEP_DEFAULT_PRODUCTS = [
  { baseName: 'CJC-1295 + IPA', dosage: '5 mg', purchasePrice: 8.50 },
  { baseName: 'IGF-1LR3', dosage: '1 mg', purchasePrice: 17.50 },
  { baseName: 'IGF-DES', dosage: '1 mg', purchasePrice: 5.00 },
  { baseName: 'Glow (CU+TB+BC+KPV)', dosage: 'комбо', purchasePrice: 23.00 },
  { baseName: 'Tesamorelin', dosage: '10 mg', purchasePrice: 18.00 },
  { baseName: 'SLU-PP-322', dosage: '5 mg', purchasePrice: 12.00 },
  { baseName: 'LC216', dosage: 'комбо', purchasePrice: 7.50 },
  { baseName: 'LC120', dosage: 'комбо', purchasePrice: 7.50 },
  { baseName: 'Retatrutide', dosage: '5 mg', purchasePrice: 15.34 },
  { baseName: 'Retatrutide', dosage: '10 mg', purchasePrice: 25.56 },
  { baseName: 'Retatrutide', dosage: '20 mg', purchasePrice: 45.00 },
  { baseName: 'Mots-C', dosage: '10 mg', purchasePrice: 12.78 },
  { baseName: 'Mots-C', dosage: '40 mg', purchasePrice: 30.00 },
  { baseName: 'Ipamorelin + CJC', dosage: '5+5 mg', purchasePrice: 8.50 },
  { baseName: 'Тирзепатид', dosage: '5 mg', purchasePrice: 12.78 },
  { baseName: 'Тирзепатид', dosage: '10 mg', purchasePrice: 20.45 },
  { baseName: 'Тирзепатид', dosage: '30 mg', purchasePrice: 51.13 },
  { baseName: 'Глутатион', dosage: '1500 mg', purchasePrice: 6.50 },
  { baseName: 'Тимозин Алфа', dosage: '5 mg', purchasePrice: 15.34 },
  { baseName: 'Тимозин Алфа', dosage: '10 mg', purchasePrice: 25.56 },
  { baseName: 'Глутатион', dosage: '600 mg', purchasePrice: 3.886 },
  { baseName: 'NAD+', dosage: '500 mg', purchasePrice: 25.56 },
  { baseName: 'GHK-Cu', dosage: '100 mg', purchasePrice: 12.78 },
  { baseName: 'Меланотан 2', dosage: '10 mg', purchasePrice: 15.34 }
];

const PEP_DEFAULT_SALES = [
  { prodBase: 'Retatrutide', dosage: '5 mg', qty: 45, mult: 2, comment: 'Групова клиентска поръчка', date: '2025-05-10' },
  { prodBase: 'Glow (CU+TB+BC+KPV)', dosage: 'комбо', qty: 20, mult: 2, comment: 'Промо пакет за лоялен клиент', date: '2025-05-12' },
  { prodBase: 'Ipamorelin + CJC', dosage: '5+5 mg', qty: 9, mult: 2, comment: 'Стандартна препоръка', date: '2025-05-14' },
  { prodBase: 'Retatrutide', dosage: '5 mg', qty: 2, mult: 2.5, comment: 'Малка поръчка на дребно', date: '2025-05-15' },
  { prodBase: 'Глутатион', dosage: '600 mg', qty: 10, mult: 2, comment: 'Поръчка над 10 броя', date: '2025-05-16' },
  { prodBase: 'NAD+', dosage: '500 mg', qty: 3, mult: 1, comment: 'Лична употреба', date: '2025-05-17' }
];

// Day name translations for weekly scheme display
const DAY_NAMES_BG = {
  monday: 'Понеделник',
  tuesday: 'Вторник',
  wednesday: 'Сряда',
  thursday: 'Четвъртък',
  friday: 'Петък',
  saturday: 'Събота',
  sunday: 'Неделя'
};

// Map day numbers (1-7) to weekday keys used in strategy.weeklyScheme
const DAY_NUMBER_TO_KEY = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

// Bulgarian error message shown when REGENERATE_PLAN parsing fails and no clean response text remains
const ERROR_MESSAGE_PARSE_FAILURE = ERROR_MESSAGES.PARSE_FAILURE;

// Plan modification descriptions for AI prompts

// Default goal-based hacks (hardcoded tips per goal, managed via admin panel)
const DEFAULT_GOAL_HACKS = {
  'Отслабване': [
    '💧 Чаша-две вода преди хранене - засищаш се по-бързо и изяждаш малко по-малко',
    '🥗 Започвай всяко хранене със зеленчуци - увеличава ситостта',
    '🚶 10-минутна разходка след вечеря подобрява храносмилането и съня',
    '⏰ Последното хранене - 2–3 часа преди сън: по-спокоен сън и по-малко киселини',
    '🍽️ Сервирай порцията от плана в чиния, не от тенджерата - количеството остава точно'
  ],
  'Покачване на мускулна маса': [
    '💪 Белтък във всяко хранене - за мускулите решава количеството за деня, не минутите след тренировка',
    '🍳 Разпредели протеина равномерно през деня (минимум 4 порции)',
    '🛌 Спи 7–9 часа - възстановяването и растежът на мускулите зависят от съня',
    '🥛 Извара, кисело мляко или казеин преди сън - белтък за нощното възстановяване',
    '🍌 Въглехидрати в храненето преди тренировка - енергия за натоварването'
  ],
  'Подобряване на здравето': [
    '🌈 Яжте минимум 5 различни цвята плодове/зеленчуци дневно',
    '🐟 Консумирай риба минимум 2 пъти седмично за омега-3',
    '🧘 5 минути дихателни упражнения преди хранене подобрява храносмилането',
    '☀️ 15 мин. сутрешна слънчева светлина регулира циркадния ритъм',
    '🍵 Зелен чай или вода вместо сладки напитки между храненията'
  ],
  'Антиейджинг': [
    '🫐 Консумирай тъмни плодове дневно - богати на антиоксиданти',
    '🥑 Здравословните мазнини подобряват еластичността на кожата',
    '🍷 Ограничи захарта - ускорява стареенето чрез гликация',
    '💤 Качествен сън 7-9 часа - ключов за клетъчна регенерация',
    '🏃 Редовна физическа активност стимулира митохондриите'
  ],
  'Друго': [
    '📱 Планирай храненията предварително - намалява нездравословните избори',
    '🍴 Яжте бавно - около 20 мин. на хранене, за да усетиш ситостта навреме',
    '📝 Води хранителен дневник за по-добра осъзнатост',
    '🥤 Ограничи течните калории - сокове, газирани напитки',
    '🛒 Пазарувай с пълен стомах - избягваш импулсивни покупки'
  ]
};

// Clinical protocols for specialized health conditions (from allprot.txt)
// Each protocol defines dietary guidelines, supplements, and macro modifiers
// that get injected into AI prompts when a clinicalProtocol is selected
const CLINICAL_PROTOCOLS = {
  'insulin_resistance': {
    id: 'insulin_resistance',
    name: 'Инсулинова резистентност и Превенция на Диабет Т2',
    goalMapping: 'Подобряване на здравето',
    dietaryGuidelines: 'Нисък ГИ (<55); фибри 25–34g/ден; „Метод на чинията" (50% ненишестени зеленчуци, 25% чист протеин, 25% сложни въглехидрати).',
    restrictions: ['Рафинирани въглехидрати', 'Захар', 'Бял хляб', 'Бял ориз', 'Сладки напитки'],
    emphasis: ['Ненишестени зеленчуци', 'Бобови', 'Пълнозърнести', 'Чист протеин', 'Храни с нисък гликемичен индекс'],
    supplements: [
      { name: 'Мио-инозитол/D-хиро-инозитол (40:1)', dosage: '2000–4000mg', timing: 'сутрин' },
      { name: 'Берберин', dosage: '3 x 500mg', timing: 'преди хранене' },
      { name: 'Алфа-липоева киселина (ALA)', dosage: '600mg', timing: 'на гладно' },
      { name: 'Хром пиколинат', dosage: '200–1000mcg', timing: 'с хранене — подобрява инсулиновата чувствителност' }
    ],
    macroModifiers: { carbReduction: 10, proteinIncrease: 5, fatIncrease: 5 },
    dietTypeHint: 'Нисковъглехидратна / Нисък ГИ',
    hacks: [
      '🥦 Метод на чинията: 50% зеленчуци, 25% протеин, 25% сложни въглехидрати',
      '📊 Избирай храни с ГИ под 55 — овесени ядки, бобови, зеленчуци',
      '🚶 10 мин. разходка след хранене — по-малък скок на кръвната захар',
      '⏰ Не пропускай хранения — стабилизира инсулина през деня',
      '🫘 Добави бобови към поне 1 хранене дневно — бавни въглехидрати + фибри'
    ]
  },
  'autoimmune_aip': {
    id: 'autoimmune_aip',
    name: 'Автоимунни заболявания и Чревна бариера (AIP)',
    goalMapping: 'Подобряване на здравето',
    dietaryGuidelines: 'Елиминация на зърнени, бобови, млечни, яйца, ядки, семена и нощни зеленчуци. Фокус върху костни бульони, омега-3 храни и ферментирали зеленчуци.',
    restrictions: ['Зърнени храни', 'Бобови', 'Млечни продукти', 'Яйца', 'Ядки', 'Семена', 'Нощни зеленчуци (домати, пиперки, патладжани, картофи)', 'Глутен'],
    emphasis: ['Костни бульони', 'Омега-3 риби (сьомга, скумрия)', 'Ферментирали зеленчуци', 'Зеленолистни зеленчуци', 'Органични меса'],
    supplements: [
      { name: 'L-Глутамин', dosage: '5–10g', timing: 'на гладно' },
      { name: 'Цинк карнозин', dosage: '2 x 75mg', timing: 'с хранене' },
      { name: 'Витамин D3 + K2', dosage: '5000IU / 100mcg', timing: 'с мазна храна' },
      { name: 'Колострум или Бутират', dosage: '500–1000mg', timing: 'на гладно — подкрепа на чревната бариера' }
    ],
    macroModifiers: { carbReduction: 5, proteinIncrease: 5, fatIncrease: 0 },
    dietTypeHint: 'Автоимунен Палео Протокол (AIP)',
    hacks: [
      '🍖 Костните бульони са лечебни за чревната лигавица — пий 1-2 чаши дневно',
      '🥬 Ферментирали зеленчуци подобряват чревната флора — добави към всяко хранене',
      '🐟 Омега-3 мастни риби 3-4 пъти седмично за контрол на възпалението',
      '❌ Избягвай нощни зеленчуци (домати, пиперки) — те влошават автоимунните процеси',
      '📝 Води дневник на симптомите при реинтродукция на храни'
    ]
  },
  'gi_issues': {
    id: 'gi_issues',
    name: 'Стомашно-чревни проблеми (Запек и Подуване)',
    goalMapping: 'Подобряване на здравето',
    dietaryGuidelines: 'Стратегия SMART; разтворими фибри (псилиум, овес); 2 кивита/ден; горчиви храни (артишок, рукола); магнезиева вода (0.5–1L).',
    restrictions: ['Газирани напитки', 'Дъвки без захар (сорбитол)', 'Прекомерни FODMAP храни', 'Пържени храни'],
    emphasis: ['Разтворими фибри (псилиум, овес)', 'Киви (2 бр./ден)', 'Горчиви храни (артишок, рукола)', 'Магнезиева вода', 'Ферментирали храни'],
    supplements: [
      { name: 'Магнезиев цитрат', dosage: '400–600mg', timing: 'вечер' },
      { name: 'Прокинетици (Джинджифил/Артишок)', dosage: '1–2 капсули', timing: 'на гладно' },
      { name: 'Псилиум хуск', dosage: '5–10g', timing: 'с много вода' }
    ],
    macroModifiers: { carbReduction: 0, proteinIncrease: 0, fatIncrease: 0 },
    dietTypeHint: 'Щадящ стомах / Нисък FODMAP',
    hacks: [
      '🥝 2 кивита дневно — доказано подобряват перисталтиката',
      '💧 Пий магнезиева вода (0.5-1L дневно) за нормална чревна функция',
      '🥗 Горчиви храни (артишок, рукола) стимулират жлъчката и храносмилането',
      '🚶 Разходка след хранене подобрява чревния транзит',
      '⏰ Яжте на редовни часове — подобрява чревния ритъм'
    ]
  },
  'menopause_sarcopenia': {
    id: 'menopause_sarcopenia',
    name: 'Менопауза и Саркопения',
    goalMapping: 'Подобряване на здравето',
    dietaryGuidelines: 'Протеин 1.0–1.2g/kg (равномерно разпределен); фитоестрогени (соя, ленено семе); калций и Вит. D от храна. Ограничаване на захар и алкохол.',
    restrictions: ['Захар', 'Алкохол', 'Високо преработени храни', 'Прекомерен кофеин'],
    emphasis: ['Високо протеинови храни', 'Фитоестрогени (соя, ленено семе)', 'Калций-богати храни', 'Витамин D от храна', 'Костни бульони'],
    supplements: [
      { name: 'Креатин монохидрат', dosage: '3–5g', timing: 'след тренировка или с хранене' },
      { name: 'Магнезиев бисглицинат', dosage: '300–400mg', timing: 'вечер' },
      { name: 'Омега-3 (високо EPA)', dosage: '2000mg', timing: 'с хранене' },
      { name: 'Витамин D3', dosage: '2000–4000IU', timing: 'с мазна храна — критичен за костното здраве' },
      { name: 'Колаген тип II', dosage: '40mg (нативен)', timing: 'на гладно — подкрепа на ставите' }
    ],
    macroModifiers: { carbReduction: 5, proteinIncrease: 10, fatIncrease: 0 },
    dietTypeHint: 'Високопротеинова / Средиземноморска',
    hacks: [
      '💪 Разпредели протеина равномерно — мин. 25-30г на хранене за мускулна синтеза',
      '🫘 Включи фитоестрогени ежедневно — соя, ленено семе, нахут',
      '🦴 Калций от храна: броколи, бадеми, сардини, сусам',
      '🏋️ Силови тренировки 2-3 пъти седмично — критично за запазване на мускулна маса',
      '🌙 Магнезий вечер подобрява съня и намалява мускулните крампи'
    ]
  },
  'cellulite_reduction': {
    id: 'cellulite_reduction',
    name: 'Редукция на целулит',
    goalMapping: 'Отслабване',
    dietaryGuidelines: 'Хипокалоричен високопротеинов режим; лимфен дренаж чрез фитотерапия; нисък натрий; полифеноли (горски плодове, зелен чай).',
    restrictions: ['Високо натриеви храни', 'Преработени храни', 'Рафинирани въглехидрати', 'Алкохол', 'Захар'],
    emphasis: ['Високопротеинови храни', 'Горски плодове', 'Зелен чай', 'Цитрусови плодове', 'Зеленолистни зеленчуци', 'Храни богати на витамин C'],
    supplements: [
      { name: 'Колагенови пептиди (тип I и III)', dosage: '10–15g', timing: 'сутрин на гладно' },
      { name: 'Екстракт от Готу Кола (Centella Asiatica)', dosage: '60–120mg', timing: 'с хранене' },
      { name: 'Витамин C', dosage: '1000mg', timing: 'сутрин' },
      { name: 'Ортосилициева киселина (Силиций)', dosage: '5–10mg', timing: 'с хранене — укрепва съединителната тъкан' }
    ],
    macroModifiers: { carbReduction: 10, proteinIncrease: 10, fatIncrease: 0 },
    dietTypeHint: 'Хипокалорична високопротеинова',
    hacks: [
      '🫐 Горски плодове ежедневно — полифеноли за здрава съединителна тъкан',
      '💧 Мин. 2.5л вода дневно + билкови чайове за лимфен дренаж',
      '🧂 Ограничи натрия под 2000mg дневно — намалява задържането на течности',
      '🍵 2-3 чаши зелен чай дневно — подобрява микроциркулацията',
      '🚶 Ежедневна разходка 30 мин. стимулира лимфния дренаж'
    ]
  },
  'chronic_stress': {
    id: 'chronic_stress',
    name: 'Хроничен стрес (Кортизолова регулация)',
    goalMapping: 'Подобряване на здравето',
    dietaryGuidelines: 'Противовъзпалителна диета; балансирани хранения (протеин + мазнини + фибри); избягване на кофеин на гладно.',
    restrictions: ['Кофеин на гладно', 'Рафинирани въглехидрати', 'Захар', 'Алкохол', 'Енергийни напитки'],
    emphasis: ['Противовъзпалителни храни', 'Омега-3 мастни киселини', 'Магнезий-богати храни', 'Адаптогени', 'Сложни въглехидрати'],
    supplements: [
      { name: 'Ашваганда (KSM-66)', dosage: '300–600mg', timing: 'сутрин и/или вечер' },
      { name: 'Магнезиев L-треонат', dosage: '150–200mg елементен Mg', timing: 'вечер' },
      { name: 'L-Теанин', dosage: '200mg', timing: 'при стрес или вечер' },
      { name: 'Фосфатидилсерин (PS)', dosage: '100–300mg', timing: 'вечер — доказан кортизолов модулатор' }
    ],
    macroModifiers: { carbReduction: 0, proteinIncrease: 5, fatIncrease: 5 },
    dietTypeHint: 'Противовъзпалителна / Балансирана',
    hacks: [
      '☕ Никога не пий кафе на гладно — повишава кортизола допълнително',
      '🍽️ Всяко хранене трябва да съдържа протеин + мазнини + фибри за стабилна захар',
      '🧘 5 мин. дихателни упражнения преди хранене подобрява усвояването',
      '🌙 Магнезий вечер — намалява кортизола и подобрява съня',
      '🐟 Омега-3 мастни киселини ежедневно за контрол на възпалението'
    ]
  },
  'postpartum_lactation': {
    id: 'postpartum_lactation',
    name: 'Възстановяване след бременност и Лактация',
    goalMapping: 'Подобряване на здравето',
    dietaryGuidelines: 'Допълнителни 330–400 kcal/ден; холин, йод, желязо. Отслабване до 0.5kg/седмица.',
    restrictions: ['Алкохол', 'Прекомерен кофеин (макс. 200mg/ден)', 'Сурови морски продукти', 'Високо живачни риби'],
    emphasis: ['Холин-богати храни (яйца, черен дроб)', 'Йод (морски продукти)', 'Желязо (месо, спанак)', 'Калций', 'Омега-3 (DHA)'],
    supplements: [
      { name: 'Холин (Alpha-GPC)', dosage: 'до 550mg общо', timing: 'с хранене' },
      { name: 'Железен бисглицинат', dosage: '18–25mg (при дефицит)', timing: 'на гладно с Вит.C' },
      { name: 'DHA (Омега-3)', dosage: 'мин. 1000mg', timing: 'с хранене' },
      { name: 'Калиев йодид (Йод)', dosage: '150–290mcg', timing: 'с хранене — критичен за лактация и развитие на бебето' }
    ],
    macroModifiers: { carbReduction: 0, proteinIncrease: 5, fatIncrease: 5 },
    dietTypeHint: 'Балансирана / Нутриент-плътна',
    hacks: [
      '🥚 Яйцата са отличен източник на холин — 2 на ден при кърмене',
      '🐟 DHA от риба подобрява развитието на бебето — 2-3 порции седмично',
      '🍊 Приемай желязо с витамин C за по-добро усвояване',
      '💧 Допълнителни 500мл вода при кърмене — критично за млекопроизводството',
      '⚖️ Безопасен темп на отслабване: макс. 0.5кг/седмица при лактация'
    ]
  },
  'visceral_fat': {
    id: 'visceral_fat',
    name: 'Висцерални мазнини (Коремно отслабване)',
    goalMapping: 'Отслабване',
    dietaryGuidelines: 'Полифеноли за „потъмняване" на мазнините (зелен чай, куркума, къпини); зехтин екстра върджин (EVOO) като основна мазнина.',
    restrictions: ['Транс мазнини', 'Рафинирани въглехидрати', 'Захар', 'Алкохол (особено бира)', 'Преработени храни'],
    emphasis: ['Зелен чай', 'Куркума', 'Къпини и горски плодове', 'Зехтин екстра върджин', 'Високо фиброви храни', 'Омега-3 риби'],
    supplements: [
      { name: 'EGCG (Зелен чай екстракт)', dosage: '400–500mg', timing: 'сутрин с хранене — не на празен стомах' },
      { name: 'Куркумин (+пиперин)', dosage: '500–1000mg', timing: 'с хранене' },
      { name: 'Транс-ресвератрол', dosage: '500mg', timing: 'сутрин' },
      { name: 'CLA (Конюгирана линолова киселина)', dosage: '3000–4000mg', timing: 'с хранене — специфична за висцерални мазнини' }
    ],
    macroModifiers: { carbReduction: 10, proteinIncrease: 5, fatIncrease: 5 },
    dietTypeHint: 'Противовъзпалителна / Средиземноморска',
    hacks: [
      '🍵 3-4 чаши зелен чай дневно — EGCG стимулира горенето на висцерални мазнини',
      '🫒 Зехтин екстра върджин като основна мазнина — мононенаситени за метаболизма',
      '🫐 Полифеноли от горски плодове и куркума „потъмняват" мастните клетки',
      '🚶 HIIT или бързо ходене — най-ефективни за висцерални мазнини',
      '🍺 Елиминирай алкохола — директно увеличава коремните мазнини'
    ]
  },
  'post_smoking': {
    id: 'post_smoking',
    name: 'След спиране на тютюнопушенето',
    goalMapping: 'Подобряване на здравето',
    dietaryGuidelines: 'Обемни нискокалорични зеленчуци (моркови, целина); храни с тирозин (протеини); стабилизиране на кръвната захар.',
    restrictions: ['Захарни храни', 'Рафинирани въглехидрати', 'Алкохол', 'Прекомерен кофеин'],
    emphasis: ['Обемни нискокалорични зеленчуци (моркови, целина)', 'Тирозин-богати храни (пиле, риба, яйца)', 'Храни за стабилизиране на кръвната захар', 'Антиоксидантни храни'],
    supplements: [
      { name: 'N-Ацетил Цистеин (NAC)', dosage: '600–1200mg', timing: 'сутрин и вечер — контрол на желанието' },
      { name: 'L-Тирозин', dosage: '500–1000mg', timing: 'сутрин на гладно' },
      { name: 'B-комплекс (метилиран)', dosage: '1 капсула', timing: 'сутрин с хранене' },
      { name: 'Витамин C', dosage: '1000–2000mg', timing: 'сутрин — пушенето изчерпва запасите' },
      { name: 'Магнезиев бисглицинат', dosage: '300–400mg', timing: 'вечер — честа дефицитност при пушачи' }
    ],
    macroModifiers: { carbReduction: 5, proteinIncrease: 5, fatIncrease: 0 },
    dietTypeHint: 'Стабилизираща / Балансирана',
    hacks: [
      '🥕 Дръжте нарязани моркови и целина наготово — заместват оралния рефлекс',
      '🍗 Тирозин от протеини подкрепя допаминовата система след никотина',
      '🩸 Стабилни хранения на 3-4 часа — предотвратяват „сривове" и желание за цигара',
      '💊 NAC намалява желанието за тютюнопушене — доказано в клинични проучвания',
      '💧 Повече вода — помага за детоксикация от никотиновите метаболити'
    ]
  },
  'longevity': {
    id: 'longevity',
    name: 'Дълголетие (Longevity)',
    goalMapping: 'Антиейджинг',
    dietaryGuidelines: 'Времево-ограничено хранене (TRF 16:8); Protein Pacing (пулсиращ mTOR); кетогенни цикли.',
    restrictions: ['Ултрапреработени храни', 'Рафинирани захари', 'Прекомерен протеин (>1.6g/кг)', 'Обгорели/опушени храни'],
    emphasis: ['Кръстоцветни зеленчуци', 'Полифеноли', 'Омега-3 мастни киселини', 'Ферментирали храни', 'Храни стимулиращи автофагия'],
    supplements: [
      { name: 'NMN или NR', dosage: '500–1000mg', timing: 'сутрин на гладно' },
      { name: 'Спермидин', dosage: '1–2mg', timing: 'сутрин — стимулира автофагия' },
      { name: 'Фисетин', dosage: '20mg/kg', timing: 'сенолитик: 2-3 дни месечно' }
    ],
    macroModifiers: { carbReduction: 10, proteinIncrease: 0, fatIncrease: 10 },
    dietTypeHint: 'Периодично гладуване (TRF 16:8) / Кетогенни цикли',
    hacks: [
      '⏰ TRF 16:8 — ядеш в 8-часов прозорец за стимулиране на автофагия',
      '🥦 Кръстоцветни зеленчуци ежедневно — сулфорафан за клетъчна защита',
      '🐟 Protein Pacing: разпредели протеина на пулсове за оптимален mTOR баланс',
      '🍇 Полифеноли от тъмни плодове, зелен чай и зехтин за клетъчна младост',
      '🧬 Фисетин 2-3 дни месечно — сенолитик за изчистване на стареещи клетки'
    ]
  },
  'detox': {
    id: 'detox',
    name: 'Детоксикация (Черен дроб и клетки)',
    goalMapping: 'Подобряване на здравето',
    dietaryGuidelines: 'Индуктори на Nrf2 (кръстоцветни зеленчуци); серни съединения (чесън, лук, яйца); фибри >35g/ден.',
    restrictions: ['Алкохол', 'Преработени храни', 'Изкуствени оцветители и консерванти', 'Пържени храни', 'Захар'],
    emphasis: ['Кръстоцветни зеленчуци (броколи, зеле, карфиол)', 'Чесън и лук', 'Яйца', 'Високо фиброви храни (>35g/ден)', 'Цитрусови плодове'],
    supplements: [
      { name: 'NAC (N-Ацетил Цистеин)', dosage: '2 x 600mg', timing: 'сутрин и вечер' },
      { name: 'TUDCA', dosage: '250–500mg', timing: 'с хранене — подобрява жлъчния поток' },
      { name: 'Калциев D-Глюкарат', dosage: '500–1000mg', timing: 'сутрин — естрогенен детокс' },
      { name: 'Силимарин (Бял трън)', dosage: '300–600mg', timing: 'с хранене' },
      { name: 'Глутатион (липозомален)', dosage: '250–500mg', timing: 'на гладно — директен антиоксидант за черния дроб' }
    ],
    macroModifiers: { carbReduction: 0, proteinIncrease: 5, fatIncrease: 0 },
    dietTypeHint: 'Детоксикационна / Високо фиброва',
    hacks: [
      '🥦 Кръстоцветни зеленчуци ежедневно — активират Nrf2 детоксикационния път',
      '🧄 Чесън и лук с всяко хранене — серните съединения поддържат глутатиона',
      '🥚 Яйцата са източник на холин и сяра — ключови за чернодробната детоксикация',
      '💧 Мин. 3 литра вода дневно — критично за бъбречна филтрация',
      '🫘 Фибри над 35г/ден — свързват и извеждат токсините през червата'
    ]
  }
};

/**
 * Get clinical protocol by ID
 * @param {string} protocolId - Protocol identifier
 * @returns {object|null} Protocol object or null
 */
function getClinicalProtocol(protocolId) {
  if (!protocolId) return null;
  return CLINICAL_PROTOCOLS[protocolId] || null;
}

/**
 * Build clinical protocol context section for AI prompts
 * @param {object} protocol - Protocol object from CLINICAL_PROTOCOLS
 * @returns {string} Formatted context string for injection into prompts
 */
function buildClinicalProtocolPromptSection(protocol) {
  if (!protocol) return '';
  
  let section = `
═══ 🏥 КЛИНИЧЕН ПРОТОКОЛ: ${protocol.name} ═══
⚠️ КРИТИЧНО: Този план е за специализирано клинично състояние. Следните насоки са ЗАДЪЛЖИТЕЛНИ и имат ПРИОРИТЕТ над общите препоръки.

📋 ХРАНИТЕЛНИ НАСОКИ (ЗАДЪЛЖИТЕЛНИ):
${protocol.dietaryGuidelines}

✅ АКЦЕНТ ВЪРХУ СЛЕДНИТЕ ХРАНИ/ГРУПИ:
${protocol.emphasis.map(e => `  - ${e}`).join('\n')}

❌ ОГРАНИЧАВАНЕ/ИЗБЯГВАНЕ:
${protocol.restrictions.map(r => `  - ${r}`).join('\n')}

💊 ПРОТОКОЛНА СУПЛЕМЕНТАЦИЯ (ЗАДЪЛЖИТЕЛНА БАЗА):
${protocol.supplements.map(s => `  - ${s.name}: ${s.dosage} | Кога: ${s.timing}`).join('\n')}

🍽️ ПРЕПОРЪЧАН ТИП ДИЕТА: ${protocol.dietTypeHint}
═══════════════════════════════════════════════════════════════
`;
  return section;
}

/**
 * Protocol-specific question field IDs and labels for each clinical protocol.
 * Used to include protocol-specific answers in AI prompts.
 */
const PROTOCOL_SPECIFIC_FIELDS = {
  insulin_resistance: [
    { id: 'bloodSugarLevels', label: 'Измервания на кръвна захар на гладно' },
    { id: 'insulinResistanceSymptoms', label: 'Симптоми на инсулинова резистентност' },
    { id: 'familyDiabetes', label: 'Диабет тип 2 в семейството' }
  ],
  autoimmune_aip: [
    { id: 'autoimmuneDiagnosis', label: 'Автоимунна диагноза' },
    { id: 'autoimmuneFlares', label: 'Честота на обостряния' },
    { id: 'foodSensitivities', label: 'Влошаване при определени храни' },
    { id: 'triggerFoods', label: 'Храни, влошаващи симптомите' }
  ],
  gi_issues: [
    { id: 'giSymptoms', label: 'Стомашно-чревни симптоми' },
    { id: 'bowelFrequency', label: 'Честота на изхождане' },
    { id: 'giTriggers', label: 'Храни, влошаващи симптомите' }
  ],
  menopause_sarcopenia: [
    { id: 'menopauseStatus', label: 'Фаза на менопаузата' },
    { id: 'menopauseSymptoms', label: 'Симптоми на менопаузата' },
    { id: 'strengthTraining', label: 'Силови тренировки' }
  ],
  cellulite_reduction: [
    { id: 'celluliteAreas', label: 'Области с целулит' },
    { id: 'waterRetention', label: 'Задържане на течности' },
    { id: 'sedentaryHours', label: 'Часове в седнало положение дневно' }
  ],
  chronic_stress: [
    { id: 'stressSources', label: 'Източници на стрес' },
    { id: 'stressSymptoms', label: 'Симптоми на хроничен стрес' },
    { id: 'relaxationPractices', label: 'Техники за релаксация' }
  ],
  postpartum_lactation: [
    { id: 'postpartumStatus', label: 'Фаза след раждане' },
    { id: 'breastfeedingFrequency', label: 'Честота на кърмене' },
    { id: 'postpartumGoal', label: 'Цел след раждане' }
  ],
  visceral_fat: [
    { id: 'waistCircumference', label: 'Обиколка на талията (см)' },
    { id: 'fatDistribution', label: 'Разпределение на мазнините' },
    { id: 'metabolicSyndrome', label: 'Компоненти на метаболитния синдром' }
  ],
  post_smoking: [
    { id: 'smokingHistory', label: 'Продължителност на тютюнопушене' },
    { id: 'quitDuration', label: 'Период без цигари' },
    { id: 'cravingsTriggers', label: 'Тригери за желание за цигара' },
    { id: 'weightGainConcern', label: 'Притеснение от наддаване на тегло' }
  ],
  longevity: [
    { id: 'fastingExperience', label: 'Опит с периодично гладуване' },
    { id: 'longevityGoals', label: 'Приоритетни аспекти на дълголетието' },
    { id: 'currentSupplements', label: 'Добавки за дълголетие' },
    { id: 'longevitySupplDetails', label: 'Детайли за добавките за дълголетие' }
  ],
  detox: [
    { id: 'detoxReason', label: 'Причина за детокс програма' },
    { id: 'toxinExposure', label: 'Излагане на токсини' },
    { id: 'liverSymptoms', label: 'Симптоми свързани с черния дроб' }
  ]
};

/** id → текст на протоколния въпрос (за AI помощника). */
function protocolQuestionLabels(protocolId) {
  return Object.fromEntries((PROTOCOL_SPECIFIC_FIELDS[protocolId] || []).map(f => [f.id, f.label]));
}

/**
 * Build a formatted text of protocol-specific answers from user data.
 * @param {object} data - User data containing protocol-specific field answers
 * @returns {string} Formatted text or empty string if no answers found
 */
function buildProtocolSpecificAnswersText(data) {
  if (!data.clinicalProtocol) return '';
  const fields = PROTOCOL_SPECIFIC_FIELDS[data.clinicalProtocol];
  if (!fields) return '';
  const lines = [];
  for (const field of fields) {
    const value = data[field.id];
    if (value == null || value === '' || (Array.isArray(value) && value.length === 0)) continue;
    const displayValue = Array.isArray(value) ? value.join(', ') : String(value);
    lines.push(`${field.label}: ${displayValue}`);
  }
  return lines.join('\n');
}

/**
 * Build combined additional notes: merges user's free-text additionalNotes with
 * any protocol-specific answers. If both exist, they are concatenated.
 * If only one exists, that one is returned. If neither, returns empty string.
 * @param {object} data - User data
 * @returns {string} Combined notes text
 */
function buildCombinedAdditionalNotes(data) {
  const specificAnswers = buildProtocolSpecificAnswersText(data);
  const dynamicSubAnswers = buildDynamicSubQuestionsText(data);
  const conditionDetails = buildConditionDetailsText(data);
  const baseNotes = data.additionalNotes || '';
  
  const sections = [];
  if (baseNotes) sections.push(baseNotes);
  if (conditionDetails) sections.push(`[Детайли за здравословни състояния]\n${conditionDetails}`);
  if (specificAnswers) sections.push(`[Специфични данни за клиничен протокол]\n${specificAnswers}`);
  if (dynamicSubAnswers) sections.push(`[Допълнителни клинични отговори]\n${dynamicSubAnswers}`);
  
  return sections.join('\n\n');
}

/**
 * Build formatted text from condition group detail fields (from questionnaire2 CONDITION_GROUPS dropdowns).
 * These are the specific sub-condition selections for cardiovascular, endocrine, digestive,
 * metabolic, and musculoskeletal groups — collected by questionnaire2 but not included in the
 * main medicalConditions array, so they need to be surfaced separately to the AI.
 * @param {object} data - User data
 * @returns {string} Formatted text or empty string
 */
function buildConditionDetailsText(data) {
  const CONDITION_DETAIL_LABELS = {
    'medicalConditions_Сърдечно-съдови_детайл': 'Сърдечно-съдово заболяване',
    'medicalConditions_Ендокринни_детайл': 'Ендокринно заболяване',
    'medicalConditions_Храносмилателни_детайл': 'Храносмилателен проблем',
    'medicalConditions_Метаболитни_детайл': 'Метаболитно нарушение',
    'medicalConditions_Мускулно-скелетни_детайл': 'Мускулно-скелетно заболяване',
  };
  const lines = [];
  for (const [key, label] of Object.entries(CONDITION_DETAIL_LABELS)) {
    const val = data[key];
    if (val && String(val).trim()) {
      lines.push(`${label}: ${String(val).trim()}`);
    }
  }
  return lines.join('\n');
}

/**
 * Build formatted text from dynamic sub-question answers (dq_* fields).
 * These are condition×goal specific questions from questionnaire2.
 * @param {object} data - User data
 * @returns {string} Formatted text or empty string
 */
function buildDynamicSubQuestionsText(data) {
  const textMap = data._dq_text_map || {};
  const lines = [];
  for (const key of Object.keys(data)) {
    if (!key.startsWith('dq_')) continue;
    const value = data[key];
    if (value == null || value === '' || (Array.isArray(value) && value.length === 0)) continue;
    const displayValue = Array.isArray(value) ? value.join(', ') : String(value);
    const questionText = textMap[key];
    if (questionText) {
      lines.push(`Въпрос: ${questionText}\nОтговор: ${displayValue}`);
    } else {
      lines.push(`${key}: ${displayValue}`);
    }
  }
  return lines.join('\n\n');
}


/**
 * Calculate BMI (Body Mass Index)
 * BMI = weight(kg) / (height(m))^2
 */
function calculateBMI(data) {
  if (!data.weight || !data.height) {
    return null;
  }
  
  const weight = parseFloat(data.weight);
  const heightInMeters = parseFloat(data.height) / 100; // Convert cm to meters
  
  return weight / (heightInMeters * heightInMeters);
}


/**
 * Validate data adequacy - check for unrealistic, inappropriate, or invalid data
 * Returns an object with { isValid: boolean, errorMessage: string }
 */
function validateDataAdequacy(data, config) {
  const { issues, errorMessage } = validateDataAdequacyIssues(data, config);
  if (issues.length > 0) {
    const age = parseInt(data.age, 10);
    if (!isNaN(age) && age >= 13 && age < 18) {
      console.warn(`Minor user (age ${age}) - parental consent required per Terms of Service`);
    }
    return { isValid: false, errorMessage };
  }
  const age = parseInt(data.age, 10);
  if (!isNaN(age) && age >= 13 && age < 18) {
    console.warn(`Minor user (age ${age}) - parental consent required per Terms of Service`);
  }
  return { isValid: true };
}

/**
 * Detect goal contradictions (e.g., underweight person wanting to lose weight)
 * Returns an object with { hasContradiction: boolean, canProceed: boolean, warningData: object }
 * canProceed reflects admin-configured severity: true = advisory warning, false = hard block
 */
function detectGoalContradiction(data, config) {
  const bmi = calculateBMI(data);
  
  if (!bmi || !data.goal) {
    return { hasContradiction: false, canProceed: true };
  }
  
  // BMI categories:
  // < 16: Severely underweight
  // 16-18.5: Underweight
  // 18.5-25: Normal weight
  // 25-30: Overweight
  // > 30: Obese
  
  let hasContradiction = false;
  let warningData = {};
  
  // Use admin-configurable rules, fall back to defaults
  const rules = (config && config.contradictionRules) ? config.contradictionRules : DEFAULT_VALIDATION_CONFIG.contradictionRules;
  const uwRule = rules.underweightLoss ?? DEFAULT_VALIDATION_CONFIG.contradictionRules.underweightLoss;
  const thyRule = rules.thyroidAggressiveDeficit ?? DEFAULT_VALIDATION_CONFIG.contradictionRules.thyroidAggressiveDeficit;
  const anemiaRule = rules.anemiaPlanBased ?? DEFAULT_VALIDATION_CONFIG.contradictionRules.anemiaPlanBased;

  // Normalize goal for comparison (case-insensitive, trimmed)
  const normalizedGoal = (data.goal || '').toLowerCase().trim();
  
  // Check for severe underweight with weight loss goal
  // Use includes() for more flexible matching
  const bmiThreshold = uwRule.bmiThreshold ?? 18.5;
  if (uwRule.enabled !== false && bmi < bmiThreshold && normalizedGoal.includes('отслабване')) {
    hasContradiction = true;
    warningData = {
      type: 'underweight_loss',
      canProceed: uwRule.canProceed !== false,
      bmi: bmi.toFixed(1),
      currentCategory: bmi < 16 ? 'Значително поднормено тегло' : 'Поднормено тегло',
      goalCategory: data.goal, // Use original goal text from user
      risks: [
        'Недохранване и дефицит на важни хранителни вещества',
        'Отслабване на имунната система',
        'Загуба на мускулна маса и костна плътност',
        'Хормонален дисбаланс',
        'Повишен риск от здравословни усложнения'
      ],
      recommendation: 'При твоето текущо тегло целта за отслабване е медицински неподходяща и опасна. Препоръчваме да консултираш лекар и да работиш за постигане на здравословно тегло чрез балансирано хранене.'
    };
  }
  
  // Note: Overweight + muscle gain goal is NOT blocked.
  // Body recomposition (gaining muscle while losing fat) is a valid and common fitness goal
  // regardless of current BMI. The AI plan will naturally guide the user appropriately.
  
  // Check for dangerous combinations with medical conditions
  if (!hasContradiction && data.medicalConditions && Array.isArray(data.medicalConditions)) {
    // Check for thyroid conditions + aggressive caloric deficit
    // Also check the autoimmune detail field — a user who selected "Автоимунни заболявания"
    // and picked "Хашимото (тиреоидит)" from the dropdown has medicalConditions = ['Автоимунно']
    // (no 'Хашимото' in the array itself), so we must inspect the detail field too.
    const hasThyroidCondition = data.medicalConditions.some(c =>
        c.includes('Щитовидна жлеза') || c.includes('Хипотиреоидизъм') || c.includes('Хашимото')
      ) || (data['medicalConditions_Автоимунно'] && data['medicalConditions_Автоимунно'].toLowerCase().includes('хашимото'));
    // Weight loss with thyroid conditions: only flag if user requests an extreme deficit
    // (more than the configured floor below TDEE).
    // A standard 15% deficit is safe and should NOT be blocked.
    if (thyRule.enabled !== false && hasThyroidCondition && normalizedGoal.includes('отслабване')) {
      const tdee = calculateTDEE(calculateBMR(data), data.sportActivity);
      const requestedCalories = data.targetCalories ? parseFloat(data.targetCalories) : null;
      const tdeeFloor = thyRule.tdeeFloor ?? 0.75;
      const minimumSafeCalories = tdee * tdeeFloor;
      
      // Only block if the user has explicitly requested a caloric intake below the safe floor
      if (requestedCalories !== null && !isNaN(requestedCalories) && requestedCalories < minimumSafeCalories) {
        hasContradiction = true;
        warningData = {
          type: 'thyroid_aggressive_deficit',
          canProceed: thyRule.canProceed !== false,
          bmi: bmi.toFixed(1),
          currentCategory: 'Щитовидна дисфункция',
          goalCategory: data.goal,
          risks: [
            'Влошаване на метаболизма и хормоналния баланс',
            'Повишена умора и изтощение',
            'Допълнително забавяне на щитовидната функция'
          ],
          recommendation: 'При щитовидни проблеми е необходим много внимателен подход към отслабването. Препоръчваме медицинска консултация преди стартиране на диета с калориен дефицит.'
        };
      }
    }
    
    // Check for PCOS + high carb approach - validation handled in analysis
    if (data.medicalConditions.includes('PCOS') || data.medicalConditions.includes('СПКЯ') ||
        data.medicalConditions.includes('Ендокринни') ||
        (data.medicalConditions_Ендокринни_детайл && data.medicalConditions_Ендокринни_детайл.includes('поликистозни'))) {
      // PCOS patients typically need lower carb approach - this will be flagged in analysis
      // No contradiction here, but AI should be aware via analysis prompt
    }
    
    // Check for anemia + vegetarian/vegan diet without iron awareness
    if (anemiaRule.enabled !== false &&
        data.medicalConditions.includes('Анемия') && 
        data.dietPreference && 
        (data.dietPreference.includes('Вегетарианска') || data.dietPreference.includes('Веган'))) {
      hasContradiction = true;
      warningData = {
        type: 'anemia_plant_based',
        canProceed: anemiaRule.canProceed !== false,
        bmi: bmi.toFixed(1),
        currentCategory: 'Анемия',
        goalCategory: data.goal,
        risks: [
          'Влошаване на анемията поради ниско усвояване на растително желязо',
          'Хронична умора и отслабване',
          'Имунна дисфункция'
        ],
        recommendation: 'При анемия и вегетарианска/веган диета е критично важно да се осигури достатъчно желязо чрез добавки и оптимизирано хранене. Задължителна е медицинска консултация и наблюдение на нивата на желязо.'
      };
    }
  }
  
  // Note: Sleep deprivation + muscle gain is NOT blocked.
  // Poor sleep does hinder muscle growth, but blocking plan generation is too restrictive.
  // The AI plan will include sleep-improvement recommendations as part of the advice.
  
  return { hasContradiction, canProceed: warningData.canProceed ?? true, warningData };
}

/**
 * AI-powered validation of questionnaire data.
 * Checks for unrealistic, dangerous, unhealthy, risky, illogical goals,
 * as well as contradictory or mismatching information.
 * Returns { hasIssues: boolean, issues: Array<{category, description, severity}> }
 */
async function performAIValidation(env, data) {
  const weight = parseFloat(data.weight) || 0;
  const height = parseFloat(data.height) || 0;
  const age = parseInt(data.age) || 0;
  const heightM = height / 100;
  const bmi = (heightM > 0) ? (weight / (heightM * heightM)).toFixed(1) : 'N/A';
  
  const medicalConditions = Array.isArray(data.medicalConditions) 
    ? data.medicalConditions.join(', ') 
    : (data.medicalConditions || 'Няма посочени');

  const dietHistorySection = data.dietHistory === 'Да' && (data.dietType || data.dietResult)
    ? `- Минала диета: ${data.dietType || 'Не е посочен тип'} | Резултат: ${data.dietResult || 'Не е посочен'}`
    : `- Минала диета: Не е спазвал/а диета`;

  const userData = `ДАННИ НА ПОТРЕБИТЕЛЯ:
- Име: ${data.name || 'Не е посочено'}
- Възраст: ${age} години
- Пол: ${data.gender || 'Не е посочен'}
- Тегло: ${weight} кг
- Височина: ${height} см
- BMI: ${bmi}
- Цел: ${data.goal || 'Не е посочена'}
- Целево отслабване: ${data.lossKg ? data.lossKg + ' кг' : 'Не е посочено'}
- Медицински състояния: ${medicalConditions}
- Медикаменти: ${data.medicationsDetails || 'Няма'}
- Спортна активност: ${data.sportActivity || 'Не е посочена'}
- Часове сън: ${data.sleepHours || 'Не е посочено'}
- Диетични предпочитания: ${Array.isArray(data.dietPreference) ? data.dietPreference.join(', ') : (data.dietPreference || 'Няма')}
- Храни, които обича: ${data.dietLove || 'Не е посочено'}
- Храни, които не харесва: ${data.dietDislike || 'Не е посочено'}
- Допълнителни бележки: ${data.additionalNotes || 'Няма'}
- История на тегло: ${data.weightChangeDetails || 'Не е посочена'}
${dietHistorySection}`;

  // Load custom prompt from KV (admin-configurable), fall back to built-in default
  const customPromptTemplate = await getCustomPrompt(env, 'admin_validation_prompt');

  let prompt;
  if (customPromptTemplate && customPromptTemplate.trim()) {
    // Replace {userData} placeholder if present; otherwise append user data after the template
    if (customPromptTemplate.includes('{userData}')) {
      prompt = customPromptTemplate.replace('{userData}', userData);
    } else {
      prompt = customPromptTemplate + '\n\n' + userData;
    }
  } else {
    prompt = DEFAULT_VALIDATION_PROMPT_TEMPLATE.replace('{userData}', userData);
  }

  try {
    const aiResponse = await callAIModel(env, prompt, 2000, 'ai_validation', null, null, null, false);
    const parsed = parseAIResponse(aiResponse);
    
    if (parsed && typeof parsed.hasIssues === 'boolean') {
      // Filter only high and medium severity issues
      const validIssues = (parsed.issues || []).filter(
        issue => issue && issue.category && issue.description && 
                 (issue.severity === 'high' || issue.severity === 'medium')
      );
      return {
        hasIssues: validIssues.length > 0,
        issues: validIssues
      };
    }
    
    // If AI response couldn't be parsed, skip validation (don't block user)
    console.warn('AI validation response could not be parsed, skipping validation');
    return { hasIssues: false, issues: [] };
  } catch (error) {
    // If AI validation fails, don't block the user - just skip validation
    console.error('AI validation failed, skipping:', error.message);
    return { hasIssues: false, issues: [] };
  }
}

/**
 * Normalize questionnaire data from any client (web, APK, etc.).
 *
 * The web frontend already serializes checkbox fields correctly before sending,
 * but the APK (and any future client) may send them in a different shape:
 *   - `goal`                : must be a string  (first selected option)
 *   - array checkbox fields : must each be an array
 *
 * Mutates `data` in-place and returns it for convenience.
 *
 * @param {Object} data - Raw request body parsed from JSON
 * @returns {Object} The same object, normalized
 */
function normalizeQuestionnaireData(data) {
  if (!data || typeof data !== 'object') return data;

  // goal must be a plain string – take the first element when sent as array
  if (Array.isArray(data.goal)) {
    data.goal = String(data.goal[0] || '');
  }

  // All other checkbox fields must be arrays
  const arrayFields = [
    'medicalConditions',
    'dietPreference',
    'eatingHabits',
    'foodCravings',
    'foodTriggers',
    'compensationMethods',
  ];
  for (const field of arrayFields) {
    if (data[field] != null && !Array.isArray(data[field])) {
      // Wrap a bare string in an array; ignore any other unexpected type
      data[field] = typeof data[field] === 'string' ? [data[field]] : [];
    }
  }

  ensureProfileMetricsOnData(data);
  return data;
}

/**
 * Handle questionnaire AI validation endpoint.
 * Called before plan generation to check for issues in user data.
 */
/**
 * Проверката на отговорите преди плана (gate: 2 — новите клиенти).
 * → { decision: 'ok'|'correct'|'ask'|'stop', corrections, questions, stopReason, notes }
 *  correct — само конкретните сгрешени/противоречиви въпроси (id), клиентът поправя тях и продължава;
 *  ask     — критичен факт, който липсва: въпрос с готови отговори (критичните състояния — винаги
 *            „наблюдаваш ли се от лекар“; AI — до 2 въпроса, само в първия кръг);
 *  stop    — само при ясна заплаха и без лекар; трудните състояния сами по себе си не спират плана.
 */
async function answerGate(env, data) {
  const valConfig = await getValidationConfig(env);
  const det = runDeterministicValidation(data, valConfig);
  const notes = det.issues.filter(i => i.severity !== 'high').map(i => i.description);
  const corrections = det.issues.filter(i => i.severity === 'high' && i.field).map(i => ({ field: i.field, problem: i.description }));
  if (corrections.length) return { decision: 'correct', corrections, questions: [], stopReason: '', notes };

  const crit = criticalGate(data);
  notes.push(...crit.notes);
  if (crit.stop) return { decision: 'stop', corrections: [], questions: [], stopReason: crit.stop, notes };
  if (crit.questions.length) return { decision: 'ask', corrections: [], questions: crit.questions, stopReason: '', notes };

  try {
    const qmap = data._qmap && typeof data._qmap === 'object' ? data._qmap : {};
    const followUps = Array.isArray(data.followUps) ? data.followUps : [];
    const skip = new Set(['_qmap', 'followUps', 'criticalFollowUp', 'medicalFiles', 'email', '_dq_text_map', 'consentHealthData', 'consentAi']);
    const userData = Object.entries(data).filter(([k, v]) => !skip.has(k) && v !== '' && v != null)
      .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : typeof v === 'object' ? JSON.stringify(v) : v}`).join('\n').slice(0, 9000);
    const template = await requireKvPrompt(env, 'admin_answer_gate_prompt');
    const prompt = Object.entries({
      questions: Object.entries(qmap).map(([id, t]) => `${id} → ${String(t).slice(0, 140)}`).join('\n').slice(0, 6000) || 'няма',
      userData,
      followUps: followUps.map(f => `${String(f.q || '').slice(0, 200)} → ${String(f.a || '').slice(0, 300)}`).join('\n') || 'няма',
    }).reduce((t, [k, v]) => t.split(`{${k}}`).join(String(v)), String(template));
    const r = parseAIResponse(await callAIModel(env, prompt, 1500, 'answer_gate', null, null, null, false)) || {};
    notes.push(...(Array.isArray(r.notes) ? r.notes : []).map(x => String(x || '').slice(0, 300)).filter(Boolean).slice(0, 5));
    const known = new Set(Object.keys(qmap));
    const aiCorr = (Array.isArray(r.corrections) ? r.corrections : [])
      .filter(c => c && known.has(String(c.field))).map(c => ({ field: String(c.field), problem: String(c.problem || '').slice(0, 300) })).slice(0, 5);
    if (r.decision === 'correct' && aiCorr.length) return { decision: 'correct', corrections: aiCorr, questions: [], stopReason: '', notes };
    if (r.decision === 'stop' && r.stopReason) return { decision: 'stop', corrections: [], questions: [], stopReason: String(r.stopReason).slice(0, 600), notes };
    // Допълнителни въпроси — само в първия кръг (след отговора не питаме пак).
    const aiQ = followUps.length ? [] : (Array.isArray(r.questions) ? r.questions : []).filter(q => q && q.text)
      .map((q, i) => ({ id: `ai_${i}`, text: String(q.text).slice(0, 200), why: String(q.why || '').slice(0, 240),
        options: (Array.isArray(q.options) ? q.options : []).map(o => String(o || '').slice(0, 80)).filter(Boolean).slice(0, 5),
        allowText: q.allowText === true || !(Array.isArray(q.options) && q.options.length) })).slice(0, 2);
    if (r.decision === 'ask' && aiQ.length) return { decision: 'ask', corrections: [], questions: aiQ, stopReason: '', notes };
  } catch (e) {
    console.warn('answer gate AI skipped:', e.message);   // AI не е достъпен — не спираме човека
  }
  return { decision: 'ok', corrections: [], questions: [], stopReason: '', notes };
}

async function handleValidateQuestionnaire(request, env) {
  try {
    const data = normalizeQuestionnaireData(await request.json());
    if (data && Number(data.gate) === 2) {
      if (!data.name || !data.age || !data.weight || !data.height) return jsonResponse({ error: ERROR_MESSAGES.MISSING_FIELDS }, 400);
      return jsonResponse(await answerGate(env, data));
    }
    
    // Validate minimum required fields
    if (!data.name || !data.age || !data.weight || !data.height) {
      return jsonResponse({ error: ERROR_MESSAGES.MISSING_FIELDS }, 400);
    }

    // Load admin-configurable validation thresholds/rules
    const valConfig = await getValidationConfig(env);
    
    // Step 1: Deterministic validation (instant, no AI)
    const deterministic = runDeterministicValidation(data, valConfig);
    if (deterministic.issues.length > 0) {
      return jsonResponse({
        valid: false,
        hasIssues: true,
        canProceed: deterministic.canProceed,
        validationSource: 'deterministic',
        issues: deterministic.issues,
      });
    }
    
    // Step 2: Goal contradiction (thyroid TDEE etc. — server-only rules)
    const { hasContradiction, canProceed: contradictionCanProceed, warningData } = detectGoalContradiction(data, valConfig);
    if (hasContradiction) {
      const issues = [{
        category: 'РИСКОВА КОМБИНАЦИЯ',
        description: warningData.recommendation,
        severity: contradictionCanProceed ? 'medium' : 'high'
      }];
      if (warningData.risks) {
        warningData.risks.forEach(risk => {
          issues.push({
            category: 'ЗДРАВОСЛОВЕН РИСК',
            description: risk,
            severity: 'medium'
          });
        });
      }
      return jsonResponse({
        valid: false,
        hasIssues: true,
        canProceed: contradictionCanProceed,
        validationSource: 'deterministic',
        issues: issues
      });
    }

    // Step 3: AI validation for subtle contradictions only when deterministic checks pass
    const aiValidation = await performAIValidation(env, data);
    
    if (aiValidation.hasIssues) {
      const canProceed = aiValidation.issues.length > 0 && aiValidation.issues.every(i => i.severity !== 'high');
      return jsonResponse({
        valid: false,
        hasIssues: true,
        canProceed,
        validationSource: 'ai',
        issues: aiValidation.issues
      });
    }
    
    // All checks passed
    return jsonResponse({ valid: true, hasIssues: false, issues: [] });
    
  } catch (error) {
    console.error('Error in questionnaire validation:', error);
    // On error, allow user to proceed (don't block)
    return jsonResponse({ valid: true, hasIssues: false, issues: [], decision: 'ok', corrections: [], questions: [], notes: [] });
  }
}

// Rate limiting configuration for expensive AI endpoints
const RATE_LIMIT = {
  GENERATE_PLAN: { maxRequests: 3, windowSec: 60 },  // 3 plans/min per IP
  CHAT:          { maxRequests: 20, windowSec: 60 },  // 20 messages/min per IP
  FOOD_ANALYSIS: { maxRequests: 10, windowSec: 60 },  // 10 food analyses/min per IP
  VALIDATE_QUESTIONNAIRE: { maxRequests: 8, windowSec: 60 },  // 8 validations/min per IP
  SOCIAL_AUTH:    { maxRequests: 10, windowSec: 60 },   // 10 auth attempts/min per IP
  I18N_TRANSLATE: { maxRequests: 40, windowSec: 60 },   // резервен превод на интерфейса (само непреведените низове)
  FORGOT_PASSWORD:{ maxRequests: 5,  windowSec: 900 },  // 5 reset requests per 15 min per IP
  XBODY_APPOINTMENTS: { maxRequests: 15, windowSec: 60 }, // 15 lookups/min per IP
  XBODY_BOOK: { maxRequests: 8, windowSec: 600 }, // several hours at once (card guarantee + booking): 8 calls / 10 min per IP
  XBODY_MANAGE: { maxRequests: 10, windowSec: 600 }, // change / cancel an hour in the app: 10 calls / 10 min per IP
  ANALYTICS_SYNC: { maxRequests: 40, windowSec: 60 }, // debounced client sync burst
  REWARDS: { maxRequests: 30, windowSec: 600 },        // награди: състояние, точки → код, проверка на код
  WEEKLY_QUESTIONS: { maxRequests: 6, windowSec: 3600 },
  WEEKLY_ADAPT: { maxRequests: 3, windowSec: 3600 },
  STUDIO_BOOK: { maxRequests: 10, windowSec: 600 },    // studio platform: card guarantee + booking
  STUDIO_MANAGE: { maxRequests: 30, windowSec: 600 },
  STUDIO_AI: { maxRequests: 40, windowSec: 3600 },       // studio admin: "Подобри" / "Напиши" over a text field (Gemini)  // studio platform: my hours, cancel, move, a code
  STUDIO_VERIFY: { maxRequests: 5, windowSec: 3600 },  // studio platform: a Viber login code
  STUDIO_LOGIN: { maxRequests: 10, windowSec: 900 },   // studio platform: the admin's 5-digit code
  HANDOFF: { maxRequests: 10, windowSec: 600 },        // модул → Nutriin: нова пратка
  HANDOFF_READ: { maxRequests: 30, windowSec: 600 },   // преглед и прибиране на пратка
  SESSION_MOVE: { maxRequests: 20, windowSec: 600 },   // biocode.website / eatologix.com → nutriin.app: пренасяне на паметта на браузъра
  PROTOCOL_AI: { maxRequests: 5, windowSec: 3600 },    // AI протокол без плащане (protocols.html)
};

/**
 * KV-based rate limiter.
 * Returns a 429 Response if the IP exceeds the allowed rate, or null if OK.
 * Uses keys of the form `rl:{endpoint}:{ip}:{windowMinute}` with a 2-minute TTL.
 */
/**
 * Броячите на заявки в паметта на Worker-а — безплатни. KV (1 четене + 1 запис
 * на заявка, а безплатните KV записи са 1000 на ден) остава само за скъпите
 * или чувствителни операции: генериране на план, анализ на снимка, вход,
 * забравена парола.
 */
const KV_RATE_LIMITED = new Set(['GENERATE_PLAN', 'FOOD_ANALYSIS', 'SOCIAL_AUTH', 'FORGOT_PASSWORD', 'STUDIO_VERIFY', 'STUDIO_LOGIN']);
const memoryRateCounters = new Map();

function rateLimitedResponse(config) {
  return new Response(
    JSON.stringify({ error: 'Твърде много заявки. Моля, изчакай малко и опитай отново.', rateLimited: true }),
    { status: 429, headers: { ...CORS_HEADERS, 'Retry-After': String(config.windowSec) } }
  );
}

async function checkRateLimit(env, request, endpoint) {
  const ip = request.headers.get('CF-Connecting-IP')
           || request.headers.get('X-Forwarded-For')
           || 'unknown';

  const config = RATE_LIMIT[endpoint];
  if (!config) return null;

  const window = Math.floor(Date.now() / (config.windowSec * 1000));
  const key = `rl:${endpoint}:${ip}:${window}`;

  // Първо в паметта (без разход); при натоварване старите прозорци се чистят.
  const memCount = (memoryRateCounters.get(key) || 0) + 1;
  memoryRateCounters.set(key, memCount);
  if (memoryRateCounters.size > 5000) {
    for (const k of memoryRateCounters.keys()) {
      if (!k.endsWith(`:${window}`)) memoryRateCounters.delete(k);
    }
  }
  if (memCount > config.maxRequests) {
    console.warn(`Rate limit exceeded for ${endpoint} by IP ${ip} (memory)`);
    return rateLimitedResponse(config);
  }
  if (!KV_RATE_LIMITED.has(endpoint) || !env.page_content) return null;

  try {
    const raw = await env.page_content.get(key);
    const count = raw ? parseInt(raw, 10) : 0;

    if (count >= config.maxRequests) {
      console.warn(`Rate limit exceeded for ${endpoint} by IP ${ip}`);
      return rateLimitedResponse(config);
    }

    // Increment counter; expire after 2 windows so the key cleans itself up
    await env.page_content.put(key, String(count + 1), { expirationTtl: config.windowSec * 2 });
  } catch (e) {
    // If KV fails for any reason, let the request through rather than blocking users
    console.error('Rate limit KV error (non-blocking):', e.message);
  }

  return null; // OK – proceed
}

// CORS headers for client-side requests
// NOTE: For production, replace '*' with specific allowed domains
// Example: 'https://yourdomain.com, https://www.yourdomain.com'
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*', // TODO: Restrict to specific domains in production
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Secret, X-Iris-Ticket',
  'Access-Control-Max-Age': '86400', // Cache preflight for 24 hours
  'Content-Type': 'application/json',
  // Required so that Firebase Authentication popup can post back to the opener
  // window without being blocked by the browser's cross-origin opener policy.
  'Cross-Origin-Opener-Policy': 'same-origin-allow-popups'
};

// Temporary lock while admin edits client plans — off (set true to lock again).
const PLAN_EDITING_LOCK_ENABLED = false;
const PLAN_EDITING_ALLOWED_CLIENT_IDS = new Set(['client_1781138769382_8b8mu']);
const PLAN_EDITING_ALLOWED_USER_IDS = new Set(['fb_Os1kJ6EpeCcQwelBVp5UdVeK8kq1']);
const PLAN_EDITING_ALLOWED_EMAILS = new Set(['radilov.k@gmail.com']);
const PLAN_EDITING_MESSAGE = 'Твоят хранителен план е в процес на редакция. Моля, опитай по-късно.';

// Cache for admin configuration to reduce KV reads
let adminConfigCache = null;
let adminConfigCacheTime = 0;
const ADMIN_CONFIG_CACHE_TTL = 30 * 60 * 1000; // 30 minutes cache

// Cache for validation config (thresholds + contradiction rules)
let validationConfigCache = null;
let validationConfigCacheTime = 0;
const VALIDATION_CONFIG_CACHE_TTL = 5 * 60 * 1000; // 5 minutes cache

// Cache for chat prompts to reduce KV reads
let chatPromptsCache = null;
let chatPromptsCacheTime = 0;
const CHAT_PROMPTS_CACHE_TTL = 5 * 60 * 1000; // 5 minutes cache

// Cache for food lists (whitelist/blacklist) to reduce KV reads
// These are read 9 times per plan generation (analysis + strategy + 7 meal plan chunks)
// Caching reduces KV operations from 18 to 2 per plan (89% reduction)
let foodListsCache = null;
let foodListsCacheTime = 0;
const FOOD_LISTS_CACHE_TTL = 10 * 60 * 1000; // 10 minutes cache

// Cache for custom prompts to reduce KV reads
// Custom prompts are read 10 times per plan generation
// Caching reduces KV operations from 10 to 3-4 per plan (70% reduction)
let customPromptsCache = {};
let customPromptsCacheTime = {};
const CUSTOM_PROMPTS_CACHE_TTL = 30 * 60 * 1000; // 30 minutes cache (prompts rarely change)

// REVOLUTIONARY OPTIMIZATION: Chat context caching
// Cache user context (userData + userPlan) to dramatically reduce payload sizes
// Instead of sending 10-20KB per chat message, send only message + sessionId (~100 bytes)
// Expected reduction: 85-95% in chat request payload size
// Chat context is provided by the client on every request (stateless workers)

// Cache for AI logging enabled/disabled status
// Default is true (logging enabled). Admin can toggle via /api/admin/set-logging-status.
let loggingStatusCache = null; // null = not yet loaded from KV
let loggingStatusCacheTime = 0;
const LOGGING_STATUS_CACHE_TTL = 60 * 1000; // 1 minute cache

// Track logIds per session for deferred combined-index updates.
// logAIRequest() appends each new logId here; finalizeAISessionLogs() reads
// the list once and writes the combined index with a single cacheGet + cacheSet,
// instead of one cacheGet + cacheSet per AI call. Together with the merged
// request+response log entry in logAIResponse(), this reduces Cache API
// subrequests from 4 per callAIModel call to 1.
const pendingSessionLogs = new Map(); // sessionId → [logId, ...]

// Validation constants (moved here to be available early in code)
// Meal macros/kcal are computed by the backend from the grams (food-nutrition.js)
// and scaled to the calorie target — validation is structural (grams present,
// catalog products, protocol safety) plus a calorie sanity check for compositions
// the bounded scaling could not fix.
/**
 * Reasoning budget for plan steps that actually reason (analysis, strategy,
 * summary, final review). Added on top of maxOutputTokens by callGemini.
 */
const PLAN_STEP_DEFAULT_THINKING_BUDGET = 0;
 // No AI slot repair — fix via catalog ranking + full regen
const CATALOG_STRICT_MODE = true; // Step 3: only catalog products; no AI nutrition lookup

/**
 * Cache API helper functions for AI logging
 * Cache API is free and doesn't count against KV quotas - perfect for temporary data like logs
 * Cache is automatically distributed across Cloudflare's global network
 * 
 * Note: Cache API in Cloudflare Workers uses the Request/Response pattern
 * We use a consistent domain pattern for cache namespacing
 */

/**
 * Store data in Cache API with specified TTL
 * @param {string} key - Cache key
 * @param {any} data - Data to store (will be JSON stringified)
 * @param {number} ttl - Time to live in seconds (default: 24 hours)
 * @returns {Promise<boolean>} - True if stored successfully, false on error
 * Note: cache.put() may fail silently in edge cases, so this returns true if no error is thrown
 */
async function cacheSet(key, data, ttl = AI_LOG_CACHE_TTL) {
  try {
    const cache = caches.default;
    // Use a consistent cache domain for all AI logs
    // In Cloudflare Workers, cache keys are based on URL patterns
    const url = `https://ai-logs-cache.internal/${key}`;
    const response = new Response(JSON.stringify(data), {
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': `public, max-age=${ttl}`
      }
    });
    await cache.put(url, response);
    return true;
  } catch (error) {
    console.error(`[Cache API] Failed to set key ${key}:`, error);
    return false;
  }
}

/**
 * Retrieve data from Cache API
 * @param {string} key - Cache key
 * @returns {Promise<any|null>} - Parsed data or null if not found/expired
 */
async function cacheGet(key) {
  try {
    const cache = caches.default;
    const url = `https://ai-logs-cache.internal/${key}`;
    const response = await cache.match(url);
    if (!response) {
      return null;
    }
    const data = await response.json();
    return data;
  } catch (error) {
    console.error(`[Cache API] Failed to get key ${key}:`, error);
    return null;
  }
}

/**
 * Delete data from Cache API
 * @param {string} key - Cache key
 * @returns {Promise<boolean>} - True if entry was found and deleted, false if not found (not an error)
 */
async function cacheDelete(key) {
  try {
    const cache = caches.default;
    const url = `https://ai-logs-cache.internal/${key}`;
    const deleted = await cache.delete(url);
    return deleted;
  } catch (error) {
    console.error(`[Cache API] Failed to delete key ${key}:`, error);
    return false;
  }
}

async function kvGetJSON(env, key) {
  if (!env?.page_content) return null;
  try {
    const raw = await env.page_content.get(key);
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    console.error(`[KV] Failed to get key ${key}:`, error);
    return null;
  }
}

/**
 * Всеки план, постъпил за одобрение, отива веднага на преглед от Claude (plan-review.js).
 * Повторните записи на същия вариант не пускат нищо; грешка тук не спира записа.
 */
async function planReviewOnSave(env, clientId, clientData) {
  if (clientData?.planStatus !== 'pending' || !clientData?.plan) return;
  try {
    const r = await reviewOnPending(env, clientId, clientData);
    if (r !== 'off' && r !== 'same' && r !== 'reviewed') console.log(`[plan-review] ${clientId}: ${r}`);
    // Без преглед от Claude (няма ключ) — писмото за новия план тръгва веднага; иначе — с прегледа.
    if (r === 'off' && !(await env.page_content.get(`plan_review_mailed:${clientId}:${clientData.planUpdatedAt || ''}`))) {
      await env.page_content.put(`plan_review_mailed:${clientId}:${clientData.planUpdatedAt || ''}`, '1', { expirationTtl: 30 * 86400 });
      await notifyAdmin(env, null, `План за одобрение: ${clientId}`, [['ID', clientId], ['Цел', clientData.answers?.goal]]);
    }
  } catch (e) {
    console.warn('[plan-review] on save:', e?.message);
  }
}

async function kvPutJSON(env, key, data, ttl = AI_LOG_KV_TTL) {
  if (!env?.page_content) return false;
  try {
    const options = ttl ? { expirationTtl: ttl } : undefined;
    await env.page_content.put(key, JSON.stringify(data), options);
    if (key.startsWith('client:')) await planReviewOnSave(env, key.slice(7), data);
    return true;
  } catch (error) {
    console.error(`[KV] Failed to set key ${key}:`, error);
    return false;
  }
}

const PEP_PRODUCTS_KEY = 'pep:products';
const PEP_SALES_KEY = 'pep:sales';
const PEP_UPDATED_AT_KEY = 'pep:updated-at';
const PEP_PORTFOLIO_KEY = 'pep:portfolio';
let pepD1Initialized = false;

function getPepStorageType(env) {
  if (env?.PEP_DB && typeof env.PEP_DB.prepare === 'function') {
    return 'd1';
  }
  if (env?.page_content) {
    return 'kv';
  }
  return '';
}

function pepNowISO() {
  return new Date().toISOString();
}

function formatPepProductName(baseName, dosage) {
  return `${String(baseName || '').trim()} ${String(dosage || '').trim()}`.trim();
}

const PEP_PRODUCT_NAME_ALIASES = {
  'CJC-1295 + IPA': 'CJC-1295 + Ipamorelin',
  'Ipamorelin + CJC': 'CJC-1295 + Ipamorelin',
  'Tirzepatide': 'Тирзепатид',
  'Tirzepatid': 'Тирзепатид',
  'Ретатрутид': 'Retatrutide',
  'Retatrutid': 'Retatrutide',
  'Retatrutude': 'Retatrutide',
  'MOTS-C': 'Mots-C',
  'Mot-C': 'Mots-C',
  'GHK Cu': 'GHK-Cu',
  'GHK-CU': 'GHK-Cu',
  'Melanotan 2': 'Меланотан 2',
  'Melanotan II': 'Меланотан 2',
  'Glutathione': 'Глутатион',
  'Thymosin Alpha': 'Тимозин Алфа',
  'Thymosin Alfa': 'Тимозин Алфа',
  'NAD': 'NAD+'
};

function normalizePepProductBaseName(baseName) {
  const trimmed = String(baseName || '').trim();
  if (PEP_PRODUCT_NAME_ALIASES[trimmed]) {
    return PEP_PRODUCT_NAME_ALIASES[trimmed];
  }
  const lower = trimmed.toLowerCase();
  if (/retatrut/i.test(lower)) return 'Retatrutide';
  if (/^mots-?c$/i.test(lower) || lower === 'mot-c') return 'Mots-C';
  if (/tirzepatid|тирзепатид/i.test(lower)) return 'Тирзепатид';
  if (/melanotan/i.test(lower)) return 'Меланотан 2';
  if (/glutathione|глутатион/i.test(lower)) return 'Глутатион';
  return trimmed;
}

function normalizePepProductDosage(dosage) {
  const raw = String(dosage || '').trim();
  if (!raw) return raw;
  if (/^комбо$/i.test(raw)) return 'комбо';
  if (/^(\d+(?:\.\d+)?)$/.test(raw)) return `${raw} mg`;
  const compact = raw.match(/^(\d+(?:\.\d+)?)\s*(mg|mcg|g|ml)$/i);
  if (compact) return `${compact[1]} ${compact[2].toLowerCase()}`;
  const glued = raw.match(/^(\d+(?:\.\d+)?)(mg|mcg|g|ml)$/i);
  if (glued) return `${glued[1]} ${glued[2].toLowerCase()}`;
  return raw;
}

function normalizePepProductRow(row) {
  return {
    id: Number(row.id),
    baseName: normalizePepProductBaseName(row.baseName ?? row.base_name ?? ''),
    dosage: normalizePepProductDosage(row.dosage ?? ''),
    purchasePrice: Number(row.purchasePrice ?? row.purchase_price ?? 0)
  };
}

function normalizePepSaleRow(row) {
  return {
    id: Number(row.id),
    productId: Number(row.productId ?? row.product_id),
    productName: String(row.productName ?? row.product_name ?? '').trim(),
    quantity: Number(row.quantity ?? 0),
    multiplier: Number(row.multiplier ?? 0),
    comment: String(row.comment ?? ''),
    date: String(row.date ?? row.sale_date ?? ''),
    revenue: Number(row.revenue ?? 0),
    cost: Number(row.cost ?? 0)
  };
}

function buildPepSaleRecord(product, data, forcedId = null) {
  const quantity = Number.parseInt(data.quantity, 10);
  const multiplier = Number(data.multiplier);
  if (!product || !Number.isInteger(quantity) || quantity < 1 || !Number.isFinite(multiplier) || multiplier <= 0) {
    throw new Error('Невалидни данни за продажбата');
  }

  const unitPrice = Number(product.purchasePrice);
  const cost = Number((unitPrice * quantity).toFixed(2));
  const revenue = multiplier === 1 ? 0 : Number((unitPrice * multiplier * quantity).toFixed(2));

  return {
    ...(forcedId == null ? {} : { id: Number(forcedId) }),
    productId: Number(product.id),
    productName: formatPepProductName(product.baseName, product.dosage),
    quantity,
    multiplier,
    comment: String(data.comment || '').trim(),
    date: String(data.date || '').slice(0, 10) || new Date().toISOString().slice(0, 10),
    revenue,
    cost
  };
}

async function ensurePepD1Schema(env) {
  if (pepD1Initialized || getPepStorageType(env) !== 'd1') {
    return;
  }

  await env.PEP_DB.exec(`
    CREATE TABLE IF NOT EXISTS pep_products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      base_name TEXT NOT NULL,
      dosage TEXT NOT NULL,
      purchase_price REAL NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(base_name, dosage)
    );
    CREATE TABLE IF NOT EXISTS pep_sales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL,
      product_name TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      multiplier REAL NOT NULL,
      comment TEXT NOT NULL DEFAULT '',
      sale_date TEXT NOT NULL,
      revenue REAL NOT NULL,
      cost REAL NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY(product_id) REFERENCES pep_products(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS pep_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  pepD1Initialized = true;
}

async function pepD1SetUpdatedAt(env, updatedAt = pepNowISO()) {
  await ensurePepD1Schema(env);
  await env.PEP_DB.prepare(`
    INSERT INTO pep_meta (key, value) VALUES ('updated_at', ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).bind(updatedAt).run();
  return updatedAt;
}

async function pepD1GetUpdatedAt(env) {
  await ensurePepD1Schema(env);
  const row = await env.PEP_DB.prepare(`SELECT value FROM pep_meta WHERE key = 'updated_at'`).first();
  return row?.value || null;
}

async function pepD1ListProducts(env) {
  await ensurePepD1Schema(env);
  const result = await env.PEP_DB.prepare(`
    SELECT id, base_name AS baseName, dosage, purchase_price AS purchasePrice
    FROM pep_products
    ORDER BY LOWER(base_name), LOWER(dosage), id
  `).all();
  return (result.results || []).map(normalizePepProductRow);
}

async function pepD1ListSales(env) {
  await ensurePepD1Schema(env);
  const result = await env.PEP_DB.prepare(`
    SELECT id, product_id AS productId, product_name AS productName, quantity, multiplier,
           comment, sale_date AS date, revenue, cost
    FROM pep_sales
    ORDER BY sale_date DESC, id DESC
  `).all();
  return (result.results || []).map(normalizePepSaleRow);
}

async function pepD1InsertProduct(env, product) {
  await ensurePepD1Schema(env);
  const normalized = normalizePepProductRow(product);
  const createdAt = pepNowISO();
  const inserted = await env.PEP_DB.prepare(`
    INSERT INTO pep_products (base_name, dosage, purchase_price, created_at)
    VALUES (?, ?, ?, ?)
  `).bind(normalized.baseName, normalized.dosage, normalized.purchasePrice, createdAt).run();

  return {
    id: Number(inserted.meta?.last_row_id),
    baseName: normalized.baseName,
    dosage: normalized.dosage,
    purchasePrice: normalized.purchasePrice
  };
}

async function pepD1UpdateProduct(env, productId, updates) {
  await ensurePepD1Schema(env);
  const existing = await env.PEP_DB.prepare(`
    SELECT id, base_name AS baseName, dosage, purchase_price AS purchasePrice
    FROM pep_products
    WHERE id = ?
  `).bind(Number(productId)).first();

  if (!existing) {
    throw new Error(ERROR_MESSAGES.NOT_FOUND);
  }

  const duplicate = await env.PEP_DB.prepare(`
    SELECT id FROM pep_products
    WHERE lower(base_name) = lower(?) AND lower(dosage) = lower(?) AND id != ?
  `).bind(updates.baseName, updates.dosage, Number(productId)).first();

  if (duplicate) {
    throw new Error('Този продукт вече съществува в каталога');
  }

  await env.PEP_DB.prepare(`
    UPDATE pep_products
    SET base_name = ?, dosage = ?, purchase_price = ?
    WHERE id = ?
  `).bind(updates.baseName, updates.dosage, updates.purchasePrice, Number(productId)).run();

  const product = normalizePepProductRow({
    id: productId,
    baseName: updates.baseName,
    dosage: updates.dosage,
    purchasePrice: updates.purchasePrice
  });

  return product;
}

async function pepD1DeleteProduct(env, productId) {
  await ensurePepD1Schema(env);
  const existing = await env.PEP_DB.prepare(`SELECT id FROM pep_products WHERE id = ?`).bind(Number(productId)).first();
  if (!existing) {
    throw new Error(ERROR_MESSAGES.NOT_FOUND);
  }

  // Keep historical sales unchanged; only remove the product from the catalog.
  await env.PEP_DB.exec('PRAGMA foreign_keys = OFF');
  await env.PEP_DB.prepare(`DELETE FROM pep_products WHERE id = ?`).bind(Number(productId)).run();
  await env.PEP_DB.exec('PRAGMA foreign_keys = ON');
}

async function pepD1InsertSale(env, saleInput) {
  await ensurePepD1Schema(env);
  const productRow = await env.PEP_DB.prepare(`
    SELECT id, base_name AS baseName, dosage, purchase_price AS purchasePrice
    FROM pep_products
    WHERE id = ?
  `).bind(Number(saleInput.productId)).first();

  if (!productRow) {
    throw new Error('Продуктът не е намерен');
  }

  const product = normalizePepProductRow(productRow);
  const sale = buildPepSaleRecord(product, saleInput);
  const createdAt = pepNowISO();
  const inserted = await env.PEP_DB.prepare(`
    INSERT INTO pep_sales (
      product_id, product_name, quantity, multiplier, comment, sale_date, revenue, cost, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    sale.productId,
    sale.productName,
    sale.quantity,
    sale.multiplier,
    sale.comment,
    sale.date,
    sale.revenue,
    sale.cost,
    createdAt
  ).run();

  return { ...sale, id: Number(inserted.meta?.last_row_id) };
}

async function pepD1Seed(env) {
  await ensurePepD1Schema(env);
  let didSeed = false;
  const productCountRow = await env.PEP_DB.prepare(`SELECT COUNT(*) AS count FROM pep_products`).first();
  if (Number(productCountRow?.count || 0) === 0) {
    for (const product of PEP_DEFAULT_PRODUCTS) {
      await pepD1InsertProduct(env, product);
    }
    didSeed = true;
  }

  const salesCountRow = await env.PEP_DB.prepare(`SELECT COUNT(*) AS count FROM pep_sales`).first();
  if (Number(salesCountRow?.count || 0) === 0) {
    const products = await pepD1ListProducts(env);
    for (const demoSale of PEP_DEFAULT_SALES) {
      const product = products.find((entry) => entry.baseName === demoSale.prodBase && entry.dosage === demoSale.dosage);
      if (product) {
        await pepD1InsertSale(env, {
          productId: product.id,
          quantity: demoSale.qty,
          multiplier: demoSale.mult,
          comment: demoSale.comment,
          date: demoSale.date
        });
      }
    }
    didSeed = true;
  }

  const existingUpdatedAt = await pepD1GetUpdatedAt(env);
  if (didSeed || !existingUpdatedAt) {
    return pepD1SetUpdatedAt(env, pepNowISO());
  }
  return existingUpdatedAt;
}

async function pepD1Bootstrap(env) {
  const updatedAt = await pepD1Seed(env);
  return {
    products: await pepD1ListProducts(env),
    sales: await pepD1ListSales(env),
    updatedAt: updatedAt || await pepD1GetUpdatedAt(env) || pepNowISO(),
    storage: 'd1'
  };
}

function buildPepDefaultKVProducts() {
  return PEP_DEFAULT_PRODUCTS.map((product, index) => ({
    id: index + 1,
    baseName: product.baseName,
    dosage: product.dosage,
    purchasePrice: Number(product.purchasePrice)
  }));
}

function buildPepDefaultKVSales(products) {
  let saleId = 1000;
  return PEP_DEFAULT_SALES.map((sale) => {
    const product = products.find((entry) => entry.baseName === sale.prodBase && entry.dosage === sale.dosage);
    return product ? buildPepSaleRecord(product, {
      quantity: sale.qty,
      multiplier: sale.mult,
      comment: sale.comment,
      date: sale.date
    }, saleId++) : null;
  }).filter(Boolean);
}

async function pepKVWriteAll(env, products, sales, updatedAt = pepNowISO()) {
  await kvPutJSON(env, PEP_PRODUCTS_KEY, products, null);
  await kvPutJSON(env, PEP_SALES_KEY, sales, null);
  await kvPutJSON(env, PEP_UPDATED_AT_KEY, { updatedAt }, null);
  return updatedAt;
}

async function pepKVBootstrap(env, forceReset = false) {
  let products = forceReset ? null : await kvGetJSON(env, PEP_PRODUCTS_KEY);
  let sales = forceReset ? null : await kvGetJSON(env, PEP_SALES_KEY);
  let updatedAt = forceReset ? null : (await kvGetJSON(env, PEP_UPDATED_AT_KEY))?.updatedAt;

  const shouldSeedProducts = !Array.isArray(products) || products.length === 0;
  const shouldSeedSales = !Array.isArray(sales) || sales.length === 0;
  if (shouldSeedProducts) {
    products = buildPepDefaultKVProducts();
  }
  if (shouldSeedSales) {
    sales = buildPepDefaultKVSales(products);
  }
  if (forceReset || shouldSeedProducts || shouldSeedSales || !updatedAt) {
    updatedAt = await pepKVWriteAll(env, products, sales, pepNowISO());
  }

  return { products, sales, updatedAt, storage: 'kv' };
}

async function getPepBootstrap(env) {
  const storageType = getPepStorageType(env);
  if (!storageType) {
    throw new Error(ERROR_MESSAGES.PEP_STORAGE_NOT_CONFIGURED);
  }
  return storageType === 'd1' ? pepD1Bootstrap(env) : pepKVBootstrap(env);
}

async function handlePepBootstrap(request, env) {
  try {
    return jsonResponse(await getPepBootstrap(env));
  } catch (error) {
    console.error('PEP bootstrap error:', error);
    return jsonResponse({ error: error.message || ERROR_MESSAGES.PEP_STORAGE_NOT_CONFIGURED }, 500);
  }
}

async function handlePepCreateProduct(request, env) {
  try {
    const { baseName, dosage, purchasePrice } = await request.json();
    if (!String(baseName || '').trim() || !String(dosage || '').trim() || !Number.isFinite(Number(purchasePrice))) {
      return jsonResponse({ error: ERROR_MESSAGES.MISSING_FIELDS }, 400);
    }

    const storageType = getPepStorageType(env);
    if (!storageType) {
      return jsonResponse({ error: ERROR_MESSAGES.PEP_STORAGE_NOT_CONFIGURED }, 500);
    }

    let product;
    let updatedAt;
    if (storageType === 'd1') {
      await pepD1Seed(env);
      const existing = await env.PEP_DB.prepare(`
        SELECT id FROM pep_products WHERE lower(base_name) = lower(?) AND lower(dosage) = lower(?)
      `).bind(String(baseName).trim(), String(dosage).trim()).first();
      if (existing) {
        return jsonResponse({ error: 'Този продукт вече съществува в каталога' }, 409);
      }
      product = await pepD1InsertProduct(env, { baseName, dosage, purchasePrice });
      updatedAt = await pepD1SetUpdatedAt(env);
    } else {
      const bootstrap = await pepKVBootstrap(env);
      const duplicate = bootstrap.products.some((entry) =>
        entry.baseName.toLowerCase() === String(baseName).trim().toLowerCase() &&
        entry.dosage.toLowerCase() === String(dosage).trim().toLowerCase()
      );
      if (duplicate) {
        return jsonResponse({ error: 'Този продукт вече съществува в каталога' }, 409);
      }
      const nextId = bootstrap.products.length ? Math.max(...bootstrap.products.map((entry) => Number(entry.id))) + 1 : 1;
      product = normalizePepProductRow({ id: nextId, baseName, dosage, purchasePrice });
      bootstrap.products.push(product);
      updatedAt = await pepKVWriteAll(env, bootstrap.products, bootstrap.sales, pepNowISO());
    }

    return jsonResponse({ success: true, product, updatedAt, storage: storageType });
  } catch (error) {
    console.error('PEP create product error:', error);
    return jsonResponse({ error: error.message || 'Неуспешно добавяне на продукт' }, 500);
  }
}

async function handlePepCreateSale(request, env) {
  try {
    const saleInput = await request.json();
    if (!saleInput?.productId || !saleInput?.quantity || !saleInput?.multiplier) {
      return jsonResponse({ error: ERROR_MESSAGES.MISSING_FIELDS }, 400);
    }

    const storageType = getPepStorageType(env);
    if (!storageType) {
      return jsonResponse({ error: ERROR_MESSAGES.PEP_STORAGE_NOT_CONFIGURED }, 500);
    }

    let sale;
    let updatedAt;
    if (storageType === 'd1') {
      await pepD1Seed(env);
      sale = await pepD1InsertSale(env, saleInput);
      updatedAt = await pepD1SetUpdatedAt(env);
    } else {
      const bootstrap = await pepKVBootstrap(env);
      const product = bootstrap.products.find((entry) => Number(entry.id) === Number(saleInput.productId));
      if (!product) {
        return jsonResponse({ error: 'Продуктът не е намерен' }, 404);
      }
      const nextId = bootstrap.sales.length ? Math.max(...bootstrap.sales.map((entry) => Number(entry.id))) + 1 : 1000;
      sale = buildPepSaleRecord(product, saleInput, nextId);
      bootstrap.sales.push(sale);
      updatedAt = await pepKVWriteAll(env, bootstrap.products, bootstrap.sales, pepNowISO());
    }

    return jsonResponse({ success: true, sale, updatedAt, storage: storageType });
  } catch (error) {
    console.error('PEP create sale error:', error);
    return jsonResponse({ error: error.message || 'Неуспешно добавяне на запис' }, 500);
  }
}

async function handlePepUpdateProduct(request, env) {
  try {
    const { productId, baseName, dosage, purchasePrice } = await request.json();
    if (!productId || !baseName || !dosage || purchasePrice === undefined || purchasePrice === null) {
      return jsonResponse({ error: ERROR_MESSAGES.MISSING_FIELDS }, 400);
    }

    const cleanBase = String(baseName).trim();
    const cleanDosage = String(dosage).trim();
    const cleanPrice = Number(purchasePrice);
    if (!cleanBase || !cleanDosage || !Number.isFinite(cleanPrice) || cleanPrice < 0) {
      return jsonResponse({ error: 'Попълни коректно името, дозировката и доставната цена.' }, 400);
    }

    const storageType = getPepStorageType(env);
    if (!storageType) {
      return jsonResponse({ error: ERROR_MESSAGES.PEP_STORAGE_NOT_CONFIGURED }, 500);
    }

    let product;
    let updatedAt;
    if (storageType === 'd1') {
      await pepD1Seed(env);
      product = await pepD1UpdateProduct(env, productId, {
        baseName: cleanBase,
        dosage: cleanDosage,
        purchasePrice: cleanPrice
      });
      updatedAt = await pepD1SetUpdatedAt(env);
    } else {
      const bootstrap = await pepKVBootstrap(env);
      const productIndex = bootstrap.products.findIndex((entry) => Number(entry.id) === Number(productId));
      if (productIndex === -1) {
        return jsonResponse({ error: ERROR_MESSAGES.NOT_FOUND }, 404);
      }

      const duplicate = bootstrap.products.some((entry, index) =>
        index !== productIndex &&
        entry.baseName.toLowerCase() === cleanBase.toLowerCase() &&
        entry.dosage.toLowerCase() === cleanDosage.toLowerCase()
      );
      if (duplicate) {
        return jsonResponse({ error: 'Този продукт вече съществува в каталога' }, 409);
      }

      product = normalizePepProductRow({
        id: productId,
        baseName: cleanBase,
        dosage: cleanDosage,
        purchasePrice: cleanPrice
      });
      bootstrap.products[productIndex] = product;
      updatedAt = await pepKVWriteAll(env, bootstrap.products, bootstrap.sales, pepNowISO());
    }

    return jsonResponse({ success: true, product, updatedAt, storage: storageType });
  } catch (error) {
    console.error('PEP update product error:', error);
    if (error.message === ERROR_MESSAGES.NOT_FOUND) {
      return jsonResponse({ error: ERROR_MESSAGES.NOT_FOUND }, 404);
    }
    if (error.message === 'Този продукт вече съществува в каталога') {
      return jsonResponse({ error: error.message }, 409);
    }
    return jsonResponse({ error: error.message || 'Неуспешна редакция на продукт' }, 500);
  }
}

async function handlePepDeleteProduct(request, env) {
  try {
    const { productId } = await request.json();
    if (!productId) {
      return jsonResponse({ error: ERROR_MESSAGES.MISSING_FIELDS }, 400);
    }

    const storageType = getPepStorageType(env);
    if (!storageType) {
      return jsonResponse({ error: ERROR_MESSAGES.PEP_STORAGE_NOT_CONFIGURED }, 500);
    }

    let updatedAt;
    if (storageType === 'd1') {
      await pepD1Seed(env);
      await pepD1DeleteProduct(env, productId);
      updatedAt = await pepD1SetUpdatedAt(env);
    } else {
      const bootstrap = await pepKVBootstrap(env);
      const nextProducts = bootstrap.products.filter((entry) => Number(entry.id) !== Number(productId));
      if (nextProducts.length === bootstrap.products.length) {
        return jsonResponse({ error: ERROR_MESSAGES.NOT_FOUND }, 404);
      }
      updatedAt = await pepKVWriteAll(env, nextProducts, bootstrap.sales, pepNowISO());
    }

    return jsonResponse({ success: true, updatedAt, storage: storageType });
  } catch (error) {
    console.error('PEP delete product error:', error);
    if (error.message === ERROR_MESSAGES.NOT_FOUND) {
      return jsonResponse({ error: ERROR_MESSAGES.NOT_FOUND }, 404);
    }
    return jsonResponse({ error: error.message || 'Неуспешно изтриване на продукт' }, 500);
  }
}

async function handlePepDeleteSale(request, env) {
  try {
    const { saleId } = await request.json();
    if (!saleId) {
      return jsonResponse({ error: ERROR_MESSAGES.MISSING_FIELDS }, 400);
    }

    const storageType = getPepStorageType(env);
    if (!storageType) {
      return jsonResponse({ error: ERROR_MESSAGES.PEP_STORAGE_NOT_CONFIGURED }, 500);
    }

    let updatedAt;
    if (storageType === 'd1') {
      await pepD1Seed(env);
      const existing = await env.PEP_DB.prepare(`SELECT id FROM pep_sales WHERE id = ?`).bind(Number(saleId)).first();
      if (!existing) {
        return jsonResponse({ error: ERROR_MESSAGES.NOT_FOUND }, 404);
      }
      await env.PEP_DB.prepare(`DELETE FROM pep_sales WHERE id = ?`).bind(Number(saleId)).run();
      updatedAt = await pepD1SetUpdatedAt(env);
    } else {
      const bootstrap = await pepKVBootstrap(env);
      const nextSales = bootstrap.sales.filter((entry) => Number(entry.id) !== Number(saleId));
      if (nextSales.length === bootstrap.sales.length) {
        return jsonResponse({ error: ERROR_MESSAGES.NOT_FOUND }, 404);
      }
      updatedAt = await pepKVWriteAll(env, bootstrap.products, nextSales, pepNowISO());
    }

    return jsonResponse({ success: true, updatedAt, storage: storageType });
  } catch (error) {
    console.error('PEP delete sale error:', error);
    return jsonResponse({ error: error.message || 'Неуспешно изтриване на запис' }, 500);
  }
}

async function handlePepResetDemo(request, env) {
  try {
    const storageType = getPepStorageType(env);
    if (!storageType) {
      return jsonResponse({ error: ERROR_MESSAGES.PEP_STORAGE_NOT_CONFIGURED }, 500);
    }

    if (storageType === 'd1') {
      await ensurePepD1Schema(env);
      await env.PEP_DB.exec(`
        DELETE FROM pep_sales;
        DELETE FROM pep_products;
      `);
      pepD1Initialized = false;
      await ensurePepD1Schema(env);
      return jsonResponse(await pepD1Bootstrap(env));
    }

    return jsonResponse(await pepKVBootstrap(env, true));
  } catch (error) {
    console.error('PEP reset demo error:', error);
    return jsonResponse({ error: error.message || 'Неуспешно възстановяване на демо данните' }, 500);
  }
}

async function handlePepPublishPortfolio(request, env) {
  try {
    const storageType = getPepStorageType(env);
    if (!storageType) {
      return jsonResponse({ error: ERROR_MESSAGES.PEP_STORAGE_NOT_CONFIGURED }, 500);
    }

    const { html, multiplier, publishedAt } = await request.json();
    if (!html || typeof html !== 'string' || html.length < 100) {
      return jsonResponse({ error: 'Невалидно HTML съдържание за портфолио.' }, 400);
    }
    if (html.length > 2_000_000) {
      return jsonResponse({ error: 'Портфолиото е твърде голямо за публикуване.' }, 400);
    }

    const portfolioData = {
      html,
      multiplier: Number(multiplier) || 2.5,
      publishedAt: publishedAt || pepNowISO(),
      url: 'https://biocode.website/pep-portfolio.html'
    };

    await kvPutJSON(env, PEP_PORTFOLIO_KEY, portfolioData, null);

    return jsonResponse({
      success: true,
      publishedAt: portfolioData.publishedAt,
      url: portfolioData.url
    });
  } catch (error) {
    console.error('PEP publish portfolio error:', error);
    return jsonResponse({ error: error.message || 'Неуспешно публикуване на портфолио.' }, 500);
  }
}

async function handlePepGetPortfolio(request, env) {
  try {
    const portfolio = await kvGetJSON(env, PEP_PORTFOLIO_KEY);
    if (!portfolio?.html) {
      return jsonResponse({ error: 'Портфолиото все още не е публикувано.' }, 404);
    }

    return jsonResponse({
      html: portfolio.html,
      publishedAt: portfolio.publishedAt,
      multiplier: portfolio.multiplier,
      url: portfolio.url
    }, 200, { cacheControl: 'public, max-age=300' });
  } catch (error) {
    console.error('PEP get portfolio error:', error);
    return jsonResponse({ error: error.message || 'Грешка при зареждане на портфолио.' }, 500);
  }
}

/**
 * Remove internal justification fields from plan before returning to client
 * These fields are only for the validator and should not be visible to the end user
 */
function removeInternalJustifications(plan) {
  if (!plan) {
    return plan;
  }
  
  // Create a deep copy to avoid modifying the original
  // Using JSON methods is acceptable here as the plan is already JSON-serializable
  const cleanPlan = JSON.parse(JSON.stringify(plan));
  
  // Remove internal justification fields that are only for validation
  if (cleanPlan.strategy) {
    delete cleanPlan.strategy.mealCountJustification;
    delete cleanPlan.strategy.afterDinnerMealJustification;
  }
  return cleanPlan;
}

/**
 * JSON response helper with CORS headers
 */
function jsonResponse(data, status = 200, options = {}) {
  const headers = { ...CORS_HEADERS };
  
  // Add cache-control header if specified
  // Examples:
  //   - 'no-cache' - don't cache (default for dynamic data)
  //   - 'public, max-age=300' - cache for 5 minutes
  //   - 'public, max-age=1800' - cache for 30 minutes
  if (options.cacheControl) {
    headers['Cache-Control'] = options.cacheControl;
  } else {
    // Default: no-cache for dynamic API responses
    headers['Cache-Control'] = 'no-cache, no-store, must-revalidate';
  }
  
  return new Response(JSON.stringify(data), {
    status,
    headers
  });
}

/**
 * Sanitize JSON string to fix common AI formatting issues
 * - Remove trailing commas before } or ]
 * - Fix missing commas between array/object elements
 * - Remove duplicate commas
 */
function sanitizeJSON(jsonStr) {
  let result = jsonStr;
  
  // 1. Remove trailing commas before } or ]
  result = result.replace(/,(\s*[}\]])/g, '$1');
  
  // 2. Remove duplicate commas (,,)
  result = result.replace(/,\s*,+/g, ',');
  
  // 3. Fix missing comma between consecutive objects in arrays
  // Pattern: }\s*{ -> },{
  result = result.replace(/}(\s*){/g, '},$1{');
  
  // 4. Fix missing comma between consecutive arrays
  // Pattern: ]\s*[ -> ],[
  result = result.replace(/](\s*)\[/g, '],$1[');
  
  // 5. Fix missing comma between object and array
  // Pattern: }\s*[ -> },[
  result = result.replace(/}(\s*)\[/g, '},$1[');
  
  // 6. Fix missing comma between array and object
  // Pattern: ]\s*{ -> ],{
  result = result.replace(/](\s*){/g, '],$1{');
  
  return result;
}

/**
 * Extract JSON object or array from response using balanced brace/bracket matching
 * This prevents greedy regex from capturing non-JSON text after the object/array
 */
function extractBalancedJSON(text) {
  // Look for either { or [ as the start of JSON
  let firstBrace = text.indexOf('{');
  let firstBracket = text.indexOf('[');
  
  // Determine which comes first (or if only one exists)
  let startIndex = -1;
  let startChar = null;
  
  if (firstBrace !== -1 && (firstBracket === -1 || firstBrace < firstBracket)) {
    startIndex = firstBrace;
    startChar = '{';
  } else if (firstBracket !== -1) {
    startIndex = firstBracket;
    startChar = '[';
  } else {
    return null; // No JSON structure found
  }
  
  let braceCount = 0;
  let bracketCount = 0;
  let inString = false;
  let escapeNext = false;
  
  for (let i = startIndex; i < text.length; i++) {
    const char = text[i];
    
    // Handle escape sequences
    if (escapeNext) {
      escapeNext = false;
      continue;
    }
    
    if (char === '\\') {
      escapeNext = true;
      continue;
    }
    
    // Track string boundaries to ignore braces/brackets in strings
    if (char === '"') {
      inString = !inString;
      continue;
    }
    
    // Only count braces/brackets outside of strings
    if (!inString) {
      if (char === '{') {
        braceCount++;
      } else if (char === '}') {
        braceCount--;
      } else if (char === '[') {
        bracketCount++;
      } else if (char === ']') {
        bracketCount--;
      }
      
      // When we close all braces/brackets, we have a complete JSON structure
      if (startChar === '{' && braceCount === 0) {
        return text.substring(startIndex, i + 1);
      } else if (startChar === '[' && bracketCount === 0) {
        return text.substring(startIndex, i + 1);
      }
    }
  }
  
  return null; // No balanced JSON found
}

/**
 * Parse AI response and extract JSON
 */
function parseAIResponse(response) {
  try {
    // Step 1: Try to extract JSON from markdown code blocks first
    const markdownFenceMatch = response.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
    if (markdownFenceMatch) {
      const jsonInBlock = extractBalancedJSON(markdownFenceMatch[1]);
      if (jsonInBlock) {
        try {
          const cleaned = sanitizeJSON(jsonInBlock);
          return JSON.parse(cleaned);
        } catch (e) {
          console.warn('Failed to parse JSON from markdown block, trying other methods:', e.message);
        }
      }
    }
    
    // Step 2: Try to find JSON using balanced brace matching (non-greedy)
    const jsonObject = extractBalancedJSON(response);
    if (jsonObject) {
      try {
        const cleaned = sanitizeJSON(jsonObject);
        return JSON.parse(cleaned);
      } catch (e) {
        console.warn('Failed to parse extracted JSON object, trying fallback:', e.message);
      }
    }
    
    // Step 3: Fallback to greedy match but with sanitization
    const jsonMatch = response.match(/[\[{][\s\S]*[}\]]/);
    if (jsonMatch) {
      try {
        const cleaned = sanitizeJSON(jsonMatch[0]);
        return JSON.parse(cleaned);
      } catch (e) {
        console.error('All JSON parsing attempts failed:', e.message);
        
        // Extract position from error message if available
        const posMatch = e.message.match(/position (\d+)/);
        if (posMatch) {
          const errorPos = parseInt(posMatch[1]);
          const contextStart = Math.max(0, errorPos - 100);
          const contextEnd = Math.min(jsonMatch[0].length, errorPos + 100);
          console.error('Context around error position:', jsonMatch[0].substring(contextStart, contextEnd));
        }
        
        console.error('Response excerpt (first 500 chars):', response.substring(0, 500));
        console.error('Response excerpt (last 500 chars):', response.substring(Math.max(0, response.length - 500)));
        
        // Return a user-friendly error without exposing the raw response
        return { error: `All JSON parsing attempts failed: ${e.message}` };
      }
    }
    
    // If no JSON found, return the response as-is wrapped in a structure
    console.error('No JSON structure found in AI response');
    console.error('Response excerpt (first 1000 chars):', response.substring(0, 1000));
    return { error: 'Could not parse AI response - no JSON found' };
  } catch (error) {
    console.error('Error parsing AI response:', error);
    console.error('Response length:', response?.length || 0);
    return { error: `Failed to parse response: ${error.message}` };
  }
}

// Enhancement #3: Estimate tokens for a message
// Note: This is a rough approximation (~4 chars per token for mixed content).
// Actual GPT tokenization varies by language and content. This is sufficient
// for conversation history management where approximate limits are acceptable.
/**
 * Wrap prompt with strict JSON-only enforcement prefix
 * This reduces unnecessary AI explanation text and output tokens
 */
function enforceJSONOnlyPrompt(prompt) {
  const jsonPrefix = `CRITICAL INSTRUCTION: You MUST respond with ONLY a valid JSON object. 
Do not include any explanatory text, markdown formatting, or anything outside the JSON structure.
Your response must start with { or [ and end with } or ].
NO text before the JSON. NO text after the JSON. ONLY JSON.

`;
  return jsonPrefix + prompt;
}

/**
 * Generate a unique session or log ID
 * @param {string} prefix - Prefix for the ID (e.g., 'session', 'regen', 'ai_log')
 * @returns {string} Unique ID with timestamp and random component
 */
function generateUniqueId(prefix = 'id') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${Date.now()}_${crypto.randomUUID().substring(0, 8)}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).substring(2, 10)}`;
}

/**
 * Generate user ID from user data
 */
function generateUserId(data) {
  const str = `${data.name}_${data.age}_${data.email || Date.now()}`;
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/[^a-zA-Z0-9]/g, '').substring(0, 32);
}

/** includeDessert follows sweet craving + clinical blocks (AI flag cannot override). */
function normalizeStrategyDessertFlag(strategy, userData) {
  if (!strategy) return;
  if (!userHasSweetsCraving(userData?.foodCravings)) {
    strategy.includeDessert = false;
    return;
  }
  const conditions = userData?.medicalConditions;
  const blocked = Array.isArray(conditions) && conditions.some(c => {
    const s = String(c);
    return s.includes('Диабет') || s.includes('Инсулинова резистентност');
  });
  strategy.includeDessert = !blocked;
}

/** Normalize profile metrics onto the top-level data object (answers nest, "120 кг" strings). */
function ensureProfileMetricsOnData(data) {
  if (!data || typeof data !== 'object') return data;
  const answers = data.answers;
  if (answers && typeof answers === 'object') {
    for (const key of ['weight', 'height', 'age', 'gender', 'goal', 'name', 'email']) {
      if ((data[key] == null || data[key] === '') && answers[key] != null && answers[key] !== '') {
        data[key] = answers[key];
      }
    }
  }
  for (const key of ['weight', 'height', 'age']) {
    if (data[key] == null || data[key] === '') continue;
    const parsed = parseFloat(String(data[key]).replace(',', '.').match(/[\d.]+/)?.[0] || '');
    if (!Number.isNaN(parsed) && parsed > 0) data[key] = String(parsed);
  }
  return data;
}

function parseProfileWeightKg(data) {
  ensureProfileMetricsOnData(data);
  const w = parseFloat(data?.weight);
  return !Number.isNaN(w) && w > 0 ? w : 0;
}

function computeBackendEnergyInputs(data) {
  ensureProfileMetricsOnData(data);
  const bmr = calculateBMR(data);
  const { tdee, activityData } = calculateActivityTDEE(bmr, data);
  const deficitData = calculateSafeDeficit(tdee, data);
  const macros = calculateMacronutrientRatios(data, activityData.combinedScore, tdee);
  return { activityData, bmr, tdee, deficitData, macros };
}

/**
 * Recompute Step 1 energy numbers from the current profile without discarding AI narrative.
 * Returns how much intake moved — callers use this to decide whether Step 2 must rebuild.
 */
function refreshAnalysisEnergyFromProfile(env, data, analysis) {
  if (!analysis) return { bmr: 0, tdee: 0, previousIntake: 0, intake: 0, intakeDrift: 0 };
  const previousIntake = parseFinalCalories(analysis.Final_Calories);
  const { activityData, bmr, tdee, deficitData, macros } = computeBackendEnergyInputs(data);

  const minFatG = Math.round(parseProfileWeightKg(data) * MIN_FAT_GRAMS_PER_KG) || Math.round(70 * MIN_FAT_GRAMS_PER_KG);
  const contract = buildEnergyContract({
    bmr,
    tdee,
    deficitData,
    macros,
    activityData,
    goal: data.goal,
    minFatG,
  });
  applyDeterministicEnergyContract(analysis, contract);
  applyBoundedMetabolicReview(analysis, { userData: data, minFatG });
  // Посоката, с която е сметнат приемът — седмичният преглед разпознава по нея смяната на фазата.
  if (deficitData?.direction) analysis._goalDirection = deficitData.direction;
  // Разходът е сметнат предпазливо (непотвърдена активност) — клиентът вижда защо и как да го промени.
  if (activityData?.note) analysis._activityNote = activityData.note;
  else delete analysis._activityNote;
  // Обсъждането на целта (алгоритъм + AI) — за специалиста и админ панела.
  const gc = data?._goalCouncil;
  if (gc?.verdict) analysis._goalCouncil = { verdict: gc.verdict, algorithm: gc.algorithm, concerns: gc.concerns || [], at: gc.at };

  enforceCalorieGuardrails(analysis, data, tdee);
  syncForecastToEnergy(analysis, data);
  const intake = parseFinalCalories(analysis.Final_Calories);
  const intakeDrift = previousIntake > 0 && intake > 0
    ? Math.abs(intake - previousIntake) / previousIntake
    : (previousIntake !== intake ? 1 : 0);
  return { bmr, tdee, activityData, previousIntake, intake, intakeDrift };
}

/**
 * Свободните текстове от AI към клиента минават през пазача (text-guard):
 * изреченията с проблем отпадат — вкл. трето лице („клиентът“, „да се следи“).
 */
function guardFields(obj, keys, lang) {
  if (!obj || typeof obj !== 'object') return;
  for (const k of keys) {
    if (typeof obj[k] !== 'string' || !obj[k].trim()) continue;
    const g = guardClientText(obj[k], { fallback: '', lang });
    if (g.removed.length) console.warn(`[guard] ${k}: махнати изречения:`, g.removed.join(', '));
    obj[k] = g.text;
  }
}

/** Default off — set ANALYSIS_AI_NARRATIVE=1 to let AI re-tell the analysis texts. */
function analysisNarrativeEnabled(env = {}) {
  const v = env?.ANALYSIS_AI_NARRATIVE;
  return v === '1' || v === 'true' || v === true;
}

/**
 * Step 1 — анализът се изгражда по правила от кода на профила; енергията е
 * договорът на бекенда. AI (по желание) само преразказва текстовете и никога
 * не спира плана: при грешка остава детерминистичният анализ.
 */
async function runStep1Analysis(env, data, sessionId, stepLabel, errorPreventionComment = null, tokens = null) {
  const analysis = buildDeterministicAnalysis(data);
  if (analysisNarrativeEnabled(env)) {
    try {
      const prompt = await generateAnalysisPrompt(data, env, errorPreventionComment);
      const response = await callAIModel(env, prompt, 4000, stepLabel, sessionId, data, null);
      if (tokens) {
        tokens.input += estimateTokenCount(prompt);
        tokens.output += estimateTokenCount(response);
        tokens.total = tokens.input + tokens.output;
      }
      mergeAnalysisNarrative(analysis, parseAIResponse(response));
    } catch (narrativeErr) {
      console.warn(`${stepLabel}: AI текстът е пропуснат — ${narrativeErr.message}`);
    }
  }
  finalizeStep1Analysis(env, data, analysis);
  return analysis;
}

/** Step 1 post-process: narrative normalize + deterministic energy overlay + guardrails. */
function finalizeStep1Analysis(env, data, analysis) {
  normalizeAnalysisOutput(analysis, data);
  return refreshAnalysisEnergyFromProfile(env, data, analysis);
}

function stripDessertsWhenDisabled(weekPlan, strategy) {
  if (!weekPlan || strategy?.includeDessert !== false) return;
  for (const day of Object.values(weekPlan)) {
    if (!day?.meals) continue;
    for (const meal of day.meals) {
      if (meal.dessert) delete meal.dessert;
    }
  }
}

/** When Step 2 is deterministic, engine-owned lists win over Step 4 AI generic copy. */
function overlayDeterministicPresentation(mealPlan, strategy) {
  if (!strategy?._deterministicCore || !mealPlan) return mealPlan;
  const loves = strategy.foodsToInclude || strategy.preferredFoodCategories || [];
  const blocked = strategy.foodsToAvoid || strategy.avoidFoodCategories || [];
  if (loves.length) mealPlan.recommendations = [...loves];
  if (blocked.length) {
    mealPlan.forbidden = blocked.map((t) => {
      const s = String(t);
      return s.startsWith('Без ') ? s : `Без ${s}`;
    });
  }
  if (strategy.psychologicalSupport?.length) {
    mealPlan.psychology = [...strategy.psychologicalSupport];
  }
  if (strategy.hydrationStrategy) mealPlan.waterIntake = strategy.hydrationStrategy;
  if (strategy.foodGuide) mealPlan.foodGuide = strategy.foodGuide;
  return mealPlan;
}


/**
 * Check whether AI logging is currently enabled.
 * Reads the 'ai_logging_enabled' KV key (default: true when not set).
 * Result is cached in module scope for LOGGING_STATUS_CACHE_TTL ms to avoid
 * a KV read on every single AI call.
 */
async function isAILoggingEnabled(env) {
  const now = Date.now();
  if (loggingStatusCache !== null && (now - loggingStatusCacheTime) < LOGGING_STATUS_CACHE_TTL) {
    return loggingStatusCache;
  }

  let enabled = true; // default: logging is enabled
  if (env && env.page_content) {
    try {
      const val = await env.page_content.get('ai_logging_enabled');
      if (val !== null) {
        enabled = val !== 'false' && val !== '0';
      }
    } catch (e) {
      // Fail open: if KV read fails, keep logging enabled; log warning for troubleshooting
      console.warn('[isAILoggingEnabled] KV read failed, defaulting to enabled:', e && e.message);
    }
  }

  loggingStatusCache = enabled;
  loggingStatusCacheTime = now;
  return enabled;
}

/**
 * Call AI model with load monitoring
 * Goal: Monitor request sizes to ensure no single request is overloaded
 * Architecture: System already uses multi-step approach (Analysis → Strategy → Meal Plan Chunks)
 */
async function callAIModel(env, prompt, maxTokens = null, stepName = 'unknown', sessionId = null, userData = null, calculatedData = null, skipJSONEnforcement = false) {
  // Apply strict JSON-only enforcement to reduce unnecessary output
  // Skip enforcement for chat requests where plain text responses are expected
  // Езикът на клиента (userData.lang от i18n.js): всичко, което вижда, на неговия език. Български — без указание.
  const enforcedPrompt = (skipJSONEnforcement ? prompt : enforceJSONOnlyPrompt(prompt)) + languageDirective(userData?.lang);
  
  // Improved token estimation for Cyrillic text
  const estimatedInputTokens = estimateTokenCount(enforcedPrompt);
  
  // Alert if prompt is very large - may indicate issue
  if (estimatedInputTokens > 12000) {
    console.error(`🚨 Very large input prompt: ~${estimatedInputTokens} tokens. Review the calling function to ensure this is intentional.`);
  }
  
  // Get admin config with caching (reduces KV reads from 2 to 0 when cached)
  const config = await getAdminConfig(env);

  // Задачата определя дължината (виж AI_TASKS); таванът от админа за стъпката печели.
  const task = aiTaskOf(stepName);
  if (task?.maxTokens) maxTokens = task.maxTokens;
  // Per-step admin limit — never cap below an explicit caller budget (week-at-once Step 3 needs 16k)
  const stepKey = getStepKey(stepName);
  if (stepKey && config.stepTokenLimits?.[stepKey]) {
    const adminLimit = config.stepTokenLimits[stepKey];
    maxTokens = maxTokens != null ? Math.max(maxTokens, adminLimit) : adminLimit;
  }

  // Chat steps use chat-specific model settings when configured; otherwise fall back to plan settings.
  const isChatStep = stepKey === 'chat';
  // Текстовете на плана (числата и храните са от алгоритъма) — на модела за плана: по подразбиране DeepSeek Flash
  // с мислене high, щом има ключ (AA: 29 при high ≈ Gemini Flash, 3–6× по-евтин; работи върху готови данни).
  const isPlanTextTask = PLAN_TEXT_TASKS.has(String(stepName || '')) && !!config.planProvider;
  // Текст към клиента на български: ако общият доставчик е DeepSeek — Gemini (виж CLIENT_TEXT_TASKS).
  const isClientText = CLIENT_TEXT_TASKS.has(String(stepName || ''));
  const clientTextToGemini = isClientText && config.provider === 'deepseek' && !!env.GEMINI_API_KEY;
  const preferredProvider = isPlanTextTask ? config.planProvider
    : clientTextToGemini ? 'google'
    : (isChatStep && config.chatProvider) ? config.chatProvider : config.provider;
  const modelName = isPlanTextTask ? (config.planModelName || config.modelName)
    : clientTextToGemini ? DEFAULT_GEMINI_PLAN_MODEL
    : (isChatStep && config.chatModelName) ? config.chatModelName : config.modelName;

  const isPlanStep = stepKey && ['step1', 'step2', 'step3', 'step4', 'step6'].includes(stepKey);

  // Thinking was hard-disabled on every plan step because reasoning tokens count
  // against maxOutputTokens and were exhausting it. The budget is now added on
  // top of the caller's token budget (see callGemini), so reasoning can be
  // allowed where it helps without ever starving the answer.
  // Step 3 stays at 0: it transcribes an already-decided composition to JSON.
  const planThinkingBudget = stepKey === 'step3'
    ? 0
    : (config.planThinkingBudget !== undefined
      ? config.planThinkingBudget
      : PLAN_STEP_DEFAULT_THINKING_BUDGET);
  const adminThinkingBudget = isPlanStep ? planThinkingBudget
    : isChatStep ? (config.chatThinkingBudget !== undefined ? config.chatThinkingBudget : config.thinkingBudget)
    : config.thinkingBudget;
  // Бюджет от админа печели; иначе нивото на задачата.
  const effectiveThinkingBudget = isPlanTextTask && config.planProvider === 'deepseek' ? 'high'
    : adminThinkingBudget !== undefined ? adminThinkingBudget : task?.thinking;
  // Кратките служебни задачи — на евтиния модел (само Gemini; изричен модел за чата печели).
  const geminiModel = task?.tier === 'lite' && config.liteModelName && !(isChatStep && config.chatModelName) && !isClientText
    ? config.liteModelName
    : modelName;

  const cfgTemp = isChatStep
    ? (config.chatTemperature !== undefined ? config.chatTemperature : config.temperature)
    : config.temperature;
  const cfgTopP = isChatStep
    ? (config.chatTopP !== undefined ? config.chatTopP : config.topP)
    : config.topP;
  const cfgTopK = isChatStep
    ? (config.chatTopK !== undefined ? config.chatTopK : config.topK)
    : config.topK;

  // Plan steps: lower temperature/topP defaults for deterministic JSON (admin KV overrides).
  const PLAN_STEP_DEFAULT_TEMPERATURE = 0.2;
  const PLAN_STEP_DEFAULT_TOP_P = 0.85;
  // EmoEat: топъл, но не разпилян текст — умерена температура, ако админът не е задал.
  const EMOEAT_DEFAULT_TEMPERATURE = 0.5;
  const effectiveTemp = isPlanStep
    ? (cfgTemp !== undefined ? cfgTemp : PLAN_STEP_DEFAULT_TEMPERATURE)
    : stepName === 'emoeat_analysis'
      ? (cfgTemp !== undefined ? cfgTemp : EMOEAT_DEFAULT_TEMPERATURE)
      : cfgTemp;
  const effectiveTopP = isPlanStep
    ? (cfgTopP !== undefined ? cfgTopP : PLAN_STEP_DEFAULT_TOP_P)
    : cfgTopP;

  // Gemini 3: Google препоръчва температура 1.0 (по-ниската води до зацикляне) —
  // подразбиращите се стойности от кода не се пращат, само изрично зададените от админа.
  const geminiTemp = isGemini3Plus(geminiModel) ? cfgTemp : effectiveTemp;
  const geminiTopP = isGemini3Plus(geminiModel) ? cfgTopP : effectiveTopP;
  const callGeminiForTask = async () => {
    const run = (model) => callGemini(
      env, enforcedPrompt, model, maxTokens, !skipJSONEnforcement,
      effectiveThinkingBudget, geminiTemp, geminiTopP, cfgTopK,
      planResponseSchema, planSystemInstruction
    );
    if (geminiModel === modelName) return run(modelName);
    // Евтиният модел е DeepSeek (liteModelName = deepseek-flash): по EuroEval за български е над Flash-Lite
    // (1.44 срещу 1.75; по-малкото е по-добро) и изходът му е ~2× по-евтин. Без ключ или при отказ — основният Gemini.
    if (isDeepSeekModel(geminiModel)) {
      if (!env.DEEPSEEK_API_KEY) return run(modelName);
      try {
        requestData.modelName = resolveDeepSeekModel(geminiModel);
        return await callDeepSeek(
          env, enforcedPrompt, geminiModel, maxTokens, !skipJSONEnforcement,
          effectiveThinkingBudget, effectiveTemp, effectiveTopP, planSystemInstruction
        );
      } catch (err) {
        console.warn(`[AI] ${stepName}: DeepSeek failed (${err.message}) — falling back to ${modelName}`);
        requestData.modelName = modelName;
        return run(modelName);
      }
    }
    try {
      return await run(geminiModel);
    } catch (err) {
      // Евтиният модел е недостъпен (сменено име, регион) — задачата не пада.
      console.warn(`[AI] ${stepName}: ${geminiModel} failed (${err.message}) — falling back to ${modelName}`);
      return run(modelName);
    }
  };

  const planResponseSchema = !skipJSONEnforcement ? getPlanStepResponseSchema(stepName) : null;
  const planSystemInstruction = isPlanStep
    ? getPlanSystemInstruction(stepKey)
    : (stepName === 'emoeat_analysis' ? getPlanSystemInstruction('emoeat') : null);

  // Build request data object in memory (not written to cache here; combined with
  // the response in logAIResponse to reduce Cache API subrequests per call from 4 to 1).
  const requestData = {
    prompt: enforcedPrompt,
    estimatedInputTokens: estimatedInputTokens,
    maxTokens: maxTokens,
    provider: preferredProvider,
    modelName: preferredProvider === 'google' ? geminiModel : modelName,
    thinking: effectiveThinkingBudget ?? null,
    sessionId: sessionId,
    userData: userData,
    calculatedData: calculatedData,
    timestamp: new Date().toISOString()
  };

  // Log AI request only when logging is enabled (saves Cache API subrequests when disabled)
  // Чатът не се записва в KV лога: всяко съобщение струваше 2 KV записа, а
  // безплатният лимит е 1000 на ден. Генерирането на план се логва както досега.
  const loggingEnabled = await isAILoggingEnabled(env) && !/^chat/.test(String(stepName || ''));
  const logId = loggingEnabled ? await logAIRequest(env, stepName, requestData) : null;

  const startTime = Date.now();
  let response;
  let success = false;
  let error = null;

  try {
    // If mock is selected, return mock response
    if (preferredProvider === 'mock') {
      console.warn('Mock mode selected. Returning mock response.');
      response = generateMockResponse(enforcedPrompt);
      success = true;
    } else if (preferredProvider === 'openai' && env.OPENAI_API_KEY) {
      // Try preferred provider first
      response = await callOpenAI(env, enforcedPrompt, modelName, maxTokens, !skipJSONEnforcement, effectiveTemp, effectiveTopP);
      success = true;
    } else if (preferredProvider === 'anthropic' && env.ANTHROPIC_API_KEY) {
      response = await callClaude(env, enforcedPrompt, modelName, maxTokens, !skipJSONEnforcement, effectiveTemp, effectiveTopP, cfgTopK);
      success = true;
    } else if (preferredProvider === 'google' && env.GEMINI_API_KEY) {
      response = await callGeminiForTask();
      success = true;
    } else if (preferredProvider === 'deepseek' && env.DEEPSEEK_API_KEY) {
      // Кратките служебни задачи — на deepseek-flash и когато основният е v4-pro.
      const dsModel = task?.tier === 'lite' ? 'deepseek-flash' : resolveDeepSeekModel(modelName);
      requestData.modelName = dsModel;
      try {
        response = await callDeepSeek(
          env, enforcedPrompt, dsModel, maxTokens, !skipJSONEnforcement,
          effectiveThinkingBudget, effectiveTemp, effectiveTopP, planSystemInstruction
        );
      } catch (err) {
        // DeepSeek недостъпен (претоварване, лимит) — задачата не пада: поема Gemini.
        if (!env.GEMINI_API_KEY) throw err;
        console.warn(`[AI] ${stepName}: DeepSeek failed (${err.message}) — falling back to Gemini`);
        requestData.modelName = DEFAULT_GEMINI_PLAN_MODEL;
        response = await callGemini(
          env, enforcedPrompt, DEFAULT_GEMINI_PLAN_MODEL, maxTokens, !skipJSONEnforcement,
          effectiveThinkingBudget, undefined, undefined, undefined,
          planResponseSchema, planSystemInstruction
        );
      }
      success = true;
    } else {
      // Fallback hierarchy if preferred not available
      if (env.OPENAI_API_KEY) {
        console.warn('Preferred provider not available. Falling back to OpenAI.');
        response = await callOpenAI(env, enforcedPrompt, modelName, maxTokens, !skipJSONEnforcement, effectiveTemp, effectiveTopP);
        success = true;
      } else if (env.ANTHROPIC_API_KEY) {
        console.warn('Preferred provider not available. Falling back to Anthropic.');
        response = await callClaude(env, enforcedPrompt, modelName, maxTokens, !skipJSONEnforcement, effectiveTemp, effectiveTopP, cfgTopK);
        success = true;
      } else if (env.GEMINI_API_KEY) {
        console.warn('Preferred provider not available. Falling back to Google Gemini.');
        response = await callGemini(
          env, enforcedPrompt, isDeepSeekModel(modelName) ? DEFAULT_GEMINI_PLAN_MODEL : modelName, maxTokens, !skipJSONEnforcement,
          effectiveThinkingBudget, effectiveTemp, effectiveTopP, cfgTopK,
          planResponseSchema, planSystemInstruction
        );
        success = true;
      } else {
        throw new Error('No AI provider configured. Please configure at least one provider.');
      }
    }
  } catch (err) {
    console.error('Error calling AI model:', err);
    error = err.message || 'Unknown error';
    throw err;
  } finally {
    if (loggingEnabled) {
      // Log AI response combined with request data (single cache.put instead of two)
      await logAIResponse(env, logId, stepName, {
        response: response,
        success: success,
        error: error,
        duration: Date.now() - startTime
      }, requestData);

      // For auto-sessions (no explicit sessionId provided), finalize the combined
      // index immediately after this single call. Named sessions (plan generation)
      // are finalized in bulk by generatePlanMultiStep / regenerateFromStep to
      // keep Cache API subrequests to 2 per session rather than 2 per call.
      if (!sessionId && requestData._effectiveSessionId) {
        await finalizeAISessionLogs(env, requestData._effectiveSessionId);
      }
    }
  }

  return response;
}

/**
 * Generate chat prompt with Smart Context (SCC v1) — NPCF sections, not raw JSON.
 */
const MODIFICATION_CODES_TEXT = [
  ...Object.entries(PLAN_MODIFICATION_CODES).map(([code, label]) => `   - "${code}" — ${label}`),
  '   - "exclude_food:име_на_храна" — премахване на конкретна храна',
].join('\n');

async function generateChatPrompt(env, userMessage, contextText, userData, conversationHistory, mode = 'consultation', userPlan = null) {
  const name = userData?.name || 'клиента';
  const baseContext = `Ти си личен диетолог, психолог и здравен асистент за ${name}.

КОНТЕКСТ (NPCF — използвай САМО релевантните секции за въпроса):
${contextText}

${conversationHistory.length > 0 ? `ИСТОРИЯ НА РАЗГОВОРА:\n${conversationHistory.map(h => `${h.role}: ${h.content}`).join('\n')}` : ''}
`;

  const chatPrompts = await getChatPrompts(env);
  const commStyle = userPlan?.communicationStyle || userPlan?.strategy?.communicationStyle;
  const commGuidelines = String(commStyle?.chatGuidelines || '');

  let modeInstructions = '';
  if (mode === 'consultation') {
    modeInstructions = (chatPrompts.consultation || '').replace(/{communicationStyle}/g, commGuidelines);
  } else if (mode === 'modification') {
    modeInstructions = (chatPrompts.modification || '')
      .replace(/{modificationCodes}/g, MODIFICATION_CODES_TEXT)
      .replace(/{goal}/g, userData?.goal || 'твоята цел')
      .replace(/{communicationStyle}/g, commGuidelines);
  }

  const fullPrompt = `${baseContext}
${modeInstructions}

ВЪПРОС: ${userMessage}

АСИСТЕНТ (отговори КРАТКО, стриктно по данните в контекста — не измисляй грамажи/калории):`;

  return fullPrompt;
}


/**
 * Normalize a blacklist entry to object format.
 * Handles backward-compat with old string[] KV data.
 */
function normalizeBlacklistEntry(entry) {
  return typeof entry === 'string' ? { item: entry, mode: 'ban' } : entry;
}

/**
 * Helper function to fetch and build dynamic whitelist/blacklist sections for prompts
 */
async function getDynamicFoodListsSections(env) {
  // Check cache first
  const now = Date.now();
  if (foodListsCache && (now - foodListsCacheTime) < FOOD_LISTS_CACHE_TTL) {
    return foodListsCache;
  }
  let dynamicWhitelist = [];
  let dynamicBlacklist = [];
  let dynamicMainlist = [];
  let mainlistEnabled = true; // default: enabled
  
  try {
    if (env && env.page_content) {
      const whitelistData = await env.page_content.get('food_whitelist');
      if (whitelistData) {
        dynamicWhitelist = JSON.parse(whitelistData);
      }
      
      const blacklistData = await env.page_content.get('food_blacklist');
      if (blacklistData) {
        dynamicBlacklist = JSON.parse(blacklistData);
      }

      const mainlistData = await env.page_content.get('food_mainlist');
      if (mainlistData) {
        dynamicMainlist = JSON.parse(mainlistData);
      }

      const mainlistEnabledData = await env.page_content.get('food_mainlist_enabled');
      if (mainlistEnabledData !== null) {
        mainlistEnabled = mainlistEnabledData !== 'false';
      }
    }
  } catch (error) {
    console.error('Error loading whitelist/blacklist/mainlist from KV:', error);
  }

  // Deactivate mainlist if explicitly disabled
  if (!mainlistEnabled) {
    dynamicMainlist = [];
  }
  
  // Normalize blacklist entries: backward-compat with old string[] format
  const normalizedBlacklist = dynamicBlacklist.map(normalizeBlacklistEntry);

  // Build substitutions array for validatePlan auto-corrector.
  // Sort by detect length descending so longer/more-specific phrases match first
  // (e.g. "гръцко кисело мляко" before "кисело мляко").
  const dynamicSubstitutions = normalizedBlacklist
    .filter(e => e.mode === 'substitute' && e.substitute)
    .map(e => ({ detect: e.item, replace: e.substitute }))
    .sort((a, b) => b.detect.length - a.detect.length);

  // Build mainlist section — strict enforcement: AI MUST use only these foods
  let dynamicMainlistSection = '';
  if (dynamicMainlist.length > 0) {
    // Keep the joined list compact; truncate if it would be excessively long
    const joined = dynamicMainlist.join(', ');
    const MAX_MAINLIST_CHARS = 1500;
    const displayList = joined.length > MAX_MAINLIST_CHARS
      ? joined.slice(0, MAX_MAINLIST_CHARS) + '… [списъкът е съкратен]'
      : joined;
    dynamicMainlistSection = `\nОСНОВЕН СПИСЪК ХРАНИ (ЗАДЪЛЖИТЕЛНО): Използвай САМО тези продукти: ${displayList}. Изключение: единствено при категорична медицинска противопоказност (алергия, заболяване) на конкретния потребител.`;
  }

  // Build dynamic whitelist section — suppressed when mainlist is active (mainlist takes exclusive priority).
  // Note: checking dynamicMainlist.length === 0 is sufficient because a disabled mainlist is already
  // cleared to [] at the 'Deactivate mainlist if explicitly disabled' block above.
  let dynamicWhitelistSection = '';
  if (dynamicWhitelist.length > 0 && dynamicMainlist.length === 0) {
    dynamicWhitelistSection = `\n\nАДМИН WHITELIST (ПРИОРИТЕТНИ ХРАНИ ОТ АДМИН ПАНЕЛ):\n- ${dynamicWhitelist.join('\n- ')}\nТези храни са допълнително одобрени и трябва да се предпочитат при възможност.`;
  }
  
  // Build dynamic blacklist section - differentiate bans from substitutes
  let dynamicBlacklistSection = '';
  if (normalizedBlacklist.length > 0) {
    const banLines = normalizedBlacklist
      .filter(e => e.mode !== 'substitute')
      .map(e => `${e.item} (ЗАБРАНЕНО)`);
    const subLines = normalizedBlacklist
      .filter(e => e.mode === 'substitute' && e.substitute)
      .map(e => `${e.item} → замести с „${e.substitute}"`);
    const allLines = [...banLines, ...subLines];
    if (allLines.length > 0) {
      dynamicBlacklistSection = `\n\nАДМИН BLACKLIST (ОТ АДМИН ПАНЕЛ):\n- ${allLines.join('\n- ')}\nЗабранените храни НЕ трябва да се използват. Храните за заместване ТРЯБВА да се заменят с посочения алтернативен вариант.`;
    }
  }
  
  // Cache the result
  const result = { dynamicWhitelistSection, dynamicBlacklistSection, dynamicMainlistSection, dynamicSubstitutions };
  foodListsCache = result;
  foodListsCacheTime = now;
  
  return result;
}

/**
 * Invalidate food lists cache
 * Should be called after updating whitelist or blacklist
 */
function invalidateFoodListsCache() {
  foodListsCache = null;
  foodListsCacheTime = 0;
}

/**
 * Get goal-based hacks from KV storage or use defaults
 * @param {object} env - Worker environment with KV binding
 * @param {string} goal - User's goal (e.g., 'Отслабване', 'Покачване на мускулна маса')
 * @returns {Promise<string[]>} Array of hack tips for the goal
 */
async function getGoalHacks(env, goal) {
  try {
    if (env && env.page_content) {
      const hacksData = await env.page_content.get('goal_hacks');
      if (hacksData) {
        const allHacks = JSON.parse(hacksData);
        if (allHacks[goal] && Array.isArray(allHacks[goal]) && allHacks[goal].length > 0) {
          return allHacks[goal];
        }
      }
    }
  } catch (error) {
    console.error('Error fetching goal hacks from KV:', error);
  }
  
  // Return default hacks for the goal, or generic hacks if goal not found
  return DEFAULT_GOAL_HACKS[goal] || DEFAULT_GOAL_HACKS['Друго'] || [];
}

/**
 * Get all goal hacks from KV storage (for admin panel)
 * @param {object} env - Worker environment with KV binding
 * @returns {Promise<object>} Object with all goal hacks
 */
async function getAllGoalHacks(env) {
  try {
    if (env && env.page_content) {
      const hacksData = await env.page_content.get('goal_hacks');
      if (hacksData) {
        return JSON.parse(hacksData);
      }
    }
  } catch (error) {
    console.error('Error fetching all goal hacks from KV:', error);
  }
  
  // Return default hacks
  return DEFAULT_GOAL_HACKS;
}

/**
 * Save goal hacks to KV storage (from admin panel)
 * @param {object} env - Worker environment with KV binding
 * @param {object} hacks - Object with all goal hacks
 */
async function saveGoalHacks(env, hacks) {
  if (!env || !env.page_content) {
    throw new Error('KV storage not available');
  }
  await env.page_content.put('goal_hacks', JSON.stringify(hacks));
}

/**
 * Invalidate custom prompts cache
 * @param {string|null} key - Specific prompt key to invalidate, or null to clear all
 */
function invalidateCustomPromptsCache(key = null) {
  if (key) {
    delete customPromptsCache[key];
    delete customPromptsCacheTime[key];
  } else {
    customPromptsCache = {};
    customPromptsCacheTime = {};
  }
}


/**
 * Generate nutrition plan from questionnaire data using multi-step approach
 */
/**
 * Държавата на клиента (Cloudflare: request.cf.country) — само за сезона по
 * полукълбото и кухнята на менюто (nutrition-engine/region.js). Код от 2 букви.
 */
function withRequestCountry(data, request) {
  const country = String(/** @type {any} */ (request)?.cf?.country || '');
  // XX — неизвестна, T1 — Tor: тогава остава записаната (или никаква — България по подразбиране).
  if (data && typeof data === 'object' && /^[A-Z]{2}$/.test(country) && country !== 'XX' && country !== 'T1') {
    data.country = country;
  }
  return data;
}

async function handleGeneratePlan(request, env, ctx) {
  try {
    const data = withRequestCountry(normalizeQuestionnaireData(await request.json()), request);
    if (!data.name || !data.age || !data.weight || !data.height) {
      console.error('handleGeneratePlan: Missing required fields');
      return jsonResponse({ error: ERROR_MESSAGES.MISSING_FIELDS }, 400);
    }

    let result;
    try {
      result = await generatePlanCore(env, data);
    } catch (coreError) {
      console.error('handleGeneratePlan: generatePlanCore failed:', coreError);
      if (coreError.validationFailed) {
        return jsonResponse({ error: coreError.message, validationFailed: true }, 400);
      }
      if (coreError.validationErrors) {
        return jsonResponse({
          error: coreError.message,
          validationErrors: coreError.validationErrors,
          suggestion: "Моля, опитай отново или свържи се с поддръжката"
        }, 400);
      }
      return jsonResponse({ error: `${ERROR_MESSAGES.PLAN_GENERATION_FAILED}: ${coreError.message}` }, 500);
    }

    // Save AI logs in the background when enabled
    if (result.plan && ctx?.waitUntil && await isAILoggingEnabled(env)) {
      ctx.waitUntil(saveLogsToGitHub(env, result.plan));
    }

    return jsonResponse(result);
  } catch (error) {
    console.error('Error generating plan:', error);
    return jsonResponse({ error: `${ERROR_MESSAGES.PLAN_GENERATION_FAILED}: ${error.message}` }, 500);
  }
}

/**
 * Helper function to clean a response by removing REGENERATE_PLAN from a given index
 * Returns a fallback error message if the cleaned response is empty
 */
function cleanResponseFromRegenerate(aiResponse, regenerateIndex) {
  const cleanedResponse = aiResponse.substring(0, regenerateIndex).trim();
  return cleanedResponse || ERROR_MESSAGE_PARSE_FAILURE;
}

// KV key prefix and TTL for async plan generation jobs
const PLAN_JOB_PREFIX = 'plan_job:';
const PLAN_JOB_TTL_SEC = 86400; // 24 hours
// Товарът на седмичния преглед: планът е ~200 KB, а съобщение в опашката е до 128 KB.
const WEEKLY_PAYLOAD_PREFIX = 'weekly_payload:';
/**
 * Новият седмичен план влиза от началото на следващия ден (00:00 софийско време):
 * прегледът е в края на седмицата с текущия план, а не 1–7 дни по-късно в
 * понеделник UTC — така следващият преглед оценява пълна седмица с новия план.
 */
const SOFIA_PARTS = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Sofia', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
});
function computeWeeklyReleaseVisibleAt(nowMs = Date.now()) {
  const part = (d, type) => Number(SOFIA_PARTS.formatToParts(d).find(p => p.type === type)?.value);
  const now = new Date(nowMs);
  const y = part(now, 'year');
  const m = part(now, 'month');
  const day = part(now, 'day');
  // Полунощ в София е 21:00 или 22:00 UTC предния ден (лятно/зимно време).
  for (const offsetH of [3, 2]) {
    const candidate = Date.UTC(y, m - 1, day + 1, 0, 0, 0, 0) - offsetH * 3600000;
    if (part(new Date(candidate), 'hour') === 0) return candidate;
  }
  return Date.UTC(y, m - 1, day + 1, 0, 0, 0, 0) - 2 * 3600000;
}
// Regex for validating client-provided jobIds (UUID v4 format)
const JOB_ID_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Core plan-generation logic shared by both the synchronous and async endpoints.
 * Returns the ready-to-send result object (same shape as the synchronous endpoint)
 * or throws on unrecoverable error.
 */
async function loadCatalogRegistryOverlay(env) {
  if (!env?.page_content) return;
  try {
    const raw = await env.page_content.get('food_catalog_overlay');
    if (!raw) return;
    const parsed = JSON.parse(raw);
    const entries = Array.isArray(parsed) ? parsed : parsed?.entries;
    const label = Array.isArray(parsed) ? '' : (parsed?.version || parsed?.label || '');
    if (entries?.length) setCatalogOverlay(entries, label);
    const dishes = Array.isArray(parsed) ? [] : (parsed?.dishes || []);
    const disabled = Array.isArray(parsed) ? [] : (parsed?.disabledDishes || []);
    if (dishes.length || disabled.length) setDishOverlay(dishes, disabled);
  } catch (e) {
    console.warn('[food-registry] overlay load failed:', e.message);
  }
}

async function loadAdherenceRatioForGeneration(env, data, userIdHint = '') {
  if (!env?.page_content) return null;
  const ids = [data?.userId, data?.firebaseUid, userIdHint, data?.email, !data?.email ? generateUserId(data) : null].filter(Boolean);
  for (const uid of [...new Set(ids)]) {
    try {
      const profile = await kvGetJSON(env, `user_profile:${uid}`);
      if (!profile?.foodLedger) continue;
      const ledger = deserializeFoodLedger(profile.foodLedger);
      data._ledgerVersion = getLedgerVersion(profile.foodLedger);
      return buildAdherenceRatio(ledger);
    } catch {
      continue;
    }
  }
  return null;
}


/** Обогатяването на клиента (user_profile.enrichment) — по същите идентификатори като дневника. */
async function loadEnrichmentForGeneration(env, data, userIdHint = '') {
  if (!env?.page_content) return null;
  const ids = [data?.userId, data?.firebaseUid, userIdHint, data?.email, !data?.email ? generateUserId(data) : null].filter(Boolean);
  for (const uid of [...new Set(ids)]) {
    try {
      const profile = await kvGetJSON(env, `user_profile:${uid}`);
      if (profile?.enrichment?.facts?.length) return profile.enrichment;
    } catch {
      continue;
    }
  }
  return null;
}

/** Post-generation validation (shared by plan gen + weekly adapt). */
async function finalizeValidatedPlan(env, structuredPlan, data) {
  await reconcilePlanStructure(structuredPlan, data, env);
  const foodLists = await getDynamicFoodListsSections(env);
  const validation = validatePlan(structuredPlan, data, foodLists.dynamicSubstitutions || []);
  if (!structuredPlan.generationWarnings) structuredPlan.generationWarnings = [];
  // Day- and week-level coherence the per-meal validators cannot see.
  const coherenceIssues = validateWeekPlanDayCoherence(structuredPlan.weekPlan || {});
  const varietyResult = validateWeeklyDishVariety(structuredPlan.weekPlan || {});
  if (coherenceIssues.length) validation.warnings = [...(validation.warnings || []), ...coherenceIssues];
  if (varietyResult.issues.length) {
    validation.warnings = [...(validation.warnings || []), ...varietyResult.issues];
  }
  if (validation.warnings?.length) {
    structuredPlan.generationWarnings.push(...validation.warnings);
  }
  if (validation.errors?.length) {
    structuredPlan.generationWarnings.push(...validation.errors);
  }
  if (validation.blockingErrors?.length) {
    throw new Error(`Планът не минава медицински прагове: ${validation.blockingErrors.join('; ')}`);
  }
  if (structuredPlan.generationWarnings.length) {
    console.log(`Plan post-validation: ${structuredPlan.generationWarnings.length} warning(s)`);
  }
  return validation;
}

async function generatePlanCore(env, data, onAnalysisReady = null) {
  await loadCatalogRegistryOverlay(env);

  const userId = data.email || generateUserId(data);
  const adherenceRatio = await loadAdherenceRatioForGeneration(env, data, userId);
  if (adherenceRatio?.size) data._adherenceRatio = adherenceRatio;
  // Данните извън въпросника (EmoEat, изследвания, устройства) — в профила за двигателя.
  let enrichmentStore = await loadEnrichmentForGeneration(env, data, userId);
  if (data._handoffFacts?.length) {
    enrichmentStore = { ...(enrichmentStore || {}), facts: mergeFacts(enrichmentStore?.facts || [], data._handoffFacts) };
  }
  if (enrichmentStore) applyEnrichment(data, enrichmentStore);

  // Resolve clinical protocol
  const clinicalProtocol = getClinicalProtocol(data.clinicalProtocol);
  if (clinicalProtocol) {
    if (data.clinicalProtocol === 'postpartum_lactation' && data.postpartumGoal) {
      data.goal = Array.isArray(data.postpartumGoal)
        ? data.postpartumGoal.join(' + ')
        : data.postpartumGoal;
    }
    // По време на бременност не се отслабва (ACOG) — целта е поддържане.
    if (reproductiveStatus(data).pregnant) data.goal = 'Поддържане';
    if (!data.goal) data.goal = clinicalProtocol.goalMapping;
    if (!data.medicalConditions || data.medicalConditions.length === 0) {
      data.medicalConditions = [clinicalProtocol.name];
    }
  }

  // Validate data adequacy
  const valConfig = await getValidationConfig(env);
  const dataValidation = validateDataAdequacy(data, valConfig);
  if (!dataValidation.isValid) {
    const err = /** @type {any} */ (new Error(dataValidation.errorMessage));
    err.validationFailed = true;
    throw err;
  }

  // Check for goal contradictions
  const { hasContradiction, canProceed: contradictionCanProceed, warningData } = detectGoalContradiction(data, valConfig);
  if (hasContradiction && !contradictionCanProceed) {
    return { success: true, hasContradiction: true, warningData, userId };
  }

  enrichUserDataEngineContext(data);

  let structuredPlan = await generatePlanMultiStep(env, data, onAnalysisReady);

  try {
    await finalizeValidatedPlan(env, structuredPlan, data);
  } catch (validationErr) {
    if (validationErr.message?.includes('медицински прагове')) throw validationErr;
    console.warn('Plan post-validation skipped:', validationErr.message);
  }

  const correctionAttempts = 0;

  const cleanPlan = removeInternalJustifications(structuredPlan);
  if (clinicalProtocol && clinicalProtocol.hacks) {
    cleanPlan.hacks = personalHacks(cleanPlan, clinicalProtocol.hacks, clinicalProtocol.hacks);
  } else {
    cleanPlan.hacks = personalHacks(cleanPlan, await getGoalHacks(env, data.goal));
  }
  if (clinicalProtocol) cleanPlan.clinicalProtocol = { id: clinicalProtocol.id, name: clinicalProtocol.name };

  return { success: true, plan: cleanPlan, userId, correctionAttempts };
}

/**
 * Промяна на плана от чата: същият двигател и същите проверки като при
 * генериране, но с текущия анализ (калориите след седмичните корекции) и
 * цикъла на плана — менюто се променя само там, където промяната го изисква.
 */
async function regeneratePlanFromChat(env, data, currentPlan) {
  const kcal = parseFinalCalories(currentPlan?.analysis?.Final_Calories);
  if (!kcal) {
    const result = await generatePlanCore(env, data);
    if (!result.plan) throw new Error('Планът не можа да се генерира');
    return result.plan;
  }
  await loadCatalogRegistryOverlay(env);
  const userId = data.email || generateUserId(data);
  const adherenceRatio = await loadAdherenceRatioForGeneration(env, data, userId);
  if (adherenceRatio?.size) data._adherenceRatio = adherenceRatio;
  // Данните извън въпросника (EmoEat, изследвания, устройства) — в профила за двигателя.
  const enrichmentStore = await loadEnrichmentForGeneration(env, data, userId);
  if (enrichmentStore) applyEnrichment(data, enrichmentStore);
  enrichUserDataEngineContext(data);
  await applyIntakeHints(env, data);
  const analysis = JSON.parse(JSON.stringify(currentPlan.analysis));
  const cycleNumber = currentPlan._meta?.cycleNumber || 1;
  // Изборите на клиента (смени с алтернативи) остават в сила и при промяна от чата.
  const dishPreference = learnDishPreference(currentPlan.dishPreference, mealSwapsOf(currentPlan.weekPlan), id => DISHES_BY_ID.has(id), 1);
  let plan = await assembleEngineValidated(env, data, analysis, { cycleNumber, dishPreference });
  plan = await reviewMenuWithAI(env, data, plan, (swaps) => assembleEngineValidated(env, data, analysis, { cycleNumber, slotAvoid: swaps, dishPreference }));
  plan = await writePlanVoice(env, data, plan, { reuse: currentPlan.aiVoice || null });
  try {
    await finalizeValidatedPlan(env, plan, data);
  } catch (validationErr) {
    if (validationErr.message?.includes('медицински прагове')) throw validationErr;
    console.warn('[chat] post-validation skipped:', validationErr.message);
  }
  const clean = removeInternalJustifications(plan);
  if (currentPlan.hacks) clean.hacks = currentPlan.hacks;
  if (currentPlan.clinicalProtocol) clean.clinicalProtocol = currentPlan.clinicalProtocol;
  return clean;
}

/**
 * Generates a diet plan, stores the result (or failure) in KV under jobId.
 * Runs as a ctx.waitUntil() background task so the Worker stays alive even
 * after the HTTP client disconnects (e.g. Android app backgrounded/killed).
 */
async function generatePlanAndSave(env, data, jobId, clientId, options = {}) {
  const { requireApproval = false, userId: preferredUserId = '' } = options;
  console.log(`generatePlanAndSave: starting job ${jobId}${clientId ? ` (clientId: ${clientId})` : ''}`);
  try {
    const userId = preferredUserId || data.email || generateUserId(data);
    if (options.aiLite) {
      // Без AI стъпки (безплатно ниво при включена стена): менюто е само от алгоритъма.
      Object.defineProperty(data, '_aiLite', { value: true, enumerable: false });
    }
    if (options.handoffToken) {
      // Неизброимо поле: стига до двигателя, но не и до записите на клиента.
      Object.defineProperty(data, '_handoffFacts', { value: await handoffFactsForGeneration(env, options.handoffToken), enumerable: false });
    }
    const result = await generatePlanCore(env, data, async (analysis) => {
      await env.page_content.put(
        PLAN_JOB_PREFIX + jobId,
        JSON.stringify({
          status: 'analysis_completed',
          analysisCompletedAt: Date.now(),
          success: true,
          userId,
          plan: { analysis }
        }),
        { expirationTtl: PLAN_JOB_TTL_SEC }
      );
      console.log(`generatePlanAndSave: job ${jobId} analysis saved to KV`);
    });
    // Клиентският запис се синхронизира преди статуса „готово“, за да върне
    // задачата реалния clientId (браузърът може да не е успял да запише клиента).
    let resolvedClientId = clientId || '';
    if (result.success && result.plan) {
      let clientHint = null;
      if (clientId) clientHint = await kvGetJSON(env, `client:${clientId}`);
      let syncEmail = normalizeEmail(data.email);
      if (!syncEmail) syncEmail = normalizeEmail(clientHint?.answers?.email);
      const needsApproval = requireApproval || Boolean(clientHint?.planReplacementPending);
      if (syncEmail) {
        try {
          const syncResult = await syncPlanToEmailCanonicalStore(env, {
            email: syncEmail,
            plan: result.plan,
            userData: data,
            userId,
            clientId: clientId || '',
            requireApproval: needsApproval,
          });
          if (syncResult?.clientId) resolvedClientId = syncResult.clientId;
          console.log(`generatePlanAndSave: job ${jobId} synced to email store`, syncResult);
        } catch (e) {
          console.warn(`generatePlanAndSave: failed to sync plan by email for job ${jobId}:`, e.message);
        }
      } else if (clientId && clientHint) {
        try {
          const clientData = clientHint;
          if (clientData) {
            const now = new Date().toISOString();
            const approval = needsApproval;
            clientData.plan = result.plan;
            clientData.planUpdatedAt = now;
            // Успешен план — старата грешка от генериране вече не важи.
            delete clientData.planGenerationError;
            if (approval) {
              clientData.planStatus = 'pending';
              clientData.planActivatedAt = null;
            } else {
              const wasPreviouslyActivated = Boolean(clientData.planActivatedAt);
              clientData.planStatus = wasPreviouslyActivated ? 'activated' : 'pending';
              clientData.planActivatedAt = wasPreviouslyActivated ? now : null;
            }
            delete clientData.planReplacementPending;
            if (userId) clientData.userId = userId;
            await kvPutJSON(env, `client:${clientId}`, clientData, null);
            if (userId) {
              await upsertUserProfilePlan(env, userId, {
                plan: result.plan,
                userData: data,
                planSource: approval ? 'questionnaire2' : '',
                clientId,
                planUpdatedAt: now,
              });
            }
          }
        } catch (e) {
          console.warn(`generatePlanAndSave: failed to sync plan to client ${clientId}:`, e.message);
        }
      }
    }
    await env.page_content.put(
      PLAN_JOB_PREFIX + jobId,
      JSON.stringify({ status: 'completed', completedAt: Date.now(), ...result, userId, ...(resolvedClientId ? { clientId: resolvedClientId } : {}) }),
      { expirationTtl: PLAN_JOB_TTL_SEC }
    );
    console.log(`generatePlanAndSave: job ${jobId} completed and saved to KV`);
  } catch (error) {
    console.error(`generatePlanAndSave: job ${jobId} failed:`, error);
    // Use try/catch instead of .catch() so a synchronous throw (e.g. env.page_content
    // undefined) does not propagate and cause the queue message to be retried
    // unnecessarily, leaving the KV entry permanently stuck as 'pending'.
    try {
      await env.page_content.put(
        PLAN_JOB_PREFIX + jobId,
        JSON.stringify({
          status: 'failed',
          failedAt: Date.now(),
          error: error.message,
          validationFailed: error.validationFailed || false
        }),
        { expirationTtl: PLAN_JOB_TTL_SEC }
      );
      console.log(`generatePlanAndSave: job ${jobId} failure status written to KV`);
    } catch (e) {
      console.error(`generatePlanAndSave: job ${jobId} – failed to write failure status to KV:`, e);
    }
    // Record the failure reason in the admin-visible client record so the admin can
    // see why no plan is ready without having to inspect Worker logs.
    if (clientId) {
      try {
        const raw = await env.page_content.get(`client:${clientId}`);
        if (raw) {
          const clientData = JSON.parse(raw);
          clientData.planStatus = 'failed';
          clientData.planGenerationError = error.message || 'Неизвестна грешка';
          clientData.planUpdatedAt = new Date().toISOString();
          await env.page_content.put(`client:${clientId}`, JSON.stringify(clientData));
        }
      } catch (e) {
        console.warn(`generatePlanAndSave: could not write failure to client record ${clientId}:`, e.message);
      }
    }
  }
}

/**
 * POST /api/generate-plan-async
 * Starts a background diet-plan generation job and returns immediately with a jobId.
 *
 * The generation is dispatched to a Cloudflare Queue (env.PLAN_QUEUE) so it runs
 * inside a dedicated queue-consumer Worker invocation that has up to 15 minutes of
 * execution time.  This avoids the ~30-second ctx.waitUntil() grace-period limit of
 * the Bundled/Standard execution model which was causing jobs to be cancelled before
 * completion.
 *
 * When env.PLAN_QUEUE is not bound (local dev or queue not yet created) the code
 * falls back to ctx.waitUntil() so the app still works without queue infrastructure.
 *
 * Queue setup (run once in the Cloudflare dashboard or with wrangler CLI):
 *   wrangler queues create plan-generation
 *
 * The client polls /api/plan-job-status?jobId=<id> for the result.
 */
async function handleGeneratePlanAsync(request, env, ctx) {
  try {
    const rawBody = await request.json();
    // Accept a client-generated jobId (UUID format) so the client can persist it
    // in localStorage BEFORE the request starts, enabling resume-on-reopen even
    // if the app is closed while the Worker is generating the plan.
    const jobId = (rawBody._jobId && JOB_ID_UUID_RE.test(String(rawBody._jobId)))
      ? String(rawBody._jobId)
      : crypto.randomUUID();
    const clientId = (typeof rawBody._clientId === 'string' && rawBody._clientId.startsWith('client_'))
      ? rawBody._clientId : null;
    const requireApproval = rawBody._requireApproval === true;
    const explicitUserId = typeof rawBody._userId === 'string' ? rawBody._userId.trim() : '';
    const idToken = typeof rawBody._idToken === 'string' ? rawBody._idToken : null;
    // Пратка от модул (EmoEat, AIRIS), с която клиентът е дошъл — влиза още в първия план.
    const handoffToken = HANDOFF_TOKEN_RE.test(String(rawBody._handoff || '')) ? String(rawBody._handoff) : '';
    delete rawBody._handoff;
    delete rawBody._jobId;
    delete rawBody._clientId;
    delete rawBody._requireApproval;
    delete rawBody._userId;
    delete rawBody._idToken;

    const data = withRequestCountry(normalizeQuestionnaireData(rawBody), request);
    if (!data.name || !data.age || !data.weight || !data.height) {
      return jsonResponse({ error: ERROR_MESSAGES.MISSING_FIELDS }, 400);
    }

    const valConfig = await getValidationConfig(env);
    const dataValidation = validateDataAdequacy(data, valConfig);
    if (!dataValidation.isValid) {
      return jsonResponse({ error: dataValidation.errorMessage, validationFailed: true }, 400);
    }
    const { hasContradiction, canProceed: contradictionCanProceed } = detectGoalContradiction(data, valConfig);
    if (hasContradiction && !contradictionCanProceed) {
      return jsonResponse({
        error: 'Установена е рискова комбинация между цел и здравословно състояние. Моля, коригирай въпросника.',
        validationFailed: true,
      }, 400);
    }

    if (requireApproval) {
      if (!normalizeEmail(data.email)) {
        return jsonResponse({ error: 'Email is required for plan regeneration' }, 400);
      }
      if (!explicitUserId.startsWith('fb_') || !idToken) {
        return jsonResponse({ error: 'Authentication required to replace an existing plan' }, 401);
      }
      if (env.FIREBASE_PROJECT_ID) {
        try {
          const firebaseUser = await verifyFirebaseIdToken(idToken, env);
          if (`fb_${firebaseUser.uid}` !== explicitUserId) {
            return jsonResponse({ error: 'Token does not match userId' }, 403);
          }
          const tokenEmail = normalizeEmail(firebaseUser.email);
          const dataEmail = normalizeEmail(data.email);
          if (tokenEmail && dataEmail && tokenEmail !== dataEmail) {
            return jsonResponse({ error: 'Email mismatch' }, 403);
          }
        } catch (_) {
          return jsonResponse({ error: 'Invalid Firebase ID token' }, 401);
        }
      }
    }

    // Цената на плана: при включена стена AI стъпките са само за платен акаунт;
    // нов план след промяна (замяна) е платен и с месечен таван.
    let replanGate = null;
    if (requireApproval) {
      replanGate = await gateFeature(request, env, 'replan', {
        checkOwner: checkFirebaseOwner, respond: jsonResponse,
        body: { userId: explicitUserId, idToken },
      });
      if (replanGate.deny) return replanGate.deny;
    }
    // Над дневния AI таван: план с AI само за платил акаунт; иначе — от алгоритъма (без разход).
    const useAI = await planUsesAI(env, explicitUserId, idToken, verifyFirebaseIdToken)
      && ((await budgetOk(env, 'free')) || normalizeAccess(await readAccess(env, explicitUserId)).tier !== 'start');

    let resolvedClientId = clientId;
    if (!resolvedClientId && data.email) {
      const existingClient = await findClientByEmail(env, data.email);
      if (existingClient) resolvedClientId = existingClient.clientId;
    }

    const generationOptions = {
      requireApproval,
      ...(useAI ? {} : { aiLite: true }),
      userId: explicitUserId || '',
      ...(handoffToken ? { handoffToken } : {}),
    };

    // Write initial 'pending' marker so polling can detect the job even if the
    // client disconnects and reconnects before the plan is ready.
    // If this KV write fails the response will still contain the jobId but polling
    // will immediately return 'not_found'; the user will then see a "session expired"
    // error message and be prompted to retry.
    await env.page_content.put(
      PLAN_JOB_PREFIX + jobId,
      JSON.stringify({ status: 'pending', startedAt: Date.now() }),
      { expirationTtl: PLAN_JOB_TTL_SEC }
    );

    if (env.PLAN_QUEUE) {
      // Preferred path: enqueue the job so it runs in a fresh Worker invocation
      // with up to 15 minutes of execution time (see the queue handler below).
      // The queue binding is configured in wrangler.toml; see the comment at the
      // top of this function for the one-time setup command.
      await env.PLAN_QUEUE.send({
        jobId,
        data,
        clientId: resolvedClientId,
        generationOptions,
      }, { contentType: 'json' });
    } else {
      // Fallback: ctx.waitUntil() for local dev / environments without the queue.
      // WARNING: This path may be cancelled by Cloudflare after ~30 seconds on the
      // Bundled/Standard execution model.
      console.warn('handleGeneratePlanAsync: PLAN_QUEUE not bound – falling back to ctx.waitUntil(). Run "wrangler queues create plan-generation" to fix this.');
      ctx.waitUntil(generatePlanAndSave(env, data, jobId, resolvedClientId, generationOptions));
    }

    // Таванът за нов план се брои, щом задачата е приета.
    if (replanGate) await replanGate.commit().catch(() => {});
    return jsonResponse({ success: true, jobId });
  } catch (error) {
    console.error('handleGeneratePlanAsync error:', error);
    return jsonResponse({ error: ERROR_MESSAGES.PLAN_GENERATION_FAILED }, 500);
  }
}

/**
 * GET /api/plan-job-status?jobId=<id>
 * Returns the current status of an async plan generation job.
 * Possible status values: 'pending' | 'completed' | 'failed' | 'not_found'
 */
async function handleGetPlanJobStatus(request, env) {
  const url = new URL(request.url);
  const jobId = url.searchParams.get('jobId');
  if (!jobId) return jsonResponse({ error: 'Missing jobId' }, 400);

  const raw = await env.page_content.get(PLAN_JOB_PREFIX + jobId);
  if (!raw) return jsonResponse({ status: 'not_found' });

  return jsonResponse(JSON.parse(raw));
}

/**
 * @param {string} text
 * @returns {boolean}
 */
function chatContextHasMealGrams(text) {
  if (!text) return false;
  return text.split('\n').some((line) => /^day\d+\|/.test(line) && /\|\d+\|\d+\|\d+\|\d+\|\d+\|/.test(line));
}

/**
 * Handle chat assistant requests — client sends pre-built NPCF contextText.
 */
/**
 * Планът за снимката на храна или меню: дневните цели, какво е планирано за това
 * хранене днес, докъде е денят и какво не бива. Без него „подходящо ли е“ се
 * преценяваше само по дневните калории.
 */
function photoPlanContextText(dietPlan) {
  if (!dietPlan) return '';
  const parts = [];
  if (dietPlan.summary) parts.push(`Дневно: ${typeof dietPlan.summary === 'string' ? dietPlan.summary : JSON.stringify(dietPlan.summary)}`);
  const m = dietPlan.slotMeal;
  if (m && m.name) {
    const mac = m.macros ? ` (белтък ${m.macros.protein} г, въглехидрати ${m.macros.carbs} г, мазнини ${m.macros.fats} г)` : '';
    parts.push(`Планирано за ${m.label || 'това хранене'} днес: ${m.name} — ${m.calories} kcal${mac}. Сравни с него.`);
  }
  if (dietPlan.today && dietPlan.today.planKcal) parts.push(`Днес до момента: ${dietPlan.today.eatenKcal || 0} от ${dietPlan.today.planKcal} kcal по плана.`);
  if (Array.isArray(dietPlan.forbidden) && dietPlan.forbidden.length) parts.push(`Да се избягва: ${dietPlan.forbidden.slice(0, 12).map(String).join(', ')}.`);
  return parts.join('\n');
}

async function handleChat(request, env) {
  try {
    const body = await request.json();
    const {
      message,
      userId,
      conversationId,
      mode,
      userData,
      userPlan,
      conversationHistory,
      contextText,
    } = body;

    if (!message) {
      return jsonResponse({ error: ERROR_MESSAGES.MISSING_MESSAGE }, 400);
    }

    let effectiveContextText = contextText;
    // Сървърът сглобява контекст само когато клиентът не е пратил годен (с грамажите на ястията).
    if (!chatContextHasMealGrams(effectiveContextText) && userData && userPlan?.weekPlan) {
      effectiveContextText = buildChatContext(userData, userPlan, message, mode || 'consultation').contextText;
    } else if (!effectiveContextText) {
      return jsonResponse({ error: ERROR_MESSAGES.MISSING_CONTEXT }, 400);
    }

    const effectiveUserData = userData || {};
    // Езикът на интерфейса (i18n.js го добавя към всяка заявка): чатът отговаря на него.
    if (body.lang && !effectiveUserData.lang) effectiveUserData.lang = body.lang;
    const effectiveUserPlan = userPlan || {};
    const chatHistory = conversationHistory || [];

    const requestedMode = mode || 'consultation';
    const chatPromptsConfig = await getChatPrompts(env);
    const modificationModeEnabled = chatPromptsConfig.modificationEnabled === true;
    const chatMode = (requestedMode === 'modification' && !modificationModeEnabled)
      ? 'consultation'
      : requestedMode;

    let chatPrompt = await generateChatPrompt(
      env, message, effectiveContextText, effectiveUserData, chatHistory, chatMode, effectiveUserPlan,
    );

    // Уточняващ въпрос — само ако е свързан с това, за което клиентът пише сега,
    // или ако асистентът го е задал в предишния си отговор.
    const askedId = typeof body._askedQuestionId === 'string' ? body._askedQuestionId : '';
    const clarifyQ = chatMode === 'consultation'
      ? relevantQuestion(sanitizeQuestions(effectiveUserData._openQuestions), message, askedId)
      : null;
    if (clarifyQ) chatPrompt += clarifyPromptBlock(clarifyQ, { asked: clarifyQ.id === askedId });

    let aiResponse = await callAIModel(env, chatPrompt, 2000, chatMode === 'modification' ? 'chat_modification' : 'chat_consultation', null, effectiveUserData, null, true);
    const clarify = extractClarify(aiResponse, clarifyQ);
    aiResponse = clarify.text;
    
    // Check if the response contains a plan regeneration instruction
    const regenerateIndex = aiResponse.indexOf('[REGENERATE_PLAN:');
    let finalResponse = aiResponse;
    let planWasUpdated = false;
    let updatedPlan = null;
    let updatedUserData = null;
    
    if (regenerateIndex !== -1) {
      // Always parse and remove REGENERATE_PLAN from the response, regardless of mode
      try {
        // Find the JSON content between [REGENERATE_PLAN: and the matching closing ]
        const jsonStart = regenerateIndex + '[REGENERATE_PLAN:'.length;
        let jsonEnd = -1;
        let bracketCount = 0;
        let braceCount = 0;
        let inString = false;
        let escapeNext = false;
        
        // Parse character by character to find where the JSON ends
        for (let i = jsonStart; i < aiResponse.length; i++) {
          const char = aiResponse[i];
          
          // Handle escape sequences in strings (e.g., \", \\)
          if (escapeNext) {
            escapeNext = false;
            continue;
          }
          
          if (char === '\\') {
            escapeNext = true;
            continue;
          }
          
          // Track whether we're inside a string (to ignore brackets in string values)
          if (char === '"') {
            inString = !inString;
            continue;
          }
          
          // Only count brackets/braces outside of strings
          if (!inString) {
            if (char === '{') {
              braceCount++;
            } else if (char === '}') {
              braceCount--;
            } else if (char === '[') {
              bracketCount++;
            } else if (char === ']') {
              // If both counts are 0 before decrementing, this ] closes REGENERATE_PLAN
              if (braceCount === 0 && bracketCount === 0) {
                jsonEnd = i;
                break;
              }
              bracketCount--;
            }
          }
        }
        
        if (jsonEnd > jsonStart) {
          const jsonContent = aiResponse.substring(jsonStart, jsonEnd);
          
          // Remove the REGENERATE_PLAN instruction from the response
          const beforeRegenerate = aiResponse.substring(0, regenerateIndex);
          const afterRegenerate = aiResponse.substring(jsonEnd + 1);
          finalResponse = (beforeRegenerate + afterRegenerate).trim();
          
          // Only actually regenerate if we're in modification mode
          if (chatMode === 'modification') {
            const regenerateData = JSON.parse(jsonContent);
            const modifications = regenerateData.modifications || [];
            
            // Само кодове, които двигателят разбира; новият брой хранения заменя стария.
            const { merged, accepted, rejected } = mergePlanModifications(effectiveUserData.planModifications, modifications);
            if (rejected.length) console.warn('[chat] непознати промени, игнорирани:', rejected);
            const excludedFoods = new Set((effectiveUserData.dietDislike || '').split(',').map(f => f.trim()).filter(f => f));
            for (const mod of accepted) {
              if (mod.startsWith('exclude_food:')) excludedFoods.add(mod.slice('exclude_food:'.length).trim());
            }
            const modifiedUserData = {
              ...effectiveUserData,
              planModifications: merged,
              dietDislike: Array.from(excludedFoods).join(', ')
            };
            // Есенцията и въпросите идват само за контекста на чата — не са отговори от въпросника.
            delete modifiedUserData._healthEssence;
            delete modifiedUserData._openQuestions;

            // Същият път като генерирането: двигател, проверки, текущите калории и цикъл.
            const newPlan = accepted.length ? await regeneratePlanFromChat(env, modifiedUserData, effectiveUserPlan) : null;
            if (!newPlan) throw new Error('Няма разпозната промяна за прилагане');

            planWasUpdated = true;
            updatedPlan = newPlan;
            updatedUserData = modifiedUserData;
          } else {
          }
        } else {
          console.error('Could not find closing bracket for REGENERATE_PLAN');
          console.error('AI Response excerpt (last 500 chars):', aiResponse.substring(Math.max(0, aiResponse.length - 500)));
          finalResponse = cleanResponseFromRegenerate(aiResponse, regenerateIndex);
        }
      } catch (error) {
        console.error('Error processing plan regeneration:', error);
        console.error('Error details:', error.message);
        console.error('AI Response excerpt (last 500 chars):', aiResponse.substring(Math.max(0, aiResponse.length - 500)));
        finalResponse = cleanResponseFromRegenerate(aiResponse, regenerateIndex);
      }
    }
    
    // Нищо неадекватно към клиента: „като AI…“, шаблони, обещания за лечение, спиране на лекарства, обидни думи.
    const guarded = guardClientText(finalResponse, { lang: effectiveUserData.lang });
    if (guarded.removed.length) console.warn('[chat] махнати изречения:', guarded.removed.join(', '));
    finalResponse = guarded.text;

    // Build updated conversation history for client to store
    const updatedHistory = [...chatHistory];
    updatedHistory.push(
      { role: 'user', content: message },
      { role: 'assistant', content: finalResponse }
    );
    
    // Trim history to keep within token budget - keeping more history for better context
    const MAX_HISTORY_TOKENS = 2000;
    let totalTokens = 0;
    const trimmedHistory = [];
    
    // Process history in reverse to keep most recent messages
    for (let i = updatedHistory.length - 1; i >= 0; i--) {
      const msg = updatedHistory[i];
      const messageTokens = estimateTokenCount(msg.content);
      
      if (totalTokens + messageTokens <= MAX_HISTORY_TOKENS) {
        trimmedHistory.unshift(msg);
        totalTokens += messageTokens;
      } else {
        // Stop adding older messages
        break;
      }
    }
    
    console.log(`Conversation history trimmed to ${trimmedHistory.length} messages (~${totalTokens} tokens)`);
    
    const responseData = { 
      success: true, 
      response: finalResponse,
      conversationHistory: trimmedHistory,
      planUpdated: planWasUpdated,
    };
    // Клиентът записва отговора (/api/enrichment/resolve) или показва бутоните на въпроса.
    if (clarifyQ && (clarify.resolved || clarify.asked)) {
      responseData.clarify = { question: clarifyQ, resolved: clarify.resolved, asked: clarify.asked };
    }
    
    // Include updated plan and userData if plan was regenerated
    if (planWasUpdated) {
      responseData.updatedPlan = updatedPlan;
      responseData.updatedUserData = updatedUserData;
    }
    
    return jsonResponse(responseData);
  } catch (error) {
    console.error('Error in chat:', error);
    return jsonResponse({ error: `${ERROR_MESSAGES.CHAT_FAILED}: ${error.message}` }, 500);
  }
}

/**
 * Format an ISO timestamp into a human-readable Bulgarian date/time string.
 * Example: "2026-04-22T22:54:13.133Z" → "22.04.2026 в 22:54"
 * @param {string} isoString
 * @returns {string}
 */
function formatDateBG(isoString) {
  try {
    const d = new Date(isoString);
    const pad = n => String(n).padStart(2, '0');
    return `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} в ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  } catch {
    return isoString;
  }
}

// ─── Email notification via Resend API ───

/**
 * Build the HTML body for the "plan ready" email notification.
 */
function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Default email template fields for the "plan ready" notification.
 * All fields can be overridden via admin panel (stored in KV under 'email_template_plan_ready').
 */
const DEFAULT_EMAIL_TEMPLATE = {
  subject: 'Твоят персонален хранителен план е готов! 🥗',
  headerTitle: '🍽️ Nutriin',
  headerSubtitle: 'Персонален хранителен план',
  greeting: 'Здравей, {name}! 👋',
  paragraph1: 'Радваме се да ти съобщим, че твоят <strong>персонален 7-дневен хранителен план</strong> е готов и вече е достъпен!',
  paragraph2: 'Планът ти е изготвен по твоите данни и цели и мина проверка за безопасност.',
  buttonText: 'Виж моя план →',
  contactEmail: 'info@nutriin.app'
};

// Писмата към клиентите — както при NutriPlan, за да не падат в спам: подател info@biocode.online
// (Resend, DKIM/SPF/DMARC) и връзки/лого от установения домейн. nutriin.app е нов (без репутация при
// пощенските филтри); страниците на biocode.website сами препращат към nutriin.app (i18n.js).
// Смяна към nutriin.app — заедно с подателя, след като домейнът е потвърден в Resend и има история.
const PLAN_APP_BASE_URL = 'https://biocode.website';
// Логото в имейлите: PNG (пощенските програми не показват SVG), от scripts/build-brand.mjs.
const EMAIL_LOGO_HTML = `<img src="${PLAN_APP_BASE_URL}/brand/nutriin-email-logo.png" width="240" height="70" alt="Nutriin" style="display:block;margin:0 auto;border:0;outline:none;width:240px;height:auto;">`;
const PLAN_CLAIM_TTL_SEC = 72 * 60 * 60;

const DEFAULT_PLAN_UPDATED_EMAIL_TEMPLATE = {
  subject: 'Твоят хранителен план е актуализиран 🥗',
  headerTitle: '🍽️ Nutriin',
  headerSubtitle: 'Актуализация на план',
  greeting: 'Здравей, {name}! 👋',
  paragraph1: 'Специалистът направи промени във твоя <strong>персонален хранителен план</strong>.',
  paragraph2: 'Натисни бутона по-долу, за да заредиш новата версия. Линкът е еднократен и валиден 72 часа.',
  buttonText: 'Зареди обновения план →',
  contactEmail: 'info@nutriin.app'
};

/**
 * Build the HTML body for the "plan ready" email notification.
 * Uses template fields (merged from KV or defaults).
 */
function buildPlanReadyEmailHtml(clientName, tpl, buttonUrl, setupUrl = '') {
  const t = Object.assign({}, DEFAULT_EMAIL_TEMPLATE, tpl || {});
  const safeName = escapeHtml(clientName);
  const safeGreeting = escapeHtml(t.greeting.replace('{name}', clientName));
  const safeHeaderTitle = escapeHtml(t.headerTitle);
  const safeHeaderSubtitle = escapeHtml(t.headerSubtitle);
  const safeButtonText = escapeHtml(t.buttonText);
  const safeContactEmail = escapeHtml(t.contactEmail);
  const safeButtonUrl = buttonUrl || `${PLAN_APP_BASE_URL}/plan.html`;
  // paragraph1 and paragraph2 may contain intentional HTML (<strong> etc.), so used as-is
  const year = new Date().getFullYear();
  return `<!DOCTYPE html>
<html lang="bg">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1.0">
  <title>Твоят план е готов</title>
</head>
<body style="margin:0;padding:0;background:#f5f5f5;font-family:Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f5;padding:30px 0;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.1);max-width:600px;">
          <tr>
            <td style="background:#ffffff;padding:32px 40px 18px;text-align:center;border-bottom:1px solid #E3F4F2;">
              ${EMAIL_LOGO_HTML}
              <p style="color:#05737D;margin:12px 0 0;font-size:15px;">${safeHeaderSubtitle}</p>
            </td>
          </tr>
          <tr>
            <td style="padding:40px;">
              <h2 style="color:#333333;margin:0 0 20px;font-size:22px;">${safeGreeting}</h2>
              <p style="color:#555555;font-size:16px;line-height:1.6;margin:0 0 20px;">
                ${t.paragraph1}
              </p>
              <p style="color:#555555;font-size:16px;line-height:1.6;margin:0 0 30px;">
                ${t.paragraph2}
              </p>
              <table cellpadding="0" cellspacing="0" style="margin:0 auto 30px;">
                <tr>
                  <td style="background:#05737D;background:linear-gradient(120deg,#03909C,#08C2B4 45%,#10CC50);border-radius:8px;">
                    <a href="${safeButtonUrl}" style="display:inline-block;padding:14px 36px;color:#ffffff;font-size:16px;font-weight:600;text-decoration:none;">${safeButtonText}</a>
                  </td>
                </tr>
              </table>
              ${setupUrl ? `<table width="100%" cellpadding="0" cellspacing="0" style="background:#fffbea;border:1px solid #f3e3a3;border-radius:8px;margin-bottom:30px;">
                <tr>
                  <td style="padding:20px;">
                    <p style="color:#333;font-size:15px;margin:0 0 8px;font-weight:600;">Профилът ти е активен ✅</p>
                    <p style="color:#555;font-size:15px;line-height:1.6;margin:0 0 12px;">Влизаш с този имейл адрес. Избери си парола от бутона по-долу и после влез в приложението.</p>
                    <a href="${escapeHtml(setupUrl)}" style="display:inline-block;padding:10px 24px;background:#05737D;color:#ffffff;font-size:15px;font-weight:600;text-decoration:none;border-radius:8px;">Избери парола →</a>
                    <p style="color:#777;font-size:13px;line-height:1.5;margin:12px 0 0;">Връзката важи около час. Ако е изтекла — на входа в приложението натисни „Забравена парола?“ и въведи същия имейл.</p>
                  </td>
                </tr>
              </table>` : `<p style="color:#555;font-size:14px;line-height:1.6;margin:0 0 30px;">Влизаш в приложението с този имейл. Ако още нямаш парола — на входа натисни „Забравена парола?“ и ще получиш връзка, от която да си избереш.</p>`}
              <table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fffe;border:1px solid #e0f2e9;border-radius:8px;margin-bottom:30px;">
                <tr>
                  <td style="padding:20px;">
                    <p style="color:#333;font-size:15px;margin:0 0 10px;font-weight:600;">Какво включва твоят план:</p>
                    <ul style="color:#555;font-size:15px;line-height:1.8;margin:0;padding-left:20px;">
                      <li>7-дневна програма с подробни рецепти</li>
                      <li>Изчислени калории и макронутриенти</li>
                      <li>Персонализирани препоръки и добавки</li>
                      <li>Чат консултация с AI диетолог</li>
                    </ul>
                  </td>
                </tr>
              </table>
              <p style="color:#777777;font-size:14px;line-height:1.6;margin:0;">
                Ако имате въпроси, пишете ни на <a href="mailto:${safeContactEmail}" style="color:#05737D;text-decoration:none;">${safeContactEmail}</a>
              </p>
            </td>
          </tr>
          <tr>
            <td style="background:#f9f9f9;padding:20px 40px;border-top:1px solid #eeeeee;text-align:center;">
              <p style="color:#999999;font-size:13px;margin:0;">&copy; ${year} Nutriin &mdash; Персонален хранителен план</p>
              <p style="color:#999999;font-size:12px;margin:5px 0 0;">nutriin.app</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildPlanUpdatedEmailHtml(clientName, tpl, buttonUrl) {
  const t = Object.assign({}, DEFAULT_PLAN_UPDATED_EMAIL_TEMPLATE, tpl || {});
  const safeGreeting = escapeHtml(t.greeting.replace('{name}', clientName));
  const safeHeaderTitle = escapeHtml(t.headerTitle);
  const safeHeaderSubtitle = escapeHtml(t.headerSubtitle);
  const safeButtonText = escapeHtml(t.buttonText);
  const safeContactEmail = escapeHtml(t.contactEmail);
  const safeButtonUrl = buttonUrl || `${PLAN_APP_BASE_URL}/plan.html`;
  const year = new Date().getFullYear();
  return `<!DOCTYPE html>
<html lang="bg">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1.0">
  <title>Планът ти е актуализиран</title>
</head>
<body style="margin:0;padding:0;background:#f5f5f5;font-family:Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f5;padding:30px 0;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.1);max-width:600px;">
          <tr>
            <td style="background:#ffffff;padding:32px 40px 18px;text-align:center;border-bottom:1px solid #E3F4F2;">
              ${EMAIL_LOGO_HTML}
              <p style="color:#05737D;margin:12px 0 0;font-size:15px;">${safeHeaderSubtitle}</p>
            </td>
          </tr>
          <tr>
            <td style="padding:40px;">
              <h2 style="color:#333333;margin:0 0 20px;font-size:22px;">${safeGreeting}</h2>
              <p style="color:#555555;font-size:16px;line-height:1.6;margin:0 0 20px;">${t.paragraph1}</p>
              <p style="color:#555555;font-size:16px;line-height:1.6;margin:0 0 30px;">${t.paragraph2}</p>
              <table cellpadding="0" cellspacing="0" style="margin:0 auto 30px;">
                <tr>
                  <td style="background:#05737D;background:linear-gradient(120deg,#03909C,#08C2B4 45%,#10CC50);border-radius:8px;">
                    <a href="${safeButtonUrl}" style="display:inline-block;padding:14px 36px;color:#ffffff;font-size:16px;font-weight:600;text-decoration:none;">${safeButtonText}</a>
                  </td>
                </tr>
              </table>
              <p style="color:#777777;font-size:14px;line-height:1.6;margin:0;">
                Ако имате въпроси, пишете ни на <a href="mailto:${safeContactEmail}" style="color:#05737D;text-decoration:none;">${safeContactEmail}</a>
              </p>
            </td>
          </tr>
          <tr>
            <td style="background:#f9f9f9;padding:20px 40px;border-top:1px solid #eeeeee;text-align:center;">
              <p style="color:#999999;font-size:13px;margin:0;">&copy; ${year} Nutriin &mdash; Персонален хранителен план</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * Build the HTML body for the password-reset email.
 * @param {string} oobLink     - Firebase password-reset OOB link
 * @param {string} contactEmail
 */
function buildPasswordResetEmailHtml(oobLink, contactEmail = 'info@nutriin.app') {
  const safeContactEmail = escapeHtml(contactEmail);
  const safeOobLink = oobLink; // URL – must not be HTML-escaped (breaks href)
  const year = new Date().getFullYear();
  return `<!DOCTYPE html>
<html lang="bg">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1.0">
  <title>Нулиране на парола</title>
</head>
<body style="margin:0;padding:0;background:#f5f5f5;font-family:Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f5;padding:30px 0;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.1);max-width:600px;">
          <tr>
            <td style="background:#ffffff;padding:32px 40px 18px;text-align:center;border-bottom:1px solid #E3F4F2;">
              ${EMAIL_LOGO_HTML}
              <p style="color:#05737D;margin:12px 0 0;font-size:15px;">Нулиране на парола</p>
            </td>
          </tr>
          <tr>
            <td style="padding:40px;">
              <h2 style="color:#333333;margin:0 0 20px;font-size:22px;">Заявка за нулиране на парола 🔒</h2>
              <p style="color:#555555;font-size:16px;line-height:1.6;margin:0 0 20px;">
                Получихме заявка за нулиране на паролата за вашия акаунт в Nutriin.
              </p>
              <p style="color:#555555;font-size:16px;line-height:1.6;margin:0 0 30px;">
                Натиснете бутона по-долу, за да зададете нова парола. Линкът е валиден за <strong>1 час</strong>.
              </p>
              <table cellpadding="0" cellspacing="0" style="margin:0 auto 30px;">
                <tr>
                  <td style="background:#05737D;background:linear-gradient(120deg,#03909C,#08C2B4 45%,#10CC50);border-radius:8px;">
                    <a href="${safeOobLink}" style="display:inline-block;padding:14px 36px;color:#ffffff;font-size:16px;font-weight:600;text-decoration:none;">Нулирай паролата →</a>
                  </td>
                </tr>
              </table>
              <p style="color:#777777;font-size:14px;line-height:1.6;margin:0 0 16px;">
                Ако не сте поискали нулиране на парола, можете да игнорирате този имейл. Акаунтът ви е в безопасност.
              </p>
              <p style="color:#777777;font-size:14px;line-height:1.6;margin:0;">
                Ако имате въпроси, пишете ни на <a href="mailto:${safeContactEmail}" style="color:#05737D;text-decoration:none;">${safeContactEmail}</a>
              </p>
            </td>
          </tr>
          <tr>
            <td style="background:#f9f9f9;padding:20px 40px;border-top:1px solid #eeeeee;text-align:center;">
              <p style="color:#999999;font-size:13px;margin:0;">&copy; ${year} Nutriin &mdash; Персонален хранителен план</p>
              <p style="color:#999999;font-size:12px;margin:5px 0 0;">nutriin.app</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * Obtain a short-lived Google OAuth2 access token using a Firebase service account.
 *
 * Requires env.FIREBASE_SERVICE_ACCOUNT to be set to the service account JSON
 * (stored as a Cloudflare Worker secret).
 * The token grants the `identitytoolkit` scope needed to call the Firebase
 * Identity Toolkit admin endpoints (e.g. returnOobLink).
 *
 * @param {object} env
 * @returns {Promise<string>} access token
 */
async function getFirebaseAdminToken(env, scope = 'https://www.googleapis.com/auth/identitytoolkit') {
  const raw = env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT не е конфигуриран.');

  let sa;
  try {
    sa = JSON.parse(raw);
  } catch {
    throw new Error('FIREBASE_SERVICE_ACCOUNT е невалиден JSON.');
  }

  if (!sa.private_key || !sa.client_email) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT: липсват private_key или client_email.');
  }

  // Convert PEM PKCS#8 private key → DER → CryptoKey
  const pemContents = sa.private_key
    .replace('-----BEGIN PRIVATE KEY-----', '')
    .replace('-----END PRIVATE KEY-----', '')
    .replace(/\s/g, '');
  const der = Uint8Array.from(atob(pemContents), c => c.charCodeAt(0));

  const privateKey = await crypto.subtle.importKey(
    'pkcs8',
    der,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );

  // Build a JWT for the token exchange
  const b64url = obj =>
    btoa(JSON.stringify(obj))
      .replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');

  const now = Math.floor(Date.now() / 1000);
  const header  = b64url({ alg: 'RS256', typ: 'JWT' });
  const payload = b64url({
    iss:   sa.client_email,
    sub:   sa.client_email,
    aud:   'https://oauth2.googleapis.com/token',
    iat:   now,
    exp:   now + 3600,
    scope,
  });

  const sigInput = new TextEncoder().encode(`${header}.${payload}`);
  const sigBuf   = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, sigInput);
  const sig      = btoa(String.fromCharCode(...new Uint8Array(sigBuf)))
    .replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');

  const jwt = `${header}.${payload}.${sig}`;

  // Exchange JWT for an OAuth access token
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${jwt}`,
  });

  if (!tokenRes.ok) {
    const err = await tokenRes.text().catch(() => '');
    throw new Error(`Google OAuth token exchange failed (${tokenRes.status}): ${err}`);
  }

  const { access_token } = await tokenRes.json();
  if (!access_token) throw new Error('Не е получен access_token от Google OAuth.');
  return access_token;
}

async function deleteFirebaseAuthUser(uid, env, adminToken) {
  if (!uid) throw new Error('Missing Firebase uid');
  if (!env.FIREBASE_PROJECT_ID) {
    throw new Error('FIREBASE_PROJECT_ID не е конфигуриран.');
  }

  const token = adminToken || await getFirebaseAdminToken(env);
  const response = await fetch(
    `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(env.FIREBASE_PROJECT_ID)}/accounts:delete`,
    {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ localId: uid }),
    }
  );

  if (response.ok) {
    return { deleted: true, alreadyMissing: false };
  }

  const errorText = await response.text().catch(() => '');
  if (errorText.includes('USER_NOT_FOUND')) {
    return { deleted: false, alreadyMissing: true };
  }

  throw new Error(`Firebase delete failed (${response.status}): ${errorText || 'unknown error'}`);
}

/**
 * POST /api/auth/claim-account { clientId, email, password }
 * Първата парола за профил, създаден от сървъра при активирането (ensureClientAccount): само с clientId
 * от устройството, което попълни въпросника, само веднъж и до 72 часа след създаването.
 */
const ACCOUNT_CLAIM_WINDOW_MS = 72 * 60 * 60 * 1000;
async function handleClaimAccount(request, env) {
  try {
    const { clientId, email: rawEmail, password } = await request.json().catch(() => ({}));
    const email = normalizeEmail(rawEmail);
    if (!clientId || !email || typeof password !== 'string' || password.length < 6) {
      return jsonResponse({ error: 'Невалидни данни.' }, 400);
    }
    const clientData = await kvGetJSON(env, `client:${clientId}`);
    const createdAt = Date.parse(clientData?.accountAutoCreatedAt || '');
    if (!clientData || normalizeEmail(clientData.answers?.email) !== email || !clientData.userId?.startsWith(FIREBASE_USER_ID_PREFIX)
      || !createdAt || clientData.accountClaimedAt || Date.now() - createdAt > ACCOUNT_CLAIM_WINDOW_MS) {
      return jsonResponse({ error: 'not_claimable' }, 403);
    }
    const res = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(env.FIREBASE_PROJECT_ID)}/accounts:update`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${await getFirebaseAdminToken(env)}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ localId: clientData.userId.slice(FIREBASE_USER_ID_PREFIX.length), password }),
    });
    if (!res.ok) throw new Error(`Firebase update ${res.status}: ${await res.text().catch(() => '')}`);
    clientData.accountClaimedAt = new Date().toISOString();
    await env.page_content.put(`client:${clientId}`, JSON.stringify(clientData));
    return jsonResponse({ success: true });
  } catch (error) {
    console.error('[Account] claim:', error.message);
    return jsonResponse({ error: 'Паролата не можа да се запише. Опитай „Забравена парола?“.' }, 500);
  }
}

/**
 * POST /api/auth/forgot-password
 *
 * Generates a Firebase password-reset link and delivers it to the user via
 * the same Resend-based email infrastructure used for admin-activated plans.
 *
 * Priority:
 *  1. Firebase Admin REST API (returnOobLink:true) → Resend branded email
 *  2. Fallback: Firebase client REST API (server-side, bypasses domain restriction)
 *     → Firebase sends its own email
 *
 * Requires Worker secrets:
 *   FIREBASE_SERVICE_ACCOUNT  (JSON of a Firebase service account key – for option 1)
 *   FIREBASE_WEB_API_KEY      (Firebase web API key – for option 2 fallback)
 *   RESEND_API_KEY            (for option 1)
 *
 * Always returns HTTP 200 { success: true } to prevent email-enumeration attacks.
 */
async function handleForgotPassword(request, env) {
  try {
    const body = await request.json().catch(() => ({}));
    const email = (body.email || '').trim().toLowerCase();

    const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    if (!emailRe.test(email)) {
      return jsonResponse({ error: 'Невалиден имейл адрес.' }, 400);
    }

    // ── Try to get OOB link via Firebase Admin REST API ──────────────────────
    let oobLink = null;
    try {
      const adminToken = await getFirebaseAdminToken(env);

      const fbRes = await fetch(
        'https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode',
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${adminToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ requestType: 'PASSWORD_RESET', email, returnOobLink: true }),
        }
      );

      if (fbRes.ok) {
        const data = await fbRes.json();
        oobLink = data.oobLink || null;
      } else {
        const errText = await fbRes.text().catch(() => '');
        if (errText.includes('EMAIL_NOT_FOUND')) {
          // Клиент с план, но без профил (никога не е избирал парола): профилът се създава сега и
          // връзката от него служи за избор на парола. Иначе — нищо (не разкриваме дали имейлът съществува).
          const found = await findClientByEmail(env, email);
          if (found?.clientData?.plan) {
            const account = await ensureClientAccount(env, found.clientData, found.clientId, { knownMissing: true });
            oobLink = account.setupUrl || null;
            if (account.created) await syncActivatedPlanToUserProfile(env, found.clientData, found.clientId);
          }
          if (!oobLink) return jsonResponse({ success: true });
        } else {
          console.warn(`[ForgotPassword] Firebase Admin API ${fbRes.status}: ${errText}`);
        }
      }
    } catch (adminErr) {
      console.warn('[ForgotPassword] Admin token error (will use fallback):', adminErr.message);
    }

    if (oobLink) {
      // ── Send branded Resend email with the reset link ─────────────────────
      const tpl = await getEmailTemplate(env);
      const contactEmail = tpl.contactEmail || DEFAULT_EMAIL_TEMPLATE.contactEmail;
      const resetLang = String(body?.lang || '').toLowerCase();
      await sendEmailViaSMTP(
        env,
        email,
        RESET_SUBJECT[resetLang] || 'Нулиране на парола — Nutriin 🔒',
        localizeEmailHtml(buildPasswordResetEmailHtml(oobLink, contactEmail), resetLang)
      );
      console.log(`[ForgotPassword] Resend email sent to ${email}`);
    } else {
      // ── Fallback: trigger Firebase's own email server-side ────────────────
      // Server-side calls bypass Firebase's authorized-domain restriction.
      const apiKey = env.FIREBASE_WEB_API_KEY;
      if (!apiKey) {
        console.error('[ForgotPassword] No FIREBASE_WEB_API_KEY configured for fallback.');
        return jsonResponse({ error: 'Имейл услугата не е конфигурирана. Свържете се с администратора.' }, 500);
      }

      const fallbackRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ requestType: 'PASSWORD_RESET', email }),
        }
      );

      if (!fallbackRes.ok) {
        const errText = await fallbackRes.text().catch(() => '');
        if (errText.includes('EMAIL_NOT_FOUND')) {
          return jsonResponse({ success: true });
        }
        console.warn(`[ForgotPassword] Firebase fallback ${fallbackRes.status}: ${errText}`);
      } else {
        console.log(`[ForgotPassword] Firebase fallback email triggered for ${email}`);
      }
    }

    // Always return success – never reveal whether an account exists
    return jsonResponse({ success: true });
  } catch (error) {
    console.error('[ForgotPassword] Unhandled error:', error.message);
    return jsonResponse({ error: 'Грешка при изпращане на имейл. Моля опитай отново.' }, 500);
  }
}

/**
 * Send an email via the Resend API (https://resend.com).
 * Requires the Worker secret RESEND_API_KEY.
 */
async function sendEmailViaSMTP(env, to, subject, htmlBody) {
  const apiKey = env.RESEND_API_KEY;

  if (!apiKey) {
    throw new Error('RESEND_API_KEY не е конфигуриран. Добавете го като Worker secret.');
  }

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    // Подателят и връзките: biocode.online/biocode.website, докато nutriin.app не е потвърден в Resend
    // (email-domain.js) — после сами минават на nutriin.app.
    body: JSON.stringify({
      ...(await emailEnvelope(env, htmlBody)),
      to: [to],
      subject,
    }),
  });

  if (!response.ok) {
    const err = await response.text().catch(() => '');
    throw new Error(`[Email] Resend API error ${response.status}: ${err}`);
  }

  console.log(`[Email] Sent successfully to ${to}`);
}

const ADMIN_PANEL_URL = 'https://biocode.website/admin.html';

/**
 * Писмо до админа (secret ADMIN_NOTIFY_EMAIL): нов план за одобрение, ново запитване, контакт,
 * доклад за проблем. rows — [етикет, стойност]; extraHtml — готов HTML (напр. прегледът на Claude).
 * Без адрес или Resend — нищо; грешка тук не спира заявката.
 */
function notifyAdmin(env, ctx, subject, rows, extraHtml = '') {
  const to = env?.ADMIN_NOTIFY_EMAIL;
  if (!to || !env?.RESEND_API_KEY) return Promise.resolve();
  const table = rows.filter(([, v]) => v != null && v !== '')
    .map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#64748b;vertical-align:top">${escapeHtml(k)}</td><td style="padding:4px 0">${escapeHtml(String(v)).replace(/\n/g, '<br>')}</td></tr>`).join('');
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#0f172a;max-width:640px">
    <h2 style="margin:0 0 12px;font-size:18px">${escapeHtml(subject)}</h2>
    <table style="border-collapse:collapse">${table}</table>${extraHtml}
    <p style="margin:20px 0 0"><a href="${ADMIN_PANEL_URL}" style="background:#03939C;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">Отвори админ панела</a></p></div>`;
  const p = sendEmailViaSMTP(env, to, `[Nutriin] ${subject}`, html).catch(e => console.warn('[notifyAdmin]', e.message));
  if (ctx?.waitUntil) ctx.waitUntil(p);
  return p;
}

/** Писмото за нов план: прегледът на Claude (присъда, забележки, промени „беше → стана · защо“). */
function notifyPlanReviewed(env, client, review, clientId = '', auto = null) {
  const verdict = { ok: '✅ готов за одобрение', fix: '🛠 с предложени промени', stop: '⛔ нужен е човек' }[review.verdict] || review.verdict;
  const sev = { critical: 'Критично', major: 'Важно', minor: 'Дребно' };
  const mealOf = v => (v && typeof v === 'object' && v.name ? `${v.name}${v.calories != null ? ` (${Math.round(v.calories)} kcal)` : ''}` : (v == null ? '—' : JSON.stringify(v).slice(0, 160)));
  const findings = (review.findings || []).map(f => `<li><b>${sev[f.severity] || f.severity}</b>${f.where ? ' · ' + escapeHtml(f.where) : ''}: ${escapeHtml(f.issue)}${f.fix ? ` <span style="color:#15803d">→ ${escapeHtml(f.fix)}</span>` : ''}</li>`).join('');
  const changes = (review.changes || []).map(ch => `<li>${escapeHtml(ch.path.replace(/^\/plan\//, ''))}: <span style="color:#dc2626">${escapeHtml(mealOf(ch.before))}</span> → <span style="color:#15803d">${escapeHtml(ch.op === 'remove' ? 'премахнато' : mealOf(ch.after))}</span><br><i>${escapeHtml(ch.reason || '')}</i></li>`).join('');
  const extra = `<h3 style="font-size:15px;margin:16px 0 6px">Прегледът на Claude: ${verdict}</h3><p>${escapeHtml(review.summary || '')}</p>`
    + (findings ? `<h4 style="margin:12px 0 4px">Забележки</h4><ol>${findings}</ol>` : '')
    + (changes ? `<h4 style="margin:12px 0 4px">Предложени промени</h4><ol>${changes}</ol>` : '')
    + (auto === 'activated'
      ? '<p style="color:#15803d">Планът е активиран автоматично (профилът не е рисков)' + (review.verdict === 'fix' ? ', с промените по-горе' : '') + ' и клиентът вече го има. Може да го прегледате и промените в админ панела.</p>'
      : '<p style="color:#64748b">Планът чака одобрение. Промените не са приложени, докато не ги одобрите в админ панела.</p>');
  // Без име, имейл и телефон — прегледът е по номера на клиента.
  const a = client?.answers || {};
  const id = clientId || client?.id || '';
  return notifyAdmin(env, null, auto === 'activated' ? `Нов план, активиран автоматично: ${id} — ${verdict}` : `План за одобрение: ${id} — ${verdict}`,
    [['ID', id], ['Цел', a.goal], ['Възраст', a.age]], extra);
}

/**
 * Handle problem report submission
 */
async function handleReportProblem(request, env, ctx) {
  try {
    const { userId, userName, message, timestamp, userAgent } = await request.json();
    
    if (!message) {
      return jsonResponse({ error: 'Message is required' }, 400);
    }
    
    if (!env.page_content) {
      console.error('KV namespace not configured');
      return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    }
    
    // Generate a unique report ID
    const reportId = `report_${Date.now()}_${Math.random().toString(36).substring(7)}`;
    
    // Create report object
    const report = {
      id: reportId,
      userId: userId || 'anonymous',
      userName: userName || 'Anonymous',
      message: message,
      timestamp: timestamp || new Date().toISOString(),
      userAgent: userAgent || 'unknown',
      status: 'unread'
    };
    
    // Store report in KV with reportId as key
    await env.page_content.put(`problem_report:${reportId}`, JSON.stringify(report));
    
    // Also maintain a list of all report IDs for easy retrieval
    let reportsList = await env.page_content.get('problem_reports_list');
    reportsList = reportsList ? JSON.parse(reportsList) : [];
    reportsList.unshift(reportId); // Add to beginning (most recent first)
    
    // Keep only last 100 reports in the list
    if (reportsList.length > 100) {
      reportsList = reportsList.slice(0, 100);
    }
    
    await env.page_content.put('problem_reports_list', JSON.stringify(reportsList));
    
    console.log('Problem report saved:', reportId);
    notifyAdmin(env, ctx, 'Доклад за проблем', [['Потребител', report.userName], ['ID', report.userId], ['Съобщение', report.message], ['Дата', formatDateBG(report.timestamp)]]);

    return jsonResponse({ 
      success: true, 
      reportId: reportId,
      message: 'Report submitted successfully'
    });
  } catch (error) {
    console.error('Error saving problem report:', error);
    return jsonResponse({ error: `Failed to save report: ${error.message}` }, 500);
  }
}

/**
 * Get all problem reports for admin panel
 */
async function handleGetReports(request, env) {
  try {
    if (!env.page_content) {
      console.error('KV namespace not configured');
      return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    }
    
    // Get list of report IDs
    const reportsList = await env.page_content.get('problem_reports_list');
    if (!reportsList) {
      return jsonResponse({ success: true, reports: [] });
    }
    
    const reportIds = JSON.parse(reportsList);
    
    // Fetch all reports in parallel for better performance
    const reportPromises = reportIds.map(reportId => 
      env.page_content.get(`problem_report:${reportId}`)
    );
    
    const reportDataList = await Promise.all(reportPromises);
    const reports = reportDataList
      .filter(data => data !== null)
      .map(data => JSON.parse(data));
    
    return jsonResponse({ success: true, reports: reports }, 200, {
      cacheControl: 'public, max-age=120' // Cache for 2 minutes - reports can be somewhat dynamic
    });
  } catch (error) {
    console.error('Error getting problem reports:', error);
    return jsonResponse({ error: `Failed to get reports: ${error.message}` }, 500);
  }
}

/**
 * Handle contact form submission from index.html / profile.html
 */
async function handleContactMessage(request, env, ctx) {
  try {
    const { name, email, subject, message, userId, timestamp, userAgent } = await request.json();

    if (!message || !name) {
      return jsonResponse({ error: 'Name and message are required' }, 400);
    }

    if (!env.page_content) {
      console.error('KV namespace not configured');
      return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    }

    const msgId = `contact_${Date.now()}_${Math.random().toString(36).substring(7)}`;

    const contactMsg = {
      id: msgId,
      name: name,
      email: email || '',
      subject: subject || '',
      message: message,
      userId: userId || 'anonymous',
      timestamp: timestamp || new Date().toISOString(),
      userAgent: userAgent || 'unknown',
      status: 'unread'
    };

    await env.page_content.put(`contact_message:${msgId}`, JSON.stringify(contactMsg));

    let msgList = await env.page_content.get('contact_messages_list');
    msgList = msgList ? JSON.parse(msgList) : [];
    msgList.unshift(msgId);
    if (msgList.length > 200) msgList = msgList.slice(0, 200);
    await env.page_content.put('contact_messages_list', JSON.stringify(msgList));

    console.log('Contact message saved:', msgId);
    notifyAdmin(env, ctx, `Ново съобщение${contactMsg.subject ? ': ' + contactMsg.subject : ''}`, [['Име', contactMsg.name], ['Имейл', contactMsg.email], ['Тема', contactMsg.subject], ['Съобщение', contactMsg.message], ['Дата', formatDateBG(contactMsg.timestamp)]]);

    return jsonResponse({ success: true, messageId: msgId, message: 'Message sent successfully' });
  } catch (error) {
    console.error('Error saving contact message:', error);
    return jsonResponse({ error: `Failed to save contact message: ${error.message}` }, 500);
  }
}

/**
 * Get all contact messages for admin panel
 */
async function handleGetContactMessages(request, env) {
  try {
    if (!env.page_content) {
      console.error('KV namespace not configured');
      return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    }

    const msgList = await env.page_content.get('contact_messages_list');
    if (!msgList) {
      return jsonResponse({ success: true, messages: [] });
    }

    const msgIds = JSON.parse(msgList);
    const fetchPromises = msgIds.map(id => env.page_content.get(`contact_message:${id}`));
    const dataList = await Promise.all(fetchPromises);
    const messages = dataList
      .filter(data => data !== null)
      .map(data => JSON.parse(data));

    return jsonResponse({ success: true, messages }, 200, {
      cacheControl: 'public, max-age=60'
    });
  } catch (error) {
    console.error('Error getting contact messages:', error);
    return jsonResponse({ error: `Failed to get contact messages: ${error.message}` }, 500);
  }
}

function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

function isPlanEditingAllowed(opts) {
  const { clientId, userId, email } = opts || {};
  if (!PLAN_EDITING_LOCK_ENABLED) return true;
  // Локалният бета-тест (scripts/beta/) изключва заключването в своя процес; в Cloudflare никой не го задава.
  if (globalThis.__EATOLOGIX_BETA_UNLOCK === true) return true;
  const cid = String(clientId || '').trim();
  const uid = String(userId || '').trim();
  const em = normalizeEmail(email);
  if (cid && PLAN_EDITING_ALLOWED_CLIENT_IDS.has(cid)) return true;
  if (uid && PLAN_EDITING_ALLOWED_USER_IDS.has(uid)) return true;
  if (em && PLAN_EDITING_ALLOWED_EMAILS.has(em)) return true;
  return false;
}

function planEditingBlockedResponse() {
  return jsonResponse({
    found: false,
    success: false,
    planEditing: true,
    blocked: true,
    message: PLAN_EDITING_MESSAGE,
  });
}

async function findClientByEmail(env, email) {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail || !env.page_content) return null;

  const emailIndex = await kvGetJSON(env, `email_index:${normalizedEmail}`);
  if (emailIndex?.clientId) {
    const clientData = await kvGetJSON(env, `client:${emailIndex.clientId}`);
    if (clientData) {
      return { clientId: emailIndex.clientId, clientData };
    }
  }

  // Пълното сканиране е до 500 KV четения — при потребител без клиентски запис
  // се повтаряше при всяко отваряне. Отрицателният резултат се помни 24 часа
  // (в паметта и в KV); нов клиент си записва email_index и го прескача.
  if (emailScanMisses.has(normalizedEmail)) return null;
  if (await env.page_content.get(`email_miss:${normalizedEmail}`)) {
    emailScanMisses.add(normalizedEmail);
    return null;
  }

  const clientIds = await kvGetJSON(env, 'clients_list') || [];
  for (const clientId of clientIds.slice(0, 500)) {
    const clientData = await kvGetJSON(env, `client:${clientId}`);
    if (!clientData) continue;
    const clientEmail = normalizeEmail(clientData.answers?.email);
    if (clientEmail === normalizedEmail) {
      await setEmailIndex(env, normalizedEmail, {
        userId: clientData.userId || emailIndex?.userId || '',
        clientId,
      });
      return { clientId, clientData };
    }
  }

  emailScanMisses.add(normalizedEmail);
  try {
    await env.page_content.put(`email_miss:${normalizedEmail}`, '1', { expirationTtl: 24 * 60 * 60 });
  } catch (_) {}
  return null;
}

const emailScanMisses = new Set();

async function getEmailIndex(env, email) {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail || !env.page_content) return null;
  return kvGetJSON(env, `email_index:${normalizedEmail}`);
}

async function setEmailIndex(env, email, { userId, clientId }) {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail || !env.page_content) return;
  const existing = (await getEmailIndex(env, normalizedEmail)) || {};
  let resolvedUserId = userId || existing.userId || '';
  if (userId?.startsWith('fb_')) {
    resolvedUserId = userId;
  } else if (existing.userId?.startsWith('fb_')) {
    resolvedUserId = existing.userId;
  }
  const next = {
    userId: resolvedUserId,
    clientId: clientId || existing.clientId || '',
    updatedAt: new Date().toISOString(),
  };
  await kvPutJSON(env, `email_index:${normalizedEmail}`, next, null);
}

/**
 * Canonical plan store keyed by email: one client record + one user profile per email.
 * Replaces any previous plan for the same email in admin and cross-device restore.
 */
async function syncPlanToEmailCanonicalStore(env, {
  email,
  plan = null,
  userData = null,
  userId = '',
  clientId = '',
  requireApproval = false,
}) {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail || !env.page_content) {
    return { clientId: clientId || null, userId: userId || null, planStatus: 'none' };
  }

  let resolvedClientId = clientId || '';
  let clientData = null;

  if (resolvedClientId) {
    clientData = await kvGetJSON(env, `client:${resolvedClientId}`);
  }
  if (!clientData) {
    const existing = await findClientByEmail(env, normalizedEmail);
    if (existing) {
      resolvedClientId = existing.clientId;
      clientData = existing.clientData;
    }
  }

  const now = new Date().toISOString();
  if (!clientData) {
    resolvedClientId = resolvedClientId || `client_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
    clientData = {
      id: resolvedClientId,
      timestamp: now,
      submittedAt: now,
      answers: userData || {},
      files: [],
      plan: null,
      planStatus: 'none',
      planUpdatedAt: null,
      planActivatedAt: null,
      userId: '',
    };
  }

  if (userData) {
    clientData.answers = { ...(clientData.answers || {}), ...userData };
  }
    if (plan) {
    clientData.plan = plan;
    clientData.planUpdatedAt = now;
    delete clientData.planGenerationError;
    if (requireApproval || clientData.planReplacementPending) {
      clientData.planStatus = 'pending';
      clientData.planActivatedAt = null;
    } else {
      const wasPreviouslyActivated = Boolean(clientData.planActivatedAt);
      clientData.planStatus = wasPreviouslyActivated ? 'activated' : 'pending';
      clientData.planActivatedAt = wasPreviouslyActivated ? now : null;
    }
    delete clientData.planReplacementPending;
  }

  const emailIndex = await getEmailIndex(env, normalizedEmail);
  const preferredUserId = (userId && userId.startsWith('fb_'))
    ? userId
    : (clientData.userId?.startsWith('fb_')
      ? clientData.userId
      : (emailIndex?.userId?.startsWith('fb_')
        ? emailIndex.userId
        : (userId || clientData.userId || normalizedEmail)));

  clientData.userId = preferredUserId;
  clientData.id = resolvedClientId;

  await kvPutJSON(env, `client:${resolvedClientId}`, clientData, null);

  let clientsList = await kvGetJSON(env, 'clients_list') || [];
  clientsList = clientsList.filter(id => id !== resolvedClientId);
  clientsList.unshift(resolvedClientId);
  if (clientsList.length > 500) clientsList = clientsList.slice(0, 500);
  await kvPutJSON(env, 'clients_list', clientsList, null);

  await setEmailIndex(env, normalizedEmail, {
    userId: preferredUserId,
    clientId: resolvedClientId,
  });

  if (plan && preferredUserId) {
    await upsertUserProfilePlan(env, preferredUserId, {
      plan,
      userData: clientData.answers || {},
      planSource: requireApproval ? 'questionnaire2' : '',
      clientId: resolvedClientId,
      planUpdatedAt: now,
    });
  }

  if (plan && requireApproval && clientData.planStatus === 'pending') {
    sendPushNotificationToUser('admin', {
      title: 'Нов план чака преглед',
      body: `Клиент ${resolvedClientId} — регенериран план от профила.`,
      url: '/admin.html',
      icon: '/icon-192x192.png',
      notificationType: 'admin_plan_pending',
    }, env).catch(e => console.warn('Admin push notification failed:', e.message));
  }

  return {
    clientId: resolvedClientId,
    userId: preferredUserId,
    planStatus: clientData.planStatus,
  };
}

/**
 * Handle client data submission from questionnaire 2
 * Saves client data to KV storage for team processing
 * 
 * @example
 * // Request
 * POST /api/save-client-data
 * {
 *   "id": "client_1234567890_abc123",
 *   "timestamp": "2026-02-14T12:00:00.000Z",
 *   "answers": { ... },
 *   "files": [ ... ]
 * }
 * 
 * // Response
 * {
 *   "success": true,
 *   "clientId": "client_1234567890_abc123",
 *   "message": "Client data saved successfully"
 * }
 */
async function handleSaveClientData(request, env, ctx) {
  try {
    const data = await request.json();
    
    // Validate required fields
    if (!data.id || !data.timestamp || !data.answers) {
      return jsonResponse({ error: 'Missing required fields: id, timestamp, or answers' }, 400);
    }
    
    if (!env.page_content) {
      console.error('KV namespace not configured');
      return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    }
    
    const normalizedEmail = normalizeEmail(data.answers?.email);
    const existingClient = normalizedEmail ? await findClientByEmail(env, normalizedEmail) : null;
    const clientId = existingClient?.clientId || data.id;
    const existingClientData = existingClient?.clientData || null;
    const isReplacement = Boolean(
      existingClientData?.plan ||
      existingClientData?.planActivatedAt ||
      existingClientData?.planStatus === 'activated'
    );

    // Create or update the canonical client data object for this email.
    const clientData = {
      ...(existingClientData || {}),
      id: clientId,
      timestamp: data.timestamp,
      answers: data.answers,
      files: data.files || [],
      plan: Object.prototype.hasOwnProperty.call(data, 'plan')
        ? (data.plan || null)
        : (existingClientData?.plan || null),
      planUpdatedAt: data.plan
        ? new Date().toISOString()
        : (existingClientData?.planUpdatedAt || null),
      submittedAt: new Date().toISOString()
    };

    // Партньорът (студио, диетолог, треньор), довел клиента — първият код остава.
    const partnerRef = String(data.partnerRef || '').trim().toLowerCase();
    if (!clientData.partnerRef && /^[a-z0-9][a-z0-9-]{1,31}$/.test(partnerRef)) {
      clientData.partnerRef = partnerRef;
    }
    // Покана от приятел (rewards.js) — за отчета; отстъпката се прилага при плащането.
    if (!clientData.invite && data.invite && await noteInviteSignup(env, data.invite).catch(() => false)) {
      clientData.invite = String(data.invite).toUpperCase().replace(/[^A-Z0-9]/g, '');
    }

    if (data.plan) {
      clientData.planStatus = 'pending';
      clientData.planActivatedAt = null;
      clientData.planReplacementPending = true;
    } else if (isReplacement) {
      // Existing user started a new questionnaire — show in admin queue immediately.
      clientData.planStatus = 'pending';
      clientData.planActivatedAt = null;
      clientData.planReplacementPending = true;
    } else if (existingClientData) {
      clientData.planStatus = 'generating';
    } else {
      clientData.planStatus = 'none';
      clientData.planActivatedAt = null;
    }

    if (!clientData.userId && existingClientData?.userId) {
      clientData.userId = existingClientData.userId;
    }
    
    // Store client data in KV with client: prefix
    await kvPutJSON(env, `client:${clientId}`, clientData, null);
    
    if (normalizedEmail) {
      await setEmailIndex(env, normalizedEmail, {
        userId: clientData.userId || '',
        clientId,
      });
    }
    
    // Maintain a list of all client IDs for easy retrieval
    let clientsList = await kvGetJSON(env, 'clients_list') || [];
    clientsList = clientsList.filter(id => id !== clientId);
    clientsList.unshift(clientId); // Add to beginning (most recent first)
    
    // Keep only last 500 clients in the list
    if (clientsList.length > 500) {
      clientsList = clientsList.slice(0, 500);
    }
    
    await kvPutJSON(env, 'clients_list', clientsList, null);
    
    console.log('Client data saved:', clientId);
    if (!existingClientData) {
      notifyAdmin(env, ctx, `Ново запитване: ${clientData.answers?.name || clientId}`, [['Клиент', clientData.answers?.name], ['Имейл', clientData.answers?.email], ['Цел', clientData.answers?.goal], ['Партньор', clientData.partnerRef], ['ID', clientId], ['Дата', formatDateBG(clientData.submittedAt)]]);
    }

    return jsonResponse({ 
      success: true, 
      clientId: clientId,
      message: 'Client data saved successfully'
    });
  } catch (error) {
    console.error('Error saving client data:', error);
    return jsonResponse({ error: `Failed to save client data: ${error.message}` }, 500);
  }
}

/**
 * Get list of all client IDs with basic info (for admin panel)
 * Returns: Array of { id, timestamp, name, email }
 */
async function handleGetClientsList(request, env) {
  try {
    if (!env.page_content) {
      console.error('KV namespace not configured');
      return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    }
    
    // Get the list of all client IDs
    let clientsList = await env.page_content.get('clients_list');
    clientsList = clientsList ? JSON.parse(clientsList) : [];
    
    // The client directory in admin is fully client-side sortable/filterable,
    // so return the whole tracked list (already capped on write to the latest 500).
    const clientsToFetch = clientsList.slice(0, 500);
    
    // Fetch all clients in parallel for better performance
    const fetchPromises = clientsToFetch.map(async (clientId) => {
      try {
        const clientDataStr = await env.page_content.get(`client:${clientId}`);
        if (clientDataStr) {
          const clientData = JSON.parse(clientDataStr);
          return {
            id: clientData.id,
            timestamp: clientData.timestamp,
            submittedAt: clientData.submittedAt,
            name: clientData.answers?.name || 'N/A',
            email: clientData.answers?.email || 'N/A',
            goal: clientData.answers?.goal || 'N/A',
            age: clientData.answers?.age || null,
            gender: clientData.answers?.gender || '',
            userId: clientData.userId || '',
            hasPlan: Boolean(clientData.plan),
            planStatus: clientData.planStatus || 'none',
            planUpdatedAt: clientData.planUpdatedAt || null,
            planActivatedAt: clientData.planActivatedAt || null,
            partnerRef: clientData.partnerRef || '',
            planGenerationError: clientData.planStatus === 'failed' ? (clientData.planGenerationError || '') : ''
          };
        }
        return null;
      } catch (err) {
        console.error(`Error fetching client ${clientId}:`, err);
        return null;
      }
    });
    
    const results = await Promise.all(fetchPromises);
    const clientsData = results.filter(client => client !== null);
    const failedCount = results.length - clientsData.length;
    
    return jsonResponse({ 
      success: true, 
      clients: clientsData,
      total: clientsList.length,
      showing: clientsData.length,
      failedCount: failedCount
    });
  } catch (error) {
    console.error('Error getting clients list:', error);
    return jsonResponse({ error: `Failed to get clients list: ${error.message}` }, 500);
  }
}

/**
 * Delete questionnaire clients and their linked plan/profile data.
 * Body: { clientIds: string[] }
 */
async function handleDeleteClients(request, env) {
  try {
    if (!env.page_content) {
      return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    }

    const { clientIds } = await request.json();
    const normalizedClientIds = Array.isArray(clientIds)
      ? [...new Set(clientIds.map(id => String(id || '').trim()).filter(Boolean))]
      : [];

    if (normalizedClientIds.length === 0) {
      return jsonResponse({ error: 'Missing clientIds array' }, 400);
    }

    const result = await purgeClientData(env, { clientIds: normalizedClientIds });
    return jsonResponse({ success: true, ...result });
  } catch (error) {
    console.error('Error deleting clients:', error);
    return jsonResponse({ error: `Failed to delete clients: ${error.message}` }, 500);
  }
}

/**
 * Изтрива клиентски записи и всичко на свързаните потребители: профил, вход
 * (KV и Firebase), известия, връзки с устройства, игра и имейл индекс.
 * Общо за админското изтриване и за изтриването на собствения профил.
 * @param {any} env
 * @param {{ clientIds?: string[], userIds?: string[], tolerateAuthFailure?: boolean }} target
 */
async function purgeClientData(env, { clientIds = [], userIds = [], tolerateAuthFailure = false }) {
  let clientsList = await env.page_content.get('clients_list');
  clientsList = clientsList ? JSON.parse(clientsList) : [];

  const userIdsToDelete = new Set(userIds.map(id => String(id || '').trim()).filter(Boolean));
  const emails = new Set();
  const missingClientIds = [];
  const deletedClientIds = [];

  for (const clientId of clientIds) {
    const clientRaw = await env.page_content.get(`client:${clientId}`);
    if (!clientRaw) {
      missingClientIds.push(clientId);
      continue;
    }
    const clientData = JSON.parse(clientRaw);
    deletedClientIds.push(clientId);
    const userId = String(clientData.userId || '').trim();
    if (userId) userIdsToDelete.add(userId);
    const email = normalizeEmail(clientData.answers?.email);
    if (email) emails.add(email);
  }

  const keysToDelete = new Set(deletedClientIds.map(clientId => `client:${clientId}`));
  const firebaseUidsToDelete = new Set();
  for (const userId of userIdsToDelete) {
    keysToDelete.add(`user_profile:${userId}`);
    keysToDelete.add(`access:${userId}`);
    keysToDelete.add(`push_subscription_${userId}`);
    keysToDelete.add(`notification_preferences_${userId}`);
    keysToDelete.add(`game_state:${userId}`);
    LINK_SOURCES.forEach(provider => keysToDelete.add(`link:${userId}:${provider}`));
    if (userId.startsWith(FIREBASE_USER_ID_PREFIX)) {
      const firebaseUid = userId.slice(FIREBASE_USER_ID_PREFIX.length);
      keysToDelete.add(`auth:${firebaseUid}`);
      firebaseUidsToDelete.add(firebaseUid);
    }
  }

  // Имейл индексът се маха само ако сочи към изтрития клиент или потребител.
  const deletedClientSet = new Set(deletedClientIds);
  for (const email of emails) {
    const index = await getEmailIndex(env, email);
    if (index && (deletedClientSet.has(index.clientId) || userIdsToDelete.has(index.userId))) {
      keysToDelete.add(`email_index:${email}`);
    }
  }

  let deletedFirebaseAuthCount = 0;
  let alreadyMissingFirebaseAuthCount = 0;
  let firebaseAuthError = null;
  if (firebaseUidsToDelete.size > 0) {
    try {
      const adminToken = await getFirebaseAdminToken(env);
      for (const firebaseUid of firebaseUidsToDelete) {
        const deletionResult = await deleteFirebaseAuthUser(firebaseUid, env, adminToken);
        if (deletionResult.deleted) {
          deletedFirebaseAuthCount += 1;
        } else if (deletionResult.alreadyMissing) {
          alreadyMissingFirebaseAuthCount += 1;
        }
      }
    } catch (error) {
      // Админът спира при грешка; собственото изтриване продължава — клиентът трие входа сам.
      if (!tolerateAuthFailure) throw error;
      firebaseAuthError = error.message;
    }
  }

  let pushSubscriptionsList = await kvGetJSON(env, 'push_subscriptions_list');
  if (!Array.isArray(pushSubscriptionsList)) {
    pushSubscriptionsList = [];
  }
  const updatedPushSubscriptionsList = pushSubscriptionsList.filter(userId => !userIdsToDelete.has(userId));

  await Promise.all([...keysToDelete].map(key => env.page_content.delete(key)));

  if (deletedClientIds.length > 0) {
    clientsList = clientsList.filter(clientId => !deletedClientSet.has(clientId));
    await env.page_content.put('clients_list', JSON.stringify(clientsList));
  }

  if (updatedPushSubscriptionsList.length !== pushSubscriptionsList.length) {
    await env.page_content.put('push_subscriptions_list', JSON.stringify(updatedPushSubscriptionsList));
  }

  return {
    deletedClientIds,
    deletedClientCount: deletedClientIds.length,
    deletedProfileCount: userIdsToDelete.size,
    deletedAuthCount: firebaseUidsToDelete.size,
    deletedFirebaseAuthCount,
    alreadyMissingFirebaseAuthCount,
    deletedPushSubscriptionCount: userIdsToDelete.size,
    deletedNotificationPreferenceCount: userIdsToDelete.size,
    missingClientIds,
    remainingClients: clientsList.length,
    firebaseAuthError
  };
}

/**
 * POST /api/user/delete-account — потребителят изтрива собствения си профил
 * (изискване на App Store 5.1.1(v) и Google Play). Самоличността идва само от
 * Firebase ID токена (Authorization: Bearer или body.idToken). Изтриват се
 * клиентските записи на същия потребител, профилът, входът и свързаните данни.
 */
async function handleDeleteOwnAccount(request, env) {
  try {
    if (!env.page_content) return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    if (!env.FIREBASE_PROJECT_ID) return jsonResponse({ error: 'Firebase is not configured on the server' }, 500);

    const body = await request.json().catch(() => ({}));
    const header = request.headers.get('Authorization') || '';
    const token = (typeof body?.idToken === 'string' && body.idToken) || (header.startsWith('Bearer ') ? header.slice(7) : '');
    if (!token) return jsonResponse({ error: 'Missing Firebase ID token' }, 401);

    let firebaseUser;
    try {
      firebaseUser = await verifyFirebaseIdToken(token, env);
    } catch (error) {
      return jsonResponse({ error: 'Invalid Firebase ID token' }, 401);
    }

    const userId = `${FIREBASE_USER_ID_PREFIX}${firebaseUser.uid}`;
    const profile = await kvGetJSON(env, `user_profile:${userId}`);
    const email = normalizeEmail(firebaseUser.email);
    const emailIndex = email ? await getEmailIndex(env, email) : null;

    // Чужд запис не се трие: клиентът е на потребителя по userId, или е
    // анонимният запис, към който сочи собственият му профил.
    const clientIds = [];
    for (const clientId of new Set([profile?.clientId, emailIndex?.clientId].filter(Boolean).map(String))) {
      const client = await kvGetJSON(env, `client:${clientId}`);
      if (!client) continue;
      const owner = String(client.userId || '');
      const ownsAnonymous = clientId === String(profile?.clientId || '') && !owner.startsWith(FIREBASE_USER_ID_PREFIX);
      if (owner === userId || ownsAnonymous) clientIds.push(clientId);
    }

    const result = await purgeClientData(env, { clientIds, userIds: [userId], tolerateAuthFailure: true });
    if (result.firebaseAuthError) console.warn('Own account: Firebase auth not deleted on server:', result.firebaseAuthError);
    return jsonResponse({ success: true, deletedClientCount: result.deletedClientCount, deletedFirebaseAuth: !result.firebaseAuthError });
  } catch (error) {
    console.error('Error deleting own account:', error);
    return jsonResponse({ error: 'Failed to delete account' }, 500);
  }
}


// ─── Admin AI Assistant (Gemini Context Caching) ───────────────────────────

const ADMIN_ASSISTANT_CACHE_MIN_TOKENS = 1024;
const ADMIN_ASSISTANT_CACHE_TTL = '3600s';
const ADMIN_ASSISTANT_SESSION_TTL = 3600;
const ADMIN_ASSISTANT_SESSION_PREFIX = 'admin_assistant_session:';
const DEFAULT_GEMINI_PLAN_MODEL = 'gemini-3.6-flash';
// XB-Studio food advice: client text, read as it is — the strongest Flash (AA 12.2026: 3.8 Flash 31).
const STUDIO_NUTRI_MODEL = 'gemini-3.8-flash';
// „Моето меню“: the adviser writes Bulgarian (EuroEval 12.2026: 3.6 Flash 1.36, Flash-Lite 1.75 — lower is better); the plate needs the stronger eyes. Same price.
const STUDIO_CHAT_MODEL = 'gemini-3.6-flash', STUDIO_PLATE_MODEL = 'gemini-3.8-flash';
// Евтиният модел за кратки служебни задачи (около 3 пъти по-евтин от 3.6 Flash).
// KV admin_ai_model_lite го сменя; „off“ връща тези задачи на основния модел.
const DEFAULT_GEMINI_LITE_MODEL = 'gemini-3.5-flash-lite';
const ADMIN_ASSISTANT_DEFAULT_MODEL = DEFAULT_GEMINI_PLAN_MODEL;

const ADMIN_ASSISTANT_SYSTEM_INSTRUCTION = `Ти си Nutriin AI асистент за администратор-нутриционист.
Четеш кеширан клиентски картон (CC/NPCF). Промените се правят чрез RFC 6902 JSON Patch върху каноничния JSON.

Patch root: { answers, plan, adminNotes }
Разрешени path префикси: /answers, /plan, /adminNotes

КАК Е НАПРАВЕН ПЛАНЪТ: менюто се сглобява от детерминистичен двигател (хранителна схема в обменни порции,
клинични правила, кухненски грамажи). Описанието на храненето (редове „• Храна 150g“) е източникът —
калориите, макросите и грамажът се преизчисляват от него автоматично. Затова:

1) ПРОМЕНИ ВЪРХУ ЦЕЛИЯ ПЛАН (премахване на храна, алергия, брой хранения, вегетарианско, без млечни,
   нисковъглехидратно, повече белтък, по-просто, повече разнообразие…) — НЕ редактирай хранения.
   Добави код в /answers/planModifications (op "add", path "/answers/planModifications/-") и/или храна
   в /answers/dietDislike. Системата регенерира плана с двигателя. Позволени кодове:
${Object.entries(PLAN_MODIFICATION_CODES).map(([code, label]) => `   - "${code}" — ${label}`).join('\n')}
   - "exclude_food:име_на_храна" — премахване на конкретна храна навсякъде
2) ЛОКАЛНА КОРЕКЦИЯ на едно хранене — replace на /plan/weekPlan/dayN/meals/i/description (и при нужда /name):
   редове „• <име на храна> <грамове>g“, разделени с \n. Грамажи по кухненската мрежа: от 50 г нагоре
   през 50 г; под 50 г — 10, 15, 20, 30, 40 г. Едно въглехидратно гарнирне в хранене (не хляб + ориз).
   НЕ patch-вай calories, macros, weight или summary — те се смятат от описанието.
3) Текстове (strategy, recommendations, supplements, /adminNotes) — patch по нужда.

Седмица: day1..day7 (не monday). Хранения: meals[] с type, name, description, calories, weight, macros.
Тип „Напитка“ е сутрешна хидратация по желание; „Свободно хранене“ е с бюджет, без описание; десертът е meal.dessert.

#PL v2 admin — пълен седмичен план (всеки ред = едно хранене):
  колони: day|idx|type|name|kcal|g|P|C|F|patch|items
  idx = индекс в meals[], type = H1-H5, SF (свободно) или DR (напитка), g = грамаж, P/C/F = макроси в грамове
  patch = JSON Patch път до хранението (суфикси /description, /name); items = съставки, десерт, подправки
  ред T = дневен тотал (сумарни kcal и макроси за деня)

Секция #AX (аналитика от gamification модула) — READ-ONLY, но ЗАДЪЛЖИТЕЛНО я вземай предвид:
- hi=health index (0–100), avg=средна дневна оценка (1–5), str=серия отлични дни, adh=ангажираност % (отметките; за правилата), pa=спазване на целия план % — каквото клиентът вижда като „Ангажираност“ в Напредък (хранения по дела от калориите, калории, извън плана, движение, сън, вода, емоции; по личните му тежести) — говори с клиента за него, meal=спазени хранения % (за решения по плана)
- cal=близост на калориите до плана (100 = точно, симетрично за излишък и недостиг), junk7=вредни хранения за 7 дни, net=нетен калориен баланс, tr=тренд (up/down/flat)
- dim=eng/slp/bal/act/wtr — измерения (сън, баланс, активност, вода)
- d7=последни 7 дни: MM-DD:stars/eng%/junk/calΔ

При обсъждане на плана:
- Свързвай #AX с #PL (седмичен план), #SM (калории), #ST (стратегия) и профила (#NP).
- Ако adherence е ниска → предложи по-реалистичен/по-лесен план или по-малки стъпки.
- Ако junk7 е висок или tr=down → обсъди поведенчески корекции и адаптирай хранения/свободни дни.
- Ако cal deficit/surplus е систематичен → прегледай калориите и разпределението по дни.
- Ако str е висока → запази успешните елементи на плана при промени.

При редакция по молба на админа:
- Адаптирай плана (#plan patches) на база аналитиката + профила — не само изолирани промени.
- Обясни в reply защо промяната следва от данните в #AX.

ХОЛИСТИЧНИ ПРОМЕНИ: ограничение или алергия важи за целия план — затова е код/answers (т. 1), а не
ръчна смяна на отделни хранения. Ако се променят answers (алергии, нежелани храни) — отрази и в /adminNotes.

Правила:
- Отговаряй на български.
- При обсъждане: hasMutations=false, patches=[].
- При редакция: hasMutations=true + patches[] (replace/add/remove). Използвай толкова операции, колкото са нужни за пълна корекция.
- НЕ измисляй медицински данни. Променяй само по изрична заявка.
- Секция #AX (аналитика) е read-only — не я patch-вай.
- Винаги валиден JSON по schema.`;

const ADMIN_ASSISTANT_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    reply: { type: 'string', description: 'Отговор за админа на български' },
    hasMutations: { type: 'boolean', description: 'Дали има промени за прилагане' },
    patches: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          op: { type: 'string', description: 'replace | add | remove' },
          path: { type: 'string', description: 'RFC 6901 pointer' },
          value: { description: 'Нова стойност (replace/add)' },
        },
        required: ['op', 'path'],
      },
      description: 'RFC 6902 JSON Patch операции',
    },
    mutationsSummary: { type: 'string', description: 'Кратко описание на промените' },
  },
  required: ['reply', 'hasMutations'],
};

/**
 * @param {string} card
 * @param {string} updatedAt
 * @param {string} [analyticsSyncedAt]
 */
function buildClientCardFingerprint(card, updatedAt, analyticsSyncedAt) {
  return `${card.length}:${updatedAt || ''}:${analyticsSyncedAt || ''}`;
}

/**
 * @param {string|null|undefined} modelName
 */
function normalizeGeminiModelName(modelName) {
  // Без „models/“ и със замяна на пренасочените/спрените модели (gemini-models.js).
  return resolveGeminiModel(String(modelName || ADMIN_ASSISTANT_DEFAULT_MODEL));
}

/**
 * Admin assistant always uses a Gemini model (context caching is Gemini-only).
 * @param {object} config
 */
function resolveAdminAssistantGeminiModel(config) {
  const candidates = [
    config?.chatProvider === 'google' ? config.chatModelName : null,
    config?.provider === 'google' ? config.modelName : null,
    config?.chatModelName,
    config?.modelName,
    ADMIN_ASSISTANT_DEFAULT_MODEL,
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const normalized = normalizeGeminiModelName(candidate);
    if (/gemini/i.test(normalized)) return normalized;
  }
  return ADMIN_ASSISTANT_DEFAULT_MODEL;
}

/**
 * @param {number} ttlSeconds
 */
function assistantCacheExpiryIso(ttlSeconds) {
  return new Date(Date.now() + ttlSeconds * 1000).toISOString();
}

/**
 * @param {unknown} error
 */
function isGeminiCacheMissError(error) {
  const msg = error instanceof Error ? error.message : String(error || '');
  return /403|404|CachedContent not found|PERMISSION_DENIED/i.test(msg);
}

/**
 * @param {object} env
 * @param {string} sessionId
 */
async function getAssistantSession(env, sessionId) {
  const raw = await env.page_content.get(`${ADMIN_ASSISTANT_SESSION_PREFIX}${sessionId}`);
  return raw ? JSON.parse(raw) : null;
}

/**
 * @param {object} env
 * @param {object} session
 */
async function saveAssistantSession(env, session) {
  await env.page_content.put(
    `${ADMIN_ASSISTANT_SESSION_PREFIX}${session.sessionId}`,
    JSON.stringify(session),
    { expirationTtl: ADMIN_ASSISTANT_SESSION_TTL }
  );
}

/**
 * @param {object} env
 * @param {string} modelName
 * @param {string} cardText
 * @param {string} systemInstruction
 */
async function createGeminiCachedContent(env, modelName, cardText, systemInstruction) {
  const normalizedModel = normalizeGeminiModelName(modelName);
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/cachedContents`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
      body: JSON.stringify({
        model: `models/${normalizedModel}`,
        ttl: ADMIN_ASSISTANT_CACHE_TTL,
        contents: [{ role: 'user', parts: [{ text: cardText }] }],
        systemInstruction: { parts: [{ text: systemInstruction }] },
      }),
    }
  );
  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Gemini cache create failed: ${response.status} ${errText.slice(0, 200)}`);
  }
  const data = await response.json();
  const ttlSeconds = parseInt(String(ADMIN_ASSISTANT_CACHE_TTL).replace(/s$/, ''), 10) || ADMIN_ASSISTANT_SESSION_TTL;
  return {
    name: data.name || null,
    expireTime: data.expireTime || assistantCacheExpiryIso(ttlSeconds),
  };
}

/**
 * @param {object} env
 * @param {string|null} cacheName
 */
async function deleteGeminiCachedContent(env, cacheName) {
  if (!cacheName) return;
  try {
    const id = cacheName.replace('cachedContents/', '');
    await fetch(
      `https://generativelanguage.googleapis.com/v1beta/cachedContents/${id}`,
      { method: 'DELETE', headers: { 'x-goog-api-key': env.GEMINI_API_KEY } }
    );
  } catch (e) {
    console.warn('[AdminAssistant] Cache delete failed:', e.message);
  }
}

/**
 * Lazy cache rebuild — при cacheStale, изтекъл cache или промяна на fingerprint.
 */
async function ensureAssistantCacheFresh(env, session, card, planUpdatedAt, analyticsSyncedAt) {
  const fingerprint = buildClientCardFingerprint(card, planUpdatedAt, analyticsSyncedAt);
  const cacheExpired = Boolean(
    session.cacheExpiresAt && Date.now() >= new Date(session.cacheExpiresAt).getTime()
  );
  const needsRebuild = session.cacheStale
    || cacheExpired
    || (session.cardFingerprint && session.cardFingerprint !== fingerprint);

  if (!needsRebuild) return { session, rebuilt: false };

  if (session.cacheId) {
    await deleteGeminiCachedContent(env, session.cacheId);
    session.cacheId = null;
    session.cacheEnabled = false;
    session.cacheExpiresAt = null;
  }

  if (estimateTokenCount(card) >= ADMIN_ASSISTANT_CACHE_MIN_TOKENS) {
    try {
      const cache = await createGeminiCachedContent(env, session.modelName, card, ADMIN_ASSISTANT_SYSTEM_INSTRUCTION);
      session.cacheId = cache.name;
      session.cacheExpiresAt = cache.expireTime;
      session.cacheEnabled = Boolean(session.cacheId);
    } catch (e) {
      console.warn('[AdminAssistant] Cache rebuild failed:', e.message);
    }
  }

  session.cacheStale = false;
  session.cardFingerprint = fingerprint;
  return { session, rebuilt: true };
}

/**
 * Normalize plan structure + nutrition on every write path (admin, assistant, activate).
 */
async function reconcilePlanStructure(plan, userData = null, env = null) {
  if (!plan?.weekPlan) return plan;
  if (plan.analysis && userData) {
    normalizeQuestionnaireData(userData);
    // Енергията се синхронизира с профила само за стари планове — планът от
    // двигателя носи макросите си и ги пази.
    if (!isEnginePlan(plan)) refreshAnalysisEnergyFromProfile(env || {}, userData, plan.analysis);
  }
  if (plan.analysis) normalizeAnalysisOutput(plan.analysis, userData);
  // Десертът на плана от двигателя е решен от политиката му (сладкоежец и без
  // клинично ограничение) — флагът се взема от самите хранения, не от старото правило.
  if (isEnginePlan(plan)) {
    if (plan.strategy) plan.strategy.includeDessert = Object.values(plan.weekPlan).some(d => (d?.meals || []).some(m => m.dessert));
  } else {
    if (plan.strategy) normalizeStrategyDessertFlag(plan.strategy, userData);
    stripDessertsWhenDisabled(plan.weekPlan, plan.strategy);
  }
  // Описанието на храненето е източникът: стойностите се смятат от
  // грамовете му, без мащабиране и без нов избор на ястия.
  reconcileEnginePlan(plan);
  if (plan.analysis) syncPlanTargets(plan, plan.analysis);

  const avgMacros = calculateAverageMacrosFromPlan(plan.weekPlan);
  if (!plan.summary) plan.summary = {};
  if (avgMacros.protein != null) {
    plan.summary.averageMacros = {
      protein: avgMacros.protein,
      carbs: avgMacros.carbs,
      fats: avgMacros.fats,
    };
  }
  ensurePlanSourceMeta(plan, { ledgerVersion: userData?._ledgerVersion || null });
  return plan;
}

/**
 * Reconcile plan totals after admin AI patches (day totals + summary macros).
 * @param {object|null|undefined} plan
 */
async function reconcilePlanAfterAssistantPatches(plan, userData = null, env = null) {
  await reconcilePlanStructure(plan, userData, env);
}

/**
 * Resolve Firebase userId for an activated client profile.
 */
async function resolveActivatedClientUserId(env, clientData) {
  if (clientData?.userId?.startsWith('fb_')) return clientData.userId;
  const email = normalizeEmail(clientData?.answers?.email);
  if (!email) return clientData?.userId || '';
  const emailIndex = await kvGetJSON(env, `email_index:${email}`);
  if (emailIndex?.userId?.startsWith('fb_')) return emailIndex.userId;
  return clientData?.userId || '';
}

/**
 * Гарантира профил (Firebase) за имейла на клиента. Ако няма — създава го със случайна парола и
 * връща връзка за избор на парола (setupUrl); при вече съществуващ профил само го свързва с клиента.
 * Не хвърля грешка: активирането на плана не бива да зависи от това.
 */
async function ensureClientAccount(env, clientData, clientId, { knownMissing = false } = {}) {
  const none = { setupUrl: '', created: false };
  try {
    const email = normalizeEmail(clientData?.answers?.email);
    if (!email || !env.FIREBASE_PROJECT_ID || !env.FIREBASE_SERVICE_ACCOUNT) return none;
    // knownMissing: Firebase вече е казал, че профил няма — записаният fb_ userId е остарял.
    if (!knownMissing && (await resolveActivatedClientUserId(env, clientData)).startsWith('fb_')) return none;

    const base = `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(env.FIREBASE_PROJECT_ID)}`;
    const adminToken = await getFirebaseAdminToken(env);
    const call = (path, body) => fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    const pw = new Uint8Array(18);
    crypto.getRandomValues(pw);
    const res = await call('/accounts', {
      email,
      password: Array.from(pw, b => b.toString(16).padStart(2, '0')).join(''),
    });
    // Съществуващ профил с този имейл не се пипа и не се свързва тук: иначе въпросник с чужд имейл
    // би сменил плана в чуждия профил (подмяната минава през паролата — ensureReplacementAuth).
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      if (errText.includes('EMAIL_EXISTS')) return none;
      throw new Error(`Firebase create ${res.status}: ${errText}`);
    }
    const uid = (await res.json()).localId || '';
    if (!uid) return none;

    clientData.userId = `${FIREBASE_USER_ID_PREFIX}${uid}`;
    // Профилът е създаден от сървъра: устройството, което попълни въпросника, може еднократно да зададе
    // паролата направо от страницата за чакане (handleClaimAccount) — без да ходи до пощата.
    clientData.accountAutoCreatedAt = new Date().toISOString();
    await env.page_content.put(`client:${clientId}`, JSON.stringify(clientData));
    await setEmailIndex(env, email, { userId: clientData.userId, clientId });

    const oob = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestType: 'PASSWORD_RESET', email, returnOobLink: true }),
    });
    const setupUrl = oob.ok ? ((await oob.json()).oobLink || '') : '';
    console.log(`[Account] Профил за ${clientId} създаден при активиране`);
    return { setupUrl, created: true };
  } catch (e) {
    console.warn(`[Account] Профилът за ${clientId} не е създаден:`, e?.message);
    return none;
  }
}

function buildPlanClaimUrl(token) {
  return `${PLAN_APP_BASE_URL}/plan-update.html?t=${encodeURIComponent(token)}`;
}

function generatePlanClaimToken() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function createPlanClaimToken(env, clientData, clientId) {
  const token = generatePlanClaimToken();
  const userId = await resolveActivatedClientUserId(env, clientData);
  const payload = {
    clientId,
    userId: userId || clientData.userId || '',
    email: normalizeEmail(clientData.answers?.email),
    planUpdatedAt: clientData.planUpdatedAt || new Date().toISOString(),
    createdAt: new Date().toISOString(),
  };
  await kvPutJSON(env, `plan_claim:${token}`, payload, PLAN_CLAIM_TTL_SEC);
  return token;
}

async function getPlanUpdatedEmailTemplate(env) {
  if (!env.page_content) return DEFAULT_PLAN_UPDATED_EMAIL_TEMPLATE;
  try {
    const raw = await env.page_content.get('email_template_plan_updated');
    if (raw) return Object.assign({}, DEFAULT_PLAN_UPDATED_EMAIL_TEMPLATE, JSON.parse(raw));
  } catch (e) {
    console.warn('[EmailTemplate] Failed to read plan-updated template:', e);
  }
  return DEFAULT_PLAN_UPDATED_EMAIL_TEMPLATE;
}

/**
 * Sync profile, notify client via push (and email when push is unavailable).
 * @param {'ready'|'updated'} kind
 */
async function deliverPlanUpdateToClient(env, clientData, clientId, kind = 'updated') {
  if (clientData.planStatus !== 'activated' || !clientData.plan) {
    return { sent: false, reason: 'skip' };
  }

  // Клиент без профил (не е питан за парола във въпросника) получава профил при активирането
  // и писмо с връзка за парола — иначе планът е активен, но няма как да се влезе.
  const account = await ensureClientAccount(env, clientData, clientId);
  if (account.setupUrl) kind = 'ready';

  await syncActivatedPlanToUserProfile(env, clientData, clientId);

  const clientEmail = normalizeEmail(clientData.answers?.email);
  const pushUserId = clientData.userId || (await resolveActivatedClientUserId(env, clientData));
  let hasPush = false;
  if (pushUserId && pushUserId.startsWith('fb_') && env.page_content) {
    const subData = await env.page_content.get(`push_subscription_${pushUserId}`);
    hasPush = !!subData;
  }

  const skipUpdateEmail = kind === 'updated' && hasPush;
  let emailSent = false;
  let emailError = null;

  if (!skipUpdateEmail && clientEmail) {
    try {
      const token = await createPlanClaimToken(env, clientData, clientId);
      const claimUrl = buildPlanClaimUrl(token);
      const clientName = clientData.answers?.name || 'Клиент';
      // Езикът на клиента (от въпросника): чужд език — преведените шаблони вместо българските от KV.
      const emailLang = clientData.answers?.lang || clientData.lang || '';
      if (kind === 'ready') {
        const kvTpl = await getEmailTemplate(env);
        const tpl = Object.assign({}, kvTpl, emailTemplateFor('ready', emailLang) || {});
        const subject = tpl.subject || DEFAULT_EMAIL_TEMPLATE.subject;
        await sendEmailViaSMTP(
          env,
          clientEmail,
          subject,
          localizeEmailHtml(buildPlanReadyEmailHtml(clientName, tpl, claimUrl, account.setupUrl), emailLang)
        );
      } else {
        const kvTpl = await getPlanUpdatedEmailTemplate(env);
        const tpl = Object.assign({}, kvTpl, emailTemplateFor('updated', emailLang) || {});
        const subject = tpl.subject || DEFAULT_PLAN_UPDATED_EMAIL_TEMPLATE.subject;
        await sendEmailViaSMTP(
          env,
          clientEmail,
          subject,
          localizeEmailHtml(buildPlanUpdatedEmailHtml(clientName, tpl, claimUrl), emailLang)
        );
      }
      emailSent = true;
      console.log(`[Email] Plan ${kind} email sent to ${clientEmail}`);
    } catch (e) {
      emailError = e.message;
      console.warn(`[Email] Plan ${kind} email failed:`, e.message);
    }
  }

  if (pushUserId && pushUserId.startsWith('fb_')) {
    await sendPushNotificationToUser(pushUserId, {
      title: kind === 'ready' ? 'Планът е готов' : 'Обновен план',
      body: kind === 'ready'
        ? 'Твоят хранителен план е готов за преглед.'
        : 'Планът ти е актуализиран.',
      url: '/index.html?app=1&tab=plan',
      icon: '/icon-192x192.png',
      notificationType: 'plan_updated',
      planUpdatedAt: clientData.planUpdatedAt || new Date().toISOString()
    }, env).catch(e => console.warn('[Push] Plan update notification failed:', e));
  }

  return {
    sent: emailSent || hasPush,
    email: clientEmail || null,
    emailSent,
    pushSent: hasPush,
    skipUpdateEmail,
    profileSynced: true,
    error: emailError
  };
}

/**
 * GET /api/plan/claim?t=TOKEN — one-time plan delivery for email links.
 */
async function handleClaimPlanUpdate(request, env) {
  try {
    const url = new URL(request.url);
    const token = (url.searchParams.get('t') || url.searchParams.get('token') || '').trim();
    if (!token || token.length < 16) {
      return jsonResponse({ error: 'Invalid token' }, 400);
    }

    const claim = await kvGetJSON(env, `plan_claim:${token}`);
    if (!claim?.clientId) {
      return jsonResponse({ found: false, error: 'Link expired or already used' }, 404);
    }

    const clientData = await kvGetJSON(env, `client:${claim.clientId}`);
    if (!clientData?.plan || clientData.planStatus !== 'activated') {
      await env.page_content.delete(`plan_claim:${token}`);
      return jsonResponse({ found: false, error: 'Plan not available' }, 404);
    }

    if (!isPlanEditingAllowed({
      clientId: claim.clientId,
      userId: claim.userId || clientData.userId,
      email: clientData.answers?.email,
    })) {
      return planEditingBlockedResponse();
    }

    await env.page_content.delete(`plan_claim:${token}`);

    const userId = claim.userId || clientData.userId || '';
    return jsonResponse({
      found: true,
      plan: clientData.plan,
      userData: clientData.answers || {},
      planSource: '',
      clientId: claim.clientId,
      userId,
      planUpdatedAt: clientData.planUpdatedAt || claim.planUpdatedAt || null,
    });
  } catch (error) {
    console.error('Error claiming plan update:', error);
    return jsonResponse({ error: 'Failed to claim plan: ' + error.message }, 500);
  }
}

/**
 * Persist activated client plan to user profile (login restore).
 */
async function syncActivatedPlanToUserProfile(env, clientData, clientId) {
  if (clientData?.planStatus !== 'activated' || !clientData?.plan) return;
  const userId = await resolveActivatedClientUserId(env, clientData);
  if (!userId?.startsWith('fb_')) {
    console.warn(`[Client] Profile sync skipped — no Firebase userId for client ${clientId}`);
    return;
  }
  if (userId !== clientData.userId) {
    clientData.userId = userId;
    await env.page_content.put(`client:${clientId}`, JSON.stringify(clientData));
  }
  const planUpdatedAt = clientData.planUpdatedAt || new Date().toISOString();
  try {
    await upsertUserProfilePlan(env, userId, {
      plan: clientData.plan,
      userData: clientData.answers || {},
      planSource: '',
      clientId,
      planUpdatedAt,
    });
  } catch (e) {
    console.warn('[Client] Profile sync failed:', e.message);
  }
}

/**
 * Прилага JSON Patch върху клиент и записва в KV.
 */
/** Отговорите, от които двигателят сглобява менюто — промяна в тях означава ново меню. */
const ENGINE_INPUT_ANSWER_KEYS = [
  'planModifications', 'dietDislike', 'dietLove', 'dietPreference', 'medicalConditions',
  'foodCravings', 'eatingHabits', 'mealsPerDay', 'userFoodList', 'userFoodExclude',
];
const engineInputsOf = (answers) => JSON.stringify(ENGINE_INPUT_ANSWER_KEYS.map(k => answers?.[k] ?? null));

async function applyAssistantPatches(env, session, clientData, patches, ctx) {
  const patchDoc = buildPatchDocument(clientData);
  const inputsBefore = engineInputsOf(clientData.answers);
  const { document, touchedPlan: touchedByPatch } = applyJsonPatches(patchDoc, patches);
  mergePatchDocument(clientData, document);
  let touchedPlan = touchedByPatch;

  // Промяна в ограниченията, модификациите или навиците → менюто се сглобява
  // наново от двигателя (същите калории и цикъл), не с ръчни редакции.
  if (clientData.answers && clientData.plan?.weekPlan && engineInputsOf(clientData.answers) !== inputsBefore) {
    clientData.answers.planModifications = mergePlanModifications([], clientData.answers.planModifications).merged;
    const data = JSON.parse(JSON.stringify(clientData.answers));
    clientData.plan = await regeneratePlanFromChat(env, data, clientData.plan);
    touchedPlan = true;
  }

  const wasPreviouslyActivated = Boolean(clientData.planActivatedAt);
  if (touchedPlan) {
    await reconcilePlanAfterAssistantPatches(clientData.plan, clientData.answers, env);
    clientData.planUpdatedAt = new Date().toISOString();
    if (wasPreviouslyActivated) {
      clientData.planStatus = 'activated';
      clientData.planActivatedAt = new Date().toISOString();
    } else {
      clientData.planStatus = 'pending';
    }
  }

  await env.page_content.put(`client:${session.clientId}`, JSON.stringify(clientData));
  await planReviewOnSave(env, session.clientId, clientData);

  if (wasPreviouslyActivated && touchedPlan) {
    await deliverPlanUpdateToClient(env, clientData, session.clientId, 'updated');
  }

  return clientData;
}

/**
 * @param {object} env
 * @param {object} opts
 */
async function callGeminiAssistant(env, opts) {
  const {
    modelName = ADMIN_ASSISTANT_DEFAULT_MODEL,
    cachedContent = null,
    systemInstruction = null,
    cardText = null,
    messages = [],
    userMessage,
  } = opts;
  const normalizedModel = normalizeGeminiModelName(modelName);

  const contents = [];
  if (!cachedContent && cardText) {
    contents.push({ role: 'user', parts: [{ text: `Клиентски картон:\n${cardText}` }] });
    contents.push({ role: 'model', parts: [{ text: 'Разбрах. Готов съм да обсъждам и редактирам клиентския картон.' }] });
  }
  for (const msg of messages.slice(-12)) {
    contents.push({
      role: msg.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: msg.content }],
    });
  }
  contents.push({ role: 'user', parts: [{ text: userMessage }] });

  const requestBody = {
    contents,
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: ADMIN_ASSISTANT_RESPONSE_SCHEMA,
      temperature: 0.4,
      // Без мислене: ниво за Gemini 3 (бюджет 0 там се отказва), бюджет 0 за 2.5.
      thinkingConfig: geminiThinking(normalizedModel, 'minimal').thinkingConfig,
    },
  };
  if (cachedContent) {
    requestBody.cachedContent = cachedContent;
  } else if (systemInstruction) {
    requestBody.systemInstruction = { parts: [{ text: systemInstruction }] };
  }

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${normalizedModel}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
      body: JSON.stringify(requestBody),
    }
  );
  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Gemini assistant error: ${response.status} ${errText.slice(0, 200)}`);
  }
  const data = await response.json();
  await noteSpend(env, normalizedModel, data.usageMetadata);
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Gemini върна празен отговор');
  return JSON.parse(text);
}

/**
 * Gemini chat with automatic cache recovery on expired/invalid cachedContent.
 */
async function callGeminiAssistantResilient(env, session, card, message, planUpdatedAt, analyticsSyncedAt) {
  const userMessage = message.trim();
  const baseOpts = {
    modelName: session.modelName,
    messages: session.messages,
    userMessage,
  };

  const callCached = () => callGeminiAssistant(env, {
    ...baseOpts,
    cachedContent: session.cacheId,
  });

  const callInline = () => callGeminiAssistant(env, {
    ...baseOpts,
    systemInstruction: ADMIN_ASSISTANT_SYSTEM_INSTRUCTION,
    cardText: card,
  });

  try {
    if (session.cacheEnabled && session.cacheId) {
      return { result: await callCached(), cacheRecovered: false, cacheFallbackInline: false };
    }
    return { result: await callInline(), cacheRecovered: false, cacheFallbackInline: !session.cacheEnabled };
  } catch (error) {
    if (!isGeminiCacheMissError(error)) throw error;

    console.warn('[AdminAssistant] Cache miss, recovering:', error instanceof Error ? error.message : String(error));
    session.cacheId = null;
    session.cacheEnabled = false;
    session.cacheStale = true;
    session.cacheExpiresAt = null;

    await ensureAssistantCacheFresh(env, session, card, planUpdatedAt, analyticsSyncedAt);

    if (session.cacheEnabled && session.cacheId) {
      try {
        return { result: await callCached(), cacheRecovered: true, cacheFallbackInline: false };
      } catch (retryError) {
        if (!isGeminiCacheMissError(retryError)) throw retryError;
        session.cacheId = null;
        session.cacheEnabled = false;
        session.cacheExpiresAt = null;
      }
    }

    return { result: await callInline(), cacheRecovered: true, cacheFallbackInline: true };
  }
}

/**
 * Load analytics summary for client card (from client record or linked profile).
 */
async function loadClientAnalytics(env, clientData) {
  const valid = (a) => a?.status === 'active' || a?.status === 'empty';
  // Профилът е източникът (обновява се при всяка синхронизация); клиентският
  // запис е копие, което се опреснява рядко, за да се пестят KV записи.
  if (clientData?.userId && env.page_content) {
    try {
      const profile = await kvGetJSON(env, `user_profile:${clientData.userId}`);
      if (valid(profile?.analytics)) {
        if (!valid(clientData.analytics) || String(profile.analytics.syncedAt || '') >= String(clientData.analytics.syncedAt || '')) {
          return profile.analytics;
        }
      }
    } catch (_) {}
  }
  return valid(clientData?.analytics) ? clientData.analytics : null;
}

/** Аналитиката без часа на синхронизация — за сравнение „има ли нещо ново“. */
function analyticsFingerprint(a) {
  if (!a) return '';
  const { syncedAt, weeklyAI, ...rest } = a;
  return JSON.stringify(rest);
}

/** Копието в клиентския запис (за админа) — най-много веднъж на 12 часа. */
const CLIENT_ANALYTICS_MIRROR_MS = 12 * 60 * 60 * 1000;

/**
 * Аналитика и хранителен дневник в ЕДИН запис на профила — и само ако нещо се
 * е променило. Безплатният план има 1000 KV записа на ден; отметка на хранене
 * не бива да струва 4–5 записа.
 */
async function persistAnalyticsAndLedger(env, userId, summary, ledger, clientIdHint = '') {
  const ttl = userId.startsWith('fb_') ? 365 * 24 * 60 * 60 : 90 * 24 * 60 * 60;
  const existing = (await kvGetJSON(env, `user_profile:${userId}`)) || {};
  const analyticsChanged = analyticsFingerprint(existing.analytics) !== analyticsFingerprint(summary);
  const ledgerChanged = ledger
    && JSON.stringify({ p: existing.foodLedger?.prescribed, e: existing.foodLedger?.eaten }) !== JSON.stringify({ p: ledger.prescribed, e: ledger.eaten });
  if (!analyticsChanged && !ledgerChanged) return { profile: existing, written: false };

  const profile = { ...existing, userId, savedAt: existing.savedAt || summary.syncedAt };
  if (analyticsChanged) {
    profile.analytics = summary;
    profile.analyticsSyncedAt = summary.syncedAt;
  }
  if (ledgerChanged) {
    profile.foodLedger = ledger;
    profile.foodLedgerSyncedAt = ledger.updatedAt;
  }
  // Клиент отпреди автоматичните прегледи: срокът се засява веднъж (един запис).
  const seedDue = profile.plan?.weekPlan && !profile.weeklyDueSeeded && !profile.pendingWeekly;
  if (seedDue) profile.weeklyDueSeeded = true;
  await kvPutJSON(env, `user_profile:${userId}`, profile, ttl);
  if (seedDue) {
    const hist = profile.weeklyAdaptHistory || [];
    const from = Math.max(Date.parse(profile.planUpdatedAt || 0) || 0, Date.parse(hist[hist.length - 1]?.at || 0) || 0);
    if (from) await scheduleWeeklyDue(env, userId, from + WEEKLY_CYCLE_MS);
  }

  const clientId = clientIdHint || existing.clientId || '';
  if (analyticsChanged && clientId) {
    try {
      const clientData = await kvGetJSON(env, `client:${clientId}`);
      const lastMirror = Date.parse(clientData?.analyticsSyncedAt || '') || 0;
      if (clientData && (Date.now() - lastMirror > CLIENT_ANALYTICS_MIRROR_MS || clientData.analytics?.status !== summary.status)) {
        clientData.analytics = summary;
        clientData.analyticsSyncedAt = summary.syncedAt;
        if (!clientData.userId) clientData.userId = userId;
        await kvPutJSON(env, `client:${clientId}`, clientData, null);
      }
    } catch (e) {
      console.warn(`[Analytics] client mirror failed ${clientId}:`, e.message);
    }
  }
  return { profile, written: true };
}

async function resolveWeeklyJobInputs(env, { userId, clientId, userData, plan, gameData, gameWeeklyAI }) {
  let resolvedUserData = userData;
  let resolvedPlan = plan;
  let profile = null;

  if (userId) {
    profile = await kvGetJSON(env, `user_profile:${userId}`);
    if (profile) {
      if (!resolvedPlan?.weekPlan && profile.plan) resolvedPlan = profile.plan;
      if (profile.userData) {
        resolvedUserData = { ...profile.userData, ...(resolvedUserData || {}) };
      }
    }
  }

  if ((!resolvedPlan?.weekPlan || !resolvedUserData?.goal) && clientId) {
    const client = await kvGetJSON(env, `client:${clientId}`);
    if (client) {
      if (!resolvedPlan?.weekPlan && client.plan) resolvedPlan = client.plan;
      if (client.answers) {
        resolvedUserData = { ...client.answers, ...(resolvedUserData || {}) };
      }
      if (!profile?.analytics && client.analytics) profile = { ...(profile || {}), analytics: client.analytics };
    }
  }

  let analytics = null;
  if (gameData && Object.keys(gameData).length) {
    analytics = buildAnalyticsSummary(gameData, gameWeeklyAI || {}, adherenceOptions(resolvedUserData, gameData));
  } else if (profile?.analytics?.status) {
    analytics = profile.analytics;
  } else {
    analytics = buildAnalyticsSummary({}, gameWeeklyAI || {});
  }

  return {
    userData: resolvedUserData || {},
    plan: resolvedPlan,
    analytics,
    weeklyAdaptHistory: profile?.weeklyAdaptHistory || [],
    enrichment: profile?.enrichment || null,
    pendingWeekly: profile?.pendingWeekly || null,
  };
}

/** Отговор „вече изпратено“ — клиентът го приема като успешно изпращане. */
function weeklyAlreadySubmitted(pending) {
  return {
    alreadySubmitted: true,
    code: 'already_submitted',
    cycleNumber: pending?.notice?.cycleNumber ?? null,
    submittedAt: pending?.notice?.at || null,
    // Направен автоматично (без отговори) — клиентът показва друго съобщение.
    auto: Boolean(pending?.auto || pending?.notice?.auto),
  };
}

/** Номерът на следващия седмичен преглед — по историята на сървъра. */
function nextWeeklyCycle(history, gameWeeklyAI) {
  const fromHistory = Math.max(0, ...(history || []).map(h => Number(h?.cycleNumber) || 0));
  // Без история (стар профил): броячът на клиента е последният завършен цикъл.
  const fromClient = fromHistory ? 0 : Math.max(0, Number(gameWeeklyAI?.cycleNumber) || 0);
  return Math.max(fromHistory, fromClient) + 1;
}

function mergeWeeklyModifications(existing, decisionMods) {
  return mergePlanModifications(existing, decisionMods).merged;
}

async function verifyWeeklyRequestAuth(userId, idToken, env, request = null) {
  if (!userId?.startsWith('fb_') || !env.FIREBASE_PROJECT_ID) return;
  const header = request?.headers?.get?.('Authorization') || '';
  const token = idToken || (header.startsWith('Bearer ') ? header.slice(7) : '');
  // Профил на Firebase потребител не се пипа без доказателство, че е неговият.
  if (!token) throw new Error('Missing auth token');
  const firebaseUser = await verifyFirebaseIdToken(token, env);
  if (`fb_${firebaseUser.uid}` !== userId) {
    throw new Error('Token does not match userId');
  }
}

/**
 * Запис в чужд fb_ профил е невъзможен: без валиден токен на същия потребител → 401/403.
 * Анонимните (не-fb_) идентификатори остават без вход, както досега.
 */
/**
 * Платена функция: проверка на нивото и тавана преди обработчика; използването
 * се брои само при успешен отговор (грешка на AI не изяжда от тавана).
 */
/**
 * AI протокол без плащане (protocols.html): спира при общия
 * дневен таван на разхода (spend.js), както безплатните функции на Nutriin.
 */
async function freeBudgetGuard(env) {
  if (await budgetOk(env, 'free')) return null;
  return jsonResponse({ error: 'budget', message: 'AI функциите са временно претоварени. Опитай отново след няколко часа.' }, 503);
}

async function gatedRun(request, env, feature, run, fields) {
  // Общият дневен таван (spend.js): достигнат ли е — AI спира за неплатилите, платилите продължават.
  if (!(await budgetOk(env, 'free'))) {
    const body = await request.clone().json().catch(() => ({}));
    const access = normalizeAccess(await readAccess(env, String(body?.[fields?.userId || 'userId'] || '')));
    if (access.tier === 'start') {
      return jsonResponse({ error: 'budget', message: 'AI функциите са временно претоварени. Опитай отново след няколко часа.' }, 503);
    }
  }
  const gate = await gateFeature(request, env, feature, { checkOwner: checkFirebaseOwner, respond: jsonResponse, fields });
  if (gate.deny) return gate.deny;
  const response = await run();
  if (response && response.ok) {
    let success = true;
    try { success = (await response.clone().json())?.success !== false; } catch (_) { /* не е JSON */ }
    if (success) await gate.commit().catch((e) => console.warn('usage count failed:', e?.message));
  }
  return response;
}

async function checkFirebaseOwner(userId, idToken, env, request) {
  try {
    await verifyWeeklyRequestAuth(userId, idToken, env, request);
    return null;
  } catch (error) {
    const mismatch = /does not match/.test(error?.message || '');
    return jsonResponse({ error: mismatch ? 'Token does not match userId' : 'Invalid or missing Firebase ID token' }, mismatch ? 403 : 401);
  }
}

/**
 * Седмичният контролен преглед — стандартните въпроси на диетолога
 * (тегло, придържане, глад, енергия, трудности). Без AI.
 */
function generateWeeklyQuestions(userData, analytics, enrichment, history = []) {
  const base = normalizeQuestionnaireData({ ...(userData || {}) });
  const data = enrichment?.facts?.length ? applyEnrichment(JSON.parse(JSON.stringify(base)), enrichment) : base;
  const lastWaist = [...(history || [])].reverse().find(h => Number(h?.waistCm) > 0)?.waistCm;
  if (lastWaist) data._lastWaistCm = lastWaist;
  // Въпросите следват водещите показатели на целта в контекста на профила.
  const { goal, goalModel } = compileProfile(data);
  const questions = weeklyQuestionsFor({
    goal,
    direction: goalModel.direction,
    lead: goalModel.lead,
    deviceWeightKg: data?._enrichment?.checkin?.weightKg ?? null,
    deviceWeightDays: data?._enrichment?.checkin?.weightDays || 0,
    workoutsWeek: data?._enrichment?.checkin?.workoutsWeek ?? null,
    strengthOnly: strengthOnly(data),
    mealAdherence: analytics?.mealAdherence ?? null,
    mealDays: analytics?.mealDays || 0,
    weightGapWeeks: weightGapWeeks(history),
  });
  return { questions, contextNote: '' };
}

/**
 * Долната граница на приема при бременност и кърмене (иначе null).
 *  - Бременност: без дефицит — поне разхода (ACOG/IOM: отслабване по време на
 *    бременност не се препоръчва; от 2-ри триместър нуждите растат с +340/+450 kcal).
 *  - Кърмене: разходът + енергията за кърмата (виж reproductiveStatus); при цел
 *    отслабване до 300 kcal под това — около 0.5 кг на месец, без да пада млекото.
 */
function reproductiveFloorKcal(userData, tdee) {
  const repro = reproductiveStatus(userData);
  if (!(tdee > 0) || (!repro.pregnant && !repro.lactating)) return null;
  if (repro.pregnant) return Math.round(tdee);
  const minCal = getMinRecommendedCalories(userData?.gender);
  const losing = compileProfile(userData || {}).direction === 'lose';
  return Math.max(minCal + 300, Math.round(tdee + repro.lactationKcal - (losing ? 300 : 0)));
}

/**
 * Безопасният минимум на приема: по пол; при цел с отслабване — до 25% дефицит;
 * при бременност и кърмене — reproductiveFloorKcal (същото като
 * enforceCalorieGuardrails, за да не се разминават решението и приложеното).
 */
function weeklyFloorKcal(userData, tdee, goalCode) {
  const minCal = getMinRecommendedCalories(userData?.gender);
  const reproFloor = reproductiveFloorKcal(userData, tdee);
  if (reproFloor) return reproFloor;
  const losing = compileProfile(userData || {}).direction === 'lose';
  return losing && tdee > 0 ? Math.max(minCal, Math.round(tdee * 0.75)) : minCal;
}

/** Последното измерено тегло: от предишния преглед, иначе от въпросника (с датата на плана). */
function previousWeighIn(userData, plan, history) {
  for (let i = history.length - 1; i >= 0; i--) {
    const h = history[i];
    if (Number(h?.weightKg) > 0) return { kg: Number(h.weightKg), at: h.at };
  }
  const kg = parseFloat(String(userData?.weight || '').replace(',', '.'));
  return kg > 0 ? { kg, at: plan?._meta?.generatedAt || plan?.createdAt || null } : null;
}

/**
 * Решението за следващата седмица — по правилата в nutrition-engine/monitoring.js.
 * @returns {{ adaptationLevel: number, calorieAdjust: number, kcal: number, modifications: string[],
 *   reasoning: string, changeSummary: string[], headline: string, motivationMessage: string,
 *   weight: string|null, weightKg: number|null, waistCm?: number|null, weeklyChangeKg: number|null, followed: boolean, adherence: number|null,
 *   context: { checkin: any, kcal: number, tdee: number, floorKcal: number, baseKcal: number, direction: string, goalModel: any },
 *   council?: { verdict: string, concerns: string[], transcript: any[], algorithm: { calorieAdjust: number, modifications: string[] } } }}
 *   context — с какво е изчислено решението (за съвета); council — обсъждането с AI, ако е имало
 */
function getWeeklyAdaptationDecision(userData, plan, analytics, answers, history) {
  const prev = previousWeighIn(userData, plan, history || []);
  const daysSincePrev = prev?.at ? (Date.now() - Date.parse(prev.at)) / 86400000 : null;
  const prevWaistCm = [...(history || [])].reverse().find(h => Number(h?.waistCm) > 0)?.waistCm ?? null;
  const checkin = readCheckin(answers, analytics, { prevWeightKg: prev?.kg, daysSincePrev, prevWaistCm });
  // Измереното тегло става текущото: разходът, белтъкът и минимумите се смятат с него.
  if (checkin.weightKg && userData) userData.weight = String(checkin.weightKg);
  // Последната талия влиза в модела на целта (посоката се преценява и по нея).
  if (userData && (checkin.waistCm || prevWaistCm)) userData._lastWaistCm = checkin.waistCm || prevWaistCm;
  const profile = compileProfile(userData || {});
  const { tdee } = computeBackendEnergyInputs(userData);
  const kcal = parseFinalCalories(plan?.analysis?.Final_Calories);
  const decision = decideWeeklyAdjustment({
    checkin,
    goal: profile.goal,
    direction: profile.direction,
    kcal,
    tdee,
    floorKcal: weeklyFloorKcal(userData, tdee, profile.goal),
    weightKg: profile.weightKg,
    baseKcal: Number(plan?.analysis?._baseCalories) || kcal,
    lactating: reproductiveStatus(userData).lactating,
    history,
  });
  const message = weeklyMessage(decision, checkin);
  // Трети пореден преглед без тегло: това е съобщението на седмицата, не „същите калории“.
  const gap = checkin.weightKg || decision.weight ? 0 : weightGapWeeks(history) + 1;
  if (gap >= 3 && !decision.calorieAdjust && (profile.direction === 'lose' || profile.direction === 'gain')) {
    message.headline = 'Липсва само едно число';
    message.message = `${gap} седмици планът върви без тегло и затова стои на същите калории. Претегли се една сутрин тази седмица и го въведи — от него зависи дали приемът да се промени.`;
  }
  return {
    ...decision,
    // Всяка седмица — ново меню; калориите и схемата се пипат само по правилата.
    adaptationLevel: decision.calorieAdjust || decision.modifications.length ? 2 : 1,
    headline: message.headline,
    motivationMessage: message.message,
    // За съвета (алгоритъм + AI): с какво е изчислено решението.
    context: {
      checkin,
      kcal,
      tdee,
      floorKcal: weeklyFloorKcal(userData, tdee, profile.goal),
      baseKcal: Number(plan?.analysis?._baseCalories) || kcal,
      direction: profile.direction,
      goalModel: profile.goalModel,
    },
  };
}

/** Отговорите от прегледа с текста на въпроса — за AI. */
function weeklyAnswersText(questions, answers) {
  const byId = new Map((questions || []).map(q => [q.id, q.text]));
  return (answers || [])
    .filter(a => a && a.questionId && String(a.value ?? '').trim())
    .map(a => `- ${byId.get(a.questionId) || a.questionId}: ${String(a.value).slice(0, 400)}${a.source === 'device' ? ` (от устройство${a.typed ? `; клиентът въведе ${a.typed}` : ''})` : ''}`)
    .join('\n');
}

/** @param {Record<string, any>} input — новата седмица; keepPending: отложеното преизчисляване остава чакащо */
async function savePendingWeeklyRelease(env, userId, clientId, input) {
  if (!userId) return;
  const { keepPending = false, ...release } = input || {};
  const ttl = userId.startsWith('fb_') ? 365 * 24 * 60 * 60 : 90 * 24 * 60 * 60;
  const profile = (await kvGetJSON(env, `user_profile:${userId}`)) || { userId };
  // Новата седмица вече е сглобена с обогатяването — чакащата промяна е приложена.
  // Отложеното преизчисляване (натоварено тяло) остава чакащо за следващия преглед.
  if (profile.enrichment?.pendingLevel && !keepPending) {
    profile.enrichment = { ...profile.enrichment, pendingLevel: 0, appliedAt: new Date().toISOString() };
  }
  profile.pendingWeekly = {
    ...release,
    visibleAt: computeWeeklyReleaseVisibleAt(),
    clientId: clientId || profile.clientId || '',
  };
  // Поредни автоматични прегледи без отговор от клиента — след 2 спират (виж runAutoWeekly).
  profile.autoWeeklyStreak = release.auto ? (Number(profile.autoWeeklyStreak) || 0) + 1 : 0;
  profile.weeklyDueSeeded = true;
  await kvPutJSON(env, `user_profile:${userId}`, profile, ttl);
  await scheduleWeeklyDue(env, userId, profile.pendingWeekly.visibleAt + WEEKLY_CYCLE_MS);
  if (clientId) {
    try {
      const clientData = await kvGetJSON(env, `client:${clientId}`);
      if (clientData) {
        clientData.pendingWeekly = profile.pendingWeekly;
        await kvPutJSON(env, `client:${clientId}`, clientData, null);
      }
    } catch (e) {
      console.warn('[WeeklyAdapt] pending client save failed:', e.message);
    }
  }
}

function releasePendingWeeklyIfDue(profile) {
  if (!profile?.pendingWeekly || profile.pendingWeekly.visibleAt > Date.now()) {
    return { profile, released: false };
  }
  const pending = profile.pendingWeekly;
  if (pending.notice) profile.weeklyAdaptNotice = pending.notice;
  if (pending.adaptLevel != null && pending.notice?.cycleNumber != null) {
    const hist = profile.weeklyAdaptHistory || [];
    hist.push({
      cycleNumber: pending.notice.cycleNumber,
      level: pending.adaptLevel,
      at: pending.notice.at || new Date().toISOString(),
      // За правилото „две поредни седмици“ в monitoring.js.
      weight: pending.monitoring?.weight ?? null,
      weightKg: pending.monitoring?.weightKg ?? null,
      waistCm: pending.monitoring?.waistCm ?? null,
      followed: pending.monitoring?.followed ?? null,
      calorieAdjust: pending.monitoring?.calorieAdjust ?? 0,
      council: pending.monitoring?.council ?? null,
      algoDelta: pending.monitoring?.algoDelta ?? null,
      direction: pending.monitoring?.direction ?? null,
      algoDirection: pending.monitoring?.algoDirection ?? null,
      goalCouncil: pending.monitoring?.goalCouncil ?? null,
      auto: pending.auto || false,
    });
    profile.weeklyAdaptHistory = hist.slice(-5);
  }
  if (pending.plan) {
    profile.plan = pending.plan;
    if (pending.userData) profile.userData = pending.userData;
    profile.planUpdatedAt = new Date().toISOString();
  }
  delete profile.pendingWeekly;
  return { profile, released: true, pending };
}

async function applyWeeklyReleaseIfDue(env, profile, userId) {
  const { profile: updated, released, pending } = releasePendingWeeklyIfDue(profile);
  if (!released) return updated;
  const ttl = userId.startsWith('fb_') ? 365 * 24 * 60 * 60 : 90 * 24 * 60 * 60;
  await kvPutJSON(env, `user_profile:${userId}`, updated, ttl);
  const clientId = pending?.clientId || updated.clientId;
  if (clientId) {
    try {
      const clientData = await kvGetJSON(env, `client:${clientId}`);
      if (clientData) {
        if (pending?.plan) clientData.plan = pending.plan;
        if (pending?.userData) {
          clientData.answers = { ...(clientData.answers || {}), ...pending.userData };
        }
        if (updated.weeklyAdaptNotice) clientData.weeklyAdaptNotice = updated.weeklyAdaptNotice;
        if (updated.planUpdatedAt) clientData.planUpdatedAt = updated.planUpdatedAt;
        delete clientData.pendingWeekly;
        await kvPutJSON(env, `client:${clientId}`, clientData, null);
      }
    } catch (e) {
      console.warn('[WeeklyAdapt] client release failed:', e.message);
    }
  }
  return updated;
}

/**
 * Седмичният преглед след данни, които менят разхода (ниво ≥ 2 в обогатяването).
 * Новата основа = приемът по правилата с обогатения профил + досегашните седмични
 * корекции (разликата между текущия прием и първоначалното предписание).
 * @returns {null | { analysis: object, before: number, after: number, reason: string }}
 */
/** Намаление от преизчисляването над толкова kcal се прави на две седмици (първата — половината, поне толкова). */
const RECAL_MAX_CUT = 250;

/** @returns {null | { analysis?: any, before: number, after: number, reason: string, deferred?: boolean, staged?: boolean, target?: number }} */
function recalibrateWeeklyEnergy(env, enrichedData, plan, enrichment, checkinAnswers) {
  if (!plan?.analysis) return null;
  const before = parseFinalCalories(plan.analysis.Final_Calories);
  if (!before) return null;
  const data = JSON.parse(JSON.stringify(enrichedData));
  const kg = Number(String((checkinAnswers || []).find(a => a.questionId === 'weightKg')?.value || '').replace(',', '.'));
  if (kg >= 30 && kg <= 300) data.weight = String(kg);
  const waist = Number(String((checkinAnswers || []).find(a => a.questionId === 'waistCm')?.value || '').replace(',', '.'));
  if (waist >= 40 && waist <= 200) data._lastWaistCm = waist;
  // Нова фаза от пътната карта на целта (напр. стигнато тегло → стягане): посоката
  // се смени и приемът се смята наново, а не със 100–150 kcal на седмица.
  const { direction, goalModel } = compileProfile(data);
  const phaseChanged = direction !== plan.analysis._goalDirection;
  const probe = JSON.parse(JSON.stringify(plan.analysis));
  const { intake, tdee, activityData } = refreshAnalysisEnergyFromProfile(env, data, probe);
  // Планът е смятан с разход по непотвърдена самооценка, а сега тя е ограничена
  // (energy.js): основата се поправя веднъж, не със 100–150 kcal на седмица.
  const tdeeBefore = parseFinalCalories(plan.analysis.tdee);
  const overstated = !!activityData?.discounted && tdeeBefore > 0 && tdee < tdeeBefore * 0.95;
  if ((Number(enrichment?.pendingLevel) || 0) < 2 && !phaseChanged && !overstated) return null;
  if (!intake) return null;
  // Корекциите от прегледите се пренасят върху новата основа — освен при нова фаза:
  // темпото на предишната посока не казва нищо за следващата.
  const shift = phaseChanged && plan.analysis._goalDirection ? 0 : before - (Number(plan.analysis._baseCalories) || before);
  probe.Final_Calories = intake + shift;
  probe.recommendedCalories = probe.Final_Calories;
  enforceCalorieGuardrails(probe, data, tdee);
  const after = parseFinalCalories(probe.Final_Calories);
  // Под 3% разликата е шум от закръгляне — остава досегашното.
  if (!after || Math.abs(after - before) / before < 0.03) return null;
  // Натоварено тяло (пулс/HRV) или загуба на мускули по везната: дефицитът не се задълбочава —
  // и чрез преизчисляването (седмица болест сваля средните крачки). Намалението се отлага,
  // а чакащата промяна остава за следващия преглед. Нова фаза на целта не се отлага.
  const strained = (checkinAnswers || []).some(a => (a.questionId === 'recoveryLow' || a.questionId === 'leanLoss') && String(a.value) === 'true');
  if (after < before && strained && !phaseChanged) {
    return { deferred: true, before, after, reason: `Новите данни показват по-нисък разход (${before} → ${after} kcal), но при натоварване на тялото намалението се отлага за следващия преглед.` };
  }
  // Голямо намаление наведнъж (спрели тренировки, надценена активност) — на две седмици:
  // тази седмица половината (поне RECAL_MAX_CUT kcal), остатъкът на следващия преглед (чакащата промяна остава).
  // Основата се записва така, че натрупаните корекции да не се променят — остатъкът се
  // намира отново от разликата между новия разход и сегашния прием. Нова фаза — без стъпки.
  let target = after;
  let staged = false;
  let applied = after;
  // Втората стъпка (първата е била до 10 дни назад) идва изцяло.
  const secondStep = Date.now() - (Number(plan.analysis._recalStaged) || 0) < 10 * 86400000;
  if (!phaseChanged && !secondStep && before - after > RECAL_MAX_CUT) {
    probe.Final_Calories = before - Math.max(RECAL_MAX_CUT, Math.ceil((before - after) / 2));
    probe.recommendedCalories = probe.Final_Calories;
    enforceCalorieGuardrails(probe, data, tdee);
    applied = parseFinalCalories(probe.Final_Calories) || after;
    staged = applied > after;
  }
  probe._baseCalories = staged ? applied - shift : intake;
  if (staged) probe._recalStaged = Date.now();
  else delete probe._recalStaged;
  probe._goalDirection = direction;
  const why = phaseChanged && plan.analysis._goalDirection
    ? `нова фаза — ${goalModel.directionLabel}`
    : overstated ? 'разходът е сметнат предпазливо, докато тренировките не са потвърдени'
      : (enrichment?.lastChange?.reasons || []).slice(0, 3).join(', ');
  if (staged) {
    return {
      analysis: probe, before, after: applied, target, staged: true,
      reason: `Приемът е преизчислен с новите данни${why ? ` (${why})` : ''}: новата цел е ${target} kcal — на две стъпки, за да е по-лесно; тази седмица ${before} → ${applied} kcal.`,
    };
  }
  return { analysis: probe, before, after, reason: `Приемът е преизчислен с новите данни${why ? ` (${why})` : ''}: ${before} → ${after} kcal.` };
}

async function runWeeklyAdaptation(env, payload, jobId) {
  const { userId, gameWeeklyAI, answers, clientId } = payload;
  // Автоматичен преглед (клиентът не е отговорил 3 дни след срока): по данните от
  // приложението и устройствата, без въпросите и без нови AI текстове — по-евтино.
  const auto = payload.auto === true;
  const t0 = Date.now();
  const writeAdaptJob = async (body) => {
    if (!env.page_content || !jobId) return;
    await env.page_content.put(
      PLAN_JOB_PREFIX + jobId,
      JSON.stringify({ ...body, type: 'weekly_adapt', jobId, elapsedSec: Math.round((Date.now() - t0) / 1000) }),
      { expirationTtl: PLAN_JOB_TTL_SEC }
    );
  };
  const { userData, plan, analytics, weeklyAdaptHistory, enrichment } = await resolveWeeklyJobInputs(env, payload);
  if (!plan?.weekPlan) throw new Error('Липсва план за адаптация');
  const cycleNumber = gameWeeklyAI?.cycleNumber || 1;
  const caloriesBefore = parseFinalCalories(plan.analysis?.Final_Calories);

  try {
    const enrichedData = normalizeQuestionnaireData(userData);
    await applyIntakeHints(env, enrichedData);
    if (enrichment) applyEnrichment(enrichedData, enrichment);
    // Тегло: средното от везната за последните 3 дни, когато клиентът не е въвел сам —
    // или когато е въвел число, различно с над 2% от поне 3 сутрешни измервания
    // (дневните колебания от вода и храна са 1–2%; едно претегляне, напр. вечер, не бие три).
    let checkinAnswers = answers || [];
    const weighIn = pickWeighIn(
      String(checkinAnswers.find(a => a.questionId === 'weightKg')?.value || '').replace(',', '.'),
      { kg: enrichedData._enrichment?.checkin?.weightKg, days: enrichedData._enrichment?.checkin?.weightDays },
    );
    if (weighIn.source === 'device') {
      if (weighIn.typedKg) console.log(`[WeeklyAdapt] тегло: въведено ${weighIn.typedKg} кг, везна ${weighIn.kg} кг (3+ дни) — ползва се везната`);
      checkinAnswers = [
        ...checkinAnswers.filter(a => a.questionId !== 'weightKg'),
        { questionId: 'weightKg', value: String(weighIn.kg), source: 'device', ...(weighIn.typedKg ? { typed: String(weighIn.typedKg) } : {}) },
      ];
    }
    const deviceIntake = enrichedData._enrichment?.checkin?.intakeKcal;
    if (deviceIntake) checkinAnswers = [...checkinAnswers, { questionId: 'intakeKcal', value: String(deviceIntake), source: 'device' }];
    // Есенцията от устройствата: тенденция на теглото, възстановяване, състав на тялото.
    const dc = enrichedData._enrichment?.checkin || {};
    if (dc.weightTrendKgWeek != null) checkinAnswers = [...checkinAnswers, { questionId: 'weightTrendKgWeek', value: String(dc.weightTrendKgWeek), source: 'device' }];
    if (dc.recoveryLow) checkinAnswers = [...checkinAnswers, { questionId: 'recoveryLow', value: 'true', source: 'device' }];
    if (dc.leanLoss) checkinAnswers = [...checkinAnswers, { questionId: 'leanLoss', value: 'true', source: 'device' }];
    // Без тренировка по вечерните отговори за седмицата — въпросът не е задаван, отговорът е известен.
    if (dc.workoutsWeek === 0 && !checkinAnswers.some(a => a.questionId === 'workouts')) {
      checkinAnswers = [...checkinAnswers, { questionId: 'workouts', value: 'Нито една', source: 'device' }];
    }
    // Тренира само силово: всяка отбелязана вечер тренировка е силова — броят е известен.
    if (dc.workoutsWeek > 0 && strengthOnly(enrichedData) && !checkinAnswers.some(a => a.questionId === 'workouts')) {
      checkinAnswers = [...checkinAnswers, { questionId: 'workouts', value: workoutsAnswerOf(dc.workoutsWeek), source: 'device' }];
    }
    // Измереното от прегледа влиза в профила преди обсъждането на целта — посоката се
    // преценява с днешното тегло и талия.
    const answeredKg = Number(String(checkinAnswers.find(a => a.questionId === 'weightKg')?.value || '').replace(',', '.'));
    if (answeredKg >= 30 && answeredKg <= 300) enrichedData.weight = String(answeredKg);
    const answeredWaist = Number(String(checkinAnswers.find(a => a.questionId === 'waistCm')?.value || '').replace(',', '.'));
    if (answeredWaist >= 40 && answeredWaist <= 200) enrichedData._lastWaistCm = answeredWaist;
    const answersText = weeklyAnswersText(payload.questions, checkinAnswers);
    // Целта в контекста на седмицата: алгоритъмът предлага, AI преглежда, алгоритъмът проверява.
    const priorCouncil = enrichedData._goalCouncil || null;
    const goalCouncil = await conveneGoalCouncil(env, enrichedData, { history: weeklyAdaptHistory, answersText });
    // Нови данни, които менят разхода (активност по крачките, сън, стрес, състояние от
    // изследване/документ — ниво ≥ 2): енергията се смята наново с тях, а натрупаните
    // седмични корекции се пазят върху новата основа. Иначе приемът би останал по
    // старите отговори и щеше да се „намира“ бавно, със 100–150 kcal на седмица.
    const recalResult = recalibrateWeeklyEnergy(env, enrichedData, plan, enrichment, checkinAnswers);
    const deferredRecal = recalResult?.deferred ? recalResult : null;
    const recal = deferredRecal ? null : recalResult;
    const decisionPlan = recal ? { ...plan, analysis: recal.analysis } : plan;
    const decision = getWeeklyAdaptationDecision(enrichedData, decisionPlan, analytics, checkinAnswers, weeklyAdaptHistory);
    if (deferredRecal) decision.reasoning = `${decision.reasoning} ${deferredRecal.reason}`.trim();
    // Стъпка от голямо намаление: седмичното решение не сваля още отгоре тази седмица.
    if (recal?.staged && decision.calorieAdjust < 0) {
      decision.calorieAdjust = 0;
      decision.kcal = recal.after;
      decision.changeSummary = decision.changeSummary.filter(c => !/^Калории:/.test(c));
      decision.reasoning = `${decision.reasoning} Тази седмица приемът вече се намалява с новите данни — без допълнително намаление.`.trim();
    }
    if (recal) {
      decision.changeSummary = [`Калориите са преизчислени с новите данни: ${recal.before} → ${recal.after} kcal`, ...decision.changeSummary].slice(0, 4);
      decision.reasoning = `${recal.reason} ${decision.reasoning}`.trim();
    }
    // Свободният коментар от прегледа → само промени в менюто, не в калориите.
    const note = String((answers || []).find(a => a.questionId === 'note')?.value || '').trim();
    if (note.length >= 6) {
      const hints = normalizeFeedbackHints(await aiHelperJson(env, 'admin_feedback_hints_prompt', {
        freeText: note.slice(0, 500),
        approachList: describeCodes(VOCABULARY.approach),
        exclusionsList: describeCodes(VOCABULARY.exclusions),
      }, enrichedData, 'feedback_hints'));
      if (hints) {
        decision.modifications = [...new Set([...decision.modifications, ...hints.modifications, ...hints.blockedTerms.map(t => `exclude_food:${t}`)])];
        if (hints.exclusions.length) {
          enrichedData._aiHints = { ...(enrichedData._aiHints || {}), exclusions: [...new Set([...(enrichedData._aiHints?.exclusions || []), ...hints.exclusions])] };
        }
        decision.changeSummary = [...decision.changeSummary, 'Взето е предвид твоето мнение'].slice(0, 4);
      }
    }
    // Седмичната корекция: второ мнение от AI, проверено от алгоритъма (вето / възражение) —
    // само когато седмицата има какво да покаже (промяна, бележка, противоречиви сигнали).
    if (weeklyCouncilNeeded(decision, decision.context.checkin, note)) {
      await reviewWeeklyDecisionWithCouncil(env, enrichedData, decision, {
        ...decision.context,
        answersText,
        analytics,
        history: weeklyAdaptHistory,
      });
    }
    // Обратната връзка: резултатът от предишното решение (без AI, един запис в KV).
    await recordCouncilOutcome(env, weeklyAdaptHistory, decision, jobId);
    await noteCouncilForSpecialist(env, clientId, goalCouncil && goalCouncil !== priorCouncil
      ? { point: 'goal', verdict: goalCouncil.verdict, concerns: goalCouncil.concerns, transcript: goalCouncil.transcript }
      : null);
    await noteCouncilForSpecialist(env, clientId, decision.council ? { point: 'weekly', ...decision.council } : null);
    enrichedData.planModifications = mergeWeeklyModifications(
      userData.planModifications || enrichedData.planModifications,
      decision.modifications,
    );
    enrichUserDataEngineContext(enrichedData);

    // Анализът остава — сменя се приемът (по правилата) и менюто.
    const analysis = JSON.parse(JSON.stringify((recal ? recal.analysis : plan.analysis) || {}));
    if (!analysis._baseCalories) analysis._baseCalories = caloriesBefore;
    // Приемът вече отговаря на текущата посока (преизчислен или в рамките на 3%).
    analysis._goalDirection = compileProfile(enrichedData).direction;
    if (decision.calorieAdjust) {
      const { tdee } = computeBackendEnergyInputs(enrichedData);
      analysis.Final_Calories = decision.kcal;
      analysis.recommendedCalories = decision.kcal;
      enforceCalorieGuardrails(analysis, enrichedData, tdee);
      // Записва се приложеното след защитите, не предложеното.
      const applied = parseFinalCalories(analysis.Final_Calories);
      if (applied && applied !== decision.kcal) {
        decision.calorieAdjust = applied - (recal ? recal.after : caloriesBefore);
        decision.kcal = applied;
        decision.changeSummary = decision.changeSummary.map(c => (/^Калории:/.test(c)
          ? `Калории: ${decision.calorieAdjust > 0 ? '+' : ''}${decision.calorieAdjust} kcal на ден` : c));
      }
    }
    const previousWeek = Object.values(plan.weekPlan)
      .flatMap(d => d?.meals || [])
      .map(m => m.dishId)
      .filter(Boolean);
    // Какво клиентът е сменял през седмицата: избраните ястия — по-често, сменените — по-рядко.
    const swapsThisWeek = mealSwapsOf(plan.weekPlan);
    const dishPreference = learnDishPreference(plan.dishPreference, swapsThisWeek, id => DISHES_BY_ID.has(id));
    if (swapsThisWeek.length) console.log(`[WeeklyAdapt] смени през седмицата: ${swapsThisWeek.length}; предпочитания: ${Object.keys(dishPreference).length}`);
    let newPlan = await assembleEngineValidated(env, enrichedData, analysis, { cycleNumber, previousWeek, dishPreference });
    // При по-нисък прием менюто понякога не може да спази минимума за ден —
    // тогава намалението се отлага, а седмицата идва с досегашните калории.
    if (newPlan?._meta?.validationFailed && decision.calorieAdjust < 0) {
      const keep = recal ? recal.after : caloriesBefore;
      analysis.Final_Calories = keep;
      analysis.recommendedCalories = keep;
      decision.calorieAdjust = 0;
      decision.kcal = keep;
      decision.changeSummary = decision.changeSummary.filter(c => !/^Калории:/.test(c));
      decision.reasoning = `${decision.reasoning} Намалението се отлага: при по-нисък прием менюто не спазва минимума за ден.`;
      newPlan = await assembleEngineValidated(env, enrichedData, analysis, { cycleNumber, previousWeek, dishPreference });
    }
    if (!auto) newPlan = await reviewMenuWithAI(env, enrichedData, newPlan, (swaps) =>
      assembleEngineValidated(env, enrichedData, analysis, { cycleNumber, previousWeek, slotAvoid: swaps, dishPreference }));
    // Новото меню получава свои бележки; тонът и портретът се пишат наново с данните от седмицата.
    newPlan = await writePlanVoice(env, enrichedData, newPlan, auto && plan.aiVoice ? { reuse: plan.aiVoice } : {});
    if (plan.clinicalProtocol) newPlan.clinicalProtocol = plan.clinicalProtocol;
    // Клиничният протокол пази своите хакове; иначе личните навици на новата седмица.
    if (newPlan.personalHabits?.length && !plan.clinicalProtocol) newPlan.hacks = [...newPlan.personalHabits];
    else if (plan.hacks) newPlan.hacks = plan.hacks;

    try {
      await finalizeValidatedPlan(env, newPlan, enrichedData);
    } catch (validationErr) {
      if (validationErr.message?.includes('медицински прагове')) throw validationErr;
      console.warn('[WeeklyAdapt] post-validation skipped:', validationErr.message);
    }

    const notice = {
      id: jobId,
      headline: auto ? 'Новата седмица е готова' : decision.headline,
      message: auto
        ? 'Този път не получихме отговорите ти, затова планът е обновен по отметките и данните от устройствата. Следващия път отговори на няколкото въпроса — така корекцията е по-точна.'
        : decision.motivationMessage,
      changes: decision.changeSummary.slice(0, 2),
      cycleNumber,
      adaptLevel: decision.adaptationLevel,
      at: new Date().toISOString(),
      changed: true,
      ...(auto ? { auto: true } : {}),
    };
    await savePendingWeeklyRelease(env, userId, clientId, {
      ...(deferredRecal || recal?.staged ? { keepPending: true } : {}),
      auto,
      notice,
      plan: newPlan,
      userData: enrichedData,
      adaptLevel: decision.adaptationLevel,
      monitoring: {
        weight: decision.weight, weightKg: decision.weightKg, waistCm: decision.waistCm, weeklyChangeKg: decision.weeklyChangeKg,
        followed: decision.followed, calorieAdjust: decision.calorieAdjust, adherence: decision.adherence,
        // За обратната връзка: какво предложи алгоритъмът и какво реши съветът.
        council: decision.council?.verdict || null,
        algoDelta: decision.council?.algorithm?.calorieAdjust ?? decision.calorieAdjust,
        direction: compileProfile(enrichedData).direction,
        algoDirection: goalCouncil?.algorithm?.direction ?? decision.context.direction,
        goalCouncil: goalCouncil?.verdict || null,
      },
    });
    await writeAdaptJob({
      status: 'completed',
      adaptationLevel: decision.adaptationLevel,
      changed: true,
      modifications: decision.modifications,
      strategyChanges: { calorieAdjust: decision.calorieAdjust },
      changeSummary: decision.changeSummary,
      reasoning: decision.reasoning,
      council: { goal: goalCouncil ? { verdict: goalCouncil.verdict, algorithm: goalCouncil.algorithm, concerns: goalCouncil.concerns, transcript: goalCouncil.transcript } : null, weekly: decision.council || null },
      caloriesBefore,
      caloriesAfter: parseFinalCalories(newPlan?.analysis?.Final_Calories),
      analytics: { avgScore: analytics.avgScore, adherence: analytics.adherence, daysRecorded: analytics.daysRecorded, junk7: analytics.junk7 },
    });
  } catch (error) {
    console.error('[WeeklyAdapt] job failed:', error);
    await writeAdaptJob({ status: 'failed', error: String(error.message || error).slice(0, 500) });
    throw error;
  }
}

/**
 * POST /api/weekly/generate-questions
 */
async function handleWeeklyGenerateQuestions(request, env) {
  try {
    if (!env.page_content) return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    const body = await request.json();
    const { userId, gameData, gameWeeklyAI, idToken } = body;
    if (!userId) {
      return jsonResponse({ error: 'Missing userId' }, 400);
    }
    try {
      await verifyWeeklyRequestAuth(userId, idToken, env);
    } catch (e) {
      return jsonResponse({ error: e.message }, 401);
    }

    const { userData, plan, analytics, weeklyAdaptHistory, enrichment, pendingWeekly } = await resolveWeeklyJobInputs(env, body);
    // Отговорите за тази седмица вече са приети (от друго устройство или при изгубен
    // отговор) — новото меню чака утрото. Второ питане само завършва с „Не успяхме“.
    if (pendingWeekly && !(pendingWeekly.visibleAt <= Date.now())) {
      return jsonResponse({ success: true, ...weeklyAlreadySubmitted(pendingWeekly) });
    }
    // Автоматичният преглед преди дни вече е новата седмица — без втори в същата седмица.
    const lastReview = weeklyAdaptHistory[weeklyAdaptHistory.length - 1];
    if (lastReview?.auto && Date.now() - Date.parse(lastReview.at || 0) < 5 * 86400000) {
      return jsonResponse({ success: true, ...weeklyAlreadySubmitted({ auto: true, notice: { cycleNumber: lastReview.cycleNumber, at: lastReview.at } }) });
    }
    if (!plan?.weekPlan) {
      return jsonResponse({ error: 'Missing plan' }, 400);
    }
    if ((analytics.daysRecorded || 0) < 3) {
      return jsonResponse({ error: 'Недостатъчно данни за седмичен feedback (минимум 3 дни)' }, 400);
    }

    const cycleNumber = nextWeeklyCycle(weeklyAdaptHistory, gameWeeklyAI);
    const result = generateWeeklyQuestions(userData, analytics, enrichment, weeklyAdaptHistory);

    return jsonResponse({
      success: true,
      questions: result.questions,
      contextNote: result.contextNote,
      cycleNumber,
      analytics: {
        avgScore: analytics.avgScore,
        adherence: analytics.adherence,
        daysRecorded: analytics.daysRecorded,
      },
    });
  } catch (error) {
    console.error('[WeeklyAdapt] generate-questions error:', error);
    return jsonResponse({ error: error.message || 'Грешка при генериране на въпроси' }, 500);
  }
}

/**
 * POST /api/weekly/adapt-plan
 */
async function handleWeeklyAdaptPlan(request, env, ctx) {
  try {
    if (!env.page_content) return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    const body = await request.json();
    const { userId, gameData, gameWeeklyAI, answers, questions, clientId, idToken, userData, plan } = body;
    if (!userId || !answers?.length) {
      return jsonResponse({ error: 'Missing userId or answers' }, 400);
    }
    try {
      await verifyWeeklyRequestAuth(userId, idToken, env);
    } catch (e) {
      return jsonResponse({ error: e.message }, 401);
    }

    const { plan: resolvedPlan } = await resolveWeeklyJobInputs(env, body);
    if (!resolvedPlan?.weekPlan) {
      return jsonResponse({ error: 'Missing plan' }, 400);
    }

    let existingProfile = await kvGetJSON(env, `user_profile:${userId}`);
    // Падежирала чакаща седмица се прилага сега, иначе блокира следващия преглед.
    if (existingProfile?.pendingWeekly) existingProfile = await applyWeeklyReleaseIfDue(env, existingProfile, userId);
    if (existingProfile?.pendingWeekly) {
      return jsonResponse({ error: 'Отговорите за тази седмица вече са изпратени.', ...weeklyAlreadySubmitted(existingProfile.pendingWeekly) }, 409);
    }

    const jobId = crypto.randomUUID();
    const resolvedCycle = nextWeeklyCycle(existingProfile?.weeklyAdaptHistory, null);
    const payload = {
      userId,
      clientId: clientId || '',
      gameData,
      userData,
      plan: resolvedPlan,
      gameWeeklyAI: { ...(gameWeeklyAI || {}), cycleNumber: resolvedCycle },
      answers,
      questions,
    };

    if (env.PLAN_QUEUE) {
      await env.page_content.put(
        PLAN_JOB_PREFIX + jobId,
        JSON.stringify({ status: 'pending', type: 'weekly_adapt', startedAt: Date.now() }),
        { expirationTtl: PLAN_JOB_TTL_SEC }
      );
      // В опашката — само ключът; целият товар (с плана) не се побира в съобщението.
      await env.page_content.put(WEEKLY_PAYLOAD_PREFIX + jobId, JSON.stringify(payload), { expirationTtl: PLAN_JOB_TTL_SEC });
      await env.PLAN_QUEUE.send({ jobId, type: 'weekly_adapt', payloadKey: WEEKLY_PAYLOAD_PREFIX + jobId }, { contentType: 'json' });
    } else if (ctx) {
      ctx.waitUntil(runWeeklyAdaptation(env, payload, jobId));
    } else {
      return jsonResponse({ error: 'PLAN_QUEUE not configured' }, 503);
    }

    return jsonResponse({ success: true, submitted: true, jobId, cycleNumber: resolvedCycle });
  } catch (error) {
    console.error('[WeeklyAdapt] adapt-plan error:', error);
    return jsonResponse({ error: error.message }, 500);
  }
}

/**
 * POST /api/weekly/ack-notice — clear weeklyAdaptNotice after client shows modal
 */
async function handleWeeklyAckNotice(request, env) {
  try {
    if (!env.page_content) return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    const { userId, noticeId, idToken } = await request.json();
    if (!userId || !noticeId) {
      return jsonResponse({ error: 'Missing userId or noticeId' }, 400);
    }
    try {
      await verifyWeeklyRequestAuth(userId, idToken, env, request);
    } catch (e) {
      return jsonResponse({ error: e.message }, 401);
    }

    const profile = (await kvGetJSON(env, `user_profile:${userId}`)) || { userId };
    if (profile.weeklyAdaptNotice?.id === noticeId) {
      delete profile.weeklyAdaptNotice;
      const ttl = userId.startsWith('fb_') ? 365 * 24 * 60 * 60 : 90 * 24 * 60 * 60;
      await kvPutJSON(env, `user_profile:${userId}`, profile, ttl);
    }

    const clientId = profile.clientId || '';
    if (clientId) {
      try {
        const clientData = await kvGetJSON(env, `client:${clientId}`);
        if (clientData?.weeklyAdaptNotice?.id === noticeId) {
          delete clientData.weeklyAdaptNotice;
          await kvPutJSON(env, `client:${clientId}`, clientData, null);
        }
      } catch (_) {}
    }

    return jsonResponse({ success: true });
  } catch (error) {
    console.error('[WeeklyAdapt] ack-notice error:', error);
    return jsonResponse({ error: error.message || 'Ack failed' }, 500);
  }
}

/**
 * POST /api/user/sync-analytics { userId, gameData, gameWeeklyAI?, clientId?, idToken? }
 */
async function handleSyncAnalytics(request, env) {
  try {
    if (!env.page_content) {
      return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    }

    const { userId, gameData, gameWeeklyAI, clientId, idToken, plan } = await request.json();
    if (!userId) return jsonResponse({ error: 'Missing userId' }, 400);

    const authError = await checkFirebaseOwner(userId, idToken, env, request);
    if (authError) return authError;

    // Общото копие за всички устройства: слива се ден по ден, пише се само при промяна
    // (иначе приложението с малко дни презаписва по-богатите данни от уеба).
    const stateKey = `game_state:${userId}`;
    const stored = (await kvGetJSON(env, stateKey)) || {};
    const merged = mergeGameData(stored.gameData || {}, gameData || {});
    const weekly = { ...(stored.gameWeeklyAI || {}), ...(gameWeeklyAI || {}) };
    if (JSON.stringify(merged) !== JSON.stringify(stored.gameData || {}) || JSON.stringify(weekly) !== JSON.stringify(stored.gameWeeklyAI || {})) {
      const ttl = String(userId).startsWith('fb_') ? 365 * 24 * 60 * 60 : 90 * 24 * 60 * 60;
      await kvPutJSON(env, stateKey, { gameData: merged, gameWeeklyAI: weekly, updatedAt: new Date().toISOString() }, ttl);
    }

    if (Object.keys(merged).length) {
      // Личните тежести за спазването на плана — от профила (същото като на телефона).
      const prof = await kvGetJSON(env, `user_profile:${userId}`).catch(() => null);
      const summary = buildAnalyticsSummary(merged, weekly, adherenceOptions(prof?.userData || null, merged));
      const ledger = plan?.weekPlan
        ? serializeFoodLedger(buildFoodLedger(plan.weekPlan, merged, weekly))
        : null;
      await persistAnalyticsAndLedger(env, userId, summary, ledger, clientId || '');
      return jsonResponse({ success: true, analytics: summary, status: summary.status, gameData: merged, gameWeeklyAI: weekly });
    }
    return jsonResponse({ success: true, gameData: {}, gameWeeklyAI: weekly });
  } catch (error) {
    console.error('[Analytics] sync error:', error);
    return jsonResponse({ error: error.message }, 500);
  }
}

/**
 * GET /api/admin/client-card?clientId=...
 */
async function handleAdminClientCard(request, env) {
  try {
    const url = new URL(request.url);
    const clientId = url.searchParams.get('clientId');
    if (!clientId) return jsonResponse({ error: 'Missing clientId' }, 400);
    if (!env.page_content) return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);

    const raw = await env.page_content.get(`client:${clientId}`);
    if (!raw) return jsonResponse({ error: 'Client not found' }, 404);

    const clientData = JSON.parse(raw);
    const analytics = await loadClientAnalytics(env, clientData);
    const { card, tokenEstimate, sections } = buildClientCard(clientData, { analytics });

    return jsonResponse({
      success: true,
      clientId,
      card,
      tokenEstimate,
      sections,
      cacheRecommended: tokenEstimate >= ADMIN_ASSISTANT_CACHE_MIN_TOKENS,
    });
  } catch (error) {
    console.error('[AdminAssistant] client-card error:', error);
    return jsonResponse({ error: error.message }, 500);
  }
}

/**
 * POST /api/admin/client-assistant/session { clientId }
 */
async function handleAdminAssistantSession(request, env) {
  try {
    const { clientId } = await request.json();
    if (!clientId) return jsonResponse({ error: 'Missing clientId' }, 400);
    if (!env.GEMINI_API_KEY) return jsonResponse({ error: 'Gemini API key not configured' }, 500);
    if (!env.page_content) return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);

    const raw = await env.page_content.get(`client:${clientId}`);
    if (!raw) return jsonResponse({ error: 'Client not found' }, 404);

    const clientData = JSON.parse(raw);
    const analytics = await loadClientAnalytics(env, clientData);
    const { card, tokenEstimate } = buildClientCard(clientData, { analytics });
    const config = await getAdminConfig(env);
    const modelName = resolveAdminAssistantGeminiModel(config);

    const sessionId = `asst_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    let cacheId = null;
    let cacheEnabled = false;
    let cacheExpiresAt = null;

    if (tokenEstimate >= ADMIN_ASSISTANT_CACHE_MIN_TOKENS) {
      try {
        const cache = await createGeminiCachedContent(env, modelName, card, ADMIN_ASSISTANT_SYSTEM_INSTRUCTION);
        cacheId = cache.name;
        cacheExpiresAt = cache.expireTime;
        cacheEnabled = Boolean(cacheId);
      } catch (e) {
        console.warn('[AdminAssistant] Cache creation failed, falling back to inline context:', e.message);
      }
    }

    const session = {
      sessionId,
      clientId,
      cacheId,
      cacheEnabled,
      cacheExpiresAt,
      cacheStale: false,
      modelName,
      cardFingerprint: buildClientCardFingerprint(card, clientData.planUpdatedAt, clientData.analyticsSyncedAt),
      messages: [],
      createdAt: new Date().toISOString(),
    };
    await saveAssistantSession(env, session);

    return jsonResponse({
      success: true,
      sessionId,
      cacheEnabled,
      tokenEstimate,
      cacheMinTokens: ADMIN_ASSISTANT_CACHE_MIN_TOKENS,
      card,
      cardPreview: card.slice(0, 1200) + (card.length > 1200 ? '\n…' : ''),
      cardLength: card.length,
      analytics: analytics?.status === 'active' ? {
        healthIndex: analytics.healthIndex,
        avgScore: analytics.avgScore,
        streak: analytics.streak,
        syncedAt: analytics.syncedAt,
      } : { status: analytics?.status || 'pending' },
    });
  } catch (error) {
    console.error('[AdminAssistant] session error:', error);
    return jsonResponse({ error: error.message }, 500);
  }
}

/**
 * POST /api/admin/client-assistant/chat { sessionId, message }
 */
async function handleAdminAssistantChat(request, env, ctx) {
  try {
    const { sessionId, message } = await request.json();
    if (!sessionId || !message?.trim()) {
      return jsonResponse({ error: 'Missing sessionId or message' }, 400);
    }
    if (!env.GEMINI_API_KEY) return jsonResponse({ error: 'Gemini API key not configured' }, 500);

    const session = await getAssistantSession(env, sessionId);
    if (!session) return jsonResponse({ error: 'Session expired or not found' }, 404);

    const raw = await env.page_content.get(`client:${session.clientId}`);
    if (!raw) return jsonResponse({ error: 'Client not found' }, 404);
    let clientData = JSON.parse(raw);
    const analytics = await loadClientAnalytics(env, clientData);
    const { card } = buildClientCard(clientData, { analytics });

    const { rebuilt: cacheRefreshed } = await ensureAssistantCacheFresh(
      env, session, card, clientData.planUpdatedAt, clientData.analyticsSyncedAt
    );

    const { result: aiResult, cacheRecovered, cacheFallbackInline } = await callGeminiAssistantResilient(
      env, session, card, message, clientData.planUpdatedAt, clientData.analyticsSyncedAt
    );

    let applied = false;
    let applyError = null;
    const patches = Array.isArray(aiResult.patches) ? aiResult.patches : [];

    if (aiResult.hasMutations && patches.length > 0) {
      try {
        clientData = await applyAssistantPatches(env, session, clientData, patches, ctx);
        session.cacheStale = true;
        applied = true;
      } catch (e) {
        applyError = e.message;
        console.warn('[AdminAssistant] Auto-apply failed:', e.message);
      }
    }

    session.messages.push({ role: 'user', content: message.trim() });
    session.messages.push({ role: 'assistant', content: aiResult.reply });
    if (session.messages.length > 24) session.messages = session.messages.slice(-24);
    await saveAssistantSession(env, session);

    const cardAfter = applied
      ? buildClientCard(clientData, { analytics: await loadClientAnalytics(env, clientData) }).card
      : null;

    return jsonResponse({
      success: true,
      reply: aiResult.reply,
      hasMutations: Boolean(aiResult.hasMutations),
      patches: applied ? patches : (aiResult.hasMutations ? patches : null),
      mutationsSummary: aiResult.mutationsSummary || '',
      applied,
      applyError,
      cacheEnabled: session.cacheEnabled,
      cacheStale: session.cacheStale,
      cacheRefreshed: cacheRefreshed || cacheRecovered,
      cacheFallbackInline,
      client: applied ? clientData : null,
      cardPreview: cardAfter ? cardAfter.slice(0, 800) : null,
    });
  } catch (error) {
    console.error('[AdminAssistant] chat error:', error);
    return jsonResponse({ error: error.message }, 500);
  }
}

/**
 * POST /api/admin/client-assistant/apply { sessionId, patches? }
 */
async function handleAdminAssistantApply(request, env, ctx) {
  try {
    const { sessionId, patches: explicitPatches } = await request.json();
    if (!sessionId) return jsonResponse({ error: 'Missing sessionId' }, 400);
    if (!env.page_content) return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);

    const session = await getAssistantSession(env, sessionId);
    if (!session) return jsonResponse({ error: 'Session expired or not found' }, 404);

    const patches = explicitPatches;
    if (!Array.isArray(patches) || patches.length === 0) {
      return jsonResponse({ error: 'Missing patches array' }, 400);
    }

    const raw = await env.page_content.get(`client:${session.clientId}`);
    if (!raw) return jsonResponse({ error: 'Client not found' }, 404);
    const clientData = await applyAssistantPatches(env, session, JSON.parse(raw), patches, ctx);

    session.cacheStale = true;
    await saveAssistantSession(env, session);

    const analytics = await loadClientAnalytics(env, clientData);
    const { card, tokenEstimate } = buildClientCard(clientData, { analytics });

    return jsonResponse({
      success: true,
      message: 'Промените са приложени',
      client: clientData,
      cardPreview: card.slice(0, 800),
      tokenEstimate,
      cacheStale: true,
    });
  } catch (error) {
    console.error('[AdminAssistant] apply error:', error);
    return jsonResponse({ error: error.message }, 500);
  }
}

/**
 * Get full data for a specific client (for admin panel)
 * Returns: Complete client data object
 */
async function handleGetClientData(request, env) {
  try {
    const url = new URL(request.url);
    const clientId = url.searchParams.get('clientId');
    
    if (!clientId) {
      return jsonResponse({ error: 'Missing clientId parameter' }, 400);
    }
    
    if (!env.page_content) {
      console.error('KV namespace not configured');
      return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    }
    
    const clientDataStr = await env.page_content.get(`client:${clientId}`);
    
    if (!clientDataStr) {
      return jsonResponse({ error: 'Client not found' }, 404);
    }
    
    const clientData = JSON.parse(clientDataStr);
    
    return jsonResponse({ 
      success: true, 
      client: clientData
    });
  } catch (error) {
    console.error('Error getting client data:', error);
    return jsonResponse({ error: `Failed to get client data: ${error.message}` }, 500);
  }
}

// ─── Admin: Update client plan ───
async function handleUpdateClientPlan(request, env, ctx) {
  try {
    const { clientId, plan, userId, forcePending } = await request.json();
    if (!clientId || !plan) {
      return jsonResponse({ error: 'Missing clientId or plan' }, 400);
    }
    if (!env.page_content) {
      return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    }
    const raw = await env.page_content.get(`client:${clientId}`);
    if (!raw) {
      return jsonResponse({ error: 'Client not found' }, 404);
    }
    const clientData = JSON.parse(raw);
    const wasPreviouslyActivated = Boolean(clientData.planActivatedAt);
    if (plan?.weekPlan && plan?.strategy) {
      await reconcilePlanStructure(plan, clientData.answers, env);
    }
    clientData.plan = plan;
    delete clientData.planGenerationError;
    if (userId) clientData.userId = userId;
    clientData.planUpdatedAt = new Date().toISOString();
    
    // Plan replacement from profile/questionnaire requires admin approval even when
    // the client had a previously activated plan (forcePending or replacement flag).
    if (forcePending || clientData.planReplacementPending) {
      clientData.planStatus = 'pending';
      clientData.planActivatedAt = null;
    } else if (wasPreviouslyActivated) {
      clientData.planStatus = 'activated';
      clientData.planActivatedAt = new Date().toISOString();
    } else {
      clientData.planStatus = 'pending';
      clientData.planActivatedAt = null;
    }
    if (clientData.planStatus === 'pending') {
      clientData.planReplacementPending = true;
    } else {
      delete clientData.planReplacementPending;
    }
    await env.page_content.put(`client:${clientId}`, JSON.stringify(clientData));
    await planReviewOnSave(env, clientId, clientData);

    // Notify admin only if this is a first-time plan requiring review
    if (clientData.planStatus === 'pending') {
      sendPushNotificationToUser('admin', {
        title: 'Нов план чака преглед',
        body: `Клиент ${clientId} попълни въпросник 2 — планът очаква активиране.`,
        url: '/admin.html',
        icon: '/icon-192x192.png',
        notificationType: 'admin_plan_pending'
      }, env).catch(e => console.warn('Admin push notification failed:', e));

    } else if (clientData.planStatus === 'activated') {
      await deliverPlanUpdateToClient(env, clientData, clientId, wasPreviouslyActivated ? 'updated' : 'ready');
      console.log(`[Client] Plan update delivered for client ${clientId}`);
    }

    return jsonResponse({ success: true, message: 'Plan updated' });
  } catch (error) {
    console.error('Error updating client plan:', error);
    return jsonResponse({ error: `Failed to update plan: ${error.message}` }, 500);
  }
}

/**
 * Активира плана на клиента: статус, профилът в приложението и писмото „планът е готов“.
 * Общо за бутона „Активирай“ в админа и за автоматичното активиране след прегледа (autoActivateReviewedPlan).
 */
async function activateClientPlan(env, clientId, clientData) {
  if (clientData.plan?.weekPlan && clientData.plan?.strategy) {
    await reconcilePlanStructure(clientData.plan, clientData.answers, env);
  }
  clientData.planStatus = 'activated';
  clientData.planActivatedAt = new Date().toISOString();
  delete clientData.planReplacementPending;
  delete clientData.planGenerationError;
  await env.page_content.put(`client:${clientId}`, JSON.stringify(clientData));

  clientData.planUpdatedAt = clientData.planUpdatedAt || clientData.planActivatedAt;

  let emailSent = false;
  let emailError = null;
  if (clientData.answers?.email) {
    const emailResult = await deliverPlanUpdateToClient(env, clientData, clientId, 'ready');
    emailSent = !!emailResult.sent;
    emailError = emailResult.sent ? null : (emailResult.error || emailResult.reason || 'Неизвестна грешка');
  } else {
    await syncActivatedPlanToUserProfile(env, clientData, clientId);
    emailError = 'Няма имейл адрес за клиента';
  }
  return { activatedAt: clientData.planActivatedAt, emailSent, emailError };
}

/**
 * След прегледа от Claude планът стига до клиента веднага — без човек, — ако:
 *   присъдата е „ok“ (или „fix“ и корекциите са приложени), и профилът НЕ е рисков (plan-review.js →
 *   isRiskyProfile: заболявания, лекарства, бременност/кърмене, под 18 или от 70 г.).
 * Иначе остава за одобрение от нутриционист. → 'activated' | null
 */
async function autoActivateReviewedPlan(env, clientId, review) {
  try {
    if (!clientId || !review || !['ok', 'fix'].includes(review.verdict)) return null;
    let c = await kvGetJSON(env, `client:${clientId}`);
    if (!c?.plan || c.planStatus !== 'pending' || (c.planUpdatedAt || null) !== (review.planUpdatedAt || null)) return null;
    if (isRiskyProfile(c.answers)) return null;
    if (review.verdict === 'fix') {
      const res = await applyReviewCorrection(env, clientId);
      if (!res.ok) return null;
      c = await kvGetJSON(env, `client:${clientId}`);
      if (!c?.plan) return null;
    }
    await activateClientPlan(env, clientId, c);
    await markAutoActivated(env, clientId);
    console.log(`[plan-review] ${clientId}: активиран автоматично (${review.verdict})`);
    return 'activated';
  } catch (e) {
    console.warn(`[plan-review] ${clientId}: автоматичното активиране не мина:`, e?.message);
    return null;
  }
}

// ─── Admin: Връзка за парола за клиент ───
/**
 * POST /api/admin/client-password-link { clientId }
 * Профил няма → създава се; има → свързва се с клиента (действие на админа). Праща писмо с връзка за
 * избор на парола и връща връзката на админа, за да я препрати сам, ако писмото не стигне.
 */
async function handleAdminClientPasswordLink(request, env) {
  try {
    const { clientId } = await request.json().catch(() => ({}));
    if (!clientId) return jsonResponse({ error: 'Missing clientId' }, 400);
    const clientData = await kvGetJSON(env, `client:${clientId}`);
    if (!clientData) return jsonResponse({ error: 'Client not found' }, 404);
    const email = normalizeEmail(clientData.answers?.email);
    if (!email) return jsonResponse({ error: 'Клиентът няма имейл' }, 400);

    const adminToken = await getFirebaseAdminToken(env);
    const auth = { 'Authorization': `Bearer ${adminToken}`, 'Content-Type': 'application/json' };
    let accountCreated = false;
    let link = '';
    const oob = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode', {
      method: 'POST', headers: auth,
      body: JSON.stringify({ requestType: 'PASSWORD_RESET', email, returnOobLink: true }),
    });
    if (oob.ok) {
      link = (await oob.json()).oobLink || '';
      // Профилът съществува — свързва се с клиента, за да намери плана при вход.
      const lookup = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(env.FIREBASE_PROJECT_ID)}/accounts:lookup`, {
        method: 'POST', headers: auth, body: JSON.stringify({ email: [email] }),
      });
      const uid = ((await lookup.json().catch(() => ({}))).users || [])[0]?.localId || '';
      if (uid) {
        clientData.userId = `${FIREBASE_USER_ID_PREFIX}${uid}`;
        await env.page_content.put(`client:${clientId}`, JSON.stringify(clientData));
        await setEmailIndex(env, email, { userId: clientData.userId, clientId });
      }
    } else {
      const errText = await oob.text().catch(() => '');
      if (!errText.includes('EMAIL_NOT_FOUND')) throw new Error(`Firebase ${oob.status}: ${errText}`);
      const account = await ensureClientAccount(env, clientData, clientId, { knownMissing: true });
      if (!account.created) throw new Error('Профилът не можа да се създаде (виж логовете [Account])');
      accountCreated = true;
      link = account.setupUrl;
    }
    if (!link) throw new Error('Firebase не върна връзка');
    await syncActivatedPlanToUserProfile(env, clientData, clientId);

    let emailSent = false;
    let emailError = null;
    try {
      const tpl = await getEmailTemplate(env);
      const lang = String(clientData.answers?.lang || clientData.lang || '').toLowerCase();
      await sendEmailViaSMTP(env, email, RESET_SUBJECT[lang] || 'Избери парола за Nutriin 🔒',
        localizeEmailHtml(buildPasswordResetEmailHtml(link, tpl.contactEmail || DEFAULT_EMAIL_TEMPLATE.contactEmail), lang));
      emailSent = true;
    } catch (e) {
      emailError = e.message;
    }
    console.log(`[Account] Админ: връзка за парола за ${clientId} (нов профил: ${accountCreated}, писмо: ${emailSent})`);
    return jsonResponse({ success: true, email, link, accountCreated, emailSent, emailError });
  } catch (error) {
    console.error('[Account] Админ връзка за парола:', error.message);
    return jsonResponse({ error: error.message }, 500);
  }
}

// ─── Admin: Activate client plan ───
async function handleActivateClientPlan(request, env, ctx) {
  try {
    const { clientId } = await request.json();
    if (!clientId) {
      return jsonResponse({ error: 'Missing clientId' }, 400);
    }
    if (!env.page_content) {
      return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    }
    const raw = await env.page_content.get(`client:${clientId}`);
    if (!raw) {
      return jsonResponse({ error: 'Client not found' }, 404);
    }
    const clientData = JSON.parse(raw);
    if (!clientData.plan) {
      return jsonResponse({ error: 'No plan to activate' }, 400);
    }
    const { activatedAt, emailSent, emailError } = await activateClientPlan(env, clientId, clientData);
    return jsonResponse({
      success: true,
      message: 'Plan activated',
      activatedAt,
      emailSent,
      emailError: emailSent ? null : (emailError || 'Неизвестна грешка')
    });
  } catch (error) {
    console.error('Error activating client plan:', error);
    return jsonResponse({ error: `Failed to activate plan: ${error.message}` }, 500);
  }
}

// ─── Public: Check client plan status ───
async function handleGetClientPlanStatus(request, env) {
  try {
    const url = new URL(request.url);
    const clientId = url.searchParams.get('clientId');
    if (!clientId) {
      return jsonResponse({ error: 'Missing clientId' }, 400);
    }
    if (!env.page_content) {
      return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    }
    const raw = await env.page_content.get(`client:${clientId}`);
    if (!raw) {
      return jsonResponse({ error: 'Client not found' }, 404);
    }
    const clientData = JSON.parse(raw);
    if (!isPlanEditingAllowed({
      clientId,
      userId: clientData.userId,
      email: clientData.answers?.email,
    })) {
      return planEditingBlockedResponse();
    }
    const response = {
      success: true,
      planStatus: clientData.planStatus || 'none',
      activatedAt: clientData.planActivatedAt || null,
      hasPlan: Boolean(clientData.plan),
      planUpdatedAt: clientData.planUpdatedAt || null
    };
    // If activated, include the plan so client can load it
    if (clientData.planStatus === 'activated' && clientData.plan) {
      response.plan = clientData.plan;
    }
    return jsonResponse(response);
  } catch (error) {
    console.error('Error checking plan status:', error);
    return jsonResponse({ error: `Failed to check plan status: ${error.message}` }, 500);
  }
}
 // Step 5: name, benefits, recipe copy (1 day per call)

// Validation constants
const MIN_MEALS_PER_DAY = 1; // Minimum number of meals per day (1 for intermittent fasting strategies)
const MAX_MEALS_PER_DAY = 5; // Maximum number of meals per day (when there's clear reasoning and strategy)
// Deprecated fixed floor — use getMinRecommendedCalories(gender) for per-user minimums.
const MIN_DAILY_CALORIES = MIN_RECOMMENDED_CALORIES_FEMALE;
// Note: calorieTolerance()/macroTolerance() live in food-nutrition.js; MAX_LATE_SNACK_CALORIES moved earlier in file (line ~580) to be available in template strings
const MEAL_ORDER_MAP = { 'Напитка': 0, 'Хранене 1': 0, 'Хранене 2': 1, 'Свободно хранене': 1, 'Хранене 3': 2, 'Хранене 4': 3, 'Хранене 5': 4 }; // Chronological meal order
const ALLOWED_MEAL_TYPES = ['Напитка', 'Хранене 1', 'Хранене 2', 'Свободно хранене', 'Хранене 3', 'Хранене 4', 'Хранене 5']; // Valid meal types
// Fixed dessert object injected by the backend for users who crave sweets.
// The AI includes the dessert's calories and macros directly in meal.calories/meal.macros,
// and marks the meal with "dessert": true so the client can render the dessert detail card.
// injectFixedDesserts() replaces the boolean marker with the full object and also adds the
// dessert weight to meal.weight (the AI prompt does not instruct the AI to include it).
const FIXED_DESSERT = {
  name: 'Пълномаслен шоколад с лешници',
  weight: '30г',
  description: 'Наслади се на 2 реда млечен или черен шоколад с цели лешници.',
  calories: 168,
  macros: { protein: 2, carbs: 14, fats: 12 }
};

// Numeric grams value extracted from FIXED_DESSERT.weight (e.g. '30г' → 30).
const FIXED_DESSERT_WEIGHT_GRAMS = (() => {
  const m = FIXED_DESSERT.weight.match(/(\d+(?:\.\d+)?)/);
  return m ? parseFloat(m[1]) : 0;
})();

/** Calories from macro grams: protein×4 + carbs×4 + fats×9 */
function macrosToCalories(macros) {
  if (!macros) return 0;
  const p = Number(macros.protein) || 0;
  const c = Number(macros.carbs) || 0;
  const f = Number(macros.fats) || 0;
  return Math.round(p * 4 + c * 4 + f * 9);
}

/**
 * Parse a Final_Calories value (number or string) into an integer.
 * Returns 0 if the value is missing or non-numeric.
 */
function parseFinalCalories(value) {
  if (!value) return 0;
  if (typeof value === 'number') return Math.round(value);
  const m = String(value).match(/\d+/);
  return m ? parseInt(m[0]) : 0;
}

/**
 * Keep maintenance TDEE separate from intake target (Final_Calories).
 * Steps 2–3 use Final_Calories; realTDEE/tdee stay at maintenance reference.
 */
function syncAnalysisCalories(analysis, referenceTdee = 0) {
  if (!analysis) return;
  const cm = analysis.correctedMetabolism || (analysis.correctedMetabolism = {});
  const maintenance = referenceTdee
    || parseFinalCalories(analysis.tdee)
    || parseFinalCalories(cm.realTDEE);
  if (maintenance > 0) {
    analysis.tdee = maintenance;
    cm.realTDEE = maintenance;
  }
  const fc = parseFinalCalories(analysis.Final_Calories);
  if (fc > 0) analysis.recommendedCalories = fc;
}

function getMinRecommendedCalories(gender) {
  return gender === 'Мъж' ? MIN_RECOMMENDED_CALORIES_MALE : MIN_RECOMMENDED_CALORIES_FEMALE;
}

/**
 * Apply safety guardrails to AI calorie/macro output without replacing clinical judgment.
 * Clamps only dangerous extremes; AI retains authority on diet-specific targets.
 */
function enforceCalorieGuardrails(analysis, data, referenceTdee) {
  if (!analysis) return;

  syncAnalysisCalories(analysis, referenceTdee);

  const tdee = referenceTdee || parseFinalCalories(analysis.tdee) || 0;
  let fc = parseFinalCalories(analysis.Final_Calories);
  if (fc <= 0 && tdee > 0) fc = tdee;

  const cm = analysis.correctedMetabolism || (analysis.correctedMetabolism = {});
  const minCal = getMinRecommendedCalories(data.gender);
  const repro = reproductiveStatus(data);
  const isLactation = repro.lactating || repro.pregnant;
  const maxDeficitRatio = 0.25;
  const corrections = [];

  // Таванът на дефицита важи при всяка цел: посоката идва от модела на целта,
  // не от думата „Отслабване“ (антиейджинг или здраве при затлъстяване също са дефицит).
  if (tdee > 0 && fc > 0 && fc < tdee && !isLactation) {
    const minAllowed = Math.round(tdee * (1 - maxDeficitRatio));
    if (fc < minAllowed) {
      fc = minAllowed;
      corrections.push('Дефицитът е ограничен до безопасни 25%.');
    }
  }

  const reproFloor = reproductiveFloorKcal(data, tdee);
  if (reproFloor && fc > 0 && fc < reproFloor) {
    fc = reproFloor;
    corrections.push(repro.pregnant
      ? 'Бременност: без калориен дефицит — приемът е поне колкото разхода.'
      : 'Кърмене: приемът включва енергията за кърмата.');
  }

  if (fc > 0 && fc < minCal) {
    fc = minCal;
    corrections.push('Повдигнато до минималния безопасен праг.');
  }

  // A 120 kg active male cannot live on the 1500 kcal medical floor — if TDEE implies
  // a much higher safe loss floor, never leave intake stuck at the generic minimum.
  if (
    fc > 0
    && tdee > 0
    && fc < tdee
    && !isLactation
    && fc <= minCal + 75
  ) {
    const safeLossFloor = Math.round(tdee * (1 - maxDeficitRatio));
    if (safeLossFloor > minCal + 200) {
      fc = safeLossFloor;
      corrections.push('Калориите са коригирани спрямо реалния TDEE — не могат да останат на общия минимум.');
    }
  }

  if (fc > 0) {
    analysis.Final_Calories = fc;
    analysis.recommendedCalories = fc;
    if (tdee > 0) {
      analysis.tdee = tdee;
      cm.realTDEE = tdee;
    }
  }

  const weight = parseFloat(data.weight) || 70;
  const minFatG = Math.round(weight * MIN_FAT_GRAMS_PER_KG);
  const mg = analysis.macroGrams || (analysis.macroGrams = {});
  const ratios = analysis.macroRatios;

  if (fc > 0 && ratios && ratios.protein != null && ratios.fats != null) {
    let proteinG = Math.round(fc * ratios.protein / 100 / 4);
    let fatsG = Math.round(fc * ratios.fats / 100 / 9);
    let carbsG = Math.round((fc - proteinG * 4 - fatsG * 9) / 4);

    if (fatsG < minFatG) {
      fatsG = minFatG;
      carbsG = Math.max(0, Math.round((fc - proteinG * 4 - fatsG * 9) / 4));
      corrections.push(`Мазнините са повдигнати до минимум ${minFatG}г.`);
    }

    mg.protein = proteinG;
    mg.fats = fatsG;
    mg.carbs = carbsG;
  } else if (mg.fats > 0 && mg.fats < minFatG) {
    mg.fats = minFatG;
    corrections.push(`Мазнините са повдигнати до минимум ${minFatG}г.`);
  }

  enforceKetoMacroGuardrails(analysis, data);

  if (corrections.length > 0) {
    cm.correction = corrections.join(' ');
    console.log('Calorie guardrails applied:', corrections.join(' '));
  }
}

// Maps AI-generated meal type variants to canonical allowed types
const MEAL_TYPE_ALIASES = {
  // Old canonical names → new canonical names (backward compat for stored plans)
  'Закуска': 'Хранене 1',
  'Обяд':    'Хранене 2',
  'Следобедна закуска': 'Хранене 3',
  'Вечеря':  'Хранене 4',
  'Късна закуска': 'Хранене 5',
  // AI-generated variants → canonical
  'Междинно': 'Хранене 3',
  'Междинна закуска': 'Хранене 3',
  'Снак': 'Хранене 3',
  'Снек': 'Хранене 3',
  'Лека закуска': 'Хранене 3',
  'Следобедна': 'Хранене 3',
  'Десерт': 'Хранене 3',
  'Предвечерна закуска': 'Хранене 5',
  'Нощна закуска': 'Хранене 5',
  // Beverage variants → Напитка
  'Вода с лимон/Зелен чай': 'Напитка',
  'Вода с лимон': 'Напитка',
  'Зелен чай': 'Напитка',
  'Чай': 'Напитка',
  'Кафе': 'Напитка',
  'Напитки': 'Напитка',
};

function buildCatalogDietContext(strategy, userData = null) {
  return {
    dietaryModifier: strategy?.dietaryModifier || 'Балансирано',
    dietPreference: userData?.dietPreference ?? null,
    dietDislike: userData?.dietDislike || '',
  };
}

function validateMealTypesAgainstBreakdown(dayPlan, dayTarget, dayNum, userData = null) {
  const errors = [];
  if (!dayPlan?.meals?.length || !dayTarget?.mealBreakdown?.length) return errors;

  const allowed = getAllowedMealTypes(dayTarget, userData);

  for (const meal of dayPlan.meals) {
    if (!allowed.has(meal.type)) {
      if (meal.type === 'Хранене 1' && userSkipsBreakfast(userData)) {
        errors.push(`Ден ${dayNum}: Клиентът НЕ ЗАКУСВА — забранено е "Хранене 1"`);
      } else {
        errors.push(`Ден ${dayNum}: "${meal.type}" не е в mealBreakdown за този ден`);
      }
    }
  }
  errors.push(...validateRequiredMealSlots(dayPlan, dayTarget, dayNum, userData));
  return errors;
}

/**
 * Backend solves grams from composition — retry only for fixable AI issues:
 * missing products, unknown catalog entries, forbidden foods, bad combinations,
 * or composition that cannot reach slot/daily macro targets.
 */
function validateMealsAgainstScheme(dayPlan, dayTarget, dayNum, clinicalProtocolId = null, userData = null, strategy = null) {
  const errors = [];
  if (!dayPlan?.meals?.length || !dayTarget?.mealBreakdown?.length) return errors;
  const dietCtx = buildCatalogDietContext(strategy, userData);

  for (const meal of dayPlan.meals) {
    if (meal.type === 'Свободно хранене' || meal.type === 'Напитка') continue;
    const target = dayTarget.mealBreakdown.find(m => m.type === meal.type);
    if (!target) continue;

    const parsedItems = parseMealDescription(meal.description);
    if (!parsedItems.length) {
      errors.push(`Ден ${dayNum} ${meal.type}: липсват продукти в description`);
    }

    // Слотът се решава по целта, която дневният пренос му е дал, а не по
    // замразената схема. Проверката срещу схемата обявяваше за грешка точно
    // този пренос — оттам идваха „калории 985 ≠ цел 1166“ при план, чийто
    // дневен сбор е верен. Приема се само отместване в границите на преноса.
    const schemeCal = Number(target.calories) || 0;
    const solvedCal = Number(meal.targetCalories) || 0;
    const targetCal = solvedCal > 0
      && Math.abs(solvedCal - schemeCal) <= schemeCal * MEAL_CARRY_MAX_DISTORTION + 1
      ? solvedCal
      : schemeCal;
    const mealCal = Number(meal.calories) || macrosToCalories(meal.macros);
    if (targetCal > 0 && mealCal > 0 && !isMealCaloriesAdequate(mealCal, targetCal)) {
      // Денят е договорът (проверява се отделно и стегнато); едно хранене малко
      // извън широкия си допуск е бележка, не спиране на целия план. Спира само
      // голямо разминаване — над двойния допуск на слота.
      if (Math.abs(mealCal - targetCal) > 2 * slotCalorieTolerance(targetCal)) {
        errors.push(`Ден ${dayNum} ${meal.type}: калории ${mealCal} ≠ цел ${targetCal} — смени продуктите или състава`);
      } else {
        errors.push(`Ден ${dayNum} ${meal.type}: калории ${mealCal} при цел ${targetCal} — извън допуска на хранене, денят носи баланса`);
      }
    }

    const weightGrams = mealWeightGramsFromDescription(meal);
    if (weightGrams > 0) {
      const minWeight = minMealWeightGrams(meal.type);
      if (weightGrams > MAX_MEAL_WEIGHT_GRAMS) {
        errors.push(`Ден ${dayNum} ${meal.type}: weight ${weightGrams}g > ${MAX_MEAL_WEIGHT_GRAMS}g`);
      } else if (weightGrams < minWeight) {
        errors.push(`Ден ${dayNum} ${meal.type}: weight ${weightGrams}g < ${minWeight}g`);
      }
    }

    if (meal.description && CATALOG_STRICT_MODE) {
      const productNames = parsedItems.map(i => i.name);
      const notInCatalog = validateProductNamesInCatalog(productNames);
      if (notInCatalog.length) {
        errors.push(`Ден ${dayNum} ${meal.type}: продукти извън каталога: ${notInCatalog.join(', ')}`);
      }
      // Defense-in-depth: catch clinical-protocol-forbidden foods even if the AI
      // ignored the filtered catalog candidates (e.g. AIP + eggs/dairy/nightshades).
      if (clinicalProtocolId) {
        const forbidden = validateProductNamesAgainstProtocol(productNames, clinicalProtocolId);
        if (forbidden.length) {
          errors.push(`Ден ${dayNum} ${meal.type}: забранени при клиничния протокол: ${forbidden.join(', ')}`);
        }
      }
      const dietForbidden = validateProductNamesAgainstDiet(productNames, dietCtx);
      if (dietForbidden.length) {
        errors.push(`Ден ${dayNum} ${meal.type}: несъвместими с диетата: ${dietForbidden.join(', ')}`);
      }
    }

    const comboIssues = validateMealCombinations({ ...meal, dessert: undefined });
    if (comboIssues.length) {
      errors.push(...comboIssues.map(i => `Ден ${dayNum} ${meal.type}: ${i}`));
    }
  }
  return errors;
}


function getAllowedMealTypes(dayTarget, userData = null) {
  const allowed = new Set((dayTarget?.mealBreakdown || []).map(m => m.type));
  if (allowed.has('Свободно хранене')) allowed.delete('Хранене 2');
  if (userSkipsBreakfast(userData)) {
    // Схемата решава дали има първо хранене: `removeBreakfastSlotFromDay` вече
    // го е махнала, освен когато денят не се събира без него. Безусловното
    // изтриване тук изхвърляше точно това леко първо хранене от плана и денят
    // тихо губеше калориите му.
    allowed.add('Напитка');
  }
  return allowed;
}

function validateRequiredMealSlots(dayPlan, dayTarget, dayNum, userData = null) {
  const errors = [];
  if (!dayTarget?.mealBreakdown?.length) return errors;
  const present = new Set((dayPlan?.meals || []).map(m => m.type));
  for (const slot of dayTarget.mealBreakdown) {
    if (slot.type === 'Хранене 1' && userSkipsBreakfast(userData)) continue;
    if (slot.type === 'Хранене 2' && dayTarget.mealBreakdown.some(m => m.type === 'Свободно хранене')) continue;
    if (!present.has(slot.type)) {
      errors.push(`Ден ${dayNum}: липсва задължително "${slot.type}"`);
    }
  }
  return errors;
}

/** Summary targets mirror Step 1 intake contract (Final_Calories), not under-delivered meals. */
function syncPlanTargets(plan, analysis) {
  if (!plan || !analysis) return;
  const fc = parseFinalCalories(analysis.Final_Calories);
  const mg = analysis.macroGrams;
  if (!plan.summary) plan.summary = {};
  if (fc > 0) plan.summary.dailyCalories = fc;
  if (analysis.bmr != null) {
    plan.summary.bmr = typeof analysis.bmr === 'number'
      ? Math.round(analysis.bmr)
      : parseInt(String(analysis.bmr).match(/\d+/)?.[0] || '0', 10) || analysis.bmr;
  }
  if (mg) {
    plan.summary.macros = {
      protein: Math.round(Number(mg.protein) || 0),
      carbs: Math.round(Number(mg.carbs) || 0),
      fats: Math.round(Number(mg.fats) || 0)
    };
  }
}


// The AI sets "dessert": true on the lunch meal AND includes the dessert's full nutritional
// values directly in meal.calories/meal.macros, so the daily calorie budget is correct
// from the start without any backend adjustment.
// Nutritional values are taken from FIXED_DESSERT to keep them in sync.
/**
 * Returns true when the user's foodCravings include 'Сладко' (sweets).
 * Handles both array (multi-select) and plain string values.
 */
function userHasSweetsCraving(foodCravings) {
  if (Array.isArray(foodCravings)) return foodCravings.includes('Сладко');
  return typeof foodCravings === 'string' && foodCravings.includes('Сладко');
}

// Foods allowed in late-night snacks (Хранене 5): fats + proteins only
const LATE_SNACK_ALLOWED_FOODS = [
  'кисело мляко', 'скир', 'кефир', 'извара', 'кашкавал',
  'ядки', 'бадеми', 'орехи', 'кашу', 'лешници', 'шамфъстък', 'пекани', 'макадамия',
];

// Default whitelist - approved foods for admin panel
const DEFAULT_FOOD_WHITELIST = [
  'яйца', 'eggs',
  'пилешко', 'chicken',
  'говеждо', 'beef',
  'свинско', 'свинска', 'pork',
  'риба', 'fish', 'скумрия', 'тон', 'сьомга',
  'кисело мляко', 'yogurt',
  'извара', 'cottage cheese',
  'сирене', 'cheese',
  'боб', 'beans',
  'леща', 'lentils',
  'нахут', 'chickpeas',
  'грах', 'peas'
];

// Default blacklist - hard banned foods for admin panel.
// Each entry is { item, mode: 'ban'|'substitute', substitute? }.
// 'ban'       – food is forbidden outright; AI is instructed not to use it.
// 'substitute'– food is replaced with the nearest acceptable alternative
//               both in the AI prompt and by the in-plan auto-corrector.
const DEFAULT_FOOD_BLACKLIST = [
  { item: 'лук',                   mode: 'substitute', substitute: 'чесън'             },
  { item: 'onion',                  mode: 'substitute', substitute: 'garlic'            },
  { item: 'пуешко месо',            mode: 'substitute', substitute: 'пилешко месо'      },
  { item: 'turkey meat',            mode: 'substitute', substitute: 'chicken'           },
  { item: 'пуешко',                 mode: 'substitute', substitute: 'пилешко'           },
  { item: 'изкуствени подсладители',mode: 'ban'                                         },
  { item: 'artificial sweeteners',  mode: 'ban'                                         },
  { item: 'мед',                    mode: 'ban'                                         },
  { item: 'захар',                  mode: 'ban'                                         },
  { item: 'конфитюр',               mode: 'ban'                                         },
  { item: 'сиропи',                 mode: 'ban'                                         },
  { item: 'honey',                  mode: 'ban'                                         },
  { item: 'sugar',                  mode: 'ban'                                         },
  { item: 'jam',                    mode: 'ban'                                         },
  { item: 'syrups',                 mode: 'ban'                                         },
  { item: 'кетчуп',                 mode: 'substitute', substitute: 'доматен сос'       },
  { item: 'ketchup',                mode: 'substitute', substitute: 'tomato sauce'      },
  { item: 'майонеза',               mode: 'substitute', substitute: 'натурален дресинг' },
  { item: 'mayonnaise',             mode: 'substitute', substitute: 'natural dressing'  },
  { item: 'BBQ сос',                mode: 'ban'                                         },
  { item: 'BBQ sauce',              mode: 'ban'                                         },
  { item: 'гръцко кисело мляко',    mode: 'substitute', substitute: 'кисело мляко'      },
  { item: 'greek yogurt',           mode: 'substitute', substitute: 'yogurt'            },
  { item: 'агнешко',                mode: 'substitute', substitute: 'говеждо'           },
  { item: 'заешко',                 mode: 'substitute', substitute: 'пилешко'           },
  { item: 'патешко',                mode: 'substitute', substitute: 'пилешко'           },
  { item: 'гъшко',                  mode: 'substitute', substitute: 'пилешко'           },
  { item: 'дивеч',                  mode: 'substitute', substitute: 'говеждо'           },
  { item: 'lamb',                   mode: 'substitute', substitute: 'beef'              },
  { item: 'rabbit',                 mode: 'substitute', substitute: 'chicken'           },
  { item: 'duck',                   mode: 'substitute', substitute: 'chicken'           },
  { item: 'goose',                  mode: 'substitute', substitute: 'chicken'           },
  { item: 'venison',                mode: 'substitute', substitute: 'beef'              },
];

/**
 * Helper: Escape regex special characters in a string
 */
function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Apply food substitutions to a single meal object in-place.
 * `fixes` is an array of {detect, replace} from the KV blacklist.
 * Returns an array of human-readable substitution descriptions that were applied.
 * Longer phrases should appear before shorter sub-phrases in the fixes array.
 */
function applyFoodSubstitutions(meal, fixes) {
  const applied = [];
  for (const { detect, replace } of fixes) {
    const re = new RegExp(escapeRegex(detect), 'gi');
    let changed = false;
    if (meal.name && re.test(meal.name)) {
      meal.name = meal.name.replace(re, String(replace));
      changed = true;
    }
    if (meal.description && new RegExp(escapeRegex(detect), 'gi').test(meal.description)) {
      meal.description = meal.description.replace(new RegExp(escapeRegex(detect), 'gi'), replace);
      changed = true;
    }
    if (changed) applied.push(`${detect}→${replace}`);
  }
  return applied;
}


// Step 3 chunk size — see step3-chunk.js (DAYS_PER_CHUNK = 7, week-at-once)

const PLAN_VALIDATION_BLOCKING = [
  /под безопасния минимум/i,
  /под минималната нужда.*мазнини/i,
  /твърде малко \(минимум/i,
  /^План липсва или е в невалиден формат$/,
  /^Липсва седмичен план$/,
  // Day must match frozen scheme — shipping 1569 kcal when scheme says 3025 is not acceptable.
  /дневни \d+ kcal ≠ схема \d+/i,
  /калории \d+ ≠ цел \d+ — смени продуктите/i,
];

function splitPlanValidationErrors(allErrors) {
  const blockingErrors = [];
  const errors = [];
  for (const err of allErrors) {
    if (PLAN_VALIDATION_BLOCKING.some(p => p.test(err))) blockingErrors.push(err);
    else errors.push(err);
  }
  return { blockingErrors, errors };
}

/**
 * REQUIREMENT 4: Validate plan against all parameters and check for contradictions
 * Returns { isValid: boolean, errors: string[] }
 */
function validatePlan(plan, userData, substitutions = []) {
  const errors = [];
  const warnings = [];
  // Правилата за съдържание на междинните хранения са от времето, когато AI
  // избираше ястията. Двигателят ги сглобява по хранителната схема — там
  // сандвич с извара следобед е легитимна порция зърнени и белтък.
  const legacyContentRules = !isEnginePlan(plan);
  const stepErrors = {
    step1_analysis: [],
    step2_strategy: [],
    step3_mealplan: [],
    step4_final: []
  };
  
  // 1. Check for basic plan structure
  if (!plan || typeof plan !== 'object') {
    errors.push('План липсва или е в невалиден формат');
    stepErrors.step4_final.push('План липсва или е в невалиден формат');
    return { isValid: false, errors, stepErrors };
  }
  
  // 2. Check for required analysis (Step 1)
  if (!plan.analysis || !plan.analysis.keyProblems) {
    const error = 'Липсва задълбочен анализ';
    errors.push(error);
    stepErrors.step1_analysis.push(error);
  }
  
  // 3. Check for strategy (Step 2)
  if (!plan.strategy || !plan.strategy.dietaryModifier) {
    const error = 'Липсва диетична стратегия';
    errors.push(error);
    stepErrors.step2_strategy.push(error);
  }
  
  // 4. Check for week plan (Step 3)
  if (!plan.weekPlan) {
    const error = 'Липсва седмичен план';
    errors.push(error);
    stepErrors.step3_mealplan.push(error);
  } else {
    // Verify all 7 days exist
    const daysCount = Object.keys(plan.weekPlan).filter(key => key.startsWith('day')).length;
    if (daysCount < 7) {
      const error = `Липсват дни от седмицата (генерирани само ${daysCount} от 7)`;
      errors.push(error);
      stepErrors.step3_mealplan.push(error);
    }
    
    // Verify each day has meals
    for (let i = 1; i <= 7; i++) {
      const dayKey = `day${i}`;
      const day = plan.weekPlan[dayKey];
      if (!day || !day.meals || !Array.isArray(day.meals) || day.meals.length === 0) {
        const error = `Ден ${i} няма хранения`;
        errors.push(error);
        stepErrors.step3_mealplan.push(error);
      } else {
        // Check that each day has meals within acceptable range (1-5)
        if (day.meals.length < MIN_MEALS_PER_DAY || day.meals.length > MAX_MEALS_PER_DAY) {
          const error = `Ден ${i} има ${day.meals.length} хранения - трябва да е между ${MIN_MEALS_PER_DAY} и ${MAX_MEALS_PER_DAY}`;
          errors.push(error);
          stepErrors.step3_mealplan.push(error);
        }

        // Auto-normalize meal types BEFORE any type-dependent checks so that the macro
        // and calorie checks below always see the canonical type values.
        // Priority 1: if meal name is "Свободно хранене" but type is wrong, fix the type.
        // Priority 2: apply standard MEAL_TYPE_ALIASES for old/AI-generated alias names.
        day.meals.forEach((meal, idx) => {
          const normalizedMealName = (meal.name || '').toLowerCase().trim();
          if (normalizedMealName === 'свободно хранене' && meal.type !== 'Свободно хранене') {
            const original = meal.type;
            meal.type = 'Свободно хранене';
            warnings.push(`Ден ${i}, хранене ${idx + 1}: автокорекция на тип за свободно хранене "${original}" → "Свободно хранене"`);
          } else if (!ALLOWED_MEAL_TYPES.includes(meal.type) && MEAL_TYPE_ALIASES[meal.type]) {
            const original = meal.type;
            meal.type = MEAL_TYPE_ALIASES[original];
            warnings.push(`Ден ${i}, хранене ${idx + 1}: автокорекция на тип хранене "${original}" → "${meal.type}"`);
          }
        });

        // Validate that meals have macros
        let mealsWithoutMacros = 0;
        day.meals.forEach((meal, mealIndex) => {
          if (!meal.macros || meal.macros.protein == null || meal.macros.carbs == null || meal.macros.fats == null) {
            // Beverages ("Напитка") and free meals ("Свободно хранене") don't require macronutrients - skip them
            // Note: use == null (not falsy check) so that explicitly-zero values (e.g. carbs=0 on a keto day) are treated as valid
            if (meal.type !== 'Напитка' && meal.type !== 'Свободно хранене') {
              mealsWithoutMacros++;
            }
          } else {
            // Validate that macros are present but skip calorie-accuracy checks —
            // the AI model's declared calories are accepted as authoritative.
            
            // Validate portion sizes (weight field)
            if (meal.weight) {
              // Extract weight in grams, handling decimals and multiple servings
              const weightMatch = meal.weight.match(/(\d+(?:\.\d+)?)\s*(?:g|г)/i);
              if (weightMatch) {
                const weightGrams = parseFloat(weightMatch[1]);
                const minWeight = minMealWeightGrams(meal.type);
                if (weightGrams < minWeight) {
                  warnings.push(`Ден ${i}, хранене ${mealIndex + 1} (${meal.type}): Много малка порция (${weightGrams}g) - проверете дали е реалистична`);
                } else if (weightGrams > 800) {
                  warnings.push(`Ден ${i}, хранене ${mealIndex + 1} (${meal.type}): Много голяма порция (${weightGrams}g) - проверете дали е реалистична`);
                }
              }
            }
          }
        });
        if (mealsWithoutMacros > 0) {
          const error = `Ден ${i} има ${mealsWithoutMacros} хранения без макронутриенти`;
          errors.push(error);
          stepErrors.step3_mealplan.push(error);
        }

        if (plan.strategy?.weeklyScheme) {
          const schemeKey = DAY_NUMBER_TO_KEY[i - 1];
          const dayTarget = plan.strategy.weeklyScheme[schemeKey];
          if (dayTarget) {
            for (const err of validateMealTypesAgainstBreakdown(day, dayTarget, i, userData)) {
              errors.push(err);
              stepErrors.step3_mealplan.push(err);
            }
            for (const err of validateMealsAgainstScheme(day, dayTarget, i)) {
              errors.push(err);
              stepErrors.step3_mealplan.push(err);
            }
            const dayKcal = Number(day.dailyTotals?.calories) || day.meals.reduce((s, m) => s + (Number(m.calories) || 0), 0);
            const schemeKcal = Number(dayTarget.calories) || 0;
            if (dayKcal > 0 && schemeKcal > 0) {
              const tol = calorieTolerance(schemeKcal);
              if (Math.abs(dayKcal - schemeKcal) > tol * 2) {
                const err = `Ден ${i}: дневни ${dayKcal} kcal ≠ схема ${schemeKcal}`;
                errors.push(err);
                stepErrors.step3_mealplan.push(err);
              }
            }
          }
        }
        
        // Validate daily calorie totals
        // Free eating meals ("Свободно хранене") don't have calories - skip the minimum check for days with free eating
        const hasFreeEatingMeal = day.meals.some(meal => meal.type === 'Свободно хранене');
        const dayCalories = day.meals.reduce((sum, meal) => {
          const mealCal = parseInt(meal.calories) || 0;
          return sum + mealCal;
        }, 0);
        const minDayCalories = getMinRecommendedCalories(userData.gender);
        if (!hasFreeEatingMeal && dayCalories < minDayCalories) {
          const error = `Ден ${i} има само ${dayCalories} калории - твърде малко (минимум ${minDayCalories})`;
          errors.push(error);
          stepErrors.step3_mealplan.push(error);
        }
        
        // Validate meal ordering (UPDATED: allow meals after dinner when justified by strategy)
        const mealTypes = day.meals.map(meal => meal.type);
        const dinnerIndex = mealTypes.findIndex(type => type === 'Хранене 4');
        
        if (dinnerIndex !== -1 && dinnerIndex !== mealTypes.length - 1) {
          const mealsAfterDinner = day.meals.slice(dinnerIndex + 1);
          const mealsAfterDinnerTypes = mealsAfterDinner.map(m => m.type);

          const hasAfterDinnerJustification = plan.strategy &&
            plan.strategy.afterDinnerMealJustification &&
            plan.strategy.afterDinnerMealJustification !== 'Не са необходими';

          if (!hasAfterDinnerJustification) {
            if (mealsAfterDinner.length > 1 ||
                (mealsAfterDinner.length === 1 && mealsAfterDinnerTypes[0] !== 'Хранене 5')) {
              const error = `Ден ${i}: Има хранения след Хранене 4 (${mealsAfterDinnerTypes.join(', ')}) без обосновка в strategy.afterDinnerMealJustification. Моля, добави обосновка или премахни храненията след Хранене 4.`;
              errors.push(error);
              stepErrors.step2_strategy.push(error);
            }
          }

          if (mealsAfterDinner.length === 1 && mealsAfterDinnerTypes[0] === 'Хранене 5') {
            const lateSnack = mealsAfterDinner[0];
            const snackDescription = (lateSnack.description || '').toLowerCase();
            const snackName = (lateSnack.name || '').toLowerCase();
            const snackText = snackDescription + ' ' + snackName;

            const hasAllowedFood = LATE_SNACK_ALLOWED_FOODS.some(food => snackText.includes(food));
            if (!hasAllowedFood && legacyContentRules) {
              const error = `Ден ${i}: Хранене 5 трябва да съдържа само мазнини и белтъчини (скир, кисело мляко, ядки, кашкавал)`;
              errors.push(error);
              stepErrors.step3_mealplan.push(error);
            }

            const snackCalories = parseInt(lateSnack.calories) || 0;
            if (snackCalories > MAX_LATE_SNACK_CALORIES && legacyContentRules) {
              const error = `Ден ${i}: Хранене 5 има ${snackCalories} калории — максимум ${MAX_LATE_SNACK_CALORIES}`;
              errors.push(error);
              stepErrors.step3_mealplan.push(error);
            }
          }
        }
        
        // Check for invalid meal types
        day.meals.forEach((meal, idx) => {
          if (!ALLOWED_MEAL_TYPES.includes(meal.type)) {
            const error = `Ден ${i}, хранене ${idx + 1}: Невалиден тип "${meal.type}" - разрешени са само: ${ALLOWED_MEAL_TYPES.join(', ')}`;
            errors.push(error);
            stepErrors.step3_mealplan.push(error);
          }
        });
        
        // Check chronological order
        let lastValidIndex = -1;
        day.meals.forEach((meal, idx) => {
          const currentIndex = MEAL_ORDER_MAP[meal.type];
          if (currentIndex !== undefined) {
            if (currentIndex < lastValidIndex) {
              const error = `Ден ${i}: Неправилен хронологичен ред - "${meal.type}" след по-късно хранене`;
              errors.push(error);
              stepErrors.step3_mealplan.push(error);
            }
            lastValidIndex = currentIndex;
          }
        });
        
        // Check for multiple afternoon snacks
        const afternoonSnackCount = mealTypes.filter(type => type === 'Хранене 3').length;
        if (afternoonSnackCount > 1) {
          const error = `Ден ${i}: Повече от 1 следобедно хранене (Хранене 3) (${afternoonSnackCount}) - разрешено е максимум 1`;
          errors.push(error);
          stepErrors.step3_mealplan.push(error);
        }

        // Validate Хранене 3 content: must be a simple snack (fruits, raw nuts, skyr, yogurt)
        const MEAL3_ALLOWED_FOODS = [
          'плод', 'ябълка', 'круша', 'портокал', 'мандарина', 'банан', 'ягод', 'боровинк', 'малин', 'праскова', 'кайсия', 'грозде', 'пъпеш', 'диня', 'слив', 'киви', 'нектарин', 'манго',
          'ядки', 'бадем', 'орех', 'кашу', 'лешник', 'шамфъстък', 'пекан', 'макадамия',
          'скир', 'кисело мляко', 'кефир'
        ];
        const meal3 = day.meals.find(m => m.type === 'Хранене 3');
        if (meal3 && legacyContentRules) {
          const meal3Text = ((meal3.name || '') + ' ' + (meal3.description || '')).toLowerCase();
          const hasMeal3AllowedFood = MEAL3_ALLOWED_FOODS.some(food => meal3Text.includes(food));
          if (!hasMeal3AllowedFood) {
            const error = `Ден ${i}: Хранене 3 трябва да е лека закуска — само плодове, сурови ядки, скир или кисело мляко. Намерено: "${meal3.name}"`;
            errors.push(error);
            stepErrors.step3_mealplan.push(error);
          }
        }

        // Check for multiple late-night snacks
        const lateNightSnackCount = mealTypes.filter(type => type === 'Хранене 5').length;
        if (lateNightSnackCount > 1) {
          const error = `Ден ${i}: Повече от 1 Хранене 5 (${lateNightSnackCount}) - разрешено е максимум 1`;
          errors.push(error);
          stepErrors.step3_mealplan.push(error);
        }
      }
    }
  }
  
  // 5. Check for required recommendations (Step 4 - Final validation)
  if (!plan.recommendations || !Array.isArray(plan.recommendations) || plan.recommendations.length < 3) {
    const error = 'Липсват препоръчителни храни';
    errors.push(error);
    stepErrors.step4_final.push(error);
  }
  
  // 6. Check for forbidden foods (Step 4 - Final validation)
  if (!plan.forbidden || !Array.isArray(plan.forbidden) || plan.forbidden.length < 3) {
    const error = 'Липсват забранени храни';
    errors.push(error);
    stepErrors.step4_final.push(error);
  }
  
  // 7. Check for goal-plan alignment (Step 2 - Strategy issue)
  // 7a. Minimum calorie safety floor (medical requirement)
  if (plan.analysis && (plan.analysis.Final_Calories || plan.analysis.recommendedCalories)) {
    const recCal = parseInt(plan.analysis.Final_Calories || plan.analysis.recommendedCalories) || 0;
    const calFloor = userData.gender === 'Мъж' ? MIN_RECOMMENDED_CALORIES_MALE : MIN_RECOMMENDED_CALORIES_FEMALE;
    if (recCal > 0 && recCal < calFloor) {
      const error = `Препоръчителните калории (${recCal} kcal) са под безопасния минимум (${calFloor} kcal за ${userData.gender})`;
      errors.push(error);
      stepErrors.step1_analysis.push(error);
    }
  }

  // 7b. Minimum fat grams (hormonal function requires ≥0.7g/kg)
  if (plan.analysis && plan.analysis.macroGrams && userData.weight) {
    const fatGrams = parseInt(plan.analysis.macroGrams.fats) || 0;
    const weight = parseFloat(userData.weight) || 70;
    const minFatGrams = Math.round(weight * MIN_FAT_GRAMS_PER_KG);
    if (fatGrams > 0 && fatGrams < minFatGrams) {
      const error = `Мазнините (${fatGrams}г) са под минималната нужда от ${minFatGrams}г (${MIN_FAT_GRAMS_PER_KG}г/кг) за хормонална функция`;
      errors.push(error);
      stepErrors.step1_analysis.push(error);
    }
  }

  if (compileProfile(userData || {}).direction === 'lose' && plan.summary && plan.summary.dailyCalories) {
    // Extract numeric calories
    const caloriesMatch = String(plan.summary.dailyCalories).match(/\d+/);
    if (caloriesMatch) {
      const calories = parseInt(caloriesMatch[0]);
      // For weight loss, calories should be reasonable (not too high)
      if (calories > 3000) {
        const error = 'Калориите са твърде високи за цел отслабване';
        errors.push(error);
        stepErrors.step2_strategy.push(error);
      }
    }
  }
  
  // 8. Check for medical conditions alignment (Step 2 - Strategy issue)
  if (userData.medicalConditions && Array.isArray(userData.medicalConditions)) {
    // Check for diabetes / insulin resistance + high carb plan.
    // Covers: questionnaire2 user who picked "Диабет / Инсулинова резистентност" (→ 'Диабет' and
    // 'Инсулинова резистентност' in the array) AND protocol users whose medicalConditions was
    // auto-populated to the clinicalProtocol.name string e.g. 'Инсулинова резистентност и Метаболитен синдром'.
    if (userData.medicalConditions.some(c =>
        c.includes('Диабет') || c.includes('Инсулинова резистентност')
      )) {
      const modifier = plan.strategy?.dietaryModifier || '';
      if (modifier.toLowerCase().includes('високовъглехидратно')) {
        const error = 'Планът съдържа високовъглехидратна диета, неподходяща при диабет';
        errors.push(error);
        stepErrors.step2_strategy.push(error);
      }
    }
    
    // Check for IBS/IBD + raw fiber heavy plan.
    // Covers: questionnaire2 user (→ 'IBS', 'IBD', 'Рефлукс') AND gi_issues protocol users
    // whose medicalConditions is auto-populated to 'Стомашно-чревни проблеми (...)'.
    if (userData.medicalConditions.some(c =>
        c.includes('IBS') || c.includes('IBD') || c.includes('Стомашно-чревни')
      )) {
      const modifier = plan.strategy?.dietaryModifier || '';
      if (!modifier.toLowerCase().includes('щадящ')) {
        // Warning, but not fatal error
        console.log('Warning: IBS/IBD detected but plan may not be gentle enough');
      }
    }
    
    // Check for PCOS + high carb plan
    if (userData.medicalConditions.includes('PCOS') || userData.medicalConditions.includes('СПКЯ') ||
        userData.medicalConditions.includes('Ендокринни') ||
        (userData.medicalConditions_Ендокринни_детайл && userData.medicalConditions_Ендокринни_детайл.includes('поликистозни'))) {
      const modifier = plan.strategy?.dietaryModifier || '';
      if (modifier.toLowerCase().includes('високовъглехидратно') || modifier.toLowerCase().includes('балансирано')) {
        console.log('Warning: PCOS detected - should prefer lower carb approach');
      }
    }
    
    // Check for anemia + vegetarian diet without iron supplementation (Step 4 - Final validation)
    if (userData.medicalConditions.includes('Анемия') && 
        userData.dietPreference && 
        (userData.dietPreference.includes('Вегетарианска') || userData.dietPreference.includes('Веган'))) {
      const supplements = plan.supplements || [];
      // Добавките са обекти { name, dosage, … } — проверява се името (не самият обект).
      const hasIronSupplement = supplements.some(s => /желяз|желез|iron/i.test(typeof s === 'string' ? s : String(s?.name || '')));
      if (!hasIronSupplement) {
        const error = 'При анемия и вегетарианска/веган диета е задължителна добавка с желязо';
        errors.push(error);
        stepErrors.step4_final.push(error);
      }
    }
  }
  
  // 8a. Лекарства ↔ добавки — по общата таблица (drug-interactions.js).
  if (Array.isArray(plan.supplements) && plan.supplements.length) {
    const ix = interactionsFor(userData);
    if (ix.rules.length) {
      const asObjects = plan.supplements.map(s => (typeof s === 'string' ? { name: s } : s));
      const { kept, dropped } = applySupplementInteractions(asObjects, ix);
      for (const d of dropped) {
        const error = `ОПАСНО: ${d.name} взаимодейства с ${d.because}`;
        errors.push(error);
        stepErrors.step4_final.push(error);
      }
      kept.forEach(s => {
        if (s.timing !== asObjects.find(o => o.name === s.name)?.timing) warnings.push(`${s.name}: ${s.timing}`);
      });
    }
  }
  
  // 9. Check for dietary preferences alignment (Step 4 - Final validation)
  if (userData.dietPreference && Array.isArray(userData.dietPreference)) {
    if (userData.dietPreference.includes('Вегетарианска') || userData.dietPreference.includes('Веган')) {
      // Check if plan contains meat (would be in forbidden)
      if (plan.recommendations && Array.isArray(plan.recommendations)) {
        const containsMeat = plan.recommendations.some(item => 
          /месо|пиле|риба|говеждо|свинско/i.test(item)
        );
        if (containsMeat && userData.dietPreference.includes('Веган')) {
          const error = 'Планът съдържа животински продукти, неподходящи за веган диета';
          errors.push(error);
          stepErrors.step4_final.push(error);
        }
      }
    }
  }
  
  // 10. Check for food repetition across days (Step 3 - Meal plan issue)
  // SIMPLIFIED REPETITION METRIC: Максимум 5 повтарящи се ястия в седмичния план
  if (plan.weekPlan) {
    const mealNames = new Set();
    const repeatedMeals = new Set();
    
    Object.keys(plan.weekPlan).forEach(dayKey => {
      const day = plan.weekPlan[dayKey];
      if (day && day.meals && Array.isArray(day.meals)) {
        day.meals.forEach(meal => {
          if (meal.name) {
            // Normalize meal name (lowercase, remove extra spaces)
            const normalizedName = meal.name.toLowerCase().trim().replace(/\s+/g, ' ');
            if (mealNames.has(normalizedName)) {
              repeatedMeals.add(normalizedName);
            }
            mealNames.add(normalizedName);
          }
        });
      }
    });
    
    // SIMPLIFIED RULE (Issue #11): Максимум 5 повтарящи се ястия
    if (repeatedMeals.size > 5) {
      warnings.push(`Планът съдържа твърде много повтарящи се ястия (${repeatedMeals.size} > 5). За разнообразие, ограничи повторенията до 5 ястия максимум. Повтарящи се: ${Array.from(repeatedMeals).slice(0, 5).join(', ')}`);
    }
  }
  
  // 11. Check for plan justification (Step 2 - Strategy issue)
  if (!plan.strategy || !plan.strategy.planJustification || plan.strategy.planJustification.length < 100) {
    const error = 'Липсва детайлна обосновка защо планът е индивидуален (минимум 100 символа)';
    errors.push(error);
    stepErrors.step2_strategy.push(error);
  }
  
  // 11a. Check for welcome message (Step 2 - Strategy issue)
  if (!plan.strategy || !plan.strategy.welcomeMessage || plan.strategy.welcomeMessage.length < 100) {
    const error = 'Липсва персонализирано приветствие за клиента (strategy.welcomeMessage, минимум 100 символа)';
    errors.push(error);
    stepErrors.step2_strategy.push(error);
  }
  
  // 10a. Check for meal count justification (Step 2 - Strategy issue)
  if (!plan.strategy || !plan.strategy.mealCountJustification || plan.strategy.mealCountJustification.length < 20) {
    const error = 'Липсва обосновка за избора на брой хранения (strategy.mealCountJustification)';
    errors.push(error);
    stepErrors.step2_strategy.push(error);
  }
  
  // 11. Check that analysis doesn't contain "Normal" severity problems (Step 1 - Analysis issue)
  if (plan.analysis && plan.analysis.keyProblems && Array.isArray(plan.analysis.keyProblems)) {
    const normalProblems = plan.analysis.keyProblems.filter(p => p.severity === 'Normal');
    if (normalProblems.length > 0) {
      const error = `Анализът съдържа ${normalProblems.length} "Normal" проблеми, които не трябва да се показват`;
      errors.push(error);
      stepErrors.step1_analysis.push(error);
    }
  }
  
  // 12. Auto-correct ADLE v8 hard bans in meal descriptions.
  // Instead of returning errors that trigger a correction loop, banned foods are
  // replaced in-place with the nearest acceptable alternative. Fixes are logged
  // as warnings so they remain visible without blocking the plan.
  if (plan.weekPlan) {
    Object.keys(plan.weekPlan).forEach(dayKey => {
      const day = plan.weekPlan[dayKey];
      if (day && day.meals && Array.isArray(day.meals)) {
        day.meals.forEach((meal, mealIndex) => {
          // Алтернатива със забранена храна не се предлага — тя не се поправя, просто отпада.
          if (Array.isArray(meal.alternatives)) {
            meal.alternatives = meal.alternatives.filter(alt => {
              const text = `${alt.name || ''} ${alt.description || ''}`.toLowerCase();
              if (/грах|peas/.test(text) && /риба|fish/.test(text)) return false;
              return applyFoodSubstitutions(structuredClone(alt), substitutions).length === 0;
            });
            if (!meal.alternatives.length) delete meal.alternatives;
          }
          // Apply substitutions from KV blacklist in one pass
          const fixes = applyFoodSubstitutions(meal, substitutions);
          if (fixes.length > 0) {
            warnings.push(`Ден ${dayKey}, хранене ${mealIndex + 1}: автокорекция: ${fixes.join(', ')}`);
          }

          // Auto-fix peas + fish combination: replace грах with броколи
          const mealText = `${meal.name || ''} ${meal.description || ''}`.toLowerCase();
          if (/грах|peas/.test(mealText) && /риба|fish/.test(mealText)) {
            const pFixes = applyFoodSubstitutions(meal, [
              { detect: 'грах', replace: 'броколи' },
              { detect: 'peas', replace: 'broccoli' }
            ]);
            if (pFixes.length > 0) {
              warnings.push(`Ден ${dayKey}, хранене ${mealIndex + 1}: автокорекция грах+риба: ${pFixes.join(', ')}`);
            }
          }

          // Honey/sugar/syrup: warning only (context-dependent, not auto-replaced)
          const correctedMealText = `${meal.name || ''} ${meal.description || ''}`.toLowerCase();
          if (/\b(мед|захар|сироп)\b(?=\s|,|\.|\))/.test(correctedMealText) && !/медицин|междин|сиропен/.test(correctedMealText)) {
            warnings.push(`Ден ${dayKey}, хранене ${mealIndex + 1}: Може да съдържа МЕД/ЗАХАР/СИРОП (hard ban от ADLE v8) - проверете`);
          }
        });
      }
    });
  }
  
  // Determine which step to restart from (earliest step with errors)
  let earliestErrorStep = null;
  if (stepErrors.step1_analysis.length > 0) {
    earliestErrorStep = 'step1_analysis';
  } else if (stepErrors.step2_strategy.length > 0) {
    earliestErrorStep = 'step2_strategy';
  } else if (stepErrors.step3_mealplan.length > 0) {
    earliestErrorStep = 'step3_mealplan';
  } else if (stepErrors.step4_final.length > 0) {
    earliestErrorStep = 'step4_final';
  }
  
  const { blockingErrors, errors: softErrors } = splitPlanValidationErrors(errors);

  return {
    isValid: blockingErrors.length === 0,
    blockingErrors,
    errors: softErrors,
    warnings,
    stepErrors,
    earliestErrorStep
  };
}

/** Семето на менюто: един клиент и една седмица дават едно и също меню. */
function planSeedOf(data, cycleNumber = 0) {
  return `${data?.email || data?.userId || data?.name || ''}:${cycleNumber}`;
}

/**
 * Сглобяване с проверка: понякога двигателят не уцелва целта на едно хранене
 * (около 3% от профилите — виж test:matrix) и проверката спира целия план или
 * седмичната адаптация. Тогава се сглобява наново с друго начало на подбора
 * (до 3 опита) — менюто е друго, правилата и калориите са същите. Проверява се
 * копие, а финалната проверка остава при извикващия.
 */
async function assembleEngineValidated(env, data, analysis, options = {}) {
  let plan = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    plan = assembleEnginePlan(data, analysis, { ...options, seedSalt: attempt ? `r${attempt}` : options.seedSalt });
    try {
      await finalizeValidatedPlan(env, JSON.parse(JSON.stringify(plan)), JSON.parse(JSON.stringify(data)));
      return plan;
    } catch (err) {
      if (!String(err?.message || '').includes('медицински прагове')) return plan;
      console.warn(`[engine] опит ${attempt + 1}: ${String(err.message).slice(0, 160)}`);
    }
  }
  // Никой опит не мина — извикващият решава (напр. седмичният преглед отлага намалението).
  if (plan?._meta) plan._meta.validationFailed = true;
  return plan;
}

/**
 * Планът от анализа: хранителна схема в обменни порции → седмично меню →
 * стратегия и обобщение. Макросите на анализа стават тези на плана — един
 * източник за приложението.
 *
 * @param {object} data
 * @param {object} analysis
 * @param {{ cycleNumber?: number, previousWeek?: string[], slotAvoid?: Array<{ day: number, type: string, avoid: string[] }>, dishPreference?: Record<string, number>, seedSalt?: string }} [options]
 */
function assembleEnginePlan(data, analysis, options = {}) {
  const kcal = parseFinalCalories(analysis.Final_Calories || analysis.recommendedCalories);
  const startedAt = Date.now();
  const engine = buildNutritionPlan(data, {
    kcal,
    seed: planSeedOf(data, options.cycleNumber) + (options.seedSalt ? `:${options.seedSalt}` : ''),
    previousWeek: options.previousWeek || [],
    slotAvoid: options.slotAvoid || [],
    dishPreference: options.dishPreference || {},
  });
  analysis.macroGrams = { ...engine.macros };
  analysis.macroRatios = {
    protein: Math.round(engine.macros.protein * 400 / kcal),
    carbs: Math.round(engine.macros.carbs * 400 / kcal),
    fats: Math.round(engine.macros.fats * 900 / kcal),
  };
  const strategy = buildEngineStrategy(engine, data, { kcal, freeDayNumber: engine.freeDayNumber });
  const summary = buildPlanSummary({
    userData: data,
    strategy,
    weekPlan: engine.weekPlan,
    bmr: parseFinalCalories(analysis.bmr) || calculateBMR(data),
    dailyCalories: kcal,
    protocolSupplements: getClinicalProtocol(data.clinicalProtocol)?.supplements || [],
    protocolName: getClinicalProtocol(data.clinicalProtocol)?.name || '',
  });
  const step3DurationMs = Date.now() - startedAt;
  const plan = overlayDeterministicPresentation({
    ...summary,
    weekPlan: engine.weekPlan,
    generationWarnings: [],
    planEngine: ENGINE_ID,
    step3Engine: ENGINE_ID,
    step3DurationMs,
  }, strategy);
  plan.analysis = analysis;
  plan.strategy = strategy;
  // „Избери храни“: какво от избора не влезе и с какво е допълнено — показва се в плана.
  if (engine.foodChoice) plan.foodChoice = engine.foodChoice;
  // Паметта за изборите на клиента пътува с плана (без отделен запис).
  if (options.dishPreference && Object.keys(options.dishPreference).length) plan.dishPreference = options.dishPreference;
  plan._meta = {
    generatedAt: new Date().toISOString(),
    cycleNumber: options.cycleNumber || 1,
    engine: buildPlanEngineMeta(analysis, strategy, plan, { step3DurationMs }),
  };
  syncPlanTargets(plan, analysis);
  console.log(`Plan engine ${ENGINE_ID}: ${strategy.profileCode} — ${step3DurationMs} ms`);
  return plan;
}

/**
 * AI помощникът (по желание): чете свободния текст на клиента и връща
 * предложения в затворен речник. Алгоритъмът проверява всяко от тях.
 * При липсващ промпт в KV или при грешка — null, планът се генерира същото.
 */
async function aiHelperJson(env, promptKey, vars, data, stepName) {
  try {
    const template = await getCustomPrompt(env, promptKey);
    if (!template || !String(template).trim()) return null;
    const prompt = Object.entries(vars).reduce((t, [k, v]) => t.split(`{${k}}`).join(String(v)), String(template));
    const response = await callAIModel(env, prompt, 900, stepName, null, data, null);
    return parseAIResponse(response);
  } catch (error) {
    console.warn(`${stepName}: AI помощникът е пропуснат — ${error.message}`);
    return null;
  }
}

const freeTextBlock = (items) => (items.length ? items.map(i => `- ${i.text}`).join('\n') : 'няма');

/** PLAN_AI_VOICE=0 изключва гласа на плана (по подразбиране е включен). */
function planVoiceEnabled(env = {}) {
  const v = env?.PLAN_AI_VOICE;
  return !(v === '0' || v === 'false' || v === false);
}

/**
 * Гласът на плана: AI чете човека (портрет, тригери, стил) и пише писмото,
 * насоките, навиците и бележките към ястията в подходящ за него тон. Числата и
 * храните не се пипат; всеки текст минава през normalizePlanVoice. При грешка
 * планът остава с детерминистичните текстове.
 * @param {{ reuse?: object|null }} [options] reuse — гласът от предишната версия (промяна от чата)
 */
async function writePlanVoice(env, data, plan, options = {}) {
  if (!plan?.weekPlan || !planVoiceEnabled(env)) return plan;
  const blockedTerms = [...(plan.strategy?.foodsToAvoid || []), ...(data?._engineBlockedTerms || [])];
  if (options.reuse && typeof options.reuse === 'object') {
    // Същият човек, същият тон — бележките остават само за ястията, които са в новото меню.
    const voice = normalizePlanVoice({ ...options.reuse, mealNotes: Object.entries(options.reuse.mealNotes || {}).map(([dishId, note]) => ({ dishId, note })) },
      { dishIds: planDishIds(plan.weekPlan), blockedTerms });
    if (voice) applyPlanVoice(plan, voice);
    return plan;
  }
  try {
    const template = (await getCustomPrompt(env, 'admin_plan_voice_prompt')) || DEFAULT_PLAN_VOICE_PROMPT;
    const vars = planVoiceVars(compileProfile(data), data, plan);
    const prompt = Object.entries(vars).reduce((s, [k, v]) => s.split(`{${k}}`).join(String(v)), String(template));
    const response = await callAIModel(env, prompt, 3500, 'plan_voice', null, data, null);
    const ctx = { dishIds: planDishIds(plan.weekPlan), blockedTerms };
    /** @type {Array<{ field: string, text: string, reason: string }>} */
    const rejected = [];
    let voice = normalizePlanVoice(parseAIResponse(response), ctx, rejected);
    // Отхвърленото не се изхвърля веднага: един опит AI да го поправи по причината.
    // Поправеното минава през същата проверка; иначе остават текстовете на двигателя.
    if (rejected.length) {
      try {
        const repairPrompt = voiceRepairPrompt(rejected, { address: voice?.tone?.address });
        const repaired = await callAIModel(env, repairPrompt, 1500, 'plan_voice_repair', null, data, null);
        voice = mergeVoiceRepair(voice, parseAIResponse(repaired), ctx);
        console.log(`plan_voice: поправка на ${rejected.length} текста (${[...new Set(rejected.map(r => r.reason))].join('; ')})`);
      } catch (error) {
        console.warn(`plan_voice: поправката е пропусната — ${error.message}`);
      }
    }
    if (voice) {
      applyPlanVoice(plan, voice);
      if (plan._meta) plan._meta.voice = voiceSummary(voice);
    }
    console.log(`plan_voice: ${voiceSummary(voice)}`);
  } catch (error) {
    console.warn(`plan_voice: гласът е пропуснат — ${error.message}`);
  }
  return plan;
}

/** Хаковете в Насоки: личните навици заменят общите по цел; клиничният протокол остава отпред. */
function personalHacks(plan, baseHacks, protocolHacks = null) {
  const personal = Array.isArray(plan?.personalHabits) ? plan.personalHabits : [];
  if (Array.isArray(protocolHacks) && protocolHacks.length) return [...protocolHacks.slice(0, 3), ...personal.slice(0, 4)];
  return personal.length ? [...personal] : baseHacks;
}

/**
 * Приемане на клиента: AI чете свободния текст и неразпознатите отговори В
 * КОНТЕКСТА на вече разбрания профил и връща допълнителни кодове (кеш по текста).
 */
async function applyIntakeHints(env, data) {
  await applyFoodChoiceNames(env, data);
  const items = collectFreeText(data);
  // Динамичните и протоколните въпроси — с текста на въпроса (без дублиране на свободния текст).
  const freeFields = new Set(items.map(i => i.field));
  const answers = collectQuestionAnswers(data, protocolQuestionLabels(data.clinicalProtocol))
    .filter(a => !freeFields.has(a.field));
  // Профилът без старите подсказки — за да се чете същото при всяко извикване.
  const { _aiHints: previous, ...rest } = data;
  const profile = compileProfile(rest);
  const unmapped = profile.unmapped || [];
  if (!items.length && !unmapped.length && !answers.length) {
    delete data._aiHints;
    return;
  }
  const hash = textHash([...items, ...answers, ...unmapped.map(u => ({ field: 'unmapped', text: u }))]);
  if (previous?.hash === hash) return;
  const raw = await aiHelperJson(env, 'admin_intake_hints_prompt', {
    freeText: freeTextBlock(items),
    answers: freeTextBlock(answers),
    profileSummary: profileBrief(profile),
    unmapped: unmapped.length ? unmapped.map(u => `- ${u}`).join('\n') : 'няма',
    exclusionsList: describeCodes(VOCABULARY.exclusions),
    clinicalList: describeCodes(VOCABULARY.clinical),
    behaviorsList: describeCodes(VOCABULARY.behaviors),
    stylesList: VOCABULARY.styles.join(', '),
    patternsList: VOCABULARY.patterns.join(', '),
    approachList: describeCodes(VOCABULARY.approach),
  }, data, 'intake_hints');
  const hints = normalizeIntakeHints(raw);
  if (hints) data._aiHints = { ...hints, hash };
  else delete data._aiHints;
}

/**
 * „Избери храни“: собствени продукти, които двигателят не разпознава (друг език,
 * друг запис) — AI ги свежда до храните на двигателя, само от затворения речник.
 * Без промпт в KV или при грешка непознатите остават в отчета на плана (foodChoice).
 */
async function applyFoodChoiceNames(env, data) {
  const names = unresolvedChoiceNames(data);
  if (!names.length) {
    delete data._foodChoiceNames;
    return;
  }
  const hash = textHash(names.map(text => ({ field: 'food_choice', text })));
  if (data._foodChoiceNames?.hash === hash) return;
  const raw = await aiHelperJson(env, 'admin_food_choice_prompt', {
    names: names.map(n => `- ${n}`).join('\n'),
    foods: choiceVocabulary().join(', '),
  }, { ...data, lang: '' }, 'food_choice'); // без указание за език: отговорът са имена от речника
  data._foodChoiceNames = { names: normalizeChoiceNames(raw, names), hash };
}

/* ─── Съвет: алгоритъм + AI (nutrition-engine/council.js) ───────────────── */

/** AI_COUNCIL=0 изключва обсъждането (по подразбиране е включено, ако промптът е в KV). */
function councilEnabled(env = {}) {
  const v = env?.AI_COUNCIL;
  return !(v === '0' || v === 'false' || v === false);
}

const GOAL_OPINION_SCHEMA = '{ "stance": "agree | adjust | object", "direction": "lose | recomp | gain | maintain", "intakePct": 0, "extraGoals": [], "lead": [], "argument": "", "concerns": [] }';
const WEEKLY_OPINION_SCHEMA = '{ "stance": "agree | adjust | object", "calorieAdjust": 0, "addModifications": [], "removeModifications": [], "argument": "", "concerns": [] }';

function goalProposalText(model) {
  const names = model.codes.map(c => GoalModel.GOAL_NAMES[c] || c).join(', ');
  const phases = model.phases.map(ph => `${ph.label}${ph.until ? ` (до ${ph.until.metric === 'weight' ? `${ph.until.value} кг` : `талия ${ph.until.value} см`})` : ''}`).join(' → ');
  return [
    `Посока: ${model.direction} — ${model.directionLabel}`,
    `Прием: ${model.intakePct > 0 ? '+' : ''}${model.intakePct}% спрямо дневния разход`,
    `Цели: ${names} (основна: ${GoalModel.GOAL_NAMES[model.primary] || model.primary})`,
    `Водещи показатели: ${model.lead.join(', ')}`,
    `Фази: ${phases}`,
    `Мотиви: ${model.reasons.join('; ') || '—'}`,
  ].join('\n');
}

function goalLimitsText(lim) {
  return `прием между ${lim.minPct}% и ${lim.maxPct}%; разрешени посоки: ${lim.allowed.join(', ')}${lim.reasons.length ? `; ${lim.reasons.join('; ')}` : ''}`;
}

function bodyText(model, profile) {
  const b = model.body;
  const risk = (v) => (v == null ? 'не е измерено' : ['норма', 'повишено', 'високо'][v] || String(v));
  return [
    `ИТМ ${b.bmi ?? '?'}; излишък на мазнини (0–4): ${b.excess}`,
    `талия: ${risk(b.waistRisk)}; % мазнини: ${risk(b.fatRisk)}`,
    `възраст ${profile.age ?? '?'}${b.older ? ' (над 65)' : ''}; тренировки ${profile.activity.sportDays} дни седмично`,
  ].join('\n');
}

function historyText(history) {
  const rows = (history || []).slice(-5).map(h => `- цикъл ${h.cycleNumber ?? '?'}: тегло ${h.weightKg ?? '?'} кг (${h.weight || '—'}), талия ${h.waistCm ?? '—'}, спазен: ${h.followed == null ? '?' : h.followed ? 'да' : 'не'}, корекция ${h.calorieAdjust || 0} kcal`);
  return rows.length ? rows.join('\n') : 'няма';
}

/** Профилът без решението на съвета — предложението на алгоритъма. */
function compileWithoutCouncil(data, extraGoals = []) {
  const { _goalCouncil, ...rest } = data || {};
  return compileProfile(extraGoals.length ? { ...rest, _goalCouncil: { extraGoals } } : rest);
}

/**
 * Посоката и силата на целта — обсъдени между алгоритъма и AI. Решението се пази в
 * data._goalCouncil и важи, докато предложението на алгоритъма и контекстът са същите;
 * всички синхронни сметки (калории, белтък, преглед) го четат през compileProfile.
 * @param {{ history?: any[], answersText?: string }} [ctx]
 */
async function conveneGoalCouncil(env, data, ctx = {}) {
  if (!councilEnabled(env) || !data) return null;
  const prev = data._goalCouncil || null;
  const current = compileWithoutCouncil(data, prev?.extraGoals || []);
  // Ново обсъждане само при реална промяна: друго предложение на алгоритъма (тегло,
  // фаза, цели) или друг контекст (текст, състояния, активност, документи). Отговорите от
  // всеки преглед и всяка синхронизация на устройство НЕ го пускат наново — цената.
  const contextHash = textHash([
    ...collectFreeText(data),
    { field: 'goal', text: JSON.stringify([data.goal, data.goal_other, data.clinicalProtocol]) },
    { field: 'profile', text: JSON.stringify([current.clinical, current.protocol, current.activity.daily, current.activity.sportBand, current.stress, current.diet.pattern]) },
    { field: 'documents', text: (data._enrichment?.documents || []).map(d => d.key || d.at || '').join(',') },
  ]);
  if (prev?.contextHash === contextHash && prev?.signature === current.goalModel.algorithm.signature) return prev;

  const base = compileWithoutCouncil(data);
  const vars = {
    proposal: goalProposalText(base.goalModel),
    profileSummary: profileBrief(base),
    body: bodyText(base.goalModel, base),
    goals: [`отметки: ${[].concat(data.goal || []).join(', ') || 'няма'}`, data.goal_other ? `друго: ${data.goal_other}` : '', data.clinicalProtocol ? `клинична карта: ${data.clinicalProtocol}` : ''].filter(Boolean).join('\n'),
    freeText: freeTextBlock(collectFreeText(data)),
    enrichment: profileContextText(data._enrichment) || 'няма',
    history: [historyText(ctx.history), ctx.answersText ? `\nОТГОВОРИ ОТ ТОЗИ ПРЕГЛЕД:\n${ctx.answersText}` : ''].join(''),
    hardLimits: goalLimitsText(base.goalModel.limits),
    softPct: GOAL_SOFT_PCT,
    goalCodes: Object.entries(GoalModel.GOAL_NAMES).map(([k, v]) => `${k} — ${v}`).join(', '),
    leadMetrics: GoalModel.LEAD_METRICS.join(', '),
  };
  let extraGoals = [];
  let model = base.goalModel;
  const outcome = await deliberate({
    ask: async () => normalizeGoalOpinion(await aiHelperJson(env, 'admin_goal_council_prompt', vars, data, 'goal_council')),
    rebut: async (opinion, objections) => normalizeGoalOpinion(await aiHelperJson(env, 'admin_council_rebuttal_prompt', {
      previous: JSON.stringify(opinion),
      objections: objections.map(o => `- ${o}`).join('\n'),
      hardLimits: vars.hardLimits,
      schema: GOAL_OPINION_SCHEMA,
      context: [vars.proposal, vars.profileSummary, vars.body, vars.goals, vars.freeText].join('\n\n'),
    }, data, 'council_rebuttal')),
    review: (opinion, round) => {
      // Прочетените от AI цели влизат като отметки — проверява се спрямо преизчисленото предложение.
      extraGoals = [...new Set([...extraGoals, ...(opinion?.extraGoals || [])])];
      model = compileWithoutCouncil(data, extraGoals).goalModel;
      return reviewGoalOpinion(model, opinion, round);
    },
  });
  const { result, opinion, transcript } = outcome;
  if (!opinion) return prev; // без AI — остава досегашното (или чистият алгоритъм)
  const changed = result.verdict !== 'agree' || (opinion.lead || []).length;
  const record = {
    signature: model.algorithm.signature,
    contextHash,
    extraGoals,
    decision: changed ? {
      signature: model.algorithm.signature,
      direction: result.direction,
      intakePct: result.intakePct,
      lead: opinion.lead || [],
      summary: councilSummary(result, opinion),
      verdict: result.verdict,
    } : null,
    verdict: result.verdict,
    algorithm: { direction: model.algorithm.direction, intakePct: model.algorithm.intakePct },
    concerns: opinion.concerns || [],
    transcript: transcript.slice(-6),
    at: new Date().toISOString(),
  };
  data._goalCouncil = record;
  console.log(`[council] цел: ${result.verdict}; алгоритъм ${model.algorithm.direction} ${model.algorithm.intakePct}% → ${result.direction} ${result.intakePct}%${extraGoals.length ? `; цели от текста: ${extraGoals.join(',')}` : ''}`);
  return record;
}

/**
 * Седмичната корекция — обсъдена между алгоритъма и AI. Променя decision на място
 * (калории, промени в менюто, съобщение) и записва хода на обсъждането в decision.council.
 * @param {{ kcal: number, tdee: number, floorKcal: number, baseKcal: number, direction: string, checkin: object,
 *   goalModel: object, answersText: string, analytics: object, history: any[] }} ctx
 */
async function reviewWeeklyDecisionWithCouncil(env, data, decision, ctx) {
  if (!councilEnabled(env)) return decision;
  const lim = weeklyLimits(ctx);
  const a = ctx.analytics || {};
  const vars = {
    goal: goalProposalText(ctx.goalModel),
    proposal: [
      `Корекция: ${decision.calorieAdjust > 0 ? '+' : ''}${decision.calorieAdjust} kcal на ден (сега ${ctx.kcal}, разход ${ctx.tdee}, минимум ${ctx.floorKcal})`,
      `Промени в менюто: ${decision.modifications.join(', ') || 'няма'}`,
      `Мотиви: ${decision.reasoning || '—'}`,
    ].join('\n'),
    algoDelta: decision.calorieAdjust,
    answers: ctx.answersText || 'няма',
    analytics: `спазване на храненията ${a.mealAdherence ?? '?'}% (${a.mealDays || 0} дни), средна оценка ${a.avgScore ?? '?'}, дни с отметки ${a.daysRecorded ?? '?'}, вредни храни ${a.junk7 ?? 0}`,
    history: historyText(ctx.history),
    enrichment: profileContextText(data._enrichment) || 'няма',
    profileSummary: profileBrief(compileProfile(data)),
    hardLimits: `корекция между ${lim.min} и ${lim.max} kcal${lim.reasons.length ? `; ${lim.reasons.join('; ')}` : ''}`,
    softKcal: WEEKLY_SOFT_KCAL,
    modificationCodes: COUNCIL_MODIFICATION_CODES.map(k => `${k} (${PLAN_MODIFICATION_CODES[k]})`).join(', '),
  };
  const review = (opinion, round) => reviewWeeklyOpinion(decision, opinion, ctx, round);
  const { result, opinion, transcript } = await deliberate({
    ask: async () => normalizeWeeklyOpinion(await aiHelperJson(env, 'admin_weekly_council_prompt', vars, data, 'weekly_council')),
    rebut: async (op, objections) => normalizeWeeklyOpinion(await aiHelperJson(env, 'admin_council_rebuttal_prompt', {
      previous: JSON.stringify(op),
      objections: objections.map(o => `- ${o}`).join('\n'),
      hardLimits: vars.hardLimits,
      schema: WEEKLY_OPINION_SCHEMA,
      context: [vars.proposal, vars.answers, vars.analytics, vars.history].join('\n\n'),
    }, data, 'council_rebuttal')),
    review,
  });
  if (!opinion) return decision;
  decision.council = { verdict: result.verdict, concerns: opinion.concerns || [], transcript: transcript.slice(-6), algorithm: { calorieAdjust: decision.calorieAdjust, modifications: [...decision.modifications] } };
  if (result.verdict === 'agree') return decision;
  const delta = result.calorieAdjust;
  decision.calorieAdjust = delta;
  decision.kcal = Math.round(ctx.kcal + delta);
  decision.modifications = result.modifications;
  decision.changeSummary = [
    ...(delta ? [`Калории: ${delta > 0 ? '+' : ''}${delta} kcal на ден`] : []),
    ...decision.changeSummary.filter(c => !/^Калории:/.test(c)),
  ].slice(0, 4);
  decision.adaptationLevel = delta || decision.modifications.length ? 2 : 1;
  const message = weeklyMessage(decision, { adherence: decision.adherence });
  decision.headline = message.headline;
  decision.motivationMessage = message.message;
  decision.reasoning = `${decision.reasoning} ${councilSummary(result, opinion)}`.trim();
  console.log(`[council] седмица: ${result.verdict}; ${decision.council.algorithm.calorieAdjust} → ${delta} kcal`);
  return decision;
}

/* ─── Без да чакаме прегледа: безопасност веднага, пропуснат преглед след 3 дни ─── */

const WEEKLY_DUE_PREFIX = 'weekly_due:';
/** Най-много толкова автоматични прегледа на едно ръчно пускане на резервата (processOverdueWeekly). */
const AUTO_WEEKLY_PER_RUN = 20;

/**
 * Срокът на следващия седмичен преглед — в метаданните на ключ, за да може cron
 * да намери просрочените само със списък на ключовете (без четене на профили).
 */
async function scheduleWeeklyDue(env, userId, dueMs) {
  if (!env?.page_content || !userId || !Number.isFinite(dueMs)) return;
  try {
    await env.page_content.put(`${WEEKLY_DUE_PREFIX}${userId}`, '1', { metadata: { due: Math.round(dueMs) }, expirationTtl: 60 * 86400 });
  } catch (e) {
    console.warn('[AutoWeekly] срокът не е записан:', e.message);
  }
}

/** Cron: просрочените с над 3 дни прегледи — автоматично, по наличните данни. */
/** Пропуснат седмичен преглед за един клиент — при отваряне на приложението. 1 четене, ако не е време. */
async function runOverdueWeeklyFor(env, userId, now = Date.now()) {
  if (!env?.page_content || !userId) return 'none';
  const { value, metadata } = await env.page_content.getWithMetadata(`${WEEKLY_DUE_PREFIX}${userId}`);
  const due = Number(metadata?.due) || 0;
  if (value == null || !due || now - due < WEEKLY_OVERDUE_GRACE_MS) return 'none';
  return runAutoWeekly(env, userId, now, due);
}

async function processOverdueWeekly(env, now = Date.now()) {
  if (!env?.page_content) return 0;
  let started = 0;
  let cursor;
  do {
    const page = await env.page_content.list({ prefix: WEEKLY_DUE_PREFIX, cursor });
    for (const k of page.keys) {
      const due = Number(k.metadata?.due) || 0;
      if (!due || now - due < WEEKLY_OVERDUE_GRACE_MS) continue;
      const userId = k.name.slice(WEEKLY_DUE_PREFIX.length);
      const result = await runAutoWeekly(env, userId, now, due).catch(e => {
        console.warn(`[AutoWeekly] ${userId}: ${e.message}`);
        return 'error';
      });
      console.log(`[AutoWeekly] ${userId}: ${result}`);
      if (result === 'started' && ++started >= AUTO_WEEKLY_PER_RUN) return started;
    }
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  return started;
}

/**
 * Един автоматичен преглед — по правилата в autoWeeklyAction (monitoring.js).
 * @returns {Promise<'started'|'wait'|'no-plan'|'pending'|'dormant'|'quiet'|'streak'|'unpaid'>}
 */
async function runAutoWeekly(env, userId, now = Date.now(), dueMs = now - WEEKLY_OVERDUE_GRACE_MS) {
  const dueKey = `${WEEKLY_DUE_PREFIX}${userId}`;
  const profile = await kvGetJSON(env, `user_profile:${userId}`);
  const state = profile?.plan?.weekPlan ? ((await kvGetJSON(env, `game_state:${userId}`)) || {}) : {};
  const history = profile?.weeklyAdaptHistory || [];
  const action = autoWeeklyAction({
    hasPlan: Boolean(profile?.plan?.weekPlan),
    pending: Boolean(profile?.pendingWeekly),
    lastReviewMs: Date.parse(history[history.length - 1]?.at || profile?.planUpdatedAt || 0) || 0,
    activeMs: Math.max(Date.parse(state.updatedAt || 0) || 0, Date.parse(profile?.enrichment?.updatedAt || 0) || 0),
    autoStreak: Number(profile?.autoWeeklyStreak) || 0,
    dueMs,
    now,
  });
  if (action === 'no-plan' || action === 'dormant') {
    await env.page_content.delete(dueKey);
    return action;
  }
  if (action === 'streak' || action === 'quiet') {
    await scheduleWeeklyDue(env, userId, now + WEEKLY_CYCLE_MS);
    return action;
  }
  if (action !== 'run') return action; // 'pending' — срокът се записва наново при нея
  // Включена стена: автоматичният седмичен преглед (AI) е само за платено ниво.
  if (await paywallEnabled(env) && !Pricing.allows(normalizeAccess(await readAccess(env, userId), now).tier, 'weekly')) {
    await scheduleWeeklyDue(env, userId, now + WEEKLY_CYCLE_MS);
    return 'unpaid';
  }
  const cycleNumber = nextWeeklyCycle(history, state.gameWeeklyAI);
  const jobId = crypto.randomUUID();
  // Последните 3 седмици стигат за прегледа и пазят съобщението в опашката малко.
  const fromKey = new Date(now - 21 * 86400000).toISOString().slice(0, 10);
  const gameData = Object.fromEntries(Object.entries(state.gameData || {}).filter(([k]) => k >= fromKey));
  const payload = {
    userId,
    clientId: profile.clientId || '',
    gameData,
    gameWeeklyAI: { ...(state.gameWeeklyAI || {}), cycleNumber },
    answers: [],
    questions: [],
    auto: true,
  };
  // Срокът се мести веднага — следващият cron не пуска същия преглед втори път.
  await scheduleWeeklyDue(env, userId, now + WEEKLY_CYCLE_MS);
  if (env.PLAN_QUEUE) {
    await env.page_content.put(PLAN_JOB_PREFIX + jobId, JSON.stringify({ status: 'pending', type: 'weekly_adapt', auto: true, startedAt: now }), { expirationTtl: PLAN_JOB_TTL_SEC });
    await env.PLAN_QUEUE.send({ jobId, type: 'weekly_adapt', payload }, { contentType: 'json' });
  } else {
    await runWeeklyAdaptation(env, payload, jobId);
  }
  return 'started';
}

/**
 * Безопасността не чака прегледа: менюто се сглобява наново с новите ограничения
 * (калориите остават — те се пипат на прегледа), клиентът получава известие.
 * Ако новата седмица вече чака, и тя се сглобява наново.
 */
async function runSafetyRebuild(env, payload, jobId) {
  const { userId, reasons = [] } = payload || {};
  const profile = await kvGetJSON(env, `user_profile:${userId}`);
  if (!profile?.plan?.weekPlan || !profile.userData) return;
  const data = JSON.parse(JSON.stringify(profile.userData));
  // Обогатяването (изследвания, документи) се чете от този профил.
  data.userId = userId;
  const plan = await regeneratePlanFromChat(env, data, profile.plan);
  const now = new Date().toISOString();
  profile.plan = plan;
  profile.planUpdatedAt = now;
  if (profile.pendingWeekly?.plan) {
    try {
      profile.pendingWeekly.plan = await regeneratePlanFromChat(env, JSON.parse(JSON.stringify(profile.pendingWeekly.userData || profile.userData)), profile.pendingWeekly.plan);
    } catch (e) {
      console.warn('[SafetyRebuild] чакащата седмица не е сглобена наново:', e.message);
    }
  }
  // Причините от recalcLevel — с думи за клиента.
  const words = [...new Set(reasons.map(r => (r.startsWith('граници за безопасност') ? 'новите ти изследвания'
    : r === 'здравословно състояние' ? 'здравословното ти състояние'
      : r.startsWith('лекарства') ? 'лекарствата, които приемаш' : null)).filter(Boolean))];
  const why = words.length ? words.slice(0, 2).join(' и ') : 'новите ти данни';
  profile.weeklyAdaptNotice = {
    id: jobId,
    kind: 'safety',
    headline: 'Планът е обновен',
    message: `Менюто е съобразено с ${why}. Калориите остават; останалото ще прегледаме на седмичния преглед.`,
    changes: [],
    at: now,
    changed: true,
  };
  const ttl = userId.startsWith('fb_') ? 365 * 24 * 60 * 60 : 90 * 24 * 60 * 60;
  await kvPutJSON(env, `user_profile:${userId}`, profile, ttl);
  if (profile.clientId) {
    try {
      const client = await kvGetJSON(env, `client:${profile.clientId}`);
      if (client) {
        client.plan = plan;
        client.planUpdatedAt = now;
        client.weeklyAdaptNotice = profile.weeklyAdaptNotice;
        if (profile.pendingWeekly) client.pendingWeekly = profile.pendingWeekly;
        await kvPutJSON(env, `client:${profile.clientId}`, client, null);
      }
    } catch (e) {
      console.warn('[SafetyRebuild] картонът не е обновен:', e.message);
    }
  }
  console.log(`[SafetyRebuild] ${userId}: менюто е сглобено наново (${why})`);
}

const COUNCIL_OUTCOME_PREFIX = 'council_outcome:';
const COUNCIL_OUTCOME_TTL = 400 * 24 * 60 * 60;

/**
 * Резултатът от предишното седмично решение — какво предложи алгоритъмът, какво
 * реши съветът и какво стана с тялото след това. Записва се като метаданни на
 * ключ в KV: обобщението чете само списъка с ключове, без отделно четене на всеки.
 */
async function recordCouncilOutcome(env, history, decision, jobId) {
  const list = Array.isArray(history) ? history : [];
  const prev = list[list.length - 1];
  if (!env?.page_content || !prev?.direction) return; // само решения, взети с модела на целта
  try {
    const outcome = councilOutcome(prev, decision.context?.checkin || {});
    const meta = {
      c: prev.cycleNumber ?? null,
      dir: prev.direction,
      adir: prev.algoDirection ?? null,
      gv: prev.goalCouncil ?? null,
      wv: prev.council ?? null,
      ad: prev.algoDelta ?? null,
      fd: prev.calorieAdjust ?? null,
      ok: outcome.onTrack,
      fol: decision.followed ?? null,
      chg: outcome.weeklyChangeKg,
      wst: outcome.waistChangeCm,
    };
    const day = new Date().toISOString().slice(0, 10);
    await env.page_content.put(`${COUNCIL_OUTCOME_PREFIX}${day}:${jobId || crypto.randomUUID()}`, '1', { metadata: meta, expirationTtl: COUNCIL_OUTCOME_TTL });
  } catch (e) {
    console.warn('[council] резултатът не е записан:', e.message);
  }
}

/**
 * GET /api/admin/council-stats?days=90 — помага ли AI: по групи (без AI / съгласен /
 * коригирал / несъгласен) колко решения, колко с измерен резултат, колко в посоката.
 */
async function handleCouncilStats(request, env) {
  if (!env.page_content) return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
  const days = Math.min(400, Math.max(1, Number(new URL(request.url).searchParams.get('days')) || 90));
  const from = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  const records = [];
  let cursor;
  for (let page = 0; page < 50; page++) {
    const res = await env.page_content.list({ prefix: COUNCIL_OUTCOME_PREFIX, cursor, limit: 1000 });
    for (const k of res.keys) {
      if (k.name.slice(COUNCIL_OUTCOME_PREFIX.length, COUNCIL_OUTCOME_PREFIX.length + 10) < from || !k.metadata) continue;
      const m = k.metadata;
      records.push({ goal: m.gv, weekly: m.wv, onTrack: m.ok, followed: m.fol, direction: m.dir });
    }
    if (res.list_complete || !res.cursor) break;
    cursor = res.cursor;
  }
  return jsonResponse({ success: true, days, ...summarizeCouncilOutcomes(records) });
}

/** Обсъждането, което специалистът трябва да види: несъгласие или тревога от AI. */
async function noteCouncilForSpecialist(env, clientId, entry) {
  if (!clientId || !entry || (entry.verdict !== 'dissent' && !(entry.concerns || []).length)) return;
  try {
    const client = await kvGetJSON(env, `client:${clientId}`);
    if (!client) return;
    client.councilLog = [...(client.councilLog || []), { ...entry, at: new Date().toISOString() }].slice(-10);
    await kvPutJSON(env, `client:${clientId}`, client, null);
  } catch (e) {
    console.warn('[council] картонът не е обновен:', e.message);
  }
}

/** Прегледът на готовото меню от AI: замени на конкретни хранения, които алгоритъмът изпълнява. */
async function reviewMenuWithAI(env, data, plan, rebuild) {
  const raw = await aiHelperJson(env, 'admin_menu_review_prompt', {
    freeText: freeTextBlock(collectFreeText(data)),
    menu: weekDigest(plan.weekPlan),
  }, data, 'menu_review');
  const swaps = normalizeSwaps(raw, plan.weekPlan);
  if (!swaps.length) return plan;
  try {
    const next = await rebuild(swaps);
    next._meta.aiSwaps = swaps;
    return next;
  } catch (error) {
    console.warn(`menu_review: замените не се изпълниха — ${error.message}`);
    return plan;
  }
}

/**
 * Генерира плана: анализ по правила (AI текст само по желание) → двигател.
 * AI не взема решения в плана.
 */
async function generatePlanMultiStep(env, data, onAnalysisReady = null) {
  enrichUserDataEngineContext(data);
  const sessionId = generateUniqueId('session');
  const tokens = { input: 0, output: 0, total: 0 };
  // Безплатно ниво при включена стена: само алгоритъмът, без разход за AI.
  const aiLite = data._aiLite === true;
  try {
    if (!aiLite) await applyIntakeHints(env, data);
    // Посоката и силата на целта: алгоритъмът предлага, AI преглежда, алгоритъмът проверява.
    if (!aiLite) await conveneGoalCouncil(env, data);
    const analysis = await runStep1Analysis(env, data, sessionId, 'step1_analysis', null, tokens);
    if (typeof onAnalysisReady === 'function') {
      try {
        await onAnalysisReady(analysis);
      } catch (progressError) {
        console.warn('Could not persist partial analysis status:', progressError);
      }
    }
    let plan = await assembleEngineValidated(env, data, analysis);
    if (!aiLite) {
      plan = await reviewMenuWithAI(env, data, plan, (swaps) => assembleEngineValidated(env, data, analysis, { slotAvoid: swaps }));
      plan = await writePlanVoice(env, data, plan);
    }
    plan._meta.tokenUsage = tokens;
    if (aiLite) plan._meta.aiLite = true;
    await finalizeAISessionLogs(env, sessionId);
    return plan;
  } catch (error) {
    console.error('Plan generation failed:', error);
    await finalizeAISessionLogs(env, sessionId).catch(() => {});
    throw new Error(`Генерирането на план се провали: ${error.message}`);
  }
}

/**
 * Helper function to get custom prompt from KV storage
 */
async function getCustomPrompt(env, promptKey) {
  if (!env || !env.page_content) {
    return null;
  }
  
  // Check cache first
  const now = Date.now();
  if (customPromptsCache[promptKey] && 
      customPromptsCacheTime[promptKey] && 
      (now - customPromptsCacheTime[promptKey]) < CUSTOM_PROMPTS_CACHE_TTL) {
    console.log(`[Cache HIT] Custom prompt '${promptKey}' from cache`);
    return customPromptsCache[promptKey];
  }
  
  console.log(`[Cache MISS] Loading custom prompt '${promptKey}' from KV`);
  try {
    const prompt = await env.page_content.get(promptKey);
    
    // Cache the result (even if null, to avoid repeated KV reads for non-existent keys)
    customPromptsCache[promptKey] = prompt;
    customPromptsCacheTime[promptKey] = now;
    
    return prompt;
  } catch (error) {
    console.error(`Error fetching custom prompt ${promptKey}:`, error);
    return null;
  }
}

/** Prompts live in KV/prompts/ — uploaded via ./KV/upload-kv-keys.sh */
async function requireKvPrompt(env, promptKey) {
  const prompt = await getCustomPrompt(env, promptKey);
  if (!prompt || !String(prompt).trim()) {
    throw new Error(`Липсва промпт "${promptKey}" в KV. Качете от KV/prompts/: ./KV/upload-kv-keys.sh`);
  }
  return prompt;
}

/**
 * Check if a prompt already includes JSON format instructions
 * Used to avoid adding duplicate JSON format instructions to custom prompts
 * 
 * @param {string} prompt - The prompt text to check
 * @returns {boolean} - True if JSON instructions are detected, false otherwise
 */
function hasJsonFormatInstructions(prompt) {
  // Check for common JSON format instruction markers in Bulgarian
  // Note: Includes both generic markers and prompt-specific ones for comprehensive detection
  const jsonMarkers = [
    'JSON формат',           // "JSON format" - generic
    'ФОРМАТ НА ОТГОВОР',     // "RESPONSE FORMAT" - generic
    'Върни САМО JSON',       // "Return ONLY JSON" - generic
    'Върни JSON',            // "Return JSON" - generic
    'Върни ПЪЛНИЯ КОРИГИРАН план' // "Return FULL CORRECTED plan" - correction prompt specific
  ];
  
  return jsonMarkers.some(marker => prompt.includes(marker));
}

const JSON_FORMAT_REMINDER = '\n\n=== ФОРМАТ ===\nОтговори САМО с валиден JSON обект. Без markdown, без текст извън JSON.';

/**
 * Append minimal JSON format reminder when KV prompt lacks explicit format instructions.
 * @param {string} prompt
 * @returns {string}
 */
function ensureJsonFormatInstructions(prompt) {
  return hasJsonFormatInstructions(prompt) ? prompt : prompt + JSON_FORMAT_REMINDER;
}

/**
 * Replace variables in prompt template
 * Supports simple {variableName} and nested dot-notation {obj.field.nested} syntax
 */
function replacePromptVariables(template, variables) {
  return template.replace(/\{([\w.]+)\}/g, (match, key) => {
    const keys = key.split('.');
    let value = variables;
    for (const k of keys) {
      if (value == null || typeof value !== 'object' || !(k in value)) return match;
      value = value[k];
    }
    if (value == null) return '';
    return formatPromptValue(value);
  });
}

/**
 * Step 1: Generate prompt for user profile analysis
 * Simplified - focuses on AI's strengths: correlations, psychology, individualization
 * Backend handles: BMR, TDEE, safety checks
 */
async function generateAnalysisPrompt(data, env, errorPreventionComment = null) {
  // Pre-calculate backend values for both custom and default prompts
  const bmr = calculateBMR(data);
  const { tdee, activityData } = calculateActivityTDEE(bmr, data);
  const deficitData = calculateSafeDeficit(tdee, data);
  const macros = calculateMacronutrientRatios(data, activityData.combinedScore, tdee);
  const waterMin = (parseFloat(data.weight) * WATER_PER_KG_MULTIPLIER + BASE_WATER_NEED_LITERS).toFixed(2);
  const waterMax = (parseFloat(data.weight) * WATER_PER_KG_MULTIPLIER + BASE_WATER_NEED_LITERS + ACTIVITY_WATER_BONUS_LITERS).toFixed(2);

  const customPrompt = await requireKvPrompt(env, 'admin_analysis_prompt');
  const _combinedNotes = buildCombinedAdditionalNotes(data);
    const additionalNotesSection = _combinedNotes
      ? `=== ДОПЪЛНИТЕЛНА ИНФОРМАЦИЯ (КРИТИЧЕН ПРИОРИТЕТ) ===\n${_combinedNotes}`
      : '';
    const _clinicalProtocol = getClinicalProtocol(data.clinicalProtocol);
    const clinicalProtocolSection = _clinicalProtocol ? buildClinicalProtocolPromptSection(_clinicalProtocol) : '';
    const backendCalcObj = {
      activityScore: activityData, bmr, tdee,
      safeDeficit_reference: deficitData, baselineMacros: macros
    };
    let prompt = replacePromptVariables(customPrompt, {
      userData: serializeUserProfile(data, 'full', {
        hasNotesSection: !!_combinedNotes,
        hasClinicalSection: !!clinicalProtocolSection,
      }),
      backendCalculations: serializeBackendCalculations(backendCalcObj),
      bmr,
      tdee,
      activityScore: activityData,
      safeDeficit: deficitData,
      baselineMacros: macros,
      combinedScore: activityData.combinedScore,
      activityLevel: activityData.activityLevel,
      waterMin,
      waterMax,
      // Individual client fields for instructions
      name: data.name,
      age: data.age,
      gender: data.gender,
      weight: data.weight,
      height: data.height,
      goal: data.goal,
      lossKg: data.lossKg || '',
      sleepHours: data.sleepHours,
      sleepInterrupt: data.sleepInterrupt,
      chronotype: data.chronotype,
      sportActivity: data.sportActivity,
      dailyActivityLevel: data.dailyActivityLevel,
      stressLevel: data.stressLevel,
      waterIntake: data.waterIntake || 'неизвестен',
      medicalConditions: JSON.stringify(data.medicalConditions || []),
      medicalConditions_other: data.medicalConditions_other || '',
      medicalConditions_allergy_details: data['medicalConditions_Алергии'] || '',
      medicalConditions_autoimmune_details: data['medicalConditions_Автоимунно'] || '',
      medicalConditions_cardiovascular_details: data['medicalConditions_Сърдечно-съдови_детайл'] || '',
      medicalConditions_endocrine_details: data['medicalConditions_Ендокринни_детайл'] || '',
      medicalConditions_digestive_details: data['medicalConditions_Храносмилателни_детайл'] || '',
      medicalConditions_metabolic_details: data['medicalConditions_Метаболитни_детайл'] || '',
      medicalConditions_musculoskeletal_details: data['medicalConditions_Мускулно-скелетни_детайл'] || '',
      medications: data.medications,
      medicationsDetails: data.medicationsDetails || '',
      medicationsText: data.medications === 'Да' ? (data.medicationsDetails || 'Да') : 'Не приема',
      eatingHabits: JSON.stringify(data.eatingHabits || []),
      foodCravings: JSON.stringify(data.foodCravings || []),
      foodCravings_other: data.foodCravings_other || '',
      foodTriggers: JSON.stringify(data.foodTriggers || []),
      foodTriggers_other: data.foodTriggers_other || '',
      compensationMethods: JSON.stringify(data.compensationMethods || []),
      compensationMethods_other: data.compensationMethods_other || '',
      socialComparison: data.socialComparison || '',
      dietHistory: data.dietHistory || '',
      dietPreference_other: data.dietPreference_other || '',
      goal_other: data.goal_other || '',
      additionalNotes: _combinedNotes,
      protocolSpecificAnswers: buildProtocolSpecificAnswersText(data),
      additionalNotesSection,
      TEMPERAMENT_CONFIDENCE_THRESHOLD,
      HEALTH_STATUS_UNDERESTIMATE_PERCENT,
      MIN_RECOMMENDED_CALORIES: data.gender === 'Мъж' ? MIN_RECOMMENDED_CALORIES_MALE : MIN_RECOMMENDED_CALORIES_FEMALE,
      MIN_FAT_GRAMS: Math.round((parseFloat(data.weight) || 70) * MIN_FAT_GRAMS_PER_KG),
      clinicalProtocolSection,
      clinicalProtocolName: _clinicalProtocol ? _clinicalProtocol.name : ''
    });
    
    // Inject error prevention comment if provided
    if (errorPreventionComment) {
      prompt = errorPreventionComment + '\n\n' + prompt;
    }
    
    // CRITICAL: Ensure JSON format instructions are included even with custom prompts
    // This prevents AI from responding with natural language instead of structured JSON
    if (!hasJsonFormatInstructions(prompt)) {
      prompt = ensureJsonFormatInstructions(prompt);
    }
  return prompt;
}

/**
 * Calculate average macros from a week plan
 * Used as fallback when AI summary generation fails
 */
function calculateAverageMacrosFromPlan(weekPlan) {
  let totalProtein = 0;
  let totalCarbs = 0;
  let totalFats = 0;
  let dayCount = 0;
  
  try {
    Object.keys(weekPlan).forEach(dayKey => {
      const day = weekPlan[dayKey];
      if (day && day.meals && Array.isArray(day.meals)) {
        dayCount++;
        day.meals.forEach(meal => {
          if (meal.macros) {
            totalProtein += parseInt(meal.macros.protein) || 0;
            totalCarbs += parseInt(meal.macros.carbs) || 0;
            totalFats += parseInt(meal.macros.fats) || 0;
          }
        });
      }
    });
    
    if (dayCount > 0) {
      return {
        protein: Math.round(totalProtein / dayCount),
        carbs: Math.round(totalCarbs / dayCount),
        fats: Math.round(totalFats / dayCount)
      };
    }
  } catch (error) {
    console.error('Error calculating macros from plan:', error);
  }
  
  return { protein: null, carbs: null, fats: null };
}


/**
 * Parse a KV thinking-budget value into a numeric budget or undefined.
 * - null / "" → undefined  (no override; callGemini falls back to hardcoded logic)
 * - "0"       → 0          (disable thinking)
 * - "N"       → N          (limit thinking to N tokens)
 */
function parseThinkingBudget(raw) {
  if (raw === null || raw === undefined || raw === '') return undefined;
  const n = parseInt(String(raw).trim(), 10);
  return isNaN(n) ? undefined : n;
}

/** KV text files often end with a newline — trim before provider/model matching. */
function trimKv(value) {
  if (value == null) return null;
  const s = String(value).trim();
  return s || null;
}

/**
 * Get admin configuration with caching to reduce KV reads
 */
async function getAdminConfig(env) {
  // Return cached config if still valid
  const now = Date.now();
  if (adminConfigCache && (now - adminConfigCacheTime) < ADMIN_CONFIG_CACHE_TTL) {
    return adminConfigCache;
  }

  // Fetch fresh config from KV
  const config = {
    provider: 'openai',
    modelName: 'gpt-4o-mini',
    visionProvider: null,
    visionModelName: null,
    // thinkingBudget: undefined = use hardcoded fallback, 0 = disable, N = limit
    thinkingBudget: undefined,
    // Reasoning budget for plan steps; reserved on top of maxOutputTokens.
    planThinkingBudget: undefined,
    visionThinkingBudget: undefined,
    // Евтиният модел за кратките служебни задачи (AI_TASKS tier 'lite'); null — основният.
    liteModelName: DEFAULT_GEMINI_LITE_MODEL,
    stepTokenLimits: {},
    // Generation sampling parameters: undefined = use per-function defaults
    temperature: undefined,
    topP: undefined,
    topK: undefined,
    // Chat-specific model settings (fallback to plan settings when not set)
    chatProvider: null,
    chatModelName: null,
    chatThinkingBudget: undefined,
    chatTemperature: undefined,
    chatTopP: undefined,
    chatTopK: undefined
  };

  if (env.page_content) {
    // Use Promise.all to fetch all values in parallel
    const [
      savedProvider,
      savedModelName,
      savedVisionProvider,
      savedVisionModelName,
      savedThinkingBudget,
      savedVisionThinkingBudget,
      savedStepTokenLimits,
      savedTemperature,
      savedTopP,
      savedTopK,
      savedChatProvider,
      savedChatModelName,
      savedPlanThinkingBudget,
      savedChatThinkingBudget,
      savedChatTemperature,
      savedChatTopP,
      savedChatTopK,
      savedLiteModelName,
      savedPlanTextProvider
    ] = await Promise.all([
      env.page_content.get('admin_ai_provider'),
      env.page_content.get('admin_ai_model_name'),
      env.page_content.get('admin_vision_provider'),
      env.page_content.get('admin_vision_model_name'),
      env.page_content.get('admin_ai_thinking_budget'),
      env.page_content.get('admin_vision_thinking_budget'),
      env.page_content.get('admin_step_token_limits'),
      env.page_content.get('admin_ai_temperature'),
      env.page_content.get('admin_ai_top_p'),
      env.page_content.get('admin_ai_top_k'),
      env.page_content.get('admin_chat_ai_provider'),
      env.page_content.get('admin_chat_ai_model_name'),
      env.page_content.get('admin_plan_ai_thinking_budget'),
      env.page_content.get('admin_chat_ai_thinking_budget'),
      env.page_content.get('admin_chat_ai_temperature'),
      env.page_content.get('admin_chat_ai_top_p'),
      env.page_content.get('admin_chat_ai_top_k'),
      env.page_content.get('admin_ai_model_lite'),
      env.page_content.get('admin_plan_text_ai_provider')
    ]);

    const provider = trimKv(savedProvider);
    const modelName = trimKv(savedModelName);
    if (provider) config.provider = provider;
    if (modelName) config.modelName = modelName;
    else if (env.GEMINI_MODEL) config.modelName = trimKv(env.GEMINI_MODEL);
    // Prefer Gemini when only Google key is configured (local .dev.vars / minimal deploy).
    if (!provider && env.GEMINI_API_KEY && !env.OPENAI_API_KEY && !env.ANTHROPIC_API_KEY) {
      config.provider = 'google';
      if (!config.modelName || config.modelName === 'gpt-4o-mini') {
        config.modelName = trimKv(env.GEMINI_MODEL) || DEFAULT_GEMINI_PLAN_MODEL;
      }
    }
    const visionProvider = trimKv(savedVisionProvider);
    const visionModelName = trimKv(savedVisionModelName);
    if (visionProvider) config.visionProvider = visionProvider;
    if (visionModelName) config.visionModelName = visionModelName;
    const liteModelName = trimKv(savedLiteModelName);
    // Без изричен избор и с ключ за DeepSeek — кратките задачи на deepseek-flash (виж callAIModel).
    if (!liteModelName && deepSeekAllowed(env)) config.liteModelName = 'deepseek-flash';
    if (liteModelName) config.liteModelName = /^(off|none|0)$/i.test(liteModelName) ? null : liteModelName;
    // Моделът за текстовете на плана: KV admin_plan_text_ai_provider ('deepseek' | 'same' = общият).
    // Без изричен избор и с ключ — DeepSeek Flash.
    const planTextProvider = trimKv(savedPlanTextProvider);
    if (!planTextProvider && deepSeekAllowed(env)) config.planProvider = 'deepseek';
    else if (planTextProvider === 'deepseek' && deepSeekAllowed(env)) config.planProvider = 'deepseek';
    if (config.planProvider === 'deepseek') config.planModelName = 'deepseek-flash';
    config.thinkingBudget = parseThinkingBudget(savedThinkingBudget);
    config.visionThinkingBudget = parseThinkingBudget(savedVisionThinkingBudget);
    config.planThinkingBudget = parseThinkingBudget(savedPlanThinkingBudget);
    if (savedStepTokenLimits) {
      try { config.stepTokenLimits = JSON.parse(savedStepTokenLimits); } catch (_) {}
    }
    if (savedTemperature != null && savedTemperature !== '') {
      const t = parseFloat(savedTemperature);
      if (!isNaN(t)) config.temperature = t;
    }
    if (savedTopP != null && savedTopP !== '') {
      const p = parseFloat(savedTopP);
      if (!isNaN(p)) config.topP = p;
    }
    if (savedTopK != null && savedTopK !== '') {
      const k = parseInt(savedTopK, 10);
      if (!isNaN(k)) config.topK = k;
    }
    // Chat-specific settings
    const chatProvider = trimKv(savedChatProvider);
    const chatModelName = trimKv(savedChatModelName);
    if (chatProvider) config.chatProvider = chatProvider;
    if (chatModelName) config.chatModelName = chatModelName;
    config.chatThinkingBudget = parseThinkingBudget(savedChatThinkingBudget);
    if (savedChatTemperature != null && savedChatTemperature !== '') {
      const t = parseFloat(savedChatTemperature);
      if (!isNaN(t)) config.chatTemperature = t;
    }
    if (savedChatTopP != null && savedChatTopP !== '') {
      const p = parseFloat(savedChatTopP);
      if (!isNaN(p)) config.chatTopP = p;
    }
    if (savedChatTopK != null && savedChatTopK !== '') {
      const k = parseInt(savedChatTopK, 10);
      if (!isNaN(k)) config.chatTopK = k;
    }
  }

  // Лични данни не отиват към DeepSeek (съгласието не го изброява) — виж deepSeekAllowed.
  if (!deepSeekAllowed(env)) withoutDeepSeek(config, DEFAULT_GEMINI_PLAN_MODEL, DEFAULT_GEMINI_LITE_MODEL);

  // Update cache
  adminConfigCache = config;
  adminConfigCacheTime = now;

  return config;
}

/**
 * Get admin-configurable validation config from KV.
 * Falls back to DEFAULT_VALIDATION_CONFIG when not set.
 */
async function getValidationConfig(env) {
  const now = Date.now();
  if (validationConfigCache && (now - validationConfigCacheTime) < VALIDATION_CONFIG_CACHE_TTL) {
    return validationConfigCache;
  }

  let config = JSON.parse(JSON.stringify(DEFAULT_VALIDATION_CONFIG)); // deep clone

  if (env.page_content) {
    try {
      const raw = await env.page_content.get('admin_validation_config');
      if (raw) {
        const saved = JSON.parse(raw);
        // Deep-merge saved values over defaults so missing keys fall back gracefully
        if (saved.dataValidation) {
          config.dataValidation = Object.assign({}, config.dataValidation, saved.dataValidation);
        }
        if (saved.contradictionRules) {
          for (const key of Object.keys(saved.contradictionRules)) {
            config.contradictionRules[key] = Object.assign(
              {},
              config.contradictionRules[key] || {},
              saved.contradictionRules[key]
            );
          }
        }
      }
    } catch (e) {
      console.warn('getValidationConfig: could not parse KV value, using defaults:', e.message);
    }
  }

  validationConfigCache = config;
  validationConfigCacheTime = now;
  return config;
}

/**
 * Map a callAIModel stepName to a step key used in stepTokenLimits.
 * Returns null when no per-step override should apply.
 */
function getStepKey(stepName) {
  if (!stepName) return null;
  if (stepName.startsWith('step1')) return 'step1';
  if (stepName.startsWith('step2')) return 'step2';
  if (stepName.startsWith('step3') || stepName === 'fallback_plan') return 'step3';
  if (stepName.startsWith('step4') || stepName === 'fallback_summary') return 'step4';
  if (stepName.startsWith('step6') || stepName === 'final_director') return 'step6';
  if (stepName.startsWith('chat')) return 'chat';
  return null;
}

/**
 * Get chat prompts configuration with caching to reduce KV reads
 */
async function getChatPrompts(env) {
  // Return cached prompts if still valid
  const now = Date.now();
  if (chatPromptsCache && (now - chatPromptsCacheTime) < CHAT_PROMPTS_CACHE_TTL) {
    return chatPromptsCache;
  }

  // Default prompts
  const prompts = {
    modificationEnabled: false,
    consultation: `ТЕКУЩ РЕЖИМ: КОНСУЛТАЦИЯ

ВАЖНИ ПРАВИЛА:
1. Можеш да четеш плана, но НЕ МОЖЕШ да го променяш.
2. Бъди КРАТЪК но информативен - максимум 3-4 изречения, прост език.
3. Ако клиентът иска друго ястие, насочи го към бутона „Друго ястие“ на картата на храненето — там са равностойните варианти по калории и белтък. Не повтаряй това, ако не е питал за смяна.
4. НИКОГА не използвай [REGENERATE_PLAN:...] инструкции.
5. Винаги поддържай мотивиращ тон.
6. Форматирай отговорите си ясно - използвай нови редове за разделяне на мисли.
7. Задавай въпрос само ако без отговора не можеш да помогнеш — най-много един.
8. Не поздравявай във всеки отговор — разговорът вече тече. Без термини (BMR, TDEE, макроси) — с ежедневни думи.
9. За „днес“, „сега“, „тази вечер“ — секцията today: датата, часа, отметнатите хранения и вариантите на „Друго ястие“.
10. Тонът е от секцията voice: обръщението, стилът, тригерите и подходът към този човек. При „без оценки“ — без оценки и сравнения; при емоционален профил — без вина и натиск, едно малко действие; ако пише в рисковия си час за хранене от емоция и иска храна извън плана — първо пауза и въпрос „глад ли е или нещо друго“.
11. Адаптирай стила на комуникация към клиента: {communicationStyle}

ПРИМЕРИ:
- "Закуската в понеделник е овесена каша с банан — калориите и грамажите са в плана ти."
- "Рибата може да се смени с пилешко — и двете са добър белтък. Натисни „Друго ястие“ на картата на вечерята."`,
    modification: `ТЕКУЩ РЕЖИМ: ПРОМЯНА НА ПЛАНА

ВАЖНИ ПРАВИЛА:
1. Ти си професионален диетолог. Бъди КРАТЪК но информативен, ЯСЕН и директен.
2. Използвай ПРОСТ език, лесно разбираем.
3. Ограничи се до МАКСИМУМ 3-4 изречения в отговор.
4. Задавай МАКСИМУМ 1 въпрос на отговор.
5. Форматирай отговорите си ясно:
   - Използвай нови редове за разделяне на различни мисли
   - Когато изброяваш опции, сложи всяка на нов ред с тире (-)
   - Използвай празни редове за по-добра четимост между параграфи

2. Когато клиентът иска промяна:
   - Анализирай дали е здравословно за цел: {goal}
   - Обясни КРАТКО последиците (само основното)
   - Ако има по-добра алтернатива, предложи я с 1 изречение
   - Запитай с 1 въпрос за потвърждение
   - След потвърждение, приложи с [REGENERATE_PLAN:{"modifications":["код"]}] — само код от списъка в т. 7

3. РАЗПОЗНАВАНЕ НА ПОТВЪРЖДЕНИЕ:
   - "да", "yes", "добре", "ок", "окей", "сигурен", "сигурна" = ПОТВЪРЖДЕНИЕ
   - Ако клиентът потвърди (каже "да"), НЕ питай отново! Приложи промяната ВЕДНАГА.
   - Ако вече си задавал същия въпрос в историята, НЕ го питай отново - приложи промяната!
   - НИКОГА не задавай един и същ въпрос повече от ВЕДНЪЖ.

4. НИКОГА не прилагай директно промяна без обсъждане! Винаги обясни и консултирай първо.

5. ЗА ПРЕМАХВАНЕ НА КОНКРЕТНИ ХРАНИ:
   - Ако клиентът иска да премахне конкретна храна (напр. "овесени ядки"), използвай специален модификатор:
   - Формат: "exclude_food:име_на_храната" (напр. "exclude_food:овесени ядки")
   - Пример: [REGENERATE_PLAN:{"modifications":["exclude_food:овесени ядки"]}]
   - Това ще регенерира плана БЕЗ тази храна

6. ПРИМЕР С ФОРМАТИРАНЕ:
   Клиент: "премахни междинните хранения"
   
   Отговор: "Разбирам. Премахването може да опрости храненето, но може и да доведе до преяждане.
   
   За твоята цел препоръчвам една от двете:
   - Премахване на всички междинни хранения (само 3 основни)
   - 4 хранения — с една междинна закуска (по-балансирано)
   
   Какво предпочиташ?"
   
   [ЧАКАЙ потвърждение преди REGENERATE_PLAN]
   
   Клиент: "да" или "добре, премахни всички"
   
   Отговор: "✓ Разбрано! Регенерирам плана със 3 основни хранения.
   
   [REGENERATE_PLAN:{"modifications":["3_meals_per_day"]}]"
   
   ПРИМЕР ЗА ПРЕМАХВАНЕ НА ХРАНА:
   Клиент: "махни овесените ядки"
   
   Отговор: "Разбирам. Премахването на овесените ядки ще намали фибрите в закуската.
   
   Искаш ли да ги премахна от всички дни?"
   
   Клиент: "да"
   
   Отговор: "✓ Разбрано! Премахвам овесените ядки от плана.
   
   [REGENERATE_PLAN:{"modifications":["exclude_food:овесени ядки"]}]"

7. ПОДДЪРЖАНИ МОДИФИКАЦИИ (само тези кодове — друг текст се игнорира):
{modificationCodes}

ПОМНИ: 
- Форматирай ясно с нови редове и изброяване
- Максимум 3-4 изречения
- Максимум 1 въпрос
- АКО клиентът вече потвърди, НЕ питай отново - ПРИЛОЖИ ВЕДНАГА!
- Адаптирай стила на комуникация към клиента: {communicationStyle}`
  };

  if (env.page_content) {
    // Fetch custom prompts and mode setting from KV in parallel
    const [savedConsultation, savedModification, savedModificationModeEnabled] = await Promise.all([
      env.page_content.get('admin_consultation_prompt'),
      env.page_content.get('admin_modification_prompt'),
      env.page_content.get('admin_chat_modification_mode_enabled')
    ]);

    if (savedConsultation) prompts.consultation = savedConsultation;
    if (savedModification) prompts.modification = savedModification;
    prompts.modificationEnabled = savedModificationModeEnabled === 'true';
  }

  // Update cache
  chatPromptsCache = prompts;
  chatPromptsCacheTime = now;

  return prompts;
}


/**
 * Call OpenAI API with automatic retry logic for transient errors
 */
async function callOpenAI(env, prompt, modelName = 'gpt-4o-mini', maxTokens = null, jsonMode = false, temperature = undefined, topP = undefined) {
  try {
    return await retryWithBackoff(async () => {
      const requestBody = {
        model: modelName,
        messages: [{ role: 'user', content: prompt }],
        temperature: temperature !== undefined ? temperature : 0.7
      };
      
      // Apply top_p if specified
      if (topP !== undefined) {
        requestBody.top_p = topP;
      }
      
      // Add max_tokens only if specified
      if (maxTokens) {
        requestBody.max_tokens = maxTokens;
      }
      
      // Enforce JSON-only output at the API level to prevent markdown-wrapped responses
      if (jsonMode) {
        requestBody.response_format = { type: 'json_object' };
      }
      
      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${env.OPENAI_API_KEY}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(requestBody)
      });

      if (!response.ok) {
        throw new Error(`OpenAI API error: ${response.status} ${response.statusText}`);
      }

      const data = await response.json();
      
      // Check for errors in response
      if (data.error) {
        throw new Error(`OpenAI API грешка: ${data.error.message || JSON.stringify(data.error)}`);
      }
      
      if (!data.choices || !data.choices[0] || !data.choices[0].message) {
        throw new Error('OpenAI API върна невалиден формат на отговор');
      }
      
      const choice = data.choices[0];
      
      // Check finish_reason for content filtering or other issues
      if (choice.finish_reason && choice.finish_reason !== 'stop') {
        const reason = choice.finish_reason;

        if (reason === 'length' && choice.message && choice.message.content) {
          // Token limit reached – return partial response so it is always captured in logs
          console.warn(`[OpenAI] Token limit reached (finish_reason: length). Logging partial response.`);
          return choice.message.content;
        }

        let errorMessage = `OpenAI API завърши с причина: ${reason}`;
        
        if (reason === 'content_filter') {
          errorMessage = 'OpenAI AI отказа да генерира отговор поради филтър за съдържание. Моля, опитай с различни данни.';
        } else if (reason === 'length') {
          errorMessage = 'OpenAI AI достигна лимита на дължина. Опитай да опростиш въпроса.';
        }
        
        throw new Error(errorMessage);
      }
      
      return choice.message.content;
    });
  } catch (error) {
    console.error('OpenAI API call failed:', error);
    throw new Error(`OpenAI API failed: ${error.message}`);
  }
}

/**
 * DeepSeek (формат OpenAI) — виж deepseek-models.js.
 * thinking: ниво на задачата ('minimal'|'low'|'medium'|'high') или бюджет от админа (число);
 *   без мислене температурата важи, с мислене — не (API-то я пренебрегва).
 * jsonMode: response_format json_object — API-то иска думата „json“ в заявката и при
 *   неуспех връща само интервали → празният отговор се опитва още веднъж.
 * systemInstruction върви като system съобщение: неизменното начало се кешира (~50× по-евтин вход).
 * content: низ или масив (текст + снимка) за зрението.
 */
async function callDeepSeek(env, content, modelName, maxTokens = null, jsonMode = false, thinkingLevel = undefined, temperature = undefined, topP = undefined, systemInstruction = null) {
  // Втора спирачка: и при пропусната проверка лични данни не тръгват натам.
  if (!deepSeekAllowed(env)) throw new Error('DeepSeek е изключен за лични данни');
  const model = resolveDeepSeekModel(modelName);
  const think = deepseekThinking(thinkingLevel);
  let userContent = content;
  if (jsonMode && typeof content === 'string' && !/json/i.test(content) && !/json/i.test(systemInstruction || '')) {
    userContent = `${content}\n\nОтговори само с валиден JSON.`;
  }
  const messages = [];
  if (systemInstruction) messages.push({ role: 'system', content: systemInstruction });
  messages.push({ role: 'user', content: userContent });

  const once = () => retryWithBackoff(async () => {
    const body = { model, messages, thinking: think.thinking };
    if (think.effort) body.reasoning_effort = think.effort;
    else {
      if (temperature !== undefined) body.temperature = temperature;
      if (topP !== undefined) body.top_p = topP;
    }
    if (maxTokens) body.max_tokens = maxTokens + think.reserve;
    if (jsonMode) body.response_format = { type: 'json_object' };

    const response = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${env.DEEPSEEK_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const detail = (await response.text().catch(() => '')).slice(0, 200);
      throw new Error(`DeepSeek API error: ${response.status} ${detail}`);
    }
    const data = await response.json();
    await noteSpend(env, model, data.usage, { notify: adminSpendNotify(env) });
    if (data.error) throw new Error(`DeepSeek API грешка: ${data.error.message || JSON.stringify(data.error)}`);
    const choice = data.choices?.[0];
    if (!choice?.message) throw new Error('DeepSeek API върна невалиден формат на отговор');
    const text = String(choice.message.content || '');
    if (choice.finish_reason === 'length') {
      if (text.trim()) {
        console.warn('[DeepSeek] Token limit reached (finish_reason: length). Logging partial response.');
        return text;
      }
      throw new Error('DeepSeek AI достигна лимита на дължина.');
    }
    if (choice.finish_reason === 'content_filter') throw new Error('DeepSeek AI отказа отговор (филтър за съдържание).');
    if (choice.finish_reason === 'insufficient_system_resource') throw new Error('DeepSeek API error: 503 insufficient_system_resource');
    return text;
  });

  try {
    let text = await once();
    if (!text.trim()) text = await once(); // JSON режимът връща интервали при неуспех — още един опит
    if (!text.trim()) throw new Error('DeepSeek върна празен отговор');
    return text;
  } catch (error) {
    console.error('DeepSeek API call failed:', error);
    throw new Error(`DeepSeek API failed: ${error.message}`);
  }
}

/** DeepSeek със снимка (само deepseek-flash вижда снимки). */
function callDeepSeekVision(env, textPrompt, base64Image, mimeType, maxTokens, thinkingLevel) {
  return callDeepSeek(env, [
    { type: 'text', text: textPrompt },
    { type: 'image_url', image_url: { url: `data:${mimeType};base64,${base64Image}` } },
  ], DEEPSEEK_VISION_MODEL, maxTokens, false, thinkingLevel);
}

/**
 * Helper function to retry API calls with exponential backoff
 * Handles transient errors like 502, 503, 504, 429
 * @param {Function} fn - Async function to retry
 * @param {number} maxRetries - Maximum number of retry attempts (default: 3)
 * @param {number} initialDelay - Initial delay in milliseconds before first retry (default: 1000ms)
 * @returns {Promise<any>} Result from the function call
 * @throws {Error} The last error if all retries fail or if error is not retryable
 */
async function retryWithBackoff(fn, maxRetries = 3, initialDelay = 1000) {
  let lastError;
  
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      
      // Check if error is retryable (transient network errors)
      const errorMessage = error.message || '';
      const isRetryable = 
        errorMessage.includes('502') ||  // Bad Gateway
        errorMessage.includes('503') ||  // Service Unavailable
        errorMessage.includes('504') ||  // Gateway Timeout
        errorMessage.includes('429') ||  // Too Many Requests
        errorMessage.includes('ECONNRESET') ||
        errorMessage.includes('ETIMEDOUT') ||
        errorMessage.includes('network');
      
      // If not retryable or last attempt, throw error
      if (!isRetryable || attempt === maxRetries - 1) {
        throw error;
      }
      
      // Calculate delay with exponential backoff
      const delay = initialDelay * Math.pow(2, attempt);
      // Log retry without exposing sensitive data (API keys, tokens, auth credentials)
      const safeErrorMessage = errorMessage.replace(/(?:key|token|auth|bearer)[=:]\s*[^\s&]+/gi, (match) => {
        return match.split(/[=:]/)[0] + '=***';
      });
      console.log(`Retry attempt ${attempt + 1}/${maxRetries} after ${delay}ms due to: ${safeErrorMessage}`);
      
      // Wait before retrying
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
  
  // This line is technically unreachable due to the logic above, but kept for type safety
  throw lastError;
}

/**
 * Call Anthropic Claude API with automatic retry logic for transient errors
 */
async function callClaude(env, prompt, modelName = 'claude-3-5-sonnet-20241022', maxTokens = null, jsonMode = false, temperature = undefined, topP = undefined, topK = undefined) {
  // Note: Claude's API does not expose a native JSON-mode parameter in this version.
  // JSON-only output is enforced via the text instruction added by enforceJSONOnlyPrompt.
  // The jsonMode parameter is accepted here for interface consistency with callOpenAI/callGemini.
  try {
    return await retryWithBackoff(async () => {
      const requestBody = {
        model: modelName,
        messages: [{ role: 'user', content: prompt }],
        max_tokens: maxTokens || 8000
      };

      // Apply sampling parameters if specified
      if (temperature !== undefined) requestBody.temperature = temperature;
      if (topP !== undefined) requestBody.top_p = topP;
      if (topK !== undefined) requestBody.top_k = topK;
      
      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'x-api-key': env.ANTHROPIC_API_KEY,
          'anthropic-version': '2023-06-01',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(requestBody)
      });

      if (!response.ok) {
        throw new Error(`Claude API error: ${response.status} ${response.statusText}`);
      }

      const data = await response.json();
      
      // Check for errors in response
      if (data.error) {
        throw new Error(`Claude API грешка: ${data.error.message || JSON.stringify(data.error)}`);
      }
      
      if (!data.content || !data.content[0] || !data.content[0].text) {
        throw new Error('Claude API върна невалиден формат на отговор');
      }
      
      // Check stop_reason for content filtering or other issues
      if (data.stop_reason && data.stop_reason !== 'end_turn') {
        const reason = data.stop_reason;

        if (reason === 'max_tokens' && data.content && data.content[0] && data.content[0].text) {
          // Token limit reached – return partial response so it is always captured in logs
          console.warn(`[Claude] Token limit reached (stop_reason: max_tokens). Logging partial response.`);
          return data.content[0].text;
        }

        let errorMessage = `Claude API завърши с причина: ${reason}`;
        throw new Error(errorMessage);
      }
      
      return data.content[0].text;
    });
  } catch (error) {
    console.error('Claude API call failed:', error);
    throw new Error(`Claude API failed: ${error.message}`);
  }
}

/**
 * Call Gemini API with automatic retry logic for transient errors
 */
/**
 * Flash модел без зададен бюджет → без „мислене“. Старият шаблон
 * (/gemini-(2\.5|3(\.|))flash/) не хващаше нито „gemini-2.5-flash“, нито
 * „gemini-3.6-flash“ (тирето преди flash), затова всички извиквания без бюджет
 * в админа (гласът на плана, чатът, снимките, документите) вървяха с мислене
 * по подразбиране — по-бавно и с повече токени.
 */
function isFlashWithoutThinking(modelName) {
  return /gemini-(2\.5|3(\.\d+)?)-flash/i.test(String(modelName || '')) && !/pro/i.test(String(modelName || ''));
}

/**
 * AI задачите: модел, мислене и дължина на отговора според ролята — най-евтиното,
 * което върши работата добре.
 *  tier: 'main' — моделът от админа (gemini-3.6-flash); 'lite' — DEFAULT_GEMINI_LITE_MODEL.
 *  thinking: ниво на мислене (Gemini 3: thinkingLevel). Изричен бюджет от админа
 *    (admin_*_thinking_budget) печели над нивото.
 *  maxTokens: таванът на отговора (без мисленето — то се добавя отгоре).
 * Клинична преценка (медицински документи) мисли повече; разговор и текстове към
 * клиента — малко (трябва да спазват ограниченията); преписване и разпознаване — минимално.
 */
const AI_TASKS = {
  // Консултацията е 3–4 изречения по готов контекст: без мислене и с кратък таван.
  chat_consultation: { tier: 'main', thinking: 'minimal', maxTokens: 600 },
  chat: { tier: 'main', thinking: 'low', maxTokens: 1000 },
  plan_voice: { tier: 'main', thinking: 'low' },
  plan_voice_repair: { tier: 'lite', thinking: 'minimal' },
  intake_hints: { tier: 'main', thinking: 'low' },
  menu_review: { tier: 'main', thinking: 'low' },
  feedback_hints: { tier: 'lite', thinking: 'low' },
  food_choice: { tier: 'lite', thinking: 'minimal', maxTokens: 600 },
  // Съветът (алгоритъм + AI): клинична преценка — мисли повече; отговорът на възражението — по-кратко.
  // Цената: ниско мислене.
  goal_council: { tier: 'main', thinking: 'low', maxTokens: 700 },
  weekly_council: { tier: 'main', thinking: 'low', maxTokens: 700 },
  // Отговорът на възражението е клинична преценка пред клиента — силният модел (рядка, кратка заявка).
  council_rebuttal: { tier: 'main', thinking: 'low', maxTokens: 500 },
  health_digest: { tier: 'lite', thinking: 'minimal' },
  ai_validation: { tier: 'lite', thinking: 'low', maxTokens: 1200 },
  answer_gate: { tier: 'main', thinking: 'low', maxTokens: 1500 },
  document_assessment: { tier: 'main', thinking: 'medium' },
  emoeat_analysis: { tier: 'main', thinking: 'low' },
  // Снимки и PDF (моделът за зрение от админа)
  food_photo: { thinking: 'minimal' },
  menu_photo: { thinking: 'minimal' },
  device_extraction: { thinking: 'minimal' },
  lab_extraction: { thinking: 'low' },
  document_image: { thinking: 'medium' },
};

/** Вътрешните задачи на плана (JSON с кодове и храни, клиентът не ги чете): на модела за плана (config.planProvider). */
const PLAN_TEXT_TASKS = new Set(['intake_hints', 'menu_review']);
/**
 * Текст, който клиентът чете на български: винаги на най-силния на български модел (Gemini Flash; EuroEval 1.36 срещу
 * 1.44 за DeepSeek и 1.75 за Flash-Lite) — нито на евтиния модел, нито на DeepSeek. DeepSeek е само резерва при отказ.
 */
const CLIENT_TEXT_TASKS = new Set(['plan_voice', 'plan_voice_repair', 'health_digest']);

function aiTaskOf(stepName) {
  const name = String(stepName || '');
  if (name === 'chat_consultation') return AI_TASKS.chat_consultation;
  if (name.startsWith('chat')) return AI_TASKS.chat;
  return AI_TASKS[name] || null;
}

function isGemini3Plus(modelName) {
  return /gemini-(?:[3-9]|\d{2,})(?:[.\-]|$)/i.test(String(modelName || ''));
}

// Колко токена се оставят отгоре за мисленето (плаща се само изразходваното).
const THINKING_RESERVE = { minimal: 512, low: 2048, medium: 6144, high: 12288 };
// Gemini 2.5 няма нива — същото като бюджет (Pro не може без мислене: минимум 128).
const THINKING_LEVEL_BUDGET = { minimal: 0, low: 1024, medium: 4096, high: 8192 };

/**
 * thinkingConfig за модела: ниво (низ) или бюджет (число, от админа); undefined —
 * без мислене, доколкото моделът позволява (Flash), както досега.
 * @param {{ legacy?: boolean }} [opts] legacy — Gemini 3 с бюджет вместо ниво (резервен опит)
 * @returns {{ thinkingConfig: object|null, reserve: number }}
 */
function geminiThinking(modelName, thinking, opts = {}) {
  const pro = /pro/i.test(String(modelName || ''));
  // Бюджет от админа при Gemini 3+: моделите там приемат ниво (thinkingLevel), затова
  // числото става най-близкото ниво; бюджетът остава само за 2.5 и за резервния опит.
  if (typeof thinking === 'number' && isGemini3Plus(modelName) && !opts.legacy) {
    thinking = thinking <= 0 ? 'minimal' : thinking <= 1024 ? 'low' : thinking <= 4096 ? 'medium' : 'high';
  }
  if (typeof thinking === 'number') {
    return { thinkingConfig: { thinkingBudget: thinking }, reserve: thinking > 0 ? thinking : 0 };
  }
  let level = typeof thinking === 'string' && THINKING_RESERVE[thinking] != null ? thinking : null;
  if (!level) {
    if (!isFlashWithoutThinking(modelName) && !/flash-lite/i.test(String(modelName || ''))) return { thinkingConfig: null, reserve: 0 };
    level = 'minimal';
  }
  // Pro моделите нямат „minimal“.
  if (pro && level === 'minimal') level = 'low';
  if (isGemini3Plus(modelName) && !opts.legacy) {
    return { thinkingConfig: { thinkingLevel: level }, reserve: THINKING_RESERVE[level] };
  }
  const budget = pro ? Math.max(128, THINKING_LEVEL_BUDGET[level]) : THINKING_LEVEL_BUDGET[level];
  return { thinkingConfig: { thinkingBudget: budget }, reserve: budget };
}

async function callGemini(env, prompt, modelName = DEFAULT_GEMINI_PLAN_MODEL, maxTokens = null, jsonMode = false, thinkingBudget = undefined, temperature = undefined, topP = undefined, topK = undefined, responseSchema = null, systemInstruction = null) {
  // thinkingBudget: число (бюджет от админа) или ниво ('minimal'|'low'|'medium'|'high').
  // Ако API-то откаже нивото (400), втори опит със същото като бюджет.
  // Старо име от админа (напр. gemini-2.5-flash) → наследникът му (gemini-models.js).
  modelName = resolveGeminiModel(modelName);
  try {
    return await callGeminiOnce(false).catch((error) => {
      if (!error.thinkingLevelRejected) throw error;
      console.warn(`[Gemini] ${modelName}: thinkingLevel rejected — retrying with thinkingBudget`);
      return callGeminiOnce(true);
    });
  } catch (error) {
    console.error('Gemini API call failed:', error);
    throw new Error(`Gemini API failed: ${error.message}`);
  }

  function callGeminiOnce(legacyThinking) {
    return retryWithBackoff(async () => {
      const requestBody = {
        contents: [{ parts: [{ text: prompt }] }]
      };

      if (systemInstruction) {
        requestBody.systemInstruction = { parts: [{ text: systemInstruction }] };
      }
      
      // Build generationConfig: add maxOutputTokens and/or JSON mime type as needed
      /** @type {Record<string, unknown>} */
      const generationConfig = {};
      // Gemini counts reasoning tokens against maxOutputTokens, so a budget set
      // alongside the answer budget silently truncates the answer. Reserve it
      // on top instead — that, not "thinking is dangerous", was the real issue.
      const thinking = geminiThinking(modelName, thinkingBudget, { legacy: legacyThinking });
      if (maxTokens) {
        generationConfig.maxOutputTokens = maxTokens + thinking.reserve;
      }
      // Apply sampling parameters if specified
      if (temperature !== undefined) generationConfig.temperature = temperature;
      if (topP !== undefined) generationConfig.topP = topP;
      if (topK !== undefined) generationConfig.topK = topK;
      // Мисленето (виж geminiThinking): ниво за Gemini 3, бюджет за 2.5 или от админа;
      // без зададено — минимално за Flash.
      if (thinking.thinkingConfig) generationConfig.thinkingConfig = thinking.thinkingConfig;
      // Enforce JSON-only output at the API level to prevent markdown-wrapped responses
      if (jsonMode) {
        generationConfig.responseMimeType = 'application/json';
        if (responseSchema) {
          generationConfig.responseSchema = responseSchema;
        }
      }
      if (Object.keys(generationConfig).length > 0) {
        requestBody.generationConfig = generationConfig;
      }
      
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
          body: JSON.stringify(requestBody)
        }
      );

      if (!response.ok) {
        if (response.status === 400 && thinking.thinkingConfig?.thinkingLevel && !legacyThinking) {
          throw Object.assign(new Error(`Gemini API error: 400 ${response.statusText}`), { thinkingLevelRejected: true });
        }
        throw new Error(`Gemini API error: ${response.status} ${response.statusText}`);
      }

      const data = await response.json();
      await noteSpend(env, modelName, data.usageMetadata, { notify: adminSpendNotify(env) });

      // Check for safety/content filtering or other finish reasons
      if (data.candidates && data.candidates[0]) {
        const candidate = data.candidates[0];
        
        // Check if response was blocked or filtered
        if (candidate.finishReason && candidate.finishReason !== 'STOP') {
          const reason = candidate.finishReason;

          if (reason === 'MAX_TOKENS' && candidate.content && candidate.content.parts && candidate.content.parts[0]) {
            // Token limit reached – return partial response so it is always captured in logs
            console.warn(`[Gemini] Token limit reached (finishReason: MAX_TOKENS). Logging partial response.`);
            return candidate.content.parts[0].text;
          }

          let errorMessage = `Gemini API отказ: ${reason}`;
          
          if (reason === 'SAFETY') {
            errorMessage = 'Gemini AI отказа да генерира отговор поради съображения за сигурност. Моля, опитай с различни данни или контактирай поддръжката.';
          } else if (reason === 'RECITATION') {
            errorMessage = 'Gemini AI отказа да генерира отговор поради потенциално копиране на съдържание.';
          } else if (reason === 'MAX_TOKENS') {
            errorMessage = 'Gemini AI достигна лимита на токени. Опитай да опростиш въпроса.';
          }
          
          throw new Error(errorMessage);
        }
        
        // Check if content exists
        if (!candidate.content || !candidate.content.parts || !candidate.content.parts[0]) {
          throw new Error('Gemini API върна празен отговор. Моля, опитай отново.');
        }
        
        return candidate.content.parts[0].text;
      }
      
      throw new Error('Невалиден формат на отговор от Gemini API');
    });
  }
}

/**
 * Call AI model with vision (image) support for food analysis.
 * Sends an image along with a text prompt to the configured AI provider.
 * Supports OpenAI (gpt-4o, gpt-4o-mini), Claude (claude-3-5-sonnet), and Gemini (gemini-2.5-flash).
 * @param {Object} env - Environment variables (API keys)
 * @param {string} textPrompt - Text instructions for the AI
 * @param {string} base64Image - Base64-encoded image data (without data URI prefix)
 * @param {string} mimeType - Image MIME type (image/jpeg, image/png, image/webp)
 * @param {number} maxTokens - Max tokens for the response
 * @returns {Promise<string>} AI response text
 */
async function callAIModelWithVision(env, textPrompt, base64Image, mimeType, maxTokens = 2000, taskName = null) {
  const config = await getAdminConfig(env);
  // Мисленето: бюджет от админа, иначе нивото на задачата (снимка на храна — минимално,
  // медицински документ — средно).
  const visionThinking = config.visionThinkingBudget !== undefined ? config.visionThinkingBudget : AI_TASKS[taskName]?.thinking;

  // Use vision-specific provider/model if configured, otherwise fall back to main provider
  const preferredProvider = config.visionProvider || config.provider;

  // Map of default vision-capable models per provider
  const defaultVisionModels = {
    openai: 'gpt-4o-mini',
    anthropic: 'claude-3-5-sonnet-20241022',
    google: DEFAULT_GEMINI_PLAN_MODEL,
    deepseek: DEEPSEEK_VISION_MODEL
  };

  // Use vision-specific model name if set, otherwise use the default for the provider
  const visionModelName = config.visionModelName || defaultVisionModels[preferredProvider] || defaultVisionModels.openai;

  const startTime = Date.now();
  let response;

  try {
    if (preferredProvider === 'openai' && env.OPENAI_API_KEY) {
      response = await callOpenAIVision(env, textPrompt, base64Image, mimeType, visionModelName, maxTokens);
    } else if (preferredProvider === 'anthropic' && env.ANTHROPIC_API_KEY) {
      response = await callClaudeVision(env, textPrompt, base64Image, mimeType, visionModelName, maxTokens);
    } else if (preferredProvider === 'google' && env.GEMINI_API_KEY) {
      response = await callGeminiVision(env, textPrompt, base64Image, mimeType, visionModelName, maxTokens, visionThinking);
    } else if (preferredProvider === 'deepseek' && env.DEEPSEEK_API_KEY) {
      try {
        response = await callDeepSeekVision(env, textPrompt, base64Image, mimeType, maxTokens, visionThinking);
      } catch (err) {
        if (!env.GEMINI_API_KEY) throw err;
        console.warn(`[Vision] DeepSeek failed (${err.message}) — falling back to Gemini`);
        response = await callGeminiVision(env, textPrompt, base64Image, mimeType, defaultVisionModels.google, maxTokens, visionThinking);
      }
    } else if (env.OPENAI_API_KEY) {
      response = await callOpenAIVision(env, textPrompt, base64Image, mimeType, defaultVisionModels.openai, maxTokens);
    } else if (env.ANTHROPIC_API_KEY) {
      response = await callClaudeVision(env, textPrompt, base64Image, mimeType, defaultVisionModels.anthropic, maxTokens);
    } else if (env.GEMINI_API_KEY) {
      response = await callGeminiVision(env, textPrompt, base64Image, mimeType, defaultVisionModels.google, maxTokens, visionThinking);
    } else {
      throw new Error('No AI provider configured for vision analysis.');
    }
  } catch (err) {
    console.error('Vision AI call failed:', err);
    throw err;
  }

  console.log(`Vision AI call completed in ${Date.now() - startTime}ms`);
  return response;
}

/**
 * OpenAI Vision API call (gpt-4o / gpt-4o-mini with image_url content)
 */
async function callOpenAIVision(env, textPrompt, base64Image, mimeType, modelName, maxTokens) {
  return await retryWithBackoff(async () => {
    const requestBody = {
      model: modelName,
      messages: [{
        role: 'user',
        content: [
          { type: 'text', text: textPrompt },
          { type: 'image_url', image_url: { url: `data:${mimeType};base64,${base64Image}`, detail: 'auto' } } // 'auto' lets the API choose between low/high detail based on image content for optimal cost/quality
        ]
      }],
      max_tokens: maxTokens,
      temperature: 0.3
    };

    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${env.OPENAI_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(requestBody)
    });

    if (!response.ok) {
      throw new Error(`OpenAI Vision API error: ${response.status} ${response.statusText}`);
    }

    const data = await response.json();
    if (data.error) throw new Error(`OpenAI Vision error: ${data.error.message}`);
    if (!data.choices?.[0]?.message?.content) throw new Error('OpenAI Vision returned invalid response');
    return data.choices[0].message.content;
  });
}

/**
 * Claude Vision API call (claude-3-5-sonnet with inline image content)
 */
async function callClaudeVision(env, textPrompt, base64Image, mimeType, modelName, maxTokens) {
  return await retryWithBackoff(async () => {
    const requestBody = {
      model: modelName,
      max_tokens: maxTokens,
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: mimeType, data: base64Image } },
          { type: 'text', text: textPrompt }
        ]
      }]
    };

    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(requestBody)
    });

    if (!response.ok) {
      throw new Error(`Claude Vision API error: ${response.status} ${response.statusText}`);
    }

    const data = await response.json();
    if (data.error) throw new Error(`Claude Vision error: ${data.error.message}`);
    if (!data.content?.[0]?.text) throw new Error('Claude Vision returned invalid response');
    return data.content[0].text;
  });
}

/**
 * Gemini Vision API call (inlineData)
 */
async function callGeminiVision(env, textPrompt, base64Image, mimeType, modelName, maxTokens, thinkingBudget = undefined) {
  // thinkingBudget: бюджет от админа или ниво от задачата (виж geminiThinking и callGemini).
  modelName = resolveGeminiModel(modelName);
  return callOnce(false).catch((error) => {
    if (!error.thinkingLevelRejected) throw error;
    return callOnce(true);
  });

  function callOnce(legacyThinking) {
    return retryWithBackoff(async () => {
      const thinking = geminiThinking(modelName, thinkingBudget, { legacy: legacyThinking });
      const generationConfig = {
        maxOutputTokens: maxTokens + thinking.reserve,
      };
      // Gemini 3: Google препоръчва температура по подразбиране (1.0) — по-ниската води до зацикляне.
      if (!isGemini3Plus(modelName)) generationConfig.temperature = 0.3;
      if (thinking.thinkingConfig) generationConfig.thinkingConfig = thinking.thinkingConfig;
      const requestBody = {
        contents: [{
          parts: [
            { text: textPrompt },
            { inlineData: { mimeType: mimeType, data: base64Image } }
          ]
        }],
        generationConfig
      };

      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
          body: JSON.stringify(requestBody)
        }
      );

      if (!response.ok) {
        throw Object.assign(new Error(`Gemini Vision API error: ${response.status} ${response.statusText}`), {
          thinkingLevelRejected: response.status === 400 && !!thinking.thinkingConfig?.thinkingLevel && !legacyThinking,
        });
      }

      const data = await response.json();
      await noteSpend(env, modelName, data.usageMetadata, { notify: adminSpendNotify(env) });
      if (!data.candidates?.[0]?.content?.parts?.[0]?.text) {
        throw new Error('Gemini Vision returned invalid response');
      }
      return data.candidates[0].content.parts[0].text;
    });
  }
}

/**
 * Handle food image analysis request.
 * Accepts a base64 image, sends it to AI with vision capabilities,
 * and returns nutritional analysis with diet suitability assessment.
 */
async function handleAnalyzeFoodImage(request, env) {
  try {
    const body = await request.json();
    const { imageData, mimeType, userData, dietPlan, mealContext } = body;

    // Validate required fields
    if (!imageData) {
      return jsonResponse({ error: 'Липсва изображение. Моля, направи снимка на храната.' }, 400);
    }

    // Validate mime type
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
    const effectiveMimeType = allowedTypes.includes(mimeType) ? mimeType : 'image/jpeg';

    // Extract base64 data (remove data URI prefix if present)
    let base64Data = imageData;
    if (imageData.startsWith('data:')) {
      const commaIndex = imageData.indexOf(',');
      if (commaIndex !== -1) {
        base64Data = imageData.substring(commaIndex + 1);
      }
    }

    // Validate image size (max 20MB of base64 data — client compresses to ~300-500KB,
    // but we allow large payloads in case compression is less aggressive)
    const MAX_IMAGE_SIZE_BYTES = 20971520; // 20MB
    const estimatedSizeBytes = (base64Data.length * 3) / 4;
    if (estimatedSizeBytes > MAX_IMAGE_SIZE_BYTES) {
      return jsonResponse({ error: 'Изображението е твърде голямо. Моля, използвай по-малко изображение.' }, 400);
    }

    // Build diet context for the prompt
    let dietContext = '';
    if (userData) {
      const parts = [];
      if (userData.goal) parts.push(`Цел: ${userData.goal}`);
      if (userData.weight) parts.push(`Тегло: ${userData.weight} кг`);
      if (userData.height) parts.push(`Ръст: ${userData.height} см`);
      if (userData.dietPreference) parts.push(`Диетичен предпочитание: ${userData.dietPreference}`);
      if (userData.medicalConditions) parts.push(`Здравословни проблеми: ${userData.medicalConditions}`);
      if (userData.dietDislike) parts.push(`Нежелани храни: ${userData.dietDislike}`);
      dietContext = parts.join('. ');
    }

    const planContext = photoPlanContextText(dietPlan);

    const mealTime = mealContext || 'неуточнено';

    // Try to load custom prompt from KV, fall back to hardcoded default
    const customPrompt = await getCustomPrompt(env, 'admin_food_analysis_prompt');
    
    let analysisPrompt;
    if (customPrompt && customPrompt.trim()) {
      // Replace template variables in custom prompt
      analysisPrompt = customPrompt
        .replace(/\{dietContext\}/g, dietContext || 'Не е предоставен')
        .replace(/\{planContext\}/g, planContext || 'Не е предоставен')
        .replace(/\{mealTime\}/g, mealTime);
    } else {
      // Default hardcoded prompt
      analysisPrompt = `Ти си експерт диетолог с компютърно зрение. Анализирай това изображение на храна и върни САМО валиден JSON обект (без markdown, без \`\`\`).

ЗАДАЧА: Анализирай храната на снимката и дай количествена и качествена оценка.

${dietContext ? `КОНТЕКСТ НА КЛИЕНТА: ${dietContext}` : ''}
${planContext ? `ТЕКУЩ ДИЕТИЧЕН ПЛАН (резюме): ${planContext}` : ''}
МОМЕНТ НА ХРАНЕНЕ: ${mealTime}

Върни ТОЧНО този JSON формат:
{
  "foods": [
    {
      "name": "Име на храната/продукта на български",
      "estimatedWeight": "приблизителен грамаж (напр. 150г)",
      "calories": число_калории,
      "protein": число_грамове_протеин,
      "carbs": число_грамове_въглехидрати,
      "fats": число_грамове_мазнини
    }
  ],
  "totalCalories": общо_калории_число,
  "totalProtein": общо_протеин_число,
  "totalCarbs": общо_въглехидрати_число,
  "totalFats": общо_мазнини_число,
  "totalWeight": "общ_приблизителен_грамаж",
  "dietSuitability": {
    "score": число_от_0_до_5,
    "verdict": "Подходяща" или "Частично подходяща" или "Неподходяща",
    "explanation": "Кратко обяснение защо е или не е подходяща за текущата диета и момент"
  },
  "suggestions": "Препоръки за подобряване на хранението (кратко, 1-2 изречения)",
  "confidence": "high" или "medium" или "low"
}

ВАЖНО:
- calories за ВСЯКА храна е ЗАДЪЛЖИТЕЛНО числово поле — изчисли го ВИНАГИ: протеини×4 + въглехидрати×4 + мазнини×9
- Изброй всяка видима съставка поотделно с грамаж (напр. пиле 120 г, царевица 60 г), не „салата“ като едно цяло — така клиентът вижда какво е преброено
- Ако е дадено планираното за това хранене, сравни калориите и белтъка с него в explanation
- Пиши на „ти“
- Оценявай грамажа визуално спрямо размера на чинията/контейнера
- Ако не можеш да разпознаеш храната, постави confidence: "low" и обясни
- Ако на снимката е меню на ресторант (списък с ястия), а не храна, върни само {"kind": "menu"}
- Всички числа да са числа (не текст)
- Отговори САМО с JSON, без допълнителен текст`;
    }

    // Call AI with vision
    const aiResponse = await callAIModelWithVision(env, analysisPrompt, base64Data, effectiveMimeType, 1500, 'food_photo');

    // Parse the JSON response
    let analysisResult;
    try {
      // Clean potential markdown wrapping
      let cleanResponse = aiResponse.trim();
      if (cleanResponse.startsWith('```json')) {
        cleanResponse = cleanResponse.slice(7);
      } else if (cleanResponse.startsWith('```')) {
        cleanResponse = cleanResponse.slice(3);
      }
      if (cleanResponse.endsWith('```')) {
        cleanResponse = cleanResponse.slice(0, -3);
      }
      cleanResponse = cleanResponse.trim();

      analysisResult = JSON.parse(cleanResponse);
    } catch (parseError) {
      console.error('Failed to parse food analysis response:', parseError, 'Raw:', aiResponse.substring(0, 200));
      return jsonResponse({
        success: true,
        analysis: null,
        parseError: true,
        message: 'Снимката не беше разпозната. Опитай отново с по-ясна снимка.'
      });
    }

    // Снимка на меню вместо храна — същото изображение отива към анализа на меню;
    // клиентът не избира режим.
    if (analysisResult && analysisResult.kind === 'menu') {
      const menuResponse = await handleAnalyzeMenuImage(new Request(request.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      }), env);
      const menuBody = await menuResponse.json();
      return jsonResponse({ ...menuBody, kind: 'menu' }, menuResponse.status);
    }

    guardFields(analysisResult?.dietSuitability, ['explanation'], body?.lang);
    guardFields(analysisResult, ['suggestions'], body?.lang);

    // Оценката е от 5 — интерфейсът и „вредна храна“ (≤ 2) я четат така; промпт с 1–10 се свежда.
    const suitScore = Number(analysisResult?.dietSuitability?.score);
    if (suitScore > 5) analysisResult.dietSuitability.score = Math.round(suitScore / 2);

    // b6 guarantee: every food item MUST have numeric calories.
    // If the AI left calories missing or zero, compute from macros (protein*4 + carbs*4 + fats*9).
    if (analysisResult && Array.isArray(analysisResult.foods)) {
      analysisResult.foods = analysisResult.foods.map(food => {
        if (!(food.calories > 0)) {
          const p = parseFloat(food.protein) || 0;
          const c = parseFloat(food.carbs)   || 0;
          const f = parseFloat(food.fats)    || 0;
          if (p > 0 || c > 0 || f > 0) {
            food.calories = Math.round(p * 4 + c * 4 + f * 9);
          }
        }
        return food;
      });
      // Recompute totalCalories if missing or zero
      if (!(analysisResult.totalCalories > 0)) {
        analysisResult.totalCalories = analysisResult.foods.reduce(
          (sum, food) => sum + (food.calories || 0), 0
        );
      }
    }

    return jsonResponse({
      success: true,
      analysis: analysisResult
    });

  } catch (error) {
    console.error('Food image analysis error:', error);
    return jsonResponse({
      error: `Грешка при анализ на храната: ${error.message}`,
      success: false
    }, 500);
  }
}

/**
 * Handle Restaurant Menu Image Analysis
 * Analyzes a photo of a restaurant menu and recommends the most suitable dish
 * for the client's current diet plan and meal context.
 * Returns a 0-5 suitability score, description, argumentation, and adaptation tip.
 */
async function handleAnalyzeMenuImage(request, env) {
  try {
    const body = await request.json();
    const { imageData, mimeType, userData, dietPlan, mealContext } = body;

    if (!imageData) {
      return jsonResponse({ error: 'Липсва изображение. Моля, направи снимка на менюто.' }, 400);
    }

    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
    const effectiveMimeType = allowedTypes.includes(mimeType) ? mimeType : 'image/jpeg';

    let base64Data = imageData;
    if (imageData.startsWith('data:')) {
      const commaIndex = imageData.indexOf(',');
      if (commaIndex !== -1) {
        base64Data = imageData.substring(commaIndex + 1);
      }
    }

    const MAX_IMAGE_SIZE_BYTES = 20971520; // 20MB
    const estimatedSizeBytes = (base64Data.length * 3) / 4;
    if (estimatedSizeBytes > MAX_IMAGE_SIZE_BYTES) {
      return jsonResponse({ error: 'Изображението е твърде голямо. Моля, използвай по-малко изображение.' }, 400);
    }

    // Build diet context for the prompt
    let dietContext = '';
    if (userData) {
      const parts = [];
      if (userData.goal) parts.push(`Цел: ${userData.goal}`);
      if (userData.weight) parts.push(`Тегло: ${userData.weight} кг`);
      if (userData.height) parts.push(`Ръст: ${userData.height} см`);
      if (userData.gender) parts.push(`Пол: ${userData.gender}`);
      if (userData.dietPreference) parts.push(`Диетичен режим: ${userData.dietPreference}`);
      if (userData.medicalConditions) parts.push(`Здравословни проблеми: ${userData.medicalConditions}`);
      if (userData.dietDislike) parts.push(`Нежелани храни: ${userData.dietDislike}`);
      dietContext = parts.join('. ');
    }

    const planContext = photoPlanContextText(dietPlan);

    const mealTime = mealContext || 'неуточнено';

    // Try to load custom prompt from KV, fall back to hardcoded default
    const customMenuPrompt = await getCustomPrompt(env, 'admin_menu_analysis_prompt');

    let menuPrompt;
    if (customMenuPrompt && customMenuPrompt.trim()) {
      menuPrompt = customMenuPrompt
        .replace(/\{dietContext\}/g, dietContext || 'Не е предоставен')
        .replace(/\{planContext\}/g, planContext || 'Не е предоставен')
        .replace(/\{mealTime\}/g, mealTime);
    } else {
      menuPrompt = `Ти си експерт диетолог. На снимката има меню от ресторант. Прочети всички ястия и препоръчай НАЙ-ПОДХОДЯЩОТО за клиента. Върни САМО валиден JSON (без markdown, без backtick блокове).

${dietContext ? `ПРОФИЛ НА КЛИЕНТА: ${dietContext}` : ''}
${planContext ? `ДИЕТИЧЕН ПЛАН (резюме): ${planContext}` : ''}
МОМЕНТ НА ХРАНЕНЕ: ${mealTime}

ИНСТРУКЦИИ:
- Прочети внимателно менюто
- Избери НАЙ-ПОДХОДЯЩОТО ястие спрямо профила и целта на клиента
- Дай оценка за подходящост от 0 до 5 (5 = отлично, 0 = абсолютно неподходящо)
- Посочи и до 2 алтернативи ако има
- Дай конкретна адаптация за поръчката (напр. "Поискай без сос", "Добави само лимон")
- Ако е дадено планираното за това хранене, предпочети ястие, близко до него по калории и белтък
- Пиши на „ти“

Върни ТОЧНО този JSON:
{
  "recommendedDish": "Пълно название на препоръчаното ястие точно от менюто",
  "suitabilityScore": число от 0 до 5,
  "description": "Кратко описание на ястието (1-2 изречения)",
  "reasoning": "Защо е подходящо за целта и профила ти — директно към клиента, на „ти“ (2-3 изречения)",
  "adaptationTip": "Конкретна препоръка за адаптация при поръчката (напр. 'Поръчай салатата без дресинг, добави само лимон и зехтин')",
  "alternatives": [
    {
      "name": "Алтернативно ястие 1",
      "reason": "Защо е добра алтернатива"
    }
  ],
  "dishesRead": число_разчетени_ястия
}

ВАЖНО: Ако менюто не се чете ясно, постави suitabilityScore: 0 и обясни в reasoning. Отговори САМО с JSON.`;
    }

    const aiResponse = await callAIModelWithVision(env, menuPrompt, base64Data, effectiveMimeType, 1200, 'menu_photo');

    let menuResult;
    try {
      let cleanResponse = aiResponse.trim();
      if (cleanResponse.startsWith('```json')) {
        cleanResponse = cleanResponse.slice(7);
      } else if (cleanResponse.startsWith('```')) {
        cleanResponse = cleanResponse.slice(3);
      }
      if (cleanResponse.endsWith('```')) {
        cleanResponse = cleanResponse.slice(0, -3);
      }
      cleanResponse = cleanResponse.trim();
      menuResult = JSON.parse(cleanResponse);
    } catch (parseError) {
      console.error('Failed to parse menu analysis response:', parseError, 'Raw:', aiResponse.substring(0, 200));
      return jsonResponse({
        success: true,
        analysis: null,
        parseError: true,
        message: 'Снимката не беше разпозната. Опитай отново с по-ясна снимка.'
      });
    }

    guardFields(menuResult, ['description', 'reasoning', 'adaptationTip'], body?.lang);
    (Array.isArray(menuResult?.alternatives) ? menuResult.alternatives : []).forEach(a => guardFields(a, ['reason'], body?.lang));

    return jsonResponse({
      success: true,
      analysis: menuResult
    });

  } catch (error) {
    console.error('Menu image analysis error:', error);
    return jsonResponse({
      error: `Грешка при анализ на менюто: ${error.message}`,
      success: false
    }, 500);
  }
}

/**
 * Handle Kids Food Image Analysis
 * Analyzes food images specifically for child safety and suitability.
 * Considers allergens, choking hazards, additives, sugar content,
 * age-appropriateness, and nutritional value for children.
 */
async function handleAnalyzeKidsFoodImage(request, env) {
  try {
    const body = await request.json();
    const { imageData, mimeType, ageGroup, healthConditions, userRole } = body;

    // Validate required fields
    if (!imageData) {
      return jsonResponse({ error: 'Липсва изображение. Моля, направи снимка на храната.' }, 400);
    }

    // Validate mime type
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
    const effectiveMimeType = allowedTypes.includes(mimeType) ? mimeType : 'image/jpeg';

    // Extract base64 data (remove data URI prefix if present)
    let base64Data = imageData;
    if (imageData.startsWith('data:')) {
      const commaIndex = imageData.indexOf(',');
      if (commaIndex !== -1) {
        base64Data = imageData.substring(commaIndex + 1);
      }
    }

    // Validate image size (max 20MB)
    const MAX_IMAGE_SIZE_BYTES = 20971520;
    const estimatedSizeBytes = (base64Data.length * 3) / 4;
    if (estimatedSizeBytes > MAX_IMAGE_SIZE_BYTES) {
      return jsonResponse({ error: 'Изображението е твърде голямо. Моля, използвай по-малко изображение.' }, 400);
    }

    const ageLabel = ageGroup || '3-7';

    // Age-specific context for the prompt
    const ageContextMap = {
      '0-1': 'бебе (0-1 години) — ИЗКЛЮЧИТЕЛНО СТРОГИ критерии. Само кърма/адаптирано мляко, пюрета без сол/захар, без мед, без цели ядки, без цели зърна грозде/чери домати (риск от задавяне). Без глутен до 6м. Без краве мляко като основна напитка.',
      '1-3': 'малко дете (1-3 години) — СТРОГИ критерии. Медът вече е допустим след 1г, но без цели ядки/бонбони/грозде (задавяне), минимум сол и захар, без преработени меса (нитрати), ограничена захар, внимание за алергени.',
      '3-7': 'предучилищна възраст (3-7 години) — Умерени критерии. Балансирана храна, ограничени добавки (Е-номера), минимум захар и сол, без кофеин, без енергийни напитки, внимание за размер на порциите.',
      '7-12': 'училищна възраст (7-12 години) — Балансирано хранене. Достатъчно калций за растеж, без кофеин и енергийни напитки, ограничена захар, внимание за прекалено преработени храни.',
      '12-16': 'тийнейджър (12-16 години) — Повишени нужди от протеин и калций. Без алкохол, ограничен кофеин, внимание за хранителни разстройства, достатъчно желязо.',
      '16-18': 'юноша (16-18 години) — Подобни на възрастни, но без алкохол, ограничен кофеин, повишени нужди от калций и желязо за растеж.'
    };

    const ageContext = ageContextMap[ageLabel] || ageContextMap['3-7'];

    // Build health conditions section for the prompt
    const isAge3Plus = ageLabel !== '0-1' && ageLabel !== '1-3';
    let healthSection = '';
    if (healthConditions && healthConditions.trim()) {
      healthSection = `\n\nЗДРАВОСЛОВНИ СЪСТОЯНИЯ НА ДЕТЕТО: ${healthConditions}
ВАЖНО: Вземи предвид тези здравословни състояния при анализа! Съобрази всички рискове и оценката с описаните здравословни проблеми.`;
    }

    // For ages 3+, don't ask for choking risk category
    const riskCategories = isAge3Plus
      ? 'Алергени, Захар, Добавки, Сол, Кофеин'
      : 'Задавяне, Алергени, Захар, Добавки, Сол, Кофеин';
    const safetyCriteria = isAge3Plus
      ? '\n1. БЕЗОПАСНОСТ: Алергени, токсични за деца съставки'
      : '\n1. БЕЗОПАСНОСТ: Риск от задавяне, алергени, токсични за деца съставки';

    const analysisPrompt = `Ти си водещ детски диетолог и педиатър-нутриционист. Анализирай това изображение на храна/напитка и определи дали е БЕЗОПАСНА и ПОДХОДЯЩА за ${ageContext}${healthSection}

ЗАДАЧА: Анализирай храната/напитката от снимката с фокус върху ДЕТСКО здраве и безопасност.

КРИТЕРИИ ЗА ОЦЕНКА (по приоритет):${safetyCriteria}
2. ДОБАВКИ: Изкуствени оцветители (E102, E110, E122, E124, E129, E133 и др.), консерванти, овкусители
3. ЗАХАР: Добавена захар, скрита захар, подсладители (изкуствени подсладители са опасни за деца)
4. СОЛ/НАТРИЙ: Твърде много сол за детски организъм
5. КОФЕИН: Абсолютно забранен за малки деца
6. МАЗНИНИ: Транс-мазнини, наситени мазнини, пържени храни
7. ПРЕРАБОТКА: Степен на преработка (ултрапреработени храни)
8. ХРАНИТЕЛНА СТОЙНОСТ: Калории, протеин, витамини, минерали подходящи за възрастта
9. ПОРЦИЯ: Подходящ ли е размерът за дете от тази възраст

Върни САМО валиден JSON обект (без markdown, без \`\`\`):
{
  "foodName": "Име на храната/напитката на български",
  "foodDescription": "Кратко описание какво виждаш на снимката",
  "safetyScore": число_от_0_до_5, като 0 е всяка храна, която с голяма вероятност би довела до медицинска намеса или представлява сериозна опасност за здравето
  "verdict": "Кратко обяснение на оценката — защо е или не е подходяща за дете на тази възраст (2-3 изречения)",
  "risks": [
    {
      "category": "Име на риска (напр. ${riskCategories})",
      "level": "high" или "medium" или "low" или "none",
      "detail": "Конкретно обяснение на риска за деца"
    }
  ],
  "nutrition": {
    "calories": число,
    "protein": число_грамове,
    "carbs": число_грамове,
    "fats": число_грамове,
    "sugar": число_грамове,
    "sodium": число_милиграма,
    "calcium": число_милиграма
  },
  "allergens": ["списък", "на", "потенциални", "алергени"],
  "ageNote": "Специфична бележка за тази възрастова група — какво трябва да знае родителят",
  "alternatives": ["По-здравословна алтернатива 1", "По-здравословна алтернатива 2"],
  "confidence": "high" или "medium" или "low"
}

ВАЖНО:
- Бъди СТРОГ при оценяването — здравето на децата е приоритет
- При съмнение, дай по-ниска оценка (по-безопасно е)
- Рисковете (risks) трябва да покриват: ${riskCategories} като минимум${isAge3Plus ? '\n- НЕ включвай категория "Задавяне" в рисковете — тя не е релевантна за тази възрастова група' : ''}${healthConditions && healthConditions.trim() ? '\n- ЗАДЪЛЖИТЕЛНО съобрази оценката и рисковете с описаните здравословни състояния на детето!' : ''}
- Ако храната е явно неподходяща (алкохол, кафе, енергийни напитки) — safetyScore трябва да е 0-1
- Всички числа да са числа (не текст)
- Отговори САМО с JSON, без допълнителен текст`;

    // Call AI with vision
    const aiResponse = await callAIModelWithVision(env, analysisPrompt, base64Data, effectiveMimeType, 2000, 'food_photo');

    // Parse the JSON response
    let analysisResult;
    try {
      let cleanResponse = aiResponse.trim();
      if (cleanResponse.startsWith('```json')) {
        cleanResponse = cleanResponse.slice(7);
      } else if (cleanResponse.startsWith('```')) {
        cleanResponse = cleanResponse.slice(3);
      }
      if (cleanResponse.endsWith('```')) {
        cleanResponse = cleanResponse.slice(0, -3);
      }
      cleanResponse = cleanResponse.trim();

      analysisResult = JSON.parse(cleanResponse);
    } catch (parseError) {
      console.error('Failed to parse kids food analysis response:', parseError, 'Raw:', aiResponse.substring(0, 200));
      return jsonResponse({
        success: true,
        analysis: null,
        parseError: true,
        message: 'AI анализът е готов, но не успяхме да го структурираме.'
      });
    }

    return jsonResponse({
      success: true,
      analysis: analysisResult
    });

  } catch (error) {
    console.error('Kids food image analysis error:', error);
    return jsonResponse({
      error: `Грешка при анализ на храната: ${error.message}`,
      success: false
    }, 500);
  }
}

/**
 * Generate mock response for development
 * Note: Mock mode should only be used for testing. In production, always use real AI models.
 */
function generateMockResponse(prompt) {
  if (prompt.includes('7-дневен хранителен план')) {
    // Note: Mock mode should not be used in production. 
    // For testing purposes only - uses clearly marked placeholder values.
    return JSON.stringify({
      summary: {
        bmr: "XXXX (MOCK VALUE - in production this would be individualized)",
        dailyCalories: "XXXX (MOCK VALUE - in production this would be personalized)",
        macros: {
          protein: "XXXg (MOCK)",
          carbs: "XXXg (MOCK)",
          fats: "XXXg (MOCK)"
        }
      },
      weekPlan: {
        day1: {
          meals: [
            {
              type: "Хранене 1",
              name: "Овесена каша с горски плодове",
              weight: "250g",
              description: "Богата на фибри. Бавните въглехидрати осигуряват енергия за целия ден.",
              benefits: "Подобрява храносмилането и контролира кръвната захар.",
              calories: 350
            },
            {
              type: "Хранене 2",
              name: "Пилешка пържола на скара със салата",
              weight: "350g",
              description: "Високо съдържание на протеин с минимални мазнини.",
              benefits: "Подпомага мускулното възстановяване.",
              calories: 450
            },
            {
              type: "Хранене 4",
              name: "Бяла риба със задушени зеленчуци",
              weight: "300g",
              description: "Лека вечеря, богата на Омега-3 мастни киселини.",
              benefits: "Лесна за усвояване преди сън.",
              calories: 380
            }
          ]
        },
        day2: {
          meals: [
            {
              type: "Хранене 1",
              name: "Кисело мляко с мюсли",
              weight: "200g",
              description: "Протеини и пробиотици за добро храносмилане.",
              benefits: "Подпомага чревното здраве.",
              calories: 320
            },
            {
              type: "Хранене 2",
              name: "Телешко със зеленчуци на тиган",
              weight: "350g",
              description: "Балансирано ястие с протеини и витамини.",
              benefits: "Осигурява енергия и минерали.",
              calories: 480
            },
            {
              type: "Хранене 4",
              name: "Пълнозърнести макарони с пилешко",
              weight: "300g",
              description: "Комплексни въглехидрати и постно месо.",
              benefits: "Продължително чувство за ситост.",
              calories: 420
            }
          ]
        },
        day3: {
          meals: [
            {
              type: "Хранене 1",
              name: "Яйца на очи с авокадо",
              weight: "200g",
              description: "Здравословни мазнини и протеини.",
              benefits: "Дълготрайна енергия и ситост.",
              calories: 340
            },
            {
              type: "Хранене 2",
              name: "Пилешка супа с киноа",
              weight: "400g",
              description: "Топла и питателна храна.",
              benefits: "Подпомага имунната система.",
              calories: 380
            },
            {
              type: "Хранене 4",
              name: "Сьомга на скара с брокули",
              weight: "320g",
              description: "Омега-3 и антиоксиданти.",
              benefits: "Противовъзпалително действие.",
              calories: 450
            }
          ]
        },
        day4: {
          meals: [
            {
              type: "Хранене 1",
              name: "Протеинов смути с банан",
              weight: "300ml",
              description: "Бърза и лесна закуска.",
              benefits: "Идеална за заети сутрини.",
              calories: 310
            },
            {
              type: "Хранене 2",
              name: "Пуешки кюфтета с ориз",
              weight: "350g",
              description: "Постно месо с комплексни въглехидрати.",
              benefits: "Балансирано ястие за активни хора.",
              calories: 470
            },
            {
              type: "Хранене 4",
              name: "Зеленчукова яхния",
              weight: "280g",
              description: "Лека и питателна вечеря.",
              benefits: "Подпомага храносмилането.",
              calories: 220
            }
          ]
        },
        day5: {
          meals: [
            {
              type: "Хранене 1",
              name: "Палачинки от овесени ядки",
              weight: "230g",
              description: "Здравословна алтернатива на класическите.",
              benefits: "Богати на фибри.",
              calories: 360
            },
            {
              type: "Хранене 2",
              name: "Говежди шишчета с печени зеленчуци",
              weight: "370g",
              description: "Протеини и витамини от зеленчуците.",
              benefits: "Подпомага мускулния растеж.",
              calories: 490
            },
            {
              type: "Хранене 4",
              name: "Печена треска с аспержи",
              weight: "310g",
              description: "Лека бяла риба с деликатесни зеленчуци.",
              benefits: "Лесно усвоима и богата на белтък.",
              calories: 370
            }
          ]
        },
        day6: {
          meals: [
            {
              type: "Хранене 1",
              name: "Тост с крема сирене и домати",
              weight: "220g",
              description: "Класическа и вкусна закуска.",
              benefits: "Баланс между протеини и въглехидрати.",
              calories: 330
            },
            {
              type: "Хранене 2",
              name: "Паста с песто и пилешко",
              weight: "360g",
              description: "Средиземноморски вкус с протеини.",
              benefits: "Енергия за следобедието.",
              calories: 510
            },
            {
              type: "Хранене 4",
              name: "Руло Стефани със салата",
              weight: "290g",
              description: "Традиционно българско ястие в здравословна версия.",
              benefits: "Балансирано и вкусно.",
              calories: 400
            }
          ]
        },
        day7: {
          meals: [
            {
              type: "Хранене 1",
              name: "Боул с гранола и плодове",
              weight: "260g",
              description: "Цветна и вкусна закуска.",
              benefits: "Антиоксиданти и витамини.",
              calories: 350
            },
            {
              type: "Хранене 2",
              name: "Пиле по китайски с ориз",
              weight: "380g",
              description: "Екзотичен вкус с балансирани макроси.",
              benefits: "Разнообразие в менюто.",
              calories: 500
            },
            {
              type: "Хранене 4",
              name: "Гръцка мусака с кисело мляко",
              weight: "320g",
              description: "Традиционно ястие в облекчена версия.",
              benefits: "Вкусна награда за края на седмицата.",
              calories: 430
            }
          ]
        }
      },
      recommendations: [
        "Вода (минимум 2.5л на ден)",
        "Зеленолистни зеленчуци",
        "Чисто месо (пилешко, говеждо)",
        "Риба и морски дарове",
        "Сурови ядки (в умерени количества)"
      ],
      forbidden: [
        "Газирани напитки със захар",
        "Пържени храни и фаст фуд",
        "Сладкиши и рафинирана захар",
        "Алкохол (особено концентрати)"
      ],
      psychology: "Не се обвинявай: Ако 'съгрешиш' с едно хранене, просто продължи по план следващия път. Едно хранене не разваля прогреса. Слушай тялото си: храни се, когато огладнееш, а не от емоции или скука.",
      waterIntake: "Поне 2.5 литра вода дневно, разпределени през целия ден",
      supplements: "Витамин D3 (2000 IU), Омега-3 (1000mg), Магнезий (200mg)"
    });
  } else {
    // Mock chat response
    return "Благодаря за въпроса! Като твой личен диетолог, бих искал да те подкрепя в постигането на целите ти. Важно е да следваш плана, но също така да слушаш тялото си. Имаш ли конкретен въпрос за храненията или нуждаеш ли се от допълнителна мотивация?";
  }
}

/**
 * Parse AI response to structured format
 * Handles markdown code blocks, greedy regex issues, and common JSON formatting errors
 */

/**
 * Log AI communication to Cache API (normal) and KV (errors only)
 * HYBRID APPROACH:
 * - All logs → Cache API (free, no quota impact, 24h TTL)
 * - Errors only → KV (permanent, for debugging, minimal quota impact)
 * Tracks all communication between backend and AI model
 *
 * SUBREQUEST OPTIMIZATION: This function performs ZERO cache operations.
 * It generates a logId, always tracks it in pendingSessionLogs under an
 * effective session ID (either the provided sessionId or an auto-generated
 * one for standalone calls like chat), and stores that effectiveSessionId
 * back in requestData._effectiveSessionId so callAIModel can finalize
 * auto-sessions immediately after the single call completes.
 * Named sessions (plan generation) are finalized by generatePlanMultiStep /
 * regenerateFromStep, keeping Cache API index updates at 1 per session.
 */
async function logAIRequest(env, stepName, requestData) {
  try {
    // Generate unique log ID
    const logId = generateUniqueId('ai_log');
    
    // Always use an effective session ID – auto-generate one for standalone
    // calls (chat, fallback plan) that don't belong to a named session.
    const effectiveSessionId = requestData.sessionId || generateUniqueId('auto_session');
    
    // Store it so callAIModel can finalize auto-sessions in the finally block.
    requestData._effectiveSessionId = effectiveSessionId;
    
    // Always track so every call is indexed in the combined session log.
    if (!pendingSessionLogs.has(effectiveSessionId)) {
      pendingSessionLogs.set(effectiveSessionId, []);
    }
    pendingSessionLogs.get(effectiveSessionId).push(logId);
    
    console.log(`[Cache API] AI request tracked: ${stepName} (${logId}, session: ${effectiveSessionId})`);
    return logId;
  } catch (error) {
    console.error('[Cache API] Failed to track AI request:', error);
    return null;
  }
}

/**
 * Write a single combined request+response log entry to the Cache API.
 * Accepts the requestData built in callAIModel so that both halves of the
 * conversation are persisted in one cache.put (1 subrequest) instead of two.
 */
async function logAIResponse(env, logId, stepName, responseData, requestData = null) {
  try {
    if (!logId) {
      console.warn('[Cache API] Missing logId, skipping AI response logging');
      return;
    }

    const timestamp = new Date().toISOString();
    
    // Combined entry merges request metadata with response data so the admin
    // panel can reconstruct the full conversation from a single cache entry.
    const logEntry = {
      id: logId,
      sessionId: requestData?.sessionId || null,
      timestamp: requestData?.timestamp || timestamp,
      stepName: stepName,
      type: 'combined',
      // Request fields
      prompt: requestData?.prompt || '',
      promptLength: requestData?.prompt?.length || 0,
      estimatedInputTokens: requestData?.estimatedInputTokens || 0,
      maxOutputTokens: requestData?.maxTokens || null,
      provider: requestData?.provider || 'unknown',
      modelName: requestData?.modelName || 'unknown',
      userData: requestData?.userData || null,
      calculatedData: requestData?.calculatedData || null,
      // Response fields
      responseTimestamp: timestamp,
      response: responseData.response || '',
      responseLength: responseData.response?.length || 0,
      estimatedOutputTokens: responseData.estimatedOutputTokens || 0,
      duration: responseData.duration || 0,
      success: responseData.success || false,
      error: responseData.error || null,
      hasError: !!responseData.error || !responseData.success
    };

    // Single cache.put for the combined entry (1 subrequest instead of 2)
    await cacheSet(`ai_communication_log:${logId}`, logEntry, AI_LOG_CACHE_TTL);
    await kvPutJSON(env, `ai_communication_log:${logId}`, logEntry, AI_LOG_KV_TTL);
    
    // HYBRID: If there's an error or failure, ALSO store in KV for permanent debugging
    if ((responseData.error || !responseData.success) && AI_ERROR_LOG_KV_ENABLED && env && env.page_content) {
      try {
        await env.page_content.put(`ai_error_log:${logId}`, JSON.stringify(logEntry));
        console.log(`[KV] Error logged to KV for permanent storage: ${stepName} (${logId})`);
      } catch (kvError) {
        console.error('[KV] Failed to log error to KV:', kvError);
        // Continue - error is still in Cache API
      }
    }
    
    console.log(`[Cache API] AI response logged: ${stepName} (${logId})`);
  } catch (error) {
    console.error('[Cache API] Failed to log AI response:', error);
  }
}

/**
 * Flush the combined index for a plan-generation session to the Cache API.
 * Called ONCE at the end of generatePlanMultiStep() and regenerateFromStep()
 * instead of once per AI call, reducing the index read+write from 2×N
 * subrequests to just 2 subrequests for the whole session.
 */
async function finalizeAISessionLogs(env, sessionId) {
  if (!sessionId || !pendingSessionLogs.has(sessionId)) return;
  
  const logIds = pendingSessionLogs.get(sessionId);
  pendingSessionLogs.delete(sessionId);
  
  if (!logIds || logIds.length === 0) return;
  
  try {
    let combinedIndex = await kvGetJSON(env, AI_LOG_COMBINED_INDEX_KEY) || await cacheGet(AI_LOG_COMBINED_INDEX_KEY) || { sessions: [], logs: {} };

    // Add sessionId to the ordered list if not already present (most recent first)
    if (!combinedIndex.sessions.includes(sessionId)) {
      combinedIndex.sessions.unshift(sessionId);
      // Keep only the last MAX_LOG_ENTRIES sessions
      if (combinedIndex.sessions.length > MAX_LOG_ENTRIES) {
        const removed = combinedIndex.sessions.splice(MAX_LOG_ENTRIES);
        for (const evictedId of removed) {
          delete combinedIndex.logs[evictedId];
        }
      }
    }

    // Merge with any existing log IDs for this session (guards against duplicate
    // calls for the same sessionId, even though pendingSessionLogs.delete above
    // makes the second invocation a no-op in normal usage).
    combinedIndex.logs[sessionId] = [
      ...(combinedIndex.logs[sessionId] || []),
      ...logIds
    ];
    await cacheSet(AI_LOG_COMBINED_INDEX_KEY, combinedIndex, AI_LOG_CACHE_TTL);
    await kvPutJSON(env, AI_LOG_COMBINED_INDEX_KEY, combinedIndex, AI_LOG_KV_TTL);
    
    console.log(`[Cache API] Session ${sessionId} index finalized with ${logIds.length} log entries`);
  } catch (error) {
    console.error('[Cache API] Failed to finalize session logs:', error);
  }
}

/**
 * Generate user ID from data
 */

// ─────────────────────────────────────────────────────────────────────────────
// GitHub Log Persistence
// Saves AI communication logs, model settings and the assembled plan to the
// repository under ai-logs/latest/ after every successful plan generation.
// Requires GITHUB_TOKEN Cloudflare secret (a PAT with repo write access).
// Optional: GITHUB_REPO (default: Radilovk/aidiet), GITHUB_BRANCH (default: main).
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Base64-encode a UTF-8 string (handles Cyrillic / multibyte characters).
 */
function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Commit multiple files to a GitHub repository in one atomic commit.
 * Uses the Git Data API: create blobs → create tree → create commit → update ref.
 * @param {string} token   - GitHub PAT with repo write access
 * @param {string} repo    - e.g. "Radilovk/aidiet"
 * @param {string} branch  - branch name, e.g. "main"
 * @param {Object} files   - { 'path/to/file': 'content string', ... }
 * @param {string} message - Commit message
 */
async function commitFilesToGitHub(token, repo, branch, files, message) {
  const baseUrl = `https://api.github.com/repos/${repo}`;
  const headers = {
    'Authorization': `Bearer ${token}`,
    'Accept': 'application/vnd.github.v3+json',
    'Content-Type': 'application/json',
    'User-Agent': 'aidiet-worker'
  };

  // 1. Get latest commit SHA for the branch
  const refRes = await fetch(`${baseUrl}/git/ref/heads/${branch}`, { headers });
  if (!refRes.ok) throw new Error(`GitHub: cannot get ref for ${branch} – ${refRes.status}`);
  const refData = await refRes.json();
  const latestCommitSha = refData.object.sha;

  // 2. Get base tree SHA from that commit
  const commitRes = await fetch(`${baseUrl}/git/commits/${latestCommitSha}`, { headers });
  if (!commitRes.ok) throw new Error(`GitHub: cannot get commit ${latestCommitSha} – ${commitRes.status}`);
  const commitData = await commitRes.json();
  const baseTreeSha = commitData.tree.sha;

  // 3. Create a blob for each file (parallel)
  const blobPromises = Object.entries(files).map(async ([path, content]) => {
    const blobRes = await fetch(`${baseUrl}/git/blobs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ content: utf8ToBase64(content), encoding: 'base64' })
    });
    if (!blobRes.ok) throw new Error(`GitHub: cannot create blob for ${path} – ${blobRes.status}`);
    const blobData = await blobRes.json();
    return { path, mode: '100644', type: 'blob', sha: blobData.sha };
  });
  const treeItems = await Promise.all(blobPromises);

  // 4. Create a new tree on top of the base tree
  const treeRes = await fetch(`${baseUrl}/git/trees`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ base_tree: baseTreeSha, tree: treeItems })
  });
  if (!treeRes.ok) throw new Error(`GitHub: cannot create tree – ${treeRes.status}`);
  const treeData = await treeRes.json();

  // 5. Create commit
  const newCommitRes = await fetch(`${baseUrl}/git/commits`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ message, tree: treeData.sha, parents: [latestCommitSha] })
  });
  if (!newCommitRes.ok) throw new Error(`GitHub: cannot create commit – ${newCommitRes.status}`);
  const newCommitData = await newCommitRes.json();

  // 6. Fast-forward the branch ref.
  // force: false means the update fails if another commit landed between step 1 and now
  // (race condition). For this app's usage pattern (single user, infrequent commits)
  // this is acceptable – saveLogsToGitHub already catches and logs the error gracefully.
  const updateRefRes = await fetch(`${baseUrl}/git/refs/heads/${branch}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ sha: newCommitData.sha, force: false })
  });
  if (!updateRefRes.ok) {
    const body = await updateRefRes.text();
    throw new Error(`GitHub: cannot update ref – ${updateRefRes.status}: ${body}`);
  }
}

/**
 * Save AI communication logs, model settings and assembled plan to the repo.
 * Called as a background task (ctx.waitUntil) after successful plan generation.
 * Personal identifiers (name, email, phone) are stripped from the user profile.
 *
 * Files written to ai-logs/latest/:
 *   communication_log.txt  – full prompt/response for every AI step
 *   ai_settings.json       – model, provider and sampling parameters
 *   final_plan.json        – the assembled diet plan
 *
 * @param {object} env            - Cloudflare env bindings
 * @param {object} structuredPlan - Final plan returned by generatePlanMultiStep
 */
async function saveLogsToGitHub(env, structuredPlan) {
  try {
    // Use GITHUB_TOKEN if set; fall back to GITHUB_TOKEN1 as a reserve.
    const token = env.GITHUB_TOKEN || env.GITHUB_TOKEN1;
    if (!token) {
      console.log('[GitHub Save] Neither GITHUB_TOKEN nor GITHUB_TOKEN1 is set – skipping log save to repo');
      return;
    }

    const repo   = env.GITHUB_REPO   || 'Radilovk/aidiet';
    const branch = env.GITHUB_BRANCH || 'main';

    // ── AI model settings ──────────────────────────────────────────────────
    const config = await getAdminConfig(env);
    // Timestamp marks when log collection started (not when the commit lands).
    const timestamp = new Date().toISOString();

    const settingsJson = JSON.stringify({
      savedAt: timestamp,
      plan: {
        provider:      config.provider,
        modelName:     config.modelName,
        temperature:   config.temperature  ?? null,
        topP:          config.topP         ?? null,
        topK:          config.topK         ?? null,
        thinkingBudget: config.thinkingBudget ?? null,
        stepTokenLimits: config.stepTokenLimits,
        liteModelName: config.liteModelName
      },
      chat: {
        provider:      config.chatProvider,
        modelName:     config.chatModelName,
        temperature:   config.chatTemperature  ?? null,
        topP:          config.chatTopP         ?? null,
        topK:          config.chatTopK         ?? null,
        thinkingBudget: config.chatThinkingBudget ?? null
      },
      vision: {
        provider:      config.visionProvider,
        modelName:     config.visionModelName,
        thinkingBudget: config.visionThinkingBudget ?? null
      }
    }, null, 2);

    // ── Communication log ──────────────────────────────────────────────────
    // MAX_LOG_ENTRIES = 1, so sessions[0] is always the most recent (and only) session.
    const combinedIndex = await cacheGet('ai_log_combined_index');
    const sessionId     = combinedIndex?.sessions?.[0];
    const logIds        = (combinedIndex?.logs?.[sessionId]) || [];

    let logText = '='.repeat(80) + '\n';
    logText += 'AI КОМУНИКАЦИОННИ ЛОГОВЕ – ПОСЛЕДНО ГЕНЕРИРАНЕ НА ПЛАН\n';
    logText += '='.repeat(80) + '\n\n';
    logText += `Дата на запис:      ${timestamp}\n`;
    logText += `Сесия:              ${sessionId || 'N/A'}\n`;
    logText += `Провайдър/Модел:    ${config.provider} / ${config.modelName}\n`;
    logText += `Стъпки в лога:      ${logIds.length}\n\n`;

    if (logIds.length > 0) {
      // Use allSettled so a missing cache entry doesn't abort the whole log
      const settled = await Promise.allSettled(
        logIds.flatMap(id => [
          cacheGet(`ai_communication_log:${id}`),
          cacheGet(`ai_communication_log:${id}_response`)
        ])
      );
      const rawLogs = settled.map(r => (r.status === 'fulfilled' ? r.value : null));

      for (let i = 0; i < logIds.length; i++) {
        const req = rawLogs[i * 2];
        const legacyRes = rawLogs[i * 2 + 1];
        const res = req?.type === 'combined' ? {
          timestamp:              req.responseTimestamp || req.timestamp,
          success:                req.success,
          duration:               req.duration,
          responseLength:         req.responseLength,
          estimatedOutputTokens:  req.estimatedOutputTokens,
          error:                  req.error,
          response:               req.response
        } : legacyRes;

        if (!req) continue;

        logText += '─'.repeat(80) + '\n';
        logText += `СТЪПКА ${i + 1}: ${req.stepName || 'unknown'}\n`;
        logText += '─'.repeat(80) + '\n\n';

        logText += '[ ПАРАМЕТРИ ]\n';
        logText += `Времева марка:             ${req.timestamp}\n`;
        logText += `Провайдър:                 ${req.provider || 'N/A'}\n`;
        logText += `Модел:                     ${req.modelName || 'N/A'}\n`;
        logText += `Дължина на промпт:         ${req.promptLength || 0} символа\n`;
        logText += `Прибл. входни токени:      ${req.estimatedInputTokens || 0}\n`;
        logText += `Макс. изходни токени:      ${req.maxOutputTokens || 'N/A'}\n`;

        if (req.userData) {
          const safe = { ...req.userData };
          delete safe.name;
          delete safe.email;
          delete safe.phone;
          logText += '\n[ ВХОДНИ ДАННИ (потребителски профил) ]\n';
          logText += JSON.stringify(safe, null, 2) + '\n';
        }

        if (req.calculatedData) {
          logText += '\n[ БЕКЕНД КАЛКУЛАЦИИ ]\n';
          logText += JSON.stringify(req.calculatedData, null, 2) + '\n';
        }

        logText += '\n[ ПРОМПТ ]\n';
        logText += (req.prompt || '(не е запазен)') + '\n';

        if (res) {
          logText += '\n[ ОТГОВОР НА AI ]\n';
          logText += `Времева марка:             ${res.timestamp || 'N/A'}\n`;
          logText += `Успех:                     ${res.success ? 'Да' : 'Не'}\n`;
          logText += `Времетраене:               ${res.duration || 0} ms\n`;
          logText += `Дължина на отговора:       ${res.responseLength || 0} символа\n`;
          logText += `Прибл. изходни токени:     ${res.estimatedOutputTokens || 0}\n`;
          if (res.error) logText += `Грешка:                    ${res.error}\n`;
          logText += '\n' + (res.response || '(не е запазен)') + '\n\n';
        } else {
          logText += '\n[ ОТГОВОР НА AI ]\n(не е получен)\n\n';
        }
      }
    } else {
      logText += '(Няма записани логове за тази сесия)\n\n';
    }

    logText += '='.repeat(80) + '\n';
    logText += 'КРАЙ\n';
    logText += '='.repeat(80) + '\n';

    // ── Assembled plan ─────────────────────────────────────────────────────
    const planJson = JSON.stringify(structuredPlan, null, 2);

    // ── Commit ─────────────────────────────────────────────────────────────
    await commitFilesToGitHub(token, repo, branch, {
      'ai-logs/latest/communication_log.txt': logText,
      'ai-logs/latest/ai_settings.json':      settingsJson,
      'ai-logs/latest/final_plan.json':       planJson
    }, `ai-logs: ${timestamp.substring(0, 19).replace('T', ' ')} UTC`);

    console.log('[GitHub Save] Logs committed to repo successfully');
  } catch (err) {
    console.error('[GitHub Save] Failed to save logs to GitHub:', err.message);
  }
}

/**
 * Helper function to get KV key for prompt type
 */
function getPromptKVKey(type) {
  const keyMap = {
    'consultation': 'admin_consultation_prompt',
    'modification': 'admin_modification_prompt',
    'correction': 'admin_correction_prompt',
    'chat': 'admin_chat_prompt',
    'analysis': 'admin_analysis_prompt',
    'strategy': 'admin_strategy_prompt',
    'meal_plan': 'admin_meal_plan_prompt',
    'meal_enrichment': 'admin_meal_enrichment_prompt',
    'summary': 'admin_summary_prompt',
    'emoeat': 'admin_emoeat_prompt',
    'food_analysis': 'admin_food_analysis_prompt',
    'menu_analysis': 'admin_menu_analysis_prompt',
    'validation': 'admin_validation_prompt',
    // Промптовете на новия двигател (AI пише само текстове и разчита свободния текст).
    'plan_voice': 'admin_plan_voice_prompt',
    'intake_hints': 'admin_intake_hints_prompt',
    'menu_review': 'admin_menu_review_prompt',
    'feedback_hints': 'admin_feedback_hints_prompt',
    'food_choice': 'admin_food_choice_prompt',
    'document_assessment': 'admin_document_assessment_prompt'
  };
  
  return keyMap[type] || null;
}

/**
 * Admin: Save AI prompt to KV
 */
async function handleSavePrompt(request, env) {
  try {
    const { type, prompt } = await request.json();
    
    // Type is required, but prompt can be empty (to revert to default)
    if (!type) {
      return jsonResponse({ error: 'Missing type' }, 400);
    }

    if (!env.page_content) {
      return jsonResponse({ error: 'KV storage not configured' }, 500);
    }

    const key = getPromptKVKey(type);
    if (!key) {
      return jsonResponse({ error: `Unknown prompt type: ${type}` }, 400);
    }
    
    // Save the prompt, even if empty (empty = use default)
    await env.page_content.put(key, prompt || '');
    
    // Invalidate chat prompts cache if consultation or modification prompt was updated
    if (type === 'consultation' || type === 'modification') {
      chatPromptsCache = null;
      chatPromptsCacheTime = 0;
    }
    
    // Invalidate custom prompts cache for this specific prompt key
    invalidateCustomPromptsCache(key);
    
    return jsonResponse({ success: true, message: 'Prompt saved successfully' });
  } catch (error) {
    console.error('Error saving prompt:', error);
    return jsonResponse({ error: 'Failed to save prompt: ' + error.message }, 500);
  }
}

/**

/**
 * Admin: Get default prompt for viewing in admin panel
 * Reads prompts directly from KV storage (admin_*_prompt keys)
 * These are the ACTUAL prompts used in generation
 */
async function handleGetDefaultPrompt(request, env) {
  try {
    const url = new URL(request.url);
    const type = url.searchParams.get('type');
    
    if (!type) {
      return jsonResponse({ error: 'Missing prompt type parameter' }, 400);
    }
    
    // Map prompt types to KV keys
    const promptKeyMap = {
      'analysis': 'admin_analysis_prompt',
      'strategy': 'admin_strategy_prompt',
      'meal_plan': 'admin_meal_plan_prompt',
      'meal_enrichment': 'admin_meal_enrichment_prompt',
      'summary': 'admin_summary_prompt',
      'consultation': 'admin_consultation_prompt',
      'modification': 'admin_modification_prompt',
      'correction': 'admin_correction_prompt',
      'emoeat': 'admin_emoeat_prompt',
      'food_analysis': 'admin_food_analysis_prompt',
      'menu_analysis': 'admin_menu_analysis_prompt',
      'validation': 'admin_validation_prompt',
      'plan_voice': 'admin_plan_voice_prompt',
      'intake_hints': 'admin_intake_hints_prompt',
      'menu_review': 'admin_menu_review_prompt',
      'feedback_hints': 'admin_feedback_hints_prompt',
      'food_choice': 'admin_food_choice_prompt',
      'document_assessment': 'admin_document_assessment_prompt'
    };
    
    const kvKey = promptKeyMap[type];
    if (!kvKey) {
      return jsonResponse({ 
        error: `Unknown prompt type: ${type}. Valid types: analysis, strategy, meal_plan, meal_enrichment, summary, consultation, modification, correction, emoeat, food_analysis, menu_analysis, validation` 
      }, 400);
    }
    
    // Try to read from KV storage
    let prompt = null;
    if (env.page_content) {
      try {
        prompt = await env.page_content.get(kvKey);
      } catch (error) {
        console.error(`Error reading prompt ${kvKey} from KV:`, error);
      }
    }
    
    if (!prompt) {
      // For the validation prompt, fall back to the built-in default so the
      // "Виж Текущ Промпт" button always shows something useful.
      if (type === 'validation') {
        prompt = DEFAULT_VALIDATION_PROMPT_TEMPLATE;
      } else if (type === 'plan_voice') {
        prompt = DEFAULT_PLAN_VOICE_PROMPT;
      } else {
        return jsonResponse({ 
          error: `Prompt not found in KV storage. Please upload prompts using ./KV/upload-kv-keys.sh`,
          hint: `Missing key: ${kvKey}`
        }, 404);
      }
    }
    
    // Без кеш: след запис админът трябва да види новия текст веднага.
    return jsonResponse({ success: true, prompt: prompt }, 200, { cacheControl: 'no-store' });
  } catch (error) {
    console.error('Error getting default prompt:', error);
    return jsonResponse({ error: 'Failed to get default prompt: ' + error.message }, 500);
  }
}

/**
 * Admin: Save AI model preference to KV
 */
async function handleSaveModel(request, env) {
  try {
    const { provider, modelName, thinkingBudget, temperature, topP, topK, liteModelName } = await request.json();
    
    if (!provider || !modelName) {
      return jsonResponse({ error: 'Missing provider or modelName' }, 400);
    }

    if (!['openai', 'google', 'anthropic', 'deepseek', 'mock'].includes(provider)) {
      return jsonResponse({ error: 'Invalid provider type' }, 400);
    }

    if (!env.page_content) {
      return jsonResponse({ error: 'KV storage not configured' }, 500);
    }

    const puts = [
      env.page_content.put('admin_ai_provider', provider),
      env.page_content.put('admin_ai_model_name', modelName)
    ];
    // По желание: евтиният модел за служебните задачи ('' — по подразбиране, 'off' — основният).
    if (liteModelName !== undefined) puts.push(env.page_content.put('admin_ai_model_lite', String(liteModelName || '').trim()));
    // thinkingBudget: null/undefined → clear, number → store as string
    if (thinkingBudget !== undefined && thinkingBudget !== null && thinkingBudget !== '') {
      puts.push(env.page_content.put('admin_ai_thinking_budget', String(thinkingBudget)));
    } else {
      puts.push(env.page_content.put('admin_ai_thinking_budget', ''));
    }
    // temperature: null/undefined/'' → clear, number → store
    puts.push(env.page_content.put('admin_ai_temperature',
      (temperature !== undefined && temperature !== null && temperature !== '') ? String(temperature) : ''));
    // topP: null/undefined/'' → clear, number → store
    puts.push(env.page_content.put('admin_ai_top_p',
      (topP !== undefined && topP !== null && topP !== '') ? String(topP) : ''));
    // topK: null/undefined/'' → clear, number → store
    puts.push(env.page_content.put('admin_ai_top_k',
      (topK !== undefined && topK !== null && topK !== '') ? String(topK) : ''));
    await Promise.all(puts);
    
    // Invalidate cache so next request gets fresh config
    adminConfigCache = null;
    adminConfigCacheTime = 0;
    
    return jsonResponse({ success: true, message: 'Model saved successfully' });
  } catch (error) {
    console.error('Error saving model:', error);
    return jsonResponse({ error: 'Failed to save model: ' + error.message }, 500);
  }
}

/**
 * Admin: Save chat AI model preference to KV (separate from plan generation model)
 */
async function handleSaveChatModel(request, env) {
  try {
    const { provider, modelName, thinkingBudget, temperature, topP, topK } = await request.json();

    if (!provider) {
      return jsonResponse({ error: 'Missing provider' }, 400);
    }

    if (!['openai', 'google', 'anthropic', 'deepseek', 'mock'].includes(provider)) {
      return jsonResponse({ error: 'Invalid provider type' }, 400);
    }

    if (!env.page_content) {
      return jsonResponse({ error: 'KV storage not configured' }, 500);
    }

    const puts = [
      env.page_content.put('admin_chat_ai_provider', provider),
      env.page_content.put('admin_chat_ai_model_name', modelName || '')
    ];
    if (thinkingBudget !== undefined && thinkingBudget !== null && thinkingBudget !== '') {
      puts.push(env.page_content.put('admin_chat_ai_thinking_budget', String(thinkingBudget)));
    } else {
      puts.push(env.page_content.put('admin_chat_ai_thinking_budget', ''));
    }
    puts.push(env.page_content.put('admin_chat_ai_temperature',
      (temperature !== undefined && temperature !== null && temperature !== '') ? String(temperature) : ''));
    puts.push(env.page_content.put('admin_chat_ai_top_p',
      (topP !== undefined && topP !== null && topP !== '') ? String(topP) : ''));
    puts.push(env.page_content.put('admin_chat_ai_top_k',
      (topK !== undefined && topK !== null && topK !== '') ? String(topK) : ''));
    await Promise.all(puts);

    // Invalidate cache so next request gets fresh config
    adminConfigCache = null;
    adminConfigCacheTime = 0;

    return jsonResponse({ success: true, message: 'Chat model saved successfully' });
  } catch (error) {
    console.error('Error saving chat model:', error);
    return jsonResponse({ error: 'Failed to save chat model: ' + error.message }, 500);
  }
}

/**
 * Admin: Save chat mode configuration to KV
 */
async function handleSaveChatModeConfig(request, env) {
  try {
    const { modificationModeEnabled } = await request.json();

    if (typeof modificationModeEnabled !== 'boolean') {
      return jsonResponse({ error: 'modificationModeEnabled must be boolean' }, 400);
    }

    if (!env.page_content) {
      return jsonResponse({ error: 'KV storage not configured' }, 500);
    }

    const version = Date.now();
    await Promise.all([
      env.page_content.put('admin_chat_modification_mode_enabled', modificationModeEnabled ? 'true' : 'false'),
      env.page_content.put('admin_chat_mode_version', version.toString())
    ]);

    // Invalidate chat prompts cache so mode takes effect immediately
    chatPromptsCache = null;
    chatPromptsCacheTime = 0;

    return jsonResponse({ success: true, message: 'Chat mode config saved successfully', version });
  } catch (error) {
    console.error('Error saving chat mode config:', error);
    return jsonResponse({ error: 'Failed to save chat mode config: ' + error.message }, 500);
  }
}

/**
 * Lightweight endpoint for clients to check current chat mode config.
 * Reads only 2 KV keys instead of the full get-config (15+ keys).
 */
async function handleGetChatModeConfig(request, env) {
  try {
    if (!env.page_content) {
      return jsonResponse({ error: 'KV storage not configured' }, 500);
    }

    const [modificationModeEnabled, versionData] = await Promise.all([
      env.page_content.get('admin_chat_modification_mode_enabled'),
      env.page_content.get('admin_chat_mode_version')
    ]);

    return jsonResponse({
      success: true,
      modificationModeEnabled: modificationModeEnabled === 'true',
      version: versionData ? parseInt(versionData) : 0
    }, 200, {
      cacheControl: 'public, max-age=300' // 5 min CDN cache (admin changes are infrequent)
    });
  } catch (error) {
    console.error('Error getting chat mode config:', error);
    return jsonResponse({ error: 'Failed to get chat mode config: ' + error.message }, 500);
  }
}

/**
 * Admin: Save protocol AI config (provider, model) to KV
 */
async function handleSaveProtocolConfig(request, env) {
  try {
    const { provider, modelName, thinkingBudget } = await request.json();

    if (!provider) {
      return jsonResponse({ error: 'Missing provider' }, 400);
    }

    if (!['openai', 'google', 'anthropic', 'deepseek'].includes(provider)) {
      return jsonResponse({ error: 'Invalid provider type' }, 400);
    }

    if (!env.page_content) {
      return jsonResponse({ error: 'KV storage not configured' }, 500);
    }

    const puts = [
      env.page_content.put('admin_protocol_provider', provider),
      env.page_content.put('admin_protocol_model_name', modelName || '')
    ];
    if (thinkingBudget !== undefined && thinkingBudget !== null && thinkingBudget !== '') {
      puts.push(env.page_content.put('admin_protocol_thinking_budget', String(thinkingBudget)));
    } else {
      puts.push(env.page_content.put('admin_protocol_thinking_budget', ''));
    }
    await Promise.all(puts);

    return jsonResponse({ success: true, message: 'Protocol config saved successfully' });
  } catch (error) {
    console.error('Error saving protocol config:', error);
    return jsonResponse({ error: 'Failed to save protocol config: ' + error.message }, 500);
  }
}

/**
 * Admin: Save vision AI config (provider, model) to KV
 */
async function handleSaveVisionConfig(request, env) {
  try {
    const { provider, modelName, thinkingBudget } = await request.json();

    if (!provider) {
      return jsonResponse({ error: 'Missing provider' }, 400);
    }

    if (!['openai', 'google', 'anthropic', 'deepseek'].includes(provider)) {
      return jsonResponse({ error: 'Invalid provider type' }, 400);
    }

    if (!env.page_content) {
      return jsonResponse({ error: 'KV storage not configured' }, 500);
    }

    const puts = [
      env.page_content.put('admin_vision_provider', provider),
      env.page_content.put('admin_vision_model_name', modelName || '')
    ];
    if (thinkingBudget !== undefined && thinkingBudget !== null && thinkingBudget !== '') {
      puts.push(env.page_content.put('admin_vision_thinking_budget', String(thinkingBudget)));
    } else {
      puts.push(env.page_content.put('admin_vision_thinking_budget', ''));
    }
    await Promise.all(puts);

    // Invalidate admin config cache so next vision call picks up the new settings
    adminConfigCache = null;
    adminConfigCacheTime = 0;

    return jsonResponse({ success: true, message: 'Vision config saved successfully' });
  } catch (error) {
    console.error('Error saving vision config:', error);
    return jsonResponse({ error: 'Failed to save vision config: ' + error.message }, 500);
  }
}

/**
 * Admin: Save per-step token limits to KV
 * Body: { step1: number, step2: number, step3: number, step4: number, chat: number }
 */
async function handleSaveStepTokenLimits(request, env) {
  try {
    const limits = await request.json();

    if (!env.page_content) {
      return jsonResponse({ error: 'KV storage not configured' }, 500);
    }

    // Accept only valid numeric positive values; ignore anything else
    const allowed = ['step1', 'step2', 'step3', 'step4', 'chat'];
    const clean = {};
    for (const key of allowed) {
      const v = parseInt(limits[key], 10);
      if (!isNaN(v) && v > 0) clean[key] = v;
    }

    await env.page_content.put('admin_step_token_limits', JSON.stringify(clean));

    // Invalidate admin config cache so the next callAIModel picks up new limits
    adminConfigCache = null;
    adminConfigCacheTime = 0;

    return jsonResponse({ success: true, message: 'Step token limits saved successfully', limits: clean });
  } catch (error) {
    console.error('Error saving step token limits:', error);
    return jsonResponse({ error: 'Failed to save step token limits: ' + error.message }, 500);
  }
}


async function handleGenerateProtocol(request, env) {
  try {
    const { prompt } = await request.json();

    if (!prompt) {
      return jsonResponse({ error: 'Missing prompt' }, 400);
    }

    if (!env.page_content) {
      return jsonResponse({ error: 'KV storage not configured' }, 500);
    }

    const [savedProvider, savedModelName, savedProtocolThinkingBudget] = await Promise.all([
      env.page_content.get('admin_protocol_provider'),
      env.page_content.get('admin_protocol_model_name'),
      env.page_content.get('admin_protocol_thinking_budget')
    ]);

    const toGemini = savedProvider === 'deepseek' && !deepSeekAllowed(env);   // лични данни — не към DeepSeek
    const provider = toGemini ? 'google' : savedProvider || 'openai';
    const modelName = toGemini ? '' : savedModelName || '';
    const protocolThinkingBudget = parseThinkingBudget(savedProtocolThinkingBudget);

    let response;
    if (provider === 'openai' && env.OPENAI_API_KEY) {
      response = await callOpenAI(env, prompt, modelName || 'gpt-4o-mini', 4000, false);
    } else if (provider === 'google' && env.GEMINI_API_KEY) {
      response = await callGemini(env, prompt, modelName || DEFAULT_GEMINI_PLAN_MODEL, 4000, false, protocolThinkingBudget);
    } else if (provider === 'anthropic' && env.ANTHROPIC_API_KEY) {
      response = await callClaude(env, prompt, modelName || 'claude-3-5-sonnet-20241022', 4000, false);
    } else if (provider === 'deepseek' && env.DEEPSEEK_API_KEY) {
      response = await callDeepSeek(env, prompt, modelName, 4000, false, protocolThinkingBudget);
    } else {
      return jsonResponse({ error: 'AI provider not configured or API key missing' }, 503);
    }

    return jsonResponse({ success: true, response });
  } catch (error) {
    console.error('Error generating protocol:', error);
    return jsonResponse({ error: 'Failed to generate protocol: ' + error.message }, 500);
  }
}

/**
 * Serialize the deterministic profile computed on the client into a compact
 * prompt block. Client-supplied, so every field is validated, clamped and
 * truncated before entering the prompt. Levels only — no percentages: a short
 * questionnaire cannot carry that precision and the model must not invent it.
 */
function serializeEmoeatProfile(profile) {
  if (!profile || typeof profile !== 'object') return '(няма изчислен профил)';

  const label = (value, maxLen = 60) => {
    if (typeof value !== 'string' && typeof value !== 'number') return '';
    return String(value).replace(/[\r\n]+/g, ' ').trim().slice(0, maxLen);
  };
  const count = value => {
    const num = Number(value);
    return Number.isFinite(num) ? Math.max(0, Math.min(100, Math.round(num))) : 0;
  };
  const list = value => (Array.isArray(value) ? value.slice(0, 8) : []);

  const lines = [];
  const v3 = profile.v === 3;
  const intensity = label(profile.intensity, 12);
  if (intensity) lines.push(v3
    ? `Склонност храната да поема чувствата (изведена от чертите, не от въпроси за храна): ${intensity}`
    : `Колко често храната поема чувства: ${intensity}`);

  // v3: тестът не пита за храна — портретът е от обикновените дни; контекстът нагласява тона.
  if (v3) {
    const portrait = list(profile.portrait).map(t => label(t, 40)).filter(Boolean);
    if (portrait.length) lines.push('Портрет (най-изразените черти): ' + portrait.join(', '));
    const traits = (Array.isArray(profile.traits) ? profile.traits.slice(0, 14) : [])
      .filter(t => t && t.name && t.level && t.level !== 'Слабо')
      .map(t => `${label(t.name, 40)} (${label(t.level, 12)})`);
    if (traits.length) lines.push('Черти: ' + traits.join(', '));
    const c = profile.context && typeof profile.context === 'object' ? profile.context : {};
    const ctx = [
      c.sex === 'f' ? 'жена' : c.sex === 'm' ? 'мъж' : '',
      c.age ? `възраст ${label(c.age, 8)}` : '',
      c.teen ? 'НЕПЪЛНОЛЕТЕН' : '',
      c.occupation ? `дни: ${label(c.occupation, 16)}` : '',
      c.household ? `живее: ${label(c.household, 16)}` : '',
      c.culture ? `израснал/а: ${label(c.culture, 16)}` : '',
      c.abroad ? 'живее в чужбина' : ''
    ].filter(Boolean);
    if (ctx.length) lines.push('Контекст: ' + ctx.join(', '));
    const safety = label(profile.safety, 16);
    if (safety && safety !== 'none') lines.push(`Безопасност: ${safety}`);
  }

  const archetype = profile.archetype && typeof profile.archetype === 'object' ? profile.archetype : null;
  if (archetype && archetype.name) {
    lines.push(`Профил: ${label(archetype.name, 30)} — ${label(archetype.description, 160)}`);
    const second = label(profile.secondArchetype, 30);
    if (second) lines.push(`Втори по близост: ${second}`);
  } else {
    lines.push('Профил: няма изразен модел — храната рядко поема чувствата (не измисляй проблем).');
  }

  const drivers = list(profile.drivers).map(d => label(d, 40)).filter(Boolean);
  if (drivers.length) lines.push('Какво го захранва: ' + drivers.join(', '));

  const behaviors = list(profile.behaviors).filter(b => b && b.name)
    .map(b => `${label(b.name, 40)} (${label(b.level, 12)})`);
  if (behaviors.length) lines.push('Как се проявява: ' + behaviors.join(', '));

  const patterns = list(profile.patterns)
    .map(p => label(p && typeof p === 'object' ? (p.title || '') : p, 60))
    .filter(Boolean);
  if (patterns.length) lines.push('Открити кръгове: ' + patterns.join('; '));

  const body = label(profile.bodySignals, 120);
  if (body) lines.push('Телесни сигнали: ' + body);

  const need = label(profile.realNeed, 200);
  if (need) lines.push('Истинската нужда: ' + need);

  const reliability = profile.reliability;
  const reliabilityLevel = reliability ? label(reliability.level, 20) : '';
  if (reliabilityLevel) {
    lines.push(
      `Надеждност: ${reliabilityLevel} — ${count(reliability.answered)}/${count(reliability.total)} отговора, ` +
      `${count(reliability.neutralShare)}% „не е за мен"`
    );
  }

  return lines.join('\n');
}

/**
 * Answers arrive as "situation → choice" lines keyed by question id. The
 * client already drops the figure items (they enter only via bodySignals).
 */
function serializeEmoeatAnswers(answers) {
  return Object.keys(answers)
    .filter(k => /^\d{1,3}$/.test(k))
    .sort((a, b) => Number(a) - Number(b))
    .map(k => String(answers[k] || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 400))
    .filter(Boolean)
    .slice(0, 24)
    .map(line => '- ' + line)
    .join('\n');
}

/**
 * Generate the EmoEat plan: the profile is computed on the client; the model
 * only names the cycle and writes a short, concrete week plan.
 */
async function generateEmoeatPrompt(answers, profile, env) {
  const customPrompt = await requireKvPrompt(env, 'admin_emoeat_prompt');
  const variables = {
    computedProfile: serializeEmoeatProfile(profile),
    answers: serializeEmoeatAnswers(answers) || '(без отговори)'
  };
  return replacePromptVariables(customPrompt, variables);
}

async function handleGenerateEmoeatAnalysis(request, env) {
  try {
    const data = await request.json();

    if (!data.answers || typeof data.answers !== 'object') {
      return jsonResponse({ error: 'Липсват отговори от въпросника' }, 400);
    }

    // Validate that at least some answers exist
    const answeredCount = Object.values(data.answers).filter(a => a && String(a).trim().length > 0).length;
    if (answeredCount < 4) {
      return jsonResponse({ error: 'Моля, отговори на поне 4 въпроса за пълноценен анализ' }, 400);
    }

    const prompt = await generateEmoeatPrompt(data.answers, data.profile, env);

    const EMOEAT_TOKEN_LIMIT = 5000;
    const aiResponse = await callAIModel(
      env,
      prompt,
      EMOEAT_TOKEN_LIMIT,
      'emoeat_analysis',
      null,
      { lang: data.lang },   // езикът на клиента (i18n.js го добавя в тялото) → текстът на неговия език
      null
    );

    const parsed = parseAIResponse(aiResponse);
    const actions = parsed && parsed.week && Array.isArray(parsed.week.actions) ? parsed.week.actions : [];

    if (!parsed || !parsed.headline || !actions.length) {
      console.error('handleGenerateEmoeatAnalysis: Failed to parse AI response');
      return jsonResponse({
        error: 'Анализът не можа да бъде генериран. Моля, опитай отново.',
        rawResponse: typeof aiResponse === 'string' ? aiResponse.substring(0, 200) : null
      }, 500);
    }

    return jsonResponse({ success: true, analysis: parsed });
  } catch (error) {
    console.error('Error generating emoeat analysis:', error);
    return jsonResponse({ error: 'Грешка при генериране на анализа: ' + error.message }, 500);
  }
}

/**
 * Generate personalized longevity protocol based on user wizard data
 */
async function generateLongevityPrompt(wizardData, userPrompt) {
  const defaultPrompt = `Ти си експерт по дълголетие и анти-ейджинг медицина. Базираш се на научни изследвания за mTOR, AMPK, NAD+, съртуини, автофагия, митофагия, сенолитика и хормезис.

ВХОДНИ ДАННИ ОТ ПОТРЕБИТЕЛЯ:
${userPrompt}

Допълнителни данни от въпросника:
- Възраст: ${wizardData.age || 'не е посочена'}
- Пол: ${wizardData.gender === 'male' ? 'мъж' : wizardData.gender === 'female' ? 'жена' : 'не е посочен'}
- Ниво на активност: ${wizardData.activityLevel || 'не е посочено'}
- Симптоми: ${(wizardData.symptoms || []).join(', ') || 'няма'}
- Текущо гладуване: ${wizardData.fasting || 'не практикува'}
- Студови процедури: ${wizardData.coldExposure || 'не практикува'}
- Силови тренировки: ${wizardData.strengthTraining || 'не тренира'}
- Сън: ${wizardData.sleepHours || 7} часа
- Цели: ${(wizardData.goals || []).join(', ') || 'общо дълголетие'}
- Готовност за промени: ${wizardData.commitment || 5}/10
- Бюджет за добавки: ${wizardData.budget || 'среден'}

ИНСТРУКЦИИ:
1. Създай персонализиран протокол за дълголетие базиран на горните данни.
2. Фокусирай се върху 6-те основни функции: Енергия (AMPK), Почистване (Автофагия), Защита (NRF2), Код (ДНК репарация), Структура (Кости/Мускули), Детокс (Сенолиза).
3. Препоръчай конкретни поведенчески промени, добавки и маркери за проследяване.

ОТГОВОРИ В СЛЕДНИЯ JSON ФОРМАТ (САМО JSON, БЕЗ ДРУГИ ТЕКСТ):
{
  "lifestyle": [
    {
      "icon": "fas fa-clock",
      "title": "Кратко заглавие",
      "description": "Детайлно описание на препоръката"
    }
  ],
  "supplements": [
    {
      "name": "Име на добавката",
      "dose": "Доза и честота",
      "reason": "Защо е нужна",
      "priority": "Висок/Среден/Нисък"
    }
  ],
  "markers": [
    {
      "name": "Име на маркера",
      "target": "Целева стойност",
      "frequency": "Колко често да се измерва"
    }
  ],
  "timeline": "HTML текст с времева линия за въвеждане на промените"
}`;

  return defaultPrompt;
}

async function handleGenerateLongevityProtocol(request, env) {
  try {
    const data = await request.json();
    const wizardData = data.wizardData || {};
    const userPrompt = data.prompt || '';

    if (!userPrompt && !wizardData.age) {
      return jsonResponse({ error: 'Липсват данни от въпросника' }, 400);
    }

    const prompt = await generateLongevityPrompt(wizardData, userPrompt);
    const LONGEVITY_TOKEN_LIMIT = 4000;

    // Get AI provider settings (reuse protocol settings)
    const [savedProvider, savedModelName, savedProtocolThinkingBudget] = await Promise.all([
      env.page_content?.get('admin_protocol_provider'),
      env.page_content?.get('admin_protocol_model_name'),
      env.page_content?.get('admin_protocol_thinking_budget')
    ]);

    const toGemini = savedProvider === 'deepseek' && !deepSeekAllowed(env);   // лични данни — не към DeepSeek
    const provider = toGemini ? 'google' : savedProvider || 'openai';
    const modelName = toGemini ? '' : savedModelName || '';
    const protocolThinkingBudget = parseThinkingBudget(savedProtocolThinkingBudget);

    let aiResponse;
    if (provider === 'openai' && env.OPENAI_API_KEY) {
      aiResponse = await callOpenAI(env, prompt, modelName || 'gpt-4o-mini', LONGEVITY_TOKEN_LIMIT, true);
    } else if (provider === 'google' && env.GEMINI_API_KEY) {
      aiResponse = await callGemini(env, prompt, modelName || DEFAULT_GEMINI_PLAN_MODEL, LONGEVITY_TOKEN_LIMIT, true, protocolThinkingBudget);
    } else if (provider === 'anthropic' && env.ANTHROPIC_API_KEY) {
      aiResponse = await callClaude(env, prompt, modelName || 'claude-3-5-sonnet-20241022', LONGEVITY_TOKEN_LIMIT, true);
    } else if (provider === 'deepseek' && env.DEEPSEEK_API_KEY) {
      aiResponse = await callDeepSeek(env, prompt, modelName, LONGEVITY_TOKEN_LIMIT, true, protocolThinkingBudget);
    } else {
      return jsonResponse({ error: 'AI provider not configured' }, 503);
    }

    // Parse AI response
    const parsed = parseAIResponse(aiResponse);
    
    if (parsed && (parsed.lifestyle || parsed.supplements)) {
      return jsonResponse({ success: true, protocol: parsed });
    } else {
      // Return raw response if parsing fails
      return jsonResponse({ 
        success: false, 
        error: 'Отговорът не може да бъде обработен',
        rawResponse: aiResponse 
      }, 200);
    }

  } catch (error) {
    console.error('Error generating longevity protocol:', error);
    return jsonResponse({ error: 'Грешка при генериране на протокола: ' + error.message }, 500);
  }
}

/**
 * Admin: Get admin configuration from KV
 */
async function handleGetConfig(request, env) {
  try {
    if (!env.page_content) {
      return jsonResponse({ error: 'KV storage not configured' }, 500);
    }

    // Use Promise.all to fetch all config values in parallel (reduces sequential KV reads)
    const [
      provider,
      modelName,
      chatPrompt,
      consultationPrompt, 
      modificationPrompt,
      analysisPrompt,
      strategyPrompt,
      mealPlanPrompt,
      mealEnrichmentPrompt,
      summaryPrompt,
      correctionPrompt,
      protocolProvider,
      protocolModelName,
      emoeatPrompt,
      foodAnalysisPrompt,
      menuAnalysisPrompt,
      modificationModeEnabled,
      visionProvider,
      visionModelName,
      aiThinkingBudget,
      visionThinkingBudget,
      protocolThinkingBudget,
      stepTokenLimits,
      aiTemperature,
      aiTopP,
      aiTopK,
      chatAiProvider,
      chatAiModelName,
      chatAiThinkingBudget,
      chatAiTemperature,
      chatAiTopP,
      chatAiTopK,
      validationPrompt
    ] = await Promise.all([
      env.page_content.get('admin_ai_provider'),
      env.page_content.get('admin_ai_model_name'),
      env.page_content.get('admin_chat_prompt'),
      env.page_content.get('admin_consultation_prompt'),
      env.page_content.get('admin_modification_prompt'),
      env.page_content.get('admin_analysis_prompt'),
      env.page_content.get('admin_strategy_prompt'),
      env.page_content.get('admin_meal_plan_prompt'),
      env.page_content.get('admin_meal_enrichment_prompt'),
      env.page_content.get('admin_summary_prompt'),
      env.page_content.get('admin_correction_prompt'),
      env.page_content.get('admin_protocol_provider'),
      env.page_content.get('admin_protocol_model_name'),
      env.page_content.get('admin_emoeat_prompt'),
      env.page_content.get('admin_food_analysis_prompt'),
      env.page_content.get('admin_menu_analysis_prompt'),
      env.page_content.get('admin_chat_modification_mode_enabled'),
      env.page_content.get('admin_vision_provider'),
      env.page_content.get('admin_vision_model_name'),
      env.page_content.get('admin_ai_thinking_budget'),
      env.page_content.get('admin_vision_thinking_budget'),
      env.page_content.get('admin_protocol_thinking_budget'),
      env.page_content.get('admin_step_token_limits'),
      env.page_content.get('admin_ai_temperature'),
      env.page_content.get('admin_ai_top_p'),
      env.page_content.get('admin_ai_top_k'),
      env.page_content.get('admin_chat_ai_provider'),
      env.page_content.get('admin_chat_ai_model_name'),
      env.page_content.get('admin_chat_ai_thinking_budget'),
      env.page_content.get('admin_chat_ai_temperature'),
      env.page_content.get('admin_chat_ai_top_p'),
      env.page_content.get('admin_chat_ai_top_k'),
      env.page_content.get('admin_validation_prompt')
    ]);
    
    const parsedModificationModeEnabled = modificationModeEnabled === 'true';
    let parsedStepTokenLimits = {};
    if (stepTokenLimits) { try { parsedStepTokenLimits = JSON.parse(stepTokenLimits); } catch (_) {} }

    return jsonResponse({ 
      success: true, 
      provider: provider || 'openai',
      modelName: modelName || 'gpt-4o-mini',
      planPrompt: null,
      chatPrompt,
      consultationPrompt,
      modificationPrompt,
      analysisPrompt,
      strategyPrompt,
      mealPlanPrompt,
      mealEnrichmentPrompt,
      summaryPrompt,
      correctionPrompt,
      protocolProvider: protocolProvider || null,
      protocolModelName: protocolModelName || null,
      emoeatPrompt,
      foodAnalysisPrompt,
      menuAnalysisPrompt,
      validationPrompt,
      modificationModeEnabled: parsedModificationModeEnabled,
      visionProvider: visionProvider || null,
      visionModelName: visionModelName || null,
      aiThinkingBudget: aiThinkingBudget || '',
      visionThinkingBudget: visionThinkingBudget || '',
      protocolThinkingBudget: protocolThinkingBudget || '',
      stepTokenLimits: parsedStepTokenLimits,
      aiTemperature: aiTemperature || '',
      aiTopP: aiTopP || '',
      aiTopK: aiTopK || '',
      chatAiProvider: chatAiProvider || null,
      chatAiModelName: chatAiModelName || null,
      chatAiThinkingBudget: chatAiThinkingBudget || '',
      chatAiTemperature: chatAiTemperature || '',
      chatAiTopP: chatAiTopP || '',
      chatAiTopK: chatAiTopK || ''
    }, 200, {
      cacheControl: 'public, max-age=300' // Cache for 5 minutes - config changes infrequently
    });
  } catch (error) {
    console.error('Error getting config:', error);
    return jsonResponse({ error: 'Failed to get config: ' + error.message }, 500);
  }
}

/**
 * Admin: Get validation config (thresholds + contradiction rules)
 */
async function handleGetValidationConfig(request, env) {
  try {
    const config = await getValidationConfig(env);
    return jsonResponse({ success: true, config }, 200, {
      cacheControl: 'public, max-age=300' // Cache for 5 minutes - validation config changes infrequently
    });
  } catch (error) {
    console.error('Error getting validation config:', error);
    return jsonResponse({ error: 'Failed to get validation config: ' + error.message }, 500);
  }
}

/**
 * Admin: Save validation config (thresholds + contradiction rules) to KV
 */
async function handleSaveValidationConfig(request, env) {
  try {
    if (!env.page_content) {
      return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    }
    const { config } = await request.json();
    if (!config || typeof config !== 'object') {
      return jsonResponse({ error: 'Missing or invalid config object' }, 400);
    }

    // Basic sanity checks on numeric threshold fields
    const dv = config.dataValidation;
    if (dv) {
      const numFields = ['minAge','maxAge','minWeightKg','maxWeightKg','minHeightCm','maxHeightCm','minBmi','maxBmi','maxWeightLossKg','maxWeightLossPercent'];
      for (const f of numFields) {
        if (dv[f] !== undefined && (typeof dv[f] !== 'number' || isNaN(dv[f]))) {
          return jsonResponse({ error: `Invalid value for dataValidation.${f}` }, 400);
        }
      }
    }

    await env.page_content.put('admin_validation_config', JSON.stringify(config));

    // Invalidate cache
    validationConfigCache = null;
    validationConfigCacheTime = 0;

    return jsonResponse({ success: true, message: 'Validation config saved successfully' });
  } catch (error) {
    console.error('Error saving validation config:', error);
    return jsonResponse({ error: 'Failed to save validation config: ' + error.message }, 500);
  }
}


/**
 * Get AI communication logs
 * Retrieves AI logs from Cache API (free, no KV quota impact)
 * 
 * @param {Request} request - HTTP request with optional query params (limit, offset)
 * @param {Object} env - Environment bindings
 * @returns {Promise<Response>} JSON response with:
 *   - logs: Array of log entries (request + response pairs)
 *   - total: Total number of logs
 *   - limit: Number of logs per page
 *   - offset: Starting position for pagination
 *   - sessionCount: Number of sessions
 *   - storageType: 'cache' (indicates logs are from Cache API, not KV)
 */
async function handleGetAILogs(request, env) {
  try {
    const url = new URL(request.url);
    const limit = parseInt(url.searchParams.get('limit') || '50');
    const offset = parseInt(url.searchParams.get('offset') || '0');
    
    const combinedIndex = await kvGetJSON(env, AI_LOG_COMBINED_INDEX_KEY) || await cacheGet(AI_LOG_COMBINED_INDEX_KEY);
    
    if (combinedIndex && combinedIndex.sessions && combinedIndex.sessions.length > 0) {
      // Session-based format (current)
      const sessionIds = combinedIndex.sessions;
      
      // Get all log IDs from ALL sessions (not just the latest one)
      const allLogIds = [];
      for (const sessionId of sessionIds) {
        const sessionLogsData = combinedIndex.logs && combinedIndex.logs[sessionId];
        if (sessionLogsData) {
          allLogIds.push(...sessionLogsData);
        }
      }
      
      if (allLogIds.length === 0) {
        return jsonResponse({ success: true, logs: [], total: 0 });
      }
      
      const total = allLogIds.length;
      
      // Apply pagination
      const paginatedIds = allLogIds.slice(offset, offset + limit);
      
      const primaryLogs = await Promise.all(
        paginatedIds.map(logId => kvGetJSON(env, `ai_communication_log:${logId}`).then(log => log || cacheGet(`ai_communication_log:${logId}`)))
      );
      
      // Combine request and response logs (backward compatible with both formats)
      const logs = [];
      for (let i = 0; i < paginatedIds.length; i++) {
        const primaryLog = primaryLogs[i];
        
        if (primaryLog) {
          if (primaryLog.type === 'combined') {
            // New format: the primary entry already contains both request and response fields.
            // Expose a nested `response` object so the admin panel sees the same shape as before.
            logs.push({
              ...primaryLog,
              response: {
                id: primaryLog.id,
                timestamp: primaryLog.responseTimestamp || primaryLog.timestamp,
                stepName: primaryLog.stepName,
                type: 'response',
                response: primaryLog.response,
                responseLength: primaryLog.responseLength,
                estimatedOutputTokens: primaryLog.estimatedOutputTokens,
                duration: primaryLog.duration,
                success: primaryLog.success,
                error: primaryLog.error,
                hasError: primaryLog.hasError
              }
            });
          } else {
            const legacyResponseLog = await cacheGet(`ai_communication_log:${paginatedIds[i]}_response`);
            logs.push({
              ...primaryLog,
              response: legacyResponseLog
            });
          }
        }
      }
      
      return jsonResponse({ 
        success: true, 
        logs: logs,
        total: total,
        limit: limit,
        offset: offset,
        sessionCount: sessionIds.length,
        storageType: 'kv+cache'
      }, 200, {
        cacheControl: 'public, max-age=60' // Cache for 1 minute - logs are frequently updated
      });
    } else {
      // No logs found
      return jsonResponse({ 
        success: true, 
        logs: [], 
        total: 0,
        storageType: 'kv+cache'
      });
    }
  } catch (error) {
    console.error('[Cache API] Error fetching AI logs:', error);
    return jsonResponse({ error: 'Failed to fetch AI logs', details: error.message }, 500);
  }
}

/**
 * Cleanup AI logs - delete all previous logs and keep only the most recent one
 * NOTE: Cache API logs automatically expire after 24 hours, so this is optional
 */
async function handleCleanupAILogs(request, env) {
  try {
    let combinedIndex = await kvGetJSON(env, AI_LOG_COMBINED_INDEX_KEY) || await cacheGet(AI_LOG_COMBINED_INDEX_KEY);
    
    if (!combinedIndex || !combinedIndex.sessions || combinedIndex.sessions.length === 0) {
      return jsonResponse({ 
        success: true, 
        message: 'No logs to cleanup', 
        deletedCount: 0,
        storageType: 'kv+cache'
      });
    }
    
    // Get all log IDs from all sessions
    const allLogIds = [];
    for (const sessionId of combinedIndex.sessions) {
      const sessionLogsData = combinedIndex.logs && combinedIndex.logs[sessionId];
      if (sessionLogsData) {
        allLogIds.push(...sessionLogsData);
      }
    }
    
    if (allLogIds.length === 0) {
      return jsonResponse({ 
        success: true, 
        message: 'No logs to cleanup', 
        deletedCount: 0,
        storageType: 'kv+cache'
      });
    }
    
    // Delete all log entries from Cache API
    const deletePromises = [];
    for (const logId of allLogIds) {
      deletePromises.push(
        cacheDelete(`ai_communication_log:${logId}`),
        cacheDelete(`ai_communication_log:${logId}_response`)
      );
    }
    
    // Delete the combined index
    deletePromises.push(cacheDelete(AI_LOG_COMBINED_INDEX_KEY));
    if (env?.page_content) deletePromises.push(env.page_content.delete(AI_LOG_COMBINED_INDEX_KEY));

    for (const logId of allLogIds) {
      if (env?.page_content) deletePromises.push(env.page_content.delete(`ai_communication_log:${logId}`));
    }
    
    await Promise.all(deletePromises);
    
    console.log(`[Cache API] Cleaned up ${allLogIds.length} log entries from ${combinedIndex.sessions.length} sessions`);
    
    return jsonResponse({ 
      success: true, 
      message: `Successfully cleaned up ${allLogIds.length} log entries from ${combinedIndex.sessions.length} sessions`,
      deletedCount: allLogIds.length,
      sessionCount: combinedIndex.sessions.length,
      storageType: 'kv+cache'
    }, 200);
  } catch (error) {
    console.error('[Cache API] Error cleaning up AI logs:', error);
    return jsonResponse({ error: 'Failed to cleanup AI logs: ' + error.message }, 500);
  }
}

/**
 * Export AI communication logs to a text file
 * Returns all steps with sent data, prompts, and AI responses
 */
async function handleExportAILogs(request, env) {
  try {
    let combinedIndex = await kvGetJSON(env, AI_LOG_COMBINED_INDEX_KEY) || await cacheGet(AI_LOG_COMBINED_INDEX_KEY);
    
    if (!combinedIndex || !combinedIndex.sessions || combinedIndex.sessions.length === 0) {
      return new Response('Няма налични логове за експорт.', {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': 'attachment; filename="ai_communication_logs.txt"',
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type'
        }
      });
    }
    
    // Export only the last (most recent) plan - sessions[0] is most recent
    const lastSessionId = combinedIndex.sessions[0];
    
    const allLogIds = (combinedIndex.logs && combinedIndex.logs[lastSessionId]) || [];
    
    if (allLogIds.length === 0) {
      return new Response('Няма налични логове за експорт.', {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': 'attachment; filename="ai_communication_logs.txt"',
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type'
        }
      });
    }
    
    const requestLogs = await Promise.all(
      allLogIds.map(logId => kvGetJSON(env, `ai_communication_log:${logId}`).then(log => log || cacheGet(`ai_communication_log:${logId}`)))
    );
    
    // Build text content
    let textContent = '='.repeat(80) + '\n';
    textContent += 'AI КОМУНИКАЦИОННИ ЛОГОВЕ - ПОСЛЕДЕН ПЛАН\n';
    textContent += '(Съхранени в KV + Cache API за глобален достъп от админ панела)\n';
    textContent += '='.repeat(80) + '\n\n';
    textContent += `Дата на експорт: ${new Date().toISOString()}\n`;
    textContent += `Сесия: ${lastSessionId}\n`;
    textContent += `Общо стъпки: ${allLogIds.length}\n`;
    textContent += '\n';
    
    for (let i = 0; i < allLogIds.length; i++) {
      const requestLog = requestLogs[i];
      const responseLog = requestLog?.type === 'combined' ? {
        timestamp: requestLog.responseTimestamp || requestLog.timestamp,
        success: requestLog.success,
        duration: requestLog.duration,
        responseLength: requestLog.responseLength,
        estimatedOutputTokens: requestLog.estimatedOutputTokens,
        error: requestLog.error,
        response: requestLog.response
      } : await cacheGet(`ai_communication_log:${allLogIds[i]}_response`);
      
      if (requestLog) {
        textContent += '='.repeat(80) + '\n';
        textContent += `СТЪПКА ${i + 1}: ${requestLog.stepName}\n`;
        textContent += `ID на сесия: ${requestLog.sessionId || 'N/A'}\n`;
        textContent += '='.repeat(80) + '\n\n';
        
        // Request information
        textContent += '--- ИЗПРАТЕНИ ДАННИ ---\n';
        textContent += `Времева марка: ${requestLog.timestamp}\n`;
        textContent += `Провайдър: ${requestLog.provider}\n`;
        textContent += `Модел: ${requestLog.modelName}\n`;
        textContent += `Дължина на промпт: ${requestLog.promptLength} символа\n`;
        textContent += `Приблизителни входни токени: ${requestLog.estimatedInputTokens}\n`;
        textContent += `Максимални изходни токени: ${requestLog.maxOutputTokens || 'N/A'}\n\n`;
        
        // User data (client data)
        if (requestLog.userData) {
          textContent += '--- КЛИЕНТСКИ ДАННИ ---\n';
          textContent += JSON.stringify(requestLog.userData, null, 2);
          textContent += '\n\n';
        }
        
        // Calculated data (backend calculations)
        if (requestLog.calculatedData) {
          textContent += '--- БЕКЕНД КАЛКУЛАЦИИ ---\n';
          textContent += JSON.stringify(requestLog.calculatedData, null, 2);
          textContent += '\n\n';
        }
        
        textContent += '--- ПРОМПТ ---\n';
        textContent += requestLog.prompt || '(Няма съхранен промпт)';
        textContent += '\n\n';
        
        // Response information
        if (responseLog) {
          textContent += '--- ПОЛУЧЕН ОТГОВОР ---\n';
          textContent += `Времева марка: ${responseLog.timestamp}\n`;
          textContent += `Успех: ${responseLog.success ? 'Да' : 'Не'}\n`;
          textContent += `Време за отговор: ${responseLog.duration} ms\n`;
          textContent += `Дължина на отговор: ${responseLog.responseLength} символа\n`;
          textContent += `Приблизителни изходни токени: ${responseLog.estimatedOutputTokens}\n`;
          
          if (responseLog.error) {
            textContent += `Грешка: ${responseLog.error}\n`;
          }
          
          textContent += '\n--- AI ОТГОВОР ---\n';
          textContent += responseLog.response || '(Няма съхранен отговор)';
          textContent += '\n\n';
        } else {
          textContent += '--- ПОЛУЧЕН ОТГОВОР ---\n';
          textContent += '(Няма получен отговор)\n\n';
        }
      }
    }
    
    textContent += '='.repeat(80) + '\n';
    textContent += 'КРАЙ НА ЕКСПОРТА\n';
    textContent += '='.repeat(80) + '\n';
    
    return new Response(textContent, {
      status: 200,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': `attachment; filename="ai_communication_logs_${new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').substring(0, 19)}.txt"`,
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type'
      }
    });
  } catch (error) {
    console.error('[Cache API] Error exporting AI logs:', error);
    return jsonResponse({ error: 'Failed to export AI logs: ' + error.message }, 500);
  }
}

/**
 * Blacklist Management: Get blacklist from KV storage.
 * Returns array of {item, mode, substitute?} objects.
 */
async function handleGetBlacklist(request, env) {
  try {
    if (!env.page_content) {
      console.error('KV namespace not configured');
      return jsonResponse({ success: true, blacklist: DEFAULT_FOOD_BLACKLIST });
    }
    
    const blacklistData = await env.page_content.get('food_blacklist');
    let blacklist = blacklistData ? JSON.parse(blacklistData) : DEFAULT_FOOD_BLACKLIST;
    // Normalize old string[] format to object[] for the admin panel
    blacklist = blacklist.map(normalizeBlacklistEntry);
    
    return jsonResponse({ success: true, blacklist: blacklist }, 200, {
      cacheControl: 'public, max-age=300'
    });
  } catch (error) {
    console.error('Error getting blacklist:', error);
    return jsonResponse({ error: `Failed to get blacklist: ${error.message}` }, 500);
  }
}

/**
 * Blacklist Management: Add item to blacklist.
 * Accepts {item, mode: 'ban'|'substitute', substitute?}.
 */
async function handleAddToBlacklist(request, env) {
  if (!checkAdminSecret(request, env)) {
    return jsonResponse({ error: 'Неоторизиран достъп' }, 401);
  }
  try {
    const data = await request.json();
    const item = data.item?.trim()?.toLowerCase();
    const mode = data.mode === 'substitute' ? 'substitute' : 'ban';
    const substitute = mode === 'substitute' ? (data.substitute?.trim() || '') : undefined;
    
    if (!item) {
      return jsonResponse({ error: 'Item is required' }, 400);
    }
    if (mode === 'substitute' && !substitute) {
      return jsonResponse({ error: 'Substitute is required when mode is substitute' }, 400);
    }
    
    if (!env.page_content) {
      return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    }
    
    // Get current blacklist and normalize to object format
    const blacklistData = await env.page_content.get('food_blacklist');
    let blacklist = blacklistData ? JSON.parse(blacklistData) : DEFAULT_FOOD_BLACKLIST;
    blacklist = blacklist.map(normalizeBlacklistEntry);
    
    // Replace existing entry or add new one
    const existing = blacklist.findIndex(e => e.item === item);
    const entry = mode === 'substitute' ? { item, mode, substitute } : { item, mode };
    if (existing >= 0) {
      blacklist[existing] = entry;
    } else {
      blacklist.push(entry);
    }
    await env.page_content.put('food_blacklist', JSON.stringify(blacklist));
    invalidateFoodListsCache();
    
    return jsonResponse({ success: true, blacklist: blacklist });
  } catch (error) {
    console.error('Error adding to blacklist:', error);
    return jsonResponse({ error: `Failed to add to blacklist: ${error.message}` }, 500);
  }
}

/**
 * Blacklist Management: Remove item from blacklist.
 * Matches by item name (works for both old string[] and new object[] format).
 */
async function handleRemoveFromBlacklist(request, env) {
  if (!checkAdminSecret(request, env)) {
    return jsonResponse({ error: 'Неоторизиран достъп' }, 401);
  }
  try {
    const data = await request.json();
    const item = data.item?.trim()?.toLowerCase();
    
    if (!item) {
      return jsonResponse({ error: 'Item is required' }, 400);
    }
    
    if (!env.page_content) {
      return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    }
    
    // Get current blacklist and normalize to object format
    const blacklistData = await env.page_content.get('food_blacklist');
    let blacklist = blacklistData ? JSON.parse(blacklistData) : [];
    blacklist = blacklist.map(normalizeBlacklistEntry);
    
    // Remove by item name
    blacklist = blacklist.filter(e => e.item !== item);
    await env.page_content.put('food_blacklist', JSON.stringify(blacklist));
    
    // Invalidate food lists cache
    invalidateFoodListsCache();
    
    return jsonResponse({ success: true, blacklist: blacklist });
  } catch (error) {
    console.error('Error removing from blacklist:', error);
    return jsonResponse({ error: `Failed to remove from blacklist: ${error.message}` }, 500);
  }
}

/**
 * Blacklist Management: Bulk-replace the entire blacklist in one call.
 * Accepts { items: string[] } — all items are stored with mode='ban'.
 * Passing an empty array clears the blacklist completely.
 */
/**
 * Сравнение в постоянно време — не издава дължина/префикс на тайната.
 */
function timingSafeEqualStr(a, b) {
  const aBytes = new TextEncoder().encode(a);
  const bBytes = new TextEncoder().encode(b);
  // Дължината сама по себе си не е тайна, но сравнението не спира на първа разлика.
  let diff = aBytes.length ^ bBytes.length;
  const max = Math.max(aBytes.length, bBytes.length);
  for (let i = 0; i < max; i++) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  }
  return diff === 0;
}

/**
 * Проверка на admin тайната.
 *
 * ВАЖНО: fail-closed. Ако ADMIN_SECRET липсва в средата, достъпът се отказва.
 * (Преди тук стоеше `if (!secret) return true;`, което правеше всички admin
 * endpoint-и публични при незададена тайна.)
 */
function checkAdminSecret(request, env) {
  const secret = env.ADMIN_SECRET;
  if (!secret) return false;
  return timingSafeEqualStr(request.headers.get('X-Admin-Secret') || '', secret);
}

/**
 * Централен guard за /api/admin/* — deny by default.
 * Връща Response при отказ, или null когато заявката е оторизирана.
 */
function requireAdminAuth(request, env) {
  if (!env.ADMIN_SECRET) {
    console.error('[auth] ADMIN_SECRET не е конфигуриран — admin API е заключен');
    return jsonResponse({ error: 'Admin API не е конфигуриран' }, 503);
  }
  if (!checkAdminSecret(request, env)) {
    return jsonResponse({ error: 'Неоторизиран достъп' }, 401);
  }
  return null;
}

/**
 * Редакции на текста от лендингите (wording-editor.js): собственикът редактира на място и записва;
 * тук само се пазят (KV wording:<време>:<id>) — Claude ги чете оттам (.github/workflows/wording-pull.yml),
 * прилага ги в кода и във всички езици. Достъп: само с X-Admin-Secret (централният guard за /api/admin/*).
 */
async function handleWordingSave(request, env) {
  if (!env.page_content) return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
  let body;
  try { body = await request.json(); } catch { return jsonResponse({ error: 'bad_json' }, 400); }
  const s = (v, n) => String(v == null ? '' : v).slice(0, n);
  const edits = (Array.isArray(body?.edits) ? body.edits : []).slice(0, 300)
    .map((e) => ({ old: s(e?.old, 4000), new: s(e?.new, 4000), where: s(e?.where, 300) }))
    .filter((e) => e.old !== e.new);
  const note = s(body?.note, 8000);
  const id = `${Date.now()}:${crypto.randomUUID().slice(0, 8)}`;
  // Снимките по места (data-slot): ред, кадър (x, y, z), ефект, интервал, рамка, ширина.
  // Качената снимка (data URL, смалена на устройството) — в отделен ключ wording-img:<id>:<n>.
  const num = (v, lo, hi) => { const x = Number(v); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : null; };
  const slots = [];
  let n = 0;
  for (const sl of (Array.isArray(body?.slots) ? body.slots : []).slice(0, 12)) {
    const items = [];
    for (const it of (Array.isArray(sl?.items) ? sl.items : []).slice(0, 12)) {
      const item = { x: num(it?.x, 0, 100) ?? 50, y: num(it?.y, 0, 100) ?? 50, z: num(it?.z, 1, 4) ?? 1,
        alt: s(it?.alt, 400), name: s(it?.name, 120), only: ['mobile', 'desktop', 'light', 'dark'].includes(it?.only) ? it.only : '' };
      const data = typeof it?.data === 'string' && /^data:image\/(webp|jpeg|png);base64,/.test(it.data) && it.data.length < 12e6 ? it.data : '';
      if (data) {
        item.key = `wording-img:${id}:${n++}`;
        item.type = data.slice(5, data.indexOf(';'));
        await env.page_content.put(item.key, data);
      } else {
        item.src = s(it?.src, 1000);
        if (!item.src) continue;
      }
      items.push(item);
    }
    slots.push({ slot: s(sl?.slot, 60), where: s(sl?.where, 300), fx: s(sl?.fx, 20), every: s(sl?.every, 4),
      ratio: s(sl?.ratio, 10), width: s(sl?.width, 4), items });
  }
  if (!edits.length && !note.trim() && !slots.length) return jsonResponse({ error: 'Няма редакции' }, 400);
  const rec = { id, at: new Date().toISOString(), site: s(body?.site, 60), page: s(body?.page, 120), url: s(body?.url, 500),
    lang: s(body?.lang, 8), edits, slots, note, status: 'new' };
  await env.page_content.put(`wording:${id}`, JSON.stringify(rec));
  // Автоматично прилагане веднага (workflow wording-apply.yml); без ключ/при грешка — резервата на 20 мин.
  // Опитва и двата ключа; резултатът се пази в KV (wording-dispatch:last), за да се вижда защо не тръгва.
  let auto = false;
  const repo = /irismap|airis/i.test(rec.site + rec.page) ? 'Radilovk/airis1.0' : 'Radilovk/aidiet';
  const tried = [];
  for (const [name, token] of [['GITHUB_TOKEN', env.GITHUB_TOKEN], ['GITHUB_TOKEN1', env.GITHUB_TOKEN1]]) {
    if (!token || auto) continue;
    try {
      const r = await fetch(`https://api.github.com/repos/${repo}/dispatches`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'nutriin-worker', 'Content-Type': 'application/json' },
        body: JSON.stringify({ event_type: 'wording-saved', client_payload: { id } }),
        signal: AbortSignal.timeout(6000)
      });
      auto = r.status === 204;
      tried.push({ name, status: r.status, body: auto ? '' : (await r.text()).slice(0, 200) });
    } catch (e) { tried.push({ name, error: String(e.message).slice(0, 200) }); }
  }
  try { await env.page_content.put('wording-dispatch:last', JSON.stringify({ at: new Date().toISOString(), repo, auto, tried })); } catch { /* не пречи на записа */ }
  return jsonResponse({ ok: true, id, count: edits.length, slots: slots.length, images: n, auto });
}

async function handleWordingList(request, env) {
  if (!env.page_content) return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
  const list = await env.page_content.list({ prefix: 'wording:', limit: 200 });
  const items = (await Promise.all(list.keys.map((k) => env.page_content.get(k.name).catch(() => null))))
    .filter(Boolean).map((v) => { try { return JSON.parse(v); } catch { return null; } }).filter(Boolean);
  return jsonResponse({ ok: true, items });
}

async function handleSetBlacklist(request, env) {
  if (!checkAdminSecret(request, env)) {
    return jsonResponse({ error: 'Неоторизиран достъп' }, 401);
  }
  try {
    if (!env.page_content) {
      return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    }
    const data = await request.json();
    const items = (data.items || [])
      .map(i => (typeof i === 'string' ? i.trim().toLowerCase() : ''))
      .filter(Boolean);
    const blacklist = items.map(item => ({ item, mode: 'ban' }));
    await env.page_content.put('food_blacklist', JSON.stringify(blacklist));
    invalidateFoodListsCache();
    return jsonResponse({ success: true, blacklist });
  } catch (error) {
    console.error('Error setting blacklist:', error);
    return jsonResponse({ error: `Failed to set blacklist: ${error.message}` }, 500);
  }
}

/**
 * Whitelist Management: Get whitelist from KV storage
 */
async function handleGetWhitelist(request, env) {
  try {
    if (!env.page_content) {
      console.error('KV namespace not configured');
      // Return default whitelist if KV not available
      return jsonResponse({ success: true, whitelist: DEFAULT_FOOD_WHITELIST });
    }
    
    const whitelistData = await env.page_content.get('food_whitelist');
    const whitelist = whitelistData ? JSON.parse(whitelistData) : DEFAULT_FOOD_WHITELIST;
    
    return jsonResponse({ success: true, whitelist: whitelist }, 200, {
      cacheControl: 'public, max-age=300' // Cache for 5 minutes - whitelist changes infrequently
    });
  } catch (error) {
    console.error('Error getting whitelist:', error);
    return jsonResponse({ error: `Failed to get whitelist: ${error.message}` }, 500);
  }
}

/**
 * Whitelist Management: Add item to whitelist
 */
async function handleAddToWhitelist(request, env) {
  try {
    const data = await request.json();
    const item = data.item?.trim()?.toLowerCase();
    
    if (!item) {
      return jsonResponse({ error: 'Item is required' }, 400);
    }
    
    if (!env.page_content) {
      return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    }
    
    // Get current whitelist
    const whitelistData = await env.page_content.get('food_whitelist');
    let whitelist = whitelistData ? JSON.parse(whitelistData) : DEFAULT_FOOD_WHITELIST;
    
    // Add item if not already in list
    if (!whitelist.includes(item)) {
      whitelist.push(item);
      await env.page_content.put('food_whitelist', JSON.stringify(whitelist));
      
      // Invalidate food lists cache
      invalidateFoodListsCache();
    }
    
    return jsonResponse({ success: true, whitelist: whitelist });
  } catch (error) {
    console.error('Error adding to whitelist:', error);
    return jsonResponse({ error: `Failed to add to whitelist: ${error.message}` }, 500);
  }
}

/**
 * Whitelist Management: Remove item from whitelist
 */
async function handleRemoveFromWhitelist(request, env) {
  try {
    const data = await request.json();
    const item = data.item?.trim()?.toLowerCase();
    
    if (!item) {
      return jsonResponse({ error: 'Item is required' }, 400);
    }
    
    if (!env.page_content) {
      return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    }
    
    // Get current whitelist
    const whitelistData = await env.page_content.get('food_whitelist');
    let whitelist = whitelistData ? JSON.parse(whitelistData) : DEFAULT_FOOD_WHITELIST;
    
    // Remove item
    whitelist = whitelist.filter(i => i !== item);
    await env.page_content.put('food_whitelist', JSON.stringify(whitelist));
    
    // Invalidate food lists cache
    invalidateFoodListsCache();
    
    return jsonResponse({ success: true, whitelist: whitelist });
  } catch (error) {
    console.error('Error removing from whitelist:', error);
    return jsonResponse({ error: `Failed to remove from whitelist: ${error.message}` }, 500);
  }
}

/**
 * Food catalog overlay (admin CRUD) — KV-backed entries merged at generation time.
 */
async function handleGetFoodCatalogOverlay(request, env) {
  if (!checkAdminSecret(request, env)) {
    return jsonResponse({ error: 'Неоторизиран достъп' }, 401);
  }
  try {
    const url = new URL(request.url);
    const q = url.searchParams.get('q') || '';
    const doc = await readOverlayFromKv(env);
    const entries = filterOverlayEntries(doc.entries, q);
    return jsonResponse({
      success: true,
      label: doc.label,
      updatedAt: doc.updatedAt,
      baseCount: doc.baseCount,
      entries,
      count: entries.length,
      // Dishes the plan picks main meals from: the hand-maintained base list,
      // plus admin additions, minus the base ones the admin switched off.
      baseDishes: doc.baseDishes,
      dishes: doc.dishes,
      disabledDishes: doc.disabledDishes,
    });
  } catch (error) {
    console.error('[FoodCatalog] get overlay:', error);
    return jsonResponse({ error: error.message }, 500);
  }
}

async function handleSaveFoodCatalogOverlay(request, env) {
  if (!checkAdminSecret(request, env)) {
    return jsonResponse({ error: 'Неоторизиран достъп' }, 401);
  }
  try {
    const body = await request.json();
    const entries = body.entries || [];
    const label = body.label || '';
    const current = await readOverlayFromKv(env);
    const dishes = body.dishes ?? current.dishes;
    const disabledDishes = body.disabledDishes ?? current.disabledDishes;
    const doc = await writeOverlayToKv(env, entries, label, dishes, disabledDishes);
    return jsonResponse({ success: true, ...doc, count: doc.entries.length });
  } catch (error) {
    return jsonResponse({ error: error.message }, 500);
  }
}

async function handlePutDish(request, env, dishId) {
  if (!checkAdminSecret(request, env)) {
    return jsonResponse({ error: 'Неоторизиран достъп' }, 401);
  }
  try {
    const body = await request.json();
    const doc = await upsertDish(env, { ...body, id: dishId });
    return jsonResponse({ success: true, dishes: doc.dishes, disabledDishes: doc.disabledDishes });
  } catch (error) {
    return jsonResponse({ error: error.message }, 400);
  }
}

async function handleDeleteDish(request, env, dishId) {
  if (!checkAdminSecret(request, env)) {
    return jsonResponse({ error: 'Неоторизиран достъп' }, 401);
  }
  try {
    const doc = await removeDish(env, dishId);
    return jsonResponse({ success: true, dishes: doc.dishes, disabledDishes: doc.disabledDishes });
  } catch (error) {
    return jsonResponse({ error: error.message }, 400);
  }
}

async function handleRestoreDish(request, env, dishId) {
  if (!checkAdminSecret(request, env)) {
    return jsonResponse({ error: 'Неоторизиран достъп' }, 401);
  }
  try {
    const doc = await restoreDish(env, dishId);
    return jsonResponse({ success: true, dishes: doc.dishes, disabledDishes: doc.disabledDishes });
  } catch (error) {
    return jsonResponse({ error: error.message }, 400);
  }
}

async function handlePutFoodCatalogOverlayEntry(request, env, entryId) {
  if (!checkAdminSecret(request, env)) {
    return jsonResponse({ error: 'Неоторизиран достъп' }, 401);
  }
  try {
    const body = await request.json();
    const doc = await upsertOverlayEntry(env, { ...body, id: entryId });
    return jsonResponse({ success: true, ...doc });
  } catch (error) {
    return jsonResponse({ error: error.message }, 500);
  }
}

async function handleDeleteFoodCatalogOverlayEntry(request, env, entryId) {
  if (!checkAdminSecret(request, env)) {
    return jsonResponse({ error: 'Неоторизиран достъп' }, 401);
  }
  try {
    const doc = await deleteOverlayEntry(env, entryId);
    return jsonResponse({ success: true, ...doc });
  } catch (error) {
    return jsonResponse({ error: error.message }, 400);
  }
}

/**
 * Mainlist Management: Get mainlist from KV storage.
 * Returns a flat string array of approved food products.
 */
async function handleGetMainlist(request, env) {
  try {
    if (!env.page_content) {
      return jsonResponse({ success: true, mainlist: [] });
    }
    const mainlistData = await env.page_content.get('food_mainlist');
    const mainlist = mainlistData ? JSON.parse(mainlistData) : [];
    return jsonResponse({ success: true, mainlist }, 200, {
      cacheControl: 'private, max-age=300'
    });
  } catch (error) {
    console.error('Error getting mainlist:', error);
    return jsonResponse({ error: `Failed to get mainlist: ${error.message}` }, 500);
  }
}

/**
 * Mainlist Management: Bulk-replace mainlist with a new set of items.
 * Accepts { items: string[] } — the full new list.
 */
async function handleSetMainlist(request, env) {
  if (!checkAdminSecret(request, env)) {
    return jsonResponse({ error: 'Неоторизиран достъп' }, 401);
  }
  try {
    if (!env.page_content) {
      return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    }
    const data = await request.json();
    const items = (data.items || [])
      .map(i => (typeof i === 'string' ? i.trim().toLowerCase() : ''))
      .filter(Boolean);
    await env.page_content.put('food_mainlist', JSON.stringify(items));
    invalidateFoodListsCache();
    return jsonResponse({ success: true, mainlist: items });
  } catch (error) {
    console.error('Error setting mainlist:', error);
    return jsonResponse({ error: `Failed to set mainlist: ${error.message}` }, 500);
  }
}

/**
 * Mainlist Management: Add a single item to the mainlist.
 * Accepts { item: string }.
 */
async function handleAddToMainlist(request, env) {
  if (!checkAdminSecret(request, env)) {
    return jsonResponse({ error: 'Неоторизиран достъп' }, 401);
  }
  try {
    const data = await request.json();
    const item = data.item?.trim()?.toLowerCase();
    if (!item) {
      return jsonResponse({ error: 'Item is required' }, 400);
    }
    if (!env.page_content) {
      return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    }
    const mainlistData = await env.page_content.get('food_mainlist');
    let mainlist = mainlistData ? JSON.parse(mainlistData) : [];
    if (!mainlist.includes(item)) {
      mainlist.push(item);
      await env.page_content.put('food_mainlist', JSON.stringify(mainlist));
      invalidateFoodListsCache();
    }
    return jsonResponse({ success: true, mainlist });
  } catch (error) {
    console.error('Error adding to mainlist:', error);
    return jsonResponse({ error: `Failed to add to mainlist: ${error.message}` }, 500);
  }
}

/**
 * Mainlist Management: Remove a single item from the mainlist.
 * Accepts { item: string }.
 */
async function handleRemoveFromMainlist(request, env) {
  if (!checkAdminSecret(request, env)) {
    return jsonResponse({ error: 'Неоторизиран достъп' }, 401);
  }
  try {
    const data = await request.json();
    const item = data.item?.trim()?.toLowerCase();
    if (!item) {
      return jsonResponse({ error: 'Item is required' }, 400);
    }
    if (!env.page_content) {
      return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    }
    const mainlistData = await env.page_content.get('food_mainlist');
    let mainlist = mainlistData ? JSON.parse(mainlistData) : [];
    mainlist = mainlist.filter(i => i !== item);
    await env.page_content.put('food_mainlist', JSON.stringify(mainlist));
    invalidateFoodListsCache();
    return jsonResponse({ success: true, mainlist });
  } catch (error) {
    console.error('Error removing from mainlist:', error);
    return jsonResponse({ error: `Failed to remove from mainlist: ${error.message}` }, 500);
  }
}

/**
 * Mainlist Management: Clear the entire mainlist.
 */
async function handleClearMainlist(request, env) {
  if (!checkAdminSecret(request, env)) {
    return jsonResponse({ error: 'Неоторизиран достъп' }, 401);
  }
  try {
    if (!env.page_content) {
      return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    }
    await env.page_content.put('food_mainlist', JSON.stringify([]));
    invalidateFoodListsCache();
    return jsonResponse({ success: true, mainlist: [] });
  } catch (error) {
    console.error('Error clearing mainlist:', error);
    return jsonResponse({ error: `Failed to clear mainlist: ${error.message}` }, 500);
  }
}

/**
 * Mainlist Management: Get enabled status.
 */
async function handleGetMainlistStatus(request, env) {
  try {
    if (!env.page_content) {
      return jsonResponse({ success: true, enabled: true });
    }
    const val = await env.page_content.get('food_mainlist_enabled');
    const enabled = val === null ? true : val !== 'false';
    return jsonResponse({ success: true, enabled }, 200, { cacheControl: 'public, max-age=60' }); // Cache 60s; invalidated on toggle
  } catch (error) {
    console.error('Error getting mainlist status:', error);
    return jsonResponse({ error: `Failed to get mainlist status: ${error.message}` }, 500);
  }
}

/**
 * Mainlist Management: Enable or disable the mainlist enforcement.
 * Accepts { enabled: boolean }.
 */
async function handleSetMainlistEnabled(request, env) {
  if (!checkAdminSecret(request, env)) {
    return jsonResponse({ error: 'Неоторизиран достъп' }, 401);
  }
  try {
    if (!env.page_content) {
      return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    }
    const data = await request.json();
    const enabled = data.enabled !== false && data.enabled !== 'false';
    await env.page_content.put('food_mainlist_enabled', enabled ? 'true' : 'false');
    invalidateFoodListsCache();
    return jsonResponse({ success: true, enabled });
  } catch (error) {
    console.error('Error setting mainlist enabled:', error);
    return jsonResponse({ error: `Failed to set mainlist status: ${error.message}` }, 500);
  }
}

/**
 * Mainlist Presets: Get list of saved preset names.
 */
async function handleGetMainlistPresets(request, env) {
  try {
    if (!env.page_content) {
      return jsonResponse({ success: true, presets: [] });
    }
    const raw = await env.page_content.get('food_mainlist_presets');
    const presets = raw ? Object.keys(JSON.parse(raw)) : [];
    return jsonResponse({ success: true, presets }, 200, { cacheControl: 'public, max-age=60' }); // Cache 60s; invalidated on preset changes
  } catch (error) {
    console.error('Error getting mainlist presets:', error);
    return jsonResponse({ error: `Failed to get presets: ${error.message}` }, 500);
  }
}

/**
 * Mainlist Presets: Save current mainlist as a named preset.
 * Accepts { name: string }.
 */
async function handleSaveMainlistPreset(request, env) {
  if (!checkAdminSecret(request, env)) {
    return jsonResponse({ error: 'Неоторизиран достъп' }, 401);
  }
  try {
    if (!env.page_content) {
      return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    }
    const data = await request.json();
    const name = (data.name || '').trim();
    if (!name) return jsonResponse({ error: 'Preset name is required' }, 400);
    const mainlistData = await env.page_content.get('food_mainlist');
    const mainlist = mainlistData ? JSON.parse(mainlistData) : [];
    const raw = await env.page_content.get('food_mainlist_presets');
    const presets = raw ? JSON.parse(raw) : {};
    presets[name] = mainlist;
    await env.page_content.put('food_mainlist_presets', JSON.stringify(presets));
    return jsonResponse({ success: true, presets: Object.keys(presets) });
  } catch (error) {
    console.error('Error saving mainlist preset:', error);
    return jsonResponse({ error: `Failed to save preset: ${error.message}` }, 500);
  }
}

/**
 * Mainlist Presets: Load a named preset as the active mainlist and enable it.
 * Accepts { name: string }.
 */
async function handleLoadMainlistPreset(request, env) {
  if (!checkAdminSecret(request, env)) {
    return jsonResponse({ error: 'Неоторизиран достъп' }, 401);
  }
  try {
    if (!env.page_content) {
      return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    }
    const data = await request.json();
    const name = (data.name || '').trim();
    if (!name) return jsonResponse({ error: 'Preset name is required' }, 400);
    const raw = await env.page_content.get('food_mainlist_presets');
    const presets = raw ? JSON.parse(raw) : {};
    if (!(name in presets)) return jsonResponse({ error: `Preset "${name}" not found` }, 404);
    const items = presets[name];
    if (!Array.isArray(items)) {
      return jsonResponse({ error: `Preset "${name}" has invalid format` }, 400);
    }
    if (items.length === 0) {
      return jsonResponse({ error: `Preset "${name}" is empty and cannot be loaded` }, 400);
    }
    await env.page_content.put('food_mainlist', JSON.stringify(items));
    await env.page_content.put('food_mainlist_enabled', 'true');
    invalidateFoodListsCache();
    return jsonResponse({ success: true, mainlist: items, enabled: true });
  } catch (error) {
    console.error('Error loading mainlist preset:', error);
    return jsonResponse({ error: `Failed to load preset: ${error.message}` }, 500);
  }
}

/**
 * Mainlist Presets: Delete a named preset.
 * Accepts { name: string }.
 */
async function handleDeleteMainlistPreset(request, env) {
  if (!checkAdminSecret(request, env)) {
    return jsonResponse({ error: 'Неоторизиран достъп' }, 401);
  }
  try {
    if (!env.page_content) {
      return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    }
    const data = await request.json();
    const name = (data.name || '').trim();
    if (!name) return jsonResponse({ error: 'Preset name is required' }, 400);
    const raw = await env.page_content.get('food_mainlist_presets');
    const presets = raw ? JSON.parse(raw) : {};
    delete presets[name];
    await env.page_content.put('food_mainlist_presets', JSON.stringify(presets));
    return jsonResponse({ success: true, presets: Object.keys(presets) });
  } catch (error) {
    console.error('Error deleting mainlist preset:', error);
    return jsonResponse({ error: `Failed to delete preset: ${error.message}` }, 500);
  }
}

/**
 * Goal Hacks Management: Get all goal hacks
 */
async function handleGetGoalHacks(request, env) {
  try {
    const hacks = await getAllGoalHacks(env);
    return jsonResponse({ success: true, hacks: hacks }, 200, {
      cacheControl: 'no-cache'
    });
  } catch (error) {
    console.error('Error getting goal hacks:', error);
    return jsonResponse({ error: `Failed to get goal hacks: ${error.message}` }, 500);
  }
}

/**
 * Goal Hacks Management: Set all goal hacks (replace all)
 */
async function handleSetGoalHacks(request, env) {
  try {
    if (!env.page_content) {
      return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    }
    
    const data = await request.json();
    const hacks = data.hacks;
    
    if (!hacks || typeof hacks !== 'object') {
      return jsonResponse({ error: 'Hacks object is required' }, 400);
    }
    
    await saveGoalHacks(env, hacks);
    return jsonResponse({ success: true, hacks: hacks });
  } catch (error) {
    console.error('Error setting goal hacks:', error);
    return jsonResponse({ error: `Failed to set goal hacks: ${error.message}` }, 500);
  }
}

/**
 * Goal Hacks Management: Add a hack to a specific goal
 */
async function handleAddGoalHack(request, env) {
  try {
    if (!env.page_content) {
      return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    }
    
    const data = await request.json();
    const { goal, hack } = data;
    
    if (!goal || !hack) {
      return jsonResponse({ error: 'Goal and hack are required' }, 400);
    }
    
    const hacks = await getAllGoalHacks(env);
    
    // Initialize array for goal if it doesn't exist
    if (!hacks[goal]) {
      hacks[goal] = [];
    }
    
    // Add hack if not already present
    if (!hacks[goal].includes(hack)) {
      hacks[goal].push(hack);
      await saveGoalHacks(env, hacks);
    }
    
    return jsonResponse({ success: true, hacks: hacks });
  } catch (error) {
    console.error('Error adding goal hack:', error);
    return jsonResponse({ error: `Failed to add goal hack: ${error.message}` }, 500);
  }
}

/**
 * Goal Hacks Management: Remove a hack from a specific goal
 */
async function handleRemoveGoalHack(request, env) {
  try {
    if (!env.page_content) {
      return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    }
    
    const data = await request.json();
    const { goal, index } = data;
    
    if (!goal || index === undefined) {
      return jsonResponse({ error: 'Goal and index are required' }, 400);
    }
    
    const hacks = await getAllGoalHacks(env);
    
    if (hacks[goal] && Array.isArray(hacks[goal]) && index >= 0 && index < hacks[goal].length) {
      hacks[goal].splice(index, 1);
      await saveGoalHacks(env, hacks);
    }
    
    return jsonResponse({ success: true, hacks: hacks });
  } catch (error) {
    console.error('Error removing goal hack:', error);
    return jsonResponse({ error: `Failed to remove goal hack: ${error.message}` }, 500);
  }
}

// === Protocol Images Handlers ===

const PROTOCOL_IMAGES_KEY = 'protocol_images';

/**
 * Get all protocol images
 */
async function handleGetAllProtocolImages(request, env) {
  try {
    if (!env || !env.page_content) {
      console.warn('Protocol images: Storage not available, returning empty response');
      return jsonResponse({ success: true, images: {}, storageUnavailable: true });
    }
    const imagesStr = await env.page_content.get(PROTOCOL_IMAGES_KEY);
    let images = {};
    if (imagesStr) {
      try {
        images = JSON.parse(imagesStr);
      } catch (parseError) {
        console.error('Error parsing protocol images JSON, returning empty:', parseError);
      }
    }
    return jsonResponse({ success: true, images });
  } catch (error) {
    console.error('Error getting protocol images:', error);
    return jsonResponse({ error: `Failed to get protocol images: ${error.message}` }, 500);
  }
}

/**
 * Get single protocol image
 */
async function handleGetProtocolImage(request, env) {
  try {
    const url = new URL(request.url);
    const protocolId = url.searchParams.get('protocol');
    
    if (!protocolId) {
      return jsonResponse({ error: 'Protocol ID is required' }, 400);
    }
    
    if (!env || !env.page_content) {
      console.warn('Protocol images: Storage not available for single image request');
      return jsonResponse({ success: true, imageUrl: null, protocolId, storageUnavailable: true });
    }
    
    const imagesStr = await env.page_content.get(PROTOCOL_IMAGES_KEY);
    let images = {};
    if (imagesStr) {
      try {
        images = JSON.parse(imagesStr);
      } catch (parseError) {
        console.error('Error parsing protocol images JSON:', parseError);
      }
    }
    const imageUrl = images[protocolId] || null;
    
    return jsonResponse({ success: true, imageUrl, protocolId });
  } catch (error) {
    console.error('Error getting protocol image:', error);
    return jsonResponse({ error: `Failed to get protocol image: ${error.message}` }, 500);
  }
}

/**
 * Upload protocol image (base64 encoded)
 */
async function handleUploadProtocolImage(request, env) {
  try {
    const body = await request.json();
    const { protocolId, imageData, mimeType } = body;
    
    if (!protocolId || !imageData) {
      return jsonResponse({ error: 'Protocol ID and image data are required' }, 400);
    }
    
    // Validate protocol ID
    const validProtocols = [
      'insulin_resistance', 'autoimmune_aip', 'gi_issues', 'menopause_sarcopenia',
      'cellulite_reduction', 'chronic_stress', 'postpartum_lactation', 'visceral_fat',
      'post_smoking', 'longevity', 'detox'
    ];
    
    if (!validProtocols.includes(protocolId)) {
      return jsonResponse({ error: 'Invalid protocol ID' }, 400);
    }
    
    // Validate mime type (required)
    const allowedMimeTypes = ['image/png', 'image/jpeg', 'image/webp'];
    if (!mimeType || !allowedMimeTypes.includes(mimeType)) {
      return jsonResponse({ error: 'Invalid or missing image type. Allowed: PNG, JPG, WebP' }, 400);
    }
    
    // Validate image data format and size
    if (!imageData.startsWith('data:image/')) {
      return jsonResponse({ error: 'Invalid image data format' }, 400);
    }
    
    // Calculate approximate file size from base64 (base64 adds ~33% overhead)
    const base64Data = imageData.split(',')[1] || '';
    const approximateSize = (base64Data.length * 3) / 4;
    const maxSizeBytes = 500 * 1024; // 500KB limit
    
    if (approximateSize > maxSizeBytes) {
      return jsonResponse({ error: `Image too large. Maximum size: 500KB (received ~${Math.round(approximateSize / 1024)}KB)` }, 400);
    }
    
    // Get existing images
    if (!env || !env.page_content) {
      return jsonResponse({ error: 'Storage not available' }, 500);
    }
    const imagesStr = await env.page_content.get(PROTOCOL_IMAGES_KEY);
    let images = {};
    if (imagesStr) {
      try {
        images = JSON.parse(imagesStr);
      } catch (parseError) {
        console.error('Error parsing protocol images JSON, starting fresh:', parseError);
      }
    }
    
    // Store the base64 image directly (for simplicity - in production you'd use R2 or external storage)
    images[protocolId] = imageData;
    
    // Save to KV
    await env.page_content.put(PROTOCOL_IMAGES_KEY, JSON.stringify(images));
    
    return jsonResponse({ 
      success: true, 
      imageUrl: imageData,
      message: 'Image uploaded successfully' 
    });
  } catch (error) {
    console.error('Error uploading protocol image:', error);
    return jsonResponse({ error: `Failed to upload protocol image: ${error.message}` }, 500);
  }
}

/**
 * Delete protocol image
 */
async function handleDeleteProtocolImage(request, env) {
  try {
    const body = await request.json();
    const { protocolId } = body;
    
    if (!protocolId) {
      return jsonResponse({ error: 'Protocol ID is required' }, 400);
    }
    
    // Get existing images
    if (!env || !env.page_content) {
      return jsonResponse({ error: 'Storage not available' }, 500);
    }
    const imagesStr = await env.page_content.get(PROTOCOL_IMAGES_KEY);
    let images = {};
    if (imagesStr) {
      try {
        images = JSON.parse(imagesStr);
      } catch (parseError) {
        console.error('Error parsing protocol images JSON:', parseError);
      }
    }
    
    // Delete the image
    if (images[protocolId]) {
      delete images[protocolId];
      await env.page_content.put(PROTOCOL_IMAGES_KEY, JSON.stringify(images));
    }
    
    return jsonResponse({ success: true, message: 'Image deleted successfully' });
  } catch (error) {
    console.error('Error deleting protocol image:', error);
    return jsonResponse({ error: `Failed to delete protocol image: ${error.message}` }, 500);
  }
}

// === UI Images Handlers ===

const UI_IMAGES_KEY = 'ui_images';

// Zone definitions — used for validation
const UI_IMAGE_ZONES = [
  'index_hero',
  'analysis_header',
  'profile_cover',
  'guidelines_banner',
  'plan_pending_bg',
  'plan_greeting',
  'questionnaire2_bg',
  // EmoEat: снимките на финалната страница и входния екран (emoeat.html)
  'emoeat_comfort',
  'emoeat_pause',
  'emoeat_pendulum',
  'emoeat_order',
  'emoeat_critic',
  'emoeat_spark',
  'emoeat_impulse',
  'emoeat_calm',
  'emoeat_portrait',
  'emoeat_need',
  'emoeat_plan',
  'emoeat_welcome',
];

/**
 * Public: get all UI zone images (no auth required)
 */
async function handleGetAllUIImages(request, env) {
  try {
    if (!env || !env.page_content) {
      return jsonResponse({ success: true, images: {}, storageUnavailable: true });
    }
    const raw = await env.page_content.get(UI_IMAGES_KEY);
    let images = {};
    if (raw) {
      try { images = JSON.parse(raw); } catch (parseError) { console.error('Error parsing UI images JSON:', parseError); }
    }
    return jsonResponse({ success: true, images }, 200, {
      cacheControl: 'public, max-age=1800' // Cache for 30 minutes - UI images change rarely
    });
  } catch (error) {
    console.error('Error getting UI images:', error);
    return jsonResponse({ error: `Failed to get UI images: ${error.message}` }, 500);
  }
}

/**
 * Admin: upload (or replace) a UI zone image
 */
async function handleUploadUIImage(request, env) {
  try {
    const body = await request.json();
    const { zoneId, imageData, mimeType } = body;

    if (!zoneId || !imageData) {
      return jsonResponse({ error: 'zoneId and imageData are required' }, 400);
    }
    if (!UI_IMAGE_ZONES.includes(zoneId)) {
      return jsonResponse({ error: 'Invalid zoneId' }, 400);
    }

    const allowedMimeTypes = ['image/png', 'image/jpeg', 'image/webp'];
    if (!mimeType || !allowedMimeTypes.includes(mimeType)) {
      return jsonResponse({ error: 'Invalid or missing image type. Allowed: PNG, JPG, WebP' }, 400);
    }
    if (!imageData.startsWith('data:image/')) {
      return jsonResponse({ error: 'Invalid image data format' }, 400);
    }

    const base64Data = imageData.split(',')[1] || '';
    const approximateSize = (base64Data.length * 3) / 4;
    const maxSizeBytes = 1024 * 1024; // 1 MB
    if (approximateSize > maxSizeBytes) {
      return jsonResponse({ error: `Image too large. Maximum size: 1MB (received ~${Math.round(approximateSize / 1024)}KB)` }, 400);
    }

    if (!env || !env.page_content) {
      return jsonResponse({ error: 'Storage not available' }, 500);
    }

    const raw = await env.page_content.get(UI_IMAGES_KEY);
    let images = {};
    if (raw) {
      try { images = JSON.parse(raw); } catch (parseError) { console.error('Error parsing UI images JSON:', parseError); }
    }

    images[zoneId] = imageData;
    await env.page_content.put(UI_IMAGES_KEY, JSON.stringify(images));

    return jsonResponse({ success: true, message: 'UI image uploaded successfully' });
  } catch (error) {
    console.error('Error uploading UI image:', error);
    return jsonResponse({ error: `Failed to upload UI image: ${error.message}` }, 500);
  }
}

/**
 * Admin: delete a UI zone image
 */
async function handleDeleteUIImage(request, env) {
  try {
    const body = await request.json();
    const { zoneId } = body;

    if (!zoneId) {
      return jsonResponse({ error: 'zoneId is required' }, 400);
    }

    if (!env || !env.page_content) {
      return jsonResponse({ error: 'Storage not available' }, 500);
    }

    const raw = await env.page_content.get(UI_IMAGES_KEY);
    let images = {};
    if (raw) {
      try { images = JSON.parse(raw); } catch (parseError) { console.error('Error parsing UI images JSON:', parseError); }
    }

    if (images[zoneId]) {
      delete images[zoneId];
      await env.page_content.put(UI_IMAGES_KEY, JSON.stringify(images));
    }

    return jsonResponse({ success: true, message: 'UI image deleted successfully' });
  } catch (error) {
    console.error('Error deleting UI image:', error);
    return jsonResponse({ error: `Failed to delete UI image: ${error.message}` }, 500);
  }
}

/**
 * Convert base64url string to Uint8Array
 */
function base64UrlToUint8Array(base64String) {
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding)
    .replace(/\-/g, '+')
    .replace(/_/g, '/');
  
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

/**
 * Convert Uint8Array to base64url string
 */
function uint8ArrayToBase64Url(uint8Array) {
  const base64 = btoa(String.fromCharCode.apply(null, uint8Array));
  return base64
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=/g, '');
}

/**
 * Convert raw VAPID keys (base64url format) to JWK format
 * 
 * The web-push library generates VAPID keys as base64url-encoded raw keys.
 * However, Web Crypto API requires EC private keys to be imported in either
 * PKCS8 or JWK format. This function converts the raw keys to JWK format.
 * 
 * @param {string} publicKeyBase64Url - VAPID public key in base64url format
 * @param {string} privateKeyBase64Url - VAPID private key in base64url format
 * @returns {Object} JWK object for the private key
 */
function vapidKeysToJWK(publicKeyBase64Url, privateKeyBase64Url) {
  // Decode the public key (65 bytes: 0x04 + 32 bytes x + 32 bytes y)
  const publicKeyBytes = base64UrlToUint8Array(publicKeyBase64Url);
  
  if (publicKeyBytes.length !== 65 || publicKeyBytes[0] !== 0x04) {
    throw new Error('Invalid VAPID public key format. Expected 65 bytes starting with 0x04.');
  }
  
  // Extract x and y coordinates (32 bytes each)
  const x = publicKeyBytes.slice(1, 33);
  const y = publicKeyBytes.slice(33, 65);
  
  // The private key is the scalar d (32 bytes)
  const d = base64UrlToUint8Array(privateKeyBase64Url);
  
  if (d.length !== 32) {
    throw new Error('Invalid VAPID private key format. Expected 32 bytes.');
  }
  
  // Create JWK object
  const jwk = {
    kty: 'EC',
    crv: 'P-256',
    x: uint8ArrayToBase64Url(x),
    y: uint8ArrayToBase64Url(y),
    d: uint8ArrayToBase64Url(d)
  };
  
  return jwk;
}

/**
 * Encrypt payload for Web Push using RFC 8291 (aes128gcm)
 * 
 * @param {string} payload - The message payload to encrypt
 * @param {string} userPublicKey - Base64url-encoded user agent public key (p256dh)
 * @param {string} userAuth - Base64url-encoded user agent auth secret
 * @returns {Promise<Object>} Encrypted data with salt and public key
 */
async function encryptWebPushPayload(payload, userPublicKey, userAuth) {
  // Generate a random 16-byte salt
  const salt = crypto.getRandomValues(new Uint8Array(16));
  
  // Generate a local key pair (application server keys for this message)
  const localKeyPair = /** @type {CryptoKeyPair} */ (await crypto.subtle.generateKey(
    {
      name: 'ECDH',
      namedCurve: 'P-256'
    },
    true,
    ['deriveBits']
  ));
  
  // Export local public key in raw format
  const localPublicKey = /** @type {ArrayBuffer} */ (await crypto.subtle.exportKey('raw', localKeyPair.publicKey));
  const localPublicKeyBytes = new Uint8Array(localPublicKey);
  
  // Decode user's public key and auth secret
  const userPublicKeyBytes = base64UrlToUint8Array(userPublicKey);
  const userAuthBytes = base64UrlToUint8Array(userAuth);
  
  // Import user's public key for ECDH
  // Public ECDH keys must have empty keyUsages; only the private key uses deriveBits.
  const importedUserPublicKey = await crypto.subtle.importKey(
    'raw',
    userPublicKeyBytes,
    {
      name: 'ECDH',
      namedCurve: 'P-256'
    },
    false,
    []
  );
  
  // Perform ECDH to get shared secret
  const sharedSecret = await crypto.subtle.deriveBits(
    /** @type {any} */({
      name: 'ECDH',
      public: importedUserPublicKey
    }),
    localKeyPair.privateKey,
    256
  );
  
  // Derive keys using HKDF as per RFC 8291
  // Step 1: Derive IKM (Input Keying Material) from shared secret and auth
  // Per RFC 8291: IKM = HKDF-Extract(auth_secret, shared_secret)
  const authInfo = new TextEncoder().encode('Content-Encoding: auth\0');
  const ikm = await crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: userAuthBytes, // auth secret as salt
      info: authInfo
    },
    await crypto.subtle.importKey('raw', sharedSecret, { name: 'HKDF' }, false, ['deriveBits']),
    256
  );
  
  // Step 2: Build context for key and nonce derivation
  // Context = clientPublicKey || serverPublicKey
  const context = new Uint8Array(userPublicKeyBytes.length + localPublicKeyBytes.length);
  context.set(userPublicKeyBytes, 0);
  context.set(localPublicKeyBytes, userPublicKeyBytes.length);
  
  // Step 3: Derive Content Encryption Key (CEK)
  const keyInfo = new TextEncoder().encode('Content-Encoding: aes128gcm\0');
  const keyInfoFull = new Uint8Array(keyInfo.length + context.length);
  keyInfoFull.set(keyInfo, 0);
  keyInfoFull.set(context, keyInfo.length);
  
  const cek = await crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: salt,
      info: keyInfoFull
    },
    await crypto.subtle.importKey('raw', ikm, { name: 'HKDF' }, false, ['deriveBits']),
    128 // 16 bytes for AES-128
  );
  
  // Step 4: Derive Nonce
  const nonceInfo = new TextEncoder().encode('Content-Encoding: nonce\0');
  const nonceInfoFull = new Uint8Array(nonceInfo.length + context.length);
  nonceInfoFull.set(nonceInfo, 0);
  nonceInfoFull.set(context, nonceInfo.length);
  
  const nonce = await crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: salt,
      info: nonceInfoFull
    },
    await crypto.subtle.importKey('raw', ikm, { name: 'HKDF' }, false, ['deriveBits']),
    96 // 12 bytes for GCM nonce
  );
  
  // Step 5: Prepare payload with padding
  const payloadBytes = new TextEncoder().encode(payload);
  const paddingLength = 0; // No padding for simplicity
  
  // Record format: padding_length (2 bytes) + padding + payload
  const record = new Uint8Array(2 + paddingLength + payloadBytes.length);
  record[0] = (paddingLength >> 8) & 0xFF;
  record[1] = paddingLength & 0xFF;
  record.set(payloadBytes, 2 + paddingLength);
  
  // Step 6: Encrypt the record with AES-128-GCM
  const cekKey = await crypto.subtle.importKey(
    'raw',
    cek,
    { name: 'AES-GCM' },
    false,
    ['encrypt']
  );
  
  const encrypted = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: new Uint8Array(nonce),
      tagLength: 128
    },
    cekKey,
    record
  );
  
  // Return encrypted payload, salt, and server public key
  return {
    ciphertext: new Uint8Array(encrypted),
    salt: salt,
    publicKey: localPublicKeyBytes
  };
}

/**
 * Send Web Push notification with VAPID authentication and RFC 8291 encryption
 * 
 * @param {Object} subscription - Push subscription object with endpoint and keys
 * @param {string} payload - JSON string to send
 * @param {Object} env - Environment with VAPID keys
 * @returns {Promise<Response>} Push service response
 */
async function sendWebPushNotification(subscription, payload, env) {
  const vapidPublicKey = env.VAPID_PUBLIC_KEY;
  const vapidPrivateKey = env.VAPID_PRIVATE_KEY;
  
  if (!vapidPublicKey || !vapidPrivateKey) {
    throw new Error('VAPID keys not configured');
  }
  
  // Extract push service endpoint URL
  const endpoint = subscription.endpoint;
  const audienceUrl = new URL(endpoint);
  const audience = `${audienceUrl.protocol}//${audienceUrl.host}`;
  
  // Create JWT header and payload for VAPID
  const jwtHeader = {
    typ: 'JWT',
    alg: 'ES256'
  };
  
  const exp = Math.floor(Date.now() / 1000) + 12 * 60 * 60; // 12 hours expiration
  const jwtPayload = {
    aud: audience,
    exp: exp,
    sub: env.VAPID_EMAIL || 'mailto:admin@biocode.website'
  };
  
  // Encode header and payload
  const headerEncoded = uint8ArrayToBase64Url(
    new TextEncoder().encode(JSON.stringify(jwtHeader))
  );
  const payloadEncoded = uint8ArrayToBase64Url(
    new TextEncoder().encode(JSON.stringify(jwtPayload))
  );
  
  const unsignedToken = `${headerEncoded}.${payloadEncoded}`;
  
  // Import VAPID private key for signing
  // Convert raw VAPID keys (from web-push generate-vapid-keys) to JWK format
  const privateKeyJwk = vapidKeysToJWK(vapidPublicKey, vapidPrivateKey);
  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    privateKeyJwk,
    {
      name: 'ECDSA',
      namedCurve: 'P-256'
    },
    false,
    ['sign']
  );
  
  // Sign the JWT
  const signature = await crypto.subtle.sign(
    {
      name: 'ECDSA',
      hash: { name: 'SHA-256' }
    },
    cryptoKey,
    new TextEncoder().encode(unsignedToken)
  );
  
  const signatureBase64 = uint8ArrayToBase64Url(new Uint8Array(signature));
  const jwt = `${unsignedToken}.${signatureBase64}`;
  
  // Encrypt payload using RFC 8291 (aes128gcm)
  // Modern browsers require encrypted payloads for Web Push
  let body;
  const headers = {
    'TTL': '86400', // 24 hours
    'Authorization': `vapid t=${jwt}, k=${vapidPublicKey}`,
    'Urgency': 'normal'
  };
  
  // Check if subscription has encryption keys (required for modern browsers)
  if (subscription.keys && subscription.keys.p256dh && subscription.keys.auth) {
    try {
      // Encrypt the payload
      const encrypted = await encryptWebPushPayload(
        payload,
        subscription.keys.p256dh,
        subscription.keys.auth
      );
      
      // Combine salt (16 bytes) + record size (4 bytes) + public key length (1 byte) + public key (65 bytes) + ciphertext
      const recordSize = 4096; // Standard record size
      const salt = encrypted.salt; // Random 16-byte salt from encryption
      const publicKey = encrypted.publicKey;
      
      // Build the encrypted message body per RFC 8291
      const header = new Uint8Array(16 + 4 + 1 + publicKey.length); // salt + rs + idlen + key
      header.set(salt, 0); // 16 bytes salt
      header[16] = (recordSize >> 24) & 0xFF; // 4 bytes record size (big-endian)
      header[17] = (recordSize >> 16) & 0xFF;
      header[18] = (recordSize >> 8) & 0xFF;
      header[19] = recordSize & 0xFF;
      header[20] = publicKey.length; // 1 byte key ID length
      header.set(publicKey, 21); // 65 bytes public key
      
      // Combine header and ciphertext
      body = new Uint8Array(header.length + encrypted.ciphertext.length);
      body.set(header, 0);
      body.set(encrypted.ciphertext, header.length);
      
      // Add encryption headers
      headers['Content-Type'] = 'application/octet-stream';
      headers['Content-Encoding'] = 'aes128gcm';
      
      console.log('Sending encrypted push notification');
    } catch (encryptError) {
      console.error('Encryption failed, falling back to plaintext:', encryptError);
      // Fallback to plaintext if encryption fails
      body = new TextEncoder().encode(payload);
      headers['Content-Type'] = 'application/octet-stream';
    }
  } else {
    // No encryption keys in subscription - send plaintext (for backwards compatibility)
    console.warn('No encryption keys in subscription, sending plaintext');
    body = new TextEncoder().encode(payload);
    headers['Content-Type'] = 'application/octet-stream';
  }
  
  // Send push notification to the push service
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: headers,
    body: body
  });
  
  return response;
}

/**
 * GET /api/notification-config[?v=<clientVersion>]
 * Returns the GameNotifier / Capacitor notification schedule config stored in KV.
 *
 * If the caller supplies the query param `?v=N` (the version it already has cached),
 * the handler reads ONLY the version key from KV. When the versions match it returns
 * { upToDate: true, version: N } without fetching or transmitting the full config
 * blob — one KV read, near-zero response bytes. This lets clients check for updates
 * on every app open without imposing meaningful backend cost.
 *
 * Response (version match):   { upToDate: true, version: <number> }
 * Response (version mismatch / no v param):  { success: true, config: {...}, version: <number> }
 */
async function handleGetNotificationConfig(request, env) {
  try {
    if (!env.page_content) {
      return jsonResponse({ error: 'KV storage not configured' }, 500);
    }
    const url = new URL(request.url);
    const clientVersionParam = url.searchParams.get('v');
    const verRaw = await env.page_content.get('notification-config-version');
    const version = verRaw ? parseInt(verRaw, 10) : 0;

    // Cheap path: client already has the current version — skip config KV read entirely.
    if (clientVersionParam !== null && parseInt(clientVersionParam, 10) === version) {
      return jsonResponse({ upToDate: true, version }, 200, { cacheControl: 'no-cache' });
    }

    const raw = await env.page_content.get('notification-config');
    const config = raw ? JSON.parse(raw) : null;
    return jsonResponse({ success: true, config, version }, 200, { cacheControl: 'no-cache' });
  } catch (error) {
    console.error('Error getting notification config:', error);
    return jsonResponse({ error: 'Failed to get notification config: ' + error.message }, 500);
  }
}

/**
 * POST /api/notification-config
 * Body: { config: { morningTime, eveningTime, morningTitle, morningBody, eveningTitle, eveningBody, ... } }
 * Saves the notification config to KV and increments the version so clients pick it up.
 */
async function handleSaveNotificationConfig(request, env) {
  try {
    if (!env.page_content) {
      return jsonResponse({ error: 'KV storage not configured' }, 500);
    }
    const body = await request.json();
    if (!body || typeof body.config !== 'object') {
      return jsonResponse({ error: 'Missing or invalid config field' }, 400);
    }
    // Bump version
    const verRaw = await env.page_content.get('notification-config-version');
    const version = (verRaw ? parseInt(verRaw, 10) : 0) + 1;
    await env.page_content.put('notification-config', JSON.stringify(body.config));
    await env.page_content.put('notification-config-version', String(version));
    console.log('Notification config saved, version:', version);
    return jsonResponse({ success: true, version });
  } catch (error) {
    console.error('Error saving notification config:', error);
    return jsonResponse({ error: 'Failed to save notification config: ' + error.message }, 500);
  }
}

/**
 * GET /api/calendar.ics
 * Returns a dynamic iCalendar (.ics) feed for the next 60 days with morning and
 * evening check-in reminders sourced from the global notification-config KV key.
 *
 * Calendar apps (Huawei Calendar, iOS Calendar, Google Calendar, Outlook) subscribe
 * once via a webcal:// link and re-fetch the feed ~daily, so any admin config change
 * (times, titles) propagates automatically within 24 h without any client-side action.
 * UIDs are deterministic (date + type) so apps update existing events on re-fetch
 * instead of creating duplicates.
 */
async function handleGetCalendarIcs(request, env) {
  const WORKER_BASE = new URL(request.url).origin;
  const DAYS = 60;

  // Read global notification config from KV (same data store as /api/notification-config)
  const defaults = {
    morningTime:  '07:00',
    morningTitle: 'Nutriin',
    morningBody:  'Спа ли добре тази нощ?',
    eveningActivityTime:  '20:00',
    eveningActivityTitle: 'Nutriin',
    eveningActivityBody:  'Колко се движи днес?',
    eveningBalanceTime:   '20:05',
    eveningBalanceTitle:  'Nutriin',
    eveningBalanceBody:   'Как се чувстваше днес?',
    eveningWaterTime:     '20:10',
    eveningWaterTitle:    'Nutriin',
    eveningWaterBody:     'Пи ли достатъчно вода днес?',
    eveningTime:  '20:00',
  };
  let cfg = Object.assign({}, defaults);
  try {
    if (env.page_content) {
      const raw = await env.page_content.get('notification-config');
      if (raw) cfg = Object.assign(cfg, JSON.parse(raw));
    }
  } catch (_) {}
  // Старите текстове от запазени настройки → новите (същото като local-scheduler.js).
  const LEGACY_COPY = {
    'AI Асистент': 'Nutriin',
    'NutriPlan': 'Nutriin', // старото име, записано в KV преди смяната
    'NutriDeus': 'Nutriin',
    'Ниво на активност?': 'Колко се движи днес?',
    'Емоционален баланс?': 'Как се чувстваше днес?',
    'Изпи ли поне 2 л вода?': 'Пи ли достатъчно вода днес?',
  };
  for (const key of Object.keys(cfg)) {
    if (/(Title|Body)$/.test(key) && typeof cfg[key] === 'string' && LEGACY_COPY[cfg[key].trim()]) cfg[key] = LEGACY_COPY[cfg[key].trim()];
  }

  const pad = n => String(n).padStart(2, '0');
  function offsetTimeString(timeStr, addMinutes) {
    const parts = String(timeStr || '20:00').split(':').map(Number);
    const d = new Date(2000, 0, 1, parts[0] || 20, parts[1] || 0, 0, 0);
    d.setMinutes(d.getMinutes() + addMinutes);
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  const legacyEvening = cfg.eveningTime || '20:00';
  cfg.eveningActivityTime = cfg.eveningActivityTime || legacyEvening;
  cfg.eveningBalanceTime = cfg.eveningBalanceTime || offsetTimeString(legacyEvening, 5);
  cfg.eveningWaterTime = cfg.eveningWaterTime || offsetTimeString(legacyEvening, 10);
  cfg.eveningActivityTitle = cfg.eveningActivityTitle || cfg.eveningTitle || defaults.eveningActivityTitle;
  cfg.eveningBalanceTitle = cfg.eveningBalanceTitle || cfg.eveningTitle || defaults.eveningBalanceTitle;
  cfg.eveningWaterTitle = cfg.eveningWaterTitle || cfg.eveningTitle || defaults.eveningWaterTitle;
  cfg.eveningActivityBody = cfg.eveningActivityBody || defaults.eveningActivityBody;
  cfg.eveningBalanceBody = cfg.eveningBalanceBody || defaults.eveningBalanceBody;
  cfg.eveningWaterBody = cfg.eveningWaterBody || defaults.eveningWaterBody;

  const [mH, mM] = cfg.morningTime.split(':').map(Number);
  const eveningSlots = [
    { type: 'evening_activity', time: cfg.eveningActivityTime, title: cfg.eveningActivityTitle, body: cfg.eveningActivityBody },
    { type: 'evening_balance', time: cfg.eveningBalanceTime, title: cfg.eveningBalanceTitle, body: cfg.eveningBalanceBody },
    { type: 'evening_water', time: cfg.eveningWaterTime, title: cfg.eveningWaterTitle, body: cfg.eveningWaterBody }
  ];

  function fmtDt(d) {
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T` +
           `${pad(d.getHours())}${pad(d.getMinutes())}00`;
  }
  // Escape iCal text fields (RFC 5545 §3.3.11)
  function esc(s) {
    return String(s)
      .replace(/\\/g, '\\\\')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,')
      .replace(/\r\n?|\n/g, '\\n');
  }

  const dtstamp = fmtDt(new Date());

  function makeEvent(type, day, h, m, title, body) {
    const d = new Date(day);
    d.setHours(h, m, 0, 0);
    const dEnd = new Date(d.getTime() + 15 * 60 * 1000);
    const dateStr = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
    // Deterministic UID: same event on re-fetch updates instead of duplicating
    const uid = `nutriplan-${type}-${dateStr}@aidiet.radilov-k.workers.dev`;
    return [
      'BEGIN:VEVENT',
      `UID:${uid}`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART:${fmtDt(d)}`,
      `DTEND:${fmtDt(dEnd)}`,
      `SUMMARY:${esc(title)}`,
      `DESCRIPTION:${esc(body)}`,
      `URL:${WORKER_BASE}/plan.html`,
      'BEGIN:VALARM',
      'TRIGGER:-PT0M',
      'ACTION:DISPLAY',
      `DESCRIPTION:${esc(title)}`,
      'END:VALARM',
      'END:VEVENT',
    ].join('\r\n');
  }

  const events = [];
  const today = new Date();
  for (let i = 0; i < DAYS; i++) {
    const day = new Date(today);
    day.setDate(day.getDate() + i);
    events.push(makeEvent('morning', day, mH, mM, cfg.morningTitle, cfg.morningBody));
    eveningSlots.forEach((slot) => {
      const parts = String(slot.time || '20:00').split(':').map(Number);
      if (parts.length < 2 || isNaN(parts[0]) || isNaN(parts[1])) return;
      events.push(makeEvent(slot.type, day, parts[0], parts[1], slot.title, slot.body));
    });
    // Extra / custom notifications
    const extras = Array.isArray(cfg.extraNotifications) ? cfg.extraNotifications : [];
    extras.forEach((extra, idx) => {
      if (!extra || !extra.time) return;
      const parts = String(extra.time).split(':').map(Number);
      if (parts.length < 2 || isNaN(parts[0]) || isNaN(parts[1])) return;
      events.push(makeEvent('extra_' + idx, day, parts[0], parts[1],
        extra.title || 'Nutriin', extra.body || ''));
    });
  }

  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Nutriin//AiDiet//BG',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Nutriin Напомняния',
    'X-WR-CALDESC:Сутрешни и вечерни напомняния за твоя диетичен план',
    'REFRESH-INTERVAL;VALUE=DURATION:PT24H',
    'X-PUBLISHED-TTL:PT24H',
    ...events,
    'END:VCALENDAR',
  ].join('\r\n');

  return new Response(ics, {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'attachment; filename="nutriin-reminders.ics"',
      'Cache-Control': 'no-cache',
    },
  });
}

/**
 * Push Notifications: Get VAPID public key
 * 
 * Returns the VAPID public key needed for push notification subscription.
 * The public key must be configured in the VAPID_PUBLIC_KEY environment variable.
 * 
 * @param {Request} request - The incoming request
 * @param {Object} env - Environment bindings including VAPID_PUBLIC_KEY
 * @returns {Promise<Response>} JSON response with publicKey field
 * 
 * @example
 * // Request
 * GET /api/push/vapid-public-key
 * 
 * // Response
 * {
 *   "success": true,
 *   "publicKey": "BG3xG3xG..."
 * }
 */
async function handleGetVapidPublicKey(request, env) {
  try {
    // VAPID keys should be stored in environment variables
    // For development, return a placeholder
    const publicKey = env.VAPID_PUBLIC_KEY || 'VAPID_PUBLIC_KEY_NOT_CONFIGURED';
    
    return jsonResponse({ 
      success: true,
      publicKey: publicKey
    });
  } catch (error) {
    console.error('Error getting VAPID public key:', error);
    return jsonResponse({ error: 'Failed to get VAPID public key: ' + error.message }, 500);
  }
}

/**
 * Admin: Get AI logging status
 * Note: AI logging is always enabled to maintain last complete communication log
 */
async function handleGetLoggingStatus(request, env) {
  try {
    if (!env.page_content) {
      return jsonResponse({ error: 'KV storage not configured' }, 500);
    }

    const enabled = await isAILoggingEnabled(env);
    return jsonResponse({
      success: true,
      enabled: enabled,
      message: enabled
        ? 'AI логването е включено'
        : 'AI логването е изключено'
    }, 200, {
      cacheControl: 'no-cache'
    });
  } catch (error) {
    console.error('Error getting logging status:', error);
    return jsonResponse({ error: 'Failed to get logging status: ' + error.message }, 500);
  }
}

/**
 * Admin: Set AI logging status
 * Saves the enabled/disabled state to KV so it persists across worker invocations.
 */
async function handleSetLoggingStatus(request, env) {
  try {
    if (!env.page_content) {
      return jsonResponse({ error: 'KV storage not configured' }, 500);
    }

    const data = await request.json();
    const enabled = data.enabled === true || data.enabled === 'true';

    await env.page_content.put('ai_logging_enabled', enabled ? 'true' : 'false');

    // Update module-scope cache immediately so subsequent calls in this invocation
    // reflect the new state without waiting for the TTL to expire.
    loggingStatusCache = enabled;
    loggingStatusCacheTime = Date.now();

    console.log(`AI logging ${enabled ? 'enabled' : 'disabled'}`);
    return jsonResponse({
      success: true,
      enabled: enabled,
      message: enabled
        ? 'AI логването е включено'
        : 'AI логването е изключено'
    });
  } catch (error) {
    console.error('Error setting logging status:', error);
    return jsonResponse({ error: 'Failed to set logging status: ' + error.message }, 500);
  }
}

/**
 * Push Notifications: Subscribe user to push notifications
 * 
 * Stores the push subscription in KV storage for the given user.
 * The subscription can later be used to send push notifications.
 * 
 * @param {Request} request - The incoming request with userId and subscription
 * @param {Object} env - Environment bindings including page_content KV namespace
 * @returns {Promise<Response>} JSON response confirming subscription
 * 
 * @example
 * // Request
 * POST /api/push/subscribe
 * {
 *   "userId": "user123",
 *   "subscription": {
 *     "endpoint": "https://...",
 *     "keys": { "p256dh": "...", "auth": "..." }
 *   }
 * }
 * 
 * // Response
 * {
 *   "success": true,
 *   "message": "Subscription saved successfully"
 * }
 */
async function handlePushSubscribe(request, env) {
  try {
    const { userId, subscription } = await request.json();
    
    if (!userId || !subscription) {
      return jsonResponse({ error: 'Missing userId or subscription' }, 400);
    }

    if (!env.page_content) {
      return jsonResponse({ error: 'KV storage not configured' }, 500);
    }

    // Същият абонамент идва при всяко отваряне на приложението — записва се само нов.
    const subscriptionKey = `push_subscription_${userId}`;
    const serialized = JSON.stringify(subscription);
    const existingSubscription = await env.page_content.get(subscriptionKey);
    if (existingSubscription === serialized) {
      return jsonResponse({ success: true, message: 'Subscription unchanged' });
    }
    await env.page_content.put(subscriptionKey, serialized);
    
    // Maintain a list of all subscribed users for cron job processing
    const listKey = 'push_subscriptions_list';
    let userIdsList = [];
    
    const existingListData = await env.page_content.get(listKey);
    if (existingListData) {
      userIdsList = JSON.parse(existingListData);
    }
    
    // Add userId if not already in list
    if (!userIdsList.includes(userId)) {
      userIdsList.push(userId);
      await env.page_content.put(listKey, JSON.stringify(userIdsList));
      console.log(`Added user ${userId} to subscriptions list`);
    }
    
    console.log(`Push subscription saved for user: ${userId}`);
    
    return jsonResponse({ 
      success: true,
      message: 'Subscription saved successfully'
    });
  } catch (error) {
    console.error('Error saving push subscription:', error);
    return jsonResponse({ error: 'Failed to save subscription: ' + error.message }, 500);
  }
}

/**
 * Push Notifications: Send push notification to user
 * 
 * Retrieves the user's push subscription from KV and sends a push notification.
 * This is a simplified implementation - production use requires Web Push protocol
 * with proper VAPID authentication and encryption.
 * 
 * @param {Request} request - The incoming request with userId, title, body, and url
 * @param {Object} env - Environment bindings including page_content KV and VAPID keys
 * @returns {Promise<Response>} JSON response confirming notification sent
 * 
 * @example
 * // Request
 * POST /api/push/send
 * {
 *   "userId": "user123",
 *   "title": "Време за обяд!",
 *   "body": "Не забравяйте да се храните според плана си",
 *   "url": "/plan.html"
 * }
 * 
 * // Response
 * {
 *   "success": true,
 *   "message": "Push notification sent"
 * }
 * 
 * @note Requires VAPID keys to be configured for production use
 * @todo Implement actual Web Push protocol with web-push library
 */
async function handlePushSend(request, env) {
  try {
    const { userId, title, body, url, icon, notificationType } = await request.json();
    
    if (!userId) {
      return jsonResponse({ error: 'Missing userId' }, 400);
    }

    if (!env.page_content) {
      return jsonResponse({ error: 'KV storage not configured' }, 500);
    }

    // Retrieve subscription from KV
    const subscriptionKey = `push_subscription_${userId}`;
    const subscriptionData = await env.page_content.get(subscriptionKey);
    
    if (!subscriptionData) {
      return jsonResponse({ error: 'No subscription found for user' }, 404);
    }

    const subscription = JSON.parse(subscriptionData);
    
    // Prepare push message
    const pushMessage = {
      title: title || 'Nutriin',
      body: body || 'Ново напомняне от Nutriin',
      url: url || '/plan.html',
      icon: icon || '/icon-192x192.png',
      notificationType: notificationType || 'general',
      timestamp: Date.now()
    };

    console.log(`Sending push notification to user ${userId}:`, pushMessage);
    
    // Check if VAPID keys are configured
    if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) {
      console.warn('VAPID keys not configured. Notification not sent.');
      return jsonResponse({ 
        success: false,
        message: 'VAPID keys not configured',
        note: 'Please configure VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY environment variables'
      }, 500);
    }
    
    // Send the push notification using Web Push protocol
    try {
      const response = await sendWebPushNotification(
        subscription,
        JSON.stringify(pushMessage),
        env
      );
      
      if (response.ok || response.status === 201) {
        console.log(`Push notification sent successfully to user ${userId}`);
        return jsonResponse({ 
          success: true,
          message: 'Push notification sent successfully'
        });
      } else {
        console.error(`Push service returned status ${response.status}:`, await response.text());
        return jsonResponse({ 
          success: false,
          message: `Push service error: ${response.status}`,
          statusCode: response.status
        }, 500);
      }
    } catch (pushError) {
      console.error('Error sending push notification:', pushError);
      return jsonResponse({ 
        success: false,
        error: 'Failed to send push notification: ' + pushError.message 
      }, 500);
    }
  } catch (error) {
    console.error('Error in handlePushSend:', error);
    return jsonResponse({ error: 'Failed to process notification request: ' + error.message }, 500);
  }
}

/**
 * Admin: Save notification settings
 * 
 * Saves global notification settings for the system
 * 
 * @param {Request} request - Request with notification settings
 * @param {Object} env - Environment bindings
 * @returns {Promise<Response>} JSON response
 */
async function handleSaveNotificationSettings(request, env) {
  try {
    if (!env.page_content) {
      return jsonResponse({ error: 'KV storage not configured' }, 500);
    }

    const settings = await request.json();
    
    // Validate settings structure
    const validSettings = {
      planRegeneration: settings.planRegeneration !== false
    };

    await env.page_content.put('notification_settings', JSON.stringify(validSettings));
    
    // Update version number to invalidate client cache
    const version = Date.now();
    await env.page_content.put('notification_settings_version', version.toString());
    
    console.log('Notification settings saved with version:', version);
    
    return jsonResponse({ 
      success: true,
      message: 'Настройките за известия са запазени',
      settings: validSettings,
      version: version
    });
  } catch (error) {
    console.error('Error saving notification settings:', error);
    return jsonResponse({ error: 'Failed to save notification settings: ' + error.message }, 500);
  }
}

/**
 * Admin: Get notification settings
 * 
 * Retrieves global notification settings
 * 
 * @param {Request} request - Request object
 * @param {Object} env - Environment bindings
 * @returns {Promise<Response>} JSON response with settings
 */
async function handleGetNotificationSettings(request, env) {
  try {
    if (!env.page_content) {
      return jsonResponse({ error: 'KV storage not configured' }, 500);
    }

    const settingsData = await env.page_content.get('notification_settings');
    
    // Default settings if none exist
    const defaultSettings = {
      planRegeneration: true
    };

    const parsedSettings = settingsData ? JSON.parse(settingsData) : defaultSettings;
    const settings = {
      planRegeneration: parsedSettings.planRegeneration !== false
    };
    
    // Get version from KV or use current timestamp
    const versionData = await env.page_content.get('notification_settings_version');
    const version = versionData ? parseInt(versionData) : Date.now();
    
    return jsonResponse({ 
      success: true,
      settings: settings,
      version: version
    });
  } catch (error) {
    console.error('Error getting notification settings:', error);
    return jsonResponse({ error: 'Failed to get notification settings: ' + error.message }, 500);
  }
}

/**
 * Admin: Get list of subscribed users
 * 
 * Returns list of users who have subscribed to push notifications
 * 
 * @param {Request} request - Request object
 * @param {Object} env - Environment bindings
 * @returns {Promise<Response>} JSON response with subscriptions count
 */
async function handleGetSubscriptions(request, env) {
  try {
    if (!env.page_content) {
      return jsonResponse({ error: 'KV storage not configured' }, 500);
    }

    const listData = await env.page_content.get('push_subscriptions_list');
    const userIds = listData ? JSON.parse(listData) : [];

    return jsonResponse({ 
      success: true,
      userIds,
      count: userIds.length
    });
  } catch (error) {
    console.error('Error getting subscriptions:', error);
    return jsonResponse({ error: 'Failed to get subscriptions: ' + error.message }, 500);
  }
}

/**
 * User: Get user notification preferences
 * 
 * Retrieves notification preferences for a specific user
 * 
 * @param {Request} request - Request object with userId parameter
 * @param {Object} env - Environment bindings
 * @returns {Promise<Response>} JSON response with user preferences
 */
async function handleGetUserNotificationPreferences(request, env) {
  try {
    if (!env.page_content) {
      return jsonResponse({ error: 'KV storage not configured' }, 500);
    }

    const url = new URL(request.url);
    const userId = url.searchParams.get('userId');
    
    if (!userId) {
      return jsonResponse({ error: 'Missing userId parameter' }, 400);
    }

    const preferencesKey = `notification_preferences_${userId}`;
    const preferencesData = await env.page_content.get(preferencesKey);
    
    // Default preferences if none exist
    const defaultPreferences = {
      enabled: true,
      meals: { enabled: true, advanceMinutes: 60 },
      water: { enabled: true },
      sleep: { enabled: true, time: '22:00' },
      activity: { enabled: true, morningTime: '07:00', dayTime: '15:00' },
      supplements: { enabled: true }
    };

    const preferences = preferencesData ? JSON.parse(preferencesData) : defaultPreferences;
    
    return jsonResponse({ 
      success: true,
      preferences: preferences
    });
  } catch (error) {
    console.error('Error getting user notification preferences:', error);
    return jsonResponse({ error: 'Failed to get preferences: ' + error.message }, 500);
  }
}

/**
 * User: Save user notification preferences
 * 
 * Saves notification preferences for a specific user
 * 
 * @param {Request} request - Request with userId and preferences
 * @param {Object} env - Environment bindings
 * @returns {Promise<Response>} JSON response
 */
async function handleSaveUserNotificationPreferences(request, env) {
  try {
    if (!env.page_content) {
      return jsonResponse({ error: 'KV storage not configured' }, 500);
    }

    const { userId, preferences } = await request.json();
    
    if (!userId || !preferences) {
      return jsonResponse({ error: 'Missing userId or preferences' }, 400);
    }

    const preferencesKey = `notification_preferences_${userId}`;
    await env.page_content.put(preferencesKey, JSON.stringify(preferences));
    
    console.log(`Notification preferences saved for user: ${userId}`);
    
    return jsonResponse({ 
      success: true,
      message: 'Preferences saved successfully',
      preferences: preferences
    });
  } catch (error) {
    console.error('Error saving user notification preferences:', error);
    return jsonResponse({ error: 'Failed to save preferences: ' + error.message }, 500);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Social Authentication (Firebase ID Token)
// ─────────────────────────────────────────────────────────────────────────────

// Clock-skew tolerance when validating `iat` (issued-at) in Firebase JWTs.
const FIREBASE_CLOCK_SKEW_TOLERANCE_SECONDS = 300; // 5 minutes

// How long to cache Google's JWKS response in Cloudflare's Cache API.
const JWKS_CACHE_TTL_SECONDS = 3600; // 1 hour – keys rotate ~daily

// Prefix used when minting an internal userId from a Firebase UID for
// the first time.  Stable prefix makes it easy to identify Firebase-sourced
// user IDs in KV and lets existing anonymous IDs (no prefix) coexist.
const FIREBASE_USER_ID_PREFIX = 'fb_';

/**
 * Verify a Firebase ID Token using Google's public JWKS endpoint.
 *
 * Firebase issues JWTs (RS256) signed with Google's private keys; the matching
 * public keys are published at the JWKS URL below.  We use the Web Crypto API
 * so this works natively inside Cloudflare Workers without any npm packages.
 *
 * @param {string} idToken  - Firebase ID token from the frontend
 * @param {object} env      - Worker env (needs FIREBASE_PROJECT_ID)
 * @returns {Promise<{ uid: any, email: any, name: any, picture: any, provider: any }>}
 */
async function verifyFirebaseIdToken(idToken, env) {
  const parts = idToken.split('.');
  if (parts.length !== 3) throw new Error('Malformed JWT');

  // base64url → base64 → string
  const b64decode = (s) => {
    const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.padEnd(b64.length + (4 - b64.length % 4) % 4, '=');
    return JSON.parse(atob(pad));
  };

  const header  = b64decode(parts[0]);
  const payload = b64decode(parts[1]);

  // ── Basic claim validation ───────────────────────────────────────────────
  const now = Math.floor(Date.now() / 1000);
  if (!payload.sub)                                                           throw new Error('Missing uid (sub)');
  if (payload.exp < now)                                                      throw new Error('Token expired');
  if (payload.iat > now + FIREBASE_CLOCK_SKEW_TOLERANCE_SECONDS)             throw new Error('Token issued in the future');
  if (payload.aud !== env.FIREBASE_PROJECT_ID)                               throw new Error('Invalid audience');
  const expectedIss = `https://securetoken.google.com/${env.FIREBASE_PROJECT_ID}`;
  if (payload.iss !== expectedIss)                                           throw new Error('Invalid issuer');

  // ── Fetch Google's public JWKS (with Cache-API caching for perf) ─────────
  const JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
  const jwksRes = await fetch(JWKS_URL, { cf: { cacheTtl: JWKS_CACHE_TTL_SECONDS } });
  if (!jwksRes.ok) throw new Error('Failed to fetch JWKS');
  const { keys } = await jwksRes.json();

  const jwk = keys.find(k => k.kid === header.kid);
  if (!jwk) throw new Error('No matching public key for kid=' + header.kid);

  // ── Import public key and verify signature ───────────────────────────────
  const cryptoKey = await crypto.subtle.importKey(
    'jwk', jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false, ['verify']
  );

  const sigBytes  = Uint8Array.from(
    atob(parts[2].replace(/-/g, '+').replace(/_/g, '/')),
    c => c.charCodeAt(0)
  );
  const dataBytes = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', cryptoKey, sigBytes, dataBytes);
  if (!valid) throw new Error('Invalid JWT signature');

  return {
    uid:      payload.sub,
    email:    payload.email   || null,
    name:     payload.name    || null,
    picture:  payload.picture || null,
    provider: (payload.firebase && payload.firebase.sign_in_provider) || null,
  };
}

/**
 * POST /api/auth/social
 *
 * Exchanges a Firebase ID Token (issued by Firebase Auth after Google Sign-In)
 * for an internal userId stored in KV.
 *
 * Body:   { idToken: "<firebase-id-token>" }
 * Returns { success, userId, uid, email, name, picture, provider }
 */
async function handleSocialAuth(request, env) {
  try {
    if (!env.page_content) {
      return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    }
    if (!env.FIREBASE_PROJECT_ID) {
      return jsonResponse({ error: 'Firebase is not configured on the server (missing FIREBASE_PROJECT_ID secret)' }, 500);
    }

    const body = await request.json();
    const { idToken } = body || {};
    if (!idToken || typeof idToken !== 'string') {
      return jsonResponse({ error: 'Missing or invalid idToken' }, 400);
    }

    // Verify the token with Google's public keys
    let firebaseUser;
    try {
      firebaseUser = await verifyFirebaseIdToken(idToken, env);
    } catch (err) {
      console.warn('Social auth – token verification failed:', err.message);
      return jsonResponse({ error: 'Token verification failed: ' + err.message }, 401);
    }

    const { uid, email, name, picture, provider } = firebaseUser;

    // ── Resolve or create internal userId ────────────────────────────────────
    // Key is auth:{uid} – one stable userId per Google account.
    const kvKey   = `auth:${uid}`;
    const stored  = await env.page_content.get(kvKey);
    let   userId;

    if (stored) {
      userId = JSON.parse(stored).userId;
    } else {
      // First-time login: mint a stable internal id derived from the Firebase uid
      userId = FIREBASE_USER_ID_PREFIX + uid;
      await env.page_content.put(kvKey, JSON.stringify({
        userId,
        uid,
        email,
        name,
        provider,
        createdAt: new Date().toISOString(),
      }));
      console.log(`Social auth – new user created: userId=${userId} provider=${provider}`);
    }

    console.log(`Social auth – login ok: userId=${userId} provider=${provider}`);
    return jsonResponse({ success: true, userId, uid, email, name, picture, provider });
  } catch (error) {
    console.error('Social auth error:', error);
    return jsonResponse({ error: 'Authentication failed: ' + error.message }, 500);
  }
}

function getEffectivePlanUpdatedAt(profile) {
  if (!profile) return null;
  return profile.planUpdatedAt || profile.savedAt || null;
}

async function upsertUserProfilePlan(env, userId, updates) {
  const ttl = userId.startsWith('fb_')
    ? 365 * 24 * 60 * 60
    : 90 * 24 * 60 * 60;
  const existing = (await kvGetJSON(env, `user_profile:${userId}`)) || {};
  const now = new Date().toISOString();
  const profile = {
    ...existing,
    userId,
    plan: updates.plan,
    userData: updates.userData ?? existing.userData ?? {},
    planSource: updates.planSource ?? existing.planSource ?? '',
    savedAt: now,
    planUpdatedAt: updates.planUpdatedAt || now
  };
  if (updates.clientId) profile.clientId = updates.clientId;
  await kvPutJSON(env, `user_profile:${userId}`, profile, ttl);
  // Нов план: следващият преглед — седмица след по-късното от плана и последния преглед
  // (автоматичният — 3 дни след срока). Запис само при нов план (лимитът на KV записите).
  if (profile.planUpdatedAt !== existing.planUpdatedAt) {
    const hist = profile.weeklyAdaptHistory || [];
    const from = Math.max(Date.parse(profile.planUpdatedAt) || 0, Date.parse(hist[hist.length - 1]?.at || 0) || 0);
    await scheduleWeeklyDue(env, userId, from + WEEKLY_CYCLE_MS);
  }
  return profile;
}

/**
 * User: Save user profile (plan + userData) for cross-context restoration
 *
 * Stores the generated diet plan and user data in KV so that it can be
 * retrieved when the PWA is opened after installation (iOS Safari isolates
 * localStorage from the browser context, but cookies are shared).
 *
 * POST /api/user/save-profile
 * Body: { userId, plan, userData }
 */
async function handleSaveUserProfile(request, env) {
  try {
    if (!env.page_content) {
      return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    }

    const { userId, plan, userData, planSource, idToken, clientId } = await request.json();

    if (!userId || !plan) {
      return jsonResponse({ error: 'Missing userId or plan' }, 400);
    }

    // Чужд Firebase профил не може да бъде презаписан.
    const authError = await checkFirebaseOwner(userId, idToken, env, request);
    if (authError) return authError;

    const existingProfile = await kvGetJSON(env, `user_profile:${userId}`);
    const planChanged = !existingProfile?.plan ||
      JSON.stringify(existingProfile.plan) !== JSON.stringify(plan);
    const userDataChanged = JSON.stringify(existingProfile?.userData || {}) !== JSON.stringify(userData || {});
    // Нищо ново — без запис (KV записите са най-ограниченият ресурс в безплатния план).
    if (existingProfile && !planChanged && !userDataChanged && (!clientId || existingProfile.clientId === clientId)) {
      return jsonResponse({ success: true, unchanged: true, planUpdatedAt: existingProfile.planUpdatedAt || existingProfile.savedAt });
    }
    const now = new Date().toISOString();
    const profileData = {
      // Седмичната адаптация, известията, аналитиката и хранителният дневник
      // живеят в същия запис — презаписът на плана не бива да ги изтрива.
      ...(existingProfile || {}),
      userId,
      plan,
      userData: userData || {},
      planSource: planSource || '',
      // clientId links a questionnaire-2 submission to its client record so that
      // plan-pending.html can check plan status when the user logs in on a new device.
      ...(clientId ? { clientId } : {}),
      savedAt: now,
      planUpdatedAt: planChanged
        ? now
        : (existingProfile?.planUpdatedAt || existingProfile?.savedAt || now)
    };

    const ttl = userId.startsWith('fb_')
      ? 365 * 24 * 60 * 60
      :  90 * 24 * 60 * 60;

    const normalizedEmail = normalizeEmail(profileData.userData?.email);
    let resolvedClientId = clientId || '';
    if (!resolvedClientId && normalizedEmail) {
      resolvedClientId = (await findClientByEmail(env, normalizedEmail))?.clientId || '';
    }

    await kvPutJSON(env, `user_profile:${userId}`, profileData, ttl);

    if (normalizedEmail) {
      try {
        const syncResult = await syncPlanToEmailCanonicalStore(env, {
          email: normalizedEmail,
          ...(planChanged && plan ? { plan } : {}),
          userData: profileData.userData,
          userId,
          clientId: resolvedClientId || profileData.clientId || '',
          requireApproval: planChanged && profileData.planSource === 'questionnaire2',
        });
        if (syncResult?.clientId && !profileData.clientId) {
          profileData.clientId = syncResult.clientId;
          await kvPutJSON(env, `user_profile:${userId}`, profileData, ttl);
        }
      } catch (e) {
        console.warn(`Failed to sync profile for ${userId}:`, e.message);
      }
    }

    console.log(`User profile saved for restore: ${userId}`);
    return jsonResponse({ success: true, planUpdatedAt: profileData.planUpdatedAt });
  } catch (error) {
    console.error('Error saving user profile:', error);
    return jsonResponse({ error: 'Failed to save user profile: ' + error.message }, 500);
  }
}

/**
 * POST /api/enrichment
 * Body: { userId, idToken?, facts?: Fact[], emoeat?: object }
 * Слива новите факти в user_profile.enrichment и казва какво ниво на
 * преизчисляване предизвикват. Промените влизат със седмичния преглед;
 * тези за безопасност (изследвания) се маркират за специалиста веднага.
 */
async function handleEnrichmentSubmit(request, env) {
  try {
    if (!env.page_content) return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    const body = await request.json();
    const { userId, idToken } = body || {};
    if (!userId) return jsonResponse({ error: 'Missing userId' }, 400);
    const authError = await checkFirebaseOwner(userId, idToken, env, request);
    if (authError) return authError;

    // 14 дни × ~15 вида от устройствата се побират в едно изпращане.
    const incoming = Array.isArray(body.facts) ? body.facts.slice(0, 500) : [];
    if (body.emoeat && typeof body.emoeat === 'object') {
      incoming.push({ kind: 'emoeat', value: body.emoeat, at: new Date().toISOString(), source: 'emoeat' });
    }
    const facts = incoming.map(normalizeFact).filter(Boolean);
    if (!facts.length) return jsonResponse({ error: 'Няма валидни данни' }, 400);

    return jsonResponse(await ingestEnrichmentFacts(env, userId, facts));
  } catch (error) {
    console.error('Error saving enrichment:', error);
    return jsonResponse({ error: 'Failed to save enrichment: ' + error.message }, 500);
  }
}

/**
 * Нови факти → профил: сливане, AI обобщение при нужда, ниво на
 * преизчисляване, картон на специалиста. Общо за /api/enrichment и за
 * прибирането на пратка от модул (/api/handoff/claim).
 * @param {{ source?: string }} [meta] откъде идват (за картона)
 */
async function ingestEnrichmentFacts(env, userId, facts, meta = {}) {
  const profile = (await kvGetJSON(env, `user_profile:${userId}`)) || { userId };
  const prevStore = profile.enrichment || { facts: [] };
  const nextStore = { ...prevStore, facts: mergeFacts(prevStore.facts, facts), updatedAt: new Date().toISOString() };
  // Нищо ново (същите факти от повторна синхронизация) — без записи в KV.
  const unchanged = JSON.stringify(nextStore.facts) === JSON.stringify(mergeFacts(prevStore.facts, []));
  const base = normalizeQuestionnaireData({ ...(profile.userData || {}) });
  const prevData = applyEnrichment(JSON.parse(JSON.stringify(base)), prevStore);
  let nextData = applyEnrichment(JSON.parse(JSON.stringify(base)), nextStore);
  // Седмичното AI обобщение на данните от устройствата — то също влиза в
  // нивото на преизчисляване (може да предложи промяна в менюто).
  const essence = nextData._enrichment?.essence;
  if (!unchanged && digestDue(essence, prevStore.digest)) {
    const digest = await buildHealthDigest(env, nextData);
    if (digest) {
      nextStore.digest = digest;
      nextData = applyEnrichment(JSON.parse(JSON.stringify(base)), nextStore);
    }
  }
  const change = recalcLevel(prevData, nextData);
  const urgent = isUrgent(nextData._enrichment)
    && JSON.stringify(nextData._enrichment?.safety || {}) !== JSON.stringify(prevData._enrichment?.safety || {});
  nextStore.pendingLevel = Math.max(Number(prevStore.pendingLevel) || 0, change.level);
  nextStore.lastChange = { ...change, urgent, at: nextStore.updatedAt };
  profile.enrichment = nextStore;
  if (meta.source) profile.moduleSources = { ...(profile.moduleSources || {}), [meta.source]: nextStore.updatedAt };

  const ttl = String(userId).startsWith('fb_') ? 365 * 24 * 60 * 60 : 90 * 24 * 60 * 60;
  if (!unchanged) await kvPutJSON(env, `user_profile:${userId}`, profile, ttl);
  // Безопасността не чака седмичния преглед: менюто се сглобява наново веднага.
  let rebuiltNow = false;
  if (!unchanged && profile.plan?.weekPlan && needsSafetyRebuild(change, urgent) && env.PLAN_QUEUE) {
    try {
      const jobId = crypto.randomUUID();
      await env.PLAN_QUEUE.send({ jobId, type: 'safety_rebuild', payload: { userId, reasons: change.reasons } }, { contentType: 'json' });
      rebuiltNow = true;
    } catch (e) {
      console.warn('[SafetyRebuild] не е пуснат:', e.message);
    }
  }
  // Клиентският картон: есенцията от данните винаги; при безопасност — и сигнал,
  // който специалистът вижда, без да чака прегледа.
  if (profile.clientId && !unchanged) {
    try {
      const client = await kvGetJSON(env, `client:${profile.clientId}`);
      if (client) {
        const text = profileContextText(nextData._enrichment);
        client.healthEssence = text ? { text, at: nextStore.updatedAt, sources: nextData._enrichment?.essence?.sources || [] } : null;
        // Откъде е дошъл клиентът и кои модули е минал — за специалиста и за отчета на насочванията.
        if (profile.moduleSources) client.moduleSources = profile.moduleSources;
        if (urgent) {
          client.enrichmentAlert = { at: nextStore.updatedAt, reasons: change.reasons, cautions: nextData._enrichment?.hints?.cautions || [] };
        }
        await kvPutJSON(env, `client:${profile.clientId}`, client, null);
      }
    } catch (e) {
      console.warn('[Enrichment] client card update failed:', e.message);
    }
  }
  return {
    success: true,
    level: change.level,
    reasons: change.reasons,
    urgent,
    appliesAt: rebuiltNow ? 'now' : urgent ? 'specialist' : (change.level > 0 ? 'weekly' : 'next_voice'),
    derived: publicEnrichmentView(nextData._enrichment),
    reanalysis: profile.userData ? reanalysisOf(profile.userData, nextStore) : null,
  };
}

/**
 * POST /api/enrichment/resolve — Body: { userId, idToken?, questionId, answer }
 * Отговор на въпрос за разминаване между източниците. Приема се само въпрос,
 * който в момента е отворен за клиента, и само един от предложените отговори.
 */
async function handleEnrichmentResolve(request, env) {
  try {
    if (!env.page_content) return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    const { userId, idToken, questionId, answer } = await request.json();
    if (!userId) return jsonResponse({ error: 'Missing userId' }, 400);
    const authError = await checkFirebaseOwner(userId, idToken, env, request);
    if (authError) return authError;
    const profile = await kvGetJSON(env, `user_profile:${userId}`);
    if (!profile?.enrichment?.facts?.length) return jsonResponse({ error: 'Няма какво да се уточнява' }, 404);
    const base = normalizeQuestionnaireData({ ...(profile.userData || {}) });
    const data = applyEnrichment(JSON.parse(JSON.stringify(base)), profile.enrichment);
    let q = (data._enrichment?.crossCheck?.questions || []).find(x => x.id === questionId);
    if (!q) {
      // Промяна на вече даден отговор: въпросът, какъвто би бил без него.
      const without = { ...profile.enrichment, facts: profile.enrichment.facts.filter(f => !(f.kind === 'resolution' && f.key === questionId)) };
      q = (applyEnrichment(JSON.parse(JSON.stringify(base)), without)._enrichment?.crossCheck?.questions || []).find(x => x.id === questionId);
    }
    if (!q) return jsonResponse({ error: 'Въпросът вече не е актуален' }, 409);
    if (!q.options.some(o => o.value === answer)) return jsonResponse({ error: 'Непознат отговор' }, 400);
    const fact = normalizeFact({ kind: 'resolution', key: q.id, value: answer, at: new Date().toISOString() });
    if (!fact) return jsonResponse({ error: 'Невалиден въпрос' }, 400);
    return jsonResponse(await ingestEnrichmentFacts(env, userId, [fact]));
  } catch (error) {
    console.error('resolve failed:', error);
    return jsonResponse({ error: 'Не успяхме да запишем отговора.' }, 500);
  }
}

/* ── Пратки от модулите (EmoEat, AIRIS) → Nutriin ─────────────────────
 * Еднопосочно: модулът оставя обобщение и получава линк; Nutriin прибира
 * пратката в профила само със съгласие. Към модулите не се връща нищо от
 * Nutriin — отговорите съдържат само това, което модулът е изпратил.
 */

const HANDOFF_PREFIX = 'handoff:';
const NUTRIPLAN_SITE = 'https://nutriin.app';

function newHandoffToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const HANDOFF_TOKEN_RE = /^[A-Za-z0-9_-]{32}$/;

async function readHandoff(env, token) {
  if (!HANDOFF_TOKEN_RE.test(String(token || ''))) return null;
  return kvGetJSON(env, HANDOFF_PREFIX + token);
}

/** Презаписва пратката със същия краен срок (KV не пази остатъка от TTL сам). */
async function touchHandoff(env, token, rec) {
  const left = HANDOFF_TTL_SEC - Math.floor((Date.now() - Date.parse(rec.createdAt || 0)) / 1000);
  if (left > 60) await kvPutJSON(env, HANDOFF_PREFIX + token, rec, left);
}

const HANDOFF_RECENT_KEY = 'handoff_recent';

/** Последните 30 прибрани пратки — за таблото в админа (име, модул, нов или съществуващ клиент). */
async function rememberHandoffClaim(env, entry) {
  try {
    const list = (await kvGetJSON(env, HANDOFF_RECENT_KEY)) || [];
    await kvPutJSON(env, HANDOFF_RECENT_KEY, [entry, ...list].slice(0, 30), null);
  } catch (e) {
    console.warn('[handoff] recent list skipped:', e.message);
  }
}

/**
 * Броячи по модул и месец — фунията на насочванията:
 * created (клик в модула) → opened (страницата в Nutriin) → plan (първи план
 * с данните) → claimed (данните са в профила).
 */
async function countHandoff(env, source, event) {
  try {
    const key = `handoff_stats:${source}:${new Date().toISOString().slice(0, 7)}`;
    const stats = (await kvGetJSON(env, key)) || {};
    stats[event] = (stats[event] || 0) + 1;
    await kvPutJSON(env, key, stats, 400 * 24 * 60 * 60);
  } catch (e) {
    console.warn('[handoff] stats skipped:', e.message);
  }
}

/** POST /api/handoff — Body: пратката на модула. Отговор: { token, url } — линкът към Nutriin. */
async function handleHandoffCreate(request, env) {
  try {
    if (!env.page_content) return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    const text = await request.text();
    if (text.length > HANDOFF_MAX_BYTES) return jsonResponse({ error: 'Пратката е твърде голяма.' }, 413);
    let raw;
    try { raw = JSON.parse(text); } catch (_) { return jsonResponse({ error: 'Невалиден JSON' }, 400); }
    const h = normalizeHandoff(raw);
    if (!h) return jsonResponse({ error: 'Непознат модул или празен резултат' }, 400);
    const token = newHandoffToken();
    await kvPutJSON(env, HANDOFF_PREFIX + token, { h, createdAt: new Date().toISOString() }, HANDOFF_TTL_SEC);
    await countHandoff(env, h.source, 'created');
    return jsonResponse({ success: true, token, url: `${NUTRIPLAN_SITE}/handoff.html?t=${token}`, expiresInDays: HANDOFF_TTL_SEC / 86400 });
  } catch (error) {
    console.error('handoff create failed:', error);
    return jsonResponse({ error: 'Не успяхме да подготвим прехвърлянето.' }, 500);
  }
}

/* ── Пренасяне на сесията между домейните ───────────────────────────────
 * biocode.website / eatologix.com → nutriin.app (EmoEat → emoeat.app): браузърът пази паметта
 * (localStorage) по домейн, затова при пренасочването тя се качва еднократно под
 * случаен ключ за 10 минути и новият домейн я прибира веднага (i18n.js). Ключът е в
 * хеша на адреса (не стига до сървърите), прибира се веднъж и се изтрива.
 */
const SESSION_MOVE_PREFIX = 'session_move:';
const SESSION_MOVE_TTL_SEC = 600;
const SESSION_MOVE_MAX_BYTES = 4 * 1024 * 1024;
const SESSION_MOVE_FROM = /^https:\/\/(www\.)?(biocode\.website|eatologix\.com)$/i; // старите адреси → nutriin.app

/** POST /api/session/move — Body: { data: { ключ: стойност } } от biocode.website / nutriin.app. */
async function handleSessionMoveCreate(request, env) {
  try {
    if (!env.page_content) return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    if (!SESSION_MOVE_FROM.test(request.headers.get('Origin') || '')) return jsonResponse({ error: 'forbidden' }, 403);
    const text = await request.text();
    if (text.length > SESSION_MOVE_MAX_BYTES) return jsonResponse({ error: 'too_large' }, 413);
    let body;
    try { body = JSON.parse(text); } catch (_) { return jsonResponse({ error: 'Невалиден JSON' }, 400); }
    const data = body?.data && typeof body.data === 'object' && !Array.isArray(body.data) ? body.data : null;
    const entries = data ? Object.entries(data).filter(([k, v]) => typeof k === 'string' && k.length <= 200 && typeof v === 'string') : [];
    if (!entries.length) return jsonResponse({ error: 'empty' }, 400);
    const token = newHandoffToken();
    await kvPutJSON(env, SESSION_MOVE_PREFIX + token, { data: Object.fromEntries(entries), at: new Date().toISOString() }, SESSION_MOVE_TTL_SEC);
    return jsonResponse({ success: true, token });
  } catch (error) {
    console.error('session move create failed:', error);
    return jsonResponse({ error: 'failed' }, 500);
  }
}

/** POST /api/session/move/claim — Body: { token }. Връща паметта веднъж и я изтрива. */
async function handleSessionMoveClaim(request, env) {
  try {
    if (!env.page_content) return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    const { token } = await request.json();
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(String(token || ''))) return jsonResponse({ error: 'bad_token' }, 400);
    const key = SESSION_MOVE_PREFIX + token;
    const rec = await kvGetJSON(env, key);
    if (!rec?.data) return jsonResponse({ error: 'expired' }, 404);
    await env.page_content.delete(key);
    return jsonResponse({ success: true, data: rec.data });
  } catch (error) {
    return jsonResponse({ error: 'Невалидна заявка' }, 400);
  }
}

/** POST /api/handoff/peek — Body: { token }. Какво носи пратката + попълване на въпросника. */
async function handleHandoffPeek(request, env) {
  try {
    const { token } = await request.json();
    const rec = await readHandoff(env, token);
    if (!rec?.h) return jsonResponse({ error: 'Линкът е изтекъл или вече е използван.' }, 404);
    if (!rec.openedAt) {
      rec.openedAt = new Date().toISOString();
      await touchHandoff(env, token, rec);
      await countHandoff(env, rec.h.source, 'opened');
    }
    return jsonResponse({
      success: true,
      source: rec.h.source,
      preview: handoffPreview(rec.h),
      prefill: prefillFor(rec.h),
    });
  } catch (error) {
    return jsonResponse({ error: 'Невалидна заявка' }, 400);
  }
}

/** POST /api/handoff/claim — Body: { token, userId, idToken? }. Прибира пратката в профила и я изтрива. */
async function handleHandoffClaim(request, env) {
  try {
    if (!env.page_content) return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    const { token, userId, idToken } = await request.json();
    if (!userId) return jsonResponse({ error: 'Missing userId' }, 400);
    const authError = await checkFirebaseOwner(userId, idToken, env, request);
    if (authError) return authError;
    const rec = await readHandoff(env, token);
    if (!rec?.h) return jsonResponse({ error: 'Линкът е изтекъл или вече е използван.' }, 404);
    const facts = handoffToFacts(rec.h).map(normalizeFact).filter(Boolean);
    if (!facts.length) return jsonResponse({ error: 'Няма данни за добавяне' }, 400);
    const result = await ingestEnrichmentFacts(env, userId, facts, { source: rec.h.source });
    await env.page_content.delete(HANDOFF_PREFIX + token);
    await countHandoff(env, rec.h.source, 'claimed');
    const profile = await kvGetJSON(env, `user_profile:${userId}`).catch(() => null);
    await rememberHandoffClaim(env, {
      source: rec.h.source,
      at: new Date().toISOString(),
      createdAt: rec.createdAt,
      // Нов клиент — дошъл е с пратката през въпросника и първият му план я е ползвал.
      newClient: !!rec.planAt,
      name: String(profile?.userData?.name || '').slice(0, 60),
      clientId: profile?.clientId || '',
    });
    return jsonResponse({ ...result, source: rec.h.source });
  } catch (error) {
    console.error('handoff claim failed:', error);
    return jsonResponse({ error: 'Не успяхме да добавим данните.' }, 500);
  }
}

/** Пратката по време на първото генериране: само чете — прибирането е отделно и със съгласие. */
async function handoffFactsForGeneration(env, token) {
  try {
    const rec = await readHandoff(env, token);
    if (!rec?.h) return [];
    if (!rec.planAt) {
      rec.planAt = new Date().toISOString();
      await touchHandoff(env, token, rec);
      await countHandoff(env, rec.h.source, 'plan');
    }
    return handoffToFacts(rec.h).map(normalizeFact).filter(Boolean);
  } catch (_) {
    return [];
  }
}

const HANDOFF_SOURCES = ['emoeat', 'airis', 'daotslabna', 'lifeprotocols', 'xbstudio'];

/** GET /api/admin/handoff-stats?months=12 — фунията по модул и месец + последните насочени клиенти. */
async function handleAdminHandoffStats(request, env) {
  try {
    const url = new URL(request.url);
    const count = Math.max(1, Math.min(24, parseInt(url.searchParams.get('months') || '12', 10) || 12));
    const now = new Date();
    const months = Array.from({ length: count }, (_, i) => {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (count - 1 - i), 1));
      return d.toISOString().slice(0, 7);
    });
    const sources = {};
    await Promise.all(HANDOFF_SOURCES.map(async (src) => {
      const rows = await Promise.all(months.map(m => kvGetJSON(env, `handoff_stats:${src}:${m}`).catch(() => null)));
      sources[src] = Object.fromEntries(months.map((m, i) => [m, {
        created: rows[i]?.created || 0, opened: rows[i]?.opened || 0, plan: rows[i]?.plan || 0, claimed: rows[i]?.claimed || 0,
      }]));
    }));
    const recent = (await kvGetJSON(env, HANDOFF_RECENT_KEY)) || [];
    return jsonResponse({ success: true, months, sources, recent });
  } catch (error) {
    console.error('handoff stats failed:', error);
    return jsonResponse({ error: 'Не успяхме да заредим насочванията.' }, 500);
  }
}

const DEFAULT_LAB_EXTRACTION_PROMPT = `Прочети лабораторния резултат на изображението и върни САМО валиден JSON (без markdown):
{"date":"YYYY-MM-DD или null","markers":[{"key":"","printedName":"","value":0,"unit":"","refLow":null,"refHigh":null,"confidence":0}]}

Позволени стойности за key (всички други показатели пропусни):
glucose — глюкоза (кръвна захар) на гладно; hba1c — гликиран хемоглобин HbA1c; ldl — LDL холестерол; hdl — HDL холестерол; tchol — общ холестерол; tg — триглицериди; uric — пикочна киселина; ferritin — феритин; hgb — хемоглобин; vitd — 25-OH витамин D; b12 — витамин B12; alt — АЛАТ/ALT; ggt — GGT; tsh — TSH; egfr — eGFR; potassium — калий.

Правила:
- value е числото точно както е отпечатано (десетичната запетая става точка).
- unit е единицата точно както е отпечатана (напр. mmol/L, mg/dL, %, U/L, ng/mL).
- refLow/refHigh — референтните граници от бланката, ако ги има; иначе null.
- date — датата на вземане на пробата, ако се вижда.
- confidence под 0.7, ако цифрата не се чете ясно.
- Не тълкувай резултатите и не давай съвети.`;

/**
 * POST /api/enrichment/extract-labs
 * Body: { userId, idToken?, imageData, mimeType }
 * Разчита показателите от снимка/PDF и ги връща за потвърждение — нищо не се
 * записва, докато клиентът не провери стойностите (POST /api/enrichment).
 */
/** Claude чете документа, ако има ключ; при грешка → null и извикващият минава на досегашния път (Gemini). */
async function readWithClaude(env, fn, args) {
  if (!claudeReaderAvailable(env)) return null;
  try {
    const { result, usd } = await fn(env, args);
    await addSpend(env, usd, { notify: adminSpendNotify(env) });
    return result;
  } catch (e) {
    console.warn('[document-reader] Claude failed, fallback:', e.message);
    return null;
  }
}

async function handleLabExtract(request, env) {
  try {
    const { userId, idToken, imageData, mimeType } = await request.json();
    if (!userId) return jsonResponse({ error: 'Missing userId' }, 400);
    const authError = await checkFirebaseOwner(userId, idToken, env, request);
    if (authError) return authError;
    if (!imageData) return jsonResponse({ error: 'Липсва файл с изследването.' }, 400);

    const isPdf = mimeType === 'application/pdf';
    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    const effectiveMime = isPdf ? 'application/pdf' : (allowed.includes(mimeType) ? mimeType : 'image/jpeg');
    const base64Data = String(imageData).startsWith('data:') ? String(imageData).slice(String(imageData).indexOf(',') + 1) : String(imageData);
    if ((base64Data.length * 3) / 4 > 15 * 1024 * 1024) {
      return jsonResponse({ error: 'Файлът е твърде голям (до 15 MB).' }, 400);
    }
    const prompt = (await getCustomPrompt(env, 'admin_lab_extraction_prompt')) || DEFAULT_LAB_EXTRACTION_PROMPT;
    // Claude (снимка и PDF директно, JSON по схема); без ключ или при грешка — досегашният път.
    let parsed = await readWithClaude(env, readLabsWithClaude, { prompt, base64: base64Data, mimeType: effectiveMime });
    if (!parsed) {
      let response;
      if (isPdf) {
        if (!env.GEMINI_API_KEY) {
          return jsonResponse({ error: 'PDF не се поддържа — качи снимка на страницата с резултатите.' }, 415);
        }
        const config = await getAdminConfig(env);
        response = await callGeminiVision(env, prompt, base64Data, effectiveMime, config.visionProvider === 'google' && config.visionModelName ? config.visionModelName : DEFAULT_GEMINI_PLAN_MODEL, 2000, config.visionThinkingBudget ?? AI_TASKS.lab_extraction.thinking);
      } else {
        response = await callAIModelWithVision(env, prompt, base64Data, effectiveMime, 2000, 'lab_extraction');
      }
      parsed = parseAIResponse(response) || {};
    }
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(parsed.date || '')) ? parsed.date : null;
    const markers = (Array.isArray(parsed.markers) ? parsed.markers : [])
      .filter(m => m && LAB_MARKERS[m.key])
      .map(m => ({
        key: m.key,
        label: LAB_MARKERS[m.key].label,
        printedName: String(m.printedName || '').slice(0, 60),
        value: Number(String(m.value).replace(',', '.')),
        unit: String(m.unit || LAB_MARKERS[m.key].unit).slice(0, 20),
        refLow: Number.isFinite(Number(m.refLow)) && m.refLow !== null ? Number(m.refLow) : null,
        refHigh: Number.isFinite(Number(m.refHigh)) && m.refHigh !== null ? Number(m.refHigh) : null,
        confidence: Math.max(0, Math.min(1, Number(m.confidence) || 0)),
      }))
      .filter(m => Number.isFinite(m.value));
    return jsonResponse({ success: true, date, markers, markersCatalog: LAB_MARKERS });
  } catch (error) {
    console.error('Error extracting labs:', error);
    return jsonResponse({ error: 'Не успяхме да прочетем изследването. Опитай с по-ясна снимка.' }, 500);
  }
}

const DEFAULT_DEVICE_EXTRACTION_PROMPT = `На изображението е екран от приложение или уред за здраве (везна с анализ на тялото, смарт часовник или гривна, Samsung Health, Garmin, Fitbit, Zepp, Mi Fitness, апарат за кръвно, глюкомер, приложение за хранене). Прочети измерванията и върни САМО валиден JSON (без markdown):
{"date":"YYYY-MM-DD или null","readings":[{"kind":"","key":null,"value":0,"value2":null,"unit":"","date":"YYYY-MM-DD или null","confidence":0}]}

Позволени стойности за kind (всичко друго пропусни):
weight — тегло; body_fat — телесни мазнини %; muscle_mass — мускулна маса (кг); visceral_fat — висцерални мазнини (индекс); body_water — вода в тялото %; steps — крачки за деня; active_kcal — активни калории; workout — минути тренировка за деня; sleep — сън (часове за нощта); resting_hr — пулс в покой; hrv — HRV (ms); intake — приети калории за деня; water — изпита вода (литри); bp — кръвно налягане (value = систолно, value2 = диастолно); glucose — кръвна захар (key: "morning" ако е на гладно/сутрин, "peak" ако е след хранене, иначе "any").

Правила:
- value е числото точно както е показано (десетичната запетая става точка); unit — както е показана (kg, lb, %, mmol/L, mg/dL, ч, мин, ml, l).
- Ако екранът показва няколко дни (списък или история), върни по един запис на ден с неговата дата в "date".
- Сън, показан като „7 ч 30 мин“, става value 7.5 с unit "ч".
- Средни стойности за седмица/месец НЕ са дневни измервания — пропусни ги.
- confidence под 0.7, ако цифрата не се чете ясно.
- Не тълкувай и не давай съвети.`;

/**
 * POST /api/enrichment/extract-device
 * Body: { userId, idToken?, imageData, mimeType }
 * Общият вход за всяко приложение или уред без пряка връзка: снимка или
 * екранна снимка → разчетени измервания за потвърждение. Нищо не се записва
 * без потвърждение (POST /api/enrichment, source „device_photo“).
 */
async function handleDeviceExtract(request, env) {
  try {
    const { userId, idToken, imageData, mimeType } = await request.json();
    if (!userId) return jsonResponse({ error: 'Missing userId' }, 400);
    const authError = await checkFirebaseOwner(userId, idToken, env, request);
    if (authError) return authError;
    if (!imageData) return jsonResponse({ error: 'Липсва снимка.' }, 400);
    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    const effectiveMime = allowed.includes(mimeType) ? mimeType : 'image/jpeg';
    const base64Data = String(imageData).startsWith('data:') ? String(imageData).slice(String(imageData).indexOf(',') + 1) : String(imageData);
    if ((base64Data.length * 3) / 4 > 10 * 1024 * 1024) {
      return jsonResponse({ error: 'Снимката е твърде голяма (до 10 MB).' }, 400);
    }
    const prompt = (await getCustomPrompt(env, 'admin_device_extraction_prompt')) || DEFAULT_DEVICE_EXTRACTION_PROMPT;
    const response = await callAIModelWithVision(env, prompt, base64Data, effectiveMime, 2000, 'device_extraction');
    const parsed = parseAIResponse(response) || {};
    const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
    const date = isDate(parsed.date) ? parsed.date : null;
    const readings = (Array.isArray(parsed.readings) ? parsed.readings : [])
      .filter(r => r && DEVICE_KINDS[r.kind])
      .slice(0, 60)
      .map(r => ({
        kind: r.kind,
        key: r.kind === 'glucose' && ['morning', 'peak', 'any'].includes(r.key) ? r.key : undefined,
        label: DEVICE_KINDS[r.kind].label,
        value: Number(String(r.value).replace(',', '.')),
        value2: r.value2 != null ? Number(String(r.value2).replace(',', '.')) : undefined,
        unit: String(r.unit || DEVICE_KINDS[r.kind].unit).slice(0, 12),
        date: isDate(r.date) ? r.date : date,
        confidence: Math.max(0, Math.min(1, Number(r.confidence) || 0)),
      }))
      .filter(r => Number.isFinite(r.value));
    return jsonResponse({ success: true, date, readings, kindsCatalog: publicDeviceKinds() });
  } catch (error) {
    console.error('Error extracting device data:', error);
    return jsonResponse({ error: 'Не успяхме да прочетем снимката. Опитай с по-ясна екранна снимка.' }, 500);
  }
}

/**
 * POST /api/enrichment/assess-document
 * Body: { userId, idToken?, imageData?, mimeType?, text?, note? }
 * Друг документ (епикриза, писмо, рецепта, алергологичен тест, бележка) →
 * AI преценява дали и как засяга плана. Нищо не се записва: клиентът
 * проверява предложението и го потвърждава (POST /api/enrichment, kind „document“).
 */
async function handleDocumentAssess(request, env) {
  try {
    const { userId, idToken, imageData, mimeType, text, note } = await request.json();
    if (!userId) return jsonResponse({ error: 'Missing userId' }, 400);
    const authError = await checkFirebaseOwner(userId, idToken, env, request);
    if (authError) return authError;
    const plain = String(text || '').trim().slice(0, 12000);
    if (!imageData && !plain) return jsonResponse({ error: 'Добави файл или текст.' }, 400);

    const profile = await kvGetJSON(env, `user_profile:${userId}`);
    const data = applyEnrichment(normalizeQuestionnaireData({ ...(profile?.userData || {}) }), profile?.enrichment || { facts: [] });
    const brief = [
      profileBrief(compileProfile(data || {})),
      data?.medicationsDetails ? `лекарства: ${[].concat(data.medicationsDetails).join(', ')}` : '',
    ].filter(Boolean).join('\n');
    const template = await requireKvPrompt(env, 'admin_document_assessment_prompt');
    const prompt = Object.entries({
      profileSummary: brief,
      note: String(note || '').trim().slice(0, 500) || 'няма',
      text: plain || 'виж приложения файл',
      clinicalList: describeCodes(VOCABULARY.clinical),
      exclusionsList: describeCodes(VOCABULARY.exclusions),
    }).reduce((t, [k, v]) => t.split(`{${k}}`).join(String(v)), String(template));

    let response;
    let parsedDoc = null;
    if (imageData) {
      const isPdf = mimeType === 'application/pdf';
      const allowed = ['image/jpeg', 'image/png', 'image/webp'];
      const effectiveMime = isPdf ? 'application/pdf' : (allowed.includes(mimeType) ? mimeType : 'image/jpeg');
      const base64Data = String(imageData).startsWith('data:') ? String(imageData).slice(String(imageData).indexOf(',') + 1) : String(imageData);
      if ((base64Data.length * 3) / 4 > 15 * 1024 * 1024) return jsonResponse({ error: 'Файлът е твърде голям (до 15 MB).' }, 400);
      parsedDoc = await readWithClaude(env, assessDocumentWithClaude, { prompt, base64: base64Data, mimeType: effectiveMime });
      if (parsedDoc) { /* Claude прочете документа */ } else if (isPdf) {
        if (!env.GEMINI_API_KEY) return jsonResponse({ error: 'PDF не се поддържа — качи снимка на страницата.' }, 415);
        const config = await getAdminConfig(env);
        response = await callGeminiVision(env, prompt, base64Data, effectiveMime, config.visionProvider === 'google' && config.visionModelName ? config.visionModelName : DEFAULT_GEMINI_PLAN_MODEL, 2500, config.visionThinkingBudget ?? AI_TASKS.document_image.thinking);
      } else {
        response = await callAIModelWithVision(env, prompt, base64Data, effectiveMime, 2500, 'document_image');
      }
    } else {
      parsedDoc = await readWithClaude(env, assessDocumentWithClaude, { prompt });
      if (!parsedDoc) response = await callAIModel(env, prompt, 2500, 'document_assessment', null, data, null);
    }
    const parsed = parsedDoc || parseAIResponse(response) || {};
    const value = normalizeDocumentValue(parsed);
    const known = new Set(compileProfile(data || {}).clinical);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(parsed.date || '')) ? parsed.date : null;
    return jsonResponse({
      success: true,
      relevant: parsed.relevant !== false && !!value,
      isLabReport: parsed.isLabReport === true,
      date,
      // Вече известните състояния не се предлагат отново.
      assessment: value ? { ...value, clinical: value.clinical.filter(c => !known.has(c)) } : null,
      planChanges: (Array.isArray(parsed.planChanges) ? parsed.planChanges : []).map(x => String(x || '').trim().slice(0, 240)).filter(Boolean).slice(0, 4),
      labels: codeMeanings([...VOCABULARY.clinical, ...VOCABULARY.exclusions]),
    });
  } catch (error) {
    console.error('Error assessing document:', error);
    return jsonResponse({ error: 'Не успяхме да прочетем документа. Опитай с по-ясна снимка или въведи текста.' }, 500);
  }
}

/** Видовете измервания за избор в прегледа на клиента. */
function publicDeviceKinds() {
  return Object.fromEntries(Object.entries(DEVICE_KINDS).map(([k, v]) => [k, { label: v.label, unit: v.unit, two: !!v.range2 }]));
}

/**
 * POST /api/enrichment/delete — Body: { userId, idToken?, kinds?: string[], documentIds?: string[] }
 * Изтрива данните от обогатяването (всички или по вид). Промяната влиза в
 * плана със следващия преглед, както и при добавяне.
 */
async function handleEnrichmentDelete(request, env) {
  try {
    if (!env.page_content) return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    const { userId, idToken, kinds, documentIds } = await request.json();
    if (!userId) return jsonResponse({ error: 'Missing userId' }, 400);
    const authError = await checkFirebaseOwner(userId, idToken, env, request);
    if (authError) return authError;
    const profile = await kvGetJSON(env, `user_profile:${userId}`);
    if (!profile?.enrichment) return jsonResponse({ success: true, removed: 0 });
    const before = profile.enrichment.facts?.length || 0;
    const only = Array.isArray(kinds) && kinds.length ? new Set(kinds) : null;
    // Един документ — по id; иначе по вид или всичко.
    const docIds = Array.isArray(documentIds) && documentIds.length ? new Set(documentIds.map(String)) : null;
    const facts = docIds
      ? (profile.enrichment.facts || []).filter(f => !(f.kind === 'document' && docIds.has(f.key)))
      : only ? (profile.enrichment.facts || []).filter(f => !only.has(f.kind)) : [];
    profile.enrichment = { ...profile.enrichment, facts, updatedAt: new Date().toISOString(), pendingLevel: Math.max(Number(profile.enrichment.pendingLevel) || 0, 1) };
    // Без данни от устройства няма и обобщение от тях — нито в профила, нито в картона.
    const hasDeviceFacts = facts.some(f => DEVICE_KINDS[f.kind]);
    if (!hasDeviceFacts) delete profile.enrichment.digest;
    const ttl = String(userId).startsWith('fb_') ? 365 * 24 * 60 * 60 : 90 * 24 * 60 * 60;
    await kvPutJSON(env, `user_profile:${userId}`, profile, ttl);
    // Картонът: текстът се смята наново — EmoEat, AIRIS и тестовете от сайтове остават, ако не са изтрити.
    if (profile.clientId) {
      try {
        const client = await kvGetJSON(env, `client:${profile.clientId}`);
        if (client) {
          const d = facts.length ? applyEnrichment(normalizeQuestionnaireData({ ...(profile.userData || {}) }), profile.enrichment)?._enrichment : null;
          const text = d ? profileContextText(d) : '';
          client.healthEssence = text ? { text, at: profile.enrichment.updatedAt, sources: d?.essence?.sources || [] } : null;
          await kvPutJSON(env, `client:${profile.clientId}`, client, null);
        }
      } catch (e) {
        console.warn('[Enrichment] client card cleanup failed:', e.message);
      }
    }
    return jsonResponse({ success: true, removed: before - facts.length });
  } catch (error) {
    return jsonResponse({ error: 'Failed to delete enrichment: ' + error.message }, 500);
  }
}

// ── Профили в облака (device-links.js): Fitbit, Oura, Withings, Strava ──────
// Токенът е в link:{userId}:{provider} — само на сървъра, клиентът не го вижда.

/** Синхронизация най-често веднъж на 3 часа за доставчик (лимитите на API-тата). */
const LINK_SYNC_MIN_MS = 3 * 60 * 60 * 1000;
const LINK_TTL = 365 * 24 * 60 * 60;
/** Къде може да върне браузърът след вход при доставчика. */
const LINK_RETURN_HOSTS = ['biocode.website', 'www.biocode.website', 'nutriin.app', 'www.nutriin.app', 'nutriin.eu', 'www.nutriin.eu', 'eatologix.com', 'www.eatologix.com', 'emoeat.app', 'www.emoeat.app', 'irismap.app', 'www.irismap.app', 'radilovk.github.io', 'localhost', '127.0.0.1'];

function linkRedirectUri(request, provider) {
  return `${new URL(request.url).origin}/api/links/callback/${provider}`;
}

function safeReturnTo(raw) {
  try {
    const u = new URL(String(raw || ''));
    return ['https:', 'http:'].includes(u.protocol) && LINK_RETURN_HOSTS.includes(u.hostname) ? u.toString() : null;
  } catch (_) { return null; }
}

async function linkStatus(env, userId) {
  const enabled = enabledProviders(env);
  const out = [];
  for (const id of enabled) {
    const link = await kvGetJSON(env, `link:${userId}:${id}`);
    out.push({ id, name: LINK_PROVIDERS[id].name, linked: !!link, syncedAt: link?.syncedAt || null, error: link?.error || null });
  }
  return out;
}

/** Тегли и записва данните от един доставчик. */
async function syncLink(env, userId, provider, link, now = new Date()) {
  try {
    const { facts, link: next } = await linkPullFacts(fetch, env, provider, link, now);
    const clean = facts.map(f => normalizeFact({ ...f, source: provider, status: 'confirmed' })).filter(Boolean);
    await kvPutJSON(env, `link:${userId}:${provider}`, { ...next, syncedAt: now.toISOString(), error: null }, LINK_TTL);
    if (!clean.length) return { provider, facts: 0 };
    const res = await ingestEnrichmentFacts(env, userId, clean, { source: provider });
    return { provider, facts: clean.length, level: res.level, derived: res.derived, reanalysis: res.reanalysis };
  } catch (e) {
    console.warn(`[Links] ${provider} sync failed:`, e.message);
    await kvPutJSON(env, `link:${userId}:${provider}`, { ...link, error: e.message.slice(0, 200), errorAt: now.toISOString() }, LINK_TTL);
    return { provider, error: e.message };
  }
}

/**
 * Фоново (cron): всички свързани профили, на които е дошло времето. До 40 на
 * пускане — останалите влизат в следващото.
 */
async function syncAllLinks(env, now = new Date()) {
  if (!env.page_content || !enabledProviders(env).length) return 0;
  let done = 0;
  let cursor;
  do {
    const page = await env.page_content.list({ prefix: 'link:', cursor });
    for (const { name } of page.keys) {
      const parts = name.split(':');
      const provider = parts.pop();
      const userId = parts.slice(1).join(':');
      if (!userId || !enabledProviders(env).includes(provider)) continue;
      const link = await kvGetJSON(env, name);
      const last = Date.parse(link?.syncedAt || link?.errorAt || 0) || 0;
      if (!link || now.getTime() - last < LINK_SYNC_MIN_MS) continue;
      await syncLink(env, userId, provider, link, now);
      if (++done >= 40) return done;
    }
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  return done;
}

/**
 * GET /api/admin/links-status — за админа: кои доставчици са включени, какво
 * им трябва (адрес за връщане, ключове), колко клиенти са свързани и с грешка.
 */
async function handleAdminLinksStatus(request, env) {
  try {
    const enabled = new Set(enabledProviders(env));
    const stats = Object.fromEntries(LINK_SOURCES.map(id => [id, { linked: 0, errors: 0, lastSync: null }]));
    let cursor;
    let read = 0;
    do {
      const page = await env.page_content.list({ prefix: 'link:', cursor });
      for (const { name } of page.keys) {
        const provider = name.split(':').pop();
        if (!stats[provider]) continue;
        stats[provider].linked++;
        if (read++ >= 500) continue;
        const link = await kvGetJSON(env, name);
        if (link?.error) stats[provider].errors++;
        if (link?.syncedAt && (!stats[provider].lastSync || link.syncedAt > stats[provider].lastSync)) stats[provider].lastSync = link.syncedAt;
      }
      cursor = page.list_complete ? null : page.cursor;
    } while (cursor);
    return jsonResponse({
      success: true,
      providers: LINK_SOURCES.map(id => {
        const p = LINK_PROVIDERS[id];
        return {
          id, name: p.name, enabled: enabled.has(id), console: p.console, scope: p.scope,
          redirectUri: linkRedirectUri(request, id),
          secrets: [`${p.env}_CLIENT_ID`, `${p.env}_CLIENT_SECRET`],
          ...stats[id],
        };
      }),
    });
  } catch (error) {
    return jsonResponse({ error: 'Failed to read link status: ' + error.message }, 500);
  }
}

/** POST /api/links/providers — Body: { userId, idToken? } → кои доставчици са включени и свързани. */
async function handleLinksProviders(request, env) {
  try {
    const { userId, idToken } = await request.json();
    if (!userId) return jsonResponse({ success: true, providers: enabledProviders(env).map(id => ({ id, name: LINK_PROVIDERS[id].name, linked: false })) });
    const authError = await checkFirebaseOwner(userId, idToken, env, request);
    if (authError) return authError;
    return jsonResponse({ success: true, providers: await linkStatus(env, userId) });
  } catch (error) {
    return jsonResponse({ error: 'Failed to list providers: ' + error.message }, 500);
  }
}

/** POST /api/links/start — Body: { userId, idToken?, provider, returnTo? } → { url } за вход при доставчика. */
async function handleLinksStart(request, env) {
  try {
    if (!env.page_content) return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    const { userId, idToken, provider, returnTo } = await request.json();
    if (!userId) return jsonResponse({ error: 'Missing userId' }, 400);
    if (!enabledProviders(env).includes(provider)) return jsonResponse({ error: 'Доставчикът не е наличен' }, 400);
    const authError = await checkFirebaseOwner(userId, idToken, env, request);
    if (authError) return authError;
    const state = randomToken(24);
    const { url, verifier } = await linkAuthorizeUrl(env, provider, { redirectUri: linkRedirectUri(request, provider), state });
    const back = safeReturnTo(returnTo);
    // Без адрес за връщане = от приложението: страницата за успех отваря APK-то обратно.
    await kvPutJSON(env, `link_state:${state}`, { userId, provider, verifier, returnTo: back, fromApp: !back }, 600);
    return jsonResponse({ success: true, url });
  } catch (error) {
    return jsonResponse({ error: 'Failed to start link: ' + error.message }, 500);
  }
}

/** Отваря приложението на Android от браузъра (входният екран на APK-то). */
const APP_INTENT_URL = 'intent:#Intent;action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;package=com.biocode.nutriplan;end';

function linkResultPage(ok, title, text, fromApp = false) {
  const esc = v => String(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const html = `<!doctype html><html lang="bg"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Nutriin</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:system-ui,sans-serif;background:#EEFDFC;color:#032E36}
main{max-width:360px;padding:32px 24px;text-align:center}h1{font-size:22px;margin:12px 0 8px}p{color:#335;line-height:1.5}.i{font-size:44px;color:${ok ? '#05737D' : '#B45309'}}
a{display:inline-block;margin-top:16px;padding:12px 20px;border-radius:12px;background:#05737D;color:#fff;text-decoration:none}</style></head>
<body><main><div class="i">${ok ? '✓' : '!'}</div><h1>${esc(title)}</h1><p>${esc(text)}</p><a id="back" href="${fromApp ? APP_INTENT_URL : 'https://nutriin.app/index.html?app=1&tab=profile'}">Обратно в Nutriin</a></main>
${fromApp ? `<script>setTimeout(function(){location.href=${JSON.stringify(APP_INTENT_URL)};},${ok ? 600 : 2500});</script>` : ''}</body></html>`;
  return new Response(html, { status: ok ? 200 : 400, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

/** GET /api/links/callback/:provider — доставчикът връща кода за вход. */
async function handleLinksCallback(request, env, provider) {
  const url = new URL(request.url);
  const state = url.searchParams.get('state') || '';
  const code = url.searchParams.get('code') || '';
  const pending = state ? await kvGetJSON(env, `link_state:${state}`) : null;
  if (!pending || pending.provider !== provider) return linkResultPage(false, 'Връзката не е завършена', 'Заявката е изтекла. Опитай отново от профила в Nutriin.');
  await env.page_content.delete(`link_state:${state}`).catch(() => {});
  const back = (status) => {
    if (!pending.returnTo) return null;
    const u = new URL(pending.returnTo);
    u.searchParams.set('linked', provider);
    u.searchParams.set('link_status', status);
    return Response.redirect(u.toString(), 302);
  };
  if (!code) return back('denied') || linkResultPage(false, 'Достъпът не е разрешен', 'Профилът не е свързан. Може да опиташ отново по всяко време.', pending.fromApp);
  try {
    const token = await linkExchangeCode(fetch, env, provider, { code, redirectUri: linkRedirectUri(request, provider), verifier: pending.verifier });
    const link = { ...token, linkedAt: new Date().toISOString() };
    await kvPutJSON(env, `link:${pending.userId}:${provider}`, link, LINK_TTL);
    await syncLink(env, pending.userId, provider, link);
    return back('ok') || linkResultPage(true, `${LINK_PROVIDERS[provider].name} е свързан`, 'Данните за последните 14 дни са в профила и оттук нататък се обновяват сами.', pending.fromApp);
  } catch (e) {
    console.warn('[Links] callback failed:', e.message);
    return back('error') || linkResultPage(false, 'Връзката не успя', e.message, pending.fromApp);
  }
}

/** POST /api/links/sync — Body: { userId, idToken?, force? } → тегли от всички свързани доставчици. */
async function handleLinksSync(request, env) {
  try {
    if (!env.page_content) return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    const { userId, idToken, force } = await request.json();
    if (!userId) return jsonResponse({ error: 'Missing userId' }, 400);
    const authError = await checkFirebaseOwner(userId, idToken, env, request);
    if (authError) return authError;
    const now = new Date();
    /** @type {Record<string, any>[]} */
    const results = [];
    for (const id of enabledProviders(env)) {
      const link = await kvGetJSON(env, `link:${userId}:${id}`);
      if (!link) continue;
      const last = Date.parse(link.syncedAt || link.errorAt || 0) || 0;
      if (!force && now.getTime() - last < LINK_SYNC_MIN_MS) { results.push({ provider: id, skipped: true }); continue; }
      results.push(await syncLink(env, userId, id, link, now));
    }
    const lastWithData = results.filter(r => r.derived).pop();
    return jsonResponse({ success: true, results, derived: lastWithData?.derived || null, reanalysis: lastWithData?.reanalysis || null, providers: await linkStatus(env, userId) });
  } catch (error) {
    return jsonResponse({ error: 'Failed to sync links: ' + error.message }, 500);
  }
}

/** POST /api/links/disconnect — Body: { userId, idToken?, provider } → маха връзката и данните от нея. */
async function handleLinksDisconnect(request, env) {
  try {
    if (!env.page_content) return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    const { userId, idToken, provider } = await request.json();
    if (!userId) return jsonResponse({ error: 'Missing userId' }, 400);
    if (!LINK_SOURCES.includes(provider)) return jsonResponse({ error: 'Непознат доставчик' }, 400);
    const authError = await checkFirebaseOwner(userId, idToken, env, request);
    if (authError) return authError;
    await env.page_content.delete(`link:${userId}:${provider}`);
    const profile = await kvGetJSON(env, `user_profile:${userId}`);
    let removed = 0;
    if (profile?.enrichment?.facts) {
      const facts = profile.enrichment.facts.filter(f => f.source !== provider);
      removed = profile.enrichment.facts.length - facts.length;
      if (removed) {
        profile.enrichment = { ...profile.enrichment, facts, updatedAt: new Date().toISOString(), pendingLevel: Math.max(Number(profile.enrichment.pendingLevel) || 0, 1) };
        if (!facts.some(f => DEVICE_KINDS[f.kind])) delete profile.enrichment.digest;
        const ttl = String(userId).startsWith('fb_') ? 365 * 24 * 60 * 60 : 90 * 24 * 60 * 60;
        await kvPutJSON(env, `user_profile:${userId}`, profile, ttl);
      }
    }
    return jsonResponse({ success: true, removed, providers: await linkStatus(env, userId) });
  } catch (error) {
    return jsonResponse({ error: 'Failed to disconnect: ' + error.message }, 500);
  }
}

/** POST /api/enrichment/get — Body: { userId, idToken? } */
async function handleEnrichmentGet(request, env) {
  try {
    if (!env.page_content) return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    const { userId, idToken } = await request.json();
    if (!userId) return jsonResponse({ error: 'Missing userId' }, 400);
    const authError = await checkFirebaseOwner(userId, idToken, env, request);
    if (authError) return authError;
    const profile = await kvGetJSON(env, `user_profile:${userId}`);
    const store = profile?.enrichment || { facts: [] };
    const sex = profile?.userData?.gender === 'Мъж' ? 'M' : profile?.userData?.gender === 'Жена' ? 'F' : 'X';
    return jsonResponse({
      success: true,
      // applyEnrichment — с отговорите на клиента, за да има и сверката (въпросите за разминаванията);
      // deriveEnrichment сам не я прави.
      derived: publicEnrichmentView(
        applyEnrichment(normalizeQuestionnaireData({ ...(profile?.userData || {}) }), store)?._enrichment
        || deriveEnrichment(store, new Date(), sex),
      ),
      sources: [...new Set((store.facts || []).map(f => f.source))],
      lastChange: store.lastChange || null,
      pendingLevel: Number(store.pendingLevel) || 0,
      reanalysis: profile?.userData ? reanalysisOf(profile.userData, store) : null,
      markers: LAB_MARKERS,
      deviceKinds: publicDeviceKinds(),
      moduleSources: profile?.moduleSources || {},
      daily: cloudDaily(store.facts),
    });
  } catch (error) {
    return jsonResponse({ error: 'Failed to load enrichment: ' + error.message }, 500);
  }
}

/**
 * Крачките и сънят по дни от облачните връзки (Huawei, Fitbit, Oura, Withings) за
 * последните 21 дни — телефонът ги ползва, за да не пита за движение и сън в
 * дни, които гривната вече е измерила (activity-tracker.js, health-sync.js).
 * Health Connect и броячът на телефона са локални и не се връщат.
 * Тренировките (минути по ден) отговарят на „Тренира ли днес?“ за деня.
 * @returns {{ steps: Record<string, number>, sleep: Record<string, number>, workouts: Record<string, { min: number, slot: string|null }> }}
 */
function cloudDaily(facts, now = Date.now()) {
  const from = now - 21 * 86400000;
  const out = { steps: {}, sleep: {}, workouts: {} };
  const kinds = { steps: 'steps', sleep: 'sleep', workout: 'workouts' };
  for (const f of facts || []) {
    if (!LINK_SOURCES.includes(f?.source) || !kinds[f.kind]) continue;
    const t = Date.parse(f.at);
    if (!(t >= from) || !(Number(f.value) > 0)) continue;
    const day = String(f.at).slice(0, 10);
    const box = out[kinds[f.kind]];
    // Две връзки за един ден — по-голямото (гривната е носена по-дълго от другото).
    if (f.kind === 'workout') {
      // Тренировките: минути и частта от деня (ако устройството я дава).
      const prev = box[day];
      box[day] = { min: Math.max(prev?.min || 0, Number(f.value)), slot: prev?.slot || f.slot || null };
      continue;
    }
    box[day] = Math.max(box[day] || 0, Number(f.value));
  }
  return out;
}

/**
 * Анализът наново с всички данни — за страницата „Анализ“ и профила.
 * Енергията (BMR, калории, макроси) остава от плана: клиентът я пази локално.
 */
function reanalysisOf(userData, store) {
  try {
    const base = normalizeQuestionnaireData({ ...(userData || {}) });
    const sex = base.gender === 'Мъж' ? 'M' : base.gender === 'Жена' ? 'F' : 'X';
    const enriched = store?.facts?.length ? applyEnrichment(JSON.parse(JSON.stringify(base)), store) : base;
    return reanalyze(base, enriched, {}, sex);
  } catch (e) {
    console.warn('[reanalysis] skipped:', e.message);
    return null;
  }
}

/** Какво клиентът вижда за обогатяването — без суровите факти. */
function publicEnrichmentView(d) {
  if (!d) return null;
  return {
    overrides: d.overrides || {},
    checkin: d.checkin || {},
    labs: d.labs || [],
    supplements: d.supplements || [],
    cautions: d.hints?.cautions || [],
    reasons: d.reasons || [],
    emoeat: d.voice ? { archetype: d.voice.archetype, at: d.voice.at } : null,
    essence: d.essence || null,
    digest: d.digest || null,
    // Готовият текст за чата на клиента (същият като в картона на специалиста).
    essenceText: profileContextText(d),
    iris: d.iris ? { at: d.iris.at, focus: d.iris.focus } : null,
    documents: d.documents || [],
    // Сверка: какво е потвърдено от два източника и кои разминавания чакат отговор.
    hypotheses: d.crossCheck?.hypotheses || [],
    questions: d.crossCheck?.questions || [],
    // Обичайните крачки, с които е сметнат планът (медиана за 4 седмици, с отговора „трайно/временно“) —
    // телефонът сравнява деня с тях (activity-tracker.js → baselineSteps).
    activity: d.activity ? { steps: d.activity.steps, source: d.activity.source, shift: d.activity.shift || null } : null,
  };
}

/**
 * Допълнителният профил в един кратък текст — устройства, EmoEat, AIRIS, документи.
 * Същият текст отива в картона на специалиста и в контекста на чата.
 */
function profileContextText(d) {
  if (!d) return '';
  const v = d.voice;
  const emo = v && (v.archetype || v.intensity)
    ? `емоционален профил (EmoEat):${[v.archetype ? `архетип ${v.archetype}` : '', v.intensity ? `интензитет ${v.intensity}` : '', v.drivers?.length ? `двигатели ${v.drivers.join(', ')}` : '', v.realNeed ? `реална нужда ${v.realNeed}` : ''].filter(Boolean).join(', ')}`
    : '';
  return [essenceText(d.essence, d.digest), emo, irisText(d.iris), siteQuizText(d.siteQuiz), documentsText(d.documents), crossCheckText(d.crossCheck)].filter(Boolean).join(' | ').slice(0, 3600);
}

const DEFAULT_HEALTH_DIGEST_PROMPT = `Ти си диетолог. Данни от устройствата на клиента (часовник, гривна, везна, апарат за кръвно, глюкомер, приложения) за последните седмици, вече обобщени:
{essence}

Цел на клиента: {goal}. Дневен прием по плана: {kcal} kcal.

Върни САМО валиден JSON (без markdown):
{"insights":["..."],"coachNote":"...","approach":[]}

- insights: до 4 кратки изречения на български, които клиентът чете в приложението. Говори му директно на „ти“ („крачките ти“, „яж“), никога за него („клиентът“, „да се следи“). Всяко свързва конкретно число с конкретно действие в храненето или режима. Без повторение на числата без извод.
- coachNote: 1–3 изречения само за диетолога и чат асистента (клиентът не ги вижда) — най-важното от данните и какво да се следи.
- approach: 0–2 кода само от списъка, и само ако данните ясно го оправдават: {approachList}
- Не променяй калориите, не поставяй диагнози, не коментирай лекарства. Ако данните са нормални — кажи го кратко.`;

/** AI обобщение на есенцията; при грешка или празен отговор — null (планът работи и без него). */
async function buildHealthDigest(env, data) {
  try {
    const e = data?._enrichment?.essence;
    if (!e) return null;
    const template = (await getCustomPrompt(env, 'admin_health_digest_prompt')) || DEFAULT_HEALTH_DIGEST_PROMPT;
    const vars = {
      essence: JSON.stringify({ metrics: e.metrics, signals: (e.signals || []).map(s => s.text) }),
      goal: String(data.goal || 'не е посочена').slice(0, 80),
      kcal: String(data.planKcal || data.dailyCalories || 'не е изчислен'),
      approachList: Object.entries(DIGEST_APPROACH).map(([k, v]) => `${k} (${v})`).join(', '),
    };
    const prompt = Object.entries(vars).reduce((t, [k, v]) => t.split(`{${k}}`).join(v), String(template));
    const response = await callAIModel(env, prompt, 700, 'health_digest', null, data, null);
    return normalizeDigest(parseAIResponse(response));
  } catch (error) {
    console.warn('[Enrichment] health digest skipped:', error.message);
    return null;
  }
}

/**
 * GET /api/user/check-account?email=...
 * Lightweight check whether an email already has a plan (for auth gate before replacement).
 */
async function handleCheckAccountEmail(request, env) {
  try {
    if (!env.page_content) {
      return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    }

    const url = new URL(request.url);
    const email = normalizeEmail(url.searchParams.get('email'));
    if (!email) {
      return jsonResponse({ error: 'Missing email' }, 400);
    }

    const matched = await findClientByEmail(env, email);
    if (!matched) {
      return jsonResponse({
        exists: false,
        hasPlan: false,
        hasActivatedPlan: false,
        requiresAuth: false,
        planStatus: 'none',
      });
    }

    const clientData = matched.clientData;
    const hasPlan = Boolean(clientData.plan);
    const hasActivatedPlan = clientData.planStatus === 'activated';
    const requiresAuth = hasPlan || hasActivatedPlan || Boolean(clientData.planActivatedAt);

    return jsonResponse({
      exists: true,
      hasPlan,
      hasActivatedPlan,
      requiresAuth,
      planStatus: clientData.planStatus || 'none',
      clientId: matched.clientId,
    });
  } catch (error) {
    console.error('Error checking account email:', error);
    return jsonResponse({ error: 'Failed to check account: ' + error.message }, 500);
  }
}

/**
 * Lightweight plan version probe — returns only planUpdatedAt (no full plan payload).
 * Optional ?v=localPlanUpdatedAt skips work when client is already current.
 * Clients call at most once per calendar day on first app open.
 *
 * GET /api/user/plan-version?userId=fb_xxx
 */
async function handleGetPlanVersion(request, env) {
  try {
    if (!env.page_content) {
      return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    }

    const url = new URL(request.url);
    let resolvedUserId = (url.searchParams.get('userId') || '').trim();
    if (!resolvedUserId) {
      return jsonResponse({ error: 'Missing userId' }, 400);
    }

    let verifiedEmail = '';
    if (resolvedUserId.startsWith('fb_') && env.FIREBASE_PROJECT_ID) {
      const authHeader = request.headers.get('Authorization') || '';
      const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
      if (idToken) {
        try {
          const firebaseUser = await verifyFirebaseIdToken(idToken, env);
          verifiedEmail = normalizeEmail(firebaseUser.email);
          if ('fb_' + firebaseUser.uid !== resolvedUserId) {
            return jsonResponse({ error: 'Token does not match userId' }, 403);
          }
        } catch (_) {
          return jsonResponse({ error: 'Invalid Firebase ID token' }, 401);
        }
      }
    }

    let profile = await kvGetJSON(env, `user_profile:${resolvedUserId}`);
    // Планът от въпросника е записан по имейла (user_profile:<email>), а входът е с fb_… — както в
    // /api/user/profile, профилът се намира по имейла. Само по имейла от проверения токен.
    if (!profile?.plan && verifiedEmail) {
      const emailIndex = await getEmailIndex(env, verifiedEmail);
      if (emailIndex?.userId && emailIndex.userId !== resolvedUserId) {
        const canonical = await kvGetJSON(env, `user_profile:${emailIndex.userId}`);
        if (canonical?.plan) { profile = canonical; resolvedUserId = emailIndex.userId; }
      }
    }
    if (!profile?.plan) {
      return jsonResponse({ found: false }, 404);
    }

    if (!isPlanEditingAllowed({
      userId: resolvedUserId,
      clientId: profile.clientId,
      email: profile.userData?.email,
    })) {
      return planEditingBlockedResponse();
    }

    const releasedProfile = await applyWeeklyReleaseIfDue(env, profile, resolvedUserId);
    // Пропуснатият седмичен преглед тръгва, когато клиентът отвори приложението (без задача по разписание).
    await runOverdueWeeklyFor(env, resolvedUserId).catch(e => console.warn('[AutoWeekly] on open:', e.message));
    const planUpdatedAt = getEffectivePlanUpdatedAt(releasedProfile);
    const clientVersion = (url.searchParams.get('v') || '').trim();
    if (clientVersion && planUpdatedAt && clientVersion >= planUpdatedAt) {
      return jsonResponse({
        found: true,
        upToDate: true,
        planUpdatedAt,
        ...(releasedProfile.weeklyAdaptNotice ? { weeklyAdaptNotice: releasedProfile.weeklyAdaptNotice } : {}),
      });
    }

    return jsonResponse({
      found: true,
      planUpdatedAt,
      ...(releasedProfile.weeklyAdaptNotice ? { weeklyAdaptNotice: releasedProfile.weeklyAdaptNotice } : {}),
    });
  } catch (error) {
    console.error('Error getting plan version:', error);
    return jsonResponse({ error: 'Failed to get plan version: ' + error.message }, 500);
  }
}

/**
 * User: Get user profile (plan + userData) for cross-context restoration
 *
 * Called by the PWA on first launch when localStorage is empty but the
 * np_uid cookie (set by the browser before installation) is present.
 *
 * GET /api/user/profile?userId=XXX
 */
async function handleGetUserProfile(request, env) {
  try {
    if (!env.page_content) {
      return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
    }

    const url = new URL(request.url);
    let resolvedUserId = url.searchParams.get('userId');

    if (!resolvedUserId) {
      return jsonResponse({ error: 'Missing userId' }, 400);
    }

    // Verify the Firebase ID token when the caller is authenticated as a Firebase user.
    // This prevents one user from reading another user's profile.
    // Only attempt verification when FIREBASE_PROJECT_ID is configured; without it
    // verifyFirebaseIdToken always throws "Invalid audience" causing unnecessary 401s.
    if (resolvedUserId.startsWith('fb_') && env.FIREBASE_PROJECT_ID) {
      const authHeader = request.headers.get('Authorization') || '';
      const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
      if (idToken) {
        try {
          const firebaseUser = await verifyFirebaseIdToken(idToken, env);
          if ('fb_' + firebaseUser.uid !== resolvedUserId) {
            return jsonResponse({ error: 'Token does not match userId' }, 403);
          }
        } catch (_) {
          return jsonResponse({ error: 'Invalid Firebase ID token' }, 401);
        }
      }
    }

    const requestedEmail = normalizeEmail(url.searchParams.get('email'));

    let profile = await kvGetJSON(env, `user_profile:${resolvedUserId}`);

    if (requestedEmail) {
      const emailIndex = await getEmailIndex(env, requestedEmail);
      if (emailIndex?.userId && emailIndex.userId !== resolvedUserId) {
        const canonicalProfile = await kvGetJSON(env, `user_profile:${emailIndex.userId}`);
        if (canonicalProfile?.plan) {
          profile = canonicalProfile;
          resolvedUserId = emailIndex.userId;
        }
      }
      if (!profile?.plan && emailIndex?.clientId) {
        const clientData = await kvGetJSON(env, `client:${emailIndex.clientId}`);
        if (clientData?.plan) {
          profile = {
            userId: emailIndex.userId || resolvedUserId,
            plan: clientData.plan,
            userData: clientData.answers || {},
            planSource: clientData.planStatus === 'activated' ? '' : 'questionnaire2',
            clientId: emailIndex.clientId,
            savedAt: new Date().toISOString(),
            planUpdatedAt: clientData.planUpdatedAt || clientData.planActivatedAt || new Date().toISOString(),
          };
          if (emailIndex.userId) resolvedUserId = emailIndex.userId;
        }
      }
    }

    if (!profile && requestedEmail) {
      const matchedClient = await findClientByEmail(env, requestedEmail);
      if (matchedClient) {
        const clientData = matchedClient.clientData;
        if (resolvedUserId && clientData.userId !== resolvedUserId) {
          clientData.userId = resolvedUserId;
          await kvPutJSON(env, `client:${matchedClient.clientId}`, clientData, null);
        }
        profile = {
          userId: resolvedUserId || clientData.userId || '',
          plan: clientData.plan || null,
          userData: clientData.answers || {},
          planSource: clientData.planStatus === 'activated' ? '' : 'questionnaire2',
          clientId: matchedClient.clientId,
          savedAt: new Date().toISOString(),
          planUpdatedAt: clientData.planUpdatedAt || clientData.planActivatedAt || new Date().toISOString()
        };
        const ttl = resolvedUserId && resolvedUserId.startsWith('fb_')
          ? 365 * 24 * 60 * 60
          : 90 * 24 * 60 * 60;
        if (resolvedUserId) {
          await kvPutJSON(env, `user_profile:${resolvedUserId}`, profile, ttl);
        }
      }
    }

    if (!profile) {
      return jsonResponse({ found: false }, 404);
    }

    // Questionnaire-2 plans are pending only until the admin activates the matching
    // client record.  Older profile entries can remain stuck with
    // planSource="questionnaire2"; normalize them here so fresh APK installs do
    // not send approved users back to the questionnaire/pending flow.
    let planSource = profile.planSource || '';
    let clientId = profile.clientId || '';
    if (planSource === 'questionnaire2') {
      let linkedClient = null;
      if (clientId) {
        linkedClient = await kvGetJSON(env, `client:${clientId}`);
      }

      // Pending replacement on the linked client — never fall back to an older activated plan.
      if (linkedClient?.planStatus === 'pending') {
        if (linkedClient.plan) profile.plan = linkedClient.plan;
        profile.planUpdatedAt = linkedClient.planUpdatedAt || profile.planUpdatedAt;
        if (clientId) profile.clientId = clientId;
      } else {
        let activatedClient = linkedClient;

        if (activatedClient?.planStatus !== 'activated' && profile.userData?.email) {
          const wantedEmail = String(profile.userData.email).trim().toLowerCase();
          const clientIds = await kvGetJSON(env, 'clients_list') || [];
          for (const id of clientIds.slice(0, 500)) {
            const clientData = await kvGetJSON(env, `client:${id}`);
            if (!clientData) continue;
            if (clientData.planStatus !== 'activated' || !clientData.plan) continue;
            if (clientData.planReplacementPending) continue;
            const clientEmail = String(clientData.answers?.email || '').trim().toLowerCase();
            if (clientEmail === wantedEmail) {
              activatedClient = clientData;
              clientId = id;
              break;
            }
          }
        }

        if (activatedClient?.planStatus === 'activated' && !activatedClient.planReplacementPending) {
          if (activatedClient.plan) profile.plan = activatedClient.plan;
          profile.planSource = '';
          if (clientId) profile.clientId = clientId;
          planSource = '';
          await kvPutJSON(env, `user_profile:${resolvedUserId}`, profile, null);
        } else if (clientId) {
          profile.clientId = clientId;
        }
      }
    }

    profile = await applyWeeklyReleaseIfDue(env, profile, resolvedUserId);

    if (!isPlanEditingAllowed({
      userId: resolvedUserId,
      clientId: profile.clientId || clientId,
      email: profile.userData?.email || requestedEmail,
    }) && (profile.plan || profile.clientId || planSource === 'questionnaire2')) {
      return planEditingBlockedResponse();
    }

    const planUpdatedAt = getEffectivePlanUpdatedAt(profile);

    return jsonResponse({
      found: true,
      plan: profile.plan,
      userData: profile.userData,
      planSource,
      planUpdatedAt,
      ...(profile.weeklyAdaptNotice ? { weeklyAdaptNotice: profile.weeklyAdaptNotice } : {}),
      ...(clientId ? { clientId } : {})
    });
  } catch (error) {
    console.error('Error getting user profile:', error);
    return jsonResponse({ error: 'Failed to get user profile: ' + error.message }, 500);
  }
}

/**
 * Admin: Send AI assistant message to user
 * 
 * Sends a notification to a user as if it came from the AI assistant
 * 
 * @param {Request} request - Request with userId and message
 * @param {Object} env - Environment bindings
 * @returns {Promise<Response>} JSON response
 */
async function handleAdminSendMessage(request, env) {
  try {
    const { userId, message } = await request.json();
    
    if (!userId || !message) {
      return jsonResponse({ error: 'Missing userId or message' }, 400);
    }

    if (!env.page_content) {
      return jsonResponse({ error: 'KV storage not configured' }, 500);
    }

    // Send notification to user by calling handlePushSend directly
    const pushPayload = {
      userId: userId,
      title: 'Съобщение от Nutriin',
      body: message,
      url: '/plan.html',
      notificationType: 'chat'
    };

    // Create a new request for handlePushSend
    const url = new URL(request.url);
    url.pathname = '/api/push/send';
    const sendRequest = new Request(url.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(pushPayload)
    });

    const response = await handlePushSend(sendRequest, env);
    const result = await response.json();
    
    if (result.success) {
      console.log(`Admin message sent to user ${userId}: ${message}`);
      return jsonResponse({ 
        success: true,
        message: 'Съобщението беше изпратено успешно'
      });
    } else {
      return jsonResponse({ 
        success: false,
        error: result.error || result.message
      }, 500);
    }
  } catch (error) {
    console.error('Error sending admin message:', error);
    return jsonResponse({ error: 'Failed to send message: ' + error.message }, 500);
  }
}

/**
 * Admin: Get notification templates
 * 
 * Retrieves customizable notification templates
 * 
 * @param {Request} request - Request object
 * @param {Object} env - Environment bindings
 * @returns {Promise<Response>} JSON response with templates
 */
async function handleGetNotificationTemplates(request, env) {
  try {
    if (!env.page_content) {
      return jsonResponse({ error: 'KV storage not configured' }, 500);
    }

    const templatesData = await env.page_content.get('notification_templates');
    
    // Default templates
    const defaultTemplates = {
      meals: {
        breakfast: { title: 'Време за закуска', body: 'Започни деня си със здравословна закуска 🍳', time: '08:00' },
        lunch: { title: 'Време за обяд', body: 'Време е за твоя здравословен обяд 🥗', time: '13:00' },
        dinner: { title: 'Време за вечеря', body: 'Не забравяй вечерята си 🍽️', time: '19:00' },
        snack: { title: 'Време за междинна закуска', body: 'Време е за здравословна междинна закуска 🍎', time: '10:30' }
      },
      water: {
        title: 'Време за вода',
        body: 'Не забравяй да пиеш вода! 💧',
        frequency: 2
      },
      sleep: {
        title: 'Време за сън',
        body: 'Подготви се за почивка. Добър сън е важен за здравето ти! 😴',
        time: '22:00'
      },
      activity: {
        morning: { title: 'Сутрешна активност', body: 'Започни деня с лека физическа активност! 🏃', time: '07:00' },
        day: { title: 'Време за движение', body: 'Направи кратка разходка или упражнения! 🚶', time: '15:00' }
      },
      supplements: {
        title: 'Хранителни добавки',
        body: 'Не забравяй да приемеш твоите хранителни добавки 💊',
        times: []
      }
    };

    const templates = templatesData ? JSON.parse(templatesData) : defaultTemplates;
    
    // Get version from KV or use current timestamp
    const versionData = await env.page_content.get('notification_templates_version');
    const version = versionData ? parseInt(versionData) : Date.now();
    
    return jsonResponse({ 
      success: true,
      templates: templates,
      version: version
    });
  } catch (error) {
    console.error('Error getting notification templates:', error);
    return jsonResponse({ error: 'Failed to get templates: ' + error.message }, 500);
  }
}

/**
 * Admin: Save notification templates
 * 
 * Saves customizable notification templates
 * 
 * @param {Request} request - Request with templates
 * @param {Object} env - Environment bindings
 * @returns {Promise<Response>} JSON response
 */
async function handleSaveNotificationTemplates(request, env) {
  try {
    if (!env.page_content) {
      return jsonResponse({ error: 'KV storage not configured' }, 500);
    }

    const { templates } = await request.json();
    
    if (!templates) {
      return jsonResponse({ error: 'Missing templates' }, 400);
    }

    await env.page_content.put('notification_templates', JSON.stringify(templates));
    
    // Update version number to invalidate client cache
    const version = Date.now();
    await env.page_content.put('notification_templates_version', version.toString());
    
    console.log('Notification templates saved with version:', version);
    
    return jsonResponse({ 
      success: true,
      message: 'Шаблоните за известия са запазени',
      templates: templates,
      version: version
    });
  } catch (error) {
    console.error('Error saving notification templates:', error);
    return jsonResponse({ error: 'Failed to save templates: ' + error.message }, 500);
  }
}

/**
 * Helper to create JSON response with optional cache control
 * @param {Object} data - Response data
 * @param {number} status - HTTP status code
 * @param {Object} options - Optional settings { cacheControl: string }
 */

// ─── Email Template (plan ready) ───

/**
 * Read the plan-ready email template from KV.
 * Falls back to DEFAULT_EMAIL_TEMPLATE if not found.
 */
async function getEmailTemplate(env) {
  if (!env.page_content) return DEFAULT_EMAIL_TEMPLATE;
  try {
    const raw = await env.page_content.get('email_template_plan_ready');
    if (raw) return Object.assign({}, DEFAULT_EMAIL_TEMPLATE, JSON.parse(raw));
  } catch (e) {
    console.warn('[EmailTemplate] Failed to read KV template:', e);
  }
  return DEFAULT_EMAIL_TEMPLATE;
}

/**
 * Admin: Get the editable email template.
 */
async function handleGetEmailTemplate(request, env) {
  try {
    const tpl = await getEmailTemplate(env);
    return jsonResponse({ success: true, template: tpl, defaults: DEFAULT_EMAIL_TEMPLATE });
  } catch (error) {
    return jsonResponse({ error: 'Failed to get email template: ' + error.message }, 500);
  }
}

/**
 * Admin: Save the editable email template to KV.
 */
async function handleSaveEmailTemplate(request, env) {
  try {
    if (!env.page_content) {
      return jsonResponse({ error: 'KV storage not configured' }, 500);
    }
    const { template } = await request.json();
    if (!template || typeof template !== 'object') {
      return jsonResponse({ error: 'Missing template object' }, 400);
    }
    // Only persist known fields; strip unknown keys
    const allowed = Object.keys(DEFAULT_EMAIL_TEMPLATE);
    const safe = {};
    for (const k of allowed) {
      if (template[k] !== undefined) safe[k] = String(template[k]);
    }
    await env.page_content.put('email_template_plan_ready', JSON.stringify(safe));
    console.log('[EmailTemplate] Template saved by admin');
    return jsonResponse({ success: true, message: 'Шаблонът за имейл е запазен', template: safe });
  } catch (error) {
    return jsonResponse({ error: 'Failed to save email template: ' + error.message }, 500);
  }
}

/**
 * Admin: Send a test plan-ready email using the current template.
 * Body: { to: "email@example.com", clientName: "Test Name" }
 */
async function handleTestSendEmail(request, env) {
  try {
    const { to, clientName } = await request.json();
    if (!to) return jsonResponse({ error: 'Missing recipient email (to)' }, 400);
    const tpl = await getEmailTemplate(env);
    const subject = (tpl.subject || DEFAULT_EMAIL_TEMPLATE.subject) + ' [ТЕСТ]';
    const name = clientName || 'Тестов Клиент';
    await sendEmailViaSMTP(env, to, subject, buildPlanReadyEmailHtml(name, tpl));
    return jsonResponse({ success: true, message: `Тестовият имейл е изпратен до ${to}` });
  } catch (error) {
    console.error('[TestEmail] Error:', error.message);
    return jsonResponse({ error: error.message }, 500);
  }
}

/**
 /**
 * Scheduled event handler – intentionally a no-op.
 * Notifications are scheduled locally via Capacitor (APK) or SW postMessage (PWA).
 * The backend is only called by the admin panel when notification config changes.
 */
async function handleScheduledNotifications(env) {
  // No-op: local scheduling is handled client-side (local-scheduler.js).
}

/**
 * Normalize time string to HH:MM format with zero padding
 */
function normalizeTime(timeStr) {
  if (!timeStr) return null;
  const parts = timeStr.split(':');
  if (parts.length !== 2) return null;
  const hours = parseInt(parts[0], 10);
  const minutes = parseInt(parts[1], 10);
  if (isNaN(hours) || isNaN(minutes)) return null;
  return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`;
}

/**
 * Check and send meal reminders
 */
async function checkAndSendMealReminders(userId, mealReminders, currentTime, env) {
  const templates = await getNotificationTemplates(env);
  const mealTypes = ['breakfast', 'lunch', 'dinner'];
  
  for (const mealType of mealTypes) {
    const mealTime = normalizeTime(mealReminders[mealType]);
    if (mealTime && mealTime === currentTime) {
      console.log(`[Cron] Sending ${mealType} reminder to user ${userId}`);
      await sendPushNotificationToUser(userId, {
        title: templates.meals[mealType]?.title || `Време за ${mealType}`,
        body: templates.meals[mealType]?.body || 'Време е за хранене',
        url: '/plan.html',
        notificationType: 'meal'
      }, env);
    }
  }
}

/**
 * Check and send water reminders
 */
async function checkAndSendWaterReminders(userId, waterSettings, currentHour, currentMinute, env) {
  const frequency = waterSettings.frequency || 2;
  const startHour = waterSettings.startHour || 8;
  const endHour = waterSettings.endHour || 22;
  
  // Only send on the hour (0 minutes) and within active hours
  if (currentMinute === 0 && currentHour >= startHour && currentHour <= endHour) {
    // Check if this hour matches the frequency
    if ((currentHour - startHour) % frequency === 0) {
      console.log(`[Cron] Sending water reminder to user ${userId}`);
      const templates = await getNotificationTemplates(env);
      await sendPushNotificationToUser(userId, {
        title: templates.water?.title || 'Време за вода',
        body: templates.water?.body || 'Не забравяй да пиеш вода! 💧',
        url: '/plan.html',
        notificationType: 'water'
      }, env);
    }
  }
}

/**
 * Check and send sleep reminder
 */
async function checkAndSendSleepReminder(userId, sleepTime, currentTime, env) {
  const normalizedSleepTime = normalizeTime(sleepTime);
  if (normalizedSleepTime && normalizedSleepTime === currentTime) {
    console.log(`[Cron] Sending sleep reminder to user ${userId}`);
    const templates = await getNotificationTemplates(env);
    await sendPushNotificationToUser(userId, {
      title: templates.sleep?.title || 'Време за сън',
      body: templates.sleep?.body || 'Подготви се за почивка 😴',
      url: '/plan.html',
      notificationType: 'sleep'
    }, env);
  }
}

/**
 * Check and send activity reminders
 */
async function checkAndSendActivityReminders(userId, activityPrefs, currentTime, env) {
  const templates = await getNotificationTemplates(env);
  
  const normalizedMorningTime = normalizeTime(activityPrefs.morningTime);
  if (normalizedMorningTime && normalizedMorningTime === currentTime) {
    console.log(`[Cron] Sending morning activity reminder to user ${userId}`);
    await sendPushNotificationToUser(userId, {
      title: templates.activity?.morning?.title || 'Сутрешна активност',
      body: templates.activity?.morning?.body || 'Започни деня с активност! 🏃',
      url: '/plan.html',
      notificationType: 'activity'
    }, env);
  }
  
  const normalizedDayTime = normalizeTime(activityPrefs.dayTime);
  if (normalizedDayTime && normalizedDayTime === currentTime) {
    console.log(`[Cron] Sending day activity reminder to user ${userId}`);
    await sendPushNotificationToUser(userId, {
      title: templates.activity?.day?.title || 'Време за движение',
      body: templates.activity?.day?.body || 'Направи кратка разходка! 🚶',
      url: '/plan.html',
      notificationType: 'activity'
    }, env);
  }
}

/**
 * Check and send supplement reminders
 */
async function checkAndSendSupplementReminders(userId, supplementTimes, currentTime, env) {
  // Normalize all supplement times and check if any match current time
  const normalizedTimes = supplementTimes.map(t => normalizeTime(t)).filter(t => t !== null);
  if (normalizedTimes.includes(currentTime)) {
    console.log(`[Cron] Sending supplement reminder to user ${userId}`);
    const templates = await getNotificationTemplates(env);
    await sendPushNotificationToUser(userId, {
      title: templates.supplements?.title || 'Хранителни добавки',
      body: templates.supplements?.body || 'Време за хранителните добавки 💊',
      url: '/plan.html',
      notificationType: 'supplements'
    }, env);
  }
}

/**
 * Get notification templates from KV
 */
async function getNotificationTemplates(env) {
  const templatesData = await env.page_content.get('notification_templates');
  if (templatesData) {
    return JSON.parse(templatesData);
  }
  
  // Return defaults if not found
  return {
    meals: {
      breakfast: { title: 'Време за закуска', body: 'Започни деня си със здравословна закуска 🍳' },
      lunch: { title: 'Време за обяд', body: 'Време е за твоя здравословен обяд 🥗' },
      dinner: { title: 'Време за вечеря', body: 'Не забравяй вечерята си 🍽️' },
      snack: { title: 'Време за междинна закуска', body: 'Време е за здравословна междинна закуска 🍎' }
    },
    water: { title: 'Време за вода', body: 'Не забравяй да пиеш вода! 💧' },
    sleep: { title: 'Време за сън', body: 'Подготви се за почивка. Добър сън е важен! 😴' },
    activity: {
      morning: { title: 'Сутрешна активност', body: 'Започни деня с активност! 🏃' },
      day: { title: 'Време за движение', body: 'Направи кратка разходка! 🚶' }
    },
    supplements: { title: 'Хранителни добавки', body: 'Не забравяй добавките 💊' }
  };
}

/**
 * Send push notification to a specific user
 */
async function sendPushNotificationToUser(userId, message, env) {
  try {
    // Get user's push subscription
    const subscriptionKey = `push_subscription_${userId}`;
    const subscriptionData = await env.page_content.get(subscriptionKey);
    
    if (!subscriptionData) {
      console.warn(`[Cron] No push subscription found for user ${userId}`);
      return;
    }
    
    const subscription = JSON.parse(subscriptionData);
    
    // Prepare push message
    const pushMessage = {
      title: message.title || 'Nutriin',
      body: message.body || 'Ново напомняне от Nutriin',
      url: message.url || '/plan.html',
      icon: message.icon || '/icon-192x192.png',
      notificationType: message.notificationType || 'general',
      planUpdatedAt: message.planUpdatedAt || '',
      timestamp: Date.now()
    };
    
    // Check if VAPID keys are configured
    if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) {
      console.error('[Cron] VAPID keys not configured');
      return;
    }
    
    // Send the push notification
    const response = await sendWebPushNotification(
      subscription,
      JSON.stringify(pushMessage),
      env
    );
    
    if (response.ok || response.status === 201) {
      console.log(`[Cron] Push notification sent successfully to user ${userId}`);
    } else {
      console.error(`[Cron] Push service returned status ${response.status}`);
      
      // If subscription is no longer valid (410 Gone), remove it
      if (response.status === 410) {
        console.log(`[Cron] Removing invalid subscription for user ${userId}`);
        await env.page_content.delete(subscriptionKey);
        
        // Update subscriptions list
        const listData = await env.page_content.get('push_subscriptions_list');
        if (listData) {
          const userIds = JSON.parse(listData);
          const updatedIds = userIds.filter(id => id !== userId);
          await env.page_content.put('push_subscriptions_list', JSON.stringify(updatedIds));
        }
      }
    }
  } catch (error) {
    console.error(`[Cron] Error sending push notification to user ${userId}:`, error);
  }
}

/**
 * Handle GET /api/clinical-protocols - Returns list of available clinical protocols
 * @returns {Response} JSON response with protocols list
 */
function handleGetClinicalProtocols() {
  const protocolsList = Object.values(CLINICAL_PROTOCOLS).map(p => ({
    id: p.id,
    name: p.name,
    goalMapping: p.goalMapping,
    dietTypeHint: p.dietTypeHint,
    hacks: p.hacks || [],
    restrictions: p.restrictions || [],
    emphasis: p.emphasis || []
  }));
  
  return jsonResponse({
    success: true,
    protocols: protocolsList,
    count: protocolsList.length
  });
}

// ── AIX Chat handler – proxies to OpenRouter with SSE streaming ──────────────
async function handleAIXChat(request, env) {
  if (!env.OPEN_ROUTER) {
    return jsonResponse({ error: 'OpenRouter API key not configured' }, 500);
  }
  let body;
  try { body = await request.json(); } catch { return jsonResponse({ error: 'Invalid JSON' }, 400); }

  const { model, messages, systemPrompt, stream } = body;
  if (!Array.isArray(messages) || messages.length === 0) {
    return jsonResponse({ error: 'messages required' }, 400);
  }

  const apiMessages = systemPrompt
    ? [{ role: 'system', content: systemPrompt }, ...messages]
    : messages;

  const orRes = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${env.OPEN_ROUTER}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'https://aidiet.radilov-k.workers.dev',
      'X-Title': 'AIX'
    },
    body: JSON.stringify({
      model: model || 'google/gemma-4-31b-it:free',
      messages: apiMessages,
      max_tokens: 2048,
      stream: stream === true
    })
  });

  if (!orRes.ok) {
    const err = await orRes.text();
    return jsonResponse({ error: err }, orRes.status);
  }

  if (stream === true) {
    // Pass SSE stream directly to client
    return new Response(orRes.body, {
      headers: {
        ...CORS_HEADERS,
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'X-Accel-Buffering': 'no'
      }
    });
  }

  const data = await orRes.json();
  const content = data.choices?.[0]?.message?.content || '';
  return jsonResponse({ content, usage: data.usage });
}

/**
 * GET /api/xbody/appointments?email=...&refresh=1
 * Returns upcoming and past Acuity appointments for the given client email.
 * Responses are cached in KV unless refresh=1.
 *
 * GET /api/xbody/appointments/version?email=...
 * Lightweight KV-only check – returns version + fetchedAt without calling Acuity.
 */
// The Acuity webhook drops a client's cached list on every booking change (scheduled / rescheduled / canceled /
// changed), so the cache can live long: the PWA's cheap version check (KV read only) then sees every change,
// and Acuity is asked (+ 1 KV write) only when the list really changed.
const XBODY_APPT_CACHE_TTL_SEC = 12 * 3600;

function computeXbodyApptVersion(upcoming, past) {
  const parts = [];
  for (const item of [...(upcoming || []), ...(past || [])]) {
    parts.push(String(item.id) + ':' + (item.datetime || '') + ':' + (item.canceled ? '1' : '0'));
  }
  parts.sort();
  const str = parts.join('|');
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
  }
  return 'v' + (hash >>> 0).toString(36);
}

async function handleXbodyAppointmentsVersion(request, env) {
  const url = new URL(request.url);
  const email = String(url.searchParams.get('email') || '').trim().toLowerCase();
  if (!email || !email.includes('@')) {
    return jsonResponse({ error: 'Липсва валиден имейл.' }, 400);
  }

  if (!env.page_content) {
    return jsonResponse({ version: null, fetchedAt: null });
  }

  try {
    const cached = await env.page_content.get(`xbody:appt:${email}`);
    if (!cached) {
      return jsonResponse({ version: null, fetchedAt: null }, 200, { cacheControl: 'private, no-cache' });
    }
    const payload = JSON.parse(cached);
    const version = payload.version || computeXbodyApptVersion(payload.upcoming, payload.past);
    return jsonResponse({
      version: version,
      fetchedAt: payload.fetchedAt || null
    }, 200, { cacheControl: 'private, no-cache' });
  } catch (err) {
    console.warn('[xbody-appointments] version check failed:', err.message);
    return jsonResponse({ version: null, fetchedAt: null }, 200, { cacheControl: 'private, no-cache' });
  }
}

/**
 * POST /api/xbody/acuity-webhook — Acuity webhook "appointment scheduled" (Acuity → Integrations → API →
 * Webhooks). The studio chose that SMS reminders are always on: the booking page says that booking means
 * SMS reminders (the opt-in checkbox is hidden there), and this marks the new appointment's smsOptIn.
 * Signed by Acuity: X-Acuity-Signature = base64(HMAC-SHA256(raw body, API key)); anything else is refused.
 * The webhook is account-wide (the account also runs the other studio on xbody.as.me): only XBODY Burgas
 * appointments (calendar 4715375) are touched — the other studio's appointments are never written to.
 */
async function handleXbodyAcuityWebhook(request, env) {
  const userId = env.ACUITY_USER_ID;
  const apiKey = env.ACUITY_API_KEY;
  if (!userId || !apiKey) return new Response('not configured', { status: 503 });
  const raw = await request.text();
  if (raw.length > 4096) return new Response('too large', { status: 413 });
  const ok = await verifyAcuitySignature(raw, request.headers.get('X-Acuity-Signature') || '', apiKey);
  if (!ok) return new Response('bad signature', { status: 401 });
  const form = new URLSearchParams(raw);
  const action = String(form.get('action') || '');
  const id = String(form.get('id') || '');
  if (!/^\d+$/.test(id) || !/(^|\.)(scheduled|rescheduled|canceled|changed)$/.test(action)) {
    return new Response('ignored', { status: 200 });
  }
  // Acuity sends calendarID with the event: another studio's appointment is left alone at once
  const sentCalendar = String(form.get('calendarID') || '');
  if (sentCalendar && sentCalendar !== XBODY_ACUITY_BOOKING.calendarID) return new Response('ignored', { status: 200 });
  const auth = btoa(`${userId}:${apiKey}`);
  const got = await fetch(`https://acuityscheduling.com/api/v1/appointments/${id}`, {
    headers: { Authorization: `Basic ${auth}` },
  }).catch(() => null);
  const current = got && got.ok ? await got.json().catch(() => null) : null;
  if (!current) return new Response('acuity read failed', { status: 502 });   // Acuity retries the webhook
  // not XBODY Burgas: nothing is written
  if (String(current.calendarID || '') !== XBODY_ACUITY_BOOKING.calendarID) {
    return new Response('ignored', { status: 200 });
  }
  // every XBODY Burgas booking / move / cancel (from the app, Acuity's page or the studio): its Viber messages
  const event = (/(^|\.)(scheduled|rescheduled|canceled)$/.exec(action) || [])[2];
  if (event) await xbodyViberQueue(env, current.canceled ? 'canceled' : event, current);
  if (!/(^|\.)(scheduled|rescheduled)$/.test(action)) {
    // canceled / changed: only the client's cached list goes
    await dropXbodyApptCache(env, current.email);
    return new Response('ok', { status: 200 });
  }
  if (current.smsOptIn === true) {   // already on: no write to Acuity at all
    await dropXbodyApptCache(env, current.email);
    return new Response('ok', { status: 200 });
  }
  const resp = await fetch(`https://acuityscheduling.com/api/v1/appointments/${id}?admin=true`, {
    method: 'PUT',
    headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ smsOptIn: true }),
  }).catch((err) => new Response(String(err && err.message), { status: 502 }));   // network error: a real Response, so the checks below type-check
  if (!resp.ok) {
    const body = await resp.text().catch(() => '');
    console.error('[xbody-acuity-webhook] smsOptIn update failed:', resp.status, String(body).slice(0, 200));
    return new Response('acuity ' + resp.status, { status: 502 });
  }
  const appt = await resp.json().catch(() => null);
  await dropXbodyApptCache(env, appt && appt.email);
  return new Response('ok', { status: 200 });
}

/* ── Viber messages (sent from the studio's own Viber account by viber-sender/ on a PC) ──
 * The worker only queues them: KV `xbody:out:<sendAt ms>:<appt id>:<kind>` (sorted by when they are due) and, per
 * appointment, `xbody:outidx:<id>` (its queued keys, so a cancel / move takes its reminders away). The PC asks
 * GET /api/xbody/viber/outbox for the due ones, sends them, and acks each (POST /api/xbody/viber/ack).
 * On only with XBODY_VIBER = "on" (while Acuity still sends its own e-mail / SMS, nothing is doubled); the PC proves
 * itself with XBODY_VIBER_TOKEN. */
const XBODY_VIBER_TRIES = 5;
const XBODY_BG_DAYS = ['неделя', 'понеделник', 'вторник', 'сряда', 'четвъртък', 'петък', 'събота'];

function xbodyViberOn(env) {
  return env.XBODY_VIBER === 'on' && Boolean(env.page_content);
}

/** a phone as Viber takes it: +359…, or '' */
export function xbodyViberPhone(phone) {
  const d = String(phone || '').replace(/[^\d+]/g, '');
  if (/^\+\d{9,15}$/.test(d)) return d;
  if (/^00\d{9,15}$/.test(d)) return '+' + d.slice(2);
  if (/^0\d{8,9}$/.test(d)) return '+359' + d.slice(1);   // a Bulgarian number written locally
  if (/^359\d{8,9}$/.test(d)) return '+' + d;
  return '';
}

/** "2026-10-20T18:30:00+0300" → { ms, day: 'вторник, 20.10', hm: '18:30', ymd, offset } (the studio's own clock) */
export function xbodyViberWhen(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2})?([+-]\d{2}):?(\d{2})$/.exec(String(iso || ''));
  if (!m) return null;
  const offset = `${m[6]}:${m[7]}`;
  const ms = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00${offset}`).getTime();
  if (!Number.isFinite(ms)) return null;
  const wd = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay();
  return { ms, day: `${XBODY_BG_DAYS[wd]}, ${m[3]}.${m[2]}`, hm: `${m[4]}:${m[5]}`, ymd: `${m[1]}-${m[2]}-${m[3]}`, offset };
}

/** the messages for one appointment event → [{ kind, sendAt, text }] (reminders only while still ahead, by day) */
export function xbodyViberPlan(event, appt, now = Date.now()) {
  const when = xbodyViberWhen(appt && appt.datetime);
  if (!when) return [];
  const first = String((appt && appt.firstName) || '').trim();
  const hi = first ? `Здравейте, ${first}!` : 'Здравейте!';
  const at = `${when.day} от ${when.hm} ч.`;
  const out = [];
  if (event === 'canceled') {
    out.push({ kind: 'canceled', sendAt: now, text: `${hi} Часът Ви в XBODY Burgas за ${at} е отказан. Нов час можете да запазите в приложението.` });
    return out;
  }
  out.push({
    kind: event === 'rescheduled' ? 'moved' : 'booked',
    sendAt: now,
    text: event === 'rescheduled'
      ? `${hi} Часът Ви в XBODY Burgas е преместен за ${at} Промяна или отказ — безплатно до 24 ч преди часа, в приложението.`
      : `${hi} Вашият час за EMS тренировка в XBODY Burgas е запазен: ${at} Промяна или отказ — безплатно до 24 ч преди часа, в приложението.`,
  });
  // the evening before (19:00), and 2 h before when that falls in the day (08:00–21:00): never at night
  const prev = new Date(new Date(`${when.ymd}T12:00:00${when.offset}`).getTime() - 864e5);
  const eve = new Date(`${prev.toISOString().slice(0, 10)}T19:00:00${when.offset}`).getTime();
  if (eve > now + 30 * 60e3 && when.ms - eve > 6 * 3600e3) {
    out.push({ kind: 'eve', sendAt: eve, text: `${hi} Напомняне: утре (${at}) Ви очакваме в XBODY Burgas. Ако не можете да дойдете, откажете в приложението до 24 ч преди часа.` });
  }
  const soon = when.ms - 2 * 3600e3;
  const hour = Number(new Date(soon + Number(when.offset.slice(0, 3)) * 3600e3).toISOString().slice(11, 13));
  if (soon > now + 15 * 60e3 && hour >= 8 && hour < 21) {
    out.push({ kind: 'soon', sendAt: soon, text: `${hi} Напомняне: днес от ${when.hm} ч. е Вашата EMS тренировка в XBODY Burgas. Носете вода и удобни дрехи.` });
  }
  return out;
}

function xbodyOutKey(sendAt, id, kind) {
  return `xbody:out:${String(Math.floor(sendAt)).padStart(13, '0')}:${id}:${kind}`;
}

/** an appointment was booked / moved / canceled: its earlier reminders go, the new messages are queued */
async function xbodyViberQueue(env, event, appt) {
  if (!xbodyViberOn(env)) return;
  const to = xbodyViberPhone(appt && appt.phone);
  const id = String((appt && appt.id) || '');
  if (!to || !/^\d+$/.test(id)) return;
  const kv = env.page_content;
  try {
    const seen = `${event}|${appt.datetime}`;   // Acuity sends a webhook again when it got no 200: not queued twice
    if ((await kv.get(`xbody:outev:${id}`)) === seen) return;
    await kv.put(`xbody:outev:${id}`, seen, { expirationTtl: 130 * 86400 });
    const old = JSON.parse((await kv.get(`xbody:outidx:${id}`)) || '[]');
    await Promise.all((Array.isArray(old) ? old : []).map((k) => kv.delete(k)));
    const plan = xbodyViberPlan(event, appt);
    const keys = [];
    for (const m of plan) {
      const key = xbodyOutKey(m.sendAt, id, m.kind);
      const ttl = Math.max(86400, Math.ceil((m.sendAt - Date.now()) / 1000) + 3 * 86400);
      await kv.put(key, JSON.stringify({ to, text: m.text, tries: 0 }), { expirationTtl: ttl });
      if (m.kind === 'eve' || m.kind === 'soon') keys.push(key);
    }
    if (keys.length) await kv.put(`xbody:outidx:${id}`, JSON.stringify(keys), { expirationTtl: 130 * 86400 });
    else await kv.delete(`xbody:outidx:${id}`);
  } catch (err) {
    console.warn('[xbody-viber] queue failed:', err.message);
  }
}

async function xbodyViberAuth(request, env) {
  const want = String(env.XBODY_VIBER_TOKEN || '');
  const got = String(request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (want.length < 16 || got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ got.charCodeAt(i);
  return diff === 0;
}

/** GET /api/xbody/viber/outbox — the messages due now (oldest first, at most 10): [{ id, to, text }] */
async function handleXbodyViberOutbox(request, env) {
  if (!(await xbodyViberAuth(request, env))) return jsonResponse({ error: 'unauthorized' }, 401);
  if (!env.page_content) return jsonResponse({ messages: [] });
  const now = Date.now();
  const list = await env.page_content.list({ prefix: 'xbody:out:', limit: 50 });
  const messages = [];
  for (const k of list.keys) {
    const at = Number(k.name.split(':')[2]);
    if (!(at <= now)) break;   // sorted by when due: the rest are later
    const v = JSON.parse((await env.page_content.get(k.name)) || 'null');
    if (v && v.to && v.text) messages.push({ id: k.name, to: v.to, text: v.text });
    if (messages.length >= 10) break;
  }
  return jsonResponse({ messages, on: xbodyViberOn(env) });
}

/** POST /api/xbody/viber/ack { id, ok, error? } — sent: gone; not sent: tried again in 10 min (5 times at most) */
async function handleXbodyViberAck(request, env) {
  if (!(await xbodyViberAuth(request, env))) return jsonResponse({ error: 'unauthorized' }, 401);
  const b = await request.json().catch(() => null);
  const id = String((b && b.id) || '');
  if (!/^xbody:out:\d{13}:[\w-]+:\w+$/.test(id) || !env.page_content) return jsonResponse({ error: 'bad id' }, 400);
  const kv = env.page_content;
  const v = JSON.parse((await kv.get(id)) || 'null');
  await kv.delete(id);
  if (!b.ok && v && v.tries + 1 < XBODY_VIBER_TRIES) {
    const [, , , appt, kind] = id.split(':');
    await kv.put(xbodyOutKey(Date.now() + 10 * 60e3, appt, kind), JSON.stringify({ ...v, tries: v.tries + 1 }), { expirationTtl: 86400 });
  } else if (!b.ok) {
    console.warn('[xbody-viber] given up:', id, String((b && b.error) || '').slice(0, 200));
  }
  return jsonResponse({ ok: true });
}

/** POST /api/xbody/viber/test { to, text } — one message now, to try the PC sender */
async function handleXbodyViberTest(request, env) {
  if (!(await xbodyViberAuth(request, env))) return jsonResponse({ error: 'unauthorized' }, 401);
  const b = await request.json().catch(() => null);
  const to = xbodyViberPhone(b && b.to);
  const text = String((b && b.text) || 'Тест от XBODY Burgas ✓').slice(0, 1000);
  if (!to || !env.page_content) return jsonResponse({ error: 'bad phone' }, 400);
  const key = xbodyOutKey(Date.now(), `t${Date.now()}`, 'test');
  await env.page_content.put(key, JSON.stringify({ to, text, tries: 0 }), { expirationTtl: 86400 });
  return jsonResponse({ ok: true, id: key });
}

/** A booking changed: the client's cached list is stale (their next opening loads it fresh). */
async function dropXbodyApptCache(env, email) {
  const e = String(email || '').trim().toLowerCase();
  if (!env.page_content || !e.includes('@')) return;
  try {
    await env.page_content.delete(`xbody:appt:${e}`);
  } catch (err) {
    console.warn('[xbody-acuity-webhook] cache drop failed:', err.message);
  }
}

/** Acuity webhook signature: base64(HMAC-SHA256(body, apiKey)), compared in constant time. */
export async function verifyAcuitySignature(body, signature, apiKey) {
  if (!signature || !apiKey) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(apiKey), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body)));
  let bin = '';
  for (const b of mac) bin += String.fromCharCode(b);
  const expected = btoa(bin);
  if (expected.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}

/**
 * GET /api/xbody/availability?month=YYYY-MM — the free hours of one month, for the xbody app's own calendar
 * (the first booking step; the form and payment stay on Acuity's page, opened straight at the chosen hour).
 * One answer = the whole month, the same for every client (nothing personal in it).
 * Costs: no KV at all. Kept 3 min in the worker's memory and in Cloudflare's cache (where available), 60 s in
 * the browser; Acuity is asked only on a miss: 1 call for the free dates + 1 per free date.
 * A slightly old answer is harmless: Acuity itself checks the hour again on its form.
 */
const XBODY_NO_MOVE_MS = 24 * 3600 * 1000;   // XBODY Burgas: an hour is not moved online in its last 24 hours (the app and the site)
const XBODY_ACUITY_BOOKING = { appointmentTypeID: '34691465', calendarID: '4715375', timezone: 'Europe/Sofia' };
/* the Acuity account's studios the studio app may mirror (calendar → its appointment type); nothing else is read or
   changed. XBODY Burgas (the default) and XBODY Sofia (Yavorov, Peter Delyan 22: calendar "Ivo", type "XBODY") */
const XBODY_ACUITY_CALENDARS = { '4715375': '34691465', '1336749': '3605529' };
/** { calendar, type } from a studio's settings → the booking ids, or null for a calendar not in the list */
function xbodyAcuityOf(acu) {
  const calendarID = String((acu && acu.calendar) || XBODY_ACUITY_BOOKING.calendarID);
  const type = XBODY_ACUITY_CALENDARS[calendarID];
  if (!type) return null;
  return { calendarID, appointmentTypeID: String((acu && acu.type) || type), timezone: 'Europe/Sofia' };
}
const XBODY_AVAIL_TTL_MS = 3 * 60 * 1000;
const xbodyAvailMemo = new Map();   // month → { at, body }

async function handleXbodyAvailability(request, env, ctx, booking = XBODY_ACUITY_BOOKING) {
  const userId = env.ACUITY_USER_ID;
  const apiKey = env.ACUITY_API_KEY;
  if (!userId || !apiKey) {
    return jsonResponse({ error: 'Acuity API не е конфигуриран.' }, 503);
  }
  const url = new URL(request.url);
  const month = String(url.searchParams.get('month') || '');
  const m = month.match(/^(\d{4})-(\d{2})$/);
  const now = new Date();
  const offset = m ? (Number(m[1]) - now.getUTCFullYear()) * 12 + (Number(m[2]) - 1 - now.getUTCMonth()) : NaN;
  // the previous month too (at the turn of a month the phone and the server can disagree), up to 3 ahead
  if (!(offset >= -1 && offset <= 3)) {
    return jsonResponse({ error: 'Невалиден месец.' }, 400);
  }
  const cacheHeaders = { cacheControl: 'public, max-age=60' };

  const memoKey = `${booking.calendarID}:${month}`;
  const memo = xbodyAvailMemo.get(memoKey);
  if (memo && Date.now() - memo.at < XBODY_AVAIL_TTL_MS) {
    return jsonResponse(memo.body, 200, cacheHeaders);
  }
  const cacheKey = new Request(`${url.origin}/__cache/xbody-availability/${booking.calendarID}/${month}`);
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  if (cache) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) {
        const body = await hit.json();
        if (body && Date.now() - (body.fetchedAt || 0) < XBODY_AVAIL_TTL_MS) {
          xbodyAvailMemo.set(memoKey, { at: body.fetchedAt, body });
          return jsonResponse(body, 200, cacheHeaders);
        }
      }
    } catch (err) {
      console.warn('[xbody-availability] cache read failed:', err.message);
    }
  }

  const auth = btoa(`${userId}:${apiKey}`);
  const acuity = async (path, params) => {
    const u = new URL(`https://acuityscheduling.com/api/v1/availability/${path}`);
    for (const [k, v] of Object.entries({ ...params, appointmentTypeID: booking.appointmentTypeID,
      calendarID: booking.calendarID, timezone: booking.timezone })) {
      u.searchParams.set(k, v);
    }
    const resp = await fetch(u.toString(), { headers: { Authorization: `Basic ${auth}` } });
    if (!resp.ok) throw new Error(`${path} ${resp.status}`);
    const data = await resp.json();
    if (!Array.isArray(data)) throw new Error(`${path}: not a list`);
    return data;
  };

  const days = {};
  try {
    const dates = (await acuity('dates', { month }))
      .map((d) => String((d && d.date) || ''))
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d.startsWith(month));
    // 4 at a time: quick enough, gentle with Acuity's rate limit
    for (let i = 0; i < dates.length; i += 4) {
      await Promise.all(dates.slice(i, i + 4).map(async (date) => {
        const times = (await acuity('times', { date }))
          .map((t) => String((t && t.time) || ''))
          .filter((t) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(t));
        if (times.length) days[date] = times;
      }));
    }
  } catch (err) {
    console.error('[xbody-availability] Acuity error:', err.message);
    if (memo) return jsonResponse(memo.body, 200, cacheHeaders);   // an older answer beats none
    return jsonResponse({ error: 'Свободните часове не могат да се заредят.' }, 502);
  }

  const body = { month, days, fetchedAt: Date.now() };
  xbodyAvailMemo.set(memoKey, { at: body.fetchedAt, body });
  if (cache) {
    const put = cache.put(cacheKey, new Response(JSON.stringify(body), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${XBODY_AVAIL_TTL_MS / 1000}` },
    })).catch(() => {});
    if (ctx && ctx.waitUntil) ctx.waitUntil(put);
  }
  return jsonResponse(body, 200, cacheHeaders);
}

/**
 * Several hours chosen in the app's calendar, booked in Acuity one by one, exactly as if the client had booked
 * each separately (Acuity's own confirmation e-mails, the webhook, the SMS reminders).
 *
 * The card guarantee (as Acuity's own form asks: nothing is charged now, the studio may charge a no-show) is
 * taken once for all the chosen hours, in the app, on the studio's Stripe account:
 *   POST /api/xbody/guarantee { email, phone, name, times } → a Stripe SetupIntent for the client (the card is
 *        saved for later, off-session) + the total shown to the client
 *   the app confirms it with Stripe.js (the card never reaches this worker)
 *   POST /api/xbody/book { email, phone, name, times, setupIntent } → the SetupIntent is checked with Stripe
 *        (succeeded, this client, these hours, not used yet) and the hours are booked; each Acuity booking notes
 *        the Stripe customer and card, the SetupIntent keeps the Acuity ids (so it cannot book twice).
 *        The answer names the saved card ({ pm, brand, last4 }): the phone keeps it for the next bookings.
 * A card saved before (the phone sends its pm_… as paymentMethod, to both calls): the guarantee answers with the
 * card (no new SetupIntent) and the booking checks that the card is still this client's and not expired, so the
 * client is not asked for a card again. A pm id is known only to the phone that saved the card.
 * sms: the client's SMS choice (asked once in the app; the default is yes, as Acuity's own form).
 * Without Stripe keys (STRIPE_SECRET_KEY / STRIPE_PUBLISHABLE_KEY) the guarantee answers "no_stripe" and a
 * booking needs a known client instead (e-mail and phone of an earlier booking made on Acuity's page).
 * Costs: 1 KV write per call (rate limit) + Stripe/Acuity calls only when a client books; Stripe charges nothing
 * for saving a card.
 */
const XBODY_BOOK_MAX = 8;
let xbodyPriceMemo = null;   // { at, price } — the appointment type's price, from Acuity (kept 6 h)

function xbodyPhoneKey(phone) {
  return String(phone || '').replace(/\D/g, '').slice(-9);
}

/** a package / coupon code as Acuity takes it ("FULLPASS"), or '' */
function xbodyCode(v) {
  const code = String(v || '').trim();   // as typed: Acuity's codes are case sensitive (Fullpass ≠ FULLPASS)
  return /^[A-Za-z0-9_-]{2,40}$/.test(code) ? code : '';
}

/**
 * POST /api/xbody/code { email, phone, code } — is this package / coupon code good for an XBODY Burgas hour (Acuity's
 * own check)? → { ok, code, name, expires } or { error: 'bad_code' }. The app keeps a good code and books with it;
 * the worker keeps it too (by e-mail + phone, until it expires), so a phone that lost it gets it back.
 */
async function handleXbodyCode(request, env) {
  if (!env.ACUITY_USER_ID || !env.ACUITY_API_KEY) return jsonResponse({ error: 'Acuity API не е конфигуриран.' }, 503);
  let body;
  try {
    const raw = await request.text();
    if (raw.length > 1024) return jsonResponse({ error: 'Твърде голяма заявка.' }, 413);
    body = JSON.parse(raw);
  } catch (_) {
    return jsonResponse({ error: 'Невалидна заявка.' }, 400);
  }
  const code = xbodyCode(body && body.code);
  const email = String((body && body.email) || '').trim().toLowerCase();
  if (!code) return jsonResponse({ error: 'bad_code' }, 400);
  const r = await xbodyCheckCode(env, code, email);
  if (!r) return jsonResponse({ error: 'Няма връзка със системата за записване.' }, 502);
  if (!r.ok) {
    console.warn('[xbody-code] Acuity refused', code, r.status, JSON.stringify(r.data).slice(0, 200));
    return jsonResponse({ error: r.status >= 500 ? 'Проверката не е възможна в момента.' : 'bad_code' }, r.status >= 500 ? 502 : 400);
  }
  const price = await xbodyPrice(env);
  const kept = xbodyCodeKept(r, price);
  await xbodyKeepCode(env, email, body && body.phone, kept);
  return jsonResponse({ ok: true, ...kept, price });
}

/**
 * What a good code does for one hour, from Acuity's certificate: 'free' — the hour is paid by the code (a package /
 * Fullpass, a 100 % coupon, a value that covers the price): no card, no payment screen; 'discount' — a coupon that
 * lowers the price (off: € per hour, or pct: %): the card guarantee stays, with the lower sum.
 */
function xbodyCodeKind(data, price, code) {
  const d = data || {};
  // Fullpass (the studio's own pass, any spelling): always a free hour, whatever Acuity's certificate says
  if (/full[\s_-]*pass/i.test(`${code || ''} ${d.name || ''} ${d.certificate || ''}`)) return { kind: 'free' };
  const amount = Number(d.discountAmount);
  const type = String(d.discountType || '').toLowerCase();
  if (type && Number.isFinite(amount) && amount > 0) {
    if (/percent/.test(type)) return amount >= 100 ? { kind: 'free' } : { kind: 'discount', pct: amount };
    if (price !== null && amount >= price) return { kind: 'free' };
    return { kind: 'discount', off: amount };
  }
  const value = Number(d.remainingValue);
  if (String(d.type || '').toLowerCase() === 'value' && Number.isFinite(value) && value > 0 && price !== null && value < price) {
    return { kind: 'discount', off: value };
  }
  return { kind: 'free' };
}

/** the code as the worker / the phone keep it: { code, name, expires, kind, pct?, off? } */
function xbodyCodeKept(r, price) {
  return {
    code: r.code,
    name: String((r.data && r.data.name) || '').slice(0, 80),
    expires: xbodyCodeExpiry(r.data),
    ...xbodyCodeKind(r.data, price, r.code),
  };
}

/** the price of one hour with the code (a discount code), never below 0 */
function xbodyCodePrice(price, kept) {
  if (price === null) return null;
  if (!kept || kept.kind === 'free') return 0;
  const p = kept.pct ? price * (1 - kept.pct / 100) : price - (kept.off || 0);
  return Math.max(0, Math.round(p * 100) / 100);
}

/** a code's end from Acuity's certificate (its `expiration`): ms since 1970, or null (no end given) */
function xbodyCodeExpiry(data) {
  const v = data && data.expiration;
  if (!v) return null;
  const ms = new Date(/^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? `${v}T23:59:59+03:00` : v).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/** the client's code, kept by the worker: KV `xbody:code:<email>:<phone digits>`, gone by itself when the code ends */
function xbodyCodeKey(email, phone) {
  const e = String(email || '').trim().toLowerCase();
  const p = xbodyPhoneKey(phone);
  return e.includes('@') && p.length >= 6 ? `xbody:code:${e}:${p}` : '';
}
async function xbodyKeepCode(env, email, phone, kept) {
  const key = xbodyCodeKey(email, phone);
  if (!env.page_content || !key) return;
  const left = kept.expires ? Math.floor((kept.expires - Date.now()) / 1000) : 400 * 86400;
  if (left < 60) return;
  try {
    await env.page_content.put(key, JSON.stringify(kept), { expirationTtl: left });
  } catch (err) {
    console.warn('[xbody-code] keep failed:', err.message);
  }
}
async function xbodyDropCode(env, email, phone) {
  const key = xbodyCodeKey(email, phone);
  if (!env.page_content || !key) return;
  try { await env.page_content.delete(key); } catch (err) { console.warn('[xbody-code] drop failed:', err.message); }
}
async function xbodyKeptCode(env, email, phone) {
  const key = xbodyCodeKey(email, phone);
  if (!env.page_content || !key) return null;
  try {
    const v = JSON.parse((await env.page_content.get(key)) || 'null');
    return v && v.code && !(v.expires && v.expires < Date.now()) ? v : null;
  } catch (_) {
    return null;
  }
}

/**
 * POST /api/xbody/saved { email, phone, forgetCode? } — what the worker keeps for this client, for a phone that lost
 * its own memory (a new phone, a cleared browser): the card Stripe keeps (its brand and last digits) and the code,
 * so neither is asked again. forgetCode: the client took the code off.
 */
async function handleXbodySaved(request, env) {
  let body;
  try {
    const raw = await request.text();
    if (raw.length > 1024) return jsonResponse({ error: 'Твърде голяма заявка.' }, 413);
    body = JSON.parse(raw);
  } catch (_) {
    return jsonResponse({ error: 'Невалидна заявка.' }, 400);
  }
  const email = String((body && body.email) || '').trim().toLowerCase();
  const phone = String((body && body.phone) || '').trim().slice(0, 40);
  if (!xbodyCodeKey(email, phone)) return jsonResponse({ error: 'Невалидни данни.' }, 400);
  if (body.forgetCode) {
    await xbodyDropCode(env, email, phone);
    return jsonResponse({ ok: true });
  }
  const stripeOn = Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_PUBLISHABLE_KEY);
  const [card, code, price] = await Promise.all([
    stripeOn ? xbodyFindCard(env, email, phone) : null,
    xbodyKeptCode(env, email, phone),
    xbodyPrice(env),
  ]);
  return jsonResponse({
    card: card ? { pm: card.pm, brand: card.brand, last4: card.last4 } : null,
    code: code ? { code: code.code, name: code.name || '', expires: code.expires || null, kind: code.kind || 'free',
      pct: code.pct || undefined, off: code.off || undefined } : null,
    price,
  });
}

/**
 * Acuity's own check of a package / coupon code for an XBODY Burgas hour → { ok, status, data, code } or null (no
 * link). Acuity compares codes letter for letter, so the code is tried as typed, then UPPER / lower / Capitalized;
 * first for the client's email (a package bought by them), then without it (a coupon / a code bought under another
 * email). `code` is the spelling Acuity knows — the one sent with the booking.
 */
async function xbodyCheckCode(env, code, email) {
  const spellings = [...new Set([code, code.toUpperCase(), code.toLowerCase(),
    code.charAt(0).toUpperCase() + code.slice(1).toLowerCase()])];
  const emails = String(email || '').includes('@') ? [email, ''] : [''];
  let last = null;
  for (const e of emails) {
    for (const c of spellings) {
      const u = new URL('https://acuityscheduling.com/api/v1/certificates/check');
      u.searchParams.set('certificate', c);
      u.searchParams.set('appointmentTypeID', XBODY_ACUITY_BOOKING.appointmentTypeID);
      if (e) u.searchParams.set('email', e);
      const resp = await fetch(u.toString(), {
        headers: { Authorization: `Basic ${btoa(`${env.ACUITY_USER_ID}:${env.ACUITY_API_KEY}`)}` },
      }).catch(() => null);
      if (!resp) return last;
      const data = await resp.json().catch(() => ({}));
      last = { ok: resp.ok, status: resp.status, data, code: c };
      if (resp.ok || resp.status >= 500) return last;
    }
  }
  return last;
}

async function xbodyReadBooking(request) {
  let body;
  try {
    const raw = await request.text();
    if (raw.length > 4096) return { error: jsonResponse({ error: 'Твърде голяма заявка.' }, 413) };
    body = JSON.parse(raw);
  } catch (_) {
    return { error: jsonResponse({ error: 'Невалидна заявка.' }, 400) };
  }
  const now = Date.now();
  const out = {
    email: String((body && body.email) || '').trim().toLowerCase(),
    phone: String((body && body.phone) || '').trim().slice(0, 40),
    name: String((body && body.name) || '').trim().replace(/\s+/g, ' ').slice(0, 80),
    setupIntent: String((body && body.setupIntent) || ''),
    paymentMethod: String((body && body.paymentMethod) || ''),
    newCard: Boolean(body && body.newCard === true),
    code: xbodyCode(body && body.code),
    sms: !(body && body.sms === false),
    terms: Boolean(body && body.terms === true),
    times: [...new Set((Array.isArray(body && body.times) ? body.times : []).map(String))]
      .filter((t) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:?\d{2}$/.test(t))
      .filter((t) => {
        const ms = new Date(t.replace(/([+-]\d{2})(\d{2})$/, '$1:$2')).getTime();
        return Number.isFinite(ms) && ms > now && ms < now + 120 * 86400000;
      })
      .sort(),
  };
  if (!out.email.includes('@') || xbodyPhoneKey(out.phone).length < 6 || !out.times.length || out.times.length > XBODY_BOOK_MAX) {
    return { error: jsonResponse({ error: 'Невалидни данни за записване.' }, 400) };
  }
  return out;
}

async function xbodyStripe(env, method, path, params) {
  const init = { method, headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}` } };
  let url = `https://api.stripe.com/v1/${path}`;
  if (params) {
    const form = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') form.append(k, String(v));
    if (method === 'GET') url += (url.includes('?') ? '&' : '?') + form.toString();
    else {
      init.body = form.toString();
      init.headers['Content-Type'] = 'application/x-www-form-urlencoded';
    }
  }
  const resp = await fetch(url, init);
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(`stripe ${path.split('/')[0]} ${resp.status} ${(data.error && data.error.code) || ''}`);
  return data;
}

/** a card saved before by this client (pm_… sent by the phone): { pm, customer, brand, last4 } or null */
async function xbodySavedCard(env, pm, email) {
  if (!/^pm_\w+$/.test(pm)) return null;
  try {
    const m = await xbodyStripe(env, 'GET', `payment_methods/${pm}`, { 'expand[]': 'customer' });
    const owner = m && m.customer && typeof m.customer === 'object' ? m.customer : null;
    const card = m && m.type === 'card' ? m.card : null;
    if (!owner || owner.deleted || String(owner.email || '').trim().toLowerCase() !== email || !card) return null;
    const now = new Date();
    if (card.exp_year < now.getUTCFullYear() || (card.exp_year === now.getUTCFullYear() && card.exp_month < now.getUTCMonth() + 1)) return null;
    return { pm: m.id, customer: owner.id, brand: card.brand || '', last4: card.last4 || '' };
  } catch (err) {
    console.warn('[xbody-book] saved card check failed:', err.message);
    return null;
  }
}

/** the client's card kept by Stripe from an earlier booking, found by e-mail + the same phone (a phone that lost its
 *  own memory, a new phone): { pm, customer, brand, last4 } or null. Only the brand and last digits go back to the client. */
async function xbodyFindCard(env, email, phone) {
  try {
    const key = xbodyPhoneKey(phone);
    const found = await xbodyStripe(env, 'GET', 'customers', { email, limit: 5 });
    for (const cust of (found && Array.isArray(found.data) ? found.data : [])) {
      if (xbodyPhoneKey(cust.phone) !== key) continue;
      const list = await xbodyStripe(env, 'GET', `customers/${cust.id}/payment_methods`, { type: 'card', limit: 3 });
      const now = new Date();
      for (const m of (list && Array.isArray(list.data) ? list.data : [])) {
        const c = m.card;
        if (!c || c.exp_year < now.getUTCFullYear() || (c.exp_year === now.getUTCFullYear() && c.exp_month < now.getUTCMonth() + 1)) continue;
        return { pm: m.id, customer: cust.id, brand: c.brand || '', last4: c.last4 || '' };
      }
    }
  } catch (err) {
    console.warn('[xbody-book] card lookup failed:', err.message);
  }
  return null;
}

async function xbodyPrice(env) {
  if (xbodyPriceMemo && Date.now() - xbodyPriceMemo.at < 6 * 3600 * 1000) return xbodyPriceMemo.price;
  let price = null;
  try {
    const resp = await fetch('https://acuityscheduling.com/api/v1/appointment-types', {
      headers: { Authorization: `Basic ${btoa(`${env.ACUITY_USER_ID}:${env.ACUITY_API_KEY}`)}` },
    });
    const list = resp.ok ? await resp.json() : [];
    const type = (Array.isArray(list) ? list : []).find((t) => String(t && t.id) === XBODY_ACUITY_BOOKING.appointmentTypeID);
    const n = type ? Number(type.price) : NaN;
    if (Number.isFinite(n)) price = n;
  } catch (err) {
    console.warn('[xbody-book] price lookup failed:', err.message);
  }
  xbodyPriceMemo = { at: Date.now(), price };
  return price;
}

/** POST /api/xbody/guarantee — the card guarantee for the chosen hours (a Stripe SetupIntent). */
async function handleXbodyGuarantee(request, env) {
  if (!env.ACUITY_USER_ID || !env.ACUITY_API_KEY) return jsonResponse({ error: 'Acuity API не е конфигуриран.' }, 503);
  if (!env.STRIPE_SECRET_KEY || !env.STRIPE_PUBLISHABLE_KEY) return jsonResponse({ error: 'no_stripe' }, 503);
  const b = await xbodyReadBooking(request);
  if (b.error) return b.error;
  // a discount code lowers the sum shown with the guarantee (the code itself is checked again at the booking)
  const kept = b.code ? await xbodyKeptCode(env, b.email, b.phone) : null;
  const sum = (price) => {
    const one = kept && kept.code === b.code ? xbodyCodePrice(price, kept) : price;
    return one === null ? null : Math.round(one * b.times.length * 100) / 100;
  };
  if (!b.newCard) {   // the card saved before (the phone's own, else Stripe's by e-mail + phone): no new SetupIntent, only a confirm
    let saved = b.paymentMethod ? await xbodySavedCard(env, b.paymentMethod, b.email) : null;
    if (!saved) saved = await xbodyFindCard(env, b.email, b.phone);
    if (saved) {
      const price = await xbodyPrice(env);
      return jsonResponse({
        saved: { pm: saved.pm, brand: saved.brand, last4: saved.last4 },
        price,
        total: sum(price),
      });
    }
  }
  try {
    const found = await xbodyStripe(env, 'GET', 'customers', { email: b.email, limit: 1 });
    let customer = found && Array.isArray(found.data) && found.data[0] ? found.data[0].id : '';
    if (!customer) {
      const created = await xbodyStripe(env, 'POST', 'customers', {
        email: b.email, name: b.name, phone: b.phone, 'metadata[source]': 'xbody-app',
      });
      customer = created.id;
    }
    const si = await xbodyStripe(env, 'POST', 'setup_intents', {
      customer,
      usage: 'off_session',
      'payment_method_types[]': 'card',
      description: `XBODY Burgas — гаранция за ${b.times.length} ч.`,
      'metadata[email]': b.email,
      'metadata[times]': b.times.join(','),
    });
    const price = await xbodyPrice(env);
    return jsonResponse({
      clientSecret: si.client_secret,
      publishableKey: env.STRIPE_PUBLISHABLE_KEY,
      price,
      total: sum(price),
    });
  } catch (err) {
    console.error('[xbody-guarantee] failed:', err.message);
    return jsonResponse({ error: 'Гаранцията с карта не може да се започне в момента.' }, 502);
  }
}

/** POST /api/xbody/book — the chosen hours, booked one by one (see above). */
async function handleXbodyBook(request, env) {
  const userId = env.ACUITY_USER_ID;
  const apiKey = env.ACUITY_API_KEY;
  if (!userId || !apiKey) return jsonResponse({ error: 'Acuity API не е конфигуриран.' }, 503);
  const b = await xbodyReadBooking(request);
  if (b.error) return b.error;
  const { email, times } = b;
  const phoneKey = xbodyPhoneKey(b.phone);
  const auth = btoa(`${userId}:${apiKey}`);
  const stripeOn = Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_PUBLISHABLE_KEY);

  // a code good for this hour: a free one (a package / Fullpass…) pays for it — booked at once, no Acuity page and
  // no card (no payment screen at all); a discount code only lowers the price — the card guarantee stays
  let paidByCode = false;
  let codeKept = null;
  if (b.code) {
    const r = await xbodyCheckCode(env, b.code, email);
    if (!r || r.status >= 500) return jsonResponse({ error: 'Кодът не може да се провери в момента.' }, 502);
    if (!r.ok) {
      await xbodyDropCode(env, email, b.phone);
      return jsonResponse({ error: 'code', failed: times.map((time) => ({ time, error: 'code' })) }, 400);
    }
    codeKept = xbodyCodeKept(r, await xbodyPrice(env));
    b.code = r.code;   // the spelling Acuity knows
    paidByCode = codeKept.kind === 'free';
  }

  // the card guarantee: a SetupIntent of this client, for these hours, confirmed, not used yet
  let guarantee = null;
  const saved = stripeOn && !paidByCode && !b.setupIntent && b.paymentMethod ? await xbodySavedCard(env, b.paymentMethod, email) : null;
  if (saved) {
    guarantee = {
      id: '',
      card: { pm: saved.pm, brand: saved.brand, last4: saved.last4 },
      note: `Гаранция с карта (приложение XBODY, запазена карта): Stripe ${saved.customer}, ${saved.brand} •••• ${saved.last4}. Нищо не е изтеглено.`,
    };
  } else if (stripeOn && !paidByCode) {
    if (!/^seti_\w+$/.test(b.setupIntent)) return jsonResponse({ error: 'card_required', code: codeKept || undefined }, 402);
    try {
      const si = await xbodyStripe(env, 'GET', `setup_intents/${b.setupIntent}`, { 'expand[]': 'payment_method' });
      const chosen = String((si.metadata && si.metadata.times) || '').split(',');
      const ok = si.status === 'succeeded' && si.metadata && si.metadata.email === email && !si.metadata.acuity &&
        times.every((t) => chosen.includes(t)) && Date.now() / 1000 - (si.created || 0) < 3600;
      if (!ok) return jsonResponse({ error: 'card_required' }, 402);
      const card = si.payment_method && si.payment_method.card;
      guarantee = {
        id: si.id,
        card: card && si.payment_method.id ? { pm: si.payment_method.id, brand: card.brand || '', last4: card.last4 || '' } : null,
        note: `Гаранция с карта (приложение XBODY): Stripe ${si.customer}` +
          (card ? `, ${card.brand} •••• ${card.last4}` : '') + '. Нищо не е изтеглено.',
      };
    } catch (err) {
      console.error('[xbody-book] setup intent check failed:', err.message);
      return jsonResponse({ error: 'Картата не може да се провери в момента.' }, 502);
    }
  }

  // the client's last XBODY Burgas booking (with its form answers): who they are and what they answered
  let previous = null;
  try {
    const u = new URL('https://acuityscheduling.com/api/v1/appointments');
    u.searchParams.set('email', email);
    u.searchParams.set('calendarID', XBODY_ACUITY_BOOKING.calendarID);
    u.searchParams.set('max', '10');
    u.searchParams.set('direction', 'DESC');
    const resp = await fetch(u.toString(), { headers: { Authorization: `Basic ${auth}` } });
    if (!resp.ok) throw new Error('appointments ' + resp.status);
    const list = await resp.json();
    // a known client: an earlier booking that went through Acuity's own form (its answers beyond the terms box)
    // or one guaranteed by a card in the app — never one of the hours booked with no payment details
    const complete = (a) => /Гаранция с карта/.test(String(a.notes || '')) ||
      (Array.isArray(a.forms) ? a.forms : []).some((f) => (Array.isArray(f && f.values) ? f.values : [])
        .some((v) => v && v.fieldID && Number(v.fieldID) !== 3583430 && v.value !== undefined && v.value !== null && v.value !== ''));
    previous = (Array.isArray(list) ? list : []).find((a) => a && !a.canceled &&
      String(a.email || '').trim().toLowerCase() === email && xbodyPhoneKey(a.phone) === phoneKey && complete(a)) || null;
  } catch (err) {
    console.error('[xbody-book] lookup failed:', err.message);
    return jsonResponse({ error: 'Записването не е възможно в момента.' }, 502);
  }
  if (!previous && !guarantee && !paidByCode) {
    // no card taken here and not a known client: nobody books without leaving payment details, so the first
    // booking goes through Acuity's page (its card form)
    return jsonResponse({ error: 'first_booking' }, 403);
  }
  if (!previous && !b.terms) {
    // a new client books only with the rules ticked in the app (the tick at the first registration / booking)
    return jsonResponse({ error: 'terms' }, 403);
  }

  const fields = [];
  for (const form of Array.isArray(previous && previous.forms) ? previous.forms : []) {
    for (const v of Array.isArray(form && form.values) ? form.values : []) {
      if (v && v.fieldID && v.value !== undefined && v.value !== null && v.value !== '') {
        fields.push({ id: v.fieldID, value: v.value });
      }
    }
  }
  if (!previous) fields.push({ id: 3583430, value: 'yes' });   // the terms, ticked in the app
  const names = b.name.split(' ');
  const booked = [];
  const failed = [];
  for (const time of times) {   // one by one, as separate bookings
    try {
      // a code pays for the hour: booked as the studio (admin) — Acuity asks for no form fields and no payment —
      // so the hour is checked free first (admin bookings skip Acuity's availability check)
      if (paidByCode) {
        const chk = await fetch('https://acuityscheduling.com/api/v1/availability/check-times', {
          method: 'POST',
          headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
          body: JSON.stringify([{
            datetime: time,
            appointmentTypeID: Number(XBODY_ACUITY_BOOKING.appointmentTypeID),
            calendarID: Number(XBODY_ACUITY_BOOKING.calendarID),
          }]),
        });
        const list = await chk.json().catch(() => null);
        if (!chk.ok || !Array.isArray(list) || !list[0] || list[0].valid !== true) {
          failed.push({ time, error: 'taken' });
          continue;
        }
      }
      const resp = await fetch('https://acuityscheduling.com/api/v1/appointments' + (paidByCode ? '?admin=true' : ''), {
        method: 'POST',
        headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          datetime: time,
          appointmentTypeID: Number(XBODY_ACUITY_BOOKING.appointmentTypeID),
          calendarID: Number(XBODY_ACUITY_BOOKING.calendarID),
          // the client as registered in the app (not a name from an earlier booking, e.g. a card holder's)
          firstName: names[0] || (previous && previous.firstName) || '',
          lastName: (names[0] ? names.slice(1).join(' ') : '') || (previous && previous.lastName) || '',
          email: (previous && previous.email) || email,
          phone: (previous && previous.phone) || b.phone,
          timezone: XBODY_ACUITY_BOOKING.timezone,
          smsOptIn: b.sms,
          certificate: b.code || undefined,   // a package / coupon (Fullpass…): Acuity counts it on this hour
          fields,
          notes: guarantee ? guarantee.note : undefined,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data && data.id) {
        booked.push({ time, id: data.id, appointment: xbodyApptItem(data) });   // the app shows it at once
      } else {
        console.warn('[xbody-book] Acuity refused', time, resp.status, JSON.stringify(data).slice(0, 300));
        // only "not available" means someone took the hour; anything else (a required form field, payment, a
        // client rule) is what Acuity's own form asks for: the app sends the client there for this hour
        const why = `${(data && data.error) || ''} ${(data && data.message) || ''}`;
        const taken = /not[_ ]?available|unavailable|no longer|already booked|time.*taken/i.test(why);
        const badCode = !taken && b.code && /certificate|coupon|package|code/i.test(why);
        failed.push({ time, error: taken ? 'taken' : badCode ? 'code' : paidByCode ? 'failed' : 'form' });
      }
    } catch (err) {
      failed.push({ time, error: paidByCode ? 'failed' : 'form' });
    }
  }
  if (guarantee && guarantee.id) {   // the guarantee is used: it names its bookings and cannot book again
    await xbodyStripe(env, 'POST', `setup_intents/${guarantee.id}`, {
      'metadata[acuity]': booked.map((x) => x.id).join(',') || 'none',
    }).catch((err) => console.warn('[xbody-book] setup intent mark failed:', err.message));
  }
  if (failed.some((f) => f.error === 'code') && !booked.length) await xbodyDropCode(env, email, b.phone);
  else if (codeKept && booked.length) await xbodyKeepCode(env, email, b.phone, codeKept);
  if (booked.length) {
    await dropXbodyApptCache(env, email);
    for (const t of booked) xbodyAvailMemo.delete(`${XBODY_ACUITY_BOOKING.calendarID}:${t.time.slice(0, 7)}`);
  }
  const card = booked.length && guarantee && guarantee.card ? guarantee.card : undefined;   // the phone keeps it
  const code = codeKept && booked.length ? codeKept : undefined;   // and the code with its end
  return jsonResponse({ booked, failed, card, code }, booked.length || !failed.length ? 200 : 409);
}

/**
 * Change / cancel a client's own XBODY Burgas hour inside the app (no Acuity page, so nothing of the app has to
 * live in the Acuity account, which is shared with the other studio):
 *   POST /api/xbody/cancel     { email, phone, id }        → PUT /appointments/:id/cancel
 *   POST /api/xbody/reschedule { email, phone, id, time }  → PUT /appointments/:id/reschedule
 * The same proof as for booking: the appointment's e-mail and phone. Only calendar 4715375; the calls go without
 * admin=true, so Acuity applies its own rules for clients (how late a change / cancellation is allowed, free hours).
 */
async function xbodyReadManage(request, withTime) {
  let body;
  try {
    const raw = await request.text();
    if (raw.length > 2048) return { error: jsonResponse({ error: 'Твърде голяма заявка.' }, 413) };
    body = JSON.parse(raw);
  } catch (_) {
    return { error: jsonResponse({ error: 'Невалидна заявка.' }, 400) };
  }
  const out = {
    email: String((body && body.email) || '').trim().toLowerCase(),
    phone: String((body && body.phone) || '').trim().slice(0, 40),
    id: String((body && body.id) || ''),
    time: String((body && body.time) || ''),
    calendar: String((body && body.calendar) || XBODY_ACUITY_BOOKING.calendarID),   // the studio app's other studio
  };
  if (!XBODY_ACUITY_CALENDARS[out.calendar]) return { error: jsonResponse({ error: 'Невалидни данни.' }, 400) };
  let ok = out.email.includes('@') && xbodyPhoneKey(out.phone).length >= 6 && /^\d{1,15}$/.test(out.id);
  if (ok && withTime) {
    const ms = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:?\d{2}$/.test(out.time)
      ? new Date(out.time.replace(/([+-]\d{2})(\d{2})$/, '$1:$2')).getTime() : NaN;
    ok = Number.isFinite(ms) && ms > Date.now() && ms < Date.now() + 120 * 86400000;
  }
  if (!ok) return { error: jsonResponse({ error: 'Невалидни данни.' }, 400) };
  return out;
}

/** The appointment, if it is this client's XBODY Burgas hour; else an answer to send back. */
async function xbodyOwnAppointment(env, b) {
  const auth = btoa(`${env.ACUITY_USER_ID}:${env.ACUITY_API_KEY}`);
  const resp = await fetch(`https://acuityscheduling.com/api/v1/appointments/${b.id}`, {
    headers: { Authorization: `Basic ${auth}` },
  }).catch(() => null);
  if (!resp || (!resp.ok && resp.status !== 404)) return { error: jsonResponse({ error: 'Няма връзка със системата за записване.' }, 502) };
  const appt = resp.ok ? await resp.json().catch(() => null) : null;
  const mine = appt && String(appt.calendarID || '') === b.calendar && xbodyIsTheirs(appt, b.email, b.phone);   // e-mail OR phone
  if (!mine) return { error: jsonResponse({ error: 'not_found' }, 404) };
  if (appt.canceled) {   // canceled elsewhere (Acuity's page, the studio): the client's cached list is stale
    await dropXbodyApptCache(env, b.email);
    return { error: jsonResponse({ error: 'already_canceled' }, 409) };
  }
  return { appt, auth };
}

/** Acuity's answer to a change: ok, or a short reason for the app. */
async function xbodyAcuityChange(url, auth, body) {
  const resp = await fetch(url, {
    method: 'PUT',
    headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => null);
  if (!resp) return { status: 502, error: 'network' };
  const data = await resp.json().catch(() => ({}));
  if (resp.ok) return { status: 200, data };
  console.warn('[xbody-manage] Acuity refused', resp.status, JSON.stringify(data).slice(0, 200));
  return { status: resp.status === 400 || resp.status === 403 ? 409 : 502, error: String((data && data.error) || 'refused') };
}

async function xbodyAfterChange(env, email, times) {
  await dropXbodyApptCache(env, email);
  for (const t of times) {
    if (!t) continue;
    const ym = String(t).slice(0, 7);
    for (const k of [...xbodyAvailMemo.keys()]) if (k.endsWith(`:${ym}`)) xbodyAvailMemo.delete(k);
  }
}

export async function handleXbodyCancel(request, env) {
  if (!env.ACUITY_USER_ID || !env.ACUITY_API_KEY) return jsonResponse({ error: 'Acuity API не е конфигуриран.' }, 503);
  const b = await xbodyReadManage(request, false);
  if (b.error) return b.error;
  const own = await xbodyOwnAppointment(env, b);
  if (own.error) return own.error;
  if (own.appt.canClientCancel === false) return jsonResponse({ error: 'too_late' }, 409);
  const r = await xbodyAcuityChange(`https://acuityscheduling.com/api/v1/appointments/${b.id}/cancel`, own.auth,
    { cancelNote: 'Отказан от клиента в приложението XBODY' });
  if (r.error) return jsonResponse({ error: r.error }, r.status);
  await xbodyAfterChange(env, b.email, [own.appt.datetime]);
  return jsonResponse({ ok: true, id: Number(b.id) });
}

export async function handleXbodyReschedule(request, env) {
  if (!env.ACUITY_USER_ID || !env.ACUITY_API_KEY) return jsonResponse({ error: 'Acuity API не е конфигуриран.' }, 503);
  const b = await xbodyReadManage(request, true);
  if (b.error) return b.error;
  const own = await xbodyOwnAppointment(env, b);
  if (own.error) return own.error;
  if (own.appt.canClientReschedule === false) return jsonResponse({ error: 'too_late' }, 409);
  // the studio's rule, whatever Acuity allows: no move in the last 24 hours before the hour
  if (Date.parse(String(own.appt.datetime || '').replace(/([+-]\d{2})(\d{2})$/, '$1:$2')) - Date.now() < XBODY_NO_MOVE_MS) return jsonResponse({ error: 'too_late' }, 409);
  const r = await xbodyAcuityChange(`https://acuityscheduling.com/api/v1/appointments/${b.id}/reschedule`, own.auth, {
    datetime: b.time,
    calendarID: Number(b.calendar),
    timezone: XBODY_ACUITY_BOOKING.timezone,
  });
  if (r.error) return jsonResponse({ error: r.error === 'network' ? r.error : 'taken' }, r.status);
  await xbodyAfterChange(env, b.email, [own.appt.datetime, b.time]);
  return jsonResponse({ ok: true, id: Number(b.id), time: (r.data && r.data.datetime) || b.time });
}

/** an XBODY calendar's coming hours (from yesterday), read once a minute for everybody: the phone match (a client
 *  who mistyped the e-mail is still found by the phone) needs the calendar's list, not one read per client */
async function xbodyComing(env, cal) {
  const key = `xbody:scoming:${cal}`;
  if (env.page_content) { const c = await env.page_content.get(key).catch(() => null); if (c) return JSON.parse(c); }
  const u = new URL('https://acuityscheduling.com/api/v1/appointments');
  u.searchParams.set('calendarID', cal);
  u.searchParams.set('minDate', new Date(Date.now() - 86400000).toISOString().slice(0, 10));
  u.searchParams.set('max', '500');
  u.searchParams.set('excludeForms', 'true');
  const resp = await fetch(u.toString(), { headers: { Authorization: `Basic ${btoa(`${env.ACUITY_USER_ID}:${env.ACUITY_API_KEY}`)}` } });
  if (!resp.ok) throw new Error('acuity coming ' + resp.status);
  const all = await resp.json();
  const list = (Array.isArray(all) ? all : []).map((a) => ({ ...xbodyApptItem(a), email: a.email || '', phone: a.phone || '' }));
  if (env.page_content) await env.page_content.put(key, JSON.stringify(list), { expirationTtl: 60 }).catch(() => {});
  return list;
}
/** an hour is the client's when its e-mail OR its phone is theirs (a client mistypes one of the two, never both) */
function xbodyIsTheirs(a, email, phone) {
  email = String(email || '').trim().toLowerCase();
  return Boolean(a) && ((email.includes('@') && String(a.email || '').trim().toLowerCase() === email) ||
    (xbodyPhoneKey(phone).length >= 6 && xbodyPhoneKey(a.phone) === xbodyPhoneKey(phone)));
}

/** XBODY Burgas in the studio app (studio-platform): one client's Acuity hours. The client is signed in on their own
 *  phone (a device token), so an hour is theirs when its e-mail OR its phone is the profile's: a client mistypes one of
 *  the two, never both. Two reads, cached 60 s: by e-mail (the history) and the calendar's coming hours (by phone).
 *  Cancel / move: the hour is read and checked the same way, then goes through the handlers above with its own
 *  e-mail and phone (xbody.html's public cancel keeps e-mail AND phone: anyone can type a phone there). */
export function xbodyStudioClient(env) {
  if (!env.ACUITY_USER_ID || !env.ACUITY_API_KEY) return null;
  const auth = btoa(`${env.ACUITY_USER_ID}:${env.ACUITY_API_KEY}`);
  const keyOf = (email, phone, cal) => `xbody:sappt:${cal}:${String(email).toLowerCase()}:${xbodyPhoneKey(phone)}`;
  const okEmail = (e) => String(e || '').includes('@');
  const okPhone = (p) => xbodyPhoneKey(p).length >= 6;
  const theirs = (a, email, phone, cal) => a && String(a.calendarID || '') === cal && xbodyIsTheirs(a, email, phone);
  const get = async (params) => {
    const u = new URL('https://acuityscheduling.com/api/v1/appointments');
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    const resp = await fetch(u.toString(), { headers: { Authorization: `Basic ${auth}` } });
    if (!resp.ok) throw new Error('acuity appointments ' + resp.status);
    const all = await resp.json();
    return Array.isArray(all) ? all : [];
  };
  const call = async (handler, body, email, phone) => {
    if (!body.calendar) return { error: 'not_found', status: 404 };
    // the hour as Acuity has it: theirs by e-mail or phone → the handler gets the hour's own e-mail and phone
    const resp = await fetch(`https://acuityscheduling.com/api/v1/appointments/${encodeURIComponent(body.id)}`, { headers: { Authorization: `Basic ${auth}` } }).catch(() => null);
    if (!resp) return { error: 'taken', status: 409 };
    const appt = resp.ok ? await resp.json().catch(() => null) : null;
    if (!theirs(appt, String(email || '').trim().toLowerCase(), phone, body.calendar)) return { error: 'not_found', status: 404 };
    const r = await handler(new Request('https://studio.local/api/xbody/manage', { method: 'POST',
      body: JSON.stringify({ ...body, email: String(appt.email || '').trim().toLowerCase(), phone: appt.phone }) }), env);
    const d = await r.json().catch(() => ({}));
    if (env.page_content) {
      await env.page_content.delete(keyOf(email, phone, body.calendar)).catch(() => {});
      await env.page_content.delete(`xbody:scoming:${body.calendar}`).catch(() => {});
    }
    return r.status === 200 ? { ok: true } : { error: d.error === 'too_late' || d.error === 'already_canceled' ? 'too_late' : d.error === 'not_found' ? 'not_found' : 'taken', status: r.status === 404 ? 404 : 409 };
  };
  return {
    async list(email, phone, acu) {
      email = String(email || '').trim().toLowerCase();
      const booking = xbodyAcuityOf(acu);
      if (!booking || (!okEmail(email) && !okPhone(phone))) return [];
      const cal = booking.calendarID;
      const key = keyOf(email, phone, cal);
      if (env.page_content) {
        const c = await env.page_content.get(key).catch(() => null);
        if (c) return JSON.parse(c);
      }
      const byEmail = okEmail(email) ? await get({ email, calendarID: cal, minDate: new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10),
        showall: 'true', max: '60', excludeForms: 'true' }) : [];
      const byPhone = okPhone(phone) ? (await xbodyComing(env, cal)).filter((a) => xbodyPhoneKey(a.phone) === xbodyPhoneKey(phone)) : [];
      const seen = new Set();
      const out = [...byEmail, ...byPhone].filter((a) => theirs(a, email, phone, cal) && !seen.has(a.id) && seen.add(a.id))
        .map((a) => ({ id: a.id, datetime: a.datetime, canceled: Boolean(a.canceled),
          canCancel: a.canClientCancel !== false, canMove: a.canClientReschedule !== false }));
      if (env.page_content) await env.page_content.put(key, JSON.stringify(out), { expirationTtl: 60 }).catch(() => {});
      return out;
    },
    cancel: (email, phone, id, acu) => call(handleXbodyCancel, { id, calendar: (xbodyAcuityOf(acu) || {}).calendarID }, email, phone),
    move: (email, phone, id, time, acu) => call(handleXbodyReschedule, { id, time, calendar: (xbodyAcuityOf(acu) || {}).calendarID }, email, phone),
  };
}

/** an Acuity appointment as the app's list keeps it (the list and a just-made booking use the same shape) */
function xbodyApptItem(appt) {
  return {
    id: appt.id,
    date: appt.date || '',
    time: (appt.time || '').trim(),
    endTime: (appt.endTime || '').trim(),
    datetime: appt.datetime || '',
    type: appt.type || 'Час',
    duration: appt.duration || '',
    calendar: appt.calendar || '',
    calendarID: appt.calendarID || null,
    location: appt.location || '',
    canceled: Boolean(appt.canceled),
    canClientCancel: Boolean(appt.canClientCancel),
    canClientReschedule: Boolean(appt.canClientReschedule),
    confirmationPage: appt.confirmationPage || ''
  };
}

export async function handleXbodyAppointments(request, env) {
  const userId = env.ACUITY_USER_ID;
  const apiKey = env.ACUITY_API_KEY;
  if (!userId || !apiKey) {
    return jsonResponse({ error: 'Acuity API не е конфигуриран.' }, 503);
  }

  const url = new URL(request.url);
  const email = String(url.searchParams.get('email') || '').trim().toLowerCase();
  if (!email || !email.includes('@')) {
    return jsonResponse({ error: 'Липсва валиден имейл.' }, 400);
  }

  const phone = String(url.searchParams.get('phone') || '').slice(0, 40);
  const forceRefresh = url.searchParams.get('refresh') === '1';
  const cacheKey = `xbody:appt:${email}`;

  if (!forceRefresh && env.page_content) {
    try {
      const cached = await env.page_content.get(cacheKey);
      if (cached) {
        const payload = JSON.parse(cached);
        if (!payload.version) {
          payload.version = computeXbodyApptVersion(payload.upcoming, payload.past);
        }
        // kept for another phone (or none): read again, the phone's own hours may differ
        if ((payload.phoneKey || '') === xbodyPhoneKey(phone)) return jsonResponse(payload, 200, { cacheControl: 'private, no-store' });   // a cancel must show at once
      }
    } catch (err) {
      console.warn('[xbody-appointments] KV cache read failed:', err.message);
    }
  }

  const acuityUrl = new URL('https://acuityscheduling.com/api/v1/appointments');
  acuityUrl.searchParams.set('email', email);
  acuityUrl.searchParams.set('showall', 'true');
  acuityUrl.searchParams.set('max', '40');
  acuityUrl.searchParams.set('direction', 'DESC');
  acuityUrl.searchParams.set('excludeForms', 'true');

  const auth = btoa(`${userId}:${apiKey}`);
  let resp;
  try {
    resp = await fetch(acuityUrl.toString(), {
      headers: { Authorization: `Basic ${auth}` }
    });
  } catch (err) {
    console.error('[xbody-appointments] fetch error:', err.message);
    return jsonResponse({ error: 'Неуспешна връзка с Acuity.' }, 502);
  }

  if (!resp.ok) {
    const body = await resp.text().catch(() => '');
    console.error('[xbody-appointments] Acuity error:', resp.status, body.slice(0, 200));
    return jsonResponse({ error: 'Грешка при зареждане на резервациите.' }, resp.status === 401 ? 503 : 502);
  }

  const appointments = await resp.json();
  if (!Array.isArray(appointments)) {
    return jsonResponse({ error: 'Неочакван отговор от Acuity.' }, 502);
  }
  // the e-mail mistyped once: the coming hours with this phone are theirs too (XBODY Burgas' calendar)
  if (xbodyPhoneKey(phone).length >= 6) {
    try {
      for (const a of await xbodyComing(env, XBODY_ACUITY_BOOKING.calendarID)) {
        if (xbodyPhoneKey(a.phone) === xbodyPhoneKey(phone) && !appointments.some((x) => String(x.id) === String(a.id))) appointments.push(a);
      }
    } catch (err) { console.warn('[xbody-appointments] by phone failed:', err.message); }
  }

  const now = Date.now();
  const upcoming = [];
  const past = [];

  for (const appt of appointments) {
    const item = xbodyApptItem(appt);

    const when = item.datetime ? new Date(item.datetime).getTime() : NaN;
    if (!item.canceled && Number.isFinite(when) && when >= now) {
      upcoming.push(item);
    } else {
      past.push(item);
    }
  }

  upcoming.sort((a, b) => new Date(a.datetime).getTime() - new Date(b.datetime).getTime());

  const payload = {
    upcoming,
    past,
    phoneKey: xbodyPhoneKey(phone),
    fetchedAt: Date.now(),
    version: computeXbodyApptVersion(upcoming, past)
  };

  if (env.page_content) {
    try {
      await env.page_content.put(cacheKey, JSON.stringify(payload), {
        expirationTtl: XBODY_APPT_CACHE_TTL_SEC
      });
    } catch (err) {
      console.warn('[xbody-appointments] KV cache write failed:', err.message);
    }
  }

  return jsonResponse(payload, 200, { cacheControl: 'private, no-store' });
}

/** FitPlan AI routes — delegated to fitness/worker.js (uses FITNESS_KV or page_content). */
function isFitnessRoute(pathname, method) {
  if (method === 'GET' && (pathname === '/api/health' || pathname === '/api/exercises/search')) return true;
  if (method === 'GET' && pathname === '/api/admin/fitplan/guidelines') return true;
  if (method === 'GET' && pathname === '/api/admin/fitplan/translate-exercises') return true;
  if (method === 'GET' && pathname === '/api/admin/fitplan/classify-exercises') return true;
  if (method === 'GET' && pathname === '/api/admin/fitplan/exercise-catalog') return true;
  if (method === 'GET' && pathname === '/api/admin/fitplan/exercise-catalog/export') return true;
  if (method === 'GET' && pathname === '/api/admin/fitplan/consultations') return true;
  if (method === 'GET' && pathname === '/api/admin/fitplan/consult-config') return true;
  if (method === 'GET' && pathname === '/api/admin/fitplan/client-programs') return true;
  if (method === 'GET' && /^\/api\/admin\/fitplan\/exercise-catalog\/[A-Za-z0-9_-]+$/.test(pathname)) return true;
  if (method === 'PUT' && /^\/api\/admin\/fitplan\/exercise-catalog\/[A-Za-z0-9_-]+$/.test(pathname)) return true;
  if (method === 'DELETE' && /^\/api\/admin\/fitplan\/client-programs\/[A-Za-z0-9_-]+$/.test(pathname)) return true;
  if (method === 'POST' && /^\/api\/admin\/fitplan\/client-programs\/[A-Za-z0-9_-]+\/delete$/.test(pathname)) return true;
  if (method === 'GET' && /^\/api\/admin\/fitplan\/client-programs\/[A-Za-z0-9_-]+\/plan$/.test(pathname)) return true;
  if (method === 'POST' && (pathname === '/api/plan/generate' || pathname === '/api/fitplan/consultation' || pathname === '/api/coach' || pathname === '/api/admin/fitplan/guidelines' || pathname === '/api/admin/fitplan/translate-exercises' || pathname === '/api/admin/fitplan/classify-exercises' || pathname === '/api/admin/fitplan/exercise-catalog/import' || pathname === '/api/admin/fitplan/exercise-catalog/save' || pathname === '/api/admin/fitplan/consult-config' || pathname === '/api/admin/fitplan/client-programs' || /^\/api\/admin\/fitplan\/consultations\/[A-Za-z0-9_-]+\/read$/.test(pathname) || /^\/api\/admin\/fitplan\/client-programs\/[A-Za-z0-9_-]+\/(generate|approve|plan)$/.test(pathname))) return true;
  if (method === 'GET' && /^\/api\/plan\/[A-Za-z0-9-]{8,64}$/.test(pathname)) return true;
  return false;
}

function fitnessEnv(env) {
  return { ...env, FITNESS_KV: env.FITNESS_KV || env.page_content };
}

/**
 * Endpoint-и под /api/admin/*, които се викат от КЛИЕНТСКИ страници и затова
 * не могат да искат admin тайна. Само четене на публични данни:
 *
 *   /api/admin/get-blacklist          → food-picker.html
 *   /api/admin/get-all-protocol-images→ protocol-landing.html
 *
 * update-client-plan вече е само за админа: готовият план от въпросника се
 * записва в клиентския запис от самия сървър (generatePlanAndSave), а не от
 * браузъра — иначе всеки с чужд clientId можеше да подмени плана на клиент.
 */
const CLIENT_REACHABLE_ADMIN_ROUTES = new Set([
  '/api/admin/get-blacklist',
  '/api/admin/get-all-protocol-images',
]);

/** Маршрути извън /api/admin/*, които също са само за админа. */
const ADMIN_ONLY_ROUTES = new Set([
  '/api/push/send',
]);

function isClientReachableAdminRoute(pathname) {
  return CLIENT_REACHABLE_ADMIN_ROUTES.has(pathname);
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    
    console.log(`${request.method} ${url.pathname}`);

    // Nutriin на собствен домейн (nutriin.app): страниците от сайта, /api/ продължава надолу.
    const appDomainResp = await handleAppDomain(request, env);
    if (appDomainResp) return appDomainResp;

    // the studio platform (many studios: /api/s/…) answers its own preflight and routes
    const studioResp = (await handleStudioSite(request, env)) ||
      (await handleStudioApi(request, env, ctx, { rateLimit: (name) => checkRateLimit(env, request, name),
        // XBODY Burgas in the studio app while Acuity still runs: its free hours (the same cached answer as xbody.html's)
        acuityFree: async (ym, acu) => {
          const booking = xbodyAcuityOf(acu);
          if (!booking) return null;   // a calendar not in the list: no hours (never a double booking)
          const r = await handleXbodyAvailability(new Request(`https://studio.local/api/xbody/availability?month=${ym}`), env, ctx, booking);
          return r.status === 200 ? ((await r.json()).days || {}) : null;
        },
        // …and the client's own Acuity hours in "my hours" of the studio app (cancel / move through Acuity)
        acuityClient: xbodyStudioClient(env),
        // „Продължете в Nutriin“ (studio-platform/menu-move.js): the client's parcel → the one-time link
        move: async (parcel) => {
          const r = await handleHandoffCreate(new Request('https://studio.local/api/handoff', { method: 'POST', body: JSON.stringify(parcel) }), env);
          return r.status === 200 ? (await r.json()).url : '';
        },
        // "Хранене за целите" (studio-platform/nutrition.js): client text in Bulgarian → the strongest Gemini Flash; JSON; the
        // daily budget. 'write' thinks (the foods, the day by the scale); 'proof' — a Bulgarian editor's pass over the same JSON.
        // The answer is cached for 30 days per kind of person, so the two calls are rare.
        ai: async (prompt, kind, pic) => {
          if (!(await budgetOk(env, 'free'))) throw new Error('budget');
          // „Моето меню“ (studio-platform/menu-ai.js): a question about the menu, a photo of a meal — Gemini only, with the client's consent
          // short answers in Bulgarian → the Flash with the best Bulgarian; reading a plate → the stronger Flash. Both without thinking: the
          // rules, the menu and the sums are ready, the model only says or names — thinking would cost more than the whole answer
          if (kind === 'chat') return callGemini(env, prompt, STUDIO_CHAT_MODEL, 450, true, 'minimal');
          if (kind === 'plate') return callGeminiVision(env, prompt, pic.data, pic.mime, STUDIO_PLATE_MODEL, 700, 'minimal');
          // 'text': the admin's text helper — plain Bulgarian prose, not JSON
          if (kind === 'text') return callGemini(env, prompt, STUDIO_NUTRI_MODEL, 4000, false, 'low', 0.5);
          if (kind === 'page') return callGemini(env, prompt, STUDIO_NUTRI_MODEL, 6000, true, 'low', 0.5);   // the whole service page, JSON
          return callGemini(env, prompt, STUDIO_NUTRI_MODEL, 3000, true, kind === 'proof' ? 'low' : 'medium', kind === 'proof' ? 0.1 : 0.4);
        } }));
    if (studioResp) return studioResp;

    // Handle CORS preflight
    if (request.method === 'OPTIONS') {
      console.log('CORS preflight request');
      return new Response(null, { 
        status: 204,
        headers: CORS_HEADERS 
      });
    }

    // ── Централен admin guard (deny by default) ───────────────────────────
    // Всеки /api/admin/* маршрут изисква валиден X-Admin-Secret, независимо
    // дали конкретният handler проверява сам. Нови admin endpoint-и са
    // защитени автоматично, без да се разчита на човешка дисциплина.
    if ((url.pathname.startsWith('/api/admin/') && !isClientReachableAdminRoute(url.pathname)) || ADMIN_ONLY_ROUTES.has(url.pathname)) {
      const authErr = requireAdminAuth(request, env);
      if (authErr) return authErr;
    }

    try {
      // Лек endpoint за проверка на тайната при вход в админ панела.
      // Стига дотук само ако guard-ът по-горе е пропуснал заявката.
      if (url.pathname === '/api/admin/verify' && request.method === 'POST') {
        return jsonResponse({ success: true });
      }

      // Route handling
      if (url.pathname === '/api/validate-questionnaire' && request.method === 'POST') {
        const rlErr = await checkRateLimit(env, request, 'VALIDATE_QUESTIONNAIRE');
        if (rlErr) return rlErr;
        return await handleValidateQuestionnaire(request, env);
      } else if (url.pathname === '/api/generate-plan' && request.method === 'POST') {
        const rlErr = await checkRateLimit(env, request, 'GENERATE_PLAN');
        if (rlErr) return rlErr;
        return await handleGeneratePlan(request, env, ctx);
      } else if (url.pathname === '/api/generate-plan-async' && request.method === 'POST') {
        const rlErr = await checkRateLimit(env, request, 'GENERATE_PLAN');
        if (rlErr) return rlErr;
        return await handleGeneratePlanAsync(request, env, ctx);
      } else if (url.pathname === '/api/plan-job-status' && request.method === 'GET') {
        return await handleGetPlanJobStatus(request, env);
      } else if (url.pathname === '/api/clinical-protocols' && request.method === 'GET') {
        return handleGetClinicalProtocols();
      } else if (url.pathname === '/api/chat' && request.method === 'POST') {
        const rlErr = await checkRateLimit(env, request, 'CHAT');
        if (rlErr) return rlErr;
        return await gatedRun(request, env, 'chat', () => handleChat(request, env));
      } else if (url.pathname === '/api/analyze-food-image' && request.method === 'POST') {
        const rlErr = await checkRateLimit(env, request, 'FOOD_ANALYSIS');
        if (rlErr) return rlErr;
        return await gatedRun(request, env, 'photo', () => handleAnalyzeFoodImage(request, env));
      } else if (url.pathname === '/api/analyze-menu-image' && request.method === 'POST') {
        const rlErr = await checkRateLimit(env, request, 'FOOD_ANALYSIS');
        if (rlErr) return rlErr;
        return await gatedRun(request, env, 'menu_photo', () => handleAnalyzeMenuImage(request, env));
      } else if (url.pathname === '/api/analyze-kids-food' && request.method === 'POST') {
        const rlErr = await checkRateLimit(env, request, 'FOOD_ANALYSIS');
        if (rlErr) return rlErr;
        return await handleAnalyzeKidsFoodImage(request, env);
      } else if (url.pathname === '/api/report-problem' && request.method === 'POST') {
        return await handleReportProblem(request, env, ctx);
      } else if (url.pathname === '/api/contact' && request.method === 'POST') {
        return await handleContactMessage(request, env, ctx);
      } else if (url.pathname === '/api/save-client-data' && request.method === 'POST') {
        return await handleSaveClientData(request, env, ctx);
      } else if (url.pathname === '/api/admin/council-stats' && request.method === 'GET') {
        return await handleCouncilStats(request, env);
      } else if (url.pathname === '/api/admin/get-reports' && request.method === 'GET') {
        return await handleGetReports(request, env);
      } else if (url.pathname === '/api/admin/get-contact-messages' && request.method === 'GET') {
        return await handleGetContactMessages(request, env);
      } else if (url.pathname === '/api/admin/save-prompt' && request.method === 'POST') {
        return await handleSavePrompt(request, env);
      } else if (url.pathname === '/api/admin/get-default-prompt' && request.method === 'GET') {
        return await handleGetDefaultPrompt(request, env);
      } else if (url.pathname === '/api/admin/save-model' && request.method === 'POST') {
        return await handleSaveModel(request, env);
      } else if (url.pathname === '/api/admin/save-chat-model' && request.method === 'POST') {
        return await handleSaveChatModel(request, env);
      } else if (url.pathname === '/api/admin/save-chat-mode-config' && request.method === 'POST') {
        return await handleSaveChatModeConfig(request, env);
      } else if (url.pathname === '/api/admin/chat-mode-config' && request.method === 'GET') {
        return await handleGetChatModeConfig(request, env);
      } else if (url.pathname === '/api/admin/save-protocol-config' && request.method === 'POST') {
        return await handleSaveProtocolConfig(request, env);
      } else if (url.pathname === '/api/admin/save-vision-config' && request.method === 'POST') {
        return await handleSaveVisionConfig(request, env);
      } else if (url.pathname === '/api/admin/save-step-token-limits' && request.method === 'POST') {
        return await handleSaveStepTokenLimits(request, env);
      } else if (url.pathname === '/api/generate-protocol' && request.method === 'POST') {
        const rlErr = await checkRateLimit(env, request, 'PROTOCOL_AI');
        if (rlErr) return rlErr;
        const budgetErr = await freeBudgetGuard(env);
        if (budgetErr) return budgetErr;
        return await handleGenerateProtocol(request, env);
      } else if (url.pathname === '/api/generate-emoeat-analysis' && request.method === 'POST') {
        // Купен личен анализ (2,99 €) → кредит на устройството/акаунта; изразходва се при успех.
        const emoBody = await request.clone().json().catch(() => ({}));
        let emoHolder = '';
        for (const h of [emoBody.userId, emoBody.deviceId]) {
          if (!emoHolder && /^[A-Za-z0-9_-]{8,128}$/.test(String(h || '')) && (await emoeatCredit(env, String(h))) > 0) emoHolder = String(h);
        }
        if (emoHolder) {
          const res = await handleGenerateEmoeatAnalysis(request, env);
          if (res.ok) await useEmoeatCredit(env, emoHolder);
          return res;
        }
        // Turnstile (ако е включен): безплатният AI анализ — само за хора. Без жетон EmoEat показва
        // основния план за модела, затова отказът не чупи страницата. Платилите не минават оттук.
        const emoHuman = await verifyTurnstile(env, emoBody.turnstile, request);
        if (!emoHuman.ok) return jsonResponse({ error: 'bot', reason: emoHuman.reason, message: BOT_MESSAGE }, 403);
        return await gatedRun(request, env, 'emoeat_ai', () => handleGenerateEmoeatAnalysis(request, env));
      } else if (url.pathname === '/api/generate-longevity-protocol' && request.method === 'POST') {
        return await handleGenerateLongevityProtocol(request, env);
      } else if (url.pathname === '/api/admin/get-config' && request.method === 'GET') {
        return await handleGetConfig(request, env);
      } else if (url.pathname === '/api/admin/get-validation-config' && request.method === 'GET') {
        return await handleGetValidationConfig(request, env);
      } else if (url.pathname === '/api/admin/save-validation-config' && request.method === 'POST') {
        return await handleSaveValidationConfig(request, env);
      } else if (url.pathname === '/api/admin/get-ai-logs' && request.method === 'GET') {
        return await handleGetAILogs(request, env);
      } else if (url.pathname === '/api/admin/cleanup-ai-logs' && request.method === 'POST') {
        return await handleCleanupAILogs(request, env);
      } else if (url.pathname === '/api/admin/export-ai-logs' && request.method === 'GET') {
        return await handleExportAILogs(request, env);
      } else if (url.pathname === '/api/admin/get-blacklist' && request.method === 'GET') {
        return await handleGetBlacklist(request, env);
      } else if (url.pathname === '/api/admin/add-to-blacklist' && request.method === 'POST') {
        return await handleAddToBlacklist(request, env);
      } else if (url.pathname === '/api/admin/remove-from-blacklist' && request.method === 'POST') {
        return await handleRemoveFromBlacklist(request, env);
      } else if (url.pathname === '/api/admin/set-blacklist' && request.method === 'POST') {
        return await handleSetBlacklist(request, env);
      } else if (url.pathname === '/api/admin/get-whitelist' && request.method === 'GET') {
        return await handleGetWhitelist(request, env);
      } else if (url.pathname === '/api/admin/add-to-whitelist' && request.method === 'POST') {
        return await handleAddToWhitelist(request, env);
      } else if (url.pathname === '/api/admin/remove-from-whitelist' && request.method === 'POST') {
        return await handleRemoveFromWhitelist(request, env);
      } else if (url.pathname === '/api/admin/get-mainlist' && request.method === 'GET') {
        return await handleGetMainlist(request, env);
      } else if (url.pathname === '/api/admin/set-mainlist' && request.method === 'POST') {
        return await handleSetMainlist(request, env);
      } else if (url.pathname === '/api/admin/add-to-mainlist' && request.method === 'POST') {
        return await handleAddToMainlist(request, env);
      } else if (url.pathname === '/api/admin/remove-from-mainlist' && request.method === 'POST') {
        return await handleRemoveFromMainlist(request, env);
      } else if (url.pathname === '/api/admin/clear-mainlist' && request.method === 'POST') {
        return await handleClearMainlist(request, env);
      } else if (url.pathname === '/api/admin/get-mainlist-status' && request.method === 'GET') {
        return await handleGetMainlistStatus(request, env);
      } else if (url.pathname === '/api/admin/set-mainlist-enabled' && request.method === 'POST') {
        return await handleSetMainlistEnabled(request, env);
      } else if (url.pathname === '/api/admin/get-mainlist-presets' && request.method === 'GET') {
        return await handleGetMainlistPresets(request, env);
      } else if (url.pathname === '/api/admin/save-mainlist-preset' && request.method === 'POST') {
        return await handleSaveMainlistPreset(request, env);
      } else if (url.pathname === '/api/admin/load-mainlist-preset' && request.method === 'POST') {
        return await handleLoadMainlistPreset(request, env);
      } else if (url.pathname === '/api/admin/delete-mainlist-preset' && request.method === 'POST') {
        return await handleDeleteMainlistPreset(request, env);
      } else if (url.pathname === '/api/admin/food-catalog' && request.method === 'GET') {
        return await handleGetFoodCatalogOverlay(request, env);
      } else if (url.pathname === '/api/admin/food-catalog/save' && request.method === 'POST') {
        return await handleSaveFoodCatalogOverlay(request, env);
      } else if (/^\/api\/admin\/dishes\/[^/]+\/restore$/.test(url.pathname) && request.method === 'POST') {
        return await handleRestoreDish(request, env, decodeURIComponent(url.pathname.split('/').at(-2)));
      } else if (/^\/api\/admin\/dishes\/[^/]+$/.test(url.pathname) && request.method === 'PUT') {
        return await handlePutDish(request, env, decodeURIComponent(url.pathname.split('/').pop()));
      } else if (/^\/api\/admin\/dishes\/[^/]+$/.test(url.pathname) && request.method === 'DELETE') {
        return await handleDeleteDish(request, env, decodeURIComponent(url.pathname.split('/').pop()));
      } else if (/^\/api\/admin\/food-catalog\/[^/]+$/.test(url.pathname) && request.method === 'PUT') {
        const entryId = decodeURIComponent(url.pathname.split('/').pop());
        return await handlePutFoodCatalogOverlayEntry(request, env, entryId);
      } else if (/^\/api\/admin\/food-catalog\/[^/]+$/.test(url.pathname) && request.method === 'DELETE') {
        const entryId = decodeURIComponent(url.pathname.split('/').pop());
        return await handleDeleteFoodCatalogOverlayEntry(request, env, entryId);
      } else if (url.pathname === '/api/admin/get-goal-hacks' && request.method === 'GET') {
        return await handleGetGoalHacks(request, env);
      } else if (url.pathname === '/api/admin/set-goal-hacks' && request.method === 'POST') {
        return await handleSetGoalHacks(request, env);
      } else if (url.pathname === '/api/admin/add-goal-hack' && request.method === 'POST') {
        return await handleAddGoalHack(request, env);
      } else if (url.pathname === '/api/admin/remove-goal-hack' && request.method === 'POST') {
        return await handleRemoveGoalHack(request, env);
      // Protocol Images API
      } else if (url.pathname === '/api/admin/get-all-protocol-images' && request.method === 'GET') {
        return await handleGetAllProtocolImages(request, env);
      } else if (url.pathname === '/api/admin/get-protocol-image' && request.method === 'GET') {
        return await handleGetProtocolImage(request, env);
      } else if (url.pathname === '/api/admin/upload-protocol-image' && request.method === 'POST') {
        return await handleUploadProtocolImage(request, env);
      } else if (url.pathname === '/api/admin/delete-protocol-image' && request.method === 'POST') {
        return await handleDeleteProtocolImage(request, env);
      // UI Images API (public GET + admin write)
      } else if (url.pathname === '/api/ui-images' && request.method === 'GET') {
        return await handleGetAllUIImages(request, env);
      } else if (url.pathname === '/api/admin/upload-ui-image' && request.method === 'POST') {
        return await handleUploadUIImage(request, env);
      } else if (url.pathname === '/api/admin/delete-ui-image' && request.method === 'POST') {
        return await handleDeleteUIImage(request, env);
      } else if (url.pathname === '/api/notification-config' && request.method === 'GET') {
        return await handleGetNotificationConfig(request, env);
      } else if (url.pathname === '/api/notification-config' && request.method === 'POST') {
        return await handleSaveNotificationConfig(request, env);
      } else if (url.pathname === '/api/calendar.ics' && request.method === 'GET') {
        return await handleGetCalendarIcs(request, env);
      } else if (url.pathname === '/api/push/subscribe' && request.method === 'POST') {
        return await handlePushSubscribe(request, env);
      } else if (url.pathname === '/api/push/send' && request.method === 'POST') {
        return await handlePushSend(request, env);
      } else if (url.pathname === '/api/push/vapid-public-key' && request.method === 'GET') {
        return await handleGetVapidPublicKey(request, env);
      } else if (url.pathname === '/api/admin/notification-settings' && request.method === 'GET') {
        return await handleGetNotificationSettings(request, env);
      } else if (url.pathname === '/api/admin/notification-settings' && request.method === 'POST') {
        return await handleSaveNotificationSettings(request, env);
      } else if (url.pathname === '/api/admin/notification-templates' && request.method === 'GET') {
        return await handleGetNotificationTemplates(request, env);
      } else if (url.pathname === '/api/admin/notification-templates' && request.method === 'POST') {
        return await handleSaveNotificationTemplates(request, env);
      } else if (url.pathname === '/api/admin/send-message' && request.method === 'POST') {
        return await handleAdminSendMessage(request, env);
      } else if (url.pathname === '/api/user/notification-preferences' && request.method === 'GET') {
        return await handleGetUserNotificationPreferences(request, env);
      } else if (url.pathname === '/api/user/notification-preferences' && request.method === 'POST') {
        return await handleSaveUserNotificationPreferences(request, env);
      } else if (url.pathname === '/api/user/save-profile' && request.method === 'POST') {
        return await handleSaveUserProfile(request, env);
      } else if (url.pathname === '/api/user/access' && request.method === 'GET') {
        return jsonResponse(await resolveAccess(env, url.searchParams.get('userId') || ''));
      } else if (url.pathname === '/api/turnstile/config' && request.method === 'GET') {
        return jsonResponse({ siteKey: turnstileSiteKey(env) });
      } else if (url.pathname === '/api/iris/ticket' && request.method === 'POST') {
        return await handleIrisTicket(request, env, { respond: jsonResponse });
      } else if (url.pathname === '/api/iris/status' && request.method === 'GET') {
        return await handleIrisStatus(url, env, { respond: jsonResponse });
      } else if (url.pathname === '/api/iris/pass' && request.method === 'POST') {
        return await handleIrisPass(request, env, { respond: jsonResponse, checkOwner: checkFirebaseOwner });
      } else if (url.pathname === '/api/iris/redeem' && request.method === 'POST') {
        return await handleIrisRedeem(request, env, { respond: jsonResponse });
      } else if (url.pathname.startsWith('/api/iris/gemini/') && request.method === 'POST') {
        return await handleIrisGemini(request, env, url, { notify: adminSpendNotify(env) });
      } else if (url.pathname === '/api/admin/budget' && request.method === 'GET') {
        return jsonResponse({ spentUsd: await dailySpend(env), limitUsd: await budgetLimit(env) });
      } else if (url.pathname === '/api/admin/budget' && request.method === 'POST') {
        const { limitUsd } = await request.json().catch(() => ({}));
        if (!(Number(limitUsd) > 0)) return jsonResponse({ error: 'Невалиден таван' }, 400);
        await env.page_content.put(BUDGET_KEY, String(Number(limitUsd)));
        return jsonResponse({ success: true, limitUsd: Number(limitUsd) });
      } else if (url.pathname === '/api/billing/checkout' && request.method === 'POST') {
        return await handleBillingCheckout(request, env, { respond: jsonResponse });
      } else if (url.pathname === '/api/billing/webhook' && request.method === 'POST') {
        return await handleBillingWebhook(request, env, { respond: jsonResponse });
      } else if (url.pathname === '/api/billing/confirm' && request.method === 'POST') {
        return await handleBillingConfirm(request, env, { respond: jsonResponse });
      } else if (url.pathname === '/api/rewards/content' && request.method === 'GET') {
        return await handleRewardsContent(env, { respond: jsonResponse });
      } else if (url.pathname.startsWith('/api/rewards/image/') && request.method === 'GET') {
        return await handleRewardsImage(url.pathname.split('/').pop(), env);
      } else if (url.pathname === '/api/admin/rewards/content' && request.method === 'POST') {
        return await handleAdminRewardsContent(request, env, { respond: jsonResponse });
      } else if (url.pathname === '/api/admin/rewards/image' && request.method === 'POST') {
        return await handleAdminRewardsImage(request, env, { respond: jsonResponse });
      } else if (url.pathname === '/api/admin/rewards/report' && request.method === 'GET') {
        return await handleAdminRewardsReport(url, env, { respond: jsonResponse });
      } else if (url.pathname.startsWith('/api/user/rewards') || url.pathname.startsWith('/api/rewards/')) {
        const rlErr = await checkRateLimit(env, request, 'REWARDS');
        if (rlErr) return rlErr;
        const deps = { respond: jsonResponse, checkOwner: checkFirebaseOwner };
        if (url.pathname === '/api/user/rewards' && request.method === 'POST') return await handleRewards(request, env, deps);
        if (url.pathname === '/api/user/rewards/redeem' && request.method === 'POST') return await handleRewardsRedeem(request, env, deps);
        if (url.pathname === '/api/user/rewards/challenge' && request.method === 'POST') return await handleRewardsChallenge(request, env, deps);
        if (url.pathname === '/api/rewards/event' && request.method === 'POST') return await handleRewardsEvent(request, env, deps);
        if (url.pathname === '/api/rewards/code' && request.method === 'GET') return await handleRewardCodeStatus(url, env, deps);
        if (url.pathname === '/api/rewards/invite' && request.method === 'GET') return await handleInviteStatus(url, env, deps);
        if (url.pathname === '/api/rewards/partner/verify' && request.method === 'POST') return await handlePartnerVerify(request, env, deps);
        return jsonResponse({ error: 'Not found' }, 404);
      } else if (url.pathname === '/api/billing/voucher' && request.method === 'GET') {
        return await handleVoucherStatus(url, env, { respond: jsonResponse });
      } else if (url.pathname === '/api/billing/status' && request.method === 'GET') {
        const statusDevice = /^[A-Za-z0-9_-]{8,64}$/.test(url.searchParams.get('deviceId') || '') ? url.searchParams.get('deviceId') : '';
        const statusHolder = url.searchParams.get('holder') || statusDevice;
        return jsonResponse({
          ready: billingReady(env), mode: stripeMode(env),
          prices: { products: Pricing.PRODUCTS, free: Pricing.FREE },
          ...(statusHolder ? { emoeatCredit: await emoeatCredit(env, statusHolder) } : {}),
        });
      } else if (url.pathname === '/api/admin/paywall' && request.method === 'GET') {
        return jsonResponse({ enabled: await paywallEnabled(env) });
      } else if (url.pathname === '/api/admin/paywall' && request.method === 'POST') {
        if (!env.page_content) return jsonResponse({ error: ERROR_MESSAGES.KV_NOT_CONFIGURED }, 500);
        const { enabled } = await request.json().catch(() => ({}));
        await env.page_content.put(PAYWALL_KEY, enabled === true ? 'true' : 'false');
        return jsonResponse({ success: true, enabled: enabled === true });
      } else if (url.pathname === '/api/admin/access' && request.method === 'GET') {
        const userId = url.searchParams.get('userId') || '';
        const record = await readAccess(env, userId);
        const access = normalizeAccess(record);
        return jsonResponse({ userId, record, ...access, quotas: quotaMap(access, await readUsage(env, userId, Date.now(), usageWindow(access))) });
      } else if (url.pathname === '/api/admin/access' && request.method === 'POST') {
        const body = await request.json().catch(() => ({}));
        try {
          const record = await writeAccess(env, body.userId, { tier: body.tier, until: body.until || null, source: 'admin', note: body.note || '' });
          return jsonResponse({ success: true, record });
        } catch (e) {
          return jsonResponse({ error: e.message }, 400);
        }
      } else if (url.pathname === '/api/user/delete-account' && request.method === 'POST') {
        return await handleDeleteOwnAccount(request, env);
      } else if (url.pathname === '/api/admin/wording' && request.method === 'POST') {
        return await handleWordingSave(request, env);
      } else if (url.pathname === '/api/admin/wording' && request.method === 'GET') {
        return await handleWordingList(request, env);
      } else if (url.pathname === '/api/i18n/translate' && request.method === 'POST') {
        const lite = (await getAdminConfig(env)).liteModelName;
        const geminiModel = lite && lite !== 'off' && !isDeepSeekModel(lite) ? lite : DEFAULT_GEMINI_PLAN_MODEL;
        return await handleI18nTranslate(request, env, {
          // Преводът чете и текст от екрана на клиента (планът, името) → Gemini; DeepSeek само в арената.
          callGemini: deepSeekAllowed(env)
            ? (e, prompt, _model, maxTokens, jsonMode) => callDeepSeek(e, prompt, 'deepseek-flash', maxTokens, jsonMode, 'minimal')
              .catch((err) => {
                console.warn(`[i18n] DeepSeek failed (${err.message}) — Gemini`);
                return callGemini(e, prompt, geminiModel, maxTokens, jsonMode);
              })
            : callGemini,
          model: geminiModel,
          rateLimit: () => checkRateLimit(env, request, 'I18N_TRANSLATE'),
          cors: CORS_HEADERS
        });
      } else if (url.pathname === '/api/enrichment' && request.method === 'POST') {
        return await handleEnrichmentSubmit(request, env);
      } else if (url.pathname === '/api/enrichment/get' && request.method === 'POST') {
        return await handleEnrichmentGet(request, env);
      } else if (url.pathname === '/api/enrichment/extract-labs' && request.method === 'POST') {
        return await gatedRun(request, env, 'docs', () => handleLabExtract(request, env));
      } else if (url.pathname === '/api/admin/handoff-stats' && request.method === 'GET') {
        return await handleAdminHandoffStats(request, env);
      } else if (url.pathname === '/api/session/move' && request.method === 'POST') {
        const rlErr = await checkRateLimit(env, request, 'SESSION_MOVE');
        if (rlErr) return rlErr;
        return await handleSessionMoveCreate(request, env);
      } else if (url.pathname === '/api/session/move/claim' && request.method === 'POST') {
        const rlErr = await checkRateLimit(env, request, 'SESSION_MOVE');
        if (rlErr) return rlErr;
        return await handleSessionMoveClaim(request, env);
      } else if (url.pathname === '/api/handoff' && request.method === 'POST') {
        const rlErr = await checkRateLimit(env, request, 'HANDOFF');
        if (rlErr) return rlErr;
        return await handleHandoffCreate(request, env);
      } else if (url.pathname === '/api/handoff/peek' && request.method === 'POST') {
        const rlErr = await checkRateLimit(env, request, 'HANDOFF_READ');
        if (rlErr) return rlErr;
        return await handleHandoffPeek(request, env);
      } else if (url.pathname === '/api/handoff/claim' && request.method === 'POST') {
        const rlErr = await checkRateLimit(env, request, 'HANDOFF_READ');
        if (rlErr) return rlErr;
        return await handleHandoffClaim(request, env);
      } else if (url.pathname === '/api/enrichment/resolve' && request.method === 'POST') {
        return await handleEnrichmentResolve(request, env);
      } else if (url.pathname === '/api/enrichment/extract-device' && request.method === 'POST') {
        return await gatedRun(request, env, 'docs', () => handleDeviceExtract(request, env));
      } else if (url.pathname === '/api/enrichment/assess-document' && request.method === 'POST') {
        return await gatedRun(request, env, 'docs', () => handleDocumentAssess(request, env));
      } else if (url.pathname === '/api/enrichment/delete' && request.method === 'POST') {
        return await handleEnrichmentDelete(request, env);
      } else if (url.pathname === '/api/admin/links-status' && request.method === 'GET') {
        return await handleAdminLinksStatus(request, env);
      } else if (url.pathname === '/api/links/providers' && request.method === 'POST') {
        return await handleLinksProviders(request, env);
      } else if (url.pathname === '/api/links/start' && request.method === 'POST') {
        return await handleLinksStart(request, env);
      } else if (url.pathname.startsWith('/api/links/callback/') && request.method === 'GET') {
        return await handleLinksCallback(request, env, url.pathname.split('/').pop());
      } else if (url.pathname === '/api/system/auth-domains' && request.method === 'POST') {
        return await handleAuthDomains(request, env);
      } else if (url.pathname === '/api/system/studio-fcm' && request.method === 'POST') {
        return await studioFcmSetup(request, env);   // XB-Studio: the Android app in Firebase (one-use code in KV)
      } else if (url.pathname === '/api/system/email-domain' && request.method === 'POST') {
        return await handleEmailDomain(request, env, { respond: jsonResponse });
      } else if (url.pathname === '/api/links/sync' && request.method === 'POST') {
        return await handleLinksSync(request, env);
      } else if (url.pathname === '/api/links/disconnect' && request.method === 'POST') {
        return await handleLinksDisconnect(request, env);
      } else if (url.pathname === '/api/user/sync-analytics' && request.method === 'POST') {
        const rlErr = await checkRateLimit(env, request, 'ANALYTICS_SYNC');
        if (rlErr) return rlErr;
        return await handleSyncAnalytics(request, env);
      } else if (url.pathname === '/api/weekly/generate-questions' && request.method === 'POST') {
        const rlErr = await checkRateLimit(env, request, 'WEEKLY_QUESTIONS');
        if (rlErr) return rlErr;
        return await handleWeeklyGenerateQuestions(request, env);
      } else if (url.pathname === '/api/weekly/adapt-plan' && request.method === 'POST') {
        const rlErr = await checkRateLimit(env, request, 'WEEKLY_ADAPT');
        if (rlErr) return rlErr;
        return await gatedRun(request, env, 'weekly', () => handleWeeklyAdaptPlan(request, env, ctx));
      } else if (url.pathname === '/api/weekly/ack-notice' && request.method === 'POST') {
        return await handleWeeklyAckNotice(request, env);
      } else if (url.pathname === '/api/user/check-account' && request.method === 'GET') {
        return await handleCheckAccountEmail(request, env);
      } else if (url.pathname === '/api/plan/claim' && request.method === 'GET') {
        return await handleClaimPlanUpdate(request, env);
      } else if (url.pathname === '/api/user/plan-version' && request.method === 'GET') {
        return await handleGetPlanVersion(request, env);
      } else if (url.pathname === '/api/user/profile' && request.method === 'GET') {
        return await handleGetUserProfile(request, env);
      } else if (url.pathname === '/api/admin/subscriptions' && request.method === 'GET') {
        return await handleGetSubscriptions(request, env);
      } else if (url.pathname === '/api/admin/get-logging-status' && request.method === 'GET') {
        return await handleGetLoggingStatus(request, env);
      } else if (url.pathname === '/api/admin/set-logging-status' && request.method === 'POST') {
        return await handleSetLoggingStatus(request, env);
      } else if (url.pathname === '/api/admin/get-clients-list' && request.method === 'GET') {
        return await handleGetClientsList(request, env);
      } else if (url.pathname === '/api/admin/get-client-data' && request.method === 'GET') {
        return await handleGetClientData(request, env);
      } else if (url.pathname === '/api/admin/delete-clients' && request.method === 'POST') {
        return await handleDeleteClients(request, env);
      } else if (url.pathname === '/api/admin/update-client-plan' && request.method === 'POST') {
        return await handleUpdateClientPlan(request, env, ctx);
      } else if (url.pathname === '/api/admin/plan-review' && request.method === 'GET') {
        return await handleReviewGet(url, env, { respond: jsonResponse });
      } else if (url.pathname === '/api/admin/plan-review/apply' && request.method === 'POST') {
        return await handleReviewApply(request, env, { respond: jsonResponse });
      } else if (url.pathname === '/api/admin/activate-client-plan' && request.method === 'POST') {
        return await handleActivateClientPlan(request, env, ctx);
      } else if (url.pathname === '/api/auth/claim-account' && request.method === 'POST') {
        return await handleClaimAccount(request, env);
      } else if (url.pathname === '/api/admin/client-password-link' && request.method === 'POST') {
        return await handleAdminClientPasswordLink(request, env);
      } else if (url.pathname === '/api/admin/client-card' && request.method === 'GET') {
        return await handleAdminClientCard(request, env);
      } else if (url.pathname === '/api/admin/client-assistant/session' && request.method === 'POST') {
        return await handleAdminAssistantSession(request, env);
      } else if (url.pathname === '/api/admin/client-assistant/chat' && request.method === 'POST') {
        return await handleAdminAssistantChat(request, env, ctx);
      } else if (url.pathname === '/api/admin/client-assistant/apply' && request.method === 'POST') {
        return await handleAdminAssistantApply(request, env, ctx);
      } else if (url.pathname === '/api/admin/email-template' && request.method === 'GET') {
        return await handleGetEmailTemplate(request, env);
      } else if (url.pathname === '/api/admin/email-template' && request.method === 'POST') {
        return await handleSaveEmailTemplate(request, env);
      } else if (url.pathname === '/api/admin/test-send-email' && request.method === 'POST') {
        return await handleTestSendEmail(request, env);
      } else if (url.pathname === '/api/client-plan-status' && request.method === 'GET') {
        return await handleGetClientPlanStatus(request, env);
      } else if (url.pathname === '/api/pep/bootstrap' && request.method === 'GET') {
        return await handlePepBootstrap(request, env);
      } else if (url.pathname === '/api/pep/products' && request.method === 'POST') {
        return await handlePepCreateProduct(request, env);
      } else if (url.pathname === '/api/pep/products/update' && request.method === 'POST') {
        return await handlePepUpdateProduct(request, env);
      } else if (url.pathname === '/api/pep/products/delete' && request.method === 'POST') {
        return await handlePepDeleteProduct(request, env);
      } else if (url.pathname === '/api/pep/sales' && request.method === 'POST') {
        return await handlePepCreateSale(request, env);
      } else if (url.pathname === '/api/pep/sales/delete' && request.method === 'POST') {
        return await handlePepDeleteSale(request, env);
      } else if (url.pathname === '/api/pep/reset-demo' && request.method === 'POST') {
        return await handlePepResetDemo(request, env);
      } else if (url.pathname === '/api/pep/portfolio/publish' && request.method === 'POST') {
        return await handlePepPublishPortfolio(request, env);
      } else if (url.pathname === '/api/pep/portfolio' && request.method === 'GET') {
        return await handlePepGetPortfolio(request, env);
      } else if (url.pathname === '/api/auth/social' && request.method === 'POST') {
        const rlErr = await checkRateLimit(env, request, 'SOCIAL_AUTH');
        if (rlErr) return rlErr;
        return await handleSocialAuth(request, env);
      } else if (url.pathname === '/api/auth/forgot-password' && request.method === 'POST') {
        const rlErr = await checkRateLimit(env, request, 'FORGOT_PASSWORD');
        if (rlErr) return rlErr;
        return await handleForgotPassword(request, env);
      } else if (url.pathname === '/api/aix/chat' && request.method === 'POST') {
        const rlErr = await checkRateLimit(env, request, 'CHAT');
        if (rlErr) return rlErr;
        return await handleAIXChat(request, env);
      } else if (url.pathname === '/api/xbody/acuity-webhook' && request.method === 'POST') {
        return await handleXbodyAcuityWebhook(request, env);
      } else if (url.pathname === '/api/xbody/appointments/version' && request.method === 'GET') {
        const rlErr = await checkRateLimit(env, request, 'XBODY_APPOINTMENTS');
        if (rlErr) return rlErr;
        return await handleXbodyAppointmentsVersion(request, env);
      } else if (url.pathname === '/api/xbody/code' && request.method === 'POST') {
        const rlErr = await checkRateLimit(env, request, 'XBODY_MANAGE');
        if (rlErr) return rlErr;
        return await handleXbodyCode(request, env);
      } else if (url.pathname === '/api/xbody/viber/outbox' && request.method === 'GET') {
        return await handleXbodyViberOutbox(request, env);
      } else if (url.pathname === '/api/xbody/viber/ack' && request.method === 'POST') {
        return await handleXbodyViberAck(request, env);
      } else if (url.pathname === '/api/xbody/viber/test' && request.method === 'POST') {
        return await handleXbodyViberTest(request, env);
      } else if (url.pathname === '/api/xbody/saved' && request.method === 'POST') {
        const rlErr = await checkRateLimit(env, request, 'XBODY_MANAGE');
        if (rlErr) return rlErr;
        return await handleXbodySaved(request, env);
      } else if (url.pathname === '/api/xbody/guarantee' && request.method === 'POST') {
        const rlErr = await checkRateLimit(env, request, 'XBODY_BOOK');
        if (rlErr) return rlErr;
        return await handleXbodyGuarantee(request, env);
      } else if (url.pathname === '/api/xbody/book' && request.method === 'POST') {
        const rlErr = await checkRateLimit(env, request, 'XBODY_BOOK');
        if (rlErr) return rlErr;
        return await handleXbodyBook(request, env);
      } else if ((url.pathname === '/api/xbody/cancel' || url.pathname === '/api/xbody/reschedule') && request.method === 'POST') {
        const rlErr = await checkRateLimit(env, request, 'XBODY_MANAGE');
        if (rlErr) return rlErr;
        return url.pathname === '/api/xbody/cancel' ? await handleXbodyCancel(request, env) : await handleXbodyReschedule(request, env);
      } else if (url.pathname === '/api/xbody/availability' && request.method === 'GET') {
        // no KV rate limit (that is a KV write per call): the answer is shared and cached, the month is bounded
        return await handleXbodyAvailability(request, env, ctx);
      } else if (url.pathname === '/api/xbody/appointments' && request.method === 'GET') {
        const rlErr = await checkRateLimit(env, request, 'XBODY_APPOINTMENTS');
        if (rlErr) return rlErr;
        return await handleXbodyAppointments(request, env);
      } else if (isFitnessRoute(url.pathname, request.method)) {
        return fitnessWorker.fetch(request, fitnessEnv(env), ctx);
      } else {
        return jsonResponse({ error: 'Not found' }, 404);
      }
    } catch (error) {
      console.error('Error:', error);
      return jsonResponse({ error: error.message }, 500);
    }
  },
  
  /**
   * Handle scheduled cron triggers for push notifications
   */
  async scheduled(event, env, ctx) {
    console.log('[Worker] Scheduled event triggered at:', new Date().toISOString());
    // Няма задачи по разписание (wrangler.toml: crons = []) — всичко тръгва от събития:
    // прегледът на плана — при постъпване и при отваряне в админа; синхронизацията с гривни — при отваряне
    // на приложението (/api/links/sync); седмичният преглед — при отваряне (/api/user/plan-version);
    // известията — на устройството (local-scheduler.js). Тук остава само ръчно пускане на резервите.
    ctx.waitUntil(maybeFireReview(env).then(r => console.log('[plan-review] manual:', r)).catch(e => console.warn('[plan-review] manual failed:', e.message)));
    ctx.waitUntil(syncAllLinks(env).catch(e => console.warn('[Links] manual sync failed:', e.message)));
    ctx.waitUntil(processOverdueWeekly(env).catch(e => console.warn('[AutoWeekly] scheduled run failed:', e.message)));
  },

  /**
   * Handle Cloudflare Queue messages for plan generation.
   *
   * Each message contains { jobId, data } placed by handleGeneratePlanAsync().
   * Queue consumers run in a dedicated Worker invocation with up to 15 minutes of
   * execution time, so the full multi-step AI plan generation can always complete
   * regardless of how long it takes.
   *
   * Cloudflare retries a message (up to max_retries in wrangler.toml) if the
   * consumer throws or calls message.retry().  On permanent failure the message
   * is written to the dead-letter queue if one is configured.
   */
  async queue(batch, env) {
    for (const message of batch.messages) {
      const body = message.body || {};
      const { jobId, type, payloadKey, data, clientId, generationOptions } = body;
      let { payload } = body;
      console.log(`Queue consumer: received job ${jobId}${type ? ` (${type})` : ''}`);
      try {
        if (type === 'studio_arrive') {   // XB-Studio: the silent push 10 minutes before a booked hour (studio-platform)
          console.log(`[studio] arrive ${body.id}: ${await studioArrive(env, body)}`);
          message.ack();
          continue;
        }
        if (type === 'studio_google') {   // XB-Studio: a studio's Google Calendar changed — the hours deleted there go here too
          console.log(`[studio] google ${body.studio}: ${await studioGoogle(env, body)}`);
          message.ack();
          continue;
        }
        if (type === 'weekly_adapt') {
          if (!payload && payloadKey) payload = await kvGetJSON(env, payloadKey);
          if (!payload) {
            console.error(`Queue consumer: job ${jobId} — товарът липсва (${payloadKey})`);
            await env.page_content.put(PLAN_JOB_PREFIX + jobId, JSON.stringify({ status: 'failed', type: 'weekly_adapt', jobId, error: 'payload_missing' }), { expirationTtl: PLAN_JOB_TTL_SEC });
            message.ack();
            continue;
          }
          await runWeeklyAdaptation(env, payload, jobId);
          if (payloadKey) await env.page_content.delete(payloadKey).catch(() => {});
        } else if (type === 'safety_rebuild') {
          await runSafetyRebuild(env, payload, jobId);
        } else if (type === 'plan_review') {
          // Прегледът на нов план от Claude преди одобрение (plan-review.js).
          try {
            const r = await runPlanReview(env, body, {
              reconcile: (plan, answers) => reconcilePlanStructure(plan, answers, env),
              addSpend: (usd) => addSpend(env, usd, { notify: adminSpendNotify(env) }),
              // Без рисков профил и с чиста присъда планът стига до клиента веднага; писмото казва какво е станало.
              notify: async (client, review) => notifyPlanReviewed(env, client, review, clientId, await autoActivateReviewedPlan(env, clientId, review)),
            });
            console.log(`[plan-review] ${clientId}: ${r}`);
          } catch (err) {
            // Последният опит не мина — писмото за новия план тръгва без прегледа.
            if ((message.attempts || 1) >= 3) {
              const c = await kvGetJSON(env, `client:${clientId}`);
              await notifyAdmin(env, null, `План за одобрение: ${clientId} — без преглед`, [['ID', clientId], ['Цел', c?.answers?.goal], ['Прегледът не мина', String(err?.message || err).slice(0, 300)]]);
            } else {
              throw err;
            }
          }
        } else {
          await generatePlanAndSave(env, data, jobId, clientId || null, generationOptions || {});
        }
        message.ack();
        console.log(`Queue consumer: acked job ${jobId}`);
      } catch (err) {
        // generatePlanAndSave has its own try/catch and writes a 'failed' KV entry,
        // so reaching here means an unexpected error outside that guard.
        // Use retry() so Cloudflare can re-attempt up to max_retries times in case
        // the failure was transient (network blip, temporary AI API outage, etc.).
        console.error(`Queue consumer: job ${jobId} unexpected error, scheduling retry:`, err);
        message.retry();
      }
    }
  }
};


/* ── Разрешените домейни за входа с Google (Firebase Auth) ─────────────────────
 * POST /api/system/auth-domains { add: [домейни] } + X-Bridge-Nonce (еднократен код в KV,
 * записан от workflow-а „Domain setup“ — само той има ключа за Cloudflare). Добавя домейните
 * към Authorized domains с ключа на услугата (FIREBASE_SERVICE_ACCOUNT); не маха нищо.
 */
async function handleAuthDomains(request, env) {
  const nonce = request.headers.get('X-Bridge-Nonce') || '';
  const stored = env.page_content ? await env.page_content.get('bridge_nonce:auth_domains') : null;
  if (!nonce || !stored || stored !== nonce) return jsonResponse({ error: 'forbidden' }, 403);
  try {
    const { add } = await request.json().catch(() => ({}));
    const want = (Array.isArray(add) ? add : []).map((d) => String(d).toLowerCase().trim()).filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d));
    const token = await getFirebaseAdminToken(env, 'https://www.googleapis.com/auth/cloud-platform');
    const project = encodeURIComponent(env.FIREBASE_PROJECT_ID);
    const url = `https://identitytoolkit.googleapis.com/admin/v2/projects/${project}/config`;
    const cur = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    const cfg = await cur.json().catch(() => ({}));
    if (!cur.ok) return jsonResponse({ error: `config ${cur.status}: ${cfg?.error?.message || ''}` }, 502);
    const have = cfg.authorizedDomains || [];
    const next = [...new Set([...have, ...want])];
    if (next.length === have.length) return jsonResponse({ success: true, authorizedDomains: have, changed: false });
    const up = await fetch(`${url}?updateMask=authorizedDomains`, {
      method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ authorizedDomains: next }),
    });
    const out = await up.json().catch(() => ({}));
    if (!up.ok) return jsonResponse({ error: `update ${up.status}: ${out?.error?.message || ''}` }, 502);
    return jsonResponse({ success: true, authorizedDomains: out.authorizedDomains || next, changed: true });
  } catch (e) {
    return jsonResponse({ error: e.message }, 500);
  }
}
