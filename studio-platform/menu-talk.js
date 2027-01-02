/**
 * „Моето меню“ — въпросите на клиента към специалиста и отговорите (settings.menuTalk). Пише човек на човек, без AI.
 *
 * Темите: '' — до специалиста на клиента (без специалист — до собственика); 'own' — до собственика, не се вижда от
 * специалиста („Проблем или мнение“). Собственикът вижда всичко. Текстовете стоят при студиото (таблица menu_talk),
 * не отиват никъде другаде, и се трият с „Изтрий данните ми“. Известията и писмата не съдържат думи от тях.
 */
export const SENDS = 10, LEN = 600, KEEP = 60;   // a day per client; letters; kept per client
const LATE = 2 * 864e5;                          // unanswered by the specialist so long: the owner sees it too
const reply = (data, status = 200) => ({ status, data });
const clean = (v) => String(v == null ? '' : v).replace(/[<>\u0000-\u0009\u000b-\u001f]/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, LEN);

const rows = async (env, sid, phone) => ((await env.STUDIO_DB.prepare('SELECT at, k, who, by_name, text, done FROM menu_talk WHERE studio_id = ? AND phone = ? ORDER BY at DESC LIMIT ?').bind(sid, phone, KEEP).all()).results || []).reverse();
const out = (l) => l.map((x) => ({ at: x.at, ...(x.k ? { k: x.k } : {}), ...(x.who === 'c' ? { c: 1 } : { by: x.by_name }), t: x.text, ...(x.who === 'c' && !x.done ? { w: 1 } : {}) }));
const add = async (env, sid, phone, { k, who, by = '', text }, now) => {
  const db = env.STUDIO_DB, r = await db.prepare(`INSERT INTO menu_talk (studio_id, phone, at, k, who, by_name, text, done)
    SELECT ?1, ?2, MAX(?3, COALESCE((SELECT MAX(at) + 1 FROM menu_talk WHERE studio_id = ?1 AND phone = ?2), 0)), ?4, ?5, ?6, ?7, 0
    WHERE ?5 != 'c' OR (SELECT COUNT(*) FROM menu_talk WHERE studio_id = ?1 AND phone = ?2 AND who = 'c' AND at > ?3 - 86400000) < ?8`).bind(sid, phone, now, k, who, by, text, SENDS).run();
  if (!r.meta.changes) return false;
  await db.prepare('DELETE FROM menu_talk WHERE studio_id = ?1 AND phone = ?2 AND at NOT IN (SELECT at FROM menu_talk WHERE studio_id = ?1 AND phone = ?2 ORDER BY at DESC LIMIT ?3)').bind(sid, phone, KEEP).run();
  return true;
};

/** POST menu/talk { t?, k? } — the client: the whole talk, after writing a new message when there is `t` */
export async function clientTalk(env, studio, phone, b, hasCoach, now = Date.now()) {
  if (studio.settings.menuTalk !== true) return reply({ error: 'off' }, 404);
  let sent = false;
  if (b.t !== undefined) {
    const text = clean(b.t);
    if (text.length < 2) return reply({ error: 'answers' }, 400);
    sent = await add(env, studio.id, phone, { k: hasCoach && b.k === 'own' ? 'own' : '', who: 'c', text }, now);
    if (!sent) return reply({ error: 'limit' }, 429);
  }
  return reply({ ok: true, l: out(await rows(env, studio.id, phone)), ...(sent ? { sent } : {}) });
}
/** when somebody last answered this client (0: never) — rides with their hours, as menuAt does */
export async function talkAtOf(env, sid, phone) {
  const r = await env.STUDIO_DB.prepare("SELECT MAX(at) AS at FROM menu_talk WHERE studio_id = ? AND phone = ? AND who != 'c'").bind(sid, phone).first();
  return (r && r.at) || 0;
}

/** POST admin/menu-talk { phone, t? | done?, k? } — the owner (all) or the client's own specialist (only what is written to them) */
export async function adminTalk(env, studio, phone, b, trainer, push, now = Date.now()) {
  const sid = studio.id, k = !trainer && b.k === 'own' ? 'own' : '', close = () => env.STUDIO_DB.prepare("UPDATE menu_talk SET done = 1 WHERE studio_id = ? AND phone = ? AND k = ? AND who = 'c' AND done = 0").bind(sid, phone, k).run();
  let pushed;
  if (b.t !== undefined) {
    const text = clean(b.t);
    if (text.length < 2) return reply({ error: 'answers' }, 400);
    await add(env, sid, phone, { k, who: 's', by: trainer ? trainer.name : '', text }, now);
    await close();
    pushed = await push('Имате отговор на въпроса си.').catch(() => 0);
  } else if (b.done === true) await close();
  const l = (await rows(env, sid, phone)).filter((x) => !trainer || !x.k);
  return reply({ ok: true, l: out(l), ...(pushed !== undefined ? { pushed } : {}) });
}
/** what the specialist (or the owner) has not answered to this client: { t, k, n } or null */
export async function askOf(env, sid, phone, trainer) {
  const l = (await rows(env, sid, phone)).filter((x) => x.who === 'c' && !x.done && (!trainer || !x.k)), x = l[l.length - 1];
  return x ? { t: x.text, k: x.k, n: l.length } : null;
}
/** who waits for an answer: phone → 'ask' | 'late' (for the owner: a specialist has not answered for two days) */
export async function waitingOf(env, sid, trainer, now = Date.now()) {
  const l = (await env.STUDIO_DB.prepare(`SELECT w.phone, w.k, MIN(w.at) AS at, COALESCE(t.active, 0) AS coach FROM menu_talk w
    LEFT JOIN menu_group g ON g.studio_id = w.studio_id AND g.phone = w.phone LEFT JOIN trainers t ON t.studio_id = w.studio_id AND t.id = g.trainer
    WHERE w.studio_id = ? AND w.who = 'c' AND w.done = 0${trainer ? " AND w.k = '' AND g.trainer = ?" : ''} GROUP BY w.phone, w.k`).bind(...[sid, ...(trainer ? [trainer.id] : [])]).all()).results || [];
  const m = new Map();
  for (const x of l) {
    const how = trainer || x.k || !x.coach ? 'ask' : now - x.at > LATE ? 'late' : '';
    if (how && m.get(x.phone) !== 'ask') m.set(x.phone, how);
  }
  return m;
}
