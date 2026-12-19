/**
 * The desk (admin → Каса): what a studio sells at the reception besides the hours, the way a gym's cash desk works —
 * a basket of goods (kept in stock), services (a single visit…) and the studio's cards (settings.cards → client_cards),
 * paid in cash, by card or both; each sale with its own number (УНП, Наредба Н-18: device-operator-number), never
 * deleted — a mistake is a storno, which puts the goods back. A shift: the cash at the start, cash in / out, the count
 * at the end against what should be there. The day's report: by payment, by item, by operator, the stornos.
 *
 * The fiscal printer and the card terminal are joined later (the fiscal / terminal columns): until then a sale is only
 * recorded here, as the studio's own register.
 */

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const str = (v, n) => String(v ?? '').trim().slice(0, n);
const VAT = ['А', 'Б', 'В', 'Г'];

function productOut(r) {
  return { id: r.id, kind: r.kind, name: r.name, grp: r.grp, price: r.price, vat: r.vat, barcode: r.barcode,
    stock: r.stock, minStock: r.min_stock, active: Boolean(r.active), sort: r.sort, low: r.kind === 'good' && r.stock <= r.min_stock };
}

async function openShift(env, studio) {
  return env.STUDIO_DB.prepare('SELECT * FROM pos_shifts WHERE studio_id = ? AND closed_at IS NULL ORDER BY opened_at DESC LIMIT 1').bind(studio.id).first();
}

/** GET admin/pos: the desk's goods, the studio's cards, the open shift, today's sales */
export async function posState(env, studio, deps) {
  const db = env.STUDIO_DB;
  const products = ((await db.prepare('SELECT * FROM pos_products WHERE studio_id = ? ORDER BY active DESC, grp, sort, name LIMIT 1000').bind(studio.id).all()).results || []).map(productOut);
  const shift = await openShift(env, studio);
  const from = deps.dayStart(Date.now());
  const sales = ((await db.prepare('SELECT * FROM pos_sales WHERE studio_id = ? AND at >= ? ORDER BY at DESC LIMIT 200').bind(studio.id, from).all()).results || []).map(saleOut);
  const cards = (studio.settings.cards || []).filter((c) => c.active !== false).map((c) => ({ id: c.id, name: c.name, price: c.price, cashPrice: c.cashPrice, days: c.days }));
  return { products, cards, shift: shift ? shiftOut(shift) : null, sales, price: studio.settings.price || 0 };
}

const shiftOut = (s) => ({ id: s.id, openedAt: s.opened_at, openedBy: s.opened_by, openCash: s.open_cash, closedAt: s.closed_at, closedBy: s.closed_by, closeCash: s.close_cash, expectedCash: s.expected_cash });
const saleOut = (r) => ({ id: r.id, no: r.no, unp: r.unp, kind: r.kind, stornoOf: r.storno_of, reason: r.reason, phone: r.phone, name: r.name,
  items: JSON.parse(r.items || '[]'), total: r.total, cash: r.cash, card: r.card, given: r.given, change: round2(Math.max(0, r.given - r.cash)),
  by: r.by_name, fiscal: r.fiscal, at: r.at, stornoed: Boolean(r.stornoed) });

/** POST admin/pos/product { id?, kind, name, grp, price, vat, barcode, minStock, active, sort, stock? (a new good only) } */
export async function posProduct(env, studio, b, deps) {
  const name = str(b.name, 80);
  if (!name) return { error: 'name', status: 400 };
  const kind = b.kind === 'service' ? 'service' : 'good';
  const now = Date.now();
  const f = { kind, name, grp: str(b.grp, 40), price: round2(Math.max(0, b.price)), vat: VAT.includes(b.vat) ? b.vat : 'Б',
    barcode: str(b.barcode, 40).replace(/\s/g, ''), min: round2(Math.max(0, b.minStock)), active: b.active === false ? 0 : 1, sort: Math.max(0, Math.min(9999, Math.round(Number(b.sort) || 0))) };
  if (f.barcode) {   // one barcode, one product
    const dup = await env.STUDIO_DB.prepare('SELECT id FROM pos_products WHERE studio_id = ? AND barcode = ? AND id <> ?').bind(studio.id, f.barcode, String(b.id || '')).first();
    if (dup) return { error: 'barcode', status: 409 };
  }
  if (b.id) {
    const r = await env.STUDIO_DB.prepare(`UPDATE pos_products SET kind = ?, name = ?, grp = ?, price = ?, vat = ?, barcode = ?, min_stock = ?, active = ?, sort = ?, changed_at = ?
      WHERE id = ? AND studio_id = ?`).bind(f.kind, f.name, f.grp, f.price, f.vat, f.barcode, f.min, f.active, f.sort, now, String(b.id), studio.id).run();
    if (!r.meta || !r.meta.changes) return { error: 'not_found', status: 404 };
    return { ok: true, id: String(b.id) };
  }
  const id = deps.newId();
  await env.STUDIO_DB.prepare(`INSERT INTO pos_products (id, studio_id, kind, name, grp, price, vat, barcode, stock, min_stock, active, sort, created_at, changed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`).bind(id, studio.id, f.kind, f.name, f.grp, f.price, f.vat, f.barcode, f.min, f.active, f.sort, now, now).run();
  const start = round2(b.stock);
  if (kind === 'good' && start) await stockMove(env, studio, id, start, 'in', 'Начална наличност', '', str(b.by, 40));
  return { ok: true, id };
}

