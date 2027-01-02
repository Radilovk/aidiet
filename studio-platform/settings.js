import { SERVICE_TAGS } from './growth.js';
/**
 * A studio's settings (studios.settings JSON): what its admin page sets. Unknown keys are dropped and every value is
 * brought into range, so the rest of the platform can trust them.
 */

export const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export const DEFAULT_SETTINGS = {
  brand: { name: 'Студио', tagline: '', color: '#d32f2f', logo: 0 },   // logo: its version (0 = none)
  address: '',
  phone: '',
  mapUrl: '',
  texts: { hero: '', message: '', terms: '', about: '' },
  price: 0,
  currency: 'EUR',
  timezone: 'Europe/Sofia',
  slot: { minutes: 30, buffer: 0, step: 0 },   // step 0: minutes + buffer
  hours: { mon: [['08:00', '20:00']], tue: [['08:00', '20:00']], wed: [['08:00', '20:00']],
    thu: [['08:00', '20:00']], fri: [['08:00', '20:00']], sat: [], sun: [] },
  closed: [],                                   // 'YYYY-MM-DD' days off
  rules: { minNoticeMin: 120, daysAhead: 30, maxPerDay: 1, maxUpcoming: 8, freeCancelHours: 24, reminderHours: 4 },   // reminderHours: the phone's own reminder before the hour (0 = none)
  guarantee: 'card_or_code',                    // card | card_or_code | none (a card needs the studio's Stripe)
  google: { calendarId: '' },
  viber: false,                                 // Viber messages (only with a PC running viber-sender/); the app's own reminders need nothing
  listed: false,                                // shown in the app's list of studios (off: clients find the studio only with its code / link)
  notice: { id: 0, text: '', until: 0 },        // a message from the studio to its clients (shown in the app; id changes = a new one)
  acuity: false,                                // an XBODY studio while Acuity still runs: the hours taken there are taken here too
  acuityCalendar: '',                           // its Acuity calendar id ('' = XBODY Burgas, 4715375); stored also as acuity: { calendar, type }
  acuityType: '',                               // its Acuity appointment type id ('' = the calendar's own, see the worker)
  xems: '',                                     // the studio's XEMS code (Моят прогрес, Хранене, Профил за тренировките); '' = off
  menuName: '',                                 // what the studio calls it, e.g. Menu Lab ('' = Моето меню)
  menuAi: false,                                // the adviser and the photo of a meal (menu-ai.js; Google Gemini, the client's separate consent)
  menuTalk: false,                              // the client writes to the specialist / the owner (menu-talk.js)
  menuMove: false,                              // „Продължете в Nutriin“: the client's answers go to the app Nutriin (menu-move.js); on when it is in the stores
  noticeEmail: '',                              // the owner's e-mail: a client without a specialist waits; never sent to clients
  menuFee: '',                                  // 'YYYY-MM': from this month the specialists pay by active clients (menu-bill.js); never sent to clients
  menuFeeHow: '',                               // how they pay (account, reason): only the specialists see it
  menuWeek: '',                                 // 'auto': the next week's menu goes to the client at once after the weekly review ('' = a specialist sends it)
  menu: 'off',                                  // „Моето меню“ (menu.js): off | named (on only for the clients the admin chose) | on (next to the hours) | first (the app opens on it) | only (no hours until the admin opens them for a client — menu-access.js)
  scales: [],                                   // more XEMS codes whose scales the clients are weighed on (menu.js); never sent to clients
  xemsKey: '',                                  // the report code from the XEMS admin (admin → Отчет); never sent to clients
  links: [],                                    // up to 3 pages under „Информация“ at the foot of the page (e.g. Чести въпроси, Ефекти): { title, url }
  social: { web: '', facebook: '', instagram: '', viber: '', whatsapp: '', telegram: '' }, // the icons under the studio's name ('' = none)
  banners: [],                                  // up to 3 pictures at the top of the page (2:1), they slide: { id, v, link } — link '' | 'svc:<id>' | 'offers'
  // — per studio, all OFF by default (the studios before them work exactly as they did) —
  pinLogin: false,                              // the client signs in with phone + their own 4-digit PIN (no code by Viber / e-mail)
  guestBrowse: false,                           // the page opens without the first-open form: name and phone only when booking
  locked: false,                                // the app stays on this studio: no "Смени студио", no other studio's link moves it
  services: [],                                 // { id, name, minutes, price, calendar, about, text, effects, faq: [{ q, a }], photos: [v…], icon: v } chosen before the hour; [] = one kind (slot.minutes, price)
  // the studio's own calendars (e.g. Тренировки, Процедури): one person at a time in each, and an hour taken in one does
  // not take the others; each service lives in one. [] or one = the one line of hours, as before. The first is the main.
  calendars: [],                                // { id, name, calendarId } (calendarId: its own Google Calendar, optional)
  // cards and packages the client buys before booking (in cash at the studio, or with a card as the guarantee):
  // { id, name, text, photo, items: [{ service, count }], extra, price, cashPrice, days, active }
  cards: [],
  activity: true,                               // the phone's activity for the trainer (activity.js; the client says yes in the app)
  nutrition: true,                              // "Хранене за целите" (ON for every studio; the studio may turn it off): goals, foods / the day / supplements (AI) + Nutriin
};

