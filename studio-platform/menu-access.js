/**
 * Кой клиент ползва само храненето (studio-platform/menu.js) и на кого администраторът е отключил часовете.
 * Ред в menu_access: hours 0 — без записване на часове, карти и оферти; 1 — отключено. Без ред решава студиото:
 * menu: 'only' → заключено, всичко друго → отключено. Студио без менюто изобщо не стига дотук.
 * Проверката е на сървъра (index.js) — страницата само скрива каквото и без това е отказано.
 */
export async function hoursMode(env, studio, phone) {
  if (!studio.settings.menu || studio.settings.menu === 'off' || !phone) return null;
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
  if (mode !== null || !studio.settings.menu || studio.settings.menu === 'off') return mode;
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
  return (phone) => (m.has(phone) ? m.get(phone) === 0 : menu === 'only');
}
