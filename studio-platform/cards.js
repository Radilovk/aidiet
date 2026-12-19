/**
 * Cards and packages of a studio (settings.cards), the way studios sell them at the desk:
 *
 *   the studio's card  — "8 EMS тренировки", or a package "8 тренировки + 4 лимфодренажа + подарък козметика": its hours
 *                        by service, a price, a lower price in cash, N days of validity, a text and a photo;
 *   the client's card  — client_cards: bought in the app before booking (or sold by the studio at the desk), named,
 *                        kept as it was sold. The client pays in cash at the studio, or leaves a card as the guarantee
 *                        (Stripe keeps the card; nothing is taken until the studio charges it in its admin page —
 *                        no fee until then). The studio activates it when it is paid; the days count from then.
 *   its use            — card_uses: an hour booked on it. The booking takes the card's hours FIRST (the one the client
 *                        chose, else the one that ends soonest); an hour beyond them is booked at the single price
 *                        (the app warns before). A cancel in time gives the hour back; a no-show or a late cancel
 *                        keeps it used. A requested card (not paid yet) already holds hours: the studio sees it.
 *
 * The App Store: services used in person at the studio, paid at the studio — no in-app purchase (3.1.3(e)).
 */

const svcName = (st, id) => (st.services.find((x) => x.id === id) || {}).name || 'Час';
const round2 = (n) => Math.round(n * 100) / 100;

/** the studio's card as sold now: a snapshot (a later change of the studio's card does not change a sold one) */
function snapshot(st, card) {
  return {
    title: card.name,
    items: card.items.map((it) => ({ service: it.service, name: svcName(st, it.service), count: it.count })),
    extra: card.extra, price: card.price, cash_price: card.cashPrice, days: card.days,
  };
}

/** a client card row → what the app and the admin page show, with the hours left (now) */
function view(row, uses, now) {
  const items = JSON.parse(row.items || '[]').map((it) => {
    const mine = uses.filter((u) => u.card === row.id && u.service === it.service);
    const done = mine.filter((u) => (u.status === 'booked' && u.start_ms <= now) || u.status === 'noshow' || (u.status === 'canceled' && u.late_cancel)).length;
    const ahead = mine.filter((u) => u.status === 'booked' && u.start_ms > now).length;
    return { service: it.service, name: it.name, count: it.count, used: done, booked: ahead, left: Math.max(0, it.count - done - ahead) };
  });
  const expired = row.status === 'active' && row.valid_to && row.valid_to < now;
  const left = items.reduce((a, x) => a + x.left, 0);
  return {
    id: row.id, cardId: row.card_id, title: row.title, items, extra: row.extra, status: expired ? 'expired' : row.status,
    pay: row.pay, price: row.price, cashPrice: row.cash_price, days: row.days, validTo: row.valid_to || null,
    paid: row.paid, paidHow: row.paid_how, refunded: row.refunded, charged: Boolean(row.payment),
    card: row.card_last4 ? { brand: row.card_brand, last4: row.card_last4 } : null,
    left, done: left === 0 && items.every((x) => x.booked === 0), createdAt: row.created_at, activatedAt: row.activated_at || null,
  };
}

async function usesOf(env, ids) {
  const out = [];
  for (let i = 0; i < ids.length; i += 80) {
    const part = ids.slice(i, i + 80);
    const r = await env.STUDIO_DB.prepare(
      `SELECT u.card, u.service, b.status, b.late_cancel, b.start_ms FROM card_uses u JOIN bookings b ON b.id = u.booking_id
       WHERE u.card IN (${part.map(() => '?').join(',')})`,
    ).bind(...part).all();
    out.push(...(r.results || []));
  }
  return out;
}

/** the client's cards (canceled ones left out), with what is left on each */
export async function cardsOf(env, studio, phone, now = Date.now()) {
  const rows = (await env.STUDIO_DB.prepare(
    "SELECT * FROM client_cards WHERE studio_id = ? AND phone = ? AND status <> 'canceled' ORDER BY created_at DESC LIMIT 30",
  ).bind(studio.id, phone).all()).results || [];
  const uses = await usesOf(env, rows.map((r) => r.id));
  return rows.map((r) => view(r, uses, now));
}

