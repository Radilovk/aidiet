/**
 * Треньорите на „Моето меню“: всеки има своя група клиенти и свой 6-цифрен код (studio.html?s=…&trainer, само в браузър).
 * Треньорът вижда и променя само менютата на своята група — това се проверява тук и в menu.js, не на екрана.
 * Кодът се дава от системата и се показва веднъж; в базата е само HMAC с ключа на сървъра (STUDIO_SECRET_KEY).
 */
const enc = new TextEncoder();
const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const reply = (data, status = 200) => ({ status, data });
export const TRAINER_MARK = ':t:';   // admin_sessions.studio_id = '<studio>:t:<trainer>'
const session = (sid, id) => sid + TRAINER_MARK + id;
/* what a trainer's session may call */
export const TRAINER_ALLOWED = new Set(['GET state', 'GET menus', 'GET menu', 'POST menu-make', 'POST menu-swap', 'POST menu-dishes', 'POST menu-pick', 'POST menu-sup', 'POST menu-portion', 'POST menu-send']);

async function codeHash(env, sid, code) {
  const secret = String(env.STUDIO_SECRET_KEY || '');
  if (secret.length < 32) return '';
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(`trainer:${sid}:${code}`)));
}
export async function trainerByCode(env, sid, code) {
  const h = await codeHash(env, sid, code);
  return h ? env.STUDIO_DB.prepare('SELECT id, name FROM trainers WHERE studio_id = ? AND code_hash = ? AND active = 1').bind(sid, h).first() : null;
}
export const trainerOf = (env, sid, id) => env.STUDIO_DB.prepare('SELECT id, name, place, active FROM trainers WHERE studio_id = ? AND id = ?').bind(sid, id).first();
/** the working ones, for the client's question */
export async function trainerNames(env, sid) {
  const l = (await env.STUDIO_DB.prepare('SELECT id, name, place FROM trainers WHERE studio_id = ? AND active = 1 ORDER BY place, name').bind(sid).all()).results || [];
  return l.map((t) => ({ id: t.id, n: t.name, p: t.place }));
}

/** the owner: GET trainers · POST trainer { id?, name, place, active, code: true → a new one } */
export async function adminTrainers(env, studio, sub, method, b) {
  const db = env.STUDIO_DB, sid = studio.id;
  const list = async () => ((await db.prepare(`SELECT t.id, t.name, t.place, t.active, (SELECT COUNT(*) FROM menu_group g JOIN menus m ON m.studio_id = g.studio_id AND m.phone = g.phone
    WHERE g.studio_id = t.studio_id AND g.trainer = t.id) AS clients FROM trainers t WHERE t.studio_id = ? ORDER BY t.active DESC, t.place, t.name`).bind(sid).all()).results || [])
    .map((t) => ({ id: t.id, name: t.name, place: t.place, active: Boolean(t.active), clients: t.clients }));
  if (sub === 'trainers' && method === 'GET') return reply({ trainers: await list() });
  if (sub !== 'trainer' || method !== 'POST') return reply({ error: 'not_found' }, 404);
  const was = b.id ? await trainerOf(env, sid, String(b.id)) : null;
  if (b.id && !was) return reply({ error: 'not_found' }, 404);
  const name = 'name' in b ? clean(b.name, 60) : was ? was.name : '', place = 'place' in b ? clean(b.place, 60) : was ? was.place : '';
  if (!name) return reply({ error: 'name' }, 400);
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
  await db.batch(todo);
  return reply({ id, ...(code ? { code } : {}), trainers: await list() });
}
