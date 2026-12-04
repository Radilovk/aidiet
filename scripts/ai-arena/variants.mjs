/**
 * Вариантите в сравнението: модел + ниво на мислене. Всеки се пуска в отделен процес (getAdminConfig кешира
 * настройките в паметта), с истинския сървър, промптовете и проверките.
 *
 * thinking: бюджетът, който админът записва (admin_plan_ai_thinking_budget / admin_chat_ai_thinking_budget).
 *   DeepSeek (deepseek-models.js → deepseekThinking): 0 → без мислене, ≤1024 → low, ≤8192 → high, >8192 → max.
 *   Gemini: null — настройките по подразбиране на кода (както в работния сървър без изричен бюджет).
 * Стъпка 3 на плана (преписване в JSON) е винаги без мислене — така е в кода.
 */
export const VARIANTS = [
  { id: 'gemini-3.6-flash', provider: 'google', model: 'gemini-3.6-flash', thinking: null, lite: 'gemini-3.5-flash-lite',
    note: 'сегашният основен (база за сравнение)' },
  { id: 'ds-flash-off', provider: 'deepseek', model: 'deepseek-flash', thinking: 0, note: 'DeepSeek Flash, без мислене' },
  { id: 'ds-flash-low', provider: 'deepseek', model: 'deepseek-flash', thinking: 1024, note: 'DeepSeek Flash, мислене low' },
  { id: 'ds-flash-high', provider: 'deepseek', model: 'deepseek-flash', thinking: 4096, note: 'DeepSeek Flash, мислене high' },
  { id: 'ds-flash-max', provider: 'deepseek', model: 'deepseek-flash', thinking: 16384, note: 'DeepSeek Flash, мислене max' },
  { id: 'ds-pro-off', provider: 'deepseek', model: 'deepseek-v4-pro', thinking: 0, note: 'DeepSeek V4 Pro, без мислене' },
  { id: 'ds-pro-high', provider: 'deepseek', model: 'deepseek-v4-pro', thinking: 4096, note: 'DeepSeek V4 Pro, мислене high' },
  // По избор (--variants=...): по-скъпите и по-бавните.
  { id: 'ds-pro-max', provider: 'deepseek', model: 'deepseek-v4-pro', thinking: 16384, optional: true, note: 'DeepSeek V4 Pro, мислене max' },
  { id: 'gemini-3.8-flash', provider: 'google', model: 'gemini-3.8-flash', thinking: null, lite: 'gemini-3.5-flash-lite', optional: true,
    note: 'по-новият Gemini Flash' },
];

export const DEFAULT_VARIANTS = VARIANTS.filter((v) => !v.optional).map((v) => v.id);

/** Профилите по подразбиране: стандартен с голям прием, клиничен (диабет), кърмене. */
export const DEFAULT_PROFILES = ['kamen_benchmark', 'diabetes_sweets_craving', 'lactation'];

/** Въпроси към чата (консултация) — по плана, който същият вариант е направил. */
export const CHAT_QUESTIONS = [
  'Прибирам се късно и вечерята ми идва тежка. Какво да направя, без да развалям плана?',
  'Защо в плана ми въглехидратите са толкова, колкото са? Обясни ми просто.',
  'Следобед често ме боли главата и ми се яде сладко. Свързано ли е с храненето?',
];