/**
 * which card pays each of these hours (sorted as given): a card id, or null (the single price). prefer: a card id the
 * client chose; 'none' = no card this time. A card counts only while it holds hours of this service and is valid then.
 */
export async function pickCards(env, studio, phone, service, starts, prefer) {
  if (prefer === 'none') return starts.map(() => null);
  const list = (await cardsOf(env, studio, phone)).filter((c) => c.status === 'requested' || c.status === 'active');
  const left = new Map(list.map((c) => [c.id, (c.items.find((x) => x.service === service) || { left: 0 }).left]));
  const order = list.filter((c) => left.get(c.id) > 0)
    .sort((a, b) => (a.id === prefer ? -1 : b.id === prefer ? 1 : (a.validTo || 9e15) - (b.validTo || 9e15) || a.createdAt - b.createdAt));
  return starts.map((ms) => {
    const c = order.find((x) => left.get(x.id) > 0 && (!x.validTo || ms < x.validTo));
    if (!c) return null;
    left.set(c.id, left.get(c.id) - 1);
    return c.id;
  });
}

export async function useCard(env, studio, bookingId, cardId, service) {
  await env.STUDIO_DB.prepare('INSERT OR REPLACE INTO card_uses (booking_id, studio_id, card, service) VALUES (?, ?, ?, ?)')
    .bind(bookingId, studio.id, cardId, service).run();
}
/** a cancel in time: the hour goes back to the card */
export async function releaseCard(env, bookingId) {
  await env.STUDIO_DB.prepare('DELETE FROM card_uses WHERE booking_id = ?').bind(bookingId).run();
}
/** booking id → the card it was booked on */
export async function cardOfBookings(env, ids) {
  const out = {};
  for (let i = 0; i < ids.length; i += 80) {
    const part = ids.slice(i, i + 80);
    const r = await env.STUDIO_DB.prepare(
      `SELECT u.booking_id, u.card, c.title FROM card_uses u JOIN client_cards c ON c.id = u.card WHERE u.booking_id IN (${part.map(() => '?').join(',')})`,
    ).bind(...part).all();
    for (const x of r.results || []) out[x.booking_id] = { card: x.card, title: x.title };
  }
  return out;
}

/* ── the client ── */

/** "no card for this service, thank you" — asked once per service (the app does not ask again) */
export async function cardSkips(env, studio, phone) {
  if (!env.page_content) return [];
  return JSON.parse((await env.page_content.get(`studio:noask:${studio.id}:${phone}`).catch(() => null)) || '[]');
}
export async function cardSkip(env, studio, phone, service) {
  if (!env.page_content) return;
  const list = await cardSkips(env, studio, phone);
  if (!list.includes(service)) list.push(String(service).slice(0, 24));
  await env.page_content.put(`studio:noask:${studio.id}:${phone}`, JSON.stringify(list.slice(-24)));
}

/**
 * POST /api/s/card-request { phone, token, card, pay: cash | card, setupIntent? | useSaved? } — the client asks for a card.
 * pay = card: the card is the guarantee (a SetupIntent of card-guarantee, or the client's saved card). deps: stripe, newId
 */
