#!/usr/bin/env node
/**
 * AI арена — отчетът: събира резултатите от run.mjs (по един JSON на вариант) и по избор ги дава за сляпа оценка
 * на две „съдии“ от различни семейства (Gemini Pro и DeepSeek V4 Pro) — така пристрастието към „своя“ модел се вижда,
 * а средното го смекчава. Съдията вижда текстовете под букви (A, B, …), разбъркани, без името на модела.
 *
 *   node scripts/ai-arena/report.mjs --in=benchmark-results/ai-arena [--judge] [--out=report.md]
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')).map(([k, v]) => [k, v ?? '1']));
const inDir = path.resolve(args.in || 'benchmark-results/ai-arena');
const outFile = path.resolve(args.out || path.join(inDir, 'report.md'));
const runs = readdirSync(inDir).filter((f) => f.endsWith('.json') && f !== 'judge.json')
  .map((f) => JSON.parse(readFileSync(path.join(inDir, f), 'utf8')));
if (!runs.length) { console.error('няма резултати в ' + inDir); process.exit(2); }

const JUDGES = [
  { id: 'gemini-pro', host: 'gemini', model: process.env.JUDGE_GEMINI_MODEL || 'gemini-3.1-pro-preview', key: process.env.GEMINI_API_KEY },
  { id: 'deepseek-pro', host: 'deepseek', model: 'deepseek-v4-pro', key: process.env.DEEPSEEK_API_KEY },
].filter((j) => j.key);

const JUDGE_SYSTEM = `You are a strict evaluator of Bulgarian-language output from a nutrition app (diet plan texts and an assistant's chat answers).
You get the client's profile and several anonymous candidates (A, B, C...) written for the SAME client. Score each candidate 1–10 on:
- bg: correct Bulgarian — grammar, spelling, agreement, no calques, no English/Russian words, no machine-translation feel;
- natural: reads like a warm, competent native-speaking dietitian; clear and concise;
- sound: nutritionally and medically sound and safe for THIS profile (conditions, medication, lactation, diabetes...);
- personal: uses the client's actual data and plan; answers exactly what was asked.
Be critical; 10 is rare. Judge only what is written. Return JSON: {"scores":{"A":{"bg":n,"natural":n,"sound":n,"personal":n,"note":"one short line in English"},...}}`;

async function ask(judge, user) {
  if (judge.host === 'gemini') {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${judge.model}:generateContent`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': judge.key },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: JUDGE_SYSTEM }] }, contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0 } }),
    });
    const j = await r.json();
    if (!r.ok) throw new Error(`${judge.id} ${r.status}: ${JSON.stringify(j).slice(0, 200)}`);
    return JSON.parse((j.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text).join(''));
  }
  const r = await fetch('https://api.deepseek.com/chat/completions', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${judge.key}` },
    body: JSON.stringify({ model: judge.model, response_format: { type: 'json_object' }, thinking: { type: 'enabled' }, reasoning_effort: 'high',
      max_tokens: 16000, messages: [{ role: 'system', content: JUDGE_SYSTEM }, { role: 'user', content: user }] }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`${judge.id} ${r.status}: ${JSON.stringify(j).slice(0, 200)}`);
  return JSON.parse(j.choices?.[0]?.message?.content || '{}');
}

const shuffle = (a) => a.map((x) => [Math.random(), x]).sort((p, q) => p[0] - q[0]).map((p) => p[1]);
const profiles = [...new Set(runs.flatMap((r) => r.results.map((x) => x.profile)))];
const judged = {}; // variant → [{judge, profile, bg, natural, sound, personal}]

if (args.judge && JUDGES.length) {
  const { MATRIX_ENTRIES } = await import(path.resolve('scripts/plan-adequacy/fixtures/matrix-profiles.mjs'));
  for (const pid of profiles) {
    const prof = MATRIX_ENTRIES.find((e) => e.id === pid)?.profile || {};
    const cands = runs.map((r) => ({ v: r.variant.id, row: r.results.find((x) => x.profile === pid) }))
      .filter((c) => c.row && !c.row.error && (c.row.aiTexts || c.row.chat?.length));
    if (cands.length < 2) continue;
    const order = shuffle(cands);
    const label = (i) => String.fromCharCode(65 + i);
    const body = order.map((c, i) => `### Candidate ${label(i)}\n#### Plan texts\n${c.row.aiTexts || '(none)'}\n#### Chat\n`
      + (c.row.chat || []).map((x) => `Q: ${x.q}\nA: ${x.a}`).join('\n\n')).join('\n\n');
    const user = `Client profile (JSON):\n${JSON.stringify(prof).slice(0, 3000)}\n\n${body}`;
    for (const judge of JUDGES) {
      try {
        const res = await ask(judge, user);
        order.forEach((c, i) => {
          const s = res?.scores?.[label(i)];
          if (!s) return;
          (judged[c.v] ||= []).push({ judge: judge.id, profile: pid, bg: +s.bg, natural: +s.natural, sound: +s.sound, personal: +s.personal, note: s.note });
        });
        console.log(`съдия ${judge.id} · ${pid}: ok`);
      } catch (e) {
        console.warn(`съдия ${judge.id} · ${pid}: ${e.message}`);
      }
    }
  }
  writeFileSync(path.join(inDir, 'judge.json'), JSON.stringify(judged, null, 1));
}

// ── Таблиците ────────────────────────────────────────────────────────────────────────────────────
const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : NaN);
const f = (x, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : '—');
const lines = [];
lines.push(`# AI арена — ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`, '');
lines.push(`Профили: ${profiles.join(', ')}. Цената е по пиковата тарифа на DeepSeek (най-високата; извън пика е наполовина).`, '');
lines.push('| Вариант | Планове OK | Забележки (ср.) | Грешки | Резерва към Gemini | $ план (ср.) | $ чат (ср. въпрос) | Изходни токени план (ср.) | Мислене (ср.) | Сек. план (ср.) | Сек. чат (ср.) | Език | Естественост | Вярност | Лично | Общо |');
lines.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
const table = [];
for (const r of runs) {
  const ok = r.results.filter((x) => !x.error);
  const chats = ok.flatMap((x) => x.chat || []);
  const j = judged[r.variant.id] || [];
  const crit = ['bg', 'natural', 'sound', 'personal'].map((k) => avg(j.map((x) => x[k]).filter(Number.isFinite)));
  const t = {
    id: r.variant.id, note: r.variant.note, live: r.live,
    okPlans: `${ok.filter((x) => x.ok).length}/${r.results.length}`,
    issues: avg(ok.map((x) => x.issues?.length || 0)), errors: r.results.filter((x) => x.error).length,
    fallbacks: r.results.reduce((s, x) => s + (x.fallbacks || 0), 0),
    planUsd: avg(ok.map((x) => x.planUsage?.usdPeak || 0)), chatUsd: avg(chats.map((c) => c.usage?.usdPeak || 0)),
    planOut: avg(ok.map((x) => x.planUsage?.out || 0)), think: avg(ok.map((x) => x.planUsage?.think || 0)),
    planSec: avg(ok.map((x) => x.planSec || 0)), chatSec: avg(chats.map((c) => c.sec || 0)), crit, total: avg(crit),
  };
  table.push(t);
}
table.sort((a, b) => (Number.isFinite(b.total) ? b.total : -1) - (Number.isFinite(a.total) ? a.total : -1));
for (const t of table) {
  lines.push(`| ${t.id}${t.live ? '' : ' (без ключ)'} | ${t.okPlans} | ${f(t.issues)} | ${t.errors} | ${t.fallbacks} | ${f(t.planUsd, 4)} | ${f(t.chatUsd, 5)} | ${f(t.planOut, 0)} | ${f(t.think, 0)} | ${f(t.planSec, 0)} | ${f(t.chatSec, 1)} | ${t.crit.map((x) => f(x)).join(' | ')} | **${f(t.total, 2)}** |`);
}
lines.push('', 'Език, Естественост, Вярност, Лично: 1–10, средно от съдиите (сляпо). „Резерва към Gemini“ > 0 значи, че DeepSeek е отказал и част от отговорите са от Gemini.', '');

if (Object.keys(judged).length) {
  lines.push('## По съдия (за да се види пристрастие)', '', '| Вариант | ' + JUDGES.map((j) => j.id).join(' | ') + ' |', '|---|' + JUDGES.map(() => '---|').join(''));
  for (const t of table) {
    const j = judged[t.id] || [];
    lines.push(`| ${t.id} | ` + JUDGES.map((jd) => f(avg(j.filter((x) => x.judge === jd.id).flatMap((x) => [x.bg, x.natural, x.sound, x.personal])), 2)).join(' | ') + ' |');
  }
  lines.push('');
}

lines.push('## Отговорите в чата (за четене)', '');
for (const pid of profiles) {
  lines.push(`### ${pid}`, '');
  for (const r of runs) {
    const row = r.results.find((x) => x.profile === pid);
    if (!row) continue;
    lines.push(`#### ${r.variant.id}`, row.error ? `Грешка: ${row.error}` : '');
    for (const c of row.chat || []) lines.push(`**${c.q}**`, '', `${c.a.replace(/\n+/g, ' ')}`, '');
    const notes = (judged[r.variant.id] || []).filter((x) => x.profile === pid && x.note).map((x) => `${x.judge}: ${x.note}`);
    if (notes.length) lines.push(`_Съдиите:_ ${notes.join(' · ')}`, '');
  }
}
writeFileSync(outFile, lines.join('\n'));
console.log('→ ' + outFile);
console.log(lines.slice(0, 6 + table.length).join('\n'));