/** the studio's web page and social pages: https only, and Facebook / Instagram only on their own hosts */
function socialOf(v) {
  const o = v && typeof v === 'object' ? v : {};
  const url = (x, host) => {
    let u = String(x || '').trim();
    if (u && !/^https?:\/\//i.test(u)) u = 'https://' + u;
    u = u.replace(/^http:\/\//i, 'https://');
    try {
      const p = new URL(u);
      if (p.protocol !== 'https:' || (host && !host.test(p.hostname))) return '';
      return p.href.slice(0, 300);
    } catch (_) { return ''; }
  };
  const phone = (x) => { const d = String(x || '').replace(/[^\d+]/g, '').replace(/^00/, '+'); return /^\+?\d{8,15}$/.test(d) ? d : ''; };
  const tg = (x) => { const m = /^(?:https?:\/\/)?(?:t\.me\/|@)?([A-Za-z0-9_]{5,32})\/?$/.exec(String(x || '').trim()); return m ? m[1] : ''; };
  return { web: url(o.web), facebook: url(o.facebook, /(^|\.)(facebook\.com|fb\.com)$/i), instagram: url(o.instagram, /(^|\.)instagram\.com$/i),
    viber: phone(o.viber), whatsapp: phone(o.whatsapp), telegram: tg(o.telegram) };   // Viber / WhatsApp: the number; Telegram: the user name
}

/** a service's own page, drawn as its brochure (studio.html LOOK) */
export const SERVICE_LOOKS = ['xbody', 'deepwave', 'vrplay'];

/** the studio's services, checked: up to 12, unique ids, a length the schedule can hold, a calendar of the studio's */
function normalizeServices(list, slotMinutes, calendars = []) {
  const out = [];
  const seen = new Set();
  const cals = calendars.map((c) => c.id);
  for (const x of Array.isArray(list) ? list : []) {
    const name = str(x && x.name, 60);
    if (!name) continue;
    let id = /^[a-z0-9-]{1,24}$/.test(String(x.id || '')) ? String(x.id) : '';
    if (!id || seen.has(id)) { let i = out.length + 1; while (seen.has(`s${i}`)) i++; id = `s${i}`; }
    seen.add(id);
    const svc = { id, name, minutes: int(x.minutes, 10, 240, slotMinutes), price: money(x.price),
      // its own page in the app: a line under the name, the full text, the effects, questions and answers, up to 3 photos
      about: str(x.about, 160), text: str(x.text, 4000), effects: str(x.effects, 2000),
      faq: (Array.isArray(x.faq) ? x.faq : []).map((f) => ({ q: str(f && f.q, 160), a: str(f && f.a, 1200) })).filter((f) => f.q && f.a).slice(0, 10),
      photos: (Array.isArray(x.photos) ? x.photos : []).slice(0, 3).map((v) => int(v, 0, 1e9, 0)),
      icon: int(x.icon, 0, 1e9, 0),
      // what it is for (a fixed list, growth.js SERVICE_TAGS): groups, interests and offers match services by it
      tags: [...new Set((Array.isArray(x.tags) ? x.tags : []).map(String))].filter((t) => SERVICE_TAGS.includes(t)).slice(0, 6) };   // its own icon in the service picker (a square picture, image n=3); 0 = the first photo / a spark
    while (svc.photos.length && !svc.photos[svc.photos.length - 1]) svc.photos.pop();
    if (SERVICE_LOOKS.includes(String(x.look || ''))) svc.look = String(x.look);   // its brochure's page (studio.html LOOK); none = the plain page
    if (cals.length > 1) svc.calendar = cals.includes(String(x.calendar || '')) ? String(x.calendar) : cals[0];
    out.push(svc);
    if (out.length >= 12) break;
  }
  return out;
}

/** the studio's calendars: up to 6, unique ids; one alone is no split at all */
function normalizeCalendars(list) {
  const out = [];
  const seen = new Set();
  for (const x of Array.isArray(list) ? list : []) {
    const name = str(x && x.name, 40);
    if (!name) continue;
    let id = /^[a-z0-9-]{1,24}$/.test(String(x.id || '')) ? String(x.id) : '';
    if (!id || seen.has(id)) { let i = out.length + 1; while (seen.has(`c${i}`)) i++; id = `c${i}`; }
    seen.add(id);
    out.push({ id, name, calendarId: str(x.calendarId, 200) });
    if (out.length >= 6) break;
  }
  return out;
}

/** cards and packages: up to 20; each holds hours of the studio's services ('' = the one kind of hour, no services) */
function normalizeCards(list, services) {
  const out = [];
  const seen = new Set();
  const svcIds = services.map((x) => x.id);
  for (const x of Array.isArray(list) ? list : []) {
    const name = str(x && x.name, 60);
    if (!name) continue;
    let id = /^[a-z0-9-]{1,24}$/.test(String(x.id || '')) ? String(x.id) : '';
    if (!id || seen.has(id)) { let i = out.length + 1; while (seen.has(`k${i}`)) i++; id = `k${i}`; }
    const items = [];
    for (const it of Array.isArray(x.items) ? x.items : []) {
      const service = svcIds.length ? String((it && it.service) || '') : '';
      if (svcIds.length && !svcIds.includes(service)) continue;
      const count = int(it && it.count, 1, 200, 0);
      if (!count || items.some((y) => y.service === service)) continue;
      items.push({ service, count });
      if (items.length >= 6) break;
    }
    if (!items.length) continue;
    seen.add(id);
    const price = money(x.price);
    const cash = money(x.cashPrice);
    out.push({ id, name, text: str(x.text, 1200), photo: int(x.photo, 0, 1e9, 0), items, extra: str(x.extra, 160),
      price, cashPrice: cash && cash < price ? cash : 0, days: int(x.days, 0, 730, 0), active: x.active !== false });
    if (out.length >= 20) break;
  }
  return out;
}

const money = (v) => Math.max(0, Math.round(Number(v) * 100) / 100 || 0);
const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const digits = (v) => (/^\d{3,12}$/.test(String(v == null ? '' : v)) ? String(v) : '');
const int = (v, min, max, dflt) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt;
};
const hm = (v) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v)) ? String(v) : '');