export async function clientCardRequest(env, studio, client, b, deps) {
  const st = studio.settings;
  const card = st.cards.find((c) => c.id === String(b.card || '') && c.active);
  if (!card) return { error: 'card', status: 404 };
  const open = await env.STUDIO_DB.prepare("SELECT COUNT(*) AS n FROM client_cards WHERE studio_id = ? AND phone = ? AND status = 'requested'")
    .bind(studio.id, client.phone).first();
  if (open && open.n >= 3) return { error: 'too_many', status: 409 };
  const pay = b.pay === 'card' ? 'card' : 'cash';
  let pm = null;
  if (pay === 'card') {
    if (!deps.hasStripe(studio)) return { error: 'no_stripe', status: 503 };
    if (b.useSaved && client.card_pm) pm = { pm: client.card_pm, last4: client.card_last4, brand: client.card_brand, customer: client.stripe_customer };
    else if (/^seti_\w+$/.test(String(b.setupIntent || ''))) {
      const si = await deps.stripe(env, studio, 'GET', `setup_intents/${b.setupIntent}`, { 'expand[]': 'payment_method' });
      const m = si.metadata || {};
      const p = si.payment_method;
      if (si.status === 'succeeded' && m.studio === studio.id && m.phone === client.phone && m.card === card.id && !m.used && p && p.card
        && Date.now() / 1000 - (si.created || 0) < 3600) pm = { pm: p.id, last4: p.card.last4, brand: p.card.brand, customer: si.customer, si: si.id };
    }
    if (!pm) return { error: 'card_required', status: 402 };
  }
  const id = deps.newId();
  const now = Date.now();
  const s = snapshot(st, card);
  await env.STUDIO_DB.prepare(
    `INSERT INTO client_cards (id, studio_id, phone, name, card_id, title, items, extra, price, cash_price, days, pay, status,
       card_pm, card_last4, card_brand, stripe_customer, created_at, changed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'requested', ?, ?, ?, ?, ?, ?)`,
  ).bind(id, studio.id, client.phone, client.name, card.id, s.title, JSON.stringify(s.items), s.extra, s.price, s.cash_price, s.days, pay,
    pm ? pm.pm : '', pm ? pm.last4 : '', pm ? pm.brand : '', pm ? pm.customer : '', now, now).run();
  if (pm && pm.si) {
    await env.STUDIO_DB.prepare('UPDATE clients SET stripe_customer = ?, card_pm = ?, card_brand = ?, card_last4 = ? WHERE studio_id = ? AND phone = ?')
      .bind(pm.customer, pm.pm, pm.brand, pm.last4, studio.id, client.phone).run();
    await deps.stripe(env, studio, 'POST', `setup_intents/${pm.si}`, { 'metadata[used]': '1' }).catch(() => {});
  }
  return { id, cards: await cardsOf(env, studio, client.phone) };
}

/** POST /api/s/card-guarantee { phone, token, card, newCard? } — the client's saved card, or a new SetupIntent for it */
export async function clientCardGuarantee(env, studio, client, b, deps) {
  if (!deps.hasStripe(studio)) return { error: 'no_stripe', status: 503 };
  const card = studio.settings.cards.find((c) => c.id === String(b.card || '') && c.active);
  if (!card) return { error: 'card', status: 404 };
  if (!b.newCard && client.card_pm) {
    try {
      const pm = await deps.stripe(env, studio, 'GET', `payment_methods/${client.card_pm}`, {});
      if (pm.customer === client.stripe_customer && deps.cardLive(pm.card)) return { saved: { brand: pm.card.brand, last4: pm.card.last4 } };
    } catch (e) { console.warn('[studio] saved card check failed:', e.message); }
  }
  let customer = client.stripe_customer;
  if (!customer) customer = (await deps.stripe(env, studio, 'POST', 'customers', { name: client.name, phone: client.phone, email: client.email || undefined, 'metadata[studio]': studio.id })).id;
  const si = await deps.stripe(env, studio, 'POST', 'setup_intents', {
    customer, usage: 'off_session', 'payment_method_types[]': 'card',
    description: `${studio.settings.brand.name} — гаранция за „${card.name}“`,
    'metadata[studio]': studio.id, 'metadata[phone]': client.phone, 'metadata[card]': card.id,
  });
  return { clientSecret: si.client_secret, publishableKey: studio.secrets.pk };
}

/** POST /api/s/card-cancel { phone, token, id } — the client takes back a request the studio has not activated */
export async function clientCardCancel(env, studio, client, b) {
  const r = await env.STUDIO_DB.prepare("UPDATE client_cards SET status = 'canceled', changed_at = ? WHERE id = ? AND studio_id = ? AND phone = ? AND status = 'requested'")
    .bind(Date.now(), String(b.id || ''), studio.id, client.phone).run();
  if (!r.meta || !r.meta.changes) return { error: 'not_found', status: 404 };
  await dropFutureUses(env, String(b.id));
  return { cards: await cardsOf(env, studio, client.phone) };
}

