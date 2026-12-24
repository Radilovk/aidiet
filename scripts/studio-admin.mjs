#!/usr/bin/env node
/**
 * The studio platform from GitHub Actions (studio.yml), with the repo's Cloudflare token — nothing typed by hand.
 *
 *   node scripts/studio-admin.mjs ensure-db                 the D1 database "studios" (made if missing) + its tables;
 *                                                           prints its id (deploy-worker.yml binds it as STUDIO_DB)
 *   node scripts/studio-admin.mjs create <id> <name> <phone>  a studio + its subdomain; a random 5-digit admin code
 *                                                           goes by Viber to <phone> (never into the public log)
 *   node scripts/studio-admin.mjs reset-pin <id> <phone>     a new admin code, by Viber
 *   node scripts/studio-admin.mjs domain <id>                <id>.<STUDIO_ROOT_DOMAIN> → this worker (custom domain)
 *   node scripts/studio-admin.mjs list                       the studios
 *   node scripts/studio-admin.mjs preset <id>                studio-platform/presets/<id>.json → the studio's settings (create
 *                                                           applies it too): hours, address, texts, Acuity calendar…
 *   node scripts/studio-admin.mjs services <id>              studio-platform/presets/<id>-services.json → adds the services the studio
 *                                                           does not have, gives the ones it has their look and empty texts, removes `remove`
 *                                                           does not have yet (by id); its own services and settings stay
 *   node scripts/studio-admin.mjs flag <id> <name=on|off>    one switch of the studio's settings, nothing else touched
 *                                                           (guestBrowse, pinLogin, locked, nutrition, activity); also
 *                                                           xems=<tablet's code> and close=YYYY-MM-DD,… (days off, added)
 *   node scripts/studio-admin.mjs stripe-env <id>            the studio takes cards with the Stripe keys already in the worker
 *                                                           (STRIPE_PUBLISHABLE_KEY / STRIPE_SECRET_KEY — the owner's own account)
 *
 * Env: STUDIO_PIN (optional: the admin code, 5 digits, from a private GitHub secret), CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID (D1:Edit, Workers KV:Edit, Workers Scripts:Edit; for `domain`
 * also Zone:Read + Workers Routes/Custom Domains:Edit on the zone).
 */