async function stockMove(env, studio, product, delta, kind, note, saleId, by) {
  await env.STUDIO_DB.batch([
    env.STUDIO_DB.prepare('UPDATE pos_products SET stock = stock + ?, changed_at = ? WHERE id = ? AND studio_id = ?').bind(delta, Date.now(), product, studio.id),
    env.STUDIO_DB.prepare('INSERT INTO pos_stock (id, studio_id, product, delta, kind, note, sale_id, by_name, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), studio.id, product, delta, kind, note, saleId, by, Date.now()),
  ]);
}

/** POST admin/pos/stock { product, kind: in | out | count, qty, note, by } — a delivery, a write-off, a stocktake (qty = counted) */
export async function posStock(env, studio, b) {
  const p = await env.STUDIO_DB.prepare("SELECT * FROM pos_products WHERE id = ? AND studio_id = ? AND kind = 'good'").bind(String(b.product || ''), studio.id).first();
  if (!p) return { error: 'not_found', status: 404 };
  const qty = round2(b.qty);
  const kind = ['in', 'out', 'count'].includes(b.kind) ? b.kind : '';
  if (!kind || qty < 0 || (kind !== 'count' && !qty)) return { error: 'qty', status: 400 };
  const delta = kind === 'in' ? qty : kind === 'out' ? -qty : round2(qty - p.stock);
  if (!delta) return { ok: true, stock: p.stock };
  await stockMove(env, studio, p.id, delta, kind, str(b.note, 120), '', str(b.by, 40));
  return { ok: true, stock: round2(p.stock + delta) };
}

/** POST admin/pos/shift { action: open | close | cash, amount, note, by } */
export async function posShift(env, studio, b) {
  const db = env.STUDIO_DB;
  const by = str(b.by, 40);
  const cur = await openShift(env, studio);
  if (b.action === 'open') {
    if (cur) return { error: 'open', status: 409 };
    const id = crypto.randomUUID();
    await db.prepare('INSERT INTO pos_shifts (id, studio_id, opened_at, opened_by, open_cash) VALUES (?, ?, ?, ?, ?)').bind(id, studio.id, Date.now(), by, round2(Math.max(0, b.amount))).run();
    return { ok: true, shift: shiftOut(await openShift(env, studio)) };
  }
  if (!cur) return { error: 'no_shift', status: 409 };
  if (b.action === 'cash') {   // служебно въвеждане (+) / извеждане (−)
    const amount = round2(b.amount);
    if (!amount) return { error: 'amount', status: 400 };
    await db.prepare('INSERT INTO pos_cash (id, studio_id, shift_id, amount, note, by_name, at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), studio.id, cur.id, amount, str(b.note, 120), by, Date.now()).run();
    return { ok: true };
  }
  if (b.action === 'close') {
    const r = await shiftReport(env, studio, cur);
    await db.prepare('UPDATE pos_shifts SET closed_at = ?, closed_by = ?, close_cash = ?, expected_cash = ? WHERE id = ?')
      .bind(Date.now(), by, round2(Math.max(0, b.amount)), r.expectedCash, cur.id).run();
    return { ok: true, report: { ...r, counted: round2(Math.max(0, b.amount)), diff: round2(Math.max(0, b.amount) - r.expectedCash) } };
  }
  return { error: 'action', status: 400 };
}

/**
 * POST admin/pos/sale { items: [{ kind: good | service | card, ref, qty, price? }], phone?, name?, cash, card, given?, by }
 * A card needs the client (phone; a name for a new one): it becomes theirs, active, paid. The goods leave the stock.
 * cash + card must be the total (a split is fine). The price may be lowered at the desk (a discount): the list price stays.
 */
export async function posSale(env, studio, b, deps) {
  const db = env.STUDIO_DB;
  const by = str(b.by, 40);
  const list = Array.isArray(b.items) ? b.items.slice(0, 60) : [];
  if (!list.length) return { error: 'empty', status: 400 };
  const ids = [...new Set(list.filter((x) => x.kind !== 'card').map((x) => String(x.ref || '')))];
  const prods = ids.length ? ((await db.prepare(`SELECT * FROM pos_products WHERE studio_id = ? AND id IN (${ids.map(() => '?').join(',')})`).bind(studio.id, ...ids).all()).results || []) : [];
  /** @type {Array<{ kind: string, ref: string, name: string, qty: number, list: number, price: number, vat: string, card?: string }>} */
  const items = [];
  for (const x of list) {
    const qty = x.kind === 'card' ? 1 : round2(x.qty || 1);
    if (!(qty > 0) || qty > 999) return { error: 'qty', status: 400 };
    if (x.kind === 'card') {
      const c = (studio.settings.cards || []).find((k) => k.id === String(x.ref || '') && k.active !== false);
      if (!c) return { error: 'card', status: 404 };
      const listPrice = c.cashPrice || c.price;
      items.push({ kind: 'card', ref: c.id, name: c.name, qty: 1, list: listPrice, price: x.price === undefined || x.price === '' ? listPrice : round2(Math.max(0, x.price)), vat: 'Б' });
    } else {
      const p = prods.find((r) => r.id === String(x.ref));
      if (!p || !p.active) return { error: 'product', status: 404 };
      items.push({ kind: p.kind, ref: p.id, name: p.name, qty, list: p.price, price: x.price === undefined || x.price === '' ? p.price : round2(Math.max(0, x.price)), vat: p.vat });
    }
  }
  const total = round2(items.reduce((a, x) => a + x.price * x.qty, 0));
  const cash = round2(Math.max(0, b.cash)), card = round2(Math.max(0, b.card));
  if (round2(cash + card) !== total) return { error: 'pay', status: 400 };
  const given = round2(Math.max(cash, Number(b.given) || cash));
  // a card needs its client
  const phone = items.some((x) => x.kind === 'card') || b.phone ? deps.normPhone(b.phone) : '';
  if (items.some((x) => x.kind === 'card') && !phone) return { error: 'who', status: 400 };
  let name = str(b.name, 80);
  if (phone) {
    const c = await db.prepare('SELECT name FROM clients WHERE studio_id = ? AND phone = ?').bind(studio.id, phone).first();
    if (!c && !name && items.some((x) => x.kind === 'card')) return { error: 'who', status: 400 };
    if (c) name = c.name || name;
  }
  // the shift: the open one, or one opened now (the drawer's start counted as 0 — the admin opens it with the real sum)
  let shift = await openShift(env, studio);
  if (!shift) {
    await db.prepare('INSERT INTO pos_shifts (id, studio_id, opened_at, opened_by, open_cash) VALUES (?, ?, ?, ?, 0)').bind(crypto.randomUUID(), studio.id, Date.now(), by).run();
    shift = await openShift(env, studio);
  }
  // the cards: sold to the client, active and paid (cards.js)
  for (const it of items.filter((x) => x.kind === 'card')) {
    const r = await deps.sellCard(env, studio, { card: it.ref, phone, name, amount: it.price, how: card && !cash ? 'card' : 'cash' });
    if (r.error) return r;
    it.card = r.id;
  }
  const id = deps.newId(), now = Date.now();
  const op = String(studio.settings.posOperator || '0001').replace(/\D/g, '').padStart(4, '0').slice(-4);
  const dev = (String(studio.settings.posDevice || '').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'XB' + studio.id.replace(/[^a-z0-9]/gi, '').toUpperCase()).padEnd(8, '0').slice(0, 8);
  await db.prepare(`INSERT INTO pos_sales (id, studio_id, no, unp, shift_id, kind, phone, name, items, total, cash, card, given, by_name, at)
    SELECT ?, ?, n, ? || '-' || ? || '-' || substr('0000000' || n, -7), ?, 'sale', ?, ?, ?, ?, ?, ?, ?, ?, ?
    FROM (SELECT COALESCE(MAX(no), 0) + 1 AS n FROM pos_sales WHERE studio_id = ?)`)
    .bind(id, studio.id, dev, op, shift.id, phone, name, JSON.stringify(items), total, cash, card, given, by, now, studio.id).run();
  for (const it of items.filter((x) => x.kind === 'good')) await stockMove(env, studio, it.ref, -it.qty, 'sale', '', id, by);
  const row = await db.prepare('SELECT * FROM pos_sales WHERE id = ?').bind(id).first();
  return { ok: true, sale: saleOut(row) };
}

/** POST admin/pos/storno { id, reason, by } — the whole sale back: a storno sale (negative), the goods back, the card ended (unused) */
export async function posStorno(env, studio, b, deps) {
  const db = env.STUDIO_DB;
  const s = await db.prepare("SELECT * FROM pos_sales WHERE id = ? AND studio_id = ? AND kind = 'sale'").bind(String(b.id || ''), studio.id).first();
  if (!s) return { error: 'not_found', status: 404 };
  if (s.stornoed) return { error: 'stornoed', status: 409 };
  const reason = str(b.reason, 120);
  if (!reason) return { error: 'reason', status: 400 };
  const by = str(b.by, 40);
  const items = JSON.parse(s.items || '[]');
  for (const it of items.filter((x) => x.kind === 'card' && x.card)) {   // a card already used is not taken back here
    const used = await db.prepare('SELECT COUNT(*) AS n FROM card_uses WHERE card = ?').bind(it.card).first();
    if (used && used.n) return { error: 'card_used', status: 409 };
  }
  for (const it of items.filter((x) => x.kind === 'card' && x.card)) await deps.endCard(env, studio, it.card);
  let shift = await openShift(env, studio);
  if (!shift) {
    await db.prepare('INSERT INTO pos_shifts (id, studio_id, opened_at, opened_by, open_cash) VALUES (?, ?, ?, ?, 0)').bind(crypto.randomUUID(), studio.id, Date.now(), by).run();
    shift = await openShift(env, studio);
  }
  const id = deps.newId(), now = Date.now();
  const unpDev = s.unp.split('-').slice(0, 2).join('-');
  await db.batch([
    db.prepare(`INSERT INTO pos_sales (id, studio_id, no, unp, shift_id, kind, storno_of, reason, phone, name, items, total, cash, card, given, by_name, at)
      SELECT ?, ?, n, ? || '-' || substr('0000000' || n, -7), ?, 'storno', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      FROM (SELECT COALESCE(MAX(no), 0) + 1 AS n FROM pos_sales WHERE studio_id = ?)`)
      .bind(id, studio.id, unpDev, shift.id, s.id, reason, s.phone, s.name, s.items, -s.total, -s.cash, -s.card, -s.cash, by, now, studio.id),
    db.prepare('UPDATE pos_sales SET stornoed = 1 WHERE id = ?').bind(s.id),
  ]);
  for (const it of items.filter((x) => x.kind === 'good')) await stockMove(env, studio, it.ref, it.qty, 'storno', reason, id, by);
  return { ok: true, sale: saleOut(await db.prepare('SELECT * FROM pos_sales WHERE id = ?').bind(id).first()) };
}

/** the sums of a set of sales (+ the cash moves): by payment, by item, by operator */
function sums(sales, cashMoves) {
  const t = { count: 0, total: 0, cash: 0, card: 0, stornos: 0, stornoSum: 0, discount: 0, byItem: {}, byOp: {}, byKind: { good: 0, service: 0, card: 0 } };
  for (const s of sales) {
    if (s.kind === 'sale') t.count++; else { t.stornos++; t.stornoSum = round2(t.stornoSum - s.total); }
    t.total = round2(t.total + s.total); t.cash = round2(t.cash + s.cash); t.card = round2(t.card + s.card);
    const sign = s.kind === 'storno' ? -1 : 1;
    const op = s.by || '—';
    t.byOp[op] = t.byOp[op] || { count: 0, total: 0 }; t.byOp[op].total = round2(t.byOp[op].total + s.total); if (s.kind === 'sale') t.byOp[op].count++;
    for (const it of s.items) {
      const k = `${it.kind}:${it.ref}`;
      t.byItem[k] = t.byItem[k] || { kind: it.kind, name: it.name, qty: 0, sum: 0 };
      t.byItem[k].qty = round2(t.byItem[k].qty + sign * it.qty); t.byItem[k].sum = round2(t.byItem[k].sum + sign * it.qty * it.price);
      t.byKind[it.kind] = round2((t.byKind[it.kind] || 0) + sign * it.qty * it.price);
      t.discount = round2(t.discount + sign * it.qty * Math.max(0, (it.list || 0) - it.price));
    }
  }
  t.cashIn = round2(cashMoves.filter((m) => m.amount > 0).reduce((a, m) => a + m.amount, 0));
  t.cashOut = round2(-cashMoves.filter((m) => m.amount < 0).reduce((a, m) => a + m.amount, 0));
  t.byItem = Object.values(t.byItem).filter((x) => x.qty || x.sum).sort((a, b) => b.sum - a.sum);
  t.byOp = Object.entries(t.byOp).map(([name, v]) => ({ name, ...v })).sort((a, b) => b.total - a.total);
  return t;
}

async function shiftReport(env, studio, shift) {
  const db = env.STUDIO_DB;
  const sales = ((await db.prepare('SELECT * FROM pos_sales WHERE studio_id = ? AND shift_id = ? ORDER BY at').bind(studio.id, shift.id).all()).results || []).map(saleOut);
  const moves = (await db.prepare('SELECT amount, note, by_name, at FROM pos_cash WHERE studio_id = ? AND shift_id = ? ORDER BY at').bind(studio.id, shift.id).all()).results || [];
  const t = sums(sales, moves);
  return { shift: shiftOut(shift), ...t, moves, expectedCash: round2((shift.open_cash || 0) + t.cash + t.cashIn - t.cashOut) };
}

/**
 * GET admin/pos/report?from=ms&to=ms (a day, a week, a month…) | ?shift=id — the sums, the sales (each with its payment,
 * client and operator), the shifts of the period, the goods low in stock
 */
export async function posReport(env, studio, url) {
  const db = env.STUDIO_DB;
  const shiftId = url.searchParams.get('shift');
  if (shiftId) {
    const sh = await db.prepare('SELECT * FROM pos_shifts WHERE id = ? AND studio_id = ?').bind(shiftId, studio.id).first();
    if (!sh) return { error: 'not_found', status: 404 };
    return shiftReport(env, studio, sh);
  }
  const from = Number(url.searchParams.get('from')) || 0, to = Number(url.searchParams.get('to')) || Date.now();
  if (!from || to <= from || to - from > 400 * 864e5) return { error: 'period', status: 400 };
  const sales = ((await db.prepare('SELECT * FROM pos_sales WHERE studio_id = ? AND at >= ? AND at < ? ORDER BY at DESC LIMIT 5000').bind(studio.id, from, to).all()).results || []).map(saleOut);
  const moves = (await db.prepare('SELECT amount, note, by_name, at FROM pos_cash WHERE studio_id = ? AND at >= ? AND at < ? ORDER BY at').bind(studio.id, from, to).all()).results || [];
  const shifts = ((await db.prepare('SELECT * FROM pos_shifts WHERE studio_id = ? AND opened_at < ? AND (closed_at IS NULL OR closed_at >= ?) ORDER BY opened_at DESC LIMIT 100').bind(studio.id, to, from).all()).results || []).map(shiftOut);
  const low = ((await db.prepare("SELECT * FROM pos_products WHERE studio_id = ? AND kind = 'good' AND active = 1 AND stock <= min_stock ORDER BY stock").bind(studio.id).all()).results || []).map(productOut);
  return { from, to, ...sums(sales, moves), sales: sales.slice(0, 500), moves, shifts, low };
}

/** GET admin/pos/stock-log?product=id — a product's moves (deliveries, sales, stocktakes) */
export async function posStockLog(env, studio, url) {
  const rows = (await env.STUDIO_DB.prepare('SELECT delta, kind, note, by_name, at FROM pos_stock WHERE studio_id = ? AND product = ? ORDER BY at DESC, rowid DESC LIMIT 200')
    .bind(studio.id, String(url.searchParams.get('product') || '')).all()).results || [];
  return { moves: rows.map((r) => ({ delta: r.delta, kind: r.kind, note: r.note, by: r.by_name, at: r.at })) };
}