/** the hours ahead booked on a card that ends: they stay booked, at the single price */
async function dropFutureUses(env, cardId) {
  await env.STUDIO_DB.prepare(
    "DELETE FROM card_uses WHERE card = ? AND booking_id IN (SELECT id FROM bookings WHERE status = 'booked' AND start_ms > ?)",
  ).bind(cardId, Date.now()).run();
}

/* ── the studio (admin → Карти) ── */

/** GET admin/cards — requests first, then the cards in use; with the client's name and what is left */
export async function adminCards(env, studio) {
  const rows = (await env.STUDIO_DB.prepare(
    `SELECT * FROM client_cards WHERE studio_id = ? AND (status IN ('requested', 'active') OR changed_at > ?) ORDER BY
       CASE status WHEN 'requested' THEN 0 WHEN 'active' THEN 1 ELSE 2 END, created_at DESC LIMIT 500`,
  ).bind(studio.id, Date.now() - 60 * 864e5).all()).results || [];
  const uses = await usesOf(env, rows.map((r) => r.id));
  const now = Date.now();
  return rows.map((r) => ({ ...view(r, uses, now), phone: r.phone, name: r.name, rawStatus: r.status }));
}

async function cardRow(env, studio, id) {
  return env.STUDIO_DB.prepare('SELECT * FROM client_cards WHERE id = ? AND studio_id = ?').bind(String(id || ''), studio.id).first();
}
const activeFrom = (row, now) => (row.days ? now + row.days * 864e5 : null);

/**
 * POST admin/card { id, action, amount?, days?, cash? }:
 *   activate — paid in cash at the studio (amount: what was paid; the cash price by default)
 *   charge   — taken from the guarantee card (amount: the card price by default); activates a requested card
 *   refund   — back to the card (amount: all that was charged by default)
 *   extend   — the end moves by N days (a freeze, an illness)
 *   cancel   — the card ends; its hours ahead stay booked at the single price
 */
export async function adminCard(env, studio, b, deps) {
  const row = await cardRow(env, studio, b.id);
  if (!row) return { error: 'not_found', status: 404 };
  const now = Date.now();
  const db = env.STUDIO_DB;
  const cur = studio.settings.currency.toLowerCase();
  if (b.action === 'activate') {
    if (row.status !== 'requested') return { error: 'state', status: 409 };
    const paid = b.amount === undefined || b.amount === '' ? (row.cash_price || row.price) : round2(Math.max(0, Number(b.amount) || 0));
    await db.prepare("UPDATE client_cards SET status = 'active', paid = ?, paid_how = 'cash', activated_at = ?, valid_to = ?, changed_at = ? WHERE id = ?")
      .bind(paid, now, activeFrom(row, now), now, row.id).run();
  } else if (b.action === 'charge') {
    if (!(row.status === 'requested' || row.status === 'active') || row.payment) return { error: 'state', status: 409 };
    if (!row.card_pm || !row.stripe_customer) return { error: 'no_card', status: 409 };
    const amount = Math.round((b.amount === undefined || b.amount === '' ? row.price : Number(b.amount)) * 100);
    if (!(amount >= 50)) return { error: 'amount', status: 400 };
    let pi;
    try {
      pi = await deps.stripe(env, studio, 'POST', 'payment_intents', {
        amount, currency: cur, customer: row.stripe_customer, payment_method: row.card_pm, off_session: 'true', confirm: 'true',
        description: `${studio.settings.brand.name} — ${row.title}`, 'metadata[client_card]': row.id, 'metadata[studio]': studio.id,
      });
    } catch (e) {
      // the bank wants the client to confirm (3-D Secure), or the card is refused: nothing is taken, the card stays as it was
      return { error: /authentication_required/.test(e.message) ? 'auth' : 'declined', status: 402 };
    }
    if (pi.status !== 'succeeded') return { error: pi.status === 'requires_action' ? 'auth' : 'declined', status: 402 };
    await db.prepare(
      `UPDATE client_cards SET status = 'active', paid = ?, paid_how = 'card', payment = ?, activated_at = COALESCE(activated_at, ?),
         valid_to = CASE WHEN activated_at IS NULL THEN ? ELSE valid_to END, changed_at = ? WHERE id = ?`,
    ).bind(amount / 100, pi.id, now, activeFrom(row, now), now, row.id).run();
  } else if (b.action === 'refund') {
    if (!row.payment) return { error: 'state', status: 409 };
    const max = round2(row.paid - row.refunded);
    const amount = b.amount === undefined || b.amount === '' ? max : round2(Number(b.amount) || 0);
    if (!(amount > 0 && amount <= max)) return { error: 'amount', status: 400 };
    try {
      await deps.stripe(env, studio, 'POST', 'refunds', { payment_intent: row.payment, amount: Math.round(amount * 100), 'metadata[client_card]': row.id });
    } catch (e) { return { error: 'stripe', status: 502 }; }
    await db.prepare('UPDATE client_cards SET refunded = refunded + ?, changed_at = ? WHERE id = ?').bind(amount, now, row.id).run();
  } else if (b.action === 'extend') {
    const days = Math.round(Number(b.days));
    if (row.status !== 'active' || !row.valid_to || !(days >= 1 && days <= 365)) return { error: 'days', status: 400 };
    await db.prepare('UPDATE client_cards SET valid_to = ?, changed_at = ? WHERE id = ?').bind(Math.max(row.valid_to, now) + days * 864e5, now, row.id).run();
  } else if (b.action === 'cancel') {
    if (row.status === 'canceled') return { error: 'state', status: 409 };
    await db.prepare("UPDATE client_cards SET status = 'canceled', changed_at = ? WHERE id = ?").bind(now, row.id).run();
    await dropFutureUses(env, row.id);
  } else return { error: 'action', status: 400 };
  return { ok: true };
}

