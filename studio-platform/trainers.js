/**
 * Специалистите (треньорите) на „Моето меню“: всеки има своя група клиенти, своя връзка за нови клиенти (?t=<id>) и свой
 * вход (?trainer=<id> + 6-цифрен код, само в браузър). Който се регистрира от връзката, влиза сам в групата му.
 * Специалистът вижда и променя само своята група — това се проверява тук, в menu.js и в index.js, не на екрана.
 * Кодът се дава от системата и се показва веднъж; в базата е само HMAC с ключа на сървъра (STUDIO_SECRET_KEY). Проверява се
 * само срещу своя човек, а грешните опити се броят за него: никой не заключва останалите и не налучква код „на някого“.
 */
const enc = new TextEncoder();
const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const reply = (data, status = 200) => ({ status, data });
export const TRAINER_MARK = ':t:';   // admin_sessions.studio_id = '<studio>:t:<trainer>'
const session = (sid, id) => sid + TRAINER_MARK + id;
/* what a trainer's session may call */
export const TRAINER_ALLOWED = new Set(['GET state', 'GET menus', 'GET menu', 'POST menu-make', 'POST menu-swap', 'POST menu-dishes', 'POST menu-pick', 'POST menu-sup', 'POST menu-portion', 'POST menu-send', 'POST menu-release', 'POST menu-body', 'POST menu-talk', 'GET menu-bill', 'POST menu-client', 'POST pin-reset', 'GET spec-page', 'POST spec-page', 'POST spec-photo', 'POST spec-agree']);

/** HMAC with the server's key; '' without one */
export async function secretHash(env, text) {
  const secret = String(env.STUDIO_SECRET_KEY || '');
  if (secret.length < 32) return '';
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
}
const codeHash = (env, sid, code) => secretHash(env, `trainer:${sid}:${code}`);
const ID = /^[0-9a-f]{10}$/;
/** { id, name } when this person's code is right, null when it is not; 'locked' after 5 wrong ones (15 min) or 30 a day */
export async function trainerLogin(env, sid, id, code) {
  const t = ID.test(String(id || '')) ? await env.STUDIO_DB.prepare('SELECT id, name, code_hash FROM trainers WHERE studio_id = ? AND id = ? AND active = 1').bind(sid, id).first() : null;
  if (!t) return null;
  const kv = env.page_content, k = `studio:pinfail:${sid}:t:${id}`, day = `${k}:d`, n = kv ? Number((await kv.get(k)) || 0) : 0, d = kv ? Number((await kv.get(day)) || 0) : 0;
  if (n >= 5 || d >= 30) return 'locked';
  const h = await codeHash(env, sid, code);
  if (h && h === t.code_hash) { if (kv && n) await kv.delete(k); return { id: t.id, name: t.name }; }
  if (kv) await Promise.all([kv.put(k, String(n + 1), { expirationTtl: 900 }), kv.put(day, String(d + 1), { expirationTtl: 86400 })]);
  return null;
}
export const trainerOf = (env, sid, id) => env.STUDIO_DB.prepare('SELECT id, name, place, active FROM trainers WHERE studio_id = ? AND id = ?').bind(sid, id).first();
const brief = (t) => ({ id: t.id, n: t.name, p: t.place, ...(t.phone ? { tel: t.phone } : {}), ...(t.pic ? { v: t.pic } : {}) });
/** the client's own one (working), with the phone to call */
export async function trainerFor(env, sid, phone) {
  const t = await env.STUDIO_DB.prepare(`SELECT t.id, t.name, t.place, i.phone, json_extract(p.data, '$.pics.0') AS pic FROM menu_group g JOIN trainers t ON t.studio_id = g.studio_id AND t.id = g.trainer AND t.active = 1
    LEFT JOIN trainer_info i ON i.studio_id = t.studio_id AND i.id = t.id LEFT JOIN trainer_page p ON p.studio_id = t.studio_id AND p.id = t.id AND p.hidden = 0 WHERE g.studio_id = ? AND g.phone = ?`).bind(sid, phone).first();
  return t ? brief(t) : null;
}
/** does anybody work here besides the owner */
export const anyTrainer = async (env, sid) => Boolean(await env.STUDIO_DB.prepare('SELECT 1 AS x FROM trainers WHERE studio_id = ? AND active = 1 LIMIT 1').bind(sid).first());
export const trainerLinks = (studio) => ['on', 'first', 'only'].includes(studio.settings.menu);   // „named“: who has the menu is the owner's choice, one by one
/** whose link this is (what the page and the sign-up show — specialist.js) */
async function trainerCard(env, studio, id) {
  const t = trainerLinks(studio) && ID.test(String(id || '')) ? await trainerOf(env, studio.id, id) : null;
  return t && t.active ? { n: t.name, p: t.place } : null;
}
/** the client came from a link: in that group, if nobody working has them already — a link never takes another one's client */
export async function joinTrainer(env, studio, phone, id) {
  if (!(await trainerCard(env, studio, id))) return;
  await env.STUDIO_DB.prepare(`INSERT INTO menu_group (studio_id, phone, trainer) VALUES (?, ?, ?) ON CONFLICT (studio_id, phone) DO UPDATE SET trainer = excluded.trainer
    WHERE NOT EXISTS (SELECT 1 FROM trainers t WHERE t.studio_id = menu_group.studio_id AND t.id = menu_group.trainer AND t.active = 1)`).bind(studio.id, phone, id).run();
}
/** is this client in the group of this trainer */
export const inGroup = async (env, sid, phone, id) => Boolean(await env.STUDIO_DB.prepare('SELECT 1 AS x FROM menu_group WHERE studio_id = ? AND phone = ? AND trainer = ?').bind(sid, phone, id).first());

