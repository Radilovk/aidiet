// Проверка на deepseek-models.js и на сметката на разхода (spend.js) за DeepSeek.
import assert from 'node:assert/strict';
import {
  resolveDeepSeekModel, isDeepSeekPeak, deepseekPrice, deepseekCostUsd, deepseekThinking,
} from '../deepseek-models.js';
import { costUsd } from '../spend.js';

// Имена
assert.equal(resolveDeepSeekModel('deepseek-chat'), 'deepseek-flash');
assert.equal(resolveDeepSeekModel('deepseek-reasoner'), 'deepseek-flash');
assert.equal(resolveDeepSeekModel('deepseek-v4-pro'), 'deepseek-v4-pro');
assert.equal(resolveDeepSeekModel('gemini-3.6-flash'), 'deepseek-flash'); // чуждо име от админа
assert.equal(resolveDeepSeekModel(''), 'deepseek-flash');

// Пик: сряда 2.12.2026 08:00 UTC — пик; 12:00 — не; събота 08:00 — не.
const wedPeak = Date.UTC(2026, 11, 2, 8);
const wedOff = Date.UTC(2026, 11, 2, 12);
const satPeak = Date.UTC(2026, 11, 5, 8);
assert.equal(isDeepSeekPeak(wedPeak), true);
assert.equal(isDeepSeekPeak(wedOff), false);
assert.equal(isDeepSeekPeak(satPeak), false);
assert.deepEqual(deepseekPrice('deepseek-flash', wedPeak), [0.3, 1.2, 0.006]);
assert.deepEqual(deepseekPrice('deepseek-flash', wedOff), [0.15, 0.6, 0.003]);

// Разход: 1M вход без кеш + 1M изход във флаш, пик = 0.3 + 1.2
const usage = { prompt_tokens: 1e6, prompt_cache_hit_tokens: 0, prompt_cache_miss_tokens: 1e6, completion_tokens: 1e6 };
assert.ok(Math.abs(deepseekCostUsd('deepseek-flash', usage, wedPeak) - 1.5) < 1e-9);
assert.ok(Math.abs(costUsd('deepseek-flash', usage, wedPeak) - 1.5) < 1e-9); // spend.js разпознава модела
// Кешът: 1M от кеша = 0.006
assert.ok(Math.abs(deepseekCostUsd('deepseek-flash', { prompt_cache_hit_tokens: 1e6, prompt_cache_miss_tokens: 0, completion_tokens: 0 }, wedPeak) - 0.006) < 1e-9);
// Gemini не е засегнат
assert.ok(costUsd('gemini-3.6-flash', { promptTokenCount: 1e6, candidatesTokenCount: 0 }, wedPeak) > 0.5);

// Мислене
assert.deepEqual(deepseekThinking('minimal'), { thinking: { type: 'disabled' }, effort: null, reserve: 0 });
assert.deepEqual(deepseekThinking(undefined).thinking, { type: 'disabled' });
assert.deepEqual(deepseekThinking(0).thinking, { type: 'disabled' });
assert.equal(deepseekThinking('low').effort, 'low');
assert.equal(deepseekThinking('medium').effort, 'high');
assert.equal(deepseekThinking(4096).effort, 'high');
assert.ok(deepseekThinking('low').reserve > 0);
assert.equal(deepseekThinking(16384).effort, 'max');
assert.equal(deepseekThinking('max').effort, 'max');
assert.equal(deepseekThinking(8192).effort, 'high');

console.log('deepseek: OK');
