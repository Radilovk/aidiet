/**
 * Таксата на специалистите (settings.menuFee = първият месец, който се плаща): сървърът брои активните клиенти, специалистът
 * плаща на собственика, а как взима пари от клиента си е негова работа. В приложението на клиента няма и дума за това.
 *
 * Активен: през месеца е получил меню (първо, след седмичен преглед или след измерване). Брои се веднъж на месец, при
 * специалиста, който го води тогава; махането от групата и изтриването на профила не намаляват сметката. Пази се само
 * отпечатък от телефона (HMAC), не самият телефон. Платеното се отбелязва от собственика.
 * Срок: до 10-о число на следващия месец. След това специалистът не добавя клиенти и не изпраща менюта; клиентите му
 * запазват това, което имат, и никой нищо не им казва.
 */
import { zonedParts } from './slots.js';
import { trainerFor, trainerOf, secretHash } from './trainers.js';

export const FEE = { base: 9, incl: 3, each: 1.5, day: 10 };   // €, с ДДС: 9 € с 3 клиента, после 1,50 € за всеки следващ
/** what n active clients cost for a month; nobody active — nothing to pay */
export const feeOf = (n) => (n > 0 ? FEE.base + Math.max(0, n - FEE.incl) * FEE.each : 0);

const reply = (data, status = 200) => ({ status, data });
const today = (studio, now) => zonedParts(now, studio.settings.timezone).ymd;
export const nextMonth = (m) => { const [y, k] = m.split('-').map(Number); return k === 12 ? `${y + 1}-01` : `${y}-${String(k + 1).padStart(2, '0')}`; };
const dueOf = (m) => `${nextMonth(m)}-${FEE.day}`;

/** the client got a menu now → active this month */
export async function countActive(env, studio, phone, now) {
  if (!studio.settings.menuFee) return;
  const t = await trainerFor(env, studio.id, phone);
  if (!t) return;   // a client of the owner
  const who = await secretHash(env, `bill:${studio.id}:${phone}`);
  if (who) await env.STUDIO_DB.prepare('INSERT OR IGNORE INTO menu_active (studio_id, month, who, trainer, at) VALUES (?, ?, ?, ?, ?)').bind(studio.id, today(studio, now).slice(0, 7), who, t.id, now).run();
}

/** the months of a specialist, the newest first; `late`: a bill is past its day */
export async function billOf(env, studio, id, now = Date.now()) {
  const db = env.STUDIO_DB, sid = studio.id, from = studio.settings.menuFee, day = today(studio, now), cur = day.slice(0, 7);
  const [act, paid] = await Promise.all([
    db.prepare('SELECT month, COUNT(*) AS n FROM menu_active WHERE studio_id = ? AND trainer = ? GROUP BY month ORDER BY month DESC LIMIT 24').bind(sid, id).all(),
    db.prepare('SELECT month, sum, at FROM trainer_paid WHERE studio_id = ? AND id = ?').bind(sid, id).all()]);
  const done = new Map((paid.results || []).map((x) => [x.month, x])), free = done.has('');   // the row without a month: this one never pays
  const list = (act.results || []).map(({ month, n }) => {
    const p = done.get(month), sum = p ? p.sum : free || !from || month < from ? 0 : feeOf(n);
    return { month, n, sum, ...(p ? { paid: p.at } : sum && month < cur ? { due: dueOf(month), ...(day > dueOf(month) ? { late: true } : {}) } : {}) };
  });
  return { now: list.find((x) => x.month === cur) || { month: cur, n: 0, sum: 0 }, list: list.filter((x) => x.month !== cur), free, from, late: list.some((x) => x.late) };
}
/** may this specialist not add and send for now? */
export const unpaid = async (env, studio, id, now) => Boolean(studio.settings.menuFee && id && (await billOf(env, studio, id, now)).late);
/** the same by the client: the weeks that go by themselves wait too */
export async function unpaidFor(env, studio, phone, now) {
  if (!studio.settings.menuFee) return false;
  const t = await trainerFor(env, studio.id, phone);
  return t ? unpaid(env, studio, t.id, now) : false;
}

/** GET admin/menu-bill — the specialist: the own one; the owner: { t } one, without it — everybody's. POST { t, month, paid } | { t, free } — only the owner */
export async function adminBill(env, studio, method, q, trainer, now = Date.now()) {
  const db = env.STUDIO_DB, sid = studio.id;
  if (trainer && method !== 'GET') return reply({ error: 'staff' }, 403);
  const one = async (id) => reply({ ...(await billOf(env, studio, id, now)), fee: FEE, how: studio.settings.menuFeeHow });
  if (!studio.settings.menuFee) return reply({ error: 'off' }, 404);
  if (trainer) return one(trainer.id);
  if (!q.t) {
    const ids = (await db.prepare('SELECT id FROM trainers WHERE studio_id = ?').bind(sid).all()).results || [], all = {};
    for (const { id } of ids) { const b = await billOf(env, studio, id, now); all[id] = { n: b.now.n, owes: b.list.filter((x) => x.sum && !x.paid).reduce((s, x) => s + x.sum, 0), late: b.late }; }
    return reply({ all });
  }
  const t = await trainerOf(env, sid, String(q.t));
  if (!t) return reply({ error: 'not_found' }, 404);
  if (method === 'POST') {
    const put = (month, sum) => db.prepare('INSERT OR IGNORE INTO trainer_paid (studio_id, id, month, sum, at) VALUES (?, ?, ?, ?, ?)').bind(sid, t.id, month, sum, now).run();
    const drop = (month) => db.prepare('DELETE FROM trainer_paid WHERE studio_id = ? AND id = ? AND month = ?').bind(sid, t.id, month).run();
    if (typeof q.free === 'boolean') await (q.free ? put('', 0) : drop(''));
    else {
      const x = (await billOf(env, studio, t.id, now)).list.find((y) => y.month === q.month);
      if (!x || (q.paid && !x.sum)) return reply({ error: 'month' }, 400);   // only a finished month
      await (q.paid ? put(x.month, x.sum) : drop(x.month));
    }
  }
  return one(t.id);
}