/** the owner: GET trainers · POST trainer { id?, name, place, phone, active, code: true → a new one, move: the group goes to this one } */
export async function adminTrainers(env, studio, sub, method, b) {
  const db = env.STUDIO_DB, sid = studio.id;
  const list = async () => ((await db.prepare(`SELECT t.id, t.name, t.place, t.active, i.phone, p.slug, p.hidden, json_extract(p.data, '$.pics.0') AS pic, (SELECT COUNT(*) FROM menu_group g JOIN clients c ON c.studio_id = g.studio_id AND c.phone = g.phone
    WHERE g.studio_id = t.studio_id AND g.trainer = t.id) AS clients, (SELECT COUNT(*) FROM menu_group g JOIN menus m ON m.studio_id = g.studio_id AND m.phone = g.phone AND m.intake_at > m.menu_at
    WHERE g.studio_id = t.studio_id AND g.trainer = t.id) AS waits FROM trainers t LEFT JOIN trainer_info i ON i.studio_id = t.studio_id AND i.id = t.id LEFT JOIN trainer_page p ON p.studio_id = t.studio_id AND p.id = t.id WHERE t.studio_id = ? ORDER BY t.active DESC, t.place, t.name`).bind(sid).all()).results || [])
    .map((t) => ({ id: t.id, name: t.name, place: t.place, phone: t.phone || '', active: Boolean(t.active), clients: t.clients, waits: t.waits, slug: t.slug || '', hidden: Boolean(t.hidden), v: t.pic || 0 }));
  if (sub === 'trainers' && method === 'GET') return reply({ trainers: await list() });
  if (sub !== 'trainer' || method !== 'POST') return reply({ error: 'not_found' }, 404);
  const was = b.id ? await trainerOf(env, sid, String(b.id)) : null;
  if (b.id && !was) return reply({ error: 'not_found' }, 404);
  const name = 'name' in b ? clean(b.name, 60) : was ? was.name : '', place = 'place' in b ? clean(b.place, 60) : was ? was.place : '';
  if (!name) return reply({ error: 'name' }, 400);
  const tel = 'phone' in b ? clean(b.phone, 20).replace(/[^\d+ ]/g, '') : null;
  if (tel && tel.replace(/\D/g, '').length < 9) return reply({ error: 'phone' }, 400);
  const to = was && b.move ? await trainerOf(env, sid, String(b.move)) : null;
  if (was && b.move && (!to || !to.active || to.id === was.id)) return reply({ error: 'trainer' }, 400);
  const active = 'active' in b ? b.active === true : was ? Boolean(was.active) : true;
  const id = was ? was.id : hex(crypto.getRandomValues(new Uint8Array(5)));
  if (!was && (await list()).length >= 100) return reply({ error: 'many' }, 400);
  let code = '', h = '';
  if (!was || b.code === true) {
    do {   // never the same code twice in a studio
      code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1e6).padStart(6, '0');
      h = await codeHash(env, sid, code);
      if (!h) return reply({ error: 'no_secret_key' }, 503);
    } while (await db.prepare('SELECT 1 FROM trainers WHERE studio_id = ? AND code_hash = ?').bind(sid, h).first());
  }
  const todo = [was
    ? db.prepare(`UPDATE trainers SET name = ?, place = ?, active = ?${h ? ', code_hash = ?' : ''} WHERE studio_id = ? AND id = ?`).bind(...[name, place, active ? 1 : 0, ...(h ? [h] : []), sid, id])
    : db.prepare('INSERT INTO trainers (studio_id, id, name, place, code_hash, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)').bind(sid, id, name, place, h, Date.now())];
  if (was && (h || !active)) todo.push(db.prepare('DELETE FROM admin_sessions WHERE studio_id = ?').bind(session(sid, id)));   // signed out at once
  if (tel !== null) todo.push(db.prepare('INSERT INTO trainer_info (studio_id, id, phone) VALUES (?, ?, ?) ON CONFLICT (studio_id, id) DO UPDATE SET phone = excluded.phone').bind(sid, id, tel));
  if (to) todo.push(db.prepare('UPDATE menu_group SET trainer = ? WHERE studio_id = ? AND trainer = ?').bind(to.id, sid, id));
  await db.batch(todo);
  return reply({ id, ...(code ? { code } : {}), trainers: await list() });
}
