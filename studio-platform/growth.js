/**
 * Растеж (admin only): who the studio's clients are now, and what to do today to bring them, bring them back and keep
 * them. Statistics only, no AI: one read of a year of bookings, cards and clients, worked out here, kept in KV until a
 * booking changes (studio:rev) or for an hour at most. Nothing is sent from here: the admin sends an offer to a group.
 *
 * Each client is measured against their own rhythm (the median gap between their visits), not one number for everybody:
 * a client who comes every 4 days is late after 10, one who comes every 3 weeks is not.
 */

const DAY = 86400000;

/** the tags a service may carry: what it is for, how hard it is. A fixed list, so groups and offers can match them. */
export const SERVICE_TAGS = ['отслабване', 'стягане', 'сила', 'гръб', 'релакс', 'енергия', 'кожа', 'хранене', 'възстановяване', 'леко', 'интензивно'];

export const SEGMENTS = {
  signed: 'Записани, без час',
  new: 'Нови',
  tried: 'Пробвали, не се върнали',
  active: 'Активни',
  loyal: 'Редовни',
  champion: 'Най-верни',
  slipping: 'Изостават',
  risk: 'В риск',
  lost: 'Загубени',
};

function median(xs) {
  if (!xs.length) return 0;
  const s = xs.slice().sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** one client's group, from their visits (past, not canceled) and whether they have an hour ahead */
export function segmentOf(c, now) {
  if (!c.visits) return c.next ? 'new' : 'signed';
  const since = (now - c.last) / DAY;
  if (since > 90 && !c.next) return 'lost';
  if (c.visits === 1) return c.next || since <= 21 ? 'new' : 'tried';
  const late = c.next ? 0 : since / c.rhythm;
  if (late > 3) return 'risk';
  if (late > 1.6) return 'slipping';
  if (c.visits >= 8 && c.recent >= 6) return 'champion';
  if (c.visits >= 4) return 'loyal';
  return 'active';
}

/**
 * The whole picture from plain rows (testable without a database):
 * bookings [{ phone, name, start_ms, status, service, price }], cards [{ phone, name, status, items, uses, valid_to, paid, activated_at }],
 * clients [{ phone, name, created_at }], services [{ id, name, tags }].
 */
export function growthStats({ bookings = [], cards = [], clients = [], services = [], now = Date.now() }) {
  const by = new Map();
  const get = (phone, name) => {
    let c = by.get(phone);
    if (!c) { c = { phone, name: name || '', visits: 0, noshow: 0, first: 0, last: 0, next: 0, recent: 0, spend: 0, times: [], svc: {} }; by.set(phone, c); }
    if (!c.name && name) c.name = name;
    return c;
  };
  for (const k of clients) get(k.phone, k.name);
  const svcName = new Map(services.map((s) => [s.id, s.name]));
  const svcStat = new Map(services.map((s) => [s.id, { id: s.id, name: s.name, tags: s.tags || [], clients: new Set(), visits30: 0, revenue30: 0, again: 0, tried: 0 }]));
  let visits30 = 0, visitsPrev = 0, revenue30 = 0, revenuePrev = 0, noshow30 = 0;
  for (const b of bookings) {
    if (b.status === 'canceled') continue;
    const c = get(b.phone, b.name);
    if (b.start_ms > now) { if (b.status === 'booked' && (!c.next || b.start_ms < c.next)) c.next = b.start_ms; continue; }
    if (b.status === 'noshow') { c.noshow++; if (now - b.start_ms < 30 * DAY) noshow30++; continue; }
    c.visits++; c.times.push(b.start_ms);
    c.spend += Number(b.price) || 0;
    if (!c.first || b.start_ms < c.first) c.first = b.start_ms;
    if (b.start_ms > c.last) c.last = b.start_ms;
    if (now - b.start_ms < 90 * DAY) c.recent++;
    const age = now - b.start_ms;
    if (age < 30 * DAY) { visits30++; revenue30 += Number(b.price) || 0; } else if (age < 60 * DAY) { visitsPrev++; revenuePrev += Number(b.price) || 0; }
    if (b.service) {
      c.svc[b.service] = (c.svc[b.service] || 0) + 1;
      const s = svcStat.get(b.service);
      if (s) { s.clients.add(b.phone); if (age < 30 * DAY) { s.visits30++; s.revenue30 += Number(b.price) || 0; } }
    }
  }
  for (const k of cards) {
    if (k.status === 'canceled') continue;
    const at = Number(k.activated_at) || 0;
    const paid = Number(k.paid) || 0;
    if (at && now - at < 30 * DAY) revenue30 += paid; else if (at && now - at < 60 * DAY) revenuePrev += paid;
  }
  // the cards that are about to end: one hour or less left, or ten days or less to their end date
  const cardEnd = [];
  for (const k of cards) {
    if (k.status !== 'active') continue;
    let total = 0;
    try { for (const it of JSON.parse(k.items || '[]')) total += Number(it.count) || 0; } catch (_) {}
    const left = total - (Number(k.uses) || 0);
    const days = k.valid_to ? Math.ceil((k.valid_to - now) / DAY) : 999;
    if (left <= 1 || days <= 10) cardEnd.push({ phone: k.phone, name: k.name || '', left, days: days === 999 ? null : days });
  }

  const groups = Object.fromEntries(Object.keys(SEGMENTS).map((k) => [k, []]));
  let firstCohort = 0, cameBack = 0;
  for (const c of by.values()) {
    c.times.sort((a, b) => a - b);
    const gaps = [];
    for (let i = 1; i < c.times.length; i++) { const g = (c.times[i] - c.times[i - 1]) / DAY; if (g >= 0.5) gaps.push(g); }
    c.rhythm = Math.max(3, Math.min(45, Math.round(median(gaps)) || 14));
    c.seg = segmentOf(c, now);
    // of those who came for the first time 2 weeks to 4 months ago, how many came a second time
    if (c.first && now - c.first >= 14 * DAY && now - c.first <= 120 * DAY) { firstCohort++; if (c.visits >= 2) cameBack++; }
    for (const [sid, n] of Object.entries(c.svc)) { const s = svcStat.get(sid); if (s) { s.tried++; if (n >= 2) s.again++; } }
    const since = c.last ? Math.floor((now - c.last) / DAY) : null;
    groups[c.seg].push({ phone: c.phone, name: c.name, visits: c.visits, since, rhythm: c.visits >= 2 ? c.rhythm : null, next: c.next || null, spend: Math.round(c.spend), fav: favOf(c.svc, svcName) });
  }
  const order = { signed: (a, b) => 0, new: (a, b) => (a.since ?? 0) - (b.since ?? 0) };
  for (const [k, list] of Object.entries(groups)) {
    list.sort(order[k] || ((a, b) => b.spend - a.spend || (a.since ?? 0) - (b.since ?? 0)));
  }
  const active = groups.new.length + groups.active.length + groups.loyal.length + groups.champion.length;

  // what to do today: groups with a clear next step, the most likely to pay off first (people × how often it works)
  const actions = [];
  const add = (id, list, weight, title, text, offer) => { if (list.length) actions.push({ id, count: list.length, score: list.length * weight, title, text, offer, phones: list.map((x) => x.phone).slice(0, 500) }); };
  add('cardEnd', cardEnd, 0.5, 'Картата им свършва', 'Остава им 1 посещение или до 10 дни. Сега е моментът за нова карта.', { kind: 'offer', title: 'Нова карта с отстъпка', text: 'Картата ви свършва. Ако вземете нова тази седмица, ви правим отстъпка.' });
  add('tried', groups.tried.filter((x) => x.since <= 60), 0.25, 'Върнете пробвалите', 'Идваха веднъж и не се върнаха. Покана за второ посещение с отстъпка.', { kind: 'offer', title: 'Второто посещение е с отстъпка', text: 'Радваме се, че ни пробвахте. Второто ви посещение е с отстъпка — запазете си час.' });
  add('slipping', groups.slipping, 0.35, 'Изостават от ритъма си', 'Закъсняват спрямо собствения си ритъм. Кратко напомняне стига.', { kind: 'news', title: 'Липсвате ни', text: 'Отдавна не сме се виждали. Имаме свободни часове тази седмица — запазете си.' });
  add('risk', groups.risk, 0.15, 'Върнете ги с подарък', 'Не са идвали отдавна спрямо ритъма си. Подаръкът връща повече от отстъпката.', { kind: 'gift', title: 'Подарък за вас', text: 'Приготвихме ви подарък при следващото посещение. Запазете си час.' });
  add('champion', groups.champion, 0.3, 'Благодарете на най-верните', 'Идват най-често. Благодарност или подарък ги задържа и ги кара да препоръчват.', { kind: 'gift', title: 'Благодарим ви', text: 'Благодарим, че сте с нас. При следващото посещение ви чака малък подарък.' });
  add('signed', groups.signed, 0.1, 'Записани, но без час', 'Имат профил, но не са запазили час. Покана за първо посещение.', { kind: 'offer', title: 'Първото посещение е с отстъпка', text: 'Направихте профил — първото ви посещение е с отстъпка. Изберете си час.' });
  actions.sort((a, b) => b.score - a.score);

  // interests: how many of the active clients took a service with each tag
  const tagCount = {};
  const svcTags = new Map(services.map((s) => [s.id, s.tags || []]));
  for (const c of by.values()) {
    if (!['new', 'active', 'loyal', 'champion'].includes(c.seg)) continue;
    const mine = new Set();
    for (const sid of Object.keys(c.svc)) for (const t of svcTags.get(sid) || []) mine.add(t);
    for (const t of mine) tagCount[t] = (tagCount[t] || 0) + 1;
  }

  return {
    at: now,
    pulse: {
      clients: by.size,
      active,
      back2: firstCohort ? Math.round((cameBack / firstCohort) * 100) : null,
      back2Of: firstCohort,
      visits30, visitsPrev,
      revenue30: Math.round(revenue30), revenuePrev: Math.round(revenuePrev),
      noshow30,
    },
    actions: actions.slice(0, 3),
    segments: Object.fromEntries(Object.entries(groups).map(([k, list]) => [k, { label: SEGMENTS[k], count: list.length, list: list.slice(0, 200) }])),
    cardEnd,
    services: [...svcStat.values()].map((s) => ({ id: s.id, name: s.name, tags: s.tags, clients: s.clients.size, visits30: s.visits30, revenue30: Math.round(s.revenue30), again: s.tried ? Math.round((s.again / s.tried) * 100) : null })),
    tags: tagCount,
  };
}

function favOf(svc, names) {
  let best = '', n = 0;
  for (const [k, v] of Object.entries(svc)) if (v > n) { best = k; n = v; }
  return best ? names.get(best) || '' : '';
}

/** admin/growth: read, work out, keep until a booking changes or an hour passes */
export async function adminGrowth(env, studio, now = Date.now()) {
  const id = studio.id;
  const rev = env.page_content ? (await env.page_content.get(`studio:rev:${id}`).catch(() => '')) || '0' : '0';
  const key = `studio:growth:${id}`;
  const stamp = `${rev}:${Math.floor(now / 3600000)}:${studio.version || 0}`;
  if (env.page_content) {
    let kept = null;
    try { kept = JSON.parse((await env.page_content.get(key)) || 'null'); } catch (_) {}
    if (kept && kept.stamp === stamp && kept.data) return kept.data;
  }
  const from = now - 365 * DAY;
  const db = env.STUDIO_DB;
  const [bk, cd, cl] = await Promise.all([
    db.prepare(`SELECT b.phone, b.name, b.start_ms, b.status, m.service, m.price FROM bookings b LEFT JOIN booking_meta m ON m.booking_id = b.id
      WHERE b.studio_id = ? AND b.start_ms >= ? ORDER BY b.start_ms LIMIT 60000`).bind(id, from).all(),
    db.prepare(`SELECT c.phone, c.name, c.status, c.items, c.valid_to, c.paid, c.activated_at, (SELECT COUNT(*) FROM card_uses u WHERE u.card = c.id) AS uses
      FROM client_cards c WHERE c.studio_id = ? AND (c.status = 'active' OR c.created_at >= ?) LIMIT 5000`).bind(id, from).all(),
    db.prepare('SELECT phone, name, created_at FROM clients WHERE studio_id = ? LIMIT 20000').bind(id).all(),
  ]);
  const data = growthStats({ bookings: bk.results || [], cards: cd.results || [], clients: cl.results || [], services: studio.settings.services || [], now });
  if (env.page_content) {
    try { await env.page_content.put(key, JSON.stringify({ stamp, data }), { expirationTtl: 7200 }); } catch (_) {}
  }
  return data;
}
