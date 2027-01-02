/**
 * Личната страница на специалиста от „Моето меню“ (Nutriin) и кандидатстването.
 * Страницата е визитката пред групата му: снимка, представяне, галерия и бутонът, от който клиентът влиза в неговата група.
 * Адресът е <място>.xbody.online/<име> (slug — от името, не се сменя: стои по отпечатани QR кодове). Прави я сървърът —
 * без скриптове, всичко е екранирано. Специалистът я подрежда сам; името, званието (носи отговорност пред закона) и
 * скриването са на собственика. Кандидатът става специалист само с негово „Одобри“.
 */
import { trainerOf, trainerFor, adminTrainers, trainerLinks } from './trainers.js';

const reply = (data, status = 200) => ({ status, data });
const J = (s, d) => { try { return JSON.parse(s) || d; } catch (_) { return d; } };
const line = (v, max) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const text = (v, max) => String(v ?? '').replace(/[\u0000-\u0009\u000b-\u001f<>]/g, ' ').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MAIL = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[a-zа-я]{2,}$/i;

export const ROLES = { food: 'Специалист по хранене', nutri: 'Нутриционист', diet: 'Диетолог', doctor: 'Лекар', trainer: 'Треньор', physio: 'Кинезитерапевт', coach: 'Здравен консултант' };
/* what the specialist works with: habits and goals, never a disease — a promise to treat is not a menu's job */
export const FOCUS = { loss: 'Отслабване', gain: 'Мускулна маса', sport: 'Хранене и спорт', energy: 'Енергия и сън', habits: 'Трайни навици', veg: 'Вегетарианско и веган', after40: 'Хранене след 40', family: 'Хранене за семейството', busy: 'Бързи ястия' };
export const SHOTS = 8;   // 0 the portrait, 1 the cover, 2–7 the gallery
const OWN = new Set(['admin', 'api', 'apply', 'index', 'login', 'menu', 'nutriin', 'specialist', 'specialisti', 'studio', 'www']);

