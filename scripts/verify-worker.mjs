#!/usr/bin/env node
/**
 * Пълна верификация на worker преди deploy.
 * npm run test:worker
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const bin = process.platform === 'win32' ? 'npx.cmd' : 'npx';

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { cwd: root, encoding: 'utf8', stdio: 'pipe', ...opts });
  return { ok: r.status === 0, out: `${r.stdout || ''}${r.stderr || ''}`.trim(), status: r.status ?? 1 };
}

const failures = [];

function check(name, fn) {
  try {
    fn();
    console.log(`✅ ${name}`);
  } catch (e) {
    failures.push(name);
    console.error(`❌ ${name}: ${e.message || e}`);
  }
}

check('worker.entry.js синтаксис', () => {
  const r = run('node', ['--check', 'worker.entry.js']);
  if (!r.ok) throw new Error(r.out);
});

check('fitness/worker.js синтаксис', () => {
  const r = run('node', ['--check', 'fitness/worker.js']);
  if (!r.ok) throw new Error(r.out);
});

check('worker typecheck', () => {
  const r = run('node', ['scripts/typecheck-worker.mjs']);
  if (!r.ok) throw new Error(r.out.split('\n').slice(0, 20).join('\n'));
});

check('worker.js bundle (без import-и)', () => {
  const r = run('node', ['scripts/bundle-worker.mjs']);
  if (!r.ok) throw new Error(r.out);
  const workerPath = join(root, 'worker.js');
  const size = statSync(workerPath).size;
  if (size < 500_000) throw new Error(`worker.js твърде малък: ${size} bytes`);
  const text = readFileSync(workerPath, 'utf8');
  if (/^import\s+/m.test(text)) {
    throw new Error('worker.js съдържа import-и — не е готов за Cloudflare dashboard');
  }
  if (!text.startsWith('// @ts-nocheck')) {
    throw new Error('worker.js липсва @ts-nocheck — Cloudflare dashboard ще покаже TS грешки');
  }
  if (!text.includes('/// <reference path="./types/worker.d.ts" />')) {
    throw new Error('worker.js липсва reference към types/worker.d.ts');
  }
});

check('worker.js синтаксис', () => {
  const r = run('node', ['--check', 'worker.js']);
  if (!r.ok) throw new Error(r.out);
});

check('wrangler deploy --dry-run', () => {
  const r = run(bin, ['wrangler', 'deploy', '--dry-run', '--env', 'production']);
  if (!r.ok) throw new Error(r.out);
  if (!/Total Upload:/i.test(r.out)) throw new Error('липсва bundle размер в wrangler output');
});

check('production health endpoint', () => {
  const r = run('curl', ['-sS', '-f', 'https://aidiet.radilov-k.workers.dev/api/health'], { timeout: 15000 });
  if (!r.ok) throw new Error(r.out || 'health check failed');
  const data = JSON.parse(r.out);
  if (!data.success) throw new Error(`health: ${r.out}`);
});

check('nutrition engine (схема, меню, преглед)', () => {
  const r = run('node', ['scripts/test-nutrition-engine.mjs']);
  return r.status === 0 ? null : (r.stderr || r.stdout).slice(-800);
});

check('обогатяване (EmoEat, изследвания, устройства)', () => {
  const r = run('node', ['scripts/test-enrichment.mjs']);
  return r.status === 0 ? null : (r.stderr || r.stdout).slice(-800);
});

check('лекарства ↔ храни и добавки', () => {
  const r = run('node', ['scripts/test-interactions.mjs']);
  return r.status === 0 ? null : (r.stderr || r.stdout).slice(-800);
});

check('устройства: анализ, обобщение, картон, чат', () => {
  const r = run('node', ['scripts/test-health-essence.mjs']);
  return r.status === 0 ? null : (r.stderr || r.stdout).slice(-800);
});

check('устройства: импорт от файл', () => {
  const r = run('node', ['scripts/test-device-import.mjs']);
  return r.status === 0 ? null : (r.stderr || r.stdout).slice(-800);
});

check('модули → Nutriin (пратки)', () => {
  const r = run('node', ['scripts/test-handoff.mjs']);
  return r.status === 0 ? null : (r.stderr || r.stdout).slice(-800);
});

check('сверка IrisMap / EmoEat / Nutriin', () => {
  const r = run('node', ['scripts/test-crosscheck.mjs']);
  return r.status === 0 ? null : (r.stderr || r.stdout).slice(-800);
});

check('чат: уточняващи въпроси', () => {
  const r = run('node', ['scripts/test-chat-clarify.mjs']);
  return r.status === 0 ? null : (r.stderr || r.stdout).slice(-800);
});

check('матрица от профили', () => {
  const r = run('node', ['scripts/test-profile-matrix.mjs', '120']);
  return r.status === 0 ? null : (r.stderr || r.stdout).slice(-800);
});

check('plan adequacy (offline)', () => {
  const r = run('node', ['scripts/plan-adequacy/run-offline.mjs']);
  if (!r.ok) throw new Error(r.out.split('\n').slice(-15).join('\n'));
});

check('profile regen field classification', () => {
  const r = run('node', ['scripts/test-plan-regen-fields.mjs']);
  if (!r.ok) throw new Error(r.out.split('\n').slice(-10).join('\n'));
});

check('profile regen HTML sync', () => {
  const r = run('node', ['scripts/test-profile-regen-sync.mjs']);
  if (!r.ok) throw new Error(r.out.split('\n').slice(-10).join('\n'));
});

check('food-picker per-user contract', () => {
  const r = run('node', ['scripts/test-food-picker-contract.mjs']);
  if (!r.ok) throw new Error(r.out.split('\n').slice(-10).join('\n'));
});

check('skip-breakfast contract', () => {
  const r = run('node', ['scripts/test-skip-breakfast.mjs']);
  if (!r.ok) throw new Error(r.out.split('\n').slice(-10).join('\n'));
});

check('plan reconcile paths', () => {
  const r = run('node', ['scripts/test-plan-reconcile.mjs']);
  if (!r.ok) throw new Error(r.out.split('\n').slice(-10).join('\n'));
});

check('ready meal decompose', () => {
  const r = run('node', ['scripts/test-ready-meal-expand.mjs']);
  if (!r.ok) throw new Error(r.out.split('\n').slice(-10).join('\n'));
});

check('plan adequacy contract', () => {
  const r = run('node', ['scripts/test-plan-adequacy-contract.mjs']);
  if (!r.ok) throw new Error(r.out.split('\n').slice(-12).join('\n'));
});

check('plan adequacy nutrition math', () => {
  const r = run('node', ['scripts/test-plan-adequacy-nutrition.mjs']);
  if (!r.ok) throw new Error(r.out.split('\n').slice(-12).join('\n'));
});

check('plan adequacy dietetic logic', () => {
  const r = run('node', ['scripts/test-plan-adequacy-dietetic.mjs']);
  if (!r.ok) throw new Error(r.out.split('\n').slice(-12).join('\n'));
});

check('questionnaire deterministic validation', () => {
  const r = run('node', ['scripts/test-questionnaire-validation.mjs']);
  if (!r.ok) throw new Error(r.out.split('\n').slice(-10).join('\n'));
});

check('plan normalize (scheme + analysis)', () => {
  const r = run('node', ['scripts/test-plan-normalize.mjs']);
  if (!r.ok) throw new Error(r.out.split('\n').slice(-10).join('\n'));
});

check('calorie target vs achieved sync', () => {
  const r = run('node', ['scripts/test-calorie-target-sync.mjs']);
  if (!r.ok) throw new Error(r.out.split('\n').slice(-10).join('\n'));
});

check('diet registry universal', () => {
  const r = run('node', ['scripts/test-diet-registry.mjs']);
  if (!r.ok) throw new Error(r.out.split('\n').slice(-10).join('\n'));
});

check('registry architecture', () => {
  const r = run('node', ['scripts/test-registry-arch.mjs']);
  if (!r.ok) throw new Error(r.out.split('\n').slice(-10).join('\n'));
});

check('rebuild stage2 week-at-once', () => {
  const r = run('node', ['scripts/test-rebuild-stage2-week.mjs']);
  if (!r.ok) throw new Error(r.out.split('\n').slice(-10).join('\n'));
});

check('stage3 food ledger and admin catalog', () => {
  const r = run('node', ['scripts/test-stage3-food.mjs']);
  if (!r.ok) throw new Error(r.out.split('\n').slice(-10).join('\n'));
});

check('plan analytics sync contract', () => {
  const r = run('node', ['scripts/test-plan-analytics-sync.mjs']);
  if (!r.ok) throw new Error(r.out.split('\n').slice(-10).join('\n'));
});

check('meal solver pipeline', () => {
  const r = run('node', ['scripts/test-solver.mjs']);
  if (!r.ok) throw new Error(r.out.split('\n').slice(-10).join('\n'));
});

check('matrix profile fixtures', () => {
  const r = run('node', ['scripts/test-matrix-profiles.mjs']);
  if (!r.ok) throw new Error(r.out.split('\n').slice(-10).join('\n'));
});

check('catalog universality stress', () => {
  const r = run('node', ['test-universality-stress.mjs']);
  if (!r.ok) throw new Error(r.out.split('\n').slice(-10).join('\n'));
});

check('protocol engine', () => {
  const r = run('node', ['scripts/test-protocol-engine.mjs']);
  if (!r.ok) throw new Error(r.out.split('\n').slice(-15).join('\n'));
});

check('profile code', () => {
  const r = run('node', ['scripts/test-profile-code.mjs']);
  if (!r.ok) throw new Error(r.out.split('\n').slice(-12).join('\n'));
});

check('deterministic analysis', () => {
  const r = run('node', ['scripts/test-analysis-deterministic.mjs']);
  if (!r.ok) throw new Error(r.out.split('\n').slice(-12).join('\n'));
});

check('dish tags', () => {
  const r = run('node', ['scripts/test-dish-tags.mjs']);
  if (!r.ok) throw new Error(r.out.split('\n').slice(-12).join('\n'));
});

check('catalog source inventory', () => {
  const r = run('node', ['scripts/list-catalog-sources.mjs']);
  if (!r.ok) throw new Error(r.out.split('\n').slice(-8).join('\n'));
});

check('step1 deterministic energy contract', () => {
  const r = run('node', ['scripts/test-step1-deterministic.mjs']);
  if (!r.ok) throw new Error(r.out.split('\n').slice(-20).join('\n'));
});

check('questionnaire engine map', () => {
  const r = run('node', ['scripts/test-questionnaire-engine-map.mjs']);
  if (!r.ok) throw new Error(r.out.split('\n').slice(-20).join('\n'));
});

check('nutrition library merge', () => {
  const r = run('node', ['scripts/test-nutrition-library.mjs']);
  if (!r.ok) throw new Error(r.out.split('\n').slice(-12).join('\n'));
});

check('fitness тестове', () => {
  const r = run('npm', ['test'], { cwd: join(root, 'fitness') });
  if (!r.ok) throw new Error(r.out.split('\n').slice(-8).join('\n'));
});

check('списък с ястия', () => {
  const r = run('node', ['scripts/test-meal-dishes.mjs']);
  if (!r.ok) throw new Error(r.out.split('\n').slice(-12).join('\n'));
});

check('logout контракт', () => {
  const r = run('node', ['scripts/test-logout-contract.mjs']);
  if (!r.ok) throw new Error(r.out.split('\n').slice(-10).join('\n'));
});

check('admin auth контракт', () => {
  const r = run('node', ['scripts/test-admin-auth.mjs']);
  if (!r.ok) throw new Error(r.out.split('\n').slice(-12).join('\n'));
});

check('платформа за студиа', () => {
  const r = run('node', ['scripts/test-studio-platform.mjs']);
  if (!r.ok) throw new Error(r.out.split('\n').slice(-12).join('\n'));
});

check('XBODY: часовете от Acuity по имейл или телефон', () => {
  const r = run('node', ['scripts/test-xbody-studio-acuity.mjs']);
  if (!r.ok) throw new Error(r.out.split('\n').slice(-12).join('\n'));
});

console.log('');
if (failures.length) {
  console.error(`❌ ${failures.length} проверки се провалиха: ${failures.join(', ')}`);
  process.exit(1);
}
console.log('✅ Всички worker проверки минаха успешно');
