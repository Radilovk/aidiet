#!/usr/bin/env node
/**
 * AI арена — един вариант (модел + мислене) през истинския сървър на Nutriin в Node (scripts/beta/local-stack.mjs):
 * промптовете от KV/prompts, целият процес на плана, после чат по същия план. Навън излизат само заявките към
 * Gemini и DeepSeek; всяка се записва (време, токени, цена). Планът се проверява с проверките за адекватност
 * (scripts/plan-adequacy/validators).
 *
 *   GEMINI_API_KEY=… DEEPSEEK_API_KEY=… node scripts/ai-arena/run.mjs --variant=ds-flash-low [--profiles=a,b] [--out=dir]
 *
 * Харчи пари (истински заявки) — пуска се ръчно или от workflow „AI arena“. Без ключове: проверка на връзките.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VARIANTS, DEFAULT_PROFILES, CHAT_QUESTIONS } from './variants.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')).map(([k, v]) => [k, v ?? '1']));
const variant = VARIANTS.find((v) => v.id === args.variant);
if (!variant) {
  console.error(`--variant=<${VARIANTS.map((v) => v.id).join('|')}>`);
  process.exit(2);
}
const profileIds = (args.profiles || DEFAULT_PROFILES.join(',')).split(',').map((s) => s.trim()).filter(Boolean);
const outDir = path.resolve(args.out || path.join(ROOT, 'benchmark-results/ai-arena'));
const chatCount = Number(args.chat ?? CHAT_QUESTIONS.length);

const { costUsd } = await import(path.join(ROOT, 'spend.js'));
const { deepseekCostUsd, isDeepSeekModel } = await import(path.join(ROOT, 'deepseek-models.js'));
const { MATRIX_ENTRIES } = await import(path.join(ROOT, 'scripts/plan-adequacy/fixtures/matrix-profiles.mjs'));
const V = (f) => import(path.join(ROOT, 'scripts/plan-adequacy/validators', f));
const [{ validateAnalysis }, { validateStrategy, validateMealPlan }, { validateFrontendProjection }, { validateWeekPlanNutrition },
  { validateWeekPlanFoods }, { validateWeekPlanCombinations }, { validateProfileRules }, { validateDietetic }] = await Promise.all([
  V('analysis.mjs'), V('plan.mjs'), V('frontend.mjs'), V('nutrition.mjs'), V('foods.mjs'), V('combinations.mjs'),
  V('profile-rules.mjs'), V('dietetic.mjs'),
]);

// ── AI заявките: истински, записани ────────────────────────────────────────────────────────────────
const nativeFetch = globalThis.fetch;
const { startStack } = await import(path.join(ROOT, 'scripts/beta/local-stack.mjs'));
const stack = await startStack();
const stackFetch = globalThis.fetch;
/** @type {Array<{phase:string, host:string, model:string, ms:number, status:number, in:number, out:number, cached:number, think:number, usd:number, usdPeak:number}>} */
let calls = [];
let phase = 'setup';
const PEAK = Date.UTC(2026, 11, 2, 8); // сряда 08:00 UTC — пиков час на DeepSeek (най-високата цена)
globalThis.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input.url;
  const gem = url.startsWith('https://generativelanguage.googleapis.com/');
  const ds = url.startsWith('https://api.deepseek.com/');
  if (!gem && !ds) return stackFetch(input, init);
  let model = '';
  if (gem) model = (url.match(/models\/([^:]+):/) || [])[1] || '';
  if (ds) { try { model = JSON.parse(init?.body || '{}').model || ''; } catch { /* тяло не е JSON */ } }
  const t0 = Date.now();
  const res = await nativeFetch(input, init);
  const row = { phase, host: gem ? 'gemini' : 'deepseek', model, ms: Date.now() - t0, status: res.status, in: 0, out: 0, cached: 0, think: 0, usd: 0, usdPeak: 0, reply: '' };
  try {
    const j = await res.clone().json();
    row.reply = String(gem
      ? (j.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('')
      : j.choices?.[0]?.message?.content || '').slice(0, 8000);
    if (gem && j.usageMetadata) {
      const u = j.usageMetadata;
      Object.assign(row, { in: u.promptTokenCount || 0, out: u.candidatesTokenCount || 0, cached: u.cachedContentTokenCount || 0,
        think: u.thoughtsTokenCount || 0 });
      row.usd = row.usdPeak = costUsd(model, u);
    }
    if (ds && j.usage) {
      const u = j.usage;
      Object.assign(row, { in: u.prompt_tokens || 0, out: u.completion_tokens || 0, cached: u.prompt_cache_hit_tokens || 0,
        think: u.completion_tokens_details?.reasoning_tokens || 0 });
      row.usd = costUsd(model, u);
      row.usdPeak = deepseekCostUsd(model, u, PEAK);
    }
  } catch { /* не е JSON (грешка) */ }
  calls.push(row);
  return res;
};

