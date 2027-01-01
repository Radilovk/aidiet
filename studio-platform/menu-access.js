/**
 * Кой клиент ползва само храненето (studio-platform/menu.js) и на кого администраторът е отключил часовете.
 * Ред в menu_access: hours 0 — без записване на часове, карти и оферти; 1 — отключено. Без ред решава студиото:
 * menu: 'only' → заключено, всичко друго → отключено. Студио без менюто изобщо не стига дотук.
 * menu: 'named' — менюто е само за клиентите, на които администраторът го е включил (menu_named); за всички останали
 * студиото е такова, каквото е без меню, и страницата им дори не зарежда частта за него.
 * Проверката е на сървъра (index.js) — страницата само скрива каквото и без това е отказано.
 */
const named = (studio) => studio.settings.menu === 'named';
const isNamed = async (env, sid, phone) => Boolean(phone && await env.STUDIO_DB.prepare('SELECT 1 AS x FROM menu_named WHERE studio_id = ? AND phone = ?').bind(sid, phone).first());

/** the studio as this client gets it: with „named“ the menu is on for the chosen ones and off for everybody else */
export async function forClient(env, studio, phone) {
  return named(studio) ? { ...studio, settings: { ...studio.settings, menu: (await isNamed(env, studio.id, phone)) ? 'on' : 'off' } } : studio;
}
export const namedPhones = async (env, sid) => new Set(((await env.STUDIO_DB.prepare('SELECT phone FROM menu_named WHERE studio_id = ?').bind(sid).all()).results || []).map((x) => x.phone));

/** админът: менюто за този клиент. Спряно — отговорите и менютата се пазят, а часовете пак са отворени */
export async function setNamed(env, sid, phone, on) {
  const q = (s, ...a) => env.STUDIO_DB.prepare(s).bind(...a);
  await env.STUDIO_DB.batch(on ? [q('INSERT INTO menu_named (studio_id, phone, at) VALUES (?, ?, ?) ON CONFLICT (studio_id, phone) DO NOTHING', sid, phone, Date.now())]
    : [q('DELETE FROM menu_named WHERE studio_id = ? AND phone = ?', sid, phone), q('DELETE FROM menu_access WHERE studio_id = ? AND phone = ?', sid, phone)]);
  return { ok: true, menu: on };
}

export async function hoursMode(env, studio, phone) {
  if (!studio.settings.menu || studio.settings.menu === 'off' || !phone) return null;
  if (named(studio) && !(await isNamed(env, studio.id, phone))) return null;
  const r = await env.STUDIO_DB.prepare('SELECT hours FROM menu_access WHERE studio_id = ? AND phone = ?').bind(studio.id, phone).first();
  return r ? Number(r.hours) : null;
}
export const openFor = (studio, mode) => !studio.settings.menu || studio.settings.menu === 'off' || (mode === null ? studio.settings.menu !== 'only' : mode === 1);
export const hoursOpen = async (env, studio, phone) => openFor(studio, await hoursMode(env, studio, phone));

export const setHours = (env, sid, phone, on) => env.STUDIO_DB.prepare(`INSERT INTO menu_access (studio_id, phone, hours, at) VALUES (?, ?, ?, ?)
  ON CONFLICT (studio_id, phone) DO UPDATE SET hours = excluded.hours, at = excluded.at`).bind(sid, phone, on ? 1 : 0, Date.now()).run();

/** дошъл през входа за хранене (кодът завършва на „-menu“) и още без решение: нов човек — само хранене; който вече има
 *  часове в студиото (последните 60 дни или предстоящи), си остава с тях */
export async function throughFood(env, studio, phone) {
  const mode = await hoursMode(env, studio, phone);
  if (mode !== null || !studio.settings.menu || studio.settings.menu === 'off' || named(studio)) return mode;
  const had = await env.STUDIO_DB.prepare("SELECT 1 AS x FROM bookings WHERE studio_id = ? AND phone = ? AND status = 'booked' AND start_ms > ? LIMIT 1").bind(studio.id, phone, Date.now() - 60 * 864e5).first();
  await setHours(env, studio.id, phone, Boolean(had));
  return had ? 1 : 0;
}

/** админът: { phone, on } — заключва се само клиент без предстоящ час (иначе не би го виждал) */
export async function adminHours(env, studio, phone, on) {
  if (!on) {
    const ahead = await env.STUDIO_DB.prepare("SELECT 1 AS x FROM bookings WHERE studio_id = ? AND phone = ? AND status = 'booked' AND start_ms > ? LIMIT 1").bind(studio.id, phone, Date.now()).first();
    if (ahead) return { error: 'has_hours' };
  }
  await setHours(env, studio.id, phone, on);
  return { ok: true, hours: on ? 1 : 0 };
}

/** телефоните само с хранене: офертите и съобщенията за часове не стигат до тях */
export async function foodPhones(env, sid, menu) {
  if (!menu || menu === 'off') return () => false;
  const rows = (await env.STUDIO_DB.prepare('SELECT phone, hours FROM menu_access WHERE studio_id = ?').bind(sid).all()).results || [];
  const m = new Map(rows.map((r) => [r.phone, Number(r.hours)]));
  const only = menu === 'named' ? await namedPhones(env, sid) : null;
  return (phone) => (only && !only.has(phone) ? false : m.has(phone) ? m.get(phone) === 0 : menu === 'only');
}