/** settings as stored → the full, checked settings (missing parts from the defaults) */
export function normalizeSettings(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const d = DEFAULT_SETTINGS;
  const b = s.brand || {};
  const t = s.texts || {};
  const sl = s.slot || {};
  const r = s.rules || {};
  const hours = {};
  for (const day of DAYS) {
    const list = Array.isArray(s.hours && s.hours[day]) ? s.hours[day] : (s.hours ? [] : d.hours[day]);
    hours[day] = list.map((p) => [hm(p && p[0]), hm(p && p[1])]).filter((p) => p[0] && p[1] && p[0] < p[1]).slice(0, 4);
  }
  const cals = normalizeCalendars(s.calendars);
  const services = normalizeServices(s.services, int(sl.minutes, 10, 240, d.slot.minutes), cals.length > 1 ? cals : []);
  let tz = str(s.timezone, 64) || d.timezone;
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); } catch (_) { tz = d.timezone; }
  return {
    brand: {
      name: str(b.name, 80) || d.brand.name,
      tagline: str(b.tagline, 160),
      color: /^#[0-9a-fA-F]{6}$/.test(String(b.color)) ? String(b.color) : d.brand.color,
      logo: int(b.logo, 0, 1e9, 0),
    },
    address: str(s.address, 200),
    phone: str(s.phone, 40),
    mapUrl: /^https:\/\//.test(String(s.mapUrl || '')) ? str(s.mapUrl, 500) : '',
    texts: { hero: str(t.hero, 600), message: str(t.message, 1200), terms: str(t.terms, 8000), about: str(t.about, 600) },
    price: Math.max(0, Math.round(Number(s.price) * 100) / 100 || 0),
    currency: /^[A-Z]{3}$/.test(String(s.currency)) ? String(s.currency) : d.currency,
    timezone: tz,
    slot: {
      minutes: int(sl.minutes, 10, 240, d.slot.minutes),
      buffer: int(sl.buffer, 0, 120, 0),
      step: int(sl.step, 0, 240, 0),
    },
    hours,
    closed: (Array.isArray(s.closed) ? s.closed : []).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(String(x))).slice(0, 400),
    rules: {
      minNoticeMin: int(r.minNoticeMin, 0, 7 * 1440, d.rules.minNoticeMin),
      daysAhead: int(r.daysAhead, 1, 365, d.rules.daysAhead),
      maxPerDay: int(r.maxPerDay, 1, 20, d.rules.maxPerDay),
      maxUpcoming: int(r.maxUpcoming, 1, 100, d.rules.maxUpcoming),
      freeCancelHours: int(r.freeCancelHours, 0, 168, d.rules.freeCancelHours),
      reminderHours: int(r.reminderHours, 0, 48, d.rules.reminderHours),
    },
    guarantee: ['card', 'card_or_code', 'none'].includes(s.guarantee) ? s.guarantee : d.guarantee,
    google: { calendarId: str(s.google && s.google.calendarId, 200) },
    viber: s.viber === true,
    listed: s.listed === true,
    // acuity: true (XBODY Burgas) or { calendar, type } (another XBODY studio of the same Acuity account)
    acuity: s.acuity === true || Boolean(s.acuity && typeof s.acuity === 'object' && /^\d{3,12}$/.test(String(s.acuity.calendar || ''))),
    acuityCalendar: digits(s.acuity && typeof s.acuity === 'object' ? s.acuity.calendar : s.acuityCalendar),
    acuityType: digits(s.acuity && typeof s.acuity === 'object' ? s.acuity.type : s.acuityType),
    xems: /^[a-z0-9][a-z0-9-]{3,23}$/.test(String(s.xems || '')) ? String(s.xems) : '',
    menu: ['on', 'first', 'only', 'named'].includes(s.menu) ? s.menu : 'off',
    menuName: str(s.menuName, 24),
    menuAi: s.menuAi === true,
    menuTalk: s.menuTalk === true,
    menuMove: s.menuMove === true,
    noticeEmail: /^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(str(s.noticeEmail, 120)) ? str(s.noticeEmail, 120) : '',
    menuFee: /^20\d\d-(0[1-9]|1[0-2])$/.test(String(s.menuFee || '')) ? String(s.menuFee) : '',
    menuFeeHow: str(s.menuFeeHow, 300),
    menuWeek: s.menuWeek === 'auto' ? 'auto' : '',
    scales: [...new Set((Array.isArray(s.scales) ? s.scales : []).map(String).filter((x) => /^[a-z0-9][a-z0-9-]{3,23}$/.test(x)))].slice(0, 6),
    xemsKey: /^[2-9A-HJ-NP-Z]{8}$/.test(String(s.xemsKey || '').trim().toUpperCase()) ? String(s.xemsKey).trim().toUpperCase() : '',
    links: (Array.isArray(s.links) ? s.links : []).map((l) => ({ title: str(l && l.title, 30), url: str(l && l.url, 500) }))
      .filter((l) => l.title && /^https:\/\//.test(l.url)).slice(0, 3),
    social: socialOf(s.social),
    banners: (Array.isArray(s.banners) ? s.banners : []).map((x, i) => ({
      id: /^[a-z0-9-]{1,24}$/.test(String(x && x.id || '')) ? String(x.id) : `b${i + 1}`,
      v: int(x && x.v, 0, 1e9, 0),
      link: /^(svc:[a-z0-9-]{1,24}|offers)$/.test(String(x && x.link || '')) ? String(x.link) : '',
    })).filter((x, i, a) => a.findIndex((y) => y.id === x.id) === i).slice(0, 3),
    pinLogin: s.pinLogin === true,
    guestBrowse: s.guestBrowse === true,
    locked: s.locked === true,
    nutrition: s.nutrition !== false,   // on unless the studio turned it off
    activity: s.activity !== false,     // "Активност за треньора" (Apple Health / Health Connect, the app only): on unless turned off
    calendars: cals.length > 1 ? cals : [],
    services,
    cards: normalizeCards(s.cards, services),
    notice: {
      id: int(s.notice && s.notice.id, 0, 4e9, 0),
      text: str(s.notice && s.notice.text, 300),
      until: int(s.notice && s.notice.until, 0, 4e12, 0),
    },
  };
}

/** what the client's app may see (no calendar id) */
export function publicSettings(st, version, hasStripe, now = Date.now()) {
  const { google, notice, xemsKey, scales, noticeEmail, menuFee, menuFeeHow, ...rest } = st;   // the report code stays with the admin
  const live = notice.text && (!notice.until || notice.until > now);   // an ended message is not sent
  if (st.menu === 'named') { rest.menu = 'off'; rest.menuNamed = true; }   // off for everybody until the server says otherwise for this client (POST mine → menuMine)
  rest.calendars = st.calendars.map(({ id, name }) => ({ id, name }));   // their Google ids stay with the studio
  rest.cards = st.cards.filter((c) => c.active);
  rest.banners = st.banners.filter((x) => x.v);   // only the ones with a picture
  return { ...rest, version, cardPay: Boolean(hasStripe), card: hasStripe && st.guarantee !== 'none', calendar: Boolean(google.calendarId), notice: live ? notice : null };
}