const ABC = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sht', ъ: 'a', ь: 'y', ю: 'yu', я: 'ya' };
export const slugOf = (name) => String(name || '').toLowerCase().replace(/[а-я]/g, (c) => ABC[c] || '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 36).replace(/-+$/, '');

const row = (env, sid, id) => env.STUDIO_DB.prepare('SELECT * FROM trainer_page WHERE studio_id = ? AND id = ?').bind(sid, id).first();
/** the page's row; made with its address the first time it is needed */
export async function pageRow(env, sid, t) {
  const r = await row(env, sid, t.id);
  if (r) return r;
  const base = slugOf(t.name), stem = base.length < 3 || OWN.has(base) ? `s-${base || t.id.slice(0, 4)}` : base;
  for (let n = 1; n < 50; n++) {
    await env.STUDIO_DB.prepare('INSERT OR IGNORE INTO trainer_page (studio_id, id, slug) VALUES (?, ?, ?)').bind(sid, t.id, n === 1 ? stem : `${stem}-${n}`).run();   // the address is unique in the place
    const made = await row(env, sid, t.id);
    if (made) return made;
  }
  throw new Error('slug');
}
const telOf = async (env, sid, id) => ((await env.STUDIO_DB.prepare('SELECT phone FROM trainer_info WHERE studio_id = ? AND id = ?').bind(sid, id).first()) || {}).phone || '';
const words = (d) => ({ role: ROLES[d.role] || ROLES.food, city: d.city || '', about: d.about || '', focus: (d.focus || []).map((k) => FOCUS[k]).filter(Boolean), creds: d.creds || [], insta: d.insta || '', pics: d.pics || {} });
/** what everybody may see (the page, the sign-up, the client's profile)
 *  @returns {Promise<any>} */
async function pageFor(env, studio, t) {
  const r = await row(env, studio.id, t.id), d = J(r && r.data, {});
  if (!r || r.hidden) return { id: t.id, n: t.name, p: t.place, role: words(d).role, pics: {} };
  return { id: t.id, n: t.name, p: t.place, slug: r.slug, ...words(d), ...(d.showTel ? { tel: await telOf(env, studio.id, t.id) } : {}) };
}
/** GET trainer?t= */
export async function publicCard(env, studio, id) {
  const t = trainerLinks(studio) && /^[0-9a-f]{10}$/.test(String(id || '')) ? await trainerOf(env, studio.id, id) : null;
  return t && t.active ? pageFor(env, studio, t) : null;
}

/** the editor: GET spec-page · POST spec-page { city, about, focus, creds, insta, phone, showTel, email } · POST spec-photo { n, dataUrl | '' } · POST spec-agree.
 *  The specialist — the own one; the owner — any (`t`), and only the owner: role, hidden. */
export async function editPage(env, studio, sub, method, b, t, owner, { bytesOf }) {
  const db = env.STUDIO_DB, sid = studio.id, r = await pageRow(env, sid, t), d = J(r.data, {});
  const out = async (x) => reply({ id: t.id, name: t.name, slug: x.slug, role: J(x.data, {}).role || 'food', hidden: Boolean(x.hidden), agreed: x.agreed_at > 0, email: x.email, phone: await telOf(env, sid, t.id), ...(({ city = '', about = '', focus = [], creds = [], insta = '', showTel = false, pics = {} }) => ({ city, about, focus, creds, insta, showTel, pics }))(J(x.data, {})), roles: ROLES, topics: FOCUS });
  if (sub === 'spec-page' && method === 'GET') return out(r);
  if (method !== 'POST') return reply({ error: 'not_found' }, 404);
  const put = async (set) => {
    const keys = Object.keys(set);
    await db.prepare(`UPDATE trainer_page SET ${keys.map((k) => k + ' = ?').join(', ')}, updated_at = ? WHERE studio_id = ? AND id = ?`).bind(...keys.map((k) => set[k]), Date.now(), sid, t.id).run();
    return out({ ...r, ...set });
  };
  if (sub === 'spec-agree') return owner ? reply({ error: 'staff' }, 403) : put({ agreed_at: r.agreed_at || Date.now() });
  if (sub === 'spec-photo') {
    const n = Number(b.n), pics = { ...(d.pics || {}) };
    if (!Number.isInteger(n) || n < 0 || n >= SHOTS) return reply({ error: 'photo' }, 400);
    const key = `studio:img:${sid}:spec:${t.id}:${n}`;
    if (b.dataUrl === '') { await env.page_content.delete(key); delete pics[n]; }
    else {
      const bytes = bytesOf(b.dataUrl);
      if (!bytes) return reply({ error: 'photo' }, 400);
      await env.page_content.put(key, bytes); pics[n] = Date.now() % 1e9;
    }
    return put({ data: JSON.stringify({ ...d, pics }) });
  }
  if (sub !== 'spec-page') return reply({ error: 'not_found' }, 404);
  const email = 'email' in b ? line(b.email, 120).toLowerCase() : r.email, insta = line(b.insta, 120).replace(/^@|^(https?:\/\/)?(www\.)?instagram\.com\//i, '').replace(/[/?#].*$/, '');
  if (email && !MAIL.test(email)) return reply({ error: 'email' }, 400);
  if (insta && !/^[\w.]{1,30}$/.test(insta)) return reply({ error: 'insta' }, 400);
  const tel = 'phone' in b ? line(b.phone, 20).replace(/[^\d+ ]/g, '') : null;
  if (tel && tel.replace(/\D/g, '').length < 9) return reply({ error: 'phone' }, 400);
  if (tel !== null) await db.prepare('INSERT INTO trainer_info (studio_id, id, phone) VALUES (?, ?, ?) ON CONFLICT (studio_id, id) DO UPDATE SET phone = excluded.phone').bind(sid, t.id, tel).run();
  const next = { ...d, city: line(b.city, 60), about: text(b.about, 800), focus: Object.keys(FOCUS).filter((k) => (Array.isArray(b.focus) ? b.focus : []).includes(k)).slice(0, 5),
    creds: (Array.isArray(b.creds) ? b.creds : []).map((x) => line(x, 110)).filter(Boolean).slice(0, 6), insta, showTel: b.showTel === true, ...(owner && ROLES[b.role] ? { role: b.role } : {}) };
  return put({ data: JSON.stringify(next), email, ...(owner && 'hidden' in b ? { hidden: b.hidden === true ? 1 : 0 } : {}) });
}

/* ── applying: a short form; kept only until the owner answers ── */
export async function apply(env, studio, b) {
  if (studio.settings.menu !== 'only') return reply({ error: 'not_found' }, 404);
  const name = line(b.name, 60), phone = line(b.phone, 20).replace(/[^\d+ ]/g, ''), email = line(b.email, 120).toLowerCase(), about = text(b.about, 800);
  if (name.length < 3) return reply({ error: 'name' }, 400);
  if (phone.replace(/\D/g, '').length < 9) return reply({ error: 'phone' }, 400);
  if (!MAIL.test(email)) return reply({ error: 'email' }, 400);
  if (!ROLES[b.role]) return reply({ error: 'role' }, 400);
  if (about.length < 10) return reply({ error: 'about' }, 400);
  if (b.agree !== true) return reply({ error: 'agree' }, 400);
  const db = env.STUDIO_DB, tail = phone.replace(/\D/g, '').slice(-9);
  const n = (await db.prepare('SELECT COUNT(*) AS n FROM trainer_apply WHERE studio_id = ? AND id != ?').bind(studio.id, tail).first()).n;
  if (n >= 200) return reply({ error: 'many' }, 429);
  await db.prepare(`INSERT INTO trainer_apply (studio_id, id, name, phone, email, role, about, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (studio_id, id) DO UPDATE SET name = excluded.name, phone = excluded.phone, email = excluded.email, role = excluded.role, about = excluded.about, at = excluded.at`)
    .bind(studio.id, tail, name, phone, email, b.role, about, Date.now()).run();   // the same phone again: one application, the newer
  return reply({ ok: true });
}
export const applicants = async (env, sid) => ((await env.STUDIO_DB.prepare('SELECT id, name, phone, email, role, about, at FROM trainer_apply WHERE studio_id = ? ORDER BY at').bind(sid).all()).results || []).map((x) => ({ ...x, role: ROLES[x.role] || '' }));
/** the owner: POST spec-apply { id, ok } — yes: the specialist with a code (shown once) and the page begun from the application */
export async function decide(env, studio, b) {
  const db = env.STUDIO_DB, sid = studio.id, a = await db.prepare('SELECT * FROM trainer_apply WHERE studio_id = ? AND id = ?').bind(sid, String(b.id || '')).first();
  if (!a) return reply({ error: 'not_found' }, 404);
  const gone = db.prepare('DELETE FROM trainer_apply WHERE studio_id = ? AND id = ?').bind(sid, a.id);
  if (b.ok !== true) { await gone.run(); return reply({ ok: true }); }
  const made = await adminTrainers(env, studio, 'trainer', 'POST', { name: a.name, phone: a.phone });
  if (made.status !== 200) return made;
  const t = { id: made.data.id, name: a.name };
  await pageRow(env, sid, t);
  await db.batch([db.prepare('UPDATE trainer_page SET data = ?, email = ?, agreed_at = ?, updated_at = ? WHERE studio_id = ? AND id = ?').bind(JSON.stringify({ role: a.role, about: a.about }), a.email, a.at, Date.now(), sid, t.id), gone]);
  return made;
}

/* ── „имате клиент за преглед“: by e-mail to who gave one, without a name or a word about health; at most one in 2 hours ── */
export async function tellSpecialist(env, studio, phone, send, what = '') {   // `what`: '' (answers to look at) | 'ask' (a question) | 'own' (a question to the owner)
  const r = what === 'own' ? null : await env.STUDIO_DB.prepare(`SELECT p.id, p.email FROM menu_group g JOIN trainers t ON t.studio_id = g.studio_id AND t.id = g.trainer AND t.active = 1
    JOIN trainer_page p ON p.studio_id = t.studio_id AND p.id = t.id WHERE g.studio_id = ? AND g.phone = ? AND p.email != ''`).bind(studio.id, phone).first();
  const to = r ? r.email : (what === 'own' || !(await trainerFor(env, studio.id, phone))) && studio.settings.noticeEmail;   // nobody leads this client: the owner
  if (!to) return false;
  const k = `studio:tell:${studio.id}:${r ? r.id : 'owner'}${what ? ':ask' : ''}`;
  if (env.page_content) { if (await env.page_content.get(k)) return false; await env.page_content.put(k, '1', { expirationTtl: 7200 }); }
  await send(to, r ? r.id : '');
  return true;
}

/* ── the page itself ── */
const I = {
  tel: '<path d="M5 4h4l1.500 5-2.200 1.500a11 11 0 0 0 5.200 5.200L15 13.500l5 1.500v4a1.500 1.500 0 0 1-1.500 1.500A15 15 0 0 1 3.500 5.500 1.500 1.500 0 0 1 5 4z"/>',
  insta: '<rect x="4" y="4" width="16" height="16" rx="5"/><circle cx="12" cy="12" r="3.600"/><path d="M16.700 7.300h.01"/>', pin: '<path d="M12 21s7-6.200 7-11.500A7 7 0 0 0 5 9.500C5 14.800 12 21 12 21z"/><circle cx="12" cy="9.500" r="2.400"/>',
  form: '<rect x="5" y="4" width="14" height="17" rx="3"/><path d="M9 9h6M9 13h6M9 17h3"/>', eye: '<path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z"/><circle cx="12" cy="12" r="3"/>', meal: '<path d="M7 3v8M4.500 3v5a2.500 2.500 0 0 0 5 0V3M7 11v10M17 3c-2 1-3 3.500-3 6.500V13h3M17 3v18"/>', ok: '<path d="m5 12.500 4.500 4.500L19 7.500"/>',
};
const ic = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${I[k]}</svg>`;
const initials = (n) => String(n).trim().split(/\s+/).slice(0, 2).map((x) => x[0]).join('').toUpperCase();

/** <host>/<slug> → the page (HTML), or null when nobody has this address */
export async function specialistPage(env, studio, slug, { host, site }) {
  if (!trainerLinks(studio) || OWN.has(slug)) return null;
  const r = await env.STUDIO_DB.prepare('SELECT p.id, p.hidden, t.name, t.place FROM trainer_page p JOIN trainers t ON t.studio_id = p.studio_id AND t.id = p.id AND t.active = 1 WHERE p.studio_id = ? AND p.slug = ?').bind(studio.id, slug).first();
  if (!r) return null;
  const x = await pageFor(env, studio, r), brand = studio.settings.menuName || studio.settings.brand.name, go = `/?t=${r.id}`, food = studio.settings.menu === 'only';
  const pic = (n, abs) => (x.pics[n] ? `${abs ? `https://${host}` : ''}/api/s/image?studio=${encodeURIComponent(studio.id)}&amp;kind=spec&amp;id=${r.id}&amp;n=${n}&amp;v=${x.pics[n]}` : '');
  const shots = [2, 3, 4, 5, 6, 7].filter((n) => x.pics[n]), nutriin = /^nutriin$/i.test(brand), full = Boolean(x.about && !r.hidden);
  const where = x.city || x.p, title = `${x.n} — ${x.role}`, d = (x.about || `Седмично меню по Вашите цели с ${x.n}.`).replace(/\s+/g, ' ').slice(0, 155), first = x.n.split(' ')[0];
  const html = `<!DOCTYPE html>
<html lang="bg"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title><meta name="description" content="${esc(d)}">${full ? '' : '<meta name="robots" content="noindex">'}
<meta property="og:type" content="profile"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(d)}"><meta property="og:url" content="https://${esc(host)}/${esc(slug)}">
<meta property="og:image" content="${pic(1, true) || pic(0, true) || `${site}/studio-app/landing/nutriin-menu-og.png`}"><meta name="twitter:card" content="${pic(1) || !pic(0) ? 'summary_large_image' : 'summary'}">
<link rel="canonical" href="https://${esc(host)}/${esc(slug)}"><link rel="icon" href="${site}/favicon.svg"><meta name="theme-color" content="#0A6B66">
<style>
:root{--bg:#f2f5f3;--card:#fff;--text:#14201b;--muted:#5d6b64;--line:#e3eae6;--brand:#13915F;--soft:#e7f4ed;color-scheme:light dark}
@media (prefers-color-scheme:dark){:root{--bg:#0e1311;--card:#18201d;--text:#eef4f1;--muted:#a0aea7;--line:#27322d;--brand:#35c487;--soft:#173026}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:17px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-text-size-adjust:100%}
main{max-width:640px;margin:0 auto;padding:0 16px calc(env(safe-area-inset-bottom) + 112px)}
.cv{aspect-ratio:2/1;margin:0 -16px;background:radial-gradient(80% 90% at 15% 0,#4DB848 0,transparent 60%),linear-gradient(135deg,#0A6B66,#13915F);background-size:cover;background-position:center}.cv img{display:block;width:100%;height:100%;object-fit:cover}
.hd{display:grid;justify-items:center;margin-top:-64px;text-align:center}.av{display:grid;place-items:center;width:128px;height:128px;border-radius:50%;border:5px solid var(--bg);background:var(--soft);color:var(--brand);font-size:42px;font-weight:700;overflow:hidden}.av img{width:100%;height:100%;object-fit:cover}
h1{margin:12px 0 2px;font-size:29px;line-height:1.2;letter-spacing:-.02em;text-wrap:balance}.ro{margin:0;color:var(--brand);font-weight:600}.wh{display:inline-flex;align-items:center;gap:5px;margin:4px 0 0;color:var(--muted);font-size:15px}
svg{flex:none;width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.800;stroke-linecap:round;stroke-linejoin:round}.wh svg{width:17px;height:17px}
.ct{display:flex;gap:10px;margin-top:16px}.ct a{display:inline-flex;align-items:center;gap:8px;min-height:46px;padding:0 17px;border-radius:999px;background:var(--card);color:var(--text);font-size:15px;font-weight:600;text-decoration:none}.ct svg{color:var(--brand)}
.ch{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin:20px 0 0;padding:0;list-style:none}.ch li{padding:7px 14px;border-radius:999px;background:var(--soft);color:var(--brand);font-size:15px;font-weight:600}
section{margin-top:16px;padding:20px;border-radius:24px;background:var(--card)}h2{margin:0 0 10px;font-size:19px;letter-spacing:-.01em}section p{margin:0;white-space:pre-line;overflow-wrap:anywhere}
.cr{display:grid;gap:11px;margin:0;padding:0;list-style:none}.cr li{display:flex;gap:11px}.cr svg{margin-top:2px;color:var(--brand)}
.ga{display:grid;grid-template-columns:repeat(2,1fr);gap:10px;margin-top:16px}.ga img{display:block;width:100%;aspect-ratio:1;object-fit:cover;border-radius:22px}.ga img:first-child:nth-last-child(odd){grid-column:1/-1;aspect-ratio:16/10}
.st{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:0;padding:0;list-style:none;text-align:center}.st li{display:grid;justify-items:center;align-content:start;gap:3px;font-size:14px;line-height:1.3;color:var(--muted)}.st span{display:grid;place-items:center;width:52px;height:52px;margin-bottom:5px;border-radius:50%;background:var(--soft);color:var(--brand)}.st b{font-size:15px;color:var(--text)}
.go{position:fixed;z-index:2;left:0;right:0;bottom:0;padding:12px 16px calc(env(safe-area-inset-bottom) + 14px);background:linear-gradient(transparent,var(--bg) 34%)}.go a{display:block;max-width:608px;margin:0 auto;padding:17px;border-radius:18px;background:linear-gradient(135deg,#0A6B66,#13915F);color:#fff;font-size:18px;font-weight:700;text-align:center;text-decoration:none;box-shadow:0 10px 26px rgba(10,107,102,.3)}
footer{display:grid;justify-items:center;gap:8px;margin-top:30px;color:var(--muted);font-size:14px;text-align:center}footer img{height:26px}footer a{color:inherit}.dk{display:none}@media (prefers-color-scheme:dark){.dk{display:inline}.lt{display:none}}
</style></head><body><main>
<div class="cv">${pic(1) ? `<img src="${pic(1)}" alt="">` : ''}</div>
<header class="hd"><div class="av">${pic(0) ? `<img src="${pic(0)}" alt="${esc(x.n)}">` : esc(initials(x.n))}</div><h1>${esc(x.n)}</h1><p class="ro">${esc(x.role)}</p>${where ? `<p class="wh">${ic('pin')}${esc(where)}</p>` : ''}
${x.tel || x.insta ? `<div class="ct">${x.tel ? `<a href="tel:${esc(x.tel.replace(/[^\d+]/g, ''))}">${ic('tel')}Обадете се</a>` : ''}${x.insta ? `<a href="https://www.instagram.com/${esc(x.insta)}/" rel="noopener nofollow">${ic('insta')}Instagram</a>` : ''}</div>` : ''}
${(x.focus || []).length ? `<ul class="ch">${x.focus.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}</header>
${x.about ? `<section><h2>За мен</h2><p>${esc(x.about)}</p></section>` : ''}
${(x.creds || []).length ? `<section><h2>Образование и опит</h2><ul class="cr">${x.creds.map((c) => `<li>${ic('ok')}<span>${esc(c)}</span></li>`).join('')}</ul></section>` : ''}
${shots.length ? `<div class="ga">${shots.map((n) => `<img src="${pic(n)}" alt="" loading="lazy">`).join('')}</div>` : ''}
<section><h2>Вашето меню</h2><ol class="st"><li><span>${ic('form')}</span><b>Въпросник</b>няколко минути</li><li><span>${ic('eye')}</span><b>Преглед</b>от ${esc(first)}</li><li><span>${ic('meal')}</span><b>Меню</b>ново всяка седмица</li></ol></section>
<footer>${nutriin ? `<img class="lt" src="${site}/brand/nutriin-wordmark.svg" alt="Nutriin"><img class="dk" src="${site}/brand/nutriin-wordmark-dark.svg" alt="Nutriin">` : `<b>${esc(brand)}</b>`}<span>Примерно меню, не лечение.</span><span><a href="${site}/${food ? 'menu-lab-privacy' : 'studio-privacy'}.html">Поверителност</a></span></footer>
</main><div class="go"><a href="${go}">Създайте своето меню</a></div></body></html>`;
  return { html };
}