// ── Настройките на варианта (както ги записва админът) ─────────────────────────────────────────────
for (const f of readdirSync(path.join(ROOT, 'KV/prompts')).filter((x) => x.endsWith('.txt'))) {
  await stack.kv.put(f.replace(/\.txt$/, ''), readFileSync(path.join(ROOT, 'KV/prompts', f), 'utf8'));
}
const put = (k, v) => (v === null || v === undefined ? stack.kv.delete(k) : stack.kv.put(k, String(v)));
await put('admin_ai_provider', variant.provider);
await put('admin_ai_model_name', variant.model);
await put('admin_chat_ai_provider', variant.provider);
await put('admin_chat_ai_model_name', variant.model);
await put('admin_plan_ai_thinking_budget', variant.thinking);
await put('admin_chat_ai_thinking_budget', variant.thinking);
await put('admin_ai_thinking_budget', variant.thinking);
await put('admin_ai_model_lite', variant.lite || null);
if (process.env.GEMINI_API_KEY) stack.env.GEMINI_API_KEY = process.env.GEMINI_API_KEY;
if (process.env.DEEPSEEK_API_KEY) Object.assign(stack.env, { DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY, DEEPSEEK_ALLOWED: 'test' });   // измислени профили — без лични данни
const live = Boolean(variant.provider === 'google' ? stack.env.GEMINI_API_KEY : stack.env.DEEPSEEK_API_KEY);
if (!live) console.warn(`⚠ няма ключ за ${variant.provider} — само проверка на връзките (резултатите не са сравними)`);

async function api(pathname, body) {
  const res = await stackFetch(`${stack.base}/__worker/${pathname.replace(/^\//, '')}`, body
    ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
    : {});
  const text = await res.text();
  try { return { status: res.status, json: JSON.parse(text) }; } catch { return { status: res.status, json: { raw: text.slice(0, 300) } }; }
}

function adequacy(plan, profile) {
  const issues = [
    ...validateAnalysis(plan.analysis, profile), ...validateStrategy(plan.strategy),
    ...validateMealPlan(plan.weekPlan, plan.strategy), ...validateWeekPlanNutrition(plan.weekPlan, plan.strategy),
    ...validateWeekPlanFoods(plan.weekPlan), ...validateWeekPlanCombinations(plan.weekPlan),
    ...validateFrontendProjection(plan), ...validateProfileRules(plan, profile), ...validateDietetic(plan, profile),
  ];
  const rec = plan.recommendations?.length ? plan.recommendations : plan.summary?.recommendations;
  const sup = plan.supplements?.length ? plan.supplements : plan.summary?.supplements;
  if (!rec?.length) issues.push('recommendations липсва');
  if (!sup?.length) issues.push('supplements липсва');
  return [...new Set(issues)];
}

/** Българските текстове, които AI е написал за плана (от отговорите му; JSON → само низовете на кирилица). */
function aiTexts(rows, limit = 7000) {
  const out = [];
  for (const r of rows) {
    let v = r.reply;
    try { v = JSON.parse(v); } catch { /* обикновен текст */ }
    const parts = [];
    const walk = (x) => {
      if (typeof x === 'string') { if (/[а-яА-Я]{3}/.test(x) && x.length >= 20) parts.push(x.trim()); }
      else if (Array.isArray(x)) x.forEach(walk);
      else if (x && typeof x === 'object') Object.values(x).forEach(walk);
    };
    walk(v);
    if (parts.length) out.push(parts.join('\n'));
    if (out.join('\n---\n').length > limit) break;
  }
  return out.join('\n---\n').slice(0, limit);
}

/** Текстовете на български, които клиентът чете (за оценката на езика): анализ, стратегия, обобщение. */
function clientTexts(plan, limit = 7000) {
  const out = [];
  const walk = (v, key) => {
    if (out.join('\n').length > limit) return;
    if (typeof v === 'string') {
      if (v.length >= 50 && /[а-яА-Я]{3}/.test(v) && !/^https?:/.test(v)) out.push(`[${key}] ${v.trim()}`);
    } else if (Array.isArray(v)) v.forEach((x) => walk(x, key));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, k);
  };
  for (const part of ['analysis', 'strategy', 'summary', 'recommendations']) walk(plan?.[part], part);
  return out.join('\n').slice(0, limit);
}

