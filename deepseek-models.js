/**
 * DeepSeek — модели, мислене и цени (общо за worker-а и spend.js).
 *
 * API-то е във формата на OpenAI: POST https://api.deepseek.com/chat/completions,
 * ключът — Bearer (secret DEEPSEEK_API_KEY). Източник: api-docs.deepseek.com
 * (Models & Pricing, Thinking Mode, JSON Output, Context Caching — декември 2026).
 *
 *  deepseek-flash   — DeepSeek-V4.1-Flash: евтин, вижда снимки, 1M контекст.
 *  deepseek-v4-pro  — по-силният: ~4.4× по-скъп, без снимки.
 * Старите имена (deepseek-chat, deepseek-reasoner, deepseek-v4-flash) се пренасочват.
 *
 * Мисленето е включено по подразбиране — изключва се изрично ({thinking:{type:'disabled'}}).
 * Кешът на входа е автоматичен (еднакво начало на заявката → ~50× по-евтин вход), затова
 * неизменната част (системната инструкция) върви първа, като system съобщение.
 */
export const DEEPSEEK_DEFAULT_MODEL = 'deepseek-flash';
export const DEEPSEEK_PRO_MODEL = 'deepseek-v4-pro';
export const DEEPSEEK_VISION_MODEL = 'deepseek-flash';

const REROUTES = {
  'deepseek-chat': 'deepseek-flash',
  'deepseek-reasoner': 'deepseek-flash',
  'deepseek-v4-flash': 'deepseek-flash',
  'deepseek-v4-flash-vision-exp': 'deepseek-flash',
  'deepseek-v4.1-flash': 'deepseek-flash',
};

export function isDeepSeekModel(name) {
  return /^deepseek/i.test(String(name || '').trim());
}

/** Името за заявката; празно или чуждо (напр. gemini-…) → deepseek-flash. */
export function resolveDeepSeekModel(name) {
  const n = String(name || '').trim().toLowerCase();
  if (!isDeepSeekModel(n)) return DEEPSEEK_DEFAULT_MODEL;
  return REROUTES[n] || n;
}

/**
 * Пиковите часове (двойна цена): пон–пет 01:00–04:00 и 06:00–10:00 UTC
 * (= 03–06 и 08–12 ч. българско зимно време). Китайските празници (без пик) не се броят —
 * оценката е по-високата, за предпазителя е достатъчно.
 */
export function isDeepSeekPeak(now = Date.now()) {
  const d = new Date(now);
  const day = d.getUTCDay();
  if (day === 0 || day === 6) return false;
  const h = d.getUTCHours();
  return (h >= 1 && h < 4) || (h >= 6 && h < 10);
}

// USD за 1M токена в пик: [вход без кеш, изход (вкл. мислене), вход от кеша]. Извън пика — половината.
const PEAK = {
  'deepseek-flash': [0.3, 1.2, 0.006],
  'deepseek-v4-pro': [1.32, 3.96, 0.044],
};

export function deepseekPrice(model, now = Date.now()) {
  const p = PEAK[resolveDeepSeekModel(model)] || PEAK['deepseek-v4-pro'];
  return isDeepSeekPeak(now) ? p : p.map((v) => v / 2);
}

/** Оценка в USD от usage на DeepSeek (prompt_cache_hit/miss_tokens, completion_tokens вкл. мисленето). */
export function deepseekCostUsd(model, usage, now = Date.now()) {
  if (!usage) return 0;
  const [pin, pout, pcached] = deepseekPrice(model, now);
  const hit = Number(usage.prompt_cache_hit_tokens) || 0;
  const miss = usage.prompt_cache_miss_tokens != null
    ? Number(usage.prompt_cache_miss_tokens) || 0
    : Math.max(0, (Number(usage.prompt_tokens) || 0) - hit);
  const out = Number(usage.completion_tokens) || 0;
  return (miss * pin + hit * pcached + out * pout) / 1e6;
}

// Колко токена се оставят отгоре за мисленето (max_tokens ги брои заедно с отговора).
const RESERVE = { low: 2048, high: 6144, max: 16384 };

/**
 * Мисленето за заявката по нивото на задачата (minimal/low/medium/high/max) или бюджета от админа (число).
 * DeepSeek има три нива: low, high, max (medium/xhigh → high). Бюджетът от админа: 0 → без мислене,
 * до 1024 → low, до 8192 → high, над 8192 → max.
 * minimal / 0 / празно → без мислене (по-бързо и по-евтино; температурата важи само тогава).
 * @returns {{ thinking: {type:string}, effort: string|null, reserve: number }}
 */
export function deepseekThinking(level) {
  let effort = null;
  if (typeof level === 'number') effort = level <= 0 ? null : level <= 1024 ? 'low' : level <= 8192 ? 'high' : 'max';
  else if (level === 'low') effort = 'low';
  else if (level === 'medium' || level === 'high' || level === 'xhigh') effort = 'high';
  else if (level === 'max') effort = 'max';
  if (!effort) return { thinking: { type: 'disabled' }, effort: null, reserve: 0 };
  return { thinking: { type: 'enabled' }, effort, reserve: RESERVE[effort] };
}

/**
 * Лични данни към DeepSeek — НЕ. Съгласието на клиента (ai-consent.js, въпросникът) и бележките до Apple изброяват само
 * Google (Gemini), OpenAI и Anthropic (App Store 5.1.2(i)). Включва се само за арената с измислени профили
 * (DEEPSEEK_ALLOWED = 'test', scripts/ai-arena/run.mjs). За да се върне за клиентите: първо новото съгласие и нова
 * версия за iPhone, после тук.
 */
export function deepSeekAllowed(env) {
  return Boolean(env && env.DEEPSEEK_API_KEY) && env.DEEPSEEK_ALLOWED === 'test';
}

/** Настройките от админа без DeepSeek: където е избран, поема Gemini. Променя и връща config. */
export function withoutDeepSeek(config, geminiModel, liteModel) {
  for (const [p, m] of [['provider', 'modelName'], ['visionProvider', 'visionModelName'], ['chatProvider', 'chatModelName'], ['planProvider', 'planModelName']]) {
    if (config[p] === 'deepseek') { config[p] = 'google'; config[m] = geminiModel; }
    else if (isDeepSeekModel(config[m])) config[m] = p === 'provider' ? geminiModel : null;
  }
  if (isDeepSeekModel(config.liteModelName)) config.liteModelName = liteModel;
  return config;
}