/** POST admin/card-sell { phone, name, card, amount? } — sold at the desk, paid in cash: active at once */
export async function adminCardSell(env, studio, b, deps) {
  const card = studio.settings.cards.find((c) => c.id === String(b.card || ''));
  const phone = deps.normPhone(b.phone);
  const name = String(b.name || '').trim().slice(0, 80);
  if (!card) return { error: 'card', status: 404 };
  if (!phone) return { error: 'who', status: 400 };
  const client = await env.STUDIO_DB.prepare('SELECT name FROM clients WHERE studio_id = ? AND phone = ?').bind(studio.id, phone).first();
  if (!client && !name) return { error: 'who', status: 400 };
  if (!client) await deps.upsertClient(env, studio.id, phone, { name });
  const s = snapshot(studio.settings, card);
  const id = deps.newId();
  const now = Date.now();
  const paid = b.amount === undefined || b.amount === '' ? (s.cash_price || s.price) : round2(Math.max(0, Number(b.amount) || 0));
  await env.STUDIO_DB.prepare(
    `INSERT INTO client_cards (id, studio_id, phone, name, card_id, title, items, extra, price, cash_price, days, pay, status,
       paid, paid_how, valid_to, created_at, activated_at, changed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'cash', 'active', ?, ?, ?, ?, ?, ?)`,
  ).bind(id, studio.id, phone, (client && client.name) || name, card.id, s.title, JSON.stringify(s.items), s.extra, s.price, s.cash_price, s.days,
    paid, b.how === 'card' ? 'card' : 'cash', s.days ? now + s.days * 864e5 : null, now, now, now).run();
  return { ok: true, id };
}

/** "delete my data": the client's cards keep the studio's record (what was sold, paid), without who it was */
export async function forgetCards(env, studio, phone, anon) {
  await env.STUDIO_DB.prepare("UPDATE client_cards SET phone = ?, name = '', card_pm = '', stripe_customer = '', status = CASE WHEN status = 'requested' THEN 'canceled' ELSE status END WHERE studio_id = ? AND phone = ?")
    .bind(anon, studio.id, phone).run();
  if (env.page_content) await env.page_content.delete(`studio:noask:${studio.id}:${phone}`).catch(() => {});
}