const sum = (rows, k) => rows.reduce((s, r) => s + (r[k] || 0), 0);
function usage(rows) {
  return {
    calls: rows.length, errors: rows.filter((r) => r.status >= 400).length,
    gemini: rows.filter((r) => r.host === 'gemini').length, deepseek: rows.filter((r) => r.host === 'deepseek').length,
    in: sum(rows, 'in'), out: sum(rows, 'out'), cached: sum(rows, 'cached'), think: sum(rows, 'think'),
    usd: +sum(rows, 'usd').toFixed(5), usdPeak: +sum(rows, 'usdPeak').toFixed(5), aiMs: sum(rows, 'ms'),
  };
}

// ── Изпълнение ─────────────────────────────────────────────────────────────────────────────────────
const results = [];
for (const id of profileIds) {
  const entry = MATRIX_ENTRIES.find((e) => e.id === id);
  if (!entry) { results.push({ profile: id, error: 'няма такъв профил' }); continue; }
  const { profile } = entry;
  console.log(`\n━━ ${variant.id} · ${id}`);
  calls = [];
  phase = 'plan';
  const t0 = Date.now();
  const row = { profile: id, covers: entry.covers };
  try {
    const start = await api('/api/generate-plan-async', { ...profile, email: `arena-${id}-${Date.now()}@aidiet-test.local`, name: profile.name || id });
    if (!start.json?.jobId) throw new Error(`generate: ${start.status} ${JSON.stringify(start.json).slice(0, 200)}`);
    let st;
    for (;;) {
      await stack.idle();
      st = await api(`/api/plan-job-status?jobId=${start.json.jobId}`);
      if (st.json?.status === 'completed' || st.json?.status === 'failed') break;
      if (Date.now() - t0 > 30 * 60 * 1000) throw new Error('timeout');
      await new Promise((r) => setTimeout(r, 1500));
    }
    if (st.json.status !== 'completed') throw new Error(st.json.error || 'failed');
    const plan = st.json.plan;
    row.planSec = Math.round((Date.now() - t0) / 1000);
    row.issues = adequacy(plan, profile);
    row.ok = row.issues.length === 0;
    row.warnings = plan.generationWarnings || [];
    row.kcal = plan.analysis?.Final_Calories ?? null;
    row.aiTexts = aiTexts(calls.filter((c) => c.phase === 'plan' && c.status < 400));
    row.texts = clientTexts(plan);
    row.planUsage = usage(calls.filter((c) => c.phase === 'plan'));
    console.log(`  план: ${row.ok ? 'OK' : `${row.issues.length} забележки`} · ${row.planSec}s · $${row.planUsage.usdPeak}`);

    row.chat = [];
    for (const q of CHAT_QUESTIONS.slice(0, chatCount)) {
      phase = 'chat';
      const before = calls.length;
      const c0 = Date.now();
      const r = await api('/api/chat', { message: q, mode: 'consultation', userData: profile, userPlan: plan, conversationHistory: [] });
      await stack.idle();
      const answer = r.json?.response || r.json?.message || r.json?.error || '';
      row.chat.push({ q, a: String(answer), status: r.status, sec: +((Date.now() - c0) / 1000).toFixed(1), usage: usage(calls.slice(before)) });
    }
    row.chatUsage = usage(calls.filter((c) => c.phase === 'chat'));
  } catch (e) {
    row.error = String(e?.message || e);
    row.ok = false;
    console.log(`  ✗ ${row.error}`);
  }
  // Резерва: ако DeepSeek е отказал, поема Gemini — такъв резултат не е чист за варианта.
  row.fallbacks = variant.provider === 'deepseek' ? calls.filter((c) => c.host === 'gemini').length : 0;
  row.calls = calls.map(({ phase: p, host, model, ms, status, in: i, out, cached, think, usdPeak, reply }) => ({ p, host, model, ms, status, in: i, out, cached, think, usdPeak,
    reply: status >= 400 ? reply.slice(0, 300) : undefined }));
  results.push(row);
}

mkdirSync(outDir, { recursive: true });
const file = path.join(outDir, `${variant.id}.json`);
writeFileSync(file, JSON.stringify({ variant, live, at: new Date().toISOString(), profiles: profileIds, results, blocked: [...new Set(stack.blocked)].slice(0, 20) }, null, 1));
console.log(`\n→ ${path.relative(ROOT, file)}`);
await stack.close();
process.exit(0);