import { execFileSync } from 'node:child_process';
import { pbkdf2Sync, randomBytes, randomInt, createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { normalizeSettings } from '../studio-platform/settings.js';

const DB = 'studios';
const KV_ID = '81fc0991b2764918b682f9ca170abd4b';   // page_content (production): the Viber outbox
const WORKER = 'aidiet';
// the studios' own addresses: <id>.xbody.online (the app's domain) when it is listed in wrangler.toml, else the first one
const ROOTS = ((readFileSync('wrangler.toml', 'utf8').match(/STUDIO_ROOT_DOMAIN\s*=\s*"([^"]+)"/) || [])[1] || 'biocode-bg.com').split(',').map((x) => x.trim()).filter(Boolean);
const ROOT = ROOTS.includes('xbody.online') ? 'xbody.online' : ROOTS[0];

function wrangler(args, input) {
  return execFileSync('npx', ['--yes', 'wrangler', ...args], { encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 1 << 24 });
}
function sql(command) {
  const out = wrangler(['d1', 'execute', DB, '--remote', '--json', '--command', command]);
  const data = JSON.parse(out.slice(out.indexOf('[')));
  return (data[0] && data[0].results) || [];
}
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const fail = (msg) => { console.error(`::error::${msg}`); process.exit(1); };
/** studio-platform/presets/<id>.json (the studio's settings, kept in the repo), or null. "logoFrom": another studio's
    logo (e.g. "xbody" — the XBODY logo of Burgas), copied by copyLogo; not a setting itself */
function presetOf(id) {
  const f = `studio-platform/presets/${id}.json`;
  if (!existsSync(f)) return null;
  const { _note, logoFrom, ...st } = JSON.parse(readFileSync(f, 'utf8'));
  if (logoFrom) Object.defineProperty(st, 'logoFrom', { value: String(logoFrom), enumerable: false });
  return st;
}
/** the logo of studio <from> becomes the logo of <to> (KV studio:logo:<id>); → its version for brand.logo, or 0 */
function copyLogo(from, to) {
  if (!/^[a-z0-9-]{2,40}$/.test(from) || from === to) return 0;
  const v = wrangler(['kv', 'key', 'get', `studio:logo:${from}`, `--namespace-id=${KV_ID}`, '--remote']).trim();
  if (!v.startsWith('{') || !JSON.parse(v).b64) return 0;
  const file = join(mkdtempSync(join(tmpdir(), 'logo-')), 'logo.json');
  writeFileSync(file, v);
  wrangler(['kv', 'key', 'put', `studio:logo:${to}`, `--path=${file}`, `--namespace-id=${KV_ID}`, '--remote']);
  return Date.now() % 1e9;
}

function phoneOf(p) {
  const d = String(p || '').replace(/[^\d+]/g, '');
  if (/^\+\d{9,15}$/.test(d)) return d;
  if (/^0\d{8,9}$/.test(d)) return '+359' + d.slice(1);
  if (/^359\d{8,9}$/.test(d)) return '+' + d;
  return '';
}

/** the same PBKDF2 as the worker (studio-platform/index.js: pinHash) */
function pinHash(pin) {
  const salt = randomBytes(8).toString('hex');
  return `${salt}:${pbkdf2Sync(pin, salt, 100000, 32, 'sha256').toString('hex')}`;
}

/** the code by Viber (the shared outbox; viber-sender on the PC sends it) */
function viberPin(phone, studioName, pin) {
  const key = `xbody:out:${String(Date.now()).padStart(13, '0')}:p${randomBytes(4).toString('hex')}:pin`;
  const text = `Admin код за ${studioName}: ${pin}\nВход: 7 пъти върху логото на страницата на студиото. Пазете го в тайна.`;
  wrangler(['kv', 'key', 'put', `--namespace-id=${KV_ID}`, key, JSON.stringify({ to: phone, text, tries: 0 }), '--remote', '--ttl', '86400']);
}

async function cf(method, path, body) {
  const resp = await fetch(`https://api.cloudflare.com/client/v4/${path}`, {
    method,
    headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await resp.json().catch(() => ({}));
  if (!data.success) throw new Error(`${method} ${path}: ${JSON.stringify(data.errors || resp.status)}`);
  return data.result;
}

async function domain(id) {
  const host = `${id}.${ROOT}`;
  const zones = await cf('GET', `zones?name=${encodeURIComponent(ROOT)}`);
  if (!zones.length) fail(`Домейнът ${ROOT} не е в този Cloudflare акаунт.`);
  await cf('PUT', `accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/workers/domains`, {
    environment: 'production', hostname: host, service: WORKER, zone_id: zones[0].id,
  });
  console.log(`✓ https://${host} → worker ${WORKER}`);
}

const [action, a1, a2, a3] = process.argv.slice(2);
const summary = [];
try {
  if (action === 'ensure-db') {
    const dbs = () => { const out = wrangler(['d1', 'list', '--json']); return JSON.parse(out.slice(out.indexOf('['))); };
    let db = dbs().find((x) => x.name === DB);
    if (!db) {
      wrangler(['d1', 'create', DB]);
      db = dbs().find((x) => x.name === DB);
      console.error(`✓ създадена база ${DB}`);
    }
    if (!db) fail('Базата не можа да се създаде (токенът има ли D1:Edit?).');
    wrangler(['d1', 'execute', DB, '--remote', '--yes', '--file', 'studio-platform/schema.sql']);
    console.error('✓ таблиците са на място');
    process.stdout.write(db.uuid);
  } else if (action === 'create' || action === 'reset-pin') {
    const id = String(a1 || '').toLowerCase();
    if (!/^[a-z0-9-]{2,40}$/.test(id)) fail('id: малки латински букви, цифри и тире (напр. burgas)');
    // the admin code: from the owner's private GitHub secret (STUDIO_PIN_<ID> or STUDIO_DEFAULT_PIN) — it never appears in
    // the public log; else a random one goes by Viber to the phone (needs viber-sender/ running)
    const pick = [process.env.STUDIO_PIN_OWN, process.env.STUDIO_PIN_DEFAULT, process.env.STUDIO_PIN].map((v) => String(v || '').trim()).find((v) => /^\d{5}$/.test(v));
    if (pick) process.env.STUDIO_PIN = pick;
    const fromSecret = Boolean(pick);
    const phone = phoneOf(action === 'create' ? a3 : a2);
    if (!fromSecret) {   // which secret is there and why it is not used (lengths only, never the value)
      const desc = (v) => (v === undefined || v === '' ? 'няма' : `${String(v).trim().length} знака${/^\d+$/.test(String(v).trim()) ? '' : ' (не само цифри)'}`);
      console.log(`! STUDIO_PIN_${String(a1 || '').toUpperCase()}: ${desc(process.env.STUDIO_PIN_OWN)} · STUDIO_DEFAULT_PIN: ${desc(process.env.STUDIO_PIN_DEFAULT)}`);
    }
    if (!fromSecret && String(process.env.STUDIO_PIN || '').length) {   // a secret is there but not 5 digits: say what is wrong, never the value
      const raw = String(process.env.STUDIO_PIN);
      console.log(`! кодът от секрета не е 5 цифри: ${raw.trim().length} знака${/^\d+$/.test(raw.trim()) ? ', само цифри' : ', има и други знаци'}`);
    }
    if (!fromSecret && !phone) {
      fail(`Няма код за вход. Създай GitHub секрет STUDIO_PIN_${id.toUpperCase().replace(/-/g, '_')} (5 цифри; или общ STUDIO_DEFAULT_PIN) ` +
        '(Settings → Secrets and variables → Actions) и пусни отново.');
    }
    const exists = sql(`SELECT id, settings FROM studios WHERE id = ${q(id)}`)[0];
    const pin = fromSecret ? String(process.env.STUDIO_PIN).trim() : String(randomInt(0, 100000)).padStart(5, '0');
    let name = id;
    if (action === 'create') {
      if (exists) fail(`Студио ${id} вече има. За нов код: reset-pin.`);
      name = String(a2 || id).slice(0, 80);
      const preset = presetOf(id);
      if (preset && !a2) name = preset.brand.name;
      const logo = preset && preset.logoFrom ? copyLogo(preset.logoFrom, id) : 0;
      if (logo) summary.push(`✓ логото на ${preset.logoFrom}`);
      const settings = JSON.stringify(preset ? { ...preset, brand: { ...preset.brand, name, ...(logo ? { logo } : {}) } } : { brand: { name }, ...(phone ? { phone } : {}) });
      if (preset) summary.push(`✓ настройки от studio-platform/presets/${id}.json`);
      sql(`INSERT INTO studios (id, settings, secrets, pin_hash, version, created_at) VALUES (${q(id)}, ${q(settings)}, '{}', ${q(pinHash(pin))}, 1, ${Date.now()})`);
      summary.push(`✓ студио ${id} („${name}“)`);
      try { await domain(id); summary.push(`✓ адрес https://${id}.${ROOT}`); } catch (e) {
        summary.push(`! поддомейнът не се създаде: ${e.message} — пусни после действие "domain"`);
      }
    } else {
      if (!exists) fail(`Няма студио ${id}.`);
      name = (JSON.parse(exists.settings || '{}').brand || {}).name || id;
      sql(`UPDATE studios SET pin_hash = ${q(pinHash(pin))} WHERE id = ${q(id)}`);
      sql(`DELETE FROM admin_sessions WHERE studio_id = ${q(id)}`);
      summary.push(`✓ нов admin код за ${id}; старите входове са затворени`);
    }
    if (fromSecret) {
      summary.push('✓ кодът за вход е този от твоя GitHub секрет (не се показва тук). Смени го после от Настройки → Сигурност.');
    } else {
      viberPin(phone, name, pin);
      summary.push(`✓ кодът е на опашка за Viber към ${phone.slice(0, 5)}…${phone.slice(-3)} (изпраща го компютърът с viber-sender)`);
    }
  } else if (action === 'domain') {
    await domain(String(a1 || '').toLowerCase());
  } else if (action === 'health') {   // a quick check of one studio's data: counts only (the repo is public — no names, phones, e-mails)
    const id = String(a1 || '').trim();
    if (!/^[a-z0-9-]{2,30}$/.test(id)) throw new Error('studio id');
    const now = Date.now();
    const tables = sql("SELECT name FROM sqlite_master WHERE type = 'table'").map((r) => r.name);
    const need = ['studios', 'clients', 'bookings', 'booking_meta', 'codes', 'promos', 'promo_seen', 'promo_optin', 'client_cards', 'card_uses', 'client_activity', 'push_tokens', 'client_pins'];
    summary.push(`Таблици: ${need.map((t) => `${t} ${tables.includes(t) ? '✓' : '✗ ЛИПСВА'}`).join(' · ')}`);
    const one = (q) => (sql(q)[0] || {});
    const b = one(`SELECT COUNT(*) AS ahead, SUM(CASE WHEN created_at > ${now - 864e5} THEN 1 ELSE 0 END) AS new24, SUM(CASE WHEN source = 'admin' THEN 1 ELSE 0 END) AS byAdmin FROM bookings WHERE studio_id = '${id}' AND status = 'booked' AND start_ms > ${now}`);
    summary.push(`Часове напред (записани): ${b.ahead || 0} · направени последните 24 ч: ${b.new24 || 0} · от админа: ${b.byAdmin || 0}`);
    const c = one(`SELECT COUNT(*) AS n, SUM(CASE WHEN email <> '' THEN 1 ELSE 0 END) AS mail, SUM(CASE WHEN token_hash <> '' THEN 1 ELSE 0 END) AS tok FROM clients WHERE studio_id = '${id}'`);
    summary.push(`Клиенти: ${c.n || 0} · с имейл: ${c.mail || 0} · с вход от телефон: ${c.tok || 0}`);
    if (tables.includes('client_pins')) {
      const p = one(`SELECT COUNT(*) AS n, SUM(CASE WHEN c.token_hash NOT IN ('', '[]') AND (k.pin_hash IS NULL OR k.pin_hash = '') THEN 1 ELSE 0 END) AS stuck, SUM(CASE WHEN k.pin_hash <> '' THEN 1 ELSE 0 END) AS pin
        FROM clients c LEFT JOIN client_pins k ON k.studio_id = c.studio_id AND k.phone = c.phone WHERE c.studio_id = '${id}'`);
      summary.push(`ПИН: с ПИН ${p.pin || 0} · с устройство, но без ПИН ${p.stuck || 0}`);
    }
    if (tables.includes('promos')) summary.push(`Активни оферти: ${one(`SELECT COUNT(*) AS n FROM promos WHERE studio_id = '${id}' AND active = 1 AND ends_ms > ${now}`).n || 0}`);
    const st = JSON.parse(one(`SELECT settings FROM studios WHERE id = '${id}'`).settings || '{}');
    summary.push(`Настройки: acuity ${st.acuity ? 'да' : 'не'} · pinLogin ${st.pinLogin ? 'да' : 'не'} · guestBrowse ${st.guestBrowse ? 'да' : 'не'} · emailLogin ${st.emailLogin === false ? 'не' : 'да'}`);
  } else if (action === 'whois') {   // why a client does not see an hour: matched by hashes of her name's words (a2: "h1,h2"),
    // and only facts are printed (the repo is public): profile, device, e-mail, her hours in the app and in Acuity
    const id = String(a1 || '').trim();
    const [namePart, emailH, phoneH] = String(a2 || '').split(';');   // "name word hashes;e-mail hash;phone hash" (the last two optional)
    const want = String(namePart || '').split(',').map((x) => x.trim()).filter((x) => /^[0-9a-f]{12}$/.test(x));
    if (!/^[a-z0-9-]{2,30}$/.test(id) || !want.length) throw new Error('whois <studio> <hash,hash>');
    const hw = (w) => createHash('sha256').update(w).digest('hex').slice(0, 12);
    const words = (n) => new Set(String(n || '').toLowerCase().replace(/[^\p{L}\s-]/gu, ' ').split(/\s+/).filter(Boolean).map(hw));
    const is = (n) => { const w = words(n); return want.every((h) => w.has(h)); };
    const st = JSON.parse((sql(`SELECT settings FROM studios WHERE id = '${id}'`)[0] || {}).settings || '{}');
    const tz = st.timezone || 'Europe/Sofia';
    const day = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
    const hm = (ms) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms));
    const now = Date.now(), tomorrow = day(now + 864e5);
    const clients = sql(`SELECT phone, name, email, token_hash FROM clients WHERE studio_id = '${id}'`).filter((c) => is(c.name));
    summary.push(`Утре: ${tomorrow}. Профили с това име: ${clients.length}`);
    const pk = (p) => String(p || '').replace(/\D/g, '').slice(-9);
    for (const [i, c] of clients.entries()) {
      const dev = JSON.parse(c.token_hash || '[]').length;
      summary.push(`Профил ${i + 1}: вход от телефон ${dev ? 'да (' + dev + ')' : 'НЕ'} · имейл ${c.email ? 'да' : 'НЕ'}`);
      if (emailH) summary.push(`  Имейлът в профила ${hw(String(c.email || '').trim().toLowerCase()) === emailH.trim() ? 'СЪВПАДА' : 'НЕ съвпада'} с даден (домейн в профила: ${String(c.email || '').split('@')[1] || '—'})`);
      if (phoneH) summary.push(`  Телефонът в профила ${hw(pk(c.phone)) === phoneH.trim() ? 'СЪВПАДА' : 'НЕ съвпада'} с дадения`);
      const own = sql(`SELECT b.start_ms, b.status, b.source FROM bookings b WHERE b.studio_id = '${id}' AND b.phone = '${c.phone.replace(/'/g, '')}' AND b.start_ms > ${now - 864e5} ORDER BY b.start_ms LIMIT 10`);
      summary.push(`  В приложението (напред): ${own.length ? own.map((b) => `${day(b.start_ms)} ${hm(b.start_ms)} ${b.status} (${b.source})`).join(' · ') : 'няма'}`);
      if (st.acuity && c.email) {
        try {
          const r = await fetch(`https://aidiet.radilov-k.workers.dev/api/xbody/appointments?email=${encodeURIComponent(c.email)}&refresh=1`);
          const d = await r.json();
          const up = (d.upcoming || []).filter((a) => !a.canceled);
          summary.push(`  В Acuity по нейния имейл (${r.status}): ${up.length ? up.map((a) => `${String(a.datetime).slice(0, 16).replace('T', ' ')} кал.${a.calendarID}`).join(' · ') : 'няма предстоящи'}`);
          const past = (d.past || []);
          summary.push(`  Минали/отменени в Acuity по имейла: ${past.length}${past.length ? ` · последен ${String(past[0].datetime).slice(0, 10)}${past[0].canceled ? ' (отменен)' : ''} кал.${past[0].calendarID}` : ''}${d.error ? ' · грешка: ' + d.error : ''}`);
          if (up.length) summary.push('  (приложението показва часа от Acuity само ако и телефонът в Acuity съвпада с този в профила)');
        } catch (e) { summary.push('  Acuity: грешка ' + e.message); }
      }
    }
    if (st.acuity) {   // does Acuity answer at all: every client's e-mail, counts only
      let withUp = 0, withPast = 0, errs = 0, asked = 0;
      for (const c of sql(`SELECT email FROM clients WHERE studio_id = '${id}' AND email <> ''`)) {
        asked++;
        try { const d = await (await fetch(`https://aidiet.radilov-k.workers.dev/api/xbody/appointments?email=${encodeURIComponent(c.email)}&refresh=1`)).json();
          if (d.error) errs++; if ((d.upcoming || []).length) withUp++; if ((d.past || []).length) withPast++; } catch (_) { errs++; }
      }
      summary.push(`Acuity за всички клиенти (${asked} имейла): с предстоящи ${withUp} · с минали ${withPast} · грешки ${errs}`);
    }
    // the hours of tomorrow in the app under this name (another phone?)
    const named = sql(`SELECT phone, name, start_ms, status FROM bookings WHERE studio_id = '${id}' AND start_ms BETWEEN ${now} AND ${now + 3 * 864e5}`).filter((b) => is(b.name));
    summary.push(`Часове в приложението с това име (3 дни): ${named.length ? named.map((b) => `${day(b.start_ms)} ${hm(b.start_ms)} ${b.status}, телефон ${clients.some((c) => pk(c.phone) === pk(b.phone)) ? 'като в профила' : 'ДРУГ'}`).join(' · ') : 'няма'}`);
  } else if (action === 'list') {
    for (const s of sql('SELECT id, settings, version, created_at FROM studios ORDER BY created_at')) {
      summary.push(`${s.id} — ${(JSON.parse(s.settings || '{}').brand || {}).name || ''} · v${s.version} · https://${s.id}.${ROOT}`);
    }
    if (!summary.length) summary.push('(няма студиа)');
  } else if (action === 'preset') {   // the repo's settings over the studio's (its logo, Google calendar, notice and the rest stay)
    const id = String(a1 || '').toLowerCase();
    const preset = presetOf(id);
    if (!preset) fail(`Няма studio-platform/presets/${id}.json.`);
    const row = sql(`SELECT settings FROM studios WHERE id = ${q(id)}`)[0];
    if (!row) fail(`Няма студио ${id}. Първо create.`);
    const cur = JSON.parse(row.settings || '{}');
    const logo = preset.logoFrom ? copyLogo(preset.logoFrom, id) : 0;
    if (logo) summary.push(`✓ ${id}: логото на ${preset.logoFrom}`);
    const next = { ...cur, ...preset, brand: { ...(cur.brand || {}), ...preset.brand, ...(logo ? { logo } : {}) } };
    sql(`UPDATE studios SET settings = ${q(JSON.stringify(next))}, version = version + 1 WHERE id = ${q(id)}`);
    summary.push(`✓ ${id}: настройките от studio-platform/presets/${id}.json (до минута се виждат в приложението)`);
  } else if (action === 'services') {   // new services with their pages; what the studio has (edited in its admin) is never overwritten
    const id = String(a1 || '').toLowerCase();
    const f = `studio-platform/presets/${id}-services.json`;
    if (!existsSync(f)) fail(`Няма ${f}.`);
    const add = JSON.parse(readFileSync(f, 'utf8')).services || [];   // + remove: [{ id, name }]
    const row = sql(`SELECT settings FROM studios WHERE id = ${q(id)}`)[0];
    if (!row) fail(`Няма студио ${id}.`);
    const cur = JSON.parse(row.settings || '{}');
    const preset = JSON.parse(readFileSync(f, 'utf8'));
    const before = JSON.stringify(normalizeSettings(cur).services);
    let list = (cur.services || []).map((v) => ({ ...v }));
    // remove: only the one named (id and name both), only with no hour still ahead for it
    for (const r of preset.remove || []) {
      const x = list.find((v) => v.id === r.id && v.name === r.name);
      if (!x) continue;
      const ahead = sql(`SELECT COUNT(*) AS n FROM bookings b JOIN booking_meta m ON m.booking_id = b.id WHERE b.studio_id = ${q(id)} AND m.service = ${q(x.id)} AND b.status = 'booked' AND b.start_ms > ${Date.now()}`)[0];
      if (ahead && Number(ahead.n) > 0) { summary.push(`• ${id}: „${x.name}“ остава — има ${ahead.n} предстоящи часа за нея`); continue; }
      list = list.filter((v) => v !== x);
      summary.push(`✓ ${id}: махната „${x.name}“`);
    }
    // the ones it has: the page's look, and only the texts it has left empty (what the studio wrote stays)
    for (const p of add) {
      const x = list.find((v) => v.id === p.id);
      if (!x) continue;
      const got = [];
      if (p.look && !x.look) { x.look = p.look; got.push('вид като брошурата'); }
      for (const k of ['about', 'text', 'effects']) if (p[k] && !x[k]) { x[k] = p[k]; got.push(k); }
      if ((p.faq || []).length && !(x.faq || []).length) { x.faq = p.faq; got.push('въпроси'); }
      if ((p.tags || []).length && !(x.tags || []).length) { x.tags = p.tags; got.push('за какво е'); }
      if (got.length) summary.push(`✓ ${id}: „${x.name}“ — ${got.join(', ')}`);
    }
    const have = new Set(list.map((x) => x.id));
    const fresh = add.filter((x) => !have.has(x.id));
    const services = normalizeSettings({ ...cur, services: [...list, ...fresh] }).services;
    const got = fresh.filter((x) => services.some((v) => v.id === x.id));
    if (got.length < fresh.length) fail(`Не се побират (до 12 услуги, продължителност по графика): ${fresh.filter((x) => !got.includes(x)).map((x) => x.name).join(', ')}`);
    if (got.length) summary.push(`✓ ${id}: добавени ${got.map((x) => x.name).join(', ')} (цените и снимките — admin → Настройки → Услуги)`);
    if (JSON.stringify(services) === before) summary.push(`✓ ${id}: услугите вече са такива — нищо не е променено`);
    else sql(`UPDATE studios SET settings = ${q(JSON.stringify({ ...cur, services }))}, version = version + 1 WHERE id = ${q(id)}`);
  } else if (action === 'flag') {   // one switch (as admin → Настройки would set it); the rest of the settings stay as they are
    const id = String(a1 || '').toLowerCase();
    const m = /^(guestBrowse|pinLogin|locked|nutrition|activity)=(on|off)$/.exec(String(a2 || '').trim());
    const xems = /^xems=([a-z0-9][a-z0-9-]{3,23})$/.exec(String(a2 || '').trim());
    const close = /^close=(\d{4}-\d{2}-\d{2}(?:,\d{4}-\d{2}-\d{2})*)$/.exec(String(a2 || '').trim());
    if (!m && !xems && !close) fail('Формат: <ключ>=on|off, ключ: guestBrowse, pinLogin, locked, nutrition, activity; или xems=<код>; или close=2026-12-25,2026-12-26.');
    const row = sql(`SELECT settings FROM studios WHERE id = ${q(id)}`)[0];
    if (!row) fail(`Няма студио ${id}.`);
    const cur = JSON.parse(row.settings || '{}');
    if (m) cur[m[1]] = m[2] === 'on';
    if (xems) cur.xems = xems[1];
    if (close) cur.closed = [...new Set([...(Array.isArray(cur.closed) ? cur.closed : []), ...close[1].split(',')])].sort();
    sql(`UPDATE studios SET settings = ${q(JSON.stringify(cur))}, version = version + 1 WHERE id = ${q(id)}`);
    summary.push(`✓ ${id}: ${m ? `${m[1]} = ${m[2]}` : xems ? `xems = ${xems[1]}` : `затворени дни + ${close[1]}`} (до минута се вижда в приложението)`);
  } else if (action === 'stripe-env') {
    const id = String(a1 || '').toLowerCase();
    if (!sql(`SELECT id FROM studios WHERE id = ${q(id)}`).length) fail(`Няма студио ${id}.`);
    sql(`UPDATE studios SET secrets = '{"envStripe":true}', version = version + 1 WHERE id = ${q(id)}`);
    summary.push(`✓ ${id}: картите минават през твоя Stripe (ключовете в Worker-а); в admin → Stripe се вижда „свързан“`);
  } else {
    fail('действие: ensure-db | create | reset-pin | domain | list | preset | services | stripe-env');
  }
} catch (e) {
  fail(String(e.stderr || e.message).split('\n').filter(Boolean).slice(-4).join(' | '));
}
if (summary.length) console.log(summary.join('\n'));
