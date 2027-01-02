/* „Моето меню“ в XB-Studio (studio.html зарежда файла само при студио с настройка menu: on | first).
   Клиентът: въпросник → чака → меню по дни + пазаруване. Специалистът: Клиенти → Менюта.
   Менюто се пази на телефона; отметките, смените и списъкът за пазаруване са само там — без заявки.
   Сървърът: studio-platform/menu.js. Без заключени или скрити функции: каквото студиото е включило, го вижда всеки негов клиент. */
(function () {
  'use strict';
  const A = window.StudioApp;
  if (!A || window.StudioMenu) return;
  const { ic, esc } = A;
  const $ = (id) => document.getElementById(id);
  const key = (k) => `studio:${A.studio()}:menu:${k}`;
  const load = (k, d) => { try { const v = localStorage.getItem(key(k)); return v ? JSON.parse(v) : d; } catch (_) { return d; } };
  const save = (k, v) => { try { localStorage.setItem(key(k), JSON.stringify(v)); } catch (_) {} };
  const KEYS = ['state', 'swap', 'eaten', 'cart', 'draft', 'log', 'days', 'own', 'talk', 'feet', 'feeton', 'plus', 'free', 'sos', 'said'];
  const num = (v) => String(v).replace('.', ',');
  const thou = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, '\u00a0');
  const date = (ms) => new Date(ms).toLocaleDateString('bg-BG', { day: 'numeric', month: 'long' });

  /* ── the questions ── the same rules as MENU_APPLIES in studio-platform/menu.js */
  const APPLIES = {
    loss: { bmi: [18.5, 99] },
    muscle: { bmi: [0, 35] },
    pregnancy: { sex: 'F', age: [14, 52] },
    postpartum: { sex: 'F', age: [16, 52] },
    menopause: { sex: 'F', age: [38, 120] },
    pcos: { sex: 'F', age: [14, 52] },
    lactose: { diet: ['omni', 'vegetarian'] },
    eggs: { diet: ['omni', 'vegetarian'] },
    fish: { diet: ['omni'] },
  };
  function applies(id, a) {
    const r = APPLIES[id];
    if (!r) return true;
    const age = a.by ? new Date().getFullYear() - a.by : 0, bmi = a.h && a.w ? a.w / (a.h / 100) ** 2 : 0;
    if (r.sex && a.sex !== r.sex) return false;
    if (r.age && age && (age < r.age[0] || age > r.age[1])) return false;
    if (r.bmi && bmi && (bmi < r.bmi[0] || bmi > r.bmi[1])) return false;
    if (r.diet && !r.diet.includes(a.diet || 'omni')) return false;
    return true;
  }
  const GOAL = [['loss', 'Отслабване'], ['keep', 'Поддържане на теглото'], ['muscle', 'Мускулна маса'], ['health', 'По-здравословно хранене']];
  const MOVE = [['low', 'Предимно седя'], ['mid', 'Движа се през деня'], ['high', 'Физическа работа']];
  const SPORT = [['0', 'Не тренирам'], ['1', '1–2 пъти'], ['3', '3–4 пъти'], ['5', '5 и повече']];
  const MEALS = [['3', '3'], ['4', '4'], ['5', '5']];
  const places = (breakfast) => (breakfast === false ? MEALS.slice(0, 2) : MEALS);   // without breakfast: four at most, as on the server
  const DIET = [['omni', 'Ям всичко'], ['vegetarian', 'Вегетарианско'], ['vegan', 'Веганско']];
  const INTOL = [['lactose', 'Лактоза'], ['gluten', 'Глутен'], ['nuts', 'Ядки'], ['eggs', 'Яйца'], ['fish', 'Риба и морски дарове'], ['soy', 'Соя']];
  const COND = [['diabetes', 'Диабет или инсулинова резистентност'], ['bp', 'Високо кръвно налягане'], ['cholesterol', 'Висок холестерол'], ['thyroid', 'Заболяване на щитовидната жлеза'],
    ['reflux', 'Рефлукс'], ['ibs', 'Раздразнено черво'], ['celiac', 'Целиакия'], ['liver', 'Мастен черен дроб'], ['gout', 'Подагра'], ['anemia', 'Анемия'],
    ['pcos', 'Поликистозни яйчници'], ['menopause', 'Менопауза'], ['postpartum', 'Раждане през последната година'],
    ['pregnancy', 'Бременност или кърмене'], ['kidney', 'Бъбречно заболяване'], ['eating', 'Хранително разстройство']];
  /* the habits: the same answers as Nutriin's, in taps (studio-platform/menu-habits.js) */
  const SLEEP = [['4', 'Под 5 ч'], ['5', '5–6 ч'], ['6', '6–7 ч'], ['7', '7–8 ч'], ['8', 'Над 8 ч']], STRESS = [['1', 'Ниско'], ['2', 'Средно'], ['3', 'Високо']], WATER = [['0', 'Под 1 л'], ['1', '1–1,5 л'], ['2', '1,5–2 л'], ['3', 'Над 2 л']];
  const WANT = [['sweet', 'Сладко'], ['dough', 'Тестено'], ['burger', 'Бургер или дюнер'], ['salty', 'Чипс и солено']], TRIG = [['stress', 'При напрежение'], ['bored', 'От скука'], ['sad', 'При тъга'], ['party', 'На гости и празници']];
  const HAB = [['evening', 'Храня се предимно вечер'], ['irregular', 'Храня се нередовно'], ['run', 'Храня се набързо'], ['tv', 'Храня се пред екран'], ['out', 'Храня се навън или поръчвам'], ['over', 'Често преяждам'], ['starve', 'Гладувам след преяждане'], ['drinks', 'Пия сладки напитки'], ['alcohol', 'Пия алкохол няколко пъти седмично']];
  /* the tests: [code, name, unit, a usual value, the other unit of our laboratories] */
  const LABS = [['Кръвна захар', [['glucose', 'Глюкоза на гладно', 'mmol/L'], ['hba1c', 'HbA1c', '%']]], ['Холестерол', [['tchol', 'Общ', 'mmol/L'], ['ldl', 'LDL', 'mmol/L'], ['hdl', 'HDL', 'mmol/L'], ['tg', 'Триглицериди', 'mmol/L']]],
    ['Желязо и витамини', [['hgb', 'Хемоглобин', 'g/L'], ['ferritin', 'Феритин', 'µg/L'], ['vitd', 'Витамин D', 'nmol/L', 'ng/mL'], ['b12', 'Витамин B12', 'pmol/L', 'pg/mL']]], ['Органи', [['tsh', 'TSH', 'mIU/L'], ['alt', 'ALT (АЛАТ)', 'U/L'], ['ggt', 'GGT', 'U/L'], ['uric', 'Пикочна киселина', 'µmol/L'], ['egfr', 'eGFR', 'mL/min'], ['potassium', 'Калий', 'mmol/L']]]];
  const LAB_IN = { glucose: [2, 30], hba1c: [3, 18], ldl: [0.3, 12], hdl: [0.2, 5], tchol: [1, 20], tg: [0.2, 30], uric: [50, 1200], ferritin: [1, 2000], hgb: [40, 220], vitd: [5, 400], b12: [30, 1500], alt: [1, 1000], ggt: [1, 1000], tsh: [0.01, 100], egfr: [5, 150], potassium: [2, 8] };
  const name = (list, k) => (list.find((x) => x[0] === k) || ['', ''])[1];

  let st = load('state', null);      // { at, a, stop, menuAt, menu } — the server's last word
  let day = -1, busy = false, mounted = false;
  let pg = 'day';   // the page that is open: day | look (Анализ) | tips (Съвети) | me (Профил — only in the app for the menu alone)
  const food = () => Boolean(A.food && A.food());   // the client uses only the menu (studio.html: foodApp)
  const first = () => A.cfg().menu === 'first' || food();
  /* the week of this menu: when it began, whether it is time to look back at it */
  const weekIn = (m, at) => (m && m.week) || { n: 1, at };
  const DUE = 6.5 * 864e5;   // the same as WEEK_DUE on the server
  const due = () => Boolean(st && st.menu && !st.next && !st.stop.length && st.at <= st.menuAt && Date.now() - weekIn(st.menu, st.menuAt).at >= DUE);
  const title = () => (food() ? 'Моето меню' : esc(A.cfg().menuName || 'Моето меню'));   // the studio's own name for it
  const signed = () => Boolean(A.me().token && A.me().phone);
  const who = () => ({ phone: A.me().phone, token: A.me().token });
  const todayIx = () => (new Date(A.todayYmd() + 'T12:00:00Z').getUTCDay() + 6) % 7;   // Monday = 0
  const week = () => { const d = new Date(A.todayYmd() + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - todayIx()); return d.toISOString().slice(0, 10); };

  /* asked only when there is a reason: the hours' answer says a newer menu was sent; or the client waits for the first one */
  const waits = () => Boolean(st && st.a && !st.menu && !st.stop.length);
  const known = () => Math.max(st.menuAt || 0, st.known || 0);   // the newest menu the server has told about (one that was taken back included)
  async function refresh(force, age) {
    if (!signed() || busy || A.cfg().menu === 'off') return;
    if (!force && st && !(A.menuAt() > known()) && Date.now() - (st.got || 0) < (age || (waits() ? 20e3 : 6 * 3600e3))) return;
    busy = true;
    const ref = A.ref ? A.ref() : '';
    const r = await A.api('POST', 'menu', { ...who(), ...(ref ? { t: ref } : {}), v: st && st.menu ? st.menuAt : 0, lf: (st && st.life && st.life.v) || '', open: isOpen() && pg === 'day' }).catch(() => null);
    busy = false;
    if (!r || r.status !== 200) return;
    if (ref) { A.refDone(); const own = r.d.trainer && (r.d.trainers || [])[0]; if (own) A.toast(`Вашият специалист: ${own.n}`); }
    const was = st && st.who === A.me().phone ? st.life : null;
    const isNew = r.d.menuAt && (!st || st.menuAt !== r.d.menuAt);
    st = { who: A.me().phone, ...(r.d.ai !== undefined ? { ai: r.d.ai } : {}), at: r.d.at, a: r.d.a || null, stop: r.d.stop || [], menuAt: r.d.menuAt || 0, menu: r.d.same ? st.menu : r.d.menu || null, next: Boolean(r.d.next), trainers: r.d.trainers || [], trainer: r.d.trainer || '', got: Date.now(), known: A.menuAt(), saw: Boolean(r.d.menuAt && isOpen() && pg === 'day') };
    if (r.d.life || was) st.life = r.d.life || was;
    save('state', st);
    if (isNew) { save('swap', {}); save('cart', null); if (A.syncReminders) A.syncReminders(); }   // another menu: the old changes do not fit it
    draw();
  }

  /* ── the chosen dish of each meal (the client's own „Друго ястие“ stays on the phone) ── */
  const swaps = () => load('swap', {});
  /* what was eaten instead of the menu's dish today (from a photo): on this phone only */
  const own = () => { const o = load('own', {}); return o.day === A.todayYmd() ? o.l || {} : {}; };
  const planned = (d, i) => { const m = st.menu.days[d][i], k = swaps()[d + '.' + i]; return k >= 0 && m.alt[k] ? { ...m.alt[k], s: m.s } : m; };
  const mealAt = (d, i) => (d === todayIx() && own()[i] ? { ...own()[i], s: st.menu.days[d][i].s, alt: [], own: true } : planned(d, i));
  /* the free meal of the week (the menu says it is allowed): Sunday's lunch, or Saturday's if the client prefers */
  const freeIn = (d, i) => { const f = st.menu.free; if (!f) return false; const n = Number(f.split('.')[1]), sat = load('free', '') === 'sat' && st.menu.days[5].findIndex((m) => m.s === 'Обяд'); return sat >= 0 && sat !== false ? d === 5 && i === sat : d === 6 && i === n; };
  /* eaten besides the menu today: on this phone; the weekly review gets only the average of the calories */
  const plus = () => { const p = load('plus', {}); return p.day === A.todayYmd() ? p.l || [] : []; };
  const dayMeals = (d) => st.menu.days[d].map((_, i) => mealAt(d, i));
  const eatenOf = () => { const e = load('eaten', {}); return e.day === A.todayYmd() ? (e.l || []).filter((i) => i < st.menu.days[todayIx()].length) : []; };

  /* ── what every screen here is made of: the plate, the ring, the days, a meal ── */
  const Art = window.FoodArt;
  const grams = (l) => { const m = /^(.*?)\s+(\d+)g(.*)$/.exec(l); return m ? [m[1], Number(m[2]), m[3]] : [l, 0, '']; };
  const plate = (m, cls = '') => `<span class="mn-pl ${cls}">${Art.plate(m.d.map(grams))}</span>`;
  /* the menu weighs these ready to eat (rice 130 kcal in 100 g, not 360): said on the dish, and turned into what is bought */
  const READY = { 'Ориз': 0.36, 'Ориз (кафяв)': 0.31, 'Булгур': 0.25, 'Кус-кус': 0.3, 'Киноа': 0.33, 'Елда': 0.27, 'Паста': 0.35, 'Паста от леща': 0.44, 'Леща': 0.33, 'Нахут': 0.45, 'Бял боб': 0.38, 'Черен боб': 0.39,
    'Пилешки гърди': 1.35, 'Пилешко бутче': 1.35, 'Пуешко филе': 1.3, 'Говеждо (постно)': 1.35, 'Говеждо месо': 1.35, 'Свинско (постно)': 1.3 };
  const DAYS = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'нд'];
  const sum = (ms, f) => ms.reduce((x, m) => x + f(m), 0);
  const MAC = [['Белтъчини', 4], ['Въглехидрати', 4], ['Мазнини', 9]];
  const arc = (from, part, cls) => { const r0 = 42, c = 2 * Math.PI * r0; return part > 0.002 ? `<circle class="${cls}" cx="50" cy="50" r="${r0}" stroke-dasharray="${Math.max(0.1, c * part).toFixed(1)} ${c.toFixed(1)}" stroke-dashoffset="${(-c * from).toFixed(1)}"/>` : ''; };
  /* the day: eaten (a number) → how far it has come; null → what it is made of, in the colours of the three macros */
  function hero(ms, eaten, more = []) {
    const all = sum(ms, (m) => m.k), g = MAC.map((_, k) => sum(ms, (m) => m.m[k])), ate = eaten ? [...eaten.map((i) => ms[i]).filter(Boolean), ...more] : [], e = MAC.map(([, x], k) => g[k] * x), t = e[0] + e[1] + e[2] || 1;
    const got = sum(ate, (m) => m.k), full = eaten && eaten.length >= ms.length;
    const gap = 0.018;
    const rings = eaten ? arc(0, Math.min(1, got / (all || 1)), 'on') : e.map((x, k) => arc(e.slice(0, k).reduce((a, b) => a + b, 0) / t + gap / 2, x / t - gap, 'm' + k)).join('');
    return `<div class="mn-hero"><div class="mn-rw${full ? ' full' : ''}"><svg class="mn-ring" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="42"/>${rings}</svg>
      <div class="mn-rt">${full ? ic('check') : `<b>${thou(eaten ? got : all)}</b><small>${eaten ? `от ${thou(all)}` : 'kcal'}</small>`}</div></div>
      <div class="mn-bars">${MAC.map(([n], k) => `<div class="m${k}"><span>${n}</span><b>${Math.round(g[k])} г</b><i><em style="width:${Math.min(100, Math.round(eaten ? (100 * sum(ate, (m) => m.m[k])) / (g[k] || 1) : (100 * e[k]) / t))}%"></em></i></div>`).join('')}</div></div>`;
  }
  const strip = (on, attr, now, nums, train) => `<div class="mn-strip" role="group" aria-label="Ден">${DAYS.map((t, i) => `<button type="button" ${attr}="${i}" aria-pressed="${i === on}"${i === now ? ' class="now"' : ''}><small>${t}</small>${nums ? `<b>${nums[i]}</b>` : ''}${(train || []).includes(i) ? `<i class="tr" aria-label="${food() ? 'спорт' : 'тренировка'}">${BELL}</i>` : ''}</button>`).join('')}</div>`;
  const meal = (m, attr, o = {}) => `<div class="mn-meal${o.done ? ' done' : ''}${o.now ? ' now' : ''}"><button type="button" class="mn-open" ${attr}>${o.free ? `<span class="xf-ic xf-goals ml-fr">${ic('gift')}</span>` : plate(m)}
      <span class="mn-t"><small>${o.now ? '<em>Сега</em>' : ''}${esc(m.s)}${o.tag ? ' · ' + o.tag : ''}</small><b>${o.free ? 'Свободно хранене' : esc(m.n)}</b><small class="mn-meta">${o.free ? 'Ястие по Ваш избор' : `<i>${ic('fire')}${thou(m.k)}</i>${m.t ? `<i>${ic('clock')}${esc(m.t)} мин</i>` : ''}`}</small></span></button>${o.end || ''}</div>`;
  /* the app's own rows: a colour tile, a title, one line */
  const line = (go, tile, icon, title, sub, more = '') => `<button type="button" class="xfood mn-line" data-mn="${go}"><span class="xf-ic ${tile}">${ic(icon)}</span><span><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}${more}</span>${ic('chev')}</button>`;

  /* ── the client's page ── */
  const SLOT_H0 = { 'Закуска': 10.5, 'Обяд': 15, 'Следобедна закуска': 18, 'Вечеря': 22, 'Късна закуска': 24 };   // until when it is this meal's time
  /* the client's own hours of eating (Напомняния); nothing set → the usual ones */
  const MEAL_AT = { 'Закуска': '08:00', 'Обяд': '12:30', 'Следобедна закуска': '16:00', 'Вечеря': '19:00', 'Късна закуска': '21:00' };
  const mealHour = (s) => load('times', {})[s] || MEAL_AT[s] || '12:30';
  const hm = (t) => Number(t.slice(0, 2)) + Number(t.slice(3)) / 60;
  const until = (s) => { const t = load('times', {})[s]; return t ? hm(t) + 2.5 : SLOT_H0[s] || 24; };
  const hourNow = () => { const p = A.zonedParts ? A.zonedParts(Date.now(), A.tz()) : null; return p && p.hm ? Number(p.hm.slice(0, 2)) + Number(p.hm.slice(3)) / 60 : new Date().getHours() + new Date().getMinutes() / 60; };
  function nowMeal(ms, eaten) {
    const h = hourNow(), left = ms.map((m, i) => i).filter((i) => !eaten.includes(i));
    return left.find((i) => h <= until(ms[i].s)) ?? left[left.length - 1] ?? -1;
  }
  const myCoach = () => (st && st.trainer && (st.trainers || []).find((x) => x.id === st.trainer)) || null;
  /* who the client's specialist is: the same things as on the public page */
  const spHead = (x) => `<div class="sp-cv">${x.pics[1] ? `<img src="${shot(x.id, 1, x.pics[1])}" alt="">` : ''}</div><div class="sp-hd">${face(x.n, { id: x.id, v: x.pics[0] })}<h3>${esc(x.n)}</h3><p>${esc(x.role)}</p>${x.city ? `<small>${esc(x.city)}</small>` : ''}</div>`;
  async function openCoach() {
    const t = myCoach(); if (!t) return;
    const r = await A.api('GET', 'trainer?t=' + t.id).catch(() => null), x = r && r.status === 200 ? r.d : { id: t.id, n: t.n, role: '', pics: {} }, pics = [2, 3, 4, 5, 6, 7].filter((n) => x.pics[n]);
    A.sheet(`<div class="sp">${spHead(x)}${t.tel || x.insta ? `<div class="mn-nav">${t.tel ? `<a class="btn sec" href="tel:${esc(t.tel.replace(/[^\d+]/g, ''))}">${ic('phone')}Обадете се</a>` : ''}${x.insta ? `<a class="btn sec" href="https://www.instagram.com/${esc(x.insta)}/" target="_blank" rel="noopener">Instagram</a>` : ''}</div>` : ''}${talks() ? `<button type="button" class="btn" data-ask>${ic('chat')}Въпрос</button>` : ''}
      ${(x.focus || []).length ? `<div class="sp-ch">${x.focus.map((f) => `<span>${esc(f)}</span>`).join('')}</div>` : ''}${x.about ? `<p class="sp-tx">${esc(x.about)}</p>` : ''}
      ${(x.creds || []).length ? `<ul class="sp-cr">${x.creds.map((c) => `<li>${ic('check')}<span>${esc(c)}</span></li>`).join('')}</ul>` : ''}${pics.length ? `<div class="sp-ga">${pics.map((n) => `<img src="${shot(x.id, n, x.pics[n])}" alt="" loading="lazy">`).join('')}</div>` : ''}</div>`, (e) => { if (e.target.closest('[data-ask]')) openTalk(); });
  }
  /* today's steps (read from the phone again at most every 5 minutes, never sent) */
  let walkAt = 0;
  function stepsHtml() {
    if (!load('feeton', false) || !canFeet() || !A.health.today) return '';
    const w = load('walk', {}), n = w.d === A.todayYmd() ? w.n : 0;
    if (Date.now() - walkAt > 300e3) { walkAt = Date.now(); A.health.today().then((x) => { if (x > 0 && x !== n) { save('walk', { d: A.todayYmd(), n: x }); if (isOpen() && pg === 'day') draw(); } }).catch(() => {}); }
    if (!n) return '';
    const g = stepsGoal();
    return `<div class="card mn-card ml-wk"><span class="xf-ic xf-train">${ic('steps')}</span><span><b>${thou(n)}<small> от ${thou(g)} крачки</small></b>${bar([Math.min(n, g), g])}</span>${n >= g ? ic('check') : ''}</div>`;
  }
  function dayHtml() {
    const t = todayIx(), d = day < 0 ? t : day, ms = dayMeals(d), today = d === t, e = today ? eatenOf() : null, at = today ? nowMeal(ms, e) : -1;
    const mon = new Date(week() + 'T12:00:00Z'), nums = DAYS.map((_, i) => new Date(mon.getTime() + i * 864e5).getUTCDate());
    return `${strip(d, 'data-day', t, nums, st.menu.train)}<div class="card mn-card">${hero(ms, e, today ? plus() : [])}</div>${today ? stepsHtml() : ''}
      ${today && st.next ? `<div class="mn-note">${ic('plate')}<span>Менюто за следващата седмица се подготвя.</span></div>` : today && st.menu.rev && Date.now() - (st.menu.rev.at || weekIn(st.menu, st.menuAt).at) < 2 * 864e5 ? revHtml(st.menu.rev) : ''}
      ${today && st.at > st.menuAt ? `<div class="mn-note">${ic('plate')}<span>По новите Ви отговори се подготвя ново меню.</span></div>` : ''}
      ${today && st.menu.breakfast ? `<div class="mn-note">${ic('sun')}<span>Добавена е закуска, за да не са твърде големи другите порции.</span></div>` : ''}
      ${today && st.menu.note ? `<div class="mn-note">${ic('chat')}<span>${esc(st.menu.note)}</span></div>` : ''}
      ${today ? dailyHtml() || sosHtml() : ''}
      <div class="mn-list">${ms.map((m, i) => meal(m, `data-meal="${d}.${i}"`, { now: i === at, free: freeIn(d, i) && !m.own, done: today && e.includes(i),
        end: today ? `<button type="button" class="mn-ck" data-eat="${i}" aria-pressed="${e.includes(i)}" aria-label="Изядох го: ${esc(m.s)}"><i>${ic('check')}</i></button>` : `<span class="mn-go">${ic('chev')}</span>` })).join('')}</div>${today ? `${plus().map((x, i) => `<div class="mn-meal done ml-x"><span class="mn-open">${plate(x)}<span class="mn-t"><small>Допълнително</small><b>${esc(x.n)}</b><small class="mn-meta"><i>${ic('fire')}~${thou(x.k)}</i></small></span></span><button type="button" class="ibtn" data-px="${i}" aria-label="Изтрий: ${esc(x.n)}">${ic('x')}</button></div>`).join('')}<button type="button" class="ml-add" data-mn="else">${ic('pen')}Хапнах нещо друго</button>` : ''}${st.ai !== undefined ? `<div class="mn-two"><button type="button" data-mn="photo"><span class="xf-ic xf-goals">${ic('camera')}</span><b>Снимка на храна</b></button><button type="button" data-mn="chat"><span class="xf-ic mn-vio">${ic('chat')}</span><b>${talks() ? 'Въпрос' : 'Съветник'}</b></button></div>` : ''}`;
  }

  /* ── the day's questions, as in Nutriin: one at a time, a tap each; what the phone or the booked hours know is not asked ── */
  const days = () => load('days', {});
  const ASK = {
    s: ['moon', 'xf-body', 'Как спахте?', [[1, 'Добре'], [2, 'Средно'], [3, 'Зле']]],
    t: ['', 'xf-train', 'Тренирахте ли днес?', [[1, 'Да'], [0, 'Не']]],
    e: ['sun', 'xf-goals', 'Каква беше енергията Ви днес?', [[1, 'Добра'], [2, 'Средна'], [3, 'Ниска']]],
    w: ['drop', 'mn-blu', 'Пихте ли достатъчно вода?', [[1, 'Да'], [0, 'Не']]],
  };
  const SAID = { s3: 'След лош сън гладът е по-силен. Не пропускайте хранене днес.', w0: 'Утре започнете с чаша вода преди закуска.', e3: 'Записано. Ще се вземе предвид в седмичния преглед.' };
  const feet = () => { const f = load('feet', null); return f && load('feeton', false) ? f : null; };
  function askNow() {
    const d = days()[A.todayYmd()] || {}, h = hourNow(), f = feet(), ph = (f && (f.days || []).find((x) => x.d === A.todayYmd())) || {};
    if (h >= 5 && h < 14) return d.s === undefined && !ph.sleep ? 's' : '';
    if (h < 18) return '';
    const booked = A.mine().some((x) => x.status === 'booked' && x.time.slice(0, 10) === A.todayYmd());
    return ['t', 'e', 'w'].find((k) => d[k] === undefined && !(k === 't' && (booked || ph.work))) || '';
  }
  function dailyHtml() {
    const k = askNow(); if (!k) return '';
    const [i, tile, t, l] = k === 't' && food() ? ['steps', 'xf-train', 'Спортувахте ли днес?', ASK.t[3]] : ASK[k];
    return `<div class="mn-daily"><p><span class="xf-ic ${tile}">${i ? ic(i) : BELL}</span><b>${t}</b></p><div>${l.map(([v, x]) => `<button type="button" data-dq="${k}" data-v="${v}">${x}</button>`).join('')}</div></div>`;
  }
  function dailyTap(k, v) {
    const all = days(), d = A.todayYmd();
    all[d] = { ...all[d], [k]: Number(v) };
    save('days', Object.fromEntries(Object.entries(all).sort().slice(-28))); if (A.haptic) A.haptic(); draw();
    if (SAID[k + v]) A.toast(SAID[k + v], 3500);
  }
  /* ── the hard hour (studio-platform/menu-habits.js → hardHour): three short steps, once a day, never beside another question ── */
  function sosHtml() {
    const L = life(), x = L && L.sos, h = hourNow();
    if (!x || h < x.from || h >= x.to || load('sos', '') === A.todayYmd()) return '';
    const e = eatenOf(); if (dayMeals(todayIx()).some((m, i) => { const t = hm(mealHour(m.s)); return !e.includes(i) && t >= h - 1 && t <= h + 1.5; })) return '';   // a meal is on its way
    return `<div class="mn-daily ml-so"><p><span class="xf-ic mn-vio">${ic('heart')}</span><b>Яде ли Ви се нещо?</b><button type="button" class="ibtn" data-so aria-label="Скрий за днес">${ic('x')}</button></p><ol>${[['drop', 'Изпийте чаша вода.'], ['clock', 'Изчакайте 10 минути.'], ['apple', x.x]].map(([i, t]) => `<li>${ic(i)}<span>${esc(t)}</span></li>`).join('')}</ol></div>`;
  }

  /* ── „Хапнах нещо друго“: a picture, how much, instead of what — without AI. [name, kcal, protein, carbs, fat, not for, its picture] of a usual portion (USDA FoodData Central, rounded) ── */
  const ELSE = [['Плод', 80, 1, 20, 0], ['Кисело мляко', 120, 7, 9, 6, 'vegan lactose'], ['Ядки', 180, 6, 6, 16, 'nuts'], ['Сандвич', 350, 16, 40, 14, 'gluten', 'Хляб'], ['Баница', 420, 12, 40, 24, 'vegan gluten lactose eggs'], ['Бургер или дюнер', 600, 30, 50, 31, 'vegan vegetarian gluten', 'Бургер'],
    ['Пица, 2 парчета', 560, 24, 68, 20, 'vegan gluten lactose', 'Пица'], ['Пържени картофи', 350, 4, 44, 17], ['Чипс', 160, 2, 16, 10], ['Десерт', 350, 5, 46, 16], ['Шоколад', 160, 2, 18, 9, 'vegan lactose'], ['Сладолед', 210, 4, 24, 11, 'vegan lactose'], ['Сладка напитка', 140, 0, 35, 0, '', 'Сок'], ['Бира или вино', 150, 1, 10, 0, '', 'Вино'], ['Домашно ястие', 450, 22, 45, 20, '', 'Ориз']];
  const canEat = (x) => { const no = (x[5] || '').split(' '), a = st.a; return !no.includes(a.diet) && !a.intol.some((k) => no.includes(k)) && !(a.cond.includes('celiac') && no.includes('gluten')); };
  const HOW = [['0.5', 'Малко'], ['1', 'Обичайно'], ['1.5', 'Много']];
  function openElse() {
    A.sheet(`<h3>Какво хапнахте?</h3><div class="mn-tiles">${ELSE.map((x, i) => (canEat(x) ? `<button type="button" data-el="${i}">${Art.art(x[6] || x[0])}<b>${x[0]}</b></button>` : '')).join('')}</div>`, (e) => { const b = e.target.closest('[data-el]'); if (b) elseFor(ELSE[Number(b.dataset.el)]); });
  }
  function elseFor(x) {
    const list = st.menu.days[todayIx()]; let how = '1', at = -1;
    const show = () => A.sheet(`<div class="mn-dish">${plate({ d: [x[6] || x[0]] }, 'big')}<h3>${x[0]}</h3></div>${T('Колко?')}<div class="xchips">${HOW.map(([v, t]) => `<button type="button" class="xchip" data-hw="${v}" aria-pressed="${v === how}">${t}</button>`).join('')}</div>
      <p class="mn-q"></p><div class="xchips">${[[-1, 'Допълнително'], ...list.map((m, i) => [i, 'Вместо ' + m.s.toLowerCase()])].map(([v, t]) => `<button type="button" class="xchip" data-at="${v}" aria-pressed="${v === at}">${esc(t)}</button>`).join('')}</div><button class="btn" data-save>Запиши</button>`, (e) => {
      const h = e.target.closest('[data-hw]'), a = e.target.closest('[data-at]');
      if (h) how = h.dataset.hw; if (a) at = Number(a.dataset.at);
      if (h || a) { show(); document.querySelector('.sheet').classList.remove('swap'); return; }
      if (!e.target.closest('[data-save]')) return;
      const by = (v) => Math.round(v * Number(how)), m = { n: x[0], k: Math.round(by(x[1]) / 10) * 10, m: [by(x[2]), by(x[3]), by(x[4])], d: [x[6] || x[0]], quick: true };
      if (at < 0) { save('plus', { day: A.todayYmd(), l: [...plus(), m].slice(-8) }); setEaten(eatenOf()); } else { save('own', { day: A.todayYmd(), l: { ...own(), [at]: m } }); setEaten([...new Set([...eatenOf(), at])]); }
      if (A.haptic) A.haptic(); A.closeSheet(); draw(); A.toast('Записано');
    });
    show();
  }
  const daily = () => Object.entries(days()).map(([d, x]) => ({ d, ...x }));

  /* ── „Движение и сън“: the phone's own numbers for the menu, switched on separately from the ones for the trainer ── */
  const canFeet = () => Boolean(A.health && A.health.offered());
  async function readFeet(age) {
    if (!load('feeton', false) || !canFeet()) return null;
    const f = load('feet', null);
    if (f && Date.now() - f.at < age) return f;
    const x = await A.health.weeks().catch(() => null);
    if (!x || (!x.days.length && !x.w)) return f;
    save('feet', { ...x, at: Date.now() }); return load('feet', null);
  }
  const feetNums = (p) => [p.steps ? ['steps', thou(p.steps), 'крачки на ден'] : 0, p.sleep ? ['moon', num(p.sleep) + ' ч', 'сън'] : 0, p.rhr ? ['heart', p.rhr, 'пулс в покой'] : 0].filter(Boolean);
  function feetHtml() {
    const p = st.a && st.a.ph, l = p ? feetNums(p) : [], on = load('feeton', false);
    if (l.length) return `<button type="button" class="mn-feet" data-mn="feet" aria-label="Движение и сън">${l.map(([i, v, t]) => `<span>${ic(i)}<b>${v}</b><small>${t}</small></span>`).join('')}</button>`;
    return canFeet() || on ? line('feet', 'xf-train', 'steps', 'Движение и сън', on ? 'Включено. Данните се събират.' : 'За по-точни калории') : '';
  }
  function openFeet() {
    const on = load('feeton', false) || Boolean(st.a && st.a.ph);
    A.sheet(`<h3>Движение и сън</h3>${on ? `<div class="mn-known">${ic('check')}<span>Менюто се съобразява с тях.</span></div>` : `<div class="mn-tiles see mn-ic">${[['steps', 'Крачки'], ['moon', 'Сън'], ['heart', 'Пулс и HRV'], ['fire', food() ? 'Спорт' : 'Тренировки'], ['scale', 'Тегло']].map(([i, t]) => `<div>${ic(i)}<b>${t}</b></div>`).join('')}</div>
      <p>От ${esc(A.health.name())} за последните 28 дни. ${esc(A.cfg().brand.name)} ги ползва за калориите и седмичния преглед. Записват се средните стойности и дните ${food() ? 'със спорт' : 'с тренировка'}.</p>`}
      <p class="muted small">${food() ? 'Вижда ги специалистът Ви' : 'Виждат ги специалистът и треньорът Ви'}. Не се изпращат към изкуствен интелект и не се използват за реклама.</p><p class="err" id="mn-err"></p>
      ${on ? '<button class="btn sec" data-ft="off">Изключи и изтрий</button>' : `<button class="btn" data-ft="on">${ic('check')}Разреши и включи</button>`}`, async (e) => {
      const b = e.target.closest('[data-ft]'); if (!b) return;
      A.busy(b, '…');
      if (b.dataset.ft === 'off') {
        const r = await A.api('POST', 'menu/phone', { ...who(), off: true }).catch(() => null);
        A.unbusy(b);
        if (!r || r.status !== 200) { $('mn-err').textContent = 'Няма връзка. Опитайте отново.'; return; }
        feetOff(); A.closeSheet(); A.toast('Изключено. Данните са изтрити.'); return;
      }
      const err = await A.health.allow();
      if (err) { A.unbusy(b); $('mn-err').textContent = err; return; }
      save('feeton', true);
      const f = await readFeet(0), r = f ? await A.api('POST', 'menu/phone', { ...who(), health: f }).catch(() => null) : { status: 200, d: {} };
      A.unbusy(b);
      if (!r || r.status !== 200) { save('feeton', false); $('mn-err').textContent = 'Няма връзка. Опитайте отново.'; return; }
      if (r.d.ph && st.a) { st.a.ph = r.d.ph; save('state', st); }
      if (A.haptic) A.haptic('ok');
      A.closeSheet(); draw(); A.toast(r.d.ph ? 'Включено' : 'Включено. Още няма достатъчно данни.');
    });
  }
  function feetOff() { save('feeton', false); save('feet', null); if (st && st.a) { delete st.a.ph; save('state', st); } draw(); }

  /* ── the adviser and the photo (studio-platform/menu-ai.js): after a separate consent that says what goes where ── */
  const AI_OFF = 'Съветникът е изключен.';
  function aiAsk(then) {
    if (st.ai) { then(); return; }
    A.sheet(`<h3>Съветник</h3><p>Отговаря изкуствен интелект — <b>Gemini на Google</b>. Може да греши.</p>
      <div class="mn-goes"><p><b>Изпраща се</b></p><p>${ic('check')}въпросът или снимката Ви</p><p>${ic('check')}днешното меню и храните, които не ядете</p></div>
      <div class="mn-goes no"><p><b>Не се изпраща</b></p><p>${ic('x')}име, телефон, тегло</p><p>${ic('x')}заболявания, лекарства, данни от телефона</p></div>
      <p class="muted small">Не споделяйте здравни данни. С тях се обърнете към лекар.</p><p class="err" id="mn-err"></p><button class="btn" data-ok>${st.a.sex === 'F' ? 'Съгласна' : 'Съгласен'} съм</button><button class="btn quiet" data-no>Не сега</button>`, async (e) => {
      if (e.target.closest('[data-no]')) { A.closeSheet(); return; }
      const b = e.target.closest('[data-ok]'); if (!b) return;
      A.busy(b, '…');
      const r = await A.api('POST', 'menu/ai', { ...who(), on: true }).catch(() => null);
      A.unbusy(b);
      if (!r || r.status !== 200) { $('mn-err').textContent = 'Няма връзка. Опитайте отново.'; return; }
      st.ai = r.d.at; save('state', st); then();
    });
  }
  const aiErr = (r, photo) => (!r ? 'Няма връзка. Опитайте отново.' : r.status === 429 ? (photo ? 'Достигнахте броя снимки за днес. Опитайте утре.' : 'Достигнахте броя въпроси за днес. Опитайте утре.') : r.status === 422 ? 'Снимката не е ясна. Снимайте чинията отгоре, на добро осветление.' : r.status === 403 || r.status === 404 ? AI_OFF : 'Съветникът не отговаря в момента. Опитайте след малко.');
  const TRY = ['С какво да заменя обяда?', 'Ще ям навън. Какво да избера?', 'Нямам време да готвя'];
  const talk = () => load('talk', []);
  let asking = '';
  function openChat() { asking = ''; aiAsk(drawChat); }
  /* ── the person behind the menu (studio-platform/menu-talk.js): the client writes, the specialist or the owner answers ── */
  const talks = () => Boolean(A.cfg().menuTalk);
  const answered = () => talks() && signed() && A.talkAt() > load('said', 0);
  const whoAns = () => (myCoach() ? myCoach().n : 'Специалист');
  const TEAM = () => (food() ? `Екипът на ${esc(A.cfg().menuName || A.cfg().brand.name)}` : esc(A.cfg().brand.name));
  const stamp = (ms) => { const d = new Date(ms); return `${d.toDateString() === new Date().toDateString() ? 'днес' : date(ms)}, ${d.toLocaleTimeString('bg-BG', { hour: '2-digit', minute: '2-digit', hour12: false }).replace(/\s*ч\.?$/, '')}`; };
  const talkSeg = (on) => (talks() && st && st.ai !== undefined ? `<div class="mn-seg" role="group">${[['ai', 'Съветник'], ['me', myCoach() ? esc(myCoach().n.split(' ')[0]) : 'Специалист']].map(([k, t]) => `<button type="button" data-tk="${k}" aria-pressed="${on === k}">${t}</button>`).join('')}</div>` : '');
  const ASKME = ['Искам други закуски', 'Ще пътувам следващата седмица', 'Имам нови изследвания'];
  let msgs = null, toOwn = false;   // the talk as last read; written to the owner, not to the specialist
  const talkLine = () => (talks() && signed() ? line('talk', 'mn-vio', 'chat', answered() ? 'Имате отговор' : 'Въпрос към специалиста', answered() ? esc(whoAns()) : '') : '');
  async function openTalk(text) {
    toOwn = false; msgs = null; drawTalk('', typeof text === 'string' ? text : '');
    const r = await A.api('POST', 'menu/talk', who()).catch(() => null);
    if (!document.querySelector('.mn-me')) return;
    const keep = $('mn-tx') ? $('mn-tx').value : '';
    if (!r || r.status !== 200) { msgs = []; drawTalk('Няма връзка. Опитайте отново.', keep); return; }
    msgs = r.d.l; save('said', Math.max(0, load('said', 0), ...msgs.filter((x) => !x.c).map((x) => x.at))); drawTalk('', keep); draw();
  }
  const bubbles = (l, other) => l.map((x) => `${(other ? !x.c : x.c) ? `<p class="me">${esc(x.t)}</p>` : `<div class="ai"><p>${esc(x.t)}</p></div>`}<small class="${(other ? !x.c : x.c) ? 'r' : ''}">${(other ? x.c : !x.c) ? esc(other || x.by || (myCoach() && !toOwn ? TEAM() : 'Специалист')) + ', ' : ''}${stamp(x.at)}</small>`).join('');
  function drawTalk(err, keep) {
    const c = myCoach(), l = (msgs || []).filter((x) => !c || Boolean(x.k) === toOwn);
    A.sheet(`<h3>${toOwn ? TEAM() : 'Въпрос'}</h3>${toOwn ? '' : talkSeg('me')}<div class="mn-chat mn-me">${msgs ? bubbles(l, '') : '<div class="ai wait" role="status" aria-label="Зареждане"><i></i><i></i><i></i></div>'}</div>
      ${msgs && !l.length && !toOwn ? `<div class="mn-try">${ASKME.map((t) => `<button type="button" data-fill>${t}</button>`).join('')}</div>` : ''}
      <p class="err" id="mn-err">${err || ''}</p><div class="mn-say"><textarea id="mn-tx" rows="2" maxlength="600" placeholder="${toOwn ? 'Проблем, мнение или предложение' : 'Въпрос или молба'}" aria-label="Съобщение">${esc(keep || '')}</textarea><button type="button" data-send aria-label="Изпрати">${ic('chev')}</button></div>
      <p class="mn-fine">${toOwn ? 'Специалистът Ви не вижда тези съобщения.' : c ? `Отговаря ${esc(c.n)}. При спешен здравен проблем се обадете на 112.` : 'Отговаря специалист. При спешен здравен проблем се обадете на 112.'}${c ? ` <button type="button" data-own>${toOwn ? `Към ${esc(c.n)}` : 'Пишете на екипа'}</button>` : ''}</p>`, talkClick);
    const sh = document.querySelector('.sheet'); sh.classList.remove('swap'); sh.scrollTop = sh.scrollHeight;
  }
  async function talkClick(e) {
    const at = (s) => e.target.closest(s);
    if (at('[data-tk]')) { if (at('[data-tk]').dataset.tk === 'ai') openChat(); return; }
    if (at('[data-fill]')) { $('mn-tx').value = at('[data-fill]').textContent; $('mn-tx').focus(); return; }
    if (at('[data-own]')) { toOwn = !toOwn; drawTalk('', $('mn-tx').value); return; }
    const b = at('[data-send]'); if (!b) return;
    const t = $('mn-tx').value.trim(); if (t.length < 2) { $('mn-err').textContent = 'Напишете въпроса си.'; return; }
    b.disabled = true;
    const r = await A.api('POST', 'menu/talk', { ...who(), t, ...(toOwn ? { k: 'own' } : {}) }).catch(() => null);
    if (!document.querySelector('.mn-me')) return;
    if (r && r.status === 200) msgs = r.d.l;
    drawTalk(!r ? 'Няма връзка. Опитайте отново.' : r.status === 429 ? 'Изпратихте 10 съобщения за днес. Продължете утре.' : r.status !== 200 ? 'Не се изпрати. Опитайте отново.' : '', r && r.status === 200 ? '' : t);
    if (r && r.status === 200) A.toast('Изпратено ✓');
  }
  function drawChat(err, keep) {
    const l = talk(), ms = dayMeals(todayIx());
    A.sheet(`<h3>${talks() ? 'Въпрос' : 'Съветник'}</h3>${talkSeg('ai')}<div class="mn-chat">${l.map((x, i) => `<p class="me">${esc(x.q)}</p><div class="ai"><p>${esc(x.t)}</p>${x.pass && talks() ? `<button type="button" data-pass="${i}"><span>Попитайте ${esc(myCoach() ? myCoach().n : 'специалист')}</span>${ic('chev')}</button>` : ''}${x.day === A.todayYmd() && ms[x.m] ? `<button type="button" data-go="${x.m}">${plate(ms[x.m])}<span>${esc(ms[x.m].n)}</span>${ic('chev')}</button>` : ''}${x.own ? '' : `<small>${x.bad ? 'Докладвано' : `<button type="button" data-bad="${i}">Докладвай</button>`}</small>`}</div>`).join('')}${asking ? `<p class="me">${esc(asking)}</p><div class="ai wait" role="status" aria-label="Отговаря"><i></i><i></i><i></i></div>` : ''}</div>
      ${!l.length && !asking ? `<div class="mn-try">${TRY.map((t) => `<button type="button" data-try>${t}</button>`).join('')}</div>` : ''}
      <p class="err" id="mn-err">${err || ''}</p><div class="mn-say"><input id="mn-in" maxlength="300" placeholder="За ястие, продукт или порция" aria-label="Въпрос" enterkeyhint="send" value="${esc(keep || '')}"><button type="button" data-say aria-label="Изпрати"${asking ? ' disabled' : ''}>${ic('chev')}</button></div>
      <p class="mn-fine">Отговаря изкуствен интелект, може да греши. <button type="button" data-stop>Изключи</button></p>`, chatClick);
    const sh = document.querySelector('.sheet'), i = $('mn-in');
    sh.classList.remove('swap'); sh.scrollTop = sh.scrollHeight;
    i.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); ask(i.value); } };
  }
  async function ask(t) {
    const text = String(t || '').trim();
    if (asking || text.length < 2) return;
    asking = text; drawChat();
    const r = await A.api('POST', 'menu/ask', { ...who(), q: text, h: talk().slice(-2).map(({ q: a, t: b }) => ({ q: a, t: b })) }).catch(() => null);
    asking = '';
    const ok = r && r.status === 200;
    if (ok) save('talk', [...talk(), { q: text, t: r.d.t, m: r.d.m, day: A.todayYmd(), ...(r.d.own ? { own: 1 } : {}), ...(r.d.own === 'health' || r.d.none ? { pass: 1 } : {}) }].slice(-8));
    if (!document.querySelector('.mn-chat')) return;   // closed meanwhile: the answer waits there
    drawChat(ok ? '' : aiErr(r), ok ? '' : text);
  }
  async function aiStop() {
    const r = await A.api('POST', 'menu/ai', { ...who(), off: true }).catch(() => null);
    if (!r || r.status !== 200) { $('mn-err').textContent = 'Няма връзка. Опитайте отново.'; return; }
    st.ai = 0; save('state', st); save('talk', []); A.closeSheet(); A.toast(AI_OFF);
  }
  async function chatClick(e) {
    const at = (s) => e.target.closest(s);
    if (at('[data-try]')) { ask(at('[data-try]').textContent); return; }
    if (at('[data-say]')) { ask($('mn-in').value); return; }
    if (at('[data-go]')) { openMeal(todayIx(), Number(at('[data-go]').dataset.go)); return; }
    if (at('[data-stop]')) { aiStop(); return; }
    if (at('[data-tk]')) { if (at('[data-tk]').dataset.tk === 'me') openTalk(); return; }
    if (at('[data-pass]')) { openTalk(talk()[Number(at('[data-pass]').dataset.pass)].q); return; }
    const b = at('[data-bad]');
    if (b) {
      const l = talk(), x = l[Number(b.dataset.bad)]; b.disabled = true;
      const r = await A.api('POST', 'menu/ai', { ...who(), bad: `${x.q} → ${x.t}` }).catch(() => null);
      if (!r || r.status !== 200) { b.disabled = false; $('mn-err').textContent = 'Няма връзка. Опитайте отново.'; return; }
      x.bad = 1; save('talk', l); drawChat();
    }
  }
  /* the picture is drawn again smaller: what the camera wrote in it (place, time, device) does not leave the phone */
  async function small(file) {
    const url = URL.createObjectURL(file);
    try {
      const im = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
      const k = Math.min(1, 1024 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.8);
    } finally { URL.revokeObjectURL(url); }
  }
  function openPhoto() { aiAsk(() => drawPhoto()); }
  function drawPhoto(err) {
    A.sheet(`<h3>Снимка на храна</h3><label class="mn-cam"><span class="mn-okb">${ic('camera')}</span><b>Снимайте или изберете</b><small>Цялата чиния, отгоре</small><input type="file" accept="image/*" id="mn-pic"></label><p class="err" id="mn-err">${err || ''}</p>
      <p class="mn-fine">Оценката е приблизителна. Снимката не се пази. <button type="button" data-stop>Изключи</button></p>`, (e) => { if (e.target.closest('[data-stop]')) aiStop(); });
    $('mn-pic').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      const img = await small(f).catch(() => null);
      if (!img) { drawPhoto('Снимката не се отвори. Опитайте с друга.'); return; }
      A.sheet(`<h3>Снимка на храна</h3><div class="mn-look"><img src="${img}" alt=""><i></i></div><p class="muted mn-ctr" role="status">Разглеждане…</p>`);
      const r = await A.api('POST', 'menu/photo', { ...who(), img }).catch(() => null);
      if (!document.querySelector('.mn-look')) return;
      if (!r || r.status !== 200) { drawPhoto(aiErr(r, true)); return; }
      plateFound(r.d, img);
    };
  }
  function plateFound(r, img) {
    const m = { ...r.meal, s: 'От снимката' }, d = todayIx(), list = st.menu.days[d], e = eatenOf(), h = hourNow();
    let at = Math.max(0, nowMeal(dayMeals(d), e));
    const show = () => {
      const p = planned(d, at), diff = m.k - p.k;
      A.sheet(`<div class="mn-dish"><img class="mn-ph" src="${img}" alt=""><h3>${esc(m.n)}</h3><div class="mn-kpi"><div><b>~${thou(m.k)}</b><small>kcal</small></div>${MAC.map(([n], k) => `<div class="m${k}"><b>${m.m[k]} г</b><small>${n}</small></div>`).join('')}</div></div>
        ${r.no ? `<div class="mn-note warn">${ic('info')}<span>Възможно е да има нещо, което не ядете: ${esc(r.no)}. Проверете, преди да ядете.</span></div>` : ''}${things(m)}
        ${T('Вместо кое хранене?')}<div class="xchips">${list.map((x, i) => `<button type="button" class="xchip" data-at="${i}" aria-pressed="${i === at}">${esc(x.s)}</button>`).join('')}</div>
        <p class="mn-k">${Math.abs(diff) <= p.k * 0.15 ? 'Колкото в менюто' : `${thou(Math.abs(diff))} kcal ${diff > 0 ? 'повече' : 'по-малко'} от менюто`}${r.sure === 'low' ? ' · снимката не е съвсем ясна' : ''}</p>
        <div class="mn-nav"><button class="btn sec" data-x>Отказ</button><button class="btn" data-save>Запиши</button></div>`, (ev) => {
        const c = ev.target.closest('[data-at]');
        if (c) { const y = document.querySelector('.sheet').scrollTop; at = Number(c.dataset.at); show(); const sh = document.querySelector('.sheet'); sh.classList.remove('swap'); sh.scrollTop = y; return; }
        if (ev.target.closest('[data-x]')) { A.closeSheet(); return; }
        if (!ev.target.closest('[data-save]')) return;
        save('own', { day: A.todayYmd(), l: { ...own(), [at]: r.meal } });
        setEaten([...new Set([...eatenOf(), at])]); A.closeSheet(); draw(); A.toast('Записано');
      });
    };
    show();
  }
  /* what counts for the week: a dish of the menu, or something else of about the same size */
  function setEaten(l) {
    const log = load('log', {}), o = own(), d = todayIx(), out = sum(plus(), (x) => x.k) + sum(l.filter((i) => o[i] && !freeIn(d, i)), (i) => Math.max(0, o[i].k - planned(d, i).k)), good = l.filter((i) => freeIn(d, i) || !o[i] || Math.abs(o[i].k - planned(d, i).k) <= planned(d, i).k * 0.25).length;
    save('eaten', { day: A.todayYmd(), l });
    log[A.todayYmd()] = [good, st.menu.days[d].length, l.length, out]; save('log', Object.fromEntries(Object.entries(log).sort().slice(-14)));
  }
  const revHtml = (v) => `<div class="mn-note mn-rev">${ic('spark')}<span><b>${esc(v.h)}</b>${v.c.length ? `<span class="mn-tags">${v.c.map((x) => `<em>${esc(x)}</em>`).join('')}</span>` : ''}</span></div>`;
  const delta = (x) => { const v = Math.round(x * 10) / 10; return (v > 0 ? '+' : v < 0 ? '−' : '') + num(Math.abs(v)); };
  /* ── „Анализ“: the weight on its way, the last seven days, the energy, what the menu gives (studio-platform/menu-life.js) ── */
  const STEPS_GOAL = 7000;
  const stepsGoal = () => { const L = life(); return (L && L.move && L.move.st) || STEPS_GOAL; };
  const life = () => (st && st.life && st.life.guide ? st.life : null);
  const sec = (t, i) => `<h3 class="ml-h">${t}${i ? `<button type="button" class="ibtn" data-why="${i}" aria-label="Повече">${ic('info')}</button>` : ''}</h3>`;
  const measured = () => Boolean(st && st.menu && (st.menu.body || []).some((m) => m.fat));
  const WHY = {
    weight: ['Здравословно тегло', () => `<p>Ивицата е за индекс на телесната маса от 18,5 до 24,9 при Вашия ръст. При спортуващи с повече мускули теглото може да е над нея и да е здравословно.</p>${life().go ? '<p>Времето до целта е по разликата между изразходваната енергия и калориите в менюто. Ориентировъчно е и се обновява след всеки седмичен преглед.</p>' : ''}${measured() ? '<p>Мазнините, мускулите и водата са от последното измерване. Нормата за мазнините е по пол и възраст. Висцерални мазнини са тези около органите: до 9 е в норма.</p>' : ''}<p class="small muted">Източник: <a href="https://www.who.int/news-room/fact-sheets/detail/obesity-and-overweight" target="_blank" rel="noopener">СЗО</a></p>`],
    week: ['Последните 7 дни', () => `<p>Храненето се изчислява по отметките в менюто, а сънят, движението и водата: по ежедневните Ви отговори${feet() ? ` и по ${esc(A.health.name())}` : ''}.</p><p>Ориентири: поне 7 часа сън и около ${thou(stepsGoal())} крачки на ден.</p><p class="small muted">Източници: <a href="https://pubmed.ncbi.nlm.nih.gov/26039963/" target="_blank" rel="noopener">AASM, 2015</a> · <a href="https://pubmed.ncbi.nlm.nih.gov/40713949/" target="_blank" rel="noopener">Lancet Public Health, 2025</a></p>`],
    energy: ['Енергия', () => `<p>Изразходваната енергия се изчислява по ${measured() ? 'измерените тегло и мазнини' : 'пол, възраст, ръст, тегло'} и движение. Менюто е съобразено с целта Ви и калориите му никога не са под безопасния минимум.</p><p class="small muted">Източник: <a href="https://pubmed.ncbi.nlm.nih.gov/2305711/" target="_blank" rel="noopener">Mifflin–St Jeor, 1990</a></p>`],
    gives: ['Какво дава менюто', () => '<p>Средно за ден спрямо препоръчителния прием за Вашия пол и възраст. Докоснете ред със знак (i), за да видите с кои храни да го набавите.</p><p class="small muted">Източник: <a href="https://www.efsa.europa.eu/en/topics/topic/dietary-reference-values" target="_blank" rel="noopener">EFSA</a></p>'],
    top: ['Какво да подобрим', () => '<p>Най-важното според отговорите Ви: тегло, сън, напрежение, вода, движение и навици. Когато ги обновите, се обновява и списъкът.</p><p>Не е медицинска оценка и не замества преглед.</p>'],
    sup: ['Добавки', () => '<p>Предложени са според отговорите и изследванията Ви. Не са лекарства и не заместват храната. Дозите са обичайните за възрастни.</p><p><b>Преди прием попитайте лекар или фармацевт</b>, особено ако приемате лекарства.</p><p class="small muted">Източници: <a href="https://ods.od.nih.gov/factsheets/list-all/" target="_blank" rel="noopener">NIH ODS</a> · <a href="https://www.efsa.europa.eu/en/topics/topic/food-supplements" target="_blank" rel="noopener">EFSA</a></p>'],
    move: ['Движение', () => '<p>Съобразено е с възрастта, целта и здравето Ви.</p><p class="small muted">Източници: <a href="https://www.who.int/news-room/fact-sheets/detail/physical-activity" target="_blank" rel="noopener">СЗО</a> · <a href="https://pubmed.ncbi.nlm.nih.gov/40713949/" target="_blank" rel="noopener">Lancet Public Health, 2025</a></p>'],
    labs: ['Изследвания', () => '<p>Границите са общоприетите за възрастни. Вашата лаборатория може да ползва малко по-различни.</p><p>Това не е диагноза. Стойност извън границата се обсъжда с лекар.</p>'],
    habits: ['Всеки ден', () => '<p>Количеството вода се изчислява по теглото и движението Ви. При сърдечно или бъбречно заболяване количеството се определя от лекар.</p><p class="small muted">Източници: <a href="https://www.who.int/news-room/fact-sheets/detail/healthy-diet" target="_blank" rel="noopener">СЗО</a> · <a href="https://pubmed.ncbi.nlm.nih.gov/26039963/" target="_blank" rel="noopener">AASM, 2015</a></p>'],
  };
  /* the person in six parts, by the engine's own rules (menu-habits.js → areasOf): the ring and the words have the same colours */
  const AREAS = [['food', 'plate', 'Хранене'], ['sleep', 'moon', 'Сън'], ['mind', 'heart', 'Напрежение'], ['move', 'steps', 'Движение'], ['water', 'drop', 'Вода'], ['body', 'scale', 'Тегло']], FINE = ['добре', 'почти добре', 'за промяна'];
  function bodyPic(ar) {
    const at = (i) => `<div class="a${ar[AREAS[i][0]]}"><span>${ic(AREAS[i][1])}</span><b>${AREAS[i][2]}</b><small>${FINE[ar[AREAS[i][0]]]}</small></div>`;
    const say = AREAS.map(([k, , t]) => `${t}: ${FINE[ar[k]]}`).join(', ');   // the right side goes down 0–2, the left side goes up 3–5: as the ring turns
    return `<div class="ml-bd" role="img" aria-label="${say}"><div>${at(5)}${at(4)}${at(3)}</div><div class="fig"><svg viewBox="0 0 100 100" aria-hidden="true">${AREAS.map(([k], i) => `<circle class="a${ar[k]}" cx="50" cy="50" r="46" pathLength="360" stroke-dasharray="50 310" stroke-dashoffset="${-(60 * i + 5)}"/>`).join('')}</svg><svg class="man" viewBox="0 0 512 512" aria-hidden="true"><defs><linearGradient id="mlb" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#0A6B66"/><stop offset=".55" stop-color="#13915F"/><stop offset="1" stop-color="#5CC46A"/></linearGradient></defs><g fill="url(#mlb)"><circle cx="256" cy="56" r="40"/><path d="M199.3,295.62h0l-30.4,172.2a24,24,0,0,0,19.5,27.8,23.76,23.76,0,0,0,27.6-19.5l21-119.9v.2s5.2-32.5,17.5-32.5h3.1c12.5,0,17.5,32.5,17.5,32.5v-.1l21,119.9a23.92,23.92,0,1,0,47.1-8.4l-30.4-172.2-4.9-29.7c-2.9-18.1-4.2-47.6.5-59.7,4-10.4,14.13-14.2,23.2-14.2H424a24,24,0,0,0,0-48H88a24,24,0,0,0,0,48h92.5c9.23,0,19.2,3.8,23.2,14.2,4.7,12.1,3.4,41.6.5,59.7Z"/></g></svg></div><div>${at(0)}${at(1)}${at(2)}</div></div>`;
  }
  /* the way to the goal: from today to the month of the goal, the healthy weight on the way */
  const MON = ['януари', 'февруари', 'март', 'април', 'май', 'юни', 'юли', 'август', 'септември', 'октомври', 'ноември', 'декември'];
  function wayChart(L, w) {
    const { w: to, m } = L.go, when = (k) => { const d = new Date(A.todayYmd().slice(0, 7) + '-15T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + Math.round(k)); return MON[d.getUTCMonth()] + (d.getUTCFullYear() > Number(A.todayYmd().slice(0, 4)) ? ` ${d.getUTCFullYear()}` : ''); };
    const X = (p) => 12 + 296 * p, Y = (p) => 24 + 62 * (1 - (1 - p) ** 1.35), P = Array.from({ length: 25 }, (_, i) => `${X(i / 24).toFixed(1)},${Y(i / 24).toFixed(1)}`);   // a little faster in the beginning, as it is
    const part = w > L.hi && to < L.hi ? 1 - (1 - (w - L.hi) / (w - to)) ** (1 / 1.35) : 0;
    return `<div class="ml-way"><svg viewBox="0 0 320 104" role="img" aria-label="От ${num(w)} кг до ${num(to)} кг, ориентировъчно ${when(m)}"><defs><linearGradient id="mlw" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1FA866" stop-opacity=".32"/><stop offset="1" stop-color="#1FA866" stop-opacity="0"/></linearGradient><linearGradient id="mls" x1="0" x2="1"><stop offset="0" stop-color="#0A6B66"/><stop offset="1" stop-color="#4DB848"/></linearGradient></defs>
      <path d="M12,104 L${P.join(' ')} L308,104 Z" fill="url(#mlw)"/><polyline points="${P.join(' ')}" fill="none" stroke="url(#mls)" stroke-width="4" stroke-linecap="round"/><circle class="s" cx="${X(0)}" cy="${Y(0)}" r="6"/>${part > 0.12 && part < 0.85 ? `<circle class="h" cx="${X(part).toFixed(1)}" cy="${Y(part).toFixed(1)}" r="5"/>` : ''}<circle class="e" cx="${X(1)}" cy="${Y(1)}" r="7"/></svg>
      <div><span><small>Днес</small><b>${num(w)} кг</b></span>${part > 0.12 && part < 0.85 ? `<span><small>Здравословно</small><b>${when(m * part)}</b></span>` : ''}<span><small>${when(m)}</small><b>${num(to)} кг</b></span></div></div>`;
  }
  /* the whole measurement: the newest of each number; healthy body fat by sex and age — Gallagher et al., 2000 */
  const BODY = [['w', 'Тегло, кг', 35, 250], ['fat', 'Мазнини, %', 3, 70], ['mus', 'Мускули, кг', 10, 120], ['visc', 'Висцерални мазнини', 1, 59], ['water', 'Вода, %', 20, 80], ['waist', 'Талия, см', 40, 200]];
  const fatNorm = (sex, age) => { const i = age < 40 ? 0 : age < 60 ? 1 : 2; return sex === 'F' ? [[21, 33], [23, 34], [24, 36]][i] : [[8, 20], [11, 22], [13, 25]][i]; };
  function bodyTiles(list, a) {
    const b = {}, was = {};
    for (const m of list) for (const [k] of BODY) if (m[k]) { if (b[k]) was[k] = b[k]; b[k] = m[k]; }
    const [lo, hi] = fatNorm(a.sex, new Date().getFullYear() - a.by), T = [];
    if (b.fat) T.push(['fat', 'Мазнини', `${num(b.fat)}%`, b.fat > hi ? ['hi', 'над нормата'] : b.fat < lo ? ['lo', 'под нормата'] : ['ok', 'в норма']]);
    if (b.mus) T.push(['mus', 'Мускули', `${num(b.mus)} кг`, was.mus && Math.abs(b.mus - was.mus) >= 0.1 ? [b.mus > was.mus ? 'ok' : '', `${delta(b.mus - was.mus)} кг`] : null]);
    if (b.visc) T.push(['visc', 'Висцерални', String(b.visc), b.visc >= 15 ? ['hi', 'високи'] : b.visc >= 10 ? ['hi', 'повишени'] : ['ok', 'в норма']]);
    if (b.water) T.push(['water', 'Вода', `${num(b.water)}%`, b.water < (a.sex === 'F' ? 45 : 50) ? ['lo', 'малко'] : ['ok', 'в норма']]);
    if (b.waist) T.push(['waist', 'Талия', `${num(b.waist)} см`, was.waist && Math.abs(b.waist - was.waist) >= 0.1 ? [b.waist < was.waist ? 'ok' : '', `${delta(b.waist - was.waist)} см`] : null]);
    return T.length ? `<div class="ml-bt">${T.map(([, t, v, s]) => `<div><small>${t}</small><b>${v}</b>${s ? `<em class="${s[0]}">${s[1]}</em>` : ''}</div>`).join('')}</div>` : '';
  }
  function weightCard(L) {
    const b = (st.menu && st.menu.body) || [], last = b[b.length - 1], w = last ? last.w : L.w, tw = L.go ? L.go.w : 0;
    const all = [L.lo, L.hi, w, tw || w], a = Math.min(...all) - 4, z = Math.max(...all) + 4, x = (v) => Math.round((1000 * (v - a)) / (z - a)) / 10;
    const lo = Math.min(...b.map((y) => y.w)), hi = Math.max(...b.map((y) => y.w)), pt = b.map((y, i) => [4 + (i * 72) / Math.max(1, b.length - 1), 6 + (24 * (hi - y.w)) / (hi - lo || 1)]);
    return `<div class="card mn-card ml-w"><div class="ml-top"><div><small>${last ? date(last.t) : 'Тегло'}</small><b>${num(w)}<i> кг</i></b></div>${b.length > 1 ? `<span class="mn-sp"><svg viewBox="0 0 80 36" aria-hidden="true"><polyline points="${pt.map((y) => y.map((v) => v.toFixed(1)).join(',')).join(' ')}"/><circle cx="${pt[pt.length - 1][0].toFixed(1)}" cy="${pt[pt.length - 1][1].toFixed(1)}" r="3.500"/></svg><b>${delta(last.w - b[0].w)} кг</b></span>` : ''}<button type="button" class="ibtn" data-why="weight" aria-label="Повече">${ic('info')}</button></div>
      <div class="ml-bar" role="img" aria-label="Тегло ${num(w)} кг, здравословно от ${L.lo} до ${L.hi} кг"><i style="left:${x(L.lo)}%;width:${x(L.hi) - x(L.lo)}%"></i>${tw ? `<u style="left:${x(tw)}%"></u>` : ''}<em style="left:${x(w)}%"></em></div>
      <div class="ml-key"><span><i class="ok"></i>Здравословно ${L.lo}–${L.hi} кг</span>${tw ? `<span><i class="go"></i>Цел ${num(tw)} кг</span>` : ''}</div>${bodyTiles(b, st.a)}${L.go && L.go.m && w > tw ? wayChart(L, w) : ''}</div>`;
  }
  /* the last seven days on this phone; null: nothing is known yet */
  function lastWeek() {
    const since = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10), log = Object.entries(load('log', {})).filter(([d, x]) => d >= since && (x[0] || x[2])), d = daily().filter((x) => x.d >= since), p = (feet() && feet().days ? feet().days : []).filter((x) => x.d >= since);
    const avg = (l) => sum(l, (x) => x) / l.length, slept = p.map((x) => x.sleep).filter(Boolean), walked = p.map((x) => x.steps).filter(Boolean), s = d.filter((x) => x.s), t = d.filter((x) => x.t !== undefined), w = d.filter((x) => x.w !== undefined), aim = { 0: 1, 1: 2, 3: 3, 5: 5 }[st.a.sport] || 1, done = sum(t, (x) => x.t);
    const food1 = log.length ? sum(log, ([, x]) => x[0]) / (sum(log, ([, x]) => x[1]) || 1) : null, sl = s.length ? avg(s.map((x) => ({ 1: 1, 2: 0.6, 3: 0.25 }[x.s]))) : 0;
    return [
      ['Хранене', 'plate', food1, food1 === null ? '' : Math.round(food1 * 100) + '%'],
      ['Сън', 'moon', slept.length ? avg(slept) / 7 : s.length ? sl : null, slept.length ? num(Math.round(avg(slept) * 10) / 10) + ' ч' : sl > 0.8 ? 'добър' : sl > 0.5 ? 'среден' : 'лош'],
      ['Движение', 'steps', walked.length ? avg(walked) / stepsGoal() : t.length ? done / aim : null, walked.length ? thou(Math.round(avg(walked) / 100) * 100) : done + '×'],
      ['Вода', 'drop', w.length ? sum(w, (x) => x.w) / w.length : null, w.length ? `${sum(w, (x) => x.w)} от ${w.length}` : ''],
    ];
  }
  const weekRings = () => `<div class="card mn-card ml-r">${lastWeek().map(([t, i, v, say]) => `<div class="${v === null ? 'no' : v >= 0.8 ? '' : 'low'}"><span><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="42"/>${v ? arc(0, Math.min(1, v), 'on') : ''}</svg>${ic(i)}</span><b>${v === null ? '–' : say}</b><small>${t}</small></div>`).join('')}</div>`;
  const energyCard = (L) => { const m = Math.max(L.need, L.kcal), d = L.kcal - L.need; return `<div class="card mn-card ml-e">${[['Изразходвате', L.need, 'a'], [st.menu ? 'Менюто дава' : 'Менюто ще дава', L.kcal, 'b']].map(([t, v, c]) => `<div class="${c}"><span>${t}</span><b>${thou(v)} kcal</b><i><em style="width:${Math.round((100 * v) / m)}%"></em></i></div>`).join('')}${Math.abs(d) >= 100 ? `<p>${ic('swap')}<span>${d < 0 ? `${thou(-d)} kcal по-малко на ден за плавно отслабване` : `${thou(d)} kcal повече на ден за плавно покачване`}</span></p>` : ''}</div>`; };
  const givesCard = (L) => `<div class="card mn-card ml-g">${L.q.map((x) => `<${x.t ? `button type="button" data-q1="${x.c}"` : 'div'} class="${x.t ? 'low' : ''}"><span>${x.n}</span><i><em style="width:${Math.min(100, x.p)}%"></em></i>${ic(x.t ? 'info' : 'check')}</${x.t ? 'button' : 'div'}>`).join('')}</div>`;
  const careList = (L) => `<div class="ml-c">${L.care.map(([i, t, x]) => `<div><span class="xf-ic">${ic(i)}</span><span><b>${esc(t)}</b><small>${esc(x)}</small></span></div>`).join('')}</div>`;
  const soon = (t) => `${head2(t)}${seg()}${empty(st.menu ? 3 : 1, '', '<p class="muted">Зареждане…</p>')}`;
  const head2 = (t) => `<h2 class="mn-h"><span>${t}</span></h2>`;
  const topCard = (l, ar) => `<div class="card mn-card ml-ot">${ar ? `${bodyPic(ar)}<h3 class="ml-h">Какво да подобрим<button type="button" class="ibtn" data-why="top" aria-label="Повече">${ic('info')}</button></h3>` : ''}${l.map((x) => `<div class="s${x.s}"><span>${ic(x.i)}</span><div><b>${esc(x.t)}</b><small>${esc(x.x)}</small></div></div>`).join('')}</div>`;
  /* one value on its norm: the green part is the norm, the dot is the person */
  const labRow = (x) => {
    const lo = x.lo === null ? 0 : x.lo, hi = x.hi === null ? Math.max(lo * 2.5, x.v * 1.15) : x.hi, a = x.lo === null ? 0 : Math.min(lo * 0.4, x.v * 0.8), z = x.hi === null ? hi : Math.max(hi * 1.6, x.v * 1.15), at = (v) => Math.round((1000 * (v - a)) / (z - a)) / 10;
    return `<div class="${x.s ? 'low' : ''}"><span>${esc(x.n)}</span><b>${num(x.v)}<small> ${esc(x.u)}</small></b><i><u style="left:${at(lo)}%;width:${at(hi) - at(lo)}%"></u><em style="left:${Math.min(98, at(x.v))}%"></em></i></div>`;
  };
  const labsCard = (B) => `<div class="card mn-card ml-b"><small class="muted">${date(Date.parse(B.at + 'T12:00:00Z'))}</small>${[...B.l].sort((x, y) => y.s - x.s).map(labRow).join('')}${B.l.some((x) => x.s) ? `<p>${ic('heart')}<span>Покажете оцветените стойности на лекаря си.</span></p>` : ''}</div>`;
  /* since the beginning: from the scale and the weekly reviews */
  const PROG = { w: ['scale', 'Тегло', ' кг'], waist: ['body', 'Талия', ' см'], fat: ['drop', 'Мазнини', '%'], energy: ['bolt', 'Енергия', POWER_SAY()], hunger: ['plate', 'Глад', { 1: 'рядко', 2: 'понякога', 3: 'често' }] };
  function POWER_SAY() { return { 1: 'добра', 2: 'средна', 3: 'ниска' }; }
  const progCard = (l) => `<div class="ml-n ml-pg n${Math.min(4, l.length)}">${l.slice(0, 4).map((x) => { const [i, t, u] = PROG[x.k], up = x.was ? x.v < x.was : 0; return `<div><span class="xf-ic ${x.k === 'energy' ? 'xf-goals' : 'mn-blu'}">${ic(i)}</span><b>${typeof u === 'string' ? delta(x.d) + u : u[x.v]}${up ? `<em>${ic('check')}</em>` : ''}</b><small>${t}</small></div>`; }).join('')}</div>`;
  function lookHtml() {
    const L = life(); if (!L) return soon('Анализ');
    return `${head2('Анализ')}${seg()}${L.ar && L.top && L.top.length ? topCard(L.top, L.ar) : ''}${weightCard(L)}${!L.ar && L.top && L.top.length ? sec('Какво да подобрим', 'top') + topCard(L.top) : ''}${L.prog && L.prog.length ? sec('От началото') + progCard(L.prog) : ''}${sec('Последните 7 дни', 'week')}${weekRings()}${sec('Енергия на ден', 'energy')}${energyCard(L)}${L.q && L.q.length ? sec('Какво дава менюто', 'gives') + givesCard(L) : ''}${L.labs ? sec('Изследвания', 'labs') + labsCard(L.labs) : ''}${L.care.length ? sec('Съобразено с Вашето здраве') + careList(L) : ''}`;
  }

  /* ── while the answers become a menu (as „Изготвяне на плана“ in Nutriin): the sign fills up, each line is something that was really calculated ── */
  const nut = () => Boolean(A.nutriin && A.nutriin()), SIGN = (c, d) => `<img class="${c}" alt="" src="https://biocode.website/brand/nutriin-mark${d}.svg">`;
  const orb = (c) => (nut() ? `<div class="mk-orb ${c}"><i class="gl"></i>${SIGN('base lt', '')}${SIGN('base dk', '-dark')}<div class="fill">${SIGN('lt', '')}${SIGN('dk', '-dark')}</div><u></u></div>` : `<div class="mk-orb pl ${c}"><i class="gl"></i>${plate(SHOW, 'big')}</div>`);
  function making() {
    const a = st.a, kg = (x) => num(x) + ' кг', L = () => life(), no = [...a.intol.map((k) => ({ lactose: 'лактоза', gluten: 'глутен', nuts: 'ядки', eggs: 'яйца', fish: 'риба', soy: 'соя' }[k])), ...split(a.avoid).map((x) => x.toLowerCase())].filter(Boolean), list = (l) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} и ${l[l.length - 1]}` : l[0]);
    const rows = [
      [0, 'Енергия', () => `Изразходвате около <b>${thou(L().need)} kcal</b> на ден.`],
      [0, 'Цел', () => `Менюто ще е около <b>${thou(L().kcal)} kcal</b>${L().go ? ` за плавно отслабване до <b>${kg(L().go.w)}</b>` : ''}.`],
      [1, 'Здраве', () => (L().care.length ? `Съобразено: <b>${esc(list(L().care.map((x) => x[1].charAt(0).toLowerCase() + x[1].slice(1))))}</b>.` : 'Няма ограничения заради здравето.')],
      [1, 'Храни', () => `${a.diet !== 'omni' ? `${esc(name(DIET, a.diet))}. ` : ''}${no.length ? `Без <b>${esc(list(no.slice(0, 5)))}</b>.` : 'Няма храни, които да отпаднат.'}`],
      [2, 'Хранения', () => `<b>${esc(a.meals)}</b> хранения на ден${a.breakfast ? ', със закуска' : ', без закуска'}.`],
      [3, 'Навици', () => (L().top && L().top.length ? `На първо място: <b>${esc(list(L().top.slice(0, 2).map((x) => x.t.toLowerCase())))}</b>.` : 'Навиците Ви са добра основа.')],
    ];
    const el = document.createElement('div'), still = matchMedia('(prefers-reduced-motion: reduce)').matches, T1 = ['Изчисляваме нуждите Ви', 'Съобразяваме здравето', 'Подреждаме храненията', 'Отчитаме навиците'];
    el.className = 'mk'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Изготвяне на менюто');
    el.innerHTML = `<button type="button" class="ibtn mk-x" aria-label="Затвори">${ic('x')}</button><div class="mk-in">${orb('')}<h2>${T1[0]}</h2><div class="mk-m"><i><em></em></i><b>0%</b></div><ol class="mk-s">${['Нужди', 'Здраве', 'Хранения', 'Навици'].map((t) => `<li><i></i>${t}</li>`).join('')}</ol><div class="mk-l" aria-live="polite"></div><div class="mk-e"></div></div>`;
    document.body.appendChild(el); document.body.classList.add('mk-on');
    const $1 = (s) => el.querySelector(s), set = (p) => { el.style.setProperty('--p', p); $1('.mk-m b').textContent = Math.round(100 * p) + '%'; }, close = () => { clearTimeout(tm); el.remove(); document.body.classList.remove('mk-on'); };
    let i = 0, tm = 0, wait = 0;
    const done = () => {
      set(1); el.classList.add('ok'); $1('h2').textContent = 'Готово'; el.querySelectorAll('.mk-s li').forEach((x) => { x.className = 'ok'; }); el.querySelectorAll('.mk-l > div').forEach((x) => x.classList.add('ok')); el.scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' });
      $1('.mk-e').innerHTML = `<p>${myCoach() ? `Щом ${esc(myCoach().n)} одобри менюто, ще го видите тук.` : 'Щом специалистът одобри менюто, ще го видите тук.'}</p><button class="btn" data-k="look">Вижте анализа си</button>`; if (A.haptic) A.haptic();
    };
    const next = () => {
      if (!el.isConnected) return;
      if (!life() && wait < 14) { wait++; tm = setTimeout(next, 500); return; }   // the calculation is on its way
      if (!life()) { close(); return; }
      if (i >= rows.length) { done(); return; }
      const [s, t, f] = rows[i]; $1('h2').textContent = T1[s];
      el.querySelectorAll('.mk-s li').forEach((x, k) => { x.className = k < s ? 'ok' : k === s ? 'on' : ''; });
      el.querySelectorAll('.mk-l > div').forEach((x) => x.classList.add('ok'));
      const d = document.createElement('div'); d.innerHTML = `<i></i><small>${t}</small><span>${f()}</span>`; $1('.mk-l').appendChild(d); if (!still && d.getBoundingClientRect().bottom > innerHeight - 12) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      i++; set((i - (still ? 0 : 0.4)) / rows.length); if (still) next(); else tm = setTimeout(next, 1150);
    };
    el.onclick = (e) => { if (e.target.closest('.mk-x')) close(); else if (e.target.closest('[data-k=look]')) { close(); show('look'); } };
    set(0); next();
  }

  /* ── „Съвети“: the foods by how freely, what instead of what, what to do when, the habits ── */
  const LEVELS = [['free', 'g1', 'Свободно'], ['moderate', 'g2', 'С мярка'], ['rare', 'g3', 'Рядко'], ['no', 'g4', 'Избягвайте']];
  const cap = (x) => x.charAt(0).toUpperCase() + x.slice(1);
  const level = (k) => (k === 'no' ? [...life().guide.no, ...split(st.a.avoid).map((f) => ({ food: f, reason: 'Ваш избор' }))] : life().guide[k]);
  const nameOf = (x) => (typeof x === 'string' ? x : x.food);
  const swapCard = (x) => `<div class="ml-s"><div>${Art.art(x.from)}<small>${esc(x.from)}</small></div>${ic('chev')}<div>${Art.art(x.to)}<b>${esc(x.to)}</b></div></div>`;
  function tipsHtml() {
    const L = life(); if (!L) return soon('Съвети');
    const g = L.guide, n = g.swaps.length ? Math.floor(Date.parse(A.todayYmd() + 'T12:00:00Z') / 864e5) % g.swaps.length : 0, swap = [...g.swaps.slice(n), ...g.swaps.slice(0, n)];   // another one is first every day
    const habits = [['drop', 'mn-blu', num(L.water) + ' л', 'вода на ден'], ['apple', '', '400 г', 'зеленчуци и плодове'], ['moon', 'mn-vio', '7–9 ч', 'сън']];
    return `${head2('Съвети')}${seg()}${sec('Храни')}<div class="ml-l">${LEVELS.filter(([k]) => level(k).length).map(([k, c, t]) => `<button type="button" class="${c}" data-lv="${k}"><span>${level(k).slice(0, 3).map((x) => Art.art(nameOf(x))).join('')}</span><b>${t}</b></button>`).join('')}</div>
      ${swap.length ? `${sec('Полезни замени')}<div class="ml-car">${swap.map(swapCard).join('')}</div>` : ''}
      ${L.hard ? `${sec('Когато е трудно')}<div class="ml-q">${L.hard.map((x, i) => `<button type="button" data-hd="${i}"><span class="xf-ic ${TILE[i % 4]}">${ic(x.i)}</span><b>${esc(x.t)}</b></button>`).join('')}</div>` : ''}
      ${sec('Всеки ден', 'habits')}<div class="ml-n n3">${habits.map(([i, c, b, t]) => `<div><span class="xf-ic ${c}">${ic(i)}</span><b>${b}</b><small>${t}</small></div>`).join('')}</div>
      ${L.move ? `${sec('Движение', 'move')}<button type="button" class="card mn-card ml-mv" data-mn="move">${[['steps', thou(L.move.st), 'крачки на ден'], ...(L.move.f ? [['lift', L.move.f, 'дни със силови упражнения']] : []), ['clock', L.move.m, 'минути движение седмично']].map(([i, b, t]) => `<span>${i === 'lift' ? BELL : ic(i)}<b>${b}</b><small>${t}</small></span>`).join('')}${ic('chev')}</button>` : ''}
      ${L.sup && L.sup.length ? `${sec('Добавки', 'sup')}<div class="card mn-card ml-sp">${L.sup.map((x, i) => `<button type="button" data-su="${i}"><span class="xf-ic ${TILE[(i + 1) % 4]}">${ic('pill')}</span><span><b>${esc(x.n)}</b><small>${esc(x.d)}, ${esc(x.t.split(',')[0])}</small></span>${ic('chev')}</button>`).join('')}<p>${ic('shield')}<span>Преди прием попитайте лекар или фармацевт.</span></p></div>` : ''}`;
  }
  const TILE = ['', 'mn-vio', 'xf-goals', 'mn-blu'];
  function openMove() { const m = life().move; A.sheet(`<h3>Движение</h3><div class="ml-v ml-hw">${m.how.map(([i, t, x]) => `<div><span class="xf-ic ${i === 'shield' ? 'xf-goals' : ''}">${ic(i)}</span><span><b>${esc(t)}</b><small>${esc(x)}</small></span></div>`).join('')}</div>`); }
  /* the tests: typed from the laboratory's sheet; kept with the answers, never sent to AI */
  function openLabs() {
    const own = st.a.labs || {}, today = A.todayYmd();
    A.sheet(`<h3>Изследвания<button type="button" class="ibtn" data-why="labs" aria-label="Повече">${ic('info')}</button></h3><p class="muted mn-sm">Попълнете каквото имате. Сверете мерната единица.</p><label class="f">Дата<input type="date" id="lb-at" max="${today}" min="${new Date(Date.now() - 360 * 864e5).toISOString().slice(0, 10)}" value="${esc(st.a.labAt || '')}"></label>
      ${LABS.map(([t, l]) => `<p class="sec-title">${t}</p><div class="ml-lb">${l.map(([k, n, u, u2]) => `<label><span>${n}</span><input data-lb="${k}" inputmode="decimal" maxlength="7" value="${own[k] ? num(own[k].v) : ''}" aria-label="${n}, ${u}">${u2 ? `<select data-lu="${k}" aria-label="Мерна единица за ${n}"><option>${u}</option><option${own[k] && own[k].u ? ' selected' : ''}>${u2}</option></select>` : `<small>${u}</small>`}</label>`).join('')}</div>`).join('')}
      <label class="tick"><input type="checkbox" id="lb-ok"><span>${st.a.sex === 'F' ? 'Съгласна' : 'Съгласен'} съм ${esc(A.cfg().brand.name)}${coached() ? (food() ? ' и специалистът ми' : ' и треньорът ми') : ''} да ${coached() ? 'ползват' : 'ползва'} изследванията за менюто ми.</span></label>
      <p class="err" id="lb-err"></p><button class="btn" data-save>Запази</button>`, async (e) => {
      if (e.target.closest('[data-why]')) { const [t, f] = WHY.labs; note(t, f()); return; }
      const b = e.target.closest('[data-save]'); if (!b) return;
      const labs = {}, err = (t) => { $('lb-err').textContent = t; };
      for (const i of document.querySelectorAll('.sheet [data-lb]')) {
        const k = i.dataset.lb, v = i.value.trim(); if (!v) continue;
        const n = Number(v.replace(',', '.')), s = document.querySelector(`.sheet [data-lu="${k}"]`), u = s && s.selectedIndex ? s.value : '', [lo, hi] = LAB_IN[k];
        if (!(n >= lo * (u ? 0.4 : 1) && n <= hi * (u === 'pg/mL' ? 1.4 : 1))) { err(`Проверете „${i.getAttribute('aria-label').split(',')[0]}“: числото не отговаря на мерната единица.`); i.focus(); return; }
        labs[k] = { v: n, ...(u ? { u } : {}) };
      }
      const at = $('lb-at').value, any = Object.keys(labs).length;
      if (any && !at) { err('Изберете датата на изследването.'); return; }
      if (!any && !st.a.labs) { err('Попълнете поне една стойност.'); return; }
      if (any && !$('lb-ok').checked) { err('Без съгласието изследванията не се запазват.'); return; }
      A.busy(b, 'Запазване…');
      const r = await A.api('POST', 'menu/intake', { ...who(), consent: true, a: { ...st.a, labs, labAt: at } }).catch(() => null);
      A.unbusy(b);
      if (!r || r.status !== 200) { err('Няма връзка. Опитайте отново.'); return; }
      const keep = Boolean(st.menu && r.d.menuAt);
      st = { ...st, ...(keep ? {} : { menu: null, menuAt: 0, known: Math.max(known(), A.menuAt()) }), at: r.d.at, a: r.d.a, stop: r.d.stop, got: Date.now() }; delete st.life;
      save('state', st); A.closeSheet(); show(r.d.stop.length ? 'day' : any ? 'look' : pg); refresh(true); A.toast(any ? 'Изследванията са запазени' : 'Изследванията са изтрити');
    });
  }
  /* the phone's own reminders for the day: each one a switch, off until turned on */
  const REM = [['meals', 'plate', '', 'Хранения', 'В удобно за Вас време'], ['water', 'drop', 'mn-blu', 'Вода', 'В 11:00, 15:00 и 18:00'], ['sleep', 'moon', 'mn-vio', 'Сън', 'В 22:15'], ['sup', 'pill', 'xf-goals', 'Добавки', 'В 9:00']];
  const remOn = () => load('rem', {});
  function openRem() {
    const o = remOn(), L = life(), slots = [...new Set(st.menu.days.flat().map((m) => m.s))].sort((a, b) => mealHour(a).localeCompare(mealHour(b)));
    A.sheet(`<h3>Напомняния</h3>${REM.filter(([k]) => k !== 'sup' || (L && L.sup && L.sup.length)).map(([k, i, c, t, x]) => `<button type="button" class="xfood mn-line ml-sw" data-rm="${k}" role="switch" aria-checked="${Boolean(o[k])}"><span class="xf-ic ${c}">${ic(i)}</span><span><b>${t}</b><small>${x}</small></span><i></i></button>${k === 'meals' ? `<div class="ml-tm${o.meals ? '' : ' hidden'}" id="ml-tm">${slots.map((m) => `<label><span>${esc(m)}</span><input type="time" data-tm="${esc(m)}" value="${mealHour(m)}"></label>`).join('')}</div>` : ''}`).join('')}`, async (e) => {
      const b = e.target.closest('[data-rm]'); if (!b) return;
      const on = b.getAttribute('aria-checked') !== 'true';
      b.setAttribute('aria-checked', on); save('rem', { ...remOn(), [b.dataset.rm]: on });
      if (b.dataset.rm === 'meals') $('ml-tm').classList.toggle('hidden', !on);
      if (A.notify) await A.notify(on);
    });
    document.querySelectorAll('.sheet [data-tm]').forEach((i) => { i.onchange = () => { if (!/^\d\d:\d\d$/.test(i.value)) { i.value = mealHour(i.dataset.tm); return; } save('times', { ...load('times', {}), [i.dataset.tm]: i.value }); draw(); if (A.notify) A.notify(false); }; });
  }
  /* what the phone repeats every day: [hour, minute, title, text] */
  function daily24() {
    if (!st || !st.menu || st.stop.length || !signed() || st.who !== A.me().phone || A.cfg().menu === 'off') return [];
    const o = remOn(), hm = (t) => t.split(':').map(Number), L = life();
    return [...(o.meals ? st.menu.days[0].map((m) => [...hm(mealHour(m.s)), m.s, 'Вижте какво има в менюто.']) : []), ...(o.water ? ['11:00', '15:00', '18:00'].map((t) => [...hm(t), 'Вода', 'Време е за чаша вода.']) : []),
      ...(o.sleep ? [[22, 15, 'Време за почивка', 'Оставете телефона и се пригответе за сън.']] : []), ...(o.sup && L && L.sup && L.sup.length ? [[9, 0, 'Добавки', 'Вижте ги в „Съвети“.']] : [])];
  }
  function openLevel(k) {
    const g = level(k), [, c, t] = LEVELS.find((x) => x[0] === k);
    const row = (x) => (typeof x === 'string' ? [x, ''] : k === 'moderate' ? [x.food, [x.amount, x.example].filter(Boolean).join('. ')] : k === 'rare' ? [x.food, `${x.frequency}, ${x.portion}. ${x.when.charAt(0).toUpperCase() + x.when.slice(1)}.`] : [x.food, x.reason]);
    A.sheet(`<h3 class="ml-t ${c}"><i></i>${t}</h3><div class="ml-v">${g.map(row).map(([n, d]) => `<div>${Art.art(n)}<span><b>${esc(cap(n))}</b>${d ? `<small>${esc(cap(d))}</small>` : ''}</span></div>`).join('')}</div>`);
  }

  /* ── „Профил“ of the app for the menu alone ── */
  const labsLine = () => line('labs', 'mn-vio', 'doc', 'Изследвания', st.a.labs ? date(Date.parse(st.a.labAt + 'T12:00:00Z')) : 'За по-точно меню и съвети');
  const extras = () => `${labsLine()}${st.menu && A.phone && A.phone() ? line('rem', 'mn-blu', 'clock', 'Напомняния', REM.filter(([k]) => remOn()[k]).map((x) => x[3]).join(', ') || 'Хранения, вода, сън') : ''}${feetHtml()}`;
  function meHtml() {
    if (!signed()) return `${head2('Профил')}${empty(0, '<button class="btn" data-mn="sign">Вход или регистрация</button>')}`;
    const a = st && st.a, t = myCoach(), last = st && st.menu && (st.menu.body || []).slice(-1)[0], y = new Date().getFullYear();
    const no = a ? [...a.intol.map((k) => [INTOL_ART[k], 'без ' + { lactose: 'лактоза', gluten: 'глутен', nuts: 'ядки', eggs: 'яйца', fish: 'риба', soy: 'соя' }[k]]), ...split(a.avoid).slice(0, 6).map((x) => [x, 'без ' + x.toLowerCase()])] : [];
    const pills = a ? [...(a.diet !== 'omni' ? [`<span>${Art.art('Спанак')}${esc(name(DIET, a.diet))}</span>`] : []), ...no.map(([x, n]) => `<span><i class="no">${Art.art(x)}</i>${esc(n)}</span>`), ...a.cond.map((x) => `<span>${ic('heart')}${esc(name(COND, x))}</span>`)].join('') : '';
    return `${head2('Профил')}<div class="card mn-card ml-me"><div class="ml-who">${face(A.me().name)}<div><b>${esc(A.me().name || '')}</b>${a ? `<small>${a.sex === 'F' ? 'Жена' : 'Мъж'}, ${y - a.by} г. · ${esc(name(GOAL, a.goal))}</small>` : ''}</div></div>
      ${a ? `<div class="mn-3k wk"><div><b>${num(a.h)}</b><small>см</small></div><div><b>${num(last ? last.w : a.w)}</b><small>кг</small></div><div><b>${a.goal === 'loss' && a.tw ? num(a.tw) : esc(a.meals)}</b><small>${a.goal === 'loss' && a.tw ? 'кг цел' : 'хранения'}</small></div></div>${pills ? `<div class="ml-p">${pills}</div>` : ''}` : ''}</div>
      ${line('ask', 'xf-goals', 'idcard', a ? 'Моите отговори' : 'Въпросник', a ? 'Промяна на храни, тегло и цел' : 'Първата стъпка към менюто')}${a && !st.stop.length ? extras() : ''}${t ? `<div class="xfood mn-line mn-w"><button type="button" class="sp-in" data-mn="coach">${face(t.n, t)}<span><b>${esc(t.n)}</b><small>Вашият специалист</small></span></button>${t.tel ? `<a class="ibtn ml-tel" href="tel:${esc(t.tel.replace(/[^\d+]/g, ''))}" aria-label="Обадете се">${ic('phone')}</a>` : ''}</div>` : ''}${talkLine()}
      ${a && A.cfg().menuMove ? line('move1', 'xf-goals', 'spark', 'Продължете в Nutriin', 'Новото приложение, с Вашите отговори') : ''}${A.getApp && A.getApp() ? line('app', 'mn-blu', 'bell', 'Приложението за телефон', 'С напомняния') : ''}${line('mine', 'mn-gry', 'user', 'Лични данни', '')}${line('about', 'mn-gry', 'info', 'Информация и помощ', '')}`;
  }
  /* the app Nutriin: what is answered here goes along (studio-platform/menu-move.js); on an iPhone — from the App Store, with the same phone and PIN */
  function moveOn() {
    const ios = A.app && /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent);
    A.sheet(`<h3>Продължете в Nutriin</h3><p>Отговорите, измерванията и изследванията Ви се пренасят. Здравето и алергиите ще потвърдите отново.</p><p class="small muted">Телефонът, съобщенията и данните от здравното приложение на телефона не се пренасят.</p><p class="err" id="mn-err"></p>${ios ? '<div id="mn-st"></div>' : '<button class="btn" data-ok>Съгласие и продължаване</button>'}`, async (e) => {
      const b = e.target.closest('[data-ok]'); if (!b) return;
      const win = A.app ? null : window.open('', '_blank'); A.busy(b, '…');
      const r = await A.api('POST', 'menu/move', who()).catch(() => null), url = r && r.status === 200 && /^https:\/\/nutriin\.app\//.test(r.d.url || '') ? r.d.url : '';
      A.unbusy(b);
      if (!url) { if (win) win.close(); $('mn-err').textContent = 'Не се получи. Опитайте отново.'; return; }
      if (win) win.location.href = url; else location.href = url;
      A.closeSheet();
    });
    if (ios) A.api('GET', 'nutriin').catch(() => null).then((r) => { const u = r && r.status === 200 && r.d && r.d.ios; if ($('mn-st')) $('mn-st').innerHTML = u ? `<a class="btn" href="${esc(u)}">Nutriin в App Store</a><p class="small muted">Влезте там със същия телефон и ПИН код.</p>` : '<p class="muted">Скоро в App Store.</p>'; });
  }
  /* the week's foods added up on the phone; what is ticked stays ticked until Monday */
  /* cooking for more people: the amounts only; the calories stay for one */
  const people = () => Math.min(6, Math.max(1, Number(load('ppl', 1)) || 1));
  const folks = () => { const n = people(); return `<div class="mn-por ml-pp"><span>Готвя за</span><button type="button" data-pp="-1"${n <= 1 ? ' disabled' : ''} aria-label="За по-малко хора">−</button><b>${n === 1 ? 'един човек' : `${['', '', 'двама', 'трима', 'четирима', 'петима', 'шестима'][n]}`}</b><button type="button" data-pp="1"${n >= 6 ? ' disabled' : ''} aria-label="За повече хора">+</button></div>`; };
  function folksTap(e, again) {
    const b = e.target.closest('[data-pp]'); if (!b) return false;
    if (!b.disabled) { save('ppl', people() + Number(b.dataset.pp)); const y = document.querySelector('.sheet').scrollTop; again(); const sh = document.querySelector('.sheet'); sh.classList.remove('swap'); sh.scrollTop = y; draw(); }
    return true;
  }
  const SHELF = ['Плодове и зеленчуци', 'Месо, риба, яйца', 'Млечни', 'Зърнени и бобови', 'Друго'];
  const cart = () => { const c = load('cart', null); return c && c.week === week() ? c.l : []; };
  function toBuy() {
    const tot = {};
    for (let d = todayIx(); d < 7; d++) for (const m of st.menu.days[d].map((_, i) => (freeIn(d, i) ? null : planned(d, i))).filter(Boolean)) for (const l of m.d) { const [n, g] = grams(l); tot[n] = (tot[n] || 0) + g * (READY[n] || 1) * people(); }
    return tot;
  }
  const bought = () => { const l = Object.keys(toBuy()), c = cart(); return [l.filter((n) => c.includes(n)).length, l.length]; };
  const bar = ([a, b]) => `<i class="mn-prog1"><em style="width:${b ? Math.round((100 * a) / b) : 0}%"></em></i>`;
  function openShop() {
    const tot = toBuy(), got = cart(), by = SHELF.map(() => []);
    const kg = (n, g) => (!g ? '' : /^Яйца$/.test(n) ? Math.ceil(g / 50) + ' бр.' : g >= 1000 ? num(Math.round(g / 100) / 10) + ' кг' : Math.ceil(g / 10) * 10 + ' г');
    Object.keys(tot).sort((a, b) => a.localeCompare(b, 'bg')).forEach((n) => by[(st.menu.shelf || {})[n] ?? 4].push(n));
    A.sheet(`<h3>Пазаруване</h3><p class="mn-k">${todayIx() === 6 ? 'За днес' : 'До неделя'} · <span id="mn-bn">${bought().join(' от ')}</span></p><div id="mn-bb">${bar(bought())}</div>${folks()}${by.map((l, i) => (l.length ? `<p class="sec-title">${SHELF[i]}</p><div class="mn-tiles">${l.map((n) =>
      `<button type="button" data-buy="${esc(n)}" aria-pressed="${got.includes(n)}">${Art.art(n)}<b>${esc(n)}</b><small>${kg(n, tot[n])}${/^(Леща|Нахут|Бял боб|Черен боб)$/.test(n) ? ' сух' + (n === 'Леща' ? 'а' : '') : ''}</small><i>${ic('check')}</i></button>`).join('')}</div>` : '')).join('')}`, (e) => {
      if (folksTap(e, openShop)) return;
      const b = e.target.closest('[data-buy]'); if (!b) return;
      const n = b.dataset.buy, l = cart(), on = !l.includes(n);
      save('cart', { week: week(), l: on ? [...l, n] : l.filter((x) => x !== n) });
      b.setAttribute('aria-pressed', on); $('mn-bn').textContent = bought().join(' от '); $('mn-bb').innerHTML = bar(bought()); draw();
    });
  }
  const seg = () => (food() || !signed() || !st || !st.a || st.stop.length ? '' : `<div class="mn-seg" role="group">${[['day', 'Меню'], ['look', 'Анализ'], ['tips', 'Съвети']].map(([k, t]) => `<button type="button" data-pg="${k}" aria-pressed="${pg === k}">${t}</button>`).join('')}</div>`);
  const head1 = (t) => `<h2 class="mn-h"><span>${t}</span><button type="button" class="ibtn" data-mn="info" aria-label="Как работи">${ic('info')}</button></h2>`;
  const SHOW = { d: ['Сьомга 150g', 'Броколи 150g', 'Картофи 140g'] };   // the picture while there is no menu yet
  function empty(n, btn, text) {
    return `<div class="card mn-card mn-empty">${n === 1 && nut() ? orb('wait') : plate(SHOW, `big${n === 1 ? ' wait' : ''}`)}<ol class="mn-steps">${[['doc', 'Въпросник'], food() && !A.cfg().xems ? ['check', 'Преглед'] : ['scale', 'Кантар'], ['plate', 'Меню']].map(([i, t], k) => `<li class="${k < n ? 'done' : k === n ? 'on' : ''}"><i>${ic(k < n ? 'check' : i)}</i>${t}</li>`).join('')}</ol>${text || ''}${btn || ''}</div>`;
  }
  function body() {
    const again = food() ? '' : line('ask', 'xf-goals', 'idcard', 'Моите отговори', '');
    if (pg === 'me') return meHtml();
    if (!signed()) return head1(title()) + empty(0, '<button class="btn" data-mn="sign">Вход или регистрация</button>');
    if (!st) return head1(title()) + empty(0, '<p class="muted">Зареждане…</p>');
    if (!st.a) return head1(title()) + empty(0, `<button class="btn" data-mn="ask">${seems() ? 'Допълнете няколко отговора' : 'Попълнете въпросника'}</button>`);
    if (st.stop.length) return `${head1(title())}<div class="policy">${ic('heart')}<div>При ${esc(st.stop.join(', '))} храненето се определя от лекар.</div></div>${st.a.labs ? labsLine() : ''}${talkLine()}${again}`;
    if (pg === 'look') return lookHtml();
    if (pg === 'tips') return tipsHtml();
    if (!st.menu) return head1('Менюто се подготвя') + seg() + empty(1, '', myCoach() ? `<p class="muted">Преглежда го ${esc(myCoach().n)}.</p>` : '') + talkLine() + (food() ? '' : feetHtml()) + again;
    const b = bought();
    const wk = weekIn(st.menu, st.menuAt).n;
    return `${head1(title() + (wk > 1 ? `<small>Седмица ${wk}</small>` : ''))}${seg()}${answered() ? talkLine() : ''}${due() ? line('week', 'mn-vio', 'spark', 'Как мина седмицата?', 'Кратък преглед и ново меню') : ''}${dayHtml()}${line('shop', '', 'cart', 'Пазаруване', b[0] ? `${b[0]} от ${b[1]}` : `${b[1]} продукта`, bar(b))}${!answered() && st.ai === undefined ? talkLine() : ''}${food() ? '' : extras()}${again}`;
  }
  const isOpen = () => document.body.classList.contains('menu-open');
  function draw() {
    if (!mounted) return;
    if (st && signed() && st.who !== A.me().phone) { KEYS.forEach((k) => { try { localStorage.removeItem(key(k)); } catch (_) {} }); st = null; }   // another client on this phone
    if (signed() && (!st || A.menuAt() > known())) refresh();
    if (A.cfg().menu === 'off' && isOpen()) document.body.classList.remove('menu-open');   // stopped for this client
    const on = A.cfg().menu !== 'off', has = st && st.menu && !st.stop.length && signed();
    $('menu-entry').classList.toggle('hidden', !on || isOpen());
    $('menu-home').classList.toggle('hidden', !on || !isOpen());
    const ms = has ? dayMeals(todayIx()) : [], at = has ? nowMeal(ms, eatenOf()) : -1, m = ms[at];
    $('menu-entry').innerHTML = `${plate(m || SHOW)}<span class="mn-t"><small>${title()}${has && due() ? '' : m ? ' · сега' : ''}</small><b>${has && due() ? 'Как мина седмицата?' : m ? esc(m.n) : has ? 'Всичко за днес е отбелязано' : st && st.a && !st.stop.length ? 'Подготвя се' : 'Меню по Вашите цели'}</b></span><span class="mn-go">${ic('chev')}</span>`;
    if (isOpen()) $('menu-home').innerHTML = body() + (food() || pg !== 'day' ? '' : line('cal', 'xf-train', 'cal', first() ? 'Запази консултация' : 'Към часовете', ''));
    if (food() && A.tabs) A.tabs();
  }
  function show(k) { if (!mounted || A.cfg().menu === 'off') return; pg = typeof k === 'string' && (k !== 'me' || food()) ? k : 'day'; A.closeSheet(); document.body.classList.add('menu-open'); draw(); window.scrollTo(0, 0); refresh(Boolean(st && ((st.menu && !st.saw && pg === 'day') || (st.a && !st.stop.length && (!life() || (pg !== 'day' && Date.now() - st.got > 6 * 3600e3))))), 30e3); }   // „Видяно“ is said only when it was opened
  function hide() { if (!isOpen() || (A.canBook && !A.canBook())) return; document.body.classList.remove('menu-open'); draw(); window.scrollTo(0, 0); }

  function onClick(e) {
    const q = (s) => e.target.closest(s);
    const go = q('[data-mn]'), d = q('[data-day]'), m = q('[data-meal]'), eat = q('[data-eat]');
    if (go) { ({ ask: openAsk, sign: A.signIn, cal: hide, info: showInfo, shop: openShop, week: openWeek, feet: openFeet, chat: openChat, talk: openTalk, photo: openPhoto, mine: A.openMe, coach: openCoach, move1: moveOn, about: A.info, app: A.getApp && A.getApp(), move: openMove, labs: openLabs, rem: openRem, else: openElse })[go.dataset.mn](); return; }
    const p = q('[data-pg]'), why = q('[data-why]'), lv = q('[data-lv]'), q1 = q('[data-q1]');
    if (p) { show(p.dataset.pg); return; }
    if (why) { const [t, f] = WHY[why.dataset.why]; note(t, f()); return; }
    if (lv) { openLevel(lv.dataset.lv); return; }
    const hd = q('[data-hd]'), su = q('[data-su]'), px = q('[data-px]');
    if (hd) { const x = life().hard[Number(hd.dataset.hd)]; note(x.t, `<p>${esc(x.x)}</p>`); return; }
    if (px) { save('plus', { day: A.todayYmd(), l: plus().filter((_, i) => i !== Number(px.dataset.px)) }); setEaten(eatenOf()); draw(); return; }
    if (q('[data-so]')) { save('sos', A.todayYmd()); draw(); return; }
    if (su) { const x = life().sup[Number(su.dataset.su)]; note(x.n, `<p>${esc(x.x)}</p><p><b>${esc(x.d)}</b><br>${esc(x.t.charAt(0).toUpperCase() + x.t.slice(1))}</p><p class="small muted">Преди прием попитайте лекар или фармацевт.</p>`); return; }
    if (q1) { const x = life().q.find((y) => y.c === q1.dataset.q1); note(x.n, `<p>Менюто осигурява около ${x.p}% от препоръчителното количество.</p><p>${esc(x.t)}</p>`); return; }
    const dq = q('[data-dq]');
    if (dq) { dailyTap(dq.dataset.dq, dq.dataset.v); return; }
    if (d) { day = Number(d.dataset.day) === todayIx() ? -1 : Number(d.dataset.day); draw(); return; }
    if (eat) {
      const i = Number(eat.dataset.eat), l = eatenOf(), on = !l.includes(i);
      if (!on && own()[i]) { const o = own(); delete o[i]; save('own', { day: A.todayYmd(), l: o }); }   // not eaten after all: the menu's dish is back
      setEaten(on ? [...l, i] : l.filter((x) => x !== i)); if (A.haptic) A.haptic(); draw();
      if (on) { const b = document.querySelector(`[data-eat="${i}"]`); if (b) b.classList.add('pop'); }
      return;
    }
    if (m) openMeal(...m.dataset.meal.split('.').map(Number));
  }
  /* the app's own (i) window: every explanation lives there, not on the screen */
  function note(title, html) {
    const w = document.createElement('div');
    w.className = 'imodal';
    w.innerHTML = `<div class="imodal-card" role="dialog" aria-modal="true"><h4>${esc(title)}</h4>${html}<button class="btn" data-ix>Разбрах</button></div>`;
    w.addEventListener('click', (e) => { if (e.target === w || e.target.closest('[data-ix]')) w.remove(); });
    document.body.appendChild(w);
    w.querySelector('[data-ix]').focus();
  }
  const showInfo = () => note(A.cfg().menuName || 'Моето меню', `<p>Попълвате въпросник, а специалистът одобрява менюто и го изпраща тук.</p>
    <p>Калориите се изчисляват по пол, възраст, ръст, тегло и движение. Ястията се подбират според целта Ви и храните, които избягвате.</p>
    <p>Всяка седмица има кратък преглед. Според отговорите, теглото и отметките Ви се съставя следващото меню. Дните с гиричка са ${food() ? 'дните със спорт' : 'тренировъчните Ви дни'}.</p>
    <p>„Готово“ означава теглото след готвене. В „Пазаруване“ количествата са за суров продукт.</p>
    <p>Менюто е примерно и не е лечение. При заболяване, прием на лекарства или тежка алергия се посъветвайте първо с лекар.</p>
    <p class="small muted">Източници: <a href="https://pubmed.ncbi.nlm.nih.gov/2305711/" target="_blank" rel="noopener">Mifflin–St Jeor, 1990</a> · <a href="https://ncpha.government.bg" target="_blank" rel="noopener">НЦОЗА</a></p>`);

  /* ── one dish: the plate, what goes in it, how it is made, the others ── */
  const things = (m, n1 = 1) => `<div class="mn-tiles see">${m.d.map((l) => { const [n, g, y] = grams(l), x = y.replace(/(\d+) яйц[еа]/, (_, c) => `${c * n1} ${c * n1 === 1 ? 'яйце' : 'яйца'}`); return `<div>${Art.art(n)}<b>${esc(n)}</b><small>${g ? g * n1 + ' г' : ''}${READY[n] ? ' готово' : ''}${esc(x.replace(/^\s*—\s*/, ' · '))}</small></div>`; }).join('')}</div>`;
  const recipe = (m) => (m.r && m.r.length ? `<p class="sec-title">Приготвяне${m.t ? ` · ${esc(m.t)} мин` : ''}</p><div class="nf-day mn-rec">${m.r.map((x, i) => `<div><i class="ico">${i + 1}</i><span>${esc(x)}</span></div>`).join('')}</div>` : '') + (m.tip ? `<div class="mn-note">${ic('spark')}<span>${esc(m.tip)}</span></div>` : '');
  const head = (m) => `<div class="mn-dish">${plate(m, 'big')}<small>${esc(m.s)}</small><h3>${esc(m.n)}</h3><div class="mn-kpi"><div><b>${thou(m.k)}</b><small>kcal</small></div>${MAC.map(([n], k) => `<div class="m${k}"><b>${Math.round(m.m[k])} г</b><small>${n}</small></div>`).join('')}</div></div>`;
  const others = (l, t) => (l.length ? `<p class="sec-title">${t}</p><div class="mn-car">${l.map(([x, j]) => `<button type="button" data-alt="${j}">${plate(x)}<b>${esc(x.n)}</b><small>${thou(x.k)} kcal</small></button>`).join('')}</div>` : '');
  function openMeal(d, i) {
    const base = st.menu.days[d][i], m = mealAt(d, i), now = m.own ? -2 : swaps()[d + '.' + i] ?? -1;
    if (freeIn(d, i) && !m.own) { openFree(d, i, base); return; }
    dishSheet(d, i, base, m, now);
  }
  function openFree(d, i, base) {
    const sat = d === 5, can = st.menu.days[5].some((m) => m.s === 'Обяд');
    A.sheet(`<div class="mn-dish"><span class="xf-ic xf-goals ml-fr">${ic('gift')}</span><h3>Свободно хранене</h3><p class="muted">Хапнете каквото Ви се яде. Една порция, без да броите калориите.</p></div>${can ? `${T('Ден')}<div class="xchips">${[['sat', 'Събота'], ['sun', 'Неделя']].map(([k, t]) => `<button type="button" class="xchip" data-fd="${k}" aria-pressed="${(k === 'sat') === sat}">${t}</button>`).join('')}</div>` : ''}<button type="button" class="btn sec" data-dish>Ястие от менюто</button>`, (e) => {
      const f = e.target.closest('[data-fd]');
      if (f) { save('free', f.dataset.fd); A.closeSheet(); day = f.dataset.fd === 'sat' ? 5 : 6; if (day === todayIx()) day = -1; draw(); A.toast(f.dataset.fd === 'sat' ? 'Свободното хранене е в събота' : 'Свободното хранене е в неделя'); return; }
      if (e.target.closest('[data-dish]')) dishSheet(d, i, base, mealAt(d, i), swaps()[d + '.' + i] ?? -1);
    });
  }
  function dishSheet(d, i, base, m, now) {
    A.sheet(`${head(m)}${m.quick ? '' : folks() + things(m, people()) + recipe(m)}${others([base, ...base.alt].map((x, j) => [x, j - 1]).filter(([, j]) => j !== now), 'Друго ястие')}`, (e) => {
      if (folksTap(e, () => dishSheet(d, i, base, m, now))) return;
      const b = e.target.closest('[data-alt]');
      if (!b) return;
      const s = swaps(), j = Number(b.dataset.alt);
      if (m.own) { const o = own(); delete o[i]; save('own', { day: A.todayYmd(), l: o }); setEaten(eatenOf()); }
      if (j < 0) delete s[d + '.' + i]; else s[d + '.' + i] = j;
      save('swap', s); draw(); dishSheet(d, i, base, mealAt(d, i), j);
    });
  }

  /* ── the questionnaire: five short steps, kept on the phone until it is sent ── */
  let q = null, step = 0, tried = false, agree = false;
  const FULL = ['about', 'goal', 'eat', 'avoid', 'sleep', 'hab', 'health'], SHORT = ['known', 'food', 'sleep', 'hab', 'health'];
  const HEAD = { about: 'За Вас', goal: 'Цел и движение', eat: 'Хранене', avoid: 'Храни, които избягвате', known: 'Вече знаем за Вас', food: 'Хранене', sleep: 'Сън и вода', hab: 'Навици', health: 'Здраве' };
  let steps = FULL, src = {}, shut = {};   // src: where a known answer comes from; shut: the known ones, shown as a row until the client wants to change them
  /* what the studio already has is not asked again: the profile (here or in the studio's XEMS), the scale, the hours that were held */
  async function knownOf() {
    const X = window.Xems, wait = (p) => Promise.race([Promise.resolve(p).catch(() => null), new Promise((ok) => setTimeout(() => ok(null), 4000))]);
    const [p0, w] = await Promise.all([X && X.known ? wait(X.known()) : null, signed() ? wait(A.api('POST', 'menu/known', who())) : null]);
    const p = p0 || (X && X.profile ? X.profile() : null) || {}, sv = w && w.status === 200 ? w.d : {}, sc = sv.w ? sv : null, from = {};   // sv: what was measured and written down in the studio
    const gs = p.goals && p.goals.length ? p.goals : [p.goal], goal = gs.includes('fat') || gs.includes('belly') ? 'loss' : gs.includes('muscle') ? 'muscle' : '';
    const D28 = Date.now() - 28 * 864e5, held = new Set(A.mine().filter((h) => h.status === 'done' && A.zonedMs(h.time.slice(0, 10), h.time.slice(11), A.tz()) > D28).map((h) => h.time.slice(0, 10))).size / 4;
    const by = held >= 4.5 ? '5' : held >= 2.5 ? '3' : held >= 0.5 ? '1' : '', said = { mid: '1', high: '3' }[p.fit] || '', sport = by > said ? by : said;
    if (by && sport === by) from.sport = 'По часовете Ви в студиото';
    if (sc) from.w = food() ? `Измерено на ${date(sc.t)}` : `От кантара, ${date(sc.t)}`;
    const a = { sex: p.sex || sv.sex || '', by: p.by || sv.by || '', h: p.h || sv.h || '', w: (sc && sc.w) || p.w || '', goal, sport, move: (p.cond || []).includes('desk') ? 'low' : '', diet: p.diet || '', intol: p.intol || [],
      cond: [...(p.fcond || []), ...(p.contra || []), ...(p.cond || [])].filter((c, i, l) => COND.some((x) => x[0] === c) && l.indexOf(c) === i) };
    if (a.goal && !applies(a.goal, a)) a.goal = '';
    return { a, from };
  }
  const given = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v != null && !(Array.isArray(v) && !v.length)));
  const seems = () => { const p = window.Xems && window.Xems.profile ? window.Xems.profile() : null; return Boolean(p && p.sex && p.by && p.h); };   // a profile that only needs a few more answers
  let opening = false;
  async function openAsk() {
    if (opening) return;
    opening = true;
    const b = document.querySelector('#menu-home [data-mn=ask].btn'), t = b && b.innerHTML;
    if (b) A.busy(b, 'Зареждане…');
    let k = { a: {}, from: {} };
    try { if (st && Date.now() - st.got > 60e3) await refresh(false, 60e3); k = await knownOf(); } catch (_) { /* the questions are asked */ }   // the trainers as they are now, too
    opening = false;
    if (b && b.isConnected) { A.unbusy(b); b.innerHTML = t; }
    const had = (st && st.a) || null;
    q = { intol: [], cond: [], ...k.a, ...(had || {}), ...given(load('draft', {})) };
    steps = !had && !aboutMiss() ? SHORT : FULL;
    src = Object.fromEntries(Object.entries(k.from).filter(([x]) => q[x] === k.a[x]));
    shut = steps === SHORT ? { about: true, w: true, goal: Boolean(q.goal), move: Boolean(q.move), sport: Boolean(q.sport), diet: Boolean(q.diet) } : {};
    step = 0; tried = false; agree = false; drawAsk();
  }
  const chips = (k, list, many) => `<div class="xchips">${list.filter((o) => applies(o[0], q)).map(([v, t]) => `<button type="button" class="xchip" data-k="${k}" data-v="${v}"${many ? ' data-m="1"' : ''} aria-pressed="${many ? (q[k] || []).includes(v) : String(q[k] ?? '') === v}">${k === 'intol' ? Art.art(INTOL_ART[v]) : k === 'want' ? Art.art(WANT_ART[v]) : ''}${t}</button>`).join('')}</div>`;
  const BELL = '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 6.500v11M17 6.500v11M3.500 9.500v5M20.500 9.500v5M7 12h10"/></svg>';
  const SEAT = '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="4.500" r="2"/><path d="M8.500 9v6h6l1.500 5M12 11.500h-3.500M5 9v9.500h6"/></svg>';
  const LOOK = { goal: { loss: ['xf-goals', ic('fire')], keep: ['xf-body', ic('scale')], muscle: ['mn-vio', BELL], health: ['', ic('heart')] }, hard: { none: ['', ic('check')], time: ['xf-goals', ic('clock')], big: ['xf-body', ic('plate')], same: ['mn-vio', ic('swap')], gut: ['mn-gry', ic('heart')] }, move: { low: ['mn-gry', SEAT], mid: ['xf-body', ic('steps')], high: ['xf-goals', ic('bolt')] } };
  const DISH = { omni: ['Сьомга 9g', 'Ориз 9g', 'Домати 9g'], vegetarian: ['Яйца 9g', 'Сирене 9g', 'Броколи 9g'], vegan: ['Нахут 9g', 'Моркови 9g', 'Спанак 9g'] };
  const pics = (k, list) => `<div class="mn-opt n${list.filter((o) => applies(o[0], q)).length}">${list.filter((o) => applies(o[0], q)).map(([v, t]) => `<button type="button" data-k="${k}" data-v="${v}" aria-pressed="${q[k] === v}">${DISH[v] ? plate({ d: DISH[v] }) : `<span class="xf-ic ${LOOK[k][v][0]}">${LOOK[k][v][1]}</span>`}<b>${t}</b></button>`).join('')}</div>`;
  const WANT_ART = { sweet: 'Десерт', dough: 'Хляб', burger: 'Бургер', salty: 'Чипс' };
  const INTOL_ART = { lactose: 'Мляко', gluten: 'Хляб', nuts: 'Орехи', eggs: 'Яйца', fish: 'Риба', soy: 'Тофу' };
  const field = (k, t, o = '') => `<label class="f">${t}<input data-f="${k}" value="${esc(typeof q[k] === 'number' ? num(q[k]) : q[k] || '')}" ${o}></label>`;
  const coached = () => Boolean(st && (st.trainer || st.team));
  const T = (t) => `<p class="mn-q">${t}</p>`;
  const Q = {
    sex: () => `${T('Пол')}${chips('sex', [['F', 'Жена'], ['M', 'Мъж']])}`,
    by: () => field('by', 'Година на раждане', 'inputmode="numeric" maxlength="4" placeholder="1985"'), h: () => field('h', 'Ръст, см', 'inputmode="numeric" maxlength="3" placeholder="170"'),
    w: () => field('w', 'Тегло, кг', 'inputmode="decimal" maxlength="5" placeholder="70"'),
    goal: () => `${T('Цел')}${pics('goal', GOAL)}`, tw: () => (q.goal === 'loss' ? field('tw', 'Желано тегло, кг (по желание)', 'inputmode="decimal" maxlength="5"') : ''),
    move: () => `${T('Движение през деня')}${pics('move', MOVE)}`, sport: () => (food() ? `${T('Спорт през седмицата')}${chips('sport', [['0', 'Не спортувам'], ...SPORT.slice(1)])}` : `${T('Тренировки седмично')}${chips('sport', SPORT)}`),
    eat: () => `${T('Закусвате ли?')}${chips('breakfast', [['true', 'Да'], ['false', 'Не']])}${T('Хранения на ден')}${chips('meals', places(q.breakfast))}`, diet: () => `${T('Режим')}${pics('diet', DIET)}`,
    avoid: () => `${T('Непоносимост или алергия')}${chips('intol', INTOL, true)}${field('avoid', 'Други храни, които не ядете', 'maxlength="200" placeholder="напр. гъби, черен дроб"')}${field('loves', 'Любими храни (по желание)', 'maxlength="200"')}`,
  };
  /* a known answer: one row, a tap opens its question in the same place */
  const SPORT_ROW = { 0: 'Без тренировки', 1: '1–2 тренировки седмично', 3: '3–4 тренировки седмично', 5: '5 и повече тренировки седмично' };
  const ROW = { about: ['xf-body', 'user', () => `${name([['F', 'Жена'], ['M', 'Мъж']], q.sex)}, ${new Date().getFullYear() - q.by} г., ${q.h} см`, () => 'От профила Ви'], w: ['xf-body', 'scale', () => `${num(q.w)} кг`, () => src.w || 'Тегло от профила Ви'],
    goal: [() => LOOK.goal[q.goal], '', () => name(GOAL, q.goal), () => 'Цел'], move: [() => LOOK.move[q.move], '', () => name(MOVE, q.move), () => 'Движение през деня'], sport: ['xf-train', 'cal', () => (food() ? { 0: 'Без спорт', 1: 'Спорт 1–2 пъти седмично', 3: 'Спорт 3–4 пъти седмично', 5: 'Спорт 5 и повече пъти седмично' } : SPORT_ROW)[q.sport], () => src.sport || 'От профила Ви'], diet: ['', 'plate', () => name(DIET, q.diet), () => 'Режим на хранене'] };
  const row = (k) => `<button type="button" class="xfood mn-line mn-kn" data-e="${k}" aria-label="Промени: ${esc(ROW[k][2]())}"><span class="xf-ic ${typeof ROW[k][0] === 'function' ? ROW[k][0]().join('">') : `${ROW[k][0]}">${ic(ROW[k][1])}`}</span><span><b>${esc(ROW[k][2]())}</b><small>${esc(ROW[k][3]())}</small></span>${ic('pen')}</button>`;
  const askHtml = () => ({
    about: () => `${Q.sex()}<div class="mn-3">${Q.by()}${Q.h()}${Q.w()}</div>`,
    goal: () => `${Q.goal()}${Q.tw()}${Q.move()}${Q.sport()}`,
    eat: () => Q.eat() + Q.diet(), avoid: Q.avoid,
    known: () => { const ask = { about: () => `${Q.sex()}<div class="mn-2f">${Q.by()}${Q.h()}</div>`, w: Q.w, goal: Q.goal, move: Q.move, sport: Q.sport, diet: Q.diet }, ks = Object.keys(ask);
      return `<div class="mn-kns">${ks.filter((k) => shut[k]).map(row).join('')}</div>${ks.filter((k) => !shut[k] && k !== 'diet').map((k) => ask[k]()).join('')}${!shut.diet && shut.diet0 ? Q.diet() : ''}${Q.tw()}`; },
    food: () => `${Q.eat()}${!shut.diet && !shut.diet0 ? Q.diet() : ''}${Q.avoid()}`,
    sleep: () => `${T('Колко спите?')}${chips('sleep', SLEEP)}${T('Будите ли се през нощта?')}${chips('wake', [['true', 'Да'], ['false', 'Не']])}${T('Напрежение в ежедневието')}${chips('stress', STRESS)}${T('Колко вода пиете на ден?')}${chips('water', WATER)}`,
    hab: () => `<p class="muted mn-sm">Отбележете само каквото важи за Вас.</p>${T('Какво Ви се яде най-често?')}${chips('want', WANT, true)}${T('Кога Ви се яде, без да сте гладни?')}${chips('trig', TRIG, true)}${T('Кое важи за Вас?')}${chips('hab', HAB, true)}`,
    health: () => `${T('Имате ли някое от тези състояния?')}${chips('cond', COND, true)}${field('meds', 'Лекарства, които приемате', 'maxlength="200" placeholder="Оставете празно, ако не приемате"')}${field('note', 'Нещо друго, което е важно да знаем (по желание)', 'maxlength="300"')}
      <label class="tick"><input type="checkbox" id="mn-ok" ${agree ? 'checked' : ''}><span>Съгласен съм ${esc(A.cfg().brand.name)}${coached() ? (food() ? ' и специалистът ми' : ' и треньорът ми') : ''} да ${coached() ? 'ползват' : 'ползва'} тези отговори и измерванията ми, включително за здравето ми, за менюто.</span></label>`,
  })[steps[step]]();
  const AGREE = () => (q.sex === 'F' ? 'Съгласна' : 'Съгласен');
  function collect() {
    document.querySelectorAll('.sheet [data-f]').forEach((i) => { q[i.dataset.f] = i.value.trim(); });
    for (const k of ['by', 'h', 'w', 'tw']) if (q[k] !== undefined) { const n = Number(String(q[k]).replace(',', '.')); q[k] = n > 0 ? n : ''; }
    const ok = $('mn-ok'); if (ok) agree = ok.checked;
    for (const k of ['intol', 'cond']) q[k] = (q[k] || []).filter((x) => applies(x, q));   // what no longer fits the person is not kept
    if (q.goal && !aboutMiss() && !applies(q.goal, q)) { q.goal = ''; shut.goal = false; }   // a half-typed weight takes no goal away
    if (q.breakfast === false && q.meals === '5') q.meals = '4';
    save('draft', q);
  }
  const aboutMiss = () => { const y = new Date().getFullYear(); return !q.sex ? 'Изберете пол.' : !(q.by >= y - 95 && q.by <= y - 10) ? 'Проверете годината на раждане.' : y - q.by < 18 ? 'Менюто е за хора над 18 години.' : !(q.h >= 130 && q.h <= 220) ? 'Проверете ръста.' : !(q.w >= 35 && q.w <= 250) ? 'Проверете теглото.' : ''; };
  const goalMiss = () => { const lo = Math.ceil(18.5 * (q.h / 100) ** 2); return !q.goal ? 'Изберете цел.' : q.goal === 'loss' && q.tw && !(q.tw >= lo && q.tw <= q.w) ? `Желаното тегло е между ${lo} и ${num(q.w)} кг.` : !q.move ? 'Изберете колко се движите през деня.' : !q.sport ? food() ? 'Изберете колко спортувате.' : 'Изберете колко тренирате.' : ''; };
  const eatMiss = () => (typeof q.breakfast !== 'boolean' ? 'Отбележете дали закусвате.' : !q.meals ? 'Изберете колко пъти се храните.' : !q.diet ? 'Изберете режим.' : '');
  const missing = () => ({ about: aboutMiss, goal: goalMiss, known: () => aboutMiss() || goalMiss(), eat: eatMiss, food: eatMiss,
    sleep: () => (!q.sleep ? 'Изберете колко спите.' : typeof q.wake !== 'boolean' ? 'Отбележете дали се будите през нощта.' : !q.stress ? 'Изберете колко напрежение имате.' : !q.water ? 'Изберете колко вода пиете.' : ''),
    health: () => (!agree ? 'Без съгласието менюто не може да се състави.' : '') }[steps[step]] || (() => ''))();
  function drawAsk() {
    const last = step === steps.length - 1;
    A.sheet(`<div class="mn-prog" aria-hidden="true">${steps.map((_, i) => `<i class="${i <= step ? 'on' : ''}"></i>`).join('')}</div><h3>${HEAD[steps[step]]}</h3>${askHtml().replace('Съгласен съм', AGREE() + ' съм')}
      <p class="err" id="mn-err">${tried ? missing() : ''}</p><div class="mn-nav">${step ? '<button class="btn sec" data-q="back">Назад</button>' : ''}<button class="btn" data-q="next">${last ? 'Изпрати' : 'Напред'}</button></div>`, askClick);
    document.querySelector('.sheet').oninput = () => { $('mn-err').textContent = ''; };   // being corrected: the message goes
  }
  async function askClick(e) {
    const c = e.target.closest('[data-k]'), b = e.target.closest('[data-q]'), kn = e.target.closest('[data-e]');
    if (kn) { collect(); const k = kn.dataset.e; shut[k] = false; if (k === 'diet') shut.diet0 = true; collectKeep(); return; }
    if (c) {
      collect();
      const { k, v, m } = c.dataset;
      if (m) q[k] = (q[k] || []).includes(v) ? q[k].filter((x) => x !== v) : [...(q[k] || []), v];
      else q[k] = k === 'breakfast' || k === 'wake' ? v === 'true' : v;
      collectKeep(); return;
    }
    if (!b) { if (e.target.id === 'mn-ok') $('mn-err').textContent = ''; return; }
    collect();
    if (b.dataset.q === 'back') { step--; tried = false; drawAsk(); return; }
    const miss = missing();
    if (miss) { tried = true; if (steps[step] === 'known') collectKeep(); else $('mn-err').textContent = miss; return; }   // another weight may open another question
    tried = false;
    if (step < steps.length - 1) { step++; drawAsk(); return; }
    A.busy(b, 'Изпращане…');
    const f = await readFeet(6 * 3600e3);
    const r = await A.api('POST', 'menu/intake', { ...who(), ...(f ? { health: f } : {}), consent: true, a: q }).catch(() => null);
    A.unbusy(b);
    if (!r || r.status !== 200) { $('mn-err').textContent = r && r.status === 401 ? 'Влезте отново в профила си и опитайте пак.' : 'Няма връзка. Отговорите са запазени на телефона. Опитайте отново.'; return; }
    const keep = Boolean(st && st.menu && r.d.menuAt);   // something new that is not eaten: the menu the client had is taken back
    st = { ...(st || { who: A.me().phone }), ...(keep ? {} : { menu: null, menuAt: 0, known: Math.max(st ? known() : 0, A.menuAt()) }), at: r.d.at, a: r.d.a, stop: r.d.stop, trainer: r.d.trainer || '', got: Date.now() };
    delete st.life;   // „Анализ“ and „Съвети“ are made again from the new answers
    save('state', st); save('draft', {});
    if (window.Xems && window.Xems.learn) window.Xems.learn(r.d.a);   // what is known here is known to the trainings too
    A.closeSheet(); if (pg !== 'day') show('day'); else draw();
    if (st.stop.length || keep) A.toast(st.stop.length ? 'Отговорите са запазени' : 'Изпратено'); else making();
    if (!st.stop.length) { refresh(true); if (A.notify) A.notify(); }
  }
  function collectKeep() {   // the same step again, without jumping to its top
    for (const k of ['intol', 'cond']) q[k] = (q[k] || []).filter((x) => applies(x, q));
    if (q.breakfast === false && q.meals === '5') q.meals = '4';
    save('draft', q);
    const sh = document.querySelector('.sheet'), y = sh ? sh.scrollTop : 0;
    drawAsk(); if (sh) { sh.classList.remove('swap'); sh.scrollTop = y; }
  }

  /* ── the week: three short steps; what the scale, the booked hours and the ticks already say is not asked ── */
  const HARD = [['none', 'Нищо'], ['time', 'Готвенето отнема време'], ['big', 'Големи порции'], ['same', 'Еднообразни ястия'], ['gut', 'Тежест или подуване']];
  const ADH = [['all', 'Почти всички'], ['most', 'Повечето'], ['half', 'Около половината'], ['few', 'Малко']];
  const OFTEN = [['1', 'Рядко'], ['2', 'Понякога'], ['3', 'Често']], POWER = [['1', 'Добра'], ['2', 'Средна'], ['3', 'Ниска']], WORK = [['0', 'Нито една'], ['1', '1'], ['2', '2'], ['3', '3 и повече']];
  let wk = null;   // what is known: { w, t, was, count, eaten }
  /* how much of the week was eaten, by the ticks */
  function ticked() {
    const from = A.zonedParts ? A.zonedParts(weekIn(st.menu, st.menuAt).at, A.tz()).ymd : '', l = Object.entries(load('log', {})).filter(([d, [n, , all]]) => d >= from && d !== A.todayYmd() && (n || all)).slice(-7).map((x) => x[1]);
    /* what was eaten besides counts against the week by its size: food as big as a meal takes one meal away; a bite does not */
    const one = sum(st.menu.days.flat(), (m) => m.k) / st.menu.days.flat().length, kept = sum(l, (x) => Math.max(0, x[0] - ((x[3] || 0) > 100 ? x[3] / one : 0)));
    return { days: l.length, pct: Math.round((100 * kept) / (sum(l, (x) => x[1]) || 1)), out: l.length ? Math.round(sum(l, (x) => x[3] || 0) / l.length / 10) * 10 : 0 };
  }
  async function openWeek(e) {
    const b = document.querySelector('[data-mn=week]');
    if (b) b.disabled = true;
    const r = await A.api('POST', 'menu/week', { ...who(), look: true }).catch(() => null);
    if (b) b.disabled = false;
    if (!r || r.status !== 200) { if (r && r.status === 409) refresh(true); else A.toast('Няма връзка. Опитайте отново.'); return; }
    if (r.d.next) { refresh(true); return; }
    const f = await readFeet(6 * 3600e3), from = new Date(Date.parse(A.todayYmd() + 'T12:00:00Z') - 7 * 864e5).toISOString().slice(0, 10);
    const pw = !r.d.w && f && f.w && Date.now() - f.wt < 4 * 864e5 ? { w: f.w, t: f.wt, mine: true } : {};   // no weigh-in in the studio: the phone's own
    wk = { ...r.d, ...pw, feet: f, felt: Object.entries(days()).filter(([d, x]) => d > from && x.e).length >= 4, eaten: ticked() }; q = { w: '', waist: '', drop: '', note: '' }; step = 0; drawWeek();
  }
  const knows = () => wk.eaten.days >= 4;
  const weekHtml = () => [
    () => `${wk.w ? `<div class="mn-big"><b>${num(wk.w)}<small>кг</small></b>${Math.abs(wk.w - wk.was) >= 0.1 ? `<em>${delta(wk.w - wk.was)} кг</em>` : ''}<span>${ic('scale')}${wk.mine ? 'От телефона, ' : food() ? 'Измерено на ' : 'От кантара, '}${date(wk.t)}</span></div>` : field('w', 'Тегло сутрин, кг (по желание)', `inputmode="decimal" maxlength="5" placeholder="${num(wk.was)}"`)}
      ${['loss', 'muscle'].includes(st.a.goal) ? field('waist', 'Талия, см (по желание)', 'inputmode="decimal" maxlength="5"') : ''}
      ${wk.count ? `<div class="mn-known"><span class="xf-ic xf-train">${BELL}</span><b>${wk.count}</b><span>${wk.count === 1 ? 'тренировка' : 'тренировки'} в студиото</span></div>` : st.a.goal === 'muscle' ? T('Силови упражнения тази седмица') + chips('work', WORK) : ''}`,
    () => `${knows() ? `<div class="mn-known"><span class="xf-ic">${ic('check')}</span><b>${wk.eaten.pct}%</b><span>от храненията по менюто</span></div>` : T('Колко от храненията бяха по менюто?') + chips('adh', ADH)}
      ${T('Колко често огладнявахте между храненията?')}${chips('hunger', OFTEN)}${wk.felt ? '' : T('Каква беше енергията Ви?') + chips('energy', POWER)}`,
    () => `${T('Кое беше най-трудно?')}${pics('hard', HARD)}${field('drop', 'Продукт, който да отпадне (по желание)', 'maxlength="80" placeholder="напр. тиквички"')}${field('note', 'Нещо друго, което е важно да знаем (по желание)', 'maxlength="300"')}
      <button type="button" class="mn-lnk" data-q="health">${ic('heart')}Нова алергия, заболяване или лекарство</button>`,
  ][step]();
  const WEEK = ['Тяло', 'Как мина седмицата?', 'Следващата седмица'];
  function weekMiss() {
    if (step === 0) return q.w && !(q.w >= 35 && q.w <= 250) ? 'Проверете теглото.' : q.waist && !(q.waist >= 40 && q.waist <= 200) ? 'Проверете талията.' : '';
    if (step === 1) return !knows() && !q.adh ? 'Отбележете колко от храненията бяха по менюто.' : !q.hunger ? 'Отбележете колко често огладнявахте.' : !q.energy && !wk.felt ? 'Отбележете каква беше енергията.' : '';
    return !q.hard ? 'Изберете кое беше най-трудно.' : '';
  }
  function weekCollect() {
    document.querySelectorAll('.sheet [data-f]').forEach((i) => { const k = i.dataset.f, v = i.value.trim(); q[k] = k === 'w' || k === 'waist' ? (v ? Number(v.replace(',', '.')) || -1 : '') : v; });
  }
  function drawWeek(msg) {
    A.sheet(`<div class="mn-prog n3" aria-hidden="true">${WEEK.map((_, i) => `<i class="${i <= step ? 'on' : ''}"></i>`).join('')}</div><h3>${WEEK[step]}</h3>${weekHtml()}
      <p class="err" id="mn-err">${msg || ''}</p><div class="mn-nav">${step ? '<button class="btn sec" data-q="back">Назад</button>' : ''}<button class="btn" data-q="next">${step === 2 ? 'Готово' : 'Напред'}</button></div>`, weekClick);
    document.querySelector('.sheet').oninput = () => { $('mn-err').textContent = ''; };
  }
  async function weekClick(e) {
    const c = e.target.closest('[data-k]'), b = e.target.closest('[data-q]');
    if (!c && !b) return;
    weekCollect();
    if (c) { q[c.dataset.k] = c.dataset.v; const sh = document.querySelector('.sheet'), y = sh.scrollTop; drawWeek(); sh.classList.remove('swap'); sh.scrollTop = y; return; }
    if (b.dataset.q === 'health') { openAsk(); return; }
    if (b.dataset.q === 'back') { step--; drawWeek(); return; }
    const miss = weekMiss();
    if (miss) { $('mn-err').textContent = miss; return; }
    if (step < 2) { step++; drawWeek(); return; }
    A.busy(b, 'Настройване…');
    const r = await A.api('POST', 'menu/week', { ...who(), a: { ...q, eaten: wk.eaten }, swaps: swaps(), daily: daily(), ...(wk.feet ? { health: wk.feet } : {}) }).catch(() => null);
    A.unbusy(b);
    if (!r || r.status !== 200) {
      if (r && r.status === 409) { A.closeSheet(); refresh(true); A.toast('Менюто вече е обновено.'); return; }
      $('mn-err').textContent = r && r.status === 422 ? 'Менюто не може да се състави без този продукт. Изтрийте го и опитайте отново.' : r && r.status === 401 ? 'Влезте отново в профила си и опитайте пак.' : 'Няма връзка. Опитайте отново.'; return;
    }
    const v = r.d.rev;
    if (r.d.next) { st.next = true; save('state', st); }
    await refresh(true); draw();
    if (v) A.sheet(`<div class="mn-dish mn-done">${nut() ? orb('up') : `<span class="mn-okb">${ic('check')}</span>`}<h3>${esc(v.h)}</h3><p>${esc(v.t)}</p>${v.c.length ? `<span class="mn-tags">${v.c.map((x) => `<em>${esc(x)}</em>`).join('')}</span>` : ''}</div>${r.d.next ? '<p class="muted mn-ctr">Ще получите известие, когато менюто е готово.</p>' : ''}<button class="btn" data-go>${r.d.next ? 'Готово' : 'Вижте менюто'}</button>`, (x) => { if (x.target.closest('[data-go]')) { A.closeSheet(); window.scrollTo(0, 0); } });
    else A.closeSheet();
  }
  /* the phone's own reminder, seven days after the menu began (studio.html sets it with the others) */
  function reminder(now) {
    if (!st || !st.menu || st.next || st.stop.length || !signed() || st.who !== A.me().phone || A.cfg().menu === 'off') return null;
    const at = A.zonedMs(A.zonedParts(weekIn(st.menu, st.menuAt).at + 7 * 864e5, A.tz()).ymd, '10:00', A.tz());
    return at > now + 30e3 ? { at, title: 'Как мина седмицата?', body: 'Отговорете на няколко въпроса за новото меню.' } : null;
  }

  /* ── „Станете специалист“: a short application, the owner answers it ── */
  const KINDS = { food: 'Специалист по хранене', nutri: 'Нутриционист', diet: 'Диетолог', doctor: 'Лекар', trainer: 'Треньор', physio: 'Кинезитерапевт', coach: 'Здравен консултант' };   // the same as ROLES in specialist.js
  function apply() {
    const n = esc(A.cfg().brand.name), f = (id, t, more) => `<label class="f">${t}<input id="sa-${id}" ${more}></label>`;
    A.sheet(`<h3>Станете специалист в ${n}</h3><div class="sp-why">${[['globe', 'Своя страница'], ['users', 'Своя група клиенти'], ['plate', 'Готови менюта за преглед']].map(([i, t]) => `<div><span>${ic(i)}</span>${t}</div>`).join('')}</div>
      ${f('name', 'Име и фамилия', 'maxlength="60" autocomplete="name"')}${f('phone', 'Телефон', 'type="tel" maxlength="20" autocomplete="tel"')}${f('email', 'Имейл', 'type="email" maxlength="120" autocomplete="email"')}
      <label class="f">Професия<select id="sa-role"><option value="">Изберете</option>${Object.entries(KINDS).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
      <label class="f">Образование и опит<textarea id="sa-about" maxlength="800" rows="4"></textarea></label>
      <label class="tick"><input type="checkbox" id="sa-ok"><span>Приемам <a href="https://biocode.website/nutriin-specialists.html" target="_blank" rel="noopener">правилата за специалисти</a></span></label>
      <p class="err" id="sa-err"></p><button class="btn" type="button" data-go>Изпрати</button>`, async (e) => {
      const b = e.target.closest('[data-go]'); if (!b) return;
      const v = (k) => $('sa-' + k).value.trim(), bad = (t) => { $('sa-err').textContent = t; };
      bad(''); A.busy(b, 'Изпраща се…');
      const r = await A.api('POST', 'apply', { name: v('name'), phone: v('phone'), email: v('email'), role: v('role'), about: v('about'), agree: $('sa-ok').checked }).catch(() => null);
      A.unbusy(b);
      if (r && r.status === 200) { A.sheet(`<div class="mn-none sp-done"><span class="xf-ic">${ic('check')}</span><h3>Кандидатурата е изпратена</h3><p>Ще се свържем с Вас по телефона или по имейл.</p></div>`); return; }
      bad(!r || !r.status ? 'Няма връзка. Опитайте отново.' : r.status === 429 ? 'Твърде много опити. Опитайте по-късно.' : { name: 'Напишете име и фамилия.', phone: 'Проверете телефона.', email: 'Проверете имейла.', role: 'Изберете професия.', about: 'Напишете накратко образованието и опита си.', agree: 'Приемете правилата, за да продължите.' }[r.d.error] || 'Не се получи. Опитайте отново.');
    });
  }

  /* ── the page of a specialist, edited by themselves (or by the owner: id) ── */
  async function pageEd(box, api, id, back) {
    const q = id ? { t: id } : {}, top = back ? `<div class="mn-top"><button type="button" class="ibtn mn-back" data-sp="back" aria-label="Назад">${ic('chev')}</button><div><b>Страница</b></div></div>` : '';
    box.innerHTML = '<p class="muted">Зареждане…</p>';
    const r0 = await api('GET', `admin/spec-page${id ? `?t=${id}` : ''}`).catch(() => ({ status: 0 }));
    if (r0.status !== 200) { box.innerHTML = '<p class="empty">Няма връзка. Опитайте отново.</p>'; return; }
    let d = r0.d, dirty = false;
    const cam = (n, t) => `<label class="sp-cam" aria-label="${t}">${ic('camera')}<input type="file" accept="image/png,image/jpeg,image/webp" data-pic="${n}" hidden></label>`;
    const tile = (n) => (d.pics[n] ? `<div class="sp-t"><img src="${shot(d.id, n, d.pics[n])}" alt=""><button type="button" data-rm="${n}" aria-label="Махни снимката">${ic('x')}</button></div>` : `<label class="sp-t add" aria-label="Добави снимка">${ic('plus')}<input type="file" accept="image/png,image/jpeg,image/webp" data-pic="${n}" hidden></label>`);
    const pics = () => { box.querySelector('.sp-cv').innerHTML = (d.pics[1] ? `<img src="${shot(d.id, 1, d.pics[1])}" alt="">` : '') + cam(1, 'Снимка отгоре'); box.querySelector('.sp-av').innerHTML = face(d.name, { id: d.id, v: d.pics[0] }) + cam(0, 'Ваша снимка'); const has = [2, 3, 4, 5, 6, 7].filter((n) => d.pics[n]), free = [2, 3, 4, 5, 6, 7].find((n) => !d.pics[n]); box.querySelector('.sp-ga').innerHTML = has.map(tile).join('') + (free ? tile(free) : ''); };
    const draw = () => {
      box.innerHTML = `${top}<div class="sp sp-ed card"><div class="sp-cv"></div><div class="sp-hd"><div class="sp-av"></div><h3>${esc(d.name)}</h3>${id ? `<label class="f"><select data-v="role" aria-label="Професия">${Object.entries(d.roles).map(([k, t]) => `<option value="${k}"${k === d.role ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>` : `<p>${esc(d.roles[d.role] || '')}</p>`}</div>
        <div class="mn-nav"><button type="button" class="btn sec" data-sp="see">${ic('eye')}Вижте я</button><button type="button" class="btn sec" data-sp="qr">${ic('share')}Покани</button></div></div>
        <div class="card sp-f"><label class="f">Представяне<textarea data-v="about" rows="6" maxlength="800" placeholder="Кой сте и как помагате на клиентите си">${esc(d.about)}</textarea></label>
        <p class="f">С какво помагате (до 5)</p><div class="xchips">${Object.entries(d.topics).map(([k, t]) => `<button type="button" class="xchip" data-fo="${k}" aria-pressed="${d.focus.includes(k)}">${esc(t)}</button>`).join('')}</div>
        <label class="f">Образование и опит (по едно на ред)<textarea data-v="creds" rows="4" maxlength="700">${esc(d.creds.join('\n'))}</textarea></label></div>
        <div class="card sp-f"><p class="f">Снимки</p><div class="sp-ga"></div><p class="small muted">Само Ваши снимки. Други хора — само с тяхно съгласие.</p></div>
        <div class="card sp-f"><label class="f">Къде работите<input data-v="city" maxlength="60" value="${esc(d.city)}" placeholder="напр. Бургас и онлайн"></label>
        <label class="f">Телефон за клиентите<input data-v="phone" type="tel" maxlength="20" value="${esc(d.phone)}"></label><label class="tick"><input type="checkbox" data-v="showTel"${d.showTel ? ' checked' : ''}><span>Да се вижда и на страницата</span></label>
        <label class="f">Instagram<input data-v="insta" maxlength="120" value="${esc(d.insta)}" autocapitalize="none" placeholder="потребителско име"></label>
        <label class="f">Имейл за нови въпросници (не се показва)<input data-v="email" type="email" maxlength="120" value="${esc(d.email)}" autocapitalize="none"></label>
        ${id ? `<label class="tick"><input type="checkbox" data-v="hidden"${d.hidden ? ' checked' : ''}><span>Скрий съдържанието<small class="muted" style="display:block">Остават само името и бутонът за регистрация</small></span></label>` : ''}</div>
        <p class="err" data-err></p><button type="button" class="btn sp-save" data-sp="save">Запази</button>`;
      pics();
    };
    const el = (k) => box.querySelector(`[data-v="${k}"]`);
    const save1 = async (b) => {
      const body = { ...q, about: el('about').value, creds: el('creds').value.split('\n'), focus: [...box.querySelectorAll('[data-fo][aria-pressed=true]')].map((x) => x.dataset.fo), city: el('city').value, phone: el('phone').value, showTel: el('showTel').checked, insta: el('insta').value, email: el('email').value, ...(id ? { role: el('role').value, hidden: el('hidden').checked } : {}) };
      A.busy(b, 'Запазва се…');
      const r = await api('POST', 'admin/spec-page', body).catch(() => ({ status: 0, d: {} }));
      A.unbusy(b);
      if (r.status !== 200) { box.querySelector('[data-err]').textContent = { phone: 'Проверете телефона.', email: 'Проверете имейла.', insta: 'Напишете само потребителското име в Instagram.' }[r.d && r.d.error] || 'Не се получи. Опитайте отново.'; return false; }
      d = { ...r.d, pics: d.pics }; dirty = false; draw(); return true;
    };
    box.oninput = (e) => { if (e.target.closest('[data-v]')) { dirty = true; e.stopPropagation(); } };
    box.onchange = async (e) => {
      const f = e.target.closest('[data-pic]'); if (!f || !f.files || !f.files[0]) return;
      e.stopPropagation();
      const n = Number(f.dataset.pic), file = f.files[0]; f.value = '';
      const ed = await A.editImage({ src: file, ratio: n === 1 ? [2, 1] : [1, 1], out: n === 1 ? [1280, 640] : n ? [900, 900] : [600, 600] });
      if (!ed) return;
      A.toast('Качва се…');
      const r = await api('POST', 'admin/spec-photo', { ...q, n, dataUrl: ed.dataUrl }).catch(() => ({ status: 0 }));
      if (r.status !== 200) { A.toast('Снимката не се качи. Опитайте отново.'); return; }
      d.pics = r.d.pics; pics(); A.toast('Качена');
    };
    box.onclick = async (e) => {
      const fo = e.target.closest('[data-fo]'), rm = e.target.closest('[data-rm]'), b = e.target.closest('[data-sp]');
      if (fo) { const on = fo.getAttribute('aria-pressed') !== 'true'; if (on && box.querySelectorAll('[data-fo][aria-pressed=true]').length >= 5) { A.toast('Изберете до 5.'); return; } fo.setAttribute('aria-pressed', on); dirty = true; return; }
      if (rm) { if (!confirm('Да махна ли снимката?')) return; const r = await api('POST', 'admin/spec-photo', { ...q, n: Number(rm.dataset.rm), dataUrl: '' }).catch(() => ({ status: 0 })); if (r.status === 200) { d.pics = r.d.pics; pics(); } else A.toast('Не се получи. Опитайте отново.'); return; }
      if (!b) return;
      const k = b.dataset.sp;
      if (k === 'save') { if (await save1(b)) A.toast('Запазено'); return; }
      if (k === 'back') { if (!dirty || confirm('Има незапазени промени. Да изляза ли?')) back(); return; }
      if (dirty && !(await save1(box.querySelector('[data-sp=save]')))) { box.querySelector('[data-err]').scrollIntoView({ block: 'center' }); return; }
      if (k === 'qr') inviteQr(d);
      if (k === 'see') { const u = home() ? forClients(d) : ''; if (u) { const w = window.open(u, '_blank', 'noopener'); void w; } else A.sheet(`<div class="sp">${spHead({ id: d.id, n: d.name, role: d.roles[d.role], city: d.city, pics: d.pics })}<p class="sp-tx">${esc(d.about)}</p></div>`); }
    };
    draw();
  }

  /* ── what the specialists pay (studio-platform/menu-bill.js): by active clients. Only in the browser — never in the phone app, never for a client ── */
  const eur = (n) => `${Number.isInteger(n) ? n : n.toFixed(2).replace('.', ',')}\u00a0€`, MONL = ['януари', 'февруари', 'март', 'април', 'май', 'юни', 'юли', 'август', 'септември', 'октомври', 'ноември', 'декември'];
  const monthN = (m) => { const s = MONL[Number(m.slice(5, 7)) - 1]; return `${s[0].toUpperCase()}${s.slice(1)} ${m.slice(0, 4)}`; }, actN = (n) => `${n} ${n === 1 ? 'активен клиент' : 'активни клиенти'}`;
  async function billView(box, api, id) {   // `id`: the owner looks at this one and marks what is paid
    box.innerHTML = '<p class="muted">Зареждане…</p>';
    const q = (r) => { if (r.status !== 200) { box.innerHTML = '<p class="err">Не успях да заредя.</p>'; return; } draw(r.d); };
    const post = async (b, x) => { A.busy(b, '…'); const r = await api('POST', 'admin/menu-bill', { t: id, ...x }).catch(() => ({ status: 0 })); A.unbusy(b); if (r.status === 200) draw(r.d); else A.toast('Не се получи. Опитайте отново.'); };
    const draw = (d) => {
      const n = d.now.n, soon = d.from > d.now.month, f = d.fee, due = (s) => `${Number(s.slice(8))} ${MONL[Number(s.slice(5, 7)) - 1]}`;
      const tag = (x) => (x.paid ? 'Платено' : !x.sum ? 'Без такса' : x.late ? 'Просрочено' : `До ${due(x.due)}`);
      box.innerHTML = `${d.late && !id ? `<div class="mn-note warn">${ic('info')}<span><b>Има неплатена сметка</b>Докато я платите, не може да добавяте клиенти и да изпращате менюта. Клиентите Ви виждат менютата си както досега.</span></div>` : ''}
        <div class="card mn-card mn-bill"><small>${monthN(d.now.month)}</small><b>${eur(d.now.sum)}</b><span>${actN(n)}${d.free ? ' · без такса' : soon ? ` · такса има от ${MONL[Number(d.from.slice(5, 7)) - 1]}` : ''}</span><button type="button" class="ibtn" data-i aria-label="Подробно">${ic('info')}</button></div>
        ${d.list.length ? `<div class="mn-bls">${d.list.map((x) => `<div class="xfood mn-line mn-adm${x.late ? ' warn' : ''}"><span><b>${monthN(x.month)}</b><small>${actN(x.n)} · ${eur(x.sum)}</small></span>${id && x.sum ? `<button type="button" class="btn mini${x.paid ? ' sec' : ''}" data-m="${x.month}" data-p="${x.paid ? '' : 1}">${x.paid ? 'Платено ✓' : 'Отбележи платено'}</button>` : `<em class="mn-st">${tag(x)}</em>`}</div>`).join('')}</div>` : ''}
        ${!id && d.how && d.list.some((x) => x.due) ? `<div class="card mn-card"><b>Как се плаща</b><p class="sp-tx">${esc(d.how)}</p></div>` : ''}${id ? `<button type="button" class="btn quiet" data-f="${d.free ? '' : 1}">${d.free ? 'Върни таксата' : 'Без такса за този човек'}</button>` : ''}`;
      box.onclick = (e) => {
        if (e.target.closest('[data-i]')) { (id ? A.toast : (t) => note('Как се смята', `<p>${t}</p>`))(`${eur(f.base)} на месец с ${f.incl} клиента, после ${eur(f.each)} за всеки следващ. Активен е клиент, който през месеца е получил меню. Плаща се до ${f.day}-о число на следващия месец.`); return; }
        const p = e.target.closest('[data-m]'), g = e.target.closest('[data-f]');
        if (p) { if (p.dataset.p || confirm('Да върна ли месеца като неплатен?')) post(p, { month: p.dataset.m, paid: Boolean(p.dataset.p) }); } else if (g) post(g, { free: Boolean(g.dataset.f) });
      };
    };
    q(await api('GET', `admin/menu-bill${id ? `?t=${id}` : ''}`).catch(() => ({ status: 0 })));
  }

  /* ── the specialist: admin → Клиенти → Менюта ── */
  let adm = null;   // { box, api, list, cur, day }
  const solo = () => A.cfg().menu === 'only', ROLE = () => (solo() ? ['Специалист', 'специалист', 'Специалисти'] : ['Треньор', 'треньор', 'Треньори']);
  /* the two addresses of a specialist: for the clients (they go to that group) and for the own sign-in */
  const at0 = () => `${location.origin}${location.pathname.replace(/\/admin\/?$/, '/')}`, onPage = () => /studio\.html$/.test(location.pathname);
  /* the clients' link is the specialist's own page (<host>/<slug>, specialist.js); on the file itself (studio.html?s=…) — straight to the sign-up */
  const home = () => (A.studio() === 'menulab' && !/^localhost|^127\./.test(location.hostname) ? 'https://nutriin.xbody.online/' : onPage() ? '' : `${location.origin}/`);
  const forClients = (t) => (home() && t.slug ? home() + t.slug : home() ? `${home()}?t=${t.id}` : `${at0()}?s=${encodeURIComponent(A.studio())}${solo() ? '' : '-menu'}&t=${t.id}`);
  const forSelf = (id) => `${at0()}?${onPage() ? `s=${encodeURIComponent(A.studio())}&` : ''}trainer=${id}`;
  const forAll = () => forClients({ id: '' }).replace(/[?&]t=$/, '');
  const canLink = () => !A.cfg().menuNamed;
  /* who wants to be a specialist: the owner reads and decides */
  const applyRows = (l) => l.map((a) => `<button type="button" class="xfood mn-line mn-adm warn" data-ap="${esc(a.id)}">${face(a.name)}<span><b>${esc(a.name)}</b><small>${esc(a.role)}</small></span><em class="mn-st">Кандидат</em></button>`).join('');
  function applySheet(a, api, done) {
    const tel = a.phone.replace(/[^\d+]/g, '');
    A.sheet(`<h3>${esc(a.name)}</h3><p class="sp-ro">${esc(a.role)}</p><p class="sp-tx">${esc(a.about)}</p><p class="small muted">${esc(a.phone)}<br>${esc(a.email)}</p><div class="mn-nav"><a class="btn sec" href="tel:${esc(tel)}">${ic('phone')}Обади се</a><a class="btn sec" href="mailto:${esc(a.email)}">${ic('mail')}Имейл</a></div>
      <button class="btn" type="button" data-ok="1">Одобри</button><button class="btn quiet" type="button" data-ok="">Откажи</button>`, async (e) => {
      const b = e.target.closest('[data-ok]'); if (!b) return;
      const ok = Boolean(b.dataset.ok);
      if (!ok && !confirm('Кандидатурата ще бъде изтрита. Да продължа ли?')) return;
      A.busy(b, '…');
      const r = await api('POST', 'admin/spec-apply', { id: a.id, ok }).catch(() => ({ status: 0 }));
      A.unbusy(b);
      if (r.status !== 200) { A.toast('Не се получи. Опитайте отново.'); return; }
      if (ok) showCode(r.d.trainers.find((x) => x.id === r.d.id), r.d.code, a.phone); else { A.closeSheet(); A.toast('Изтрита'); }
      done(r.d);
    });
  }
  const showCode = (t, code, tel = t.phone) => A.sheet(`<h3>${esc(t.name)}</h3><p class="small muted">Кодът се показва само сега. Изпратете го на ${ROLE()[1]}а.</p><p class="mn-code">${code.slice(0, 3)} ${code.slice(3)}</p><button class="btn" data-c>Копирай съобщението</button>${tel ? `<a class="btn sec" href="viber://chat?number=${encodeURIComponent(tel.replace(/[^\d+]/g, ''))}">${ic('chat')}Отвори Viber</a>` : ''}`, async (e) => {
    if (!e.target.closest('[data-c]')) return;
    try { await navigator.clipboard.writeText(`Вход: ${forSelf(t.id)}\nКод: ${code}${canLink() ? `\n\nВашата страница за клиенти: ${forClients(t)}` : ''}`); A.toast('Копирано'); } catch (_) { A.toast(`Адрес: ${forSelf(t.id)}`); }
  });
  const inviteQr = (t) => A.qr(t.name, forClients(t), 'Който се регистрира оттук, влиза направо в тази група.', `${t.name} Ви кани в ${A.cfg().menuName || A.cfg().brand.name}. Регистрирайте се оттук:`);
  async function admin(box, api, trainer) {
    adm = { box, api, trainer: Boolean(trainer), self: trainer || null, wait: [], list: null, names: [], show: '', kind: '', cur: null, day: 0, note: '' };
    box.innerHTML = '<p class="muted">Зареждане…</p>';
    box.onclick = admClick;
    if (!trainer || !canLink()) { await admList(); return; }
    if (solo() && !trainer.agreed) {   // the rules, once
      box.innerHTML = `<div class="card mn-card sp-ok"><h3>Добре дошли, ${esc(trainer.name.split(' ')[0])}</h3><ul class="sp-cr">${['Данните на клиентите Ви са поверителни — ползвате ги само за менютата им.', 'Менютата са примерни, не лечение. При здравословен проблем насочвате към лекар.', 'На страницата си показвате верни данни и снимки, за които имате право.'].map((t) => `<li>${ic('check')}<span>${t}</span></li>`).join('')}</ul><a href="https://biocode.website/nutriin-specialists.html" target="_blank" rel="noopener">Пълните правила</a><button class="btn" type="button">Приемам</button></div>`;
      box.onclick = async (e) => { const b = e.target.closest('button'); if (!b) return; A.busy(b, '…'); const r = await api('POST', 'admin/spec-agree', {}).catch(() => ({ status: 0 })); if (r.status !== 200) { A.unbusy(b); A.toast('Няма връзка. Опитайте отново.'); return; } trainer.agreed = true; admin(box, api, trainer); };
      return;
    }
    box.innerHTML = `<div class="mn-seg" role="group">${[['list', 'Клиенти'], ['page', trainer.fee && !A.app ? 'Страница' : 'Моята страница'], ...(trainer.fee && !A.app ? [['bill', 'Сметка']] : [])].map(([k, n]) => `<button type="button" data-k="${k}" aria-pressed="${k === 'list'}">${n}</button>`).join('')}</div><div></div>`;
    const tabs = box.firstElementChild, open = async (k) => {
      tabs.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.k === k));
      const el = document.createElement('div'); tabs.nextElementSibling.replaceWith(el);
      if (k === 'page') { adm.cur = null; await pageEd(el, api, ''); return; }
      if (k === 'bill') { adm.cur = null; await billView(el, api, ''); return; }
      adm.box = el; el.innerHTML = '<p class="muted">Зареждане…</p>'; el.onclick = admClick; await admList();
    };
    box.onclick = (e) => { const b = e.target.closest('.mn-seg [data-k]'); if (b && tabs.contains(b) && b.getAttribute('aria-pressed') !== 'true') open(b.dataset.k); };
    await open('list');
  }
  const ready = (m) => m.menuAt && m.at <= m.menuAt && m.draftAt <= m.menuAt;
  const status = (m) => (m.stop.length ? ['bad', 'Към лекар'] : ready(m) ? ['ok', m.seenAt ? 'Видяно' : 'Изпратено'] : ['warn', !m.menuAt ? 'Ново' : m.at > m.menuAt ? 'Нови отговори' : m.body ? 'Ново измерване' : m.weekAt > m.menuAt ? 'Нова седмица' : 'Променено']);
  const face = (n, t) => (t && t.v ? `<span class="mn-av"><img src="${shot(t.id, 0, t.v)}" alt=""></span>` : `<span class="mn-av">${esc(String(n || '?').trim().split(/\s+/).slice(0, 2).map((x) => x[0]).join('').toUpperCase())}</span>`);
  const shot = (id, n, v) => `${A.base}/api/s/image?studio=${encodeURIComponent(A.studio())}&kind=spec&id=${id}&n=${n}&v=${v}`;   // a picture of a specialist's page
  async function admList() {
    const r = await adm.api('GET', 'admin/menus').catch(() => ({ status: 0 }));
    if (!adm || !adm.box.isConnected) return;
    if (r.status !== 200) { adm.box.innerHTML = '<p class="empty">Няма връзка. Опитайте отново.</p>'; return; }
    adm.list = r.d.menus; adm.wait = r.d.wait || []; adm.names = r.d.trainers || []; adm.apply = r.d.apply || []; adm.cur = null;
    admListDraw();
  }
  const coachOf = (id) => adm.names.find((t) => t.id === id);
  function admListDraw() {
    const places = [...new Set(adm.names.map((t) => t.place).filter(Boolean))], f = adm.show;
    const fits = (m) => { const t = coachOf(m.trainer); return !f || (f === '-' ? !t || !t.active : f[0] === 'p' ? t && t.place === f.slice(1) : m.trainer === f.slice(1)); };
    const mine = adm.list.filter(fits), wait = adm.kind ? [] : adm.wait.filter(fits);
    const opt = (v, t) => `<option value="${esc(v)}"${f === v ? ' selected' : ''}>${esc(t)}</option>`;
    const of = (k) => mine.filter((m) => status(m)[0] === k), list = adm.kind ? of(adm.kind) : ['warn', 'ok', 'bad'].flatMap(of);
    const now0 = wait.filter((m) => m.need), now1 = list.filter((m) => (m.need || []).length), rest = list.filter((m) => !(m.need || []).length);
    const row = (m) => { const [c, t] = status(m), gone = coachOf(m.trainer) && !coachOf(m.trainer).active, why = [...(gone ? [`${coachOf(m.trainer).name}: спрян достъп`] : []), ...(m.need || [])].join(' · '); return `<button type="button" class="xfood mn-line mn-adm ${c}" data-mc="${esc(m.phone)}">${face(m.name)}<span><b>${esc(m.name || m.phone)}</b><small${why ? ' class="ml-nd"' : ''}>${esc(why || [name(GOAL, m.goal), coachOf(m.trainer) ? coachOf(m.trainer).name : ''].filter(Boolean).join(' · '))}</small></span><em class="mn-st">${esc(t)}</em></button>`; };
    const row0 = (m) => `<button type="button" class="xfood mn-line mn-adm" data-mw="${esc(m.phone)}">${face(m.name)}<span><b>${esc(m.name || m.phone)}</b><small${m.need ? ' class="ml-nd"' : ''}>${esc(m.need ? m.need[0] : (coachOf(m.trainer) || {}).name || 'Само с регистрация')}</small></span>${ic('chev')}</button>`;
    adm.box.innerHTML = `${applyRows(adm.apply || [])}${adm.trainer && !canLink() ? '' : `<div class="mn-nav mn-inv"><button type="button" class="btn sec" data-ma="new">${ic('plus')}Нов клиент</button>${adm.self && adm.self.id && canLink() ? `<button type="button" class="btn sec" data-ma="invite">${ic('share')}Покани</button>` : ''}</div>`}<div class="mn-3k">${[['warn', 'За изпращане'], ['ok', 'Изпратени'], ['bad', 'Към лекар']].map(([k, t]) => `<button type="button" class="${k}" data-kind="${k}" aria-pressed="${adm.kind === k}"><b>${of(k).length}</b><small>${t}</small></button>`).join('')}</div>
      ${adm.names.length ? `<label class="f mn-flt"><select id="ma-f" aria-label="Покажи">${opt('', 'Всички клиенти')}${places.length ? `<optgroup label="${solo() ? 'Място' : 'Студио'}">${places.map((p) => opt('p' + p, p)).join('')}</optgroup>` : ''}<optgroup label="${ROLE()[0]}">${adm.names.map((t) => opt('t' + t.id, t.name)).join('')}${opt('-', `Без ${ROLE()[1]}`)}</optgroup></select></label>` : ''}
      ${now0.length && !now1.length ? `<p class="sec-title">Имат нужда от внимание</p>${now0.map(row0).join('')}` : ''}${list.length ? (now1.length ? `<p class="sec-title">Имат нужда от внимание</p>${now0.map(row0).join('')}${now1.map(row).join('')}${rest.length ? '<p class="sec-title">Останалите</p>' : ''}` : '') + rest.map(row).join('')
      : wait.length ? '' : `<div class="mn-none">${plate(SHOW, 'big')}<p>${adm.self && canLink() && !adm.list.length && !adm.wait.length ? 'Изпратете връзката си. Който се регистрира от нея, се появява тук.' : adm.list.length ? 'Няма клиенти тук.' : A.cfg().menuNamed ? 'Включете менюто за клиент от „Списък“. Тук се появява, след като попълни въпросника.' : 'Клиентите се появяват тук, след като попълнят въпросника.'}</p></div>`}${wait.length > now0.length ? `<p class="sec-title">Без попълнен въпросник</p>${wait.filter((m) => !m.need).map(row0).join('')}` : ''}`;
    if ($('ma-f')) $('ma-f').onchange = (e) => { adm.show = e.target.value; admListDraw(); };
  }
  const split = (t) => String(t || '').split(/[,;]+/).map((x) => x.trim()).filter(Boolean);
  /* only the owner: may this client book hours, or is it only the menu (studio-platform/menu-access.js) */
  const hoursRow = (c) => (typeof c.hours === 'boolean' ? `<button type="button" class="xfood mn-line ml-sw" data-ma="hours" role="switch" aria-checked="${c.hours}"><span class="xf-ic xf-train">${ic('cal')}</span><span><b>Запазване на часове</b><small>${c.hours ? 'Включено' : 'Клиентът вижда само менюто'}</small></span><i></i></button>` : '');
  function admDraw() {
    const c = adm.cur, a = c.a, d = c.draft, o = c.opts || {}, y = new Date().getFullYear(), last = c.scale[c.scale.length - 1], coach = coachOf(c.trainer);
    const real = last && Date.now() - last.t < 120 * 864e5;
    const pill = (pic, t, warn) => `<span${warn ? ' class="warn"' : ''}>${pic}${esc(t)}</span>`;
    const no = a ? [...a.intol.map((k) => [INTOL_ART[k], 'без ' + { lactose: 'лактоза', gluten: 'глутен', nuts: 'ядки', eggs: 'яйца', fish: 'риба', soy: 'соя' }[k]]), ...[...split(a.avoid), ...split(o.exclude)].slice(0, 6).map((x) => [x, 'без ' + x.toLowerCase()])] : [];
    const w = o.w || a.w, scaled = real && o.w === last.w, moved = real && d && last.t > c.draftAt && Math.abs(last.w - w) >= 1;
    const odd = [...(moved ? [pill(ic('scale'), `ново тегло ${num(last.w)} кг`, true)] : []), ...(d && d.goal ? [pill(ic('scale'), d.goal === 'keep' ? 'желаното тегло е достигнато' : 'без промяна на теглото', true)] : []),
      ...(d && d.more ? [pill(ic('plate'), `${d.more} хранения вместо ${o.meals || a.meals}${d.breakfast ? ', със закуска' : ''}`, d.more > Number(o.meals || a.meals) || d.breakfast)] : []), ...((d && d.unread) || []).map((x) => pill(ic('info'), `проверете: ${x}`, true))];
    const pillsAdd = [];
    const look = c.cautions.length ? 'Важно за лекарствата' : a.note ? 'Има бележка от клиента' : odd.some((x) => x.includes('class="warn"')) ? 'Има нещо за проверка' : '';
    const pills = [...odd, pill(ic('scale'), `${num(w)} кг${scaled || o.w ? '' : ' по въпросника'}`), ...(a.diet !== 'omni' ? [pill(Art.art('Спанак'), name(DIET, a.diet))] : []), ...no.map(([x, t]) => pill(`<i class="no">${Art.art(x)}</i>`, t)),
      ...a.cond.map((x) => pill(ic('heart'), name(COND, x), true)), ...split(a.meds).map((x) => pill(ic('pill'), x, true)), ...(a.note ? [pill(ic('chat'), a.note.length > 60 ? a.note.slice(0, 58) + '…' : a.note, true)] : [])].join('');
    const top = `<div class="mn-top"><button type="button" class="ibtn mn-back" data-ma="list" aria-label="Всички">${ic('chev')}</button>${face(c.name)}<div><b>${esc(c.name || c.phone)}</b><small>${a.sex === 'F' ? 'Жена' : 'Мъж'}, ${y - a.by} г.${coach ? ` · ${esc(coach.name)}` : ''}</small></div><button type="button" class="ibtn mn-who" data-ma="who" aria-label="Връзка с клиента">${ic('phone')}</button></div>`;
    const asks = c.ask ? `<div class="mn-note warn mn-ask">${ic('chat')}<span><b>${c.ask.k ? 'До екипа' : 'Въпрос от клиента'}</b>${esc(c.ask.t)}<button type="button" class="btn" data-ma="talk">Отговори</button></span></div>` : '', talkRow = A.cfg().menuTalk && !c.ask ? `<button type="button" class="xfood mn-line" data-ma="talk"><span class="xf-ic mn-vio">${ic('chat')}</span><span><b>Съобщения</b></span>${ic('chev')}</button>` : '';
    if (!(c.weeks || []).length) pillsAdd.push(...feetSaid(a.ph).filter(Boolean).map((t) => pill(ic('steps'), t)));
    if ((c.bad || []).length) pillsAdd.push(pill(ic('chat'), 'докладван отговор на съветника', true));
    const known = `<button type="button" class="mn-chk${look ? ' warn' : ''}" data-ma="ans"><b>${ic(look ? 'info' : 'shield')}${look || 'Съобразено в менюто'}${ic('chev')}</b><span>${pills}${pillsAdd.join('')}</span></button>`;
    if (c.stop.length || !d) {
      adm.box.innerHTML = `${top}${asks}${c.stop.length ? `<div class="policy">${ic('heart')}<div><b>Насочете към лекар</b><br>При ${esc(c.stop.join(', '))} меню не се съставя.</div></div>` : `<div class="policy">${ic('info')}<div>С тези ограничения меню не може да се състави. Махнете някое от тях.</div></div><button class="btn" data-ma="set">Настройки</button>`}${bodyRow(c)}${known}${talkRow}${hoursRow(c)}`;
      return;
    }
    const sent = ready(c) && adm.note === c.note;
    adm.box.innerHTML = `${top}${asks}${o.nb ? `<div class="mn-note warn">${ic('scale')}<span><b>Има ново измерване</b>Менюто е променяно на ръка и не е преизчислено.<button type="button" class="btn sec" data-ma="reb">Преизчисли</button></span></div>` : ''}${weekCard(c)}${look ? known : ''}${strip(adm.day, 'data-md', -1, null, d.train)}<div class="card mn-card">${hero(d.days[adm.day], null)}</div>
      <div class="mn-list">${d.days[adm.day].map((m, i) => meal(m, `data-mm="${i}"`, { tag: d.free === `${adm.day}.${i}` ? 'свободно хранене' : '', end: `<span class="mn-go">${ic('pen')}</span>` })).join('')}</div>
      ${look ? '' : known}
      ${(c.sups || []).length ? `<button type="button" class="xfood mn-line" data-ma="sups"><span class="xf-ic mn-vio">${ic('pill')}</span><span><b>Добавки</b><small>${esc(c.sups.filter((x) => !(o.nosup || []).includes(x.k)).map((x) => x.n).join(', ') || 'Няма')}</small></span>${ic('chev')}</button>` : ''}${bodyRow(c)}${talkRow}${hoursRow(c)}<div class="mn-nav"><button class="btn sec" data-ma="set">${ic('gear')}Настройки</button><button class="btn sec" data-ma="other">${ic('swap')}Друго меню</button></div>
      <div class="mn-send${adm.trainer ? ' low' : ''}"><button type="button" class="mn-nt${adm.note ? ' on' : ''}" data-ma="note" aria-label="Бележка към клиента">${ic('chat')}</button>${sent ? `<span class="mn-ok">${ic('check')}${c.seenAt ? 'Видяно' : 'Изпратено'} · ${date(c.menuAt)}</span>` : '<button class="btn" data-ma="send">Одобри и изпрати</button>'}</div>`;
  }
  /* ── measurements: the scales of the studios and what is typed here are one list (studio-platform/menu-body.js) ── */
  const bodySaid = (l) => { const b = {}; for (const m of l) for (const [k] of BODY) if (m[k]) b[k] = m[k]; return [b.w ? `${num(b.w)} кг` : '', b.fat ? `мазнини ${num(b.fat)}%` : '', b.mus ? `мускули ${num(b.mus)} кг` : ''].filter(Boolean).join(' · '); };
  const bodyRow = (c) => { const l = c.scale[c.scale.length - 1]; return `<button type="button" class="xfood mn-line" data-ma="body"><span class="xf-ic xf-body">${ic('scale')}</span><span><b>${l ? esc(bodySaid(c.scale)) : 'Добави измерване'}</b><small>${l ? `Измерено на ${date(l.t)}` : 'Менюто се преизчислява по него'}</small></span>${ic(l ? 'chev' : 'plus')}</button>`; };
  const bodyForm = (b = {}) => `<div class="mn-2f">${BODY.map(([k, t]) => `<label class="f">${t}<input data-b="${k}" inputmode="decimal" maxlength="5"${b[k] ? ` placeholder="${num(b[k])}"` : ''}></label>`).join('')}</div>`;
  const bodyRead = () => Object.fromEntries([...document.querySelectorAll('.sheet [data-b]')].map((i) => [i.dataset.b, i.value.trim()]).filter(([, v]) => v));
  const bodyBad = (k) => { const x = BODY.find((y) => y[0] === k); return `${x[1].split(',')[0]}: проверете числото (от ${x[2]} до ${x[3]}).`; };
  const DID = { sent: 'Менюто е преизчислено и изпратено', draft: 'Менюто е преизчислено. Прегледайте и изпратете.', body: 'Запазено. Калориите остават същите.', ask: 'Запазено. Менюто чака преизчисляване.' };
  /* one client's measurements: with a menu (adm.cur) or still without answers */
  async function admBody(c) {
    const whole = adm.cur === c;
    const r0 = await adm.api('POST', 'admin/menu-body', { phone: c.phone }).catch(() => ({ status: 0 })); if (r0.status !== 200) { A.toast('Няма връзка. Опитайте отново.'); return; }
    const scale = r0.d.scale;
    const last = {}; for (const m of scale) for (const [k] of BODY) if (m[k]) last[k] = m[k];
    A.sheet(`<h3>Измерване<button type="button" class="ibtn" data-i aria-label="Подробно">${ic('info')}</button></h3>${bodyForm(last)}<p class="err" data-err></p><button class="btn" data-go>Запази</button>${r0.d.link ? `<button type="button" class="btn sec" data-link>${ic('scale')}Вземи от кантара на студиото</button>` : ''}
      ${scale.length ? `<p class="sec-title">Досега</p><div class="mn-bl">${[...scale].reverse().map((m) => `<div><span><b>${esc(bodySaid([m]))}</b><small>${date(m.t)}${m.by === 'me' ? '' : ' · от кантара'}</small></span>${m.by === 'me' ? `<button type="button" class="ibtn" data-del="${m.t}" aria-label="Изтрий">${ic('x')}</button>` : ''}</div>`).join('')}</div>` : ''}`, async (e) => {
      const go = e.target.closest('[data-go]'), del = e.target.closest('[data-del]'), link = e.target.closest('[data-link]');
      if (e.target.closest('[data-i]')) { note('Измерване', '<p>Достатъчно е теглото. С мазнините калориите се изчисляват по-точно, а високите висцерални мазнини променят и храните.</p><p>Второ въвеждане в същия ден поправя първото. Измерванията от кантара на студиото идват сами.</p>'); return; }
      if (!go && !del && !link) return;
      const x = go ? bodyRead() : null, err = document.querySelector('.sheet [data-err]');
      if (go && !x.w) { err.textContent = 'Въведете теглото.'; return; }
      if (del && !confirm('Да изтрия ли това измерване?')) return;
      if (link && !confirm(`Сигурни ли сте, че ${c.name || c.phone} е човекът, който се е измервал в студиото с този телефон?`)) return;
      const body = { phone: c.phone, ...(go ? { x } : link ? { link: true } : { del: Number(del.dataset.del) }) };
      if (go) A.busy(go, 'Запазва се…');
      const r = await adm.api('POST', 'admin/menu-body', body).catch(() => ({ status: 0, d: {} }));
      if (go) A.unbusy(go);
      if (r.status !== 200) { err.textContent = r.d && r.d.error === 'measure' ? bodyBad(r.d.bad) : 'Не се получи. Опитайте отново.'; return; }
      A.closeSheet(); A.toast(DID[r.d.did] || (go ? 'Запазено' : del ? 'Изтрито' : r.d.scale.length ? 'Взето от кантара' : 'Още няма измерване с този телефон'));
      if (!whole) return;
      if (r.d.did === 'draft' && !r.d.menuAt) { admOpen(c.phone); return; }   // not sent yet: made again with it
      adm.cur = r.d; admDraw();
    });
  }
  /* „Нов клиент“: measured in the studio first, the questionnaire later from the own phone */
  function admNew() {
    let sex = '';
    A.sheet(`<h3>Нов клиент<button type="button" class="ibtn" data-i aria-label="Подробно">${ic('info')}</button></h3><label class="f">Име<input id="nc-n" maxlength="60" autocomplete="off"></label><label class="f">Телефон<input id="nc-p" type="tel" maxlength="20" autocomplete="off"></label>
      <p class="mn-q">Пол</p><div class="xchips">${[['F', 'Жена'], ['M', 'Мъж']].map(([v, t]) => `<button type="button" class="xchip" data-sx="${v}" aria-pressed="false">${t}</button>`).join('')}</div><div class="mn-2f"><label class="f">Година на раждане<input id="nc-y" inputmode="numeric" maxlength="4"></label><label class="f">Ръст, см<input id="nc-h" inputmode="numeric" maxlength="3"></label></div>
      <p class="sec-title">Измерване (по желание)</p>${bodyForm()}<label class="tick"><input type="checkbox" id="nc-ok"><span>Клиентът е съгласен тези данни да се пазят за менюто</span></label><p class="err" data-err></p><button class="btn" data-go>Добави</button>`, async (e) => {
      const s = e.target.closest('[data-sx]'), go = e.target.closest('[data-go]'), err = document.querySelector('.sheet [data-err]');
      if (e.target.closest('[data-i]')) { note('Нов клиент', '<p>Въведете само каквото сте измерили. Останалото клиентът попълва сам от телефона си, а въведеното тук не се пита отново.</p>'); return; }
      if (s) { sex = s.dataset.sx; document.querySelectorAll('.sheet [data-sx]').forEach((x) => x.setAttribute('aria-pressed', x === s)); return; }
      if (!go) return;
      const n = $('nc-n').value.trim(), y = Number($('nc-y').value) || 0, h = Number($('nc-h').value) || 0, x = bodyRead(), Y = new Date().getFullYear();
      const miss = n.length < 2 ? 'Въведете име.' : $('nc-p').value.replace(/\D/g, '').length < 7 ? 'Въведете телефон.' : y && !(y >= Y - 95 && y <= Y - 18) ? 'Проверете годината на раждане. Менюто е за хора над 18 години.' : h && !(h >= 130 && h <= 220) ? 'Проверете ръста.' : Object.keys(x).length && !x.w ? 'Въведете теглото.' : !$('nc-ok').checked ? 'Нужно е съгласието на клиента.' : '';
      if (miss) { err.textContent = miss; return; }
      A.busy(go, 'Запазва се…');
      const r = await adm.api('POST', 'admin/menu-client', { name: n, phone: $('nc-p').value, base: { sex, by: y, h }, x, ok: true }).catch(() => ({ status: 0, d: {} }));
      A.unbusy(go);
      if (r.status !== 200) { const k = r.d && r.d.error; err.textContent = k === 'measure' ? bodyBad(r.d.bad) : k === 'phone' ? 'Проверете телефона.' : k === 'fee' ? 'Има неплатена сметка. Вижте я в „Сметка“.' : k === 'known' ? (adm.trainer ? 'Този телефон вече има профил. Изпратете на клиента връзката си.' : 'Този телефон вече има профил. Намерете клиента в списъка.') : 'Не се получи. Опитайте отново.'; return; }
      admList();
      const url = adm.self && adm.self.id ? forClients(adm.self) : forAll(), text = `Здравейте! Профилът Ви в ${A.cfg().menuName || A.cfg().brand.name} е готов.\n\nОтворете: ${url}\nТелефон: ${r.d.phone}${r.d.pin ? `\nПИН: ${r.d.pin}` : ''}\n\nОтговорете на няколко въпроса и ще получите менюто си.`;
      A.sheet(`<h3>${esc(n)}</h3><p class="small muted">${r.d.pin ? 'Това е ПИН кодът за първия вход. Показва се само сега.' : 'Профилът е готов. Изпратете връзката на клиента.'}</p>${r.d.pin ? `<p class="mn-code">${r.d.pin}</p>` : ''}<button class="btn" data-c>Копирай съобщението</button><a class="btn sec" href="viber://chat?number=${encodeURIComponent(r.d.phone)}">${ic('chat')}Отвори Viber</a>`, async (ev) => {
        if (!ev.target.closest('[data-c]')) return;
        try { await navigator.clipboard.writeText(text); A.toast('Копирано'); } catch (_) { A.toast(url); }
      });
    });
  }
  /* the last review: three numbers and what it changed; a tap → all the weeks */
  const FEEL = { hunger: ['', 'рядко огладнява', 'понякога огладнява', 'често огладнява'], energy: ['', 'добра енергия', 'средна енергия', 'ниска енергия'] };
  const feetSaid = (p) => (p ? [p.steps ? `${thou(p.steps)} крачки на ден` : '', p.sleep ? `${num(p.sleep)} ч сън` : '', p.tired ? 'пулсът показва умора' : ''] : []);
  const said = (x) => [FEEL.hunger[x.hunger], FEEL.energy[x.energy], x.hard !== 'none' ? name(HARD, x.hard).toLowerCase() : '', ...feetSaid(x.ph)].filter(Boolean);
  const nums = (x) => `<div class="mn-3k wk"><div><b>${x.chg == null ? (x.w ? num(x.w) : '–') : delta(x.chg)}</b><small>${x.chg == null ? 'кг' : 'кг за седмица'}</small></div><div><b>${x.adh == null ? '–' : x.adh + '%'}</b><small>по менюто</small></div><div><b>${x.d ? (x.d > 0 ? '+' : '−') + Math.abs(x.d) : '0'}</b><small>kcal</small></div></div>`;
  function weekCard(c) {
    const x = (c.weeks || [])[(c.weeks || []).length - 1];
    if (!x) return '';
    return `<button type="button" class="mn-chk mn-wk" data-ma="weeks"><b>${ic('spark')}Седмица ${x.n}${ic('chev')}</b>${nums(x)}<span>${[...said(x), ...(x.trained ? [`${x.trained} ${x.trained === 1 ? 'тренировка' : 'тренировки'}`] : []), ...(x.out ? [`~${thou(x.out)} kcal на ден извън менюто`] : [])].map((t) => `<span>${esc(t)}</span>`).join('')}${x.note ? `<span class="warn">${ic('chat')}${esc(x.note)}</span>` : ''}</span></button>`;
  }
  function admWeeks() {
    A.sheet(`<h3>Седмиците</h3>${[...adm.cur.weeks].reverse().map((x) => `<p class="sec-title">Седмица ${x.n} · ${date(x.at)}</p>${nums(x)}<p class="mn-why">${esc(x.why)}</p>${x.c.length ? `<span class="mn-tags">${x.c.map((t) => `<em>${esc(t)}</em>`).join('')}</span>` : ''}${x.note ? `<div class="mn-note">${ic('chat')}<span>${esc(x.note)}</span></div>` : ''}`).join('')}`);
  }
  /* everything the client said — one sheet, the medicines' warnings first */
  function admAnswers() {
    const c = adm.cur, a = c.a, last = c.scale[c.scale.length - 1];
    const row = (i, t, v) => (v ? `<div><i>${i === 'lift' ? BELL : ic(i)}</i><span>${t}</span><b>${esc(v)}</b></div>` : '');
    A.sheet(`<h3>${esc(c.name || 'Отговори')}</h3>${c.cautions.map((x) => `<div class="mn-note warn">${ic('pill')}<span>${esc(x)}</span></div>`).join('')}<div class="mn-ans">
      ${row('spark', 'Цел', name(GOAL, a.goal) + (a.tw ? ` до ${num(a.tw)} кг` : ''))}${row('body', 'Тяло', `${a.h} см, ${num(a.w)} кг`)}${last ? row('scale', 'Измерване', `${bodySaid(c.scale)} · ${date(last.t)}`) : ''}
      ${row('steps', 'Движение', name(MOVE, a.move))}${row('lift', 'Тренировки', name(SPORT, a.sport))}${row('plate', 'Хранене', `${a.meals} пъти, ${a.breakfast ? 'закусва' : 'не закусва'}`)}${row('apple', 'Режим', name(DIET, a.diet))}
      ${row('shield', 'Непоносимост или алергия', a.intol.map((x) => name(INTOL, x)).join(', '))}${row('x', 'Не яде', a.avoid)}${row('heart', 'Любими', a.loves)}${row('heart', 'Здраве', a.cond.map((x) => name(COND, x)).join(', '))}${row('moon', 'Сън', a.sleep ? name(SLEEP, a.sleep) + (a.wake ? ', с прекъсвания' : '') : '')}${row('bolt', 'Напрежение', name(STRESS, a.stress))}${row('drop', 'Вода', name(WATER, a.water))}${row('clock', 'Навици', [...(a.hab || []).map((x) => name(HAB, x)), ...(a.want || []).map((x) => name(WANT, x)), ...(a.trig || []).map((x) => name(TRIG, x))].join(', '))}${row('doc', 'Изследвания', a.labs ? `${date(Date.parse(a.labAt + 'T12:00:00Z'))}: ` + LABS.flatMap((x) => x[1]).filter((x) => a.labs[x[0]]).map((x) => `${x[1]} ${num(a.labs[x[0]].v)} ${a.labs[x[0]].u || x[2]}`).join(', ') : '')}${row('pill', 'Лекарства', a.meds)}${row('steps', 'От телефона', a.ph ? feetSaid(a.ph).filter(Boolean).join(' · ') : '')}${row('chat', 'Бележка', a.note)}</div>${(c.bad || []).length ? `<p class="sec-title">Докладвани отговори на съветника</p>${c.bad.map((x) => `<div class="mn-note warn">${ic('chat')}<span>${esc(x.t)}</span></div>`).join('')}` : ''}`);
  }
  /* the client's questions: a specialist sees what is written to them, the owner — everything */
  const SAYS = ['Ще го променя в менюто.', 'Ще Ви се обадя.', 'За това попитайте лекаря си.'];
  async function admTalk(c) {
    const r0 = await adm.api('POST', 'admin/menu-talk', { phone: c.phone }).catch(() => ({ status: 0 }));
    if (r0.status !== 200) { A.toast('Няма връзка. Опитайте отново.'); return; }
    let l = r0.d.l, k = (l.filter((x) => x.w).pop() || l[l.length - 1] || {}).k || '';
    const both = () => !adm.trainer && coachOf(c.trainer) && l.some((x) => x.k);
    const show = (keep = '') => {
      const mine = l.filter((x) => !both() || (x.k || '') === k), w = mine.some((x) => x.w);
      A.sheet(`<h3>${esc(c.name || c.phone)}</h3>${both() ? `<div class="mn-seg" role="group">${[['', coachOf(c.trainer).name.split(' ')[0]], ['own', 'До екипа']].map(([v, t]) => `<button type="button" data-k="${v}" aria-pressed="${k === v}">${esc(t)}</button>`).join('')}</div>` : ''}<div class="mn-chat">${bubbles(mine, c.name || c.phone) || '<p class="muted">Още няма съобщения.</p>'}</div>
        ${w ? `<div class="xchips">${SAYS.map((x) => `<button type="button" class="xchip" data-l>${x}</button>`).join('')}</div>` : ''}<p class="err" id="mn-err"></p><div class="mn-say"><textarea id="mn-tx" rows="2" maxlength="600" placeholder="${w ? 'Вашият отговор' : 'Съобщение'}" aria-label="Съобщение">${esc(keep)}</textarea><button type="button" data-send aria-label="Изпрати">${ic('chev')}</button></div>${w ? '<button type="button" class="btn quiet" data-done>Без отговор</button>' : ''}`, tap);
      const sh = document.querySelector('.sheet'); sh.classList.remove('swap'); sh.scrollTop = sh.scrollHeight;
    };
    const tap = async (e) => {
      const at = (s) => e.target.closest(s), v = at('[data-k]'), done = at('[data-done]'), b = done || at('[data-send]');
      if (v) { k = v.dataset.k; show($('mn-tx').value); return; }
      if (at('[data-l]')) { $('mn-tx').value = at('[data-l]').textContent; $('mn-tx').focus(); return; }
      if (!b) return;
      const t = $('mn-tx').value.trim(); if (!done && t.length < 2) { $('mn-err').textContent = 'Напишете отговор.'; return; }
      b.disabled = true;
      const r = await adm.api('POST', 'admin/menu-talk', { phone: c.phone, ...(k ? { k } : {}), ...(done ? { done: true } : { t }) }).catch(() => ({ status: 0 }));
      if (r.status !== 200) { b.disabled = false; $('mn-err').textContent = 'Не се изпрати. Опитайте отново.'; return; }
      l = r.d.l; const left = l.filter((x) => x.w).pop();
      if (adm.cur === c) { c.ask = left ? { t: left.t, k: left.k || '', n: 1 } : null; admDraw(); } else admList();
      if (left && both()) { k = left.k || ''; show(); } else A.closeSheet();
      A.toast(done ? 'Отбелязано' : r.d.pushed ? 'Изпратено. Клиентът получи известие.' : 'Изпратено ✓');
    };
    show();
  }
  /* the person behind the menu: a call, a forgotten PIN, whose client it is */
  function admWho(c) {
    const tel = String(c.phone).replace(/[^\d+]/g, ''), own = coachOf(c.trainer);
    A.sheet(`<h3>${esc(c.name || c.phone)}</h3>${c.at ? '' : '<p class="muted">Има регистрация, но още не е попълнен въпросникът.</p>'}<div class="mn-nav"><a class="btn sec" href="tel:${esc(tel)}">${ic('phone')}Обади се</a><a class="btn sec" href="viber://chat?number=${encodeURIComponent(tel)}">${ic('chat')}Viber</a></div>
      ${c.scale ? '' : `<button type="button" class="xfood mn-line" data-w="body"><span class="xf-ic xf-body">${ic('scale')}</span><span><b>Измерване</b><small>Менюто ще се състави по него</small></span>${ic('chev')}</button>${A.cfg().menuTalk ? `<button type="button" class="xfood mn-line" data-w="talk"><span class="xf-ic mn-vio">${ic('chat')}</span><span><b>Съобщения</b>${c.need ? `<small class="ml-nd">${esc(c.need[0])}</small>` : ''}</span>${ic('chev')}</button>` : ''}`}${A.cfg().pinLogin ? `<button type="button" class="xfood mn-line" data-w="pin"><span class="xf-ic mn-gry">${ic('lock')}</span><span><b>Забравен ПИН</b><small>При следващия вход клиентът избира нов</small></span></button>` : ''}
      ${adm.trainer ? `<button type="button" class="xfood mn-line" data-w="off"><span class="xf-ic mn-gry">${ic('x')}</span><span><b>Премахни от групата ми</b><small>Клиентът остава при администратора</small></span></button>`
      : adm.names.length ? `<p class="sec-title">${ROLE()[0]}</p><label class="f"><select id="ma-t2" aria-label="${ROLE()[0]}"><option value="">Без ${ROLE()[1]}</option>${adm.names.filter((t) => t.active || t === own).map((t) => `<option value="${esc(t.id)}"${t === own ? ' selected' : ''}>${esc(t.name + (t.place ? ' · ' + t.place : ''))}</option>`).join('')}</select></label>` : ''}`, async (e) => {
      const b = e.target.closest('[data-w]'); if (!b) return;
      if (b.dataset.w === 'body') { admBody(c); return; }
      if (b.dataset.w === 'talk') { admTalk(c); return; }
      const off = b.dataset.w === 'off';
      if (!confirm(off ? `${c.name || c.phone} ще излезе от групата Ви. Да продължа ли?` : 'Старият ПИН ще спре да работи. Да продължа ли?')) return;
      const r = await adm.api('POST', off ? 'admin/menu-release' : 'admin/pin-reset', { phone: c.phone }).catch(() => ({ status: 0 }));
      if (r.status !== 200) { A.toast('Не се получи. Опитайте отново.'); return; }
      A.closeSheet(); A.toast(off ? 'Премахнато от групата' : 'Готово. Клиентът избира нов ПИН при вход.'); if (off) admList();
    });
    if ($('ma-t2')) $('ma-t2').onchange = async (e) => {
      const r = await adm.api('POST', 'admin/menu-trainer', { phone: c.phone, trainer: e.target.value }).catch(() => ({ status: 0 }));
      A.toast(r.status === 200 ? 'Запазено' : 'Не се получи. Опитайте отново.');
      if (r.status === 200) { A.closeSheet(); if (adm.cur) { adm.cur.trainer = e.target.value; admDraw(); } else admList(); }
    };
  }
  /* what the client sees under „Добавки“: each one can be taken away */
  function admSups() {
    const c = adm.cur, off = (k) => ((c.opts || {}).nosup || []).includes(k);
    A.sheet(`<h3>Добавки</h3>${c.sups.map((x) => `<button type="button" class="xfood mn-line ml-sw" data-sk="${esc(x.k)}" role="switch" aria-checked="${!off(x.k)}"><span class="xf-ic mn-vio">${ic('pill')}</span><span><b>${esc(x.n)}</b><small>${esc(x.d)}, ${esc(x.t)}</small><small>${esc(x.x)}</small></span><i></i></button>`).join('')}`, async (e) => {
      const b = e.target.closest('[data-sk]'); if (!b) return;
      const on = b.getAttribute('aria-checked') !== 'true';
      if (await admDo(null, 'admin/menu-sup', { k: b.dataset.sk, on })) b.setAttribute('aria-checked', on);
    });
  }
  /* „Нагласи“: three ready choices of calories, the meals, the products in the menu to take out by a tap */
  function admSet() {
    const c = adm.cur, d = c.draft, o = c.opts || {}, a = c.a, r50 = (x) => Math.round(x / 50) * 50, out = new Set(split(o.exclude));
    const K = d ? [['less', 'По-малко', Math.max(d.lo, r50(d.auto * 0.9))], ['rec', 'Препоръчано', d.auto], ['more', 'Повече', Math.min(d.hi, r50(d.auto * 1.1))]].filter(([k, , v]) => k === 'rec' || Math.abs(v - d.auto) >= 50) : [];
    const k0 = !d ? 'rec' : o.kcal ? (K.find((x) => x[2] === d.kcal) || [''])[0] : o.level || 'rec';
    let k = k0, meals = o.meals || a.meals, nofree = Boolean(o.nofree);
    const n = {};
    if (d) for (const m of d.days.flat()) for (const l of m.d) { const x = grams(l)[0]; if (Art.kind(x) !== 'oil') n[x] = (n[x] || 0) + 1; }
    const list = [...new Set([...out, ...Object.keys(n).sort((x, y) => n[y] - n[x]).slice(0, 12)])];
    A.sheet(`<h3>Настройки<button type="button" class="ibtn" data-i aria-label="Подробно">${ic('info')}</button></h3>
      ${K.length ? `<p class="sec-title">Калории на ден</p><div class="mn-3k pick">${K.map(([x, t, v]) => `<button type="button" data-kc="${x}" aria-pressed="${x === k}"><b>${thou(v)}</b><small>${t}</small></button>`).join('')}</div>` : ''}
      <p class="sec-title">Хранения</p><div class="seg">${places(a.breakfast).map(([v]) => `<button type="button" data-ml="${v}" aria-pressed="${v === meals}">${v}</button>`).join('')}</div>
      <p class="sec-title">Без тези продукти</p><div class="mn-tiles out">${list.map((x) => `<button type="button" data-ex="${esc(x)}" aria-pressed="${out.has(x)}">${Art.art(x)}<b>${esc(x)}</b><i>${ic('x')}</i></button>`).join('')}</div>
      <label class="f"><input id="ma-x" maxlength="80" placeholder="Друг продукт" aria-label="Друг продукт"></label>
      <p class="sec-title">Тегло</p><div class="mn-wt"><label class="f"><input id="ma-w" inputmode="decimal" maxlength="5" value="${num(o.w || a.w)}" aria-label="Тегло, кг"></label><span>кг</span><button type="button" class="btn sec" data-sc>${ic('scale')}От измерването</button></div>
      ${d && d.freeOk ? `<button type="button" class="xfood mn-line ml-sw" data-nf role="switch" aria-checked="${!o.nofree}"><span class="xf-ic xf-goals">${ic('gift')}</span><span><b>Свободно хранене</b><small>Веднъж седмично, в събота или неделя</small></span><i></i></button>` : ''}
      ${adm.names.length ? `<p class="sec-title">${ROLE()[0]}</p><label class="f"><select id="ma-t" aria-label="${ROLE()[0]}"><option value="">Без ${ROLE()[1]}</option>${adm.names.filter((t) => t.active || t.id === c.trainer).map((t) => `<option value="${esc(t.id)}"${t.id === c.trainer ? ' selected' : ''}>${esc(t.name + (t.place ? ' · ' + t.place : ''))}</option>`).join('')}</select></label>` : ''}
      <button class="btn" data-go>Готово</button>`, async (e) => {
      const q1 = (s) => e.target.closest(s), on = (s, b) => document.querySelectorAll(`.sheet ${s}`).forEach((x) => x.setAttribute('aria-pressed', x === b));
      const kc = q1('[data-kc]'), ml = q1('[data-ml]'), ex = q1('[data-ex]'), sc = q1('[data-sc]'), go = q1('[data-go]');
      if (q1('[data-i]')) note('Калории и тегло', `<p>„Препоръчано“ се смята от теглото, ръста, възрастта, движението и целта.${d ? ` Безопасни граници: ${thou(d.lo)}–${thou(d.hi)} kcal.` : ''}</p>${d && d.more ? `<p>${d.more > Number(meals) ? `Тук има ${d.more} хранения: при по-малко порциите стават твърде големи${d.breakfast ? ', затова има и закуска' : ''}.` : `Тук има ${d.more} хранения: при рефлукс късната закуска отпада.`}</p>` : ''}`);
      const nf = q1('[data-nf]'); if (nf) { nofree = !nofree; nf.setAttribute('aria-checked', !nofree); }
      if (kc) { k = kc.dataset.kc; on('[data-kc]', kc); }
      if (ml) { meals = ml.dataset.ml; on('[data-ml]', ml); }
      if (ex) { const x = ex.dataset.ex; if (out.has(x)) out.delete(x); else out.add(x); ex.setAttribute('aria-pressed', out.has(x)); }
      if (sc && lose() && (await admDo(sc, 'admin/menu-make', { scale: true }, (x) => (x.scale.length ? 'Взето от последното измерване' : 'Няма измерване за този клиент')))) A.closeSheet();
      if (!go) return;
      const w = Number($('ma-w').value.replace(',', '.')) || 0, t = $('ma-t') ? $('ma-t').value : c.trainer, exclude = [...out, ...split($('ma-x').value)].join(', ');
      if (t !== c.trainer && !(await admDo(go, 'admin/menu-trainer', { trainer: t }))) return;
      const same = d && k === k0 && meals === (o.meals || a.meals) && exclude === split(o.exclude).join(', ') && w === (o.w || a.w) && nofree === Boolean(o.nofree);
      if (same) { A.closeSheet(); return; }
      if (!lose()) return;
      if (await admDo(go, 'admin/menu-make', { w, meals, exclude, nofree, ...(k ? { level: k } : {}) })) A.closeSheet();
    });
  }
  const lose = () => !(adm.cur.opts || {}).hand || confirm('Ръчните промени по ястията ще се изгубят. Да продължа ли?');
  /* a note for the client: ready ones first */
  function admNote() {
    const g = adm.cur.a.goal, L = ['Пийте вода преди всяко хранене.', 'Гответе вечерята предварително.', ...(g === 'loss' ? ['Ако огладнеете, добавете зеленчуци.'] : []), ...(g === 'muscle' ? ['Не пропускайте белтъчините след тренировка.'] : []), 'Чудесно се справяте!'];
    A.sheet(`<h3>Бележка към клиента</h3><div class="xchips">${L.map((x) => `<button type="button" class="xchip" data-l="${esc(x)}">${esc(x)}</button>`).join('')}</div><label class="f"><textarea id="ma-n" maxlength="400" aria-label="Бележка">${esc(adm.note)}</textarea></label><button class="btn" data-go>Готово</button>`, (e) => {
      const l = e.target.closest('[data-l]');
      if (l) { const v = $('ma-n').value.trim(); if (!v.includes(l.dataset.l)) $('ma-n').value = (v ? v + ' ' : '') + l.dataset.l; }
      if (e.target.closest('[data-go]')) { adm.note = $('ma-n').value.trim(); A.closeSheet(); admDraw(); }
    });
  }
  async function admDo(b, path, data, say) {
    const at = adm.cur;
    if (b) A.busy(b, '…');
    const r = await adm.api('POST', path, { phone: at.phone, v: at.draftAt, ...data }).catch(() => ({ status: 0, d: {} }));
    if (b) A.unbusy(b);
    if (!adm || adm.cur !== at) return false;
    if (r.status === 409 && r.d.error === 'stale') {   // the other person was first: what is there now
      const x = await adm.api('GET', 'admin/menu?phone=' + encodeURIComponent(at.phone));
      if (x.status === 200) { A.closeSheet(); adm.cur = x.d; admDraw(); }
      A.toast('Менюто вече е променено. Показана е последната версия.'); return false;
    }
    if (r.status === 402) { A.closeSheet(); A.toast('Има неплатена сметка. Вижте я в „Сметка“.'); return false; }
    if (r.status === 404) { A.closeSheet(); admList(); A.toast('Клиентът вече не е във Вашата група.'); return false; }
    if (r.status === 409 && (r.d.error === 'changed' || r.d.error === 'stop')) { A.closeSheet(); A.toast(r.d.error === 'stop' ? 'Клиентът отбеляза състояние, при което меню не се съставя.' : 'Има нови отговори. Менюто е съставено наново.'); await admOpen(at.phone); return false; }
    if (r.status === 409 && r.d.error === 'range') { A.toast(`Денят трябва да остане между ${thou(r.d.lo)} и ${thou(r.d.hi)} kcal.`); return false; }
    if (r.status !== 200) { A.toast(r.status === 422 ? 'Меню не може да се състави. Махнете част от ограниченията.' : 'Не се получи. Опитайте отново.'); return false; }
    adm.cur = r.d; admDraw();
    if (say) A.toast(say(r.d));
    return true;
  }
  async function admOpen(phone) {
    adm.box.innerHTML = `<div class="mn-none">${plate(SHOW, 'big wait')}<p>Съставяне на менюто…</p></div>`;   // made by itself from the answers and the scale
    const r = await adm.api('GET', 'admin/menu?phone=' + encodeURIComponent(phone)).catch(() => ({ status: 0 }));
    if (!adm || !adm.box.isConnected) return;
    if (r.status !== 200) { A.toast('Не се получи. Опитайте отново.'); admList(); return; }
    adm.cur = r.d; adm.day = 0; adm.note = r.d.note || ''; admDraw(); const s = adm.box.closest('.adm'); if (s) s.scrollTop = 0;
  }
  async function admClick(e) {
    const ap = e.target.closest('[data-ap]'); if (ap) { applySheet(adm.apply.find((a) => a.id === ap.dataset.ap), adm.api, () => admList()); return; }
    const q1 = (s) => e.target.closest(s), c = q1('[data-mc]'), a = q1('[data-ma]'), d = q1('[data-md]'), m = q1('[data-mm]'), kd = q1('[data-kind]');
    if (kd) { adm.kind = adm.kind === kd.dataset.kind ? '' : kd.dataset.kind; admListDraw(); return; }
    const w = q1('[data-mw]'); if (w) { admWho(adm.wait.find((x) => x.phone === w.dataset.mw)); return; }
    if (c) { admOpen(c.dataset.mc); return; }
    if (d) { adm.day = Number(d.dataset.md); admDraw(); return; }
    if (m) { admMeal(Number(m.dataset.mm)); return; }
    if (!a) return;
    const k = a.dataset.ma;
    if (k === 'list') admList();
    else if (k === 'invite') inviteQr(adm.self);
    else if (k === 'new') admNew();
    else if (k === 'body') admBody(adm.cur);
    else if (k === 'reb') { if (lose()) admDo(a, 'admin/menu-make', { scale: true }, () => 'Преизчислено. Прегледайте и изпратете.'); }
    else if (k === 'who') admWho(adm.cur);
    else if (k === 'talk') admTalk(adm.cur);
    else if (k === 'ans') admAnswers();
    else if (k === 'weeks') admWeeks();
    else if (k === 'sups') admSups();
    else if (k === 'hours') {
      const on = !adm.cur.hours, r = await adm.api('POST', 'admin/client-hours', { phone: adm.cur.phone, on }).catch(() => ({ status: 0 }));
      if (r.status !== 200) { A.toast(r.d && r.d.error === 'has_hours' ? 'Клиентът има записан час. Първо се отказва той.' : 'Не се запази. Опитайте отново.'); return; }
      adm.cur.hours = on; admDraw(); A.toast(on ? 'Часовете са отключени' : 'Клиентът вижда само менюто');
    }
    else if (k === 'set') admSet();
    else if (k === 'note') admNote();
    else if (k === 'other') { if (lose()) admDo(a, 'admin/menu-make', { other: true }); }
    else if (k === 'send') admDo(a, 'admin/menu-send', { note: adm.note }, (x) => (x.pushed ? 'Изпратено. Клиентът получи известие.' : 'Изпратено ✓'));
  }
  /* the editor of one meal: the portion, another dish — the calories follow by themselves */
  function admMeal(i) {
    const at = adm.cur, x = at.draft.days[adm.day][i], p = x.p || 100;
    A.sheet(`${head(x)}<div class="mn-por"><span>Порция</span><button type="button" data-p="${p - 10}"${p <= 50 ? ' disabled' : ''} aria-label="По-малко">−</button><b>${p}%</b><button type="button" data-p="${p + 10}"${p >= 150 ? ' disabled' : ''} aria-label="Повече">+</button></div>
      ${others(x.alt.map((y, j) => [y, j]), 'Друго ястие')}<button type="button" class="btn sec" data-find>${ic('search')}Всички ястия</button><p class="sec-title">Продукти</p>${things(x)}${recipe(x)}`, async (e) => {
      const b = e.target.closest('[data-alt]'), s = e.target.closest('[data-p]'), f = e.target.closest('[data-find]');
      if (b && (await admDo(null, 'admin/menu-swap', { day: adm.day, i, alt: Number(b.dataset.alt) }))) A.closeSheet();
      if (s && !s.disabled) { document.querySelectorAll('.sheet [data-p]').forEach((y) => { y.disabled = true; }); await admDo(null, 'admin/menu-portion', { day: adm.day, i, p: Number(s.dataset.p) }); if (adm && adm.cur && document.querySelector('.sheet .mn-por')) { const sh = document.querySelector('.sheet'), y = sh.scrollTop; admMeal(i); sh.classList.remove('swap'); sh.scrollTop = y; } }
      if (f) admFind(f, i);
    });
  }
  async function admFind(b, i) {
    const at = adm.cur;
    A.busy(b, '…');
    const r = await adm.api('POST', 'admin/menu-dishes', { phone: at.phone, v: at.draftAt, day: adm.day, i }).catch(() => ({ status: 0 }));
    A.unbusy(b);
    if (!adm || adm.cur !== at) return;
    if (r.status === 409) { A.closeSheet(); A.toast('Менюто вече е променено. Показана е последната версия.'); admOpen(at.phone); return; }
    if (r.status !== 200) { A.toast('Не се получи. Опитайте отново.'); return; }
    const x = at.draft.days[adm.day][i];
    const rows = (w) => { const l = r.d.dishes.filter((d) => d.n.toLowerCase().includes(w)); return l.length ? l.map((d) => `<button type="button" class="mn-alt" data-n="${esc(d.n)}">${plate(d)}<span><b>${esc(d.n)}</b><small>${thou(d.k)} kcal${d.t ? ` · ${esc(d.t)} мин` : ''}</small></span></button>`).join('') : '<p class="empty">Няма такова ястие за този клиент.</p>'; };
    A.sheet(`<h3>${esc(x.s)}<button type="button" class="ibtn" data-fi aria-label="Кои ястия са тук">${ic('info')}</button></h3><label class="f"><input id="ma-q" placeholder="Ястие или продукт" autocomplete="off"></label><div id="ma-r">${rows('')}</div>`, async (e) => {
      if (e.target.closest('[data-fi]')) { note('Ястия', '<p>Само ястия, които отговарят на целта, режима и ограниченията на клиента. Най-горе са с най-близки калории.</p>'); return; }
      const c = e.target.closest('[data-n]');
      if (c && (await admDo(null, 'admin/menu-pick', { day: adm.day, i, n: c.dataset.n }))) A.closeSheet();
    });
    $('ma-q').oninput = (e) => { $('ma-r').innerHTML = rows(e.target.value.trim().toLowerCase()); };
  }

  /* ── the trainers (Настройки → Треньори, or Специалисти in a place for menus only): the name, the place, the phone, the code — shown once —, the link and the QR for clients ── */
  async function trainers(box, api) {
    let list = [], wants = [], bills = null;
    const draw = () => { box.innerHTML = `${applyRows(wants)}${list.map((t) => `<button type="button" class="xfood mn-line mn-adm" data-t="${esc(t.id)}">${face(t.name, t)}<span><b>${esc(t.name)}</b><small>${esc([t.place, `${t.clients} ${t.clients === 1 ? 'клиент' : 'клиенти'}`, t.waits ? `${t.waits} за преглед` : '', bills && bills[t.id] && bills[t.id].owes ? `дължи ${eur(bills[t.id].owes)}` : ''].filter(Boolean).join(' · '))}</small></span>${t.active ? ic('chev') : '<em class="mn-st">Спрян</em>'}</button>`).join('')}<button class="btn sec" type="button" data-t="">Добави ${ROLE()[1]}</button>${solo() ? '<button class="btn quiet" type="button" data-all>Обща връзка и QR</button>' : ''}`; };
    const post = async (b, data) => {
      A.busy(b, '…');
      const r = await api('POST', 'admin/trainer', data).catch(() => ({ status: 0, d: {} }));
      A.unbusy(b);
      if (r.status !== 200) { A.toast(r.d && r.d.error === 'name' ? 'Напишете име.' : r.d && r.d.error === 'phone' ? 'Проверете телефона.' : 'Не се получи. Опитайте отново.'); return null; }
      list = r.d.trainers; draw(); return r.d;
    };
    const edit = (t) => A.sheet(`<h3>${t ? esc(t.name) : `Нов ${ROLE()[1]}`}</h3><label class="f">Име<input id="mt-n" maxlength="60" value="${esc(t ? t.name : '')}" autocomplete="off"></label><label class="f">${solo() ? 'Място (по желание)' : 'Студио'}<input id="mt-p" maxlength="60" value="${esc(t ? t.place : '')}" autocomplete="off"></label><label class="f">Телефон за клиентите (по желание)<input id="mt-f" type="tel" maxlength="20" value="${esc(t ? t.phone : '')}" autocomplete="off"></label>
      <button class="btn" data-k="save">${t ? 'Запази' : 'Създай код'}</button>${t && t.active && canLink() ? `<div class="mn-nav"><button class="btn sec" data-k="page">Страница</button><button class="btn sec" data-k="qr">Връзка и QR</button></div>` : ''}${t && bills ? '<button class="btn sec" data-k="bill">Сметка</button>' : ''}${t && t.clients && list.some((x) => x.active && x.id !== t.id) ? `<label class="f">Прехвърли клиентите на<select id="mt-m"><option value="">Остават тук</option>${list.filter((x) => x.active && x.id !== t.id).map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select></label>` : ''}${t ? `<div class="mn-nav"><button class="btn sec" data-k="code">Нов код</button><button class="btn sec" data-k="stop">${t.active ? 'Спри достъпа' : 'Пусни достъпа'}</button></div>` : ''}`, async (e) => {
      const b = e.target.closest('[data-k]'); if (!b) return;
      const k = b.dataset.k, d = { ...(t ? { id: t.id } : {}), name: $('mt-n').value, place: $('mt-p').value, phone: $('mt-f').value, ...($('mt-m') && $('mt-m').value && k !== 'code' ? { move: $('mt-m').value } : {}) };
      if (k === 'qr') { inviteQr(t); return; }
      if (k === 'bill') { A.sheet(`<h3>${esc(t.name)}</h3><div data-bill></div>`); billView(document.querySelector('.sheet [data-bill]'), api, t.id); return; }
      if (k === 'page') { A.closeSheet(); pageEd(box, api, t.id, () => trainers(box, api)); return; }
      if (k === 'code' && !confirm('Старият код ще спре да работи. Да продължа ли?')) return;
      const r = await post(b, { ...d, ...(k === 'code' ? { code: true } : k === 'stop' ? { active: !t.active } : {}) });
      if (!r) return;
      if (r.code) showCode(list.find((x) => x.id === r.id), r.code); else { A.closeSheet(); A.toast(k === 'stop' ? (t.active ? 'Достъпът е спрян' : 'Достъпът е пуснат') : 'Запазено'); }
    });
    box.oninput = box.onchange = null;
    box.onclick = (e) => { const ap = e.target.closest('[data-ap]'); if (ap) { applySheet(wants.find((a) => a.id === ap.dataset.ap), api, (d) => { wants = d.apply || []; if (d.trainers) list = d.trainers; draw(); }); return; } if (e.target.closest('[data-all]')) { const n = A.cfg().brand.name; A.qr(n, forAll(), `Който се регистрира оттук, е при Вас и още няма ${ROLE()[1]}.`, `Регистрирайте се в ${n}:`); return; } const b = e.target.closest('[data-t]'); if (b) edit(list.find((t) => t.id === b.dataset.t) || null); };
    const r = await api('GET', 'admin/trainers').catch(() => ({ status: 0 }));
    if (r.status !== 200) { box.innerHTML = '<p class="err">Не успях да заредя.</p>'; return; }
    list = r.d.trainers; wants = r.d.apply || []; draw();
    if (A.app) return;
    const m = await api('GET', 'admin/menu-bill').catch(() => ({ status: 0 }));   // 404: no fees here
    if (m.status === 200) { bills = m.d.all; draw(); }
  }

  const css = document.createElement('style');
  css.textContent = `
.mn-av { overflow: hidden; } .mn-av img { width: 100%; height: 100%; object-fit: cover; } .sp-in { display: flex; flex: 1; align-items: center; gap: 12px; min-width: 0; padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.sp-cv { position: relative; aspect-ratio: 2 / 1; margin: -4px -4px 0; border-radius: 22px; background: radial-gradient(80% 90% at 15% 0, #4DB848, transparent 60%), linear-gradient(135deg, #0A6B66, #13915F); } .sp-cv img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; border-radius: inherit; }
.sp-hd { display: grid; justify-items: center; margin-top: -52px; text-align: center; } .sp-hd .mn-av { position: relative; width: 104px; height: 104px; border: 4px solid var(--card); background: color-mix(in srgb, #13915F 16%, var(--card)); color: #13915F; font-size: 34px; } .sp-hd h3 { margin: 10px 0 2px; font-size: 22px; } .sp-hd p { margin: 0; font-weight: 600; color: var(--food); } .sp-hd small { color: var(--muted); font-size: 14px; } .sp-hd .f { margin: 4px 0 0; } .sp .mn-nav { margin-top: 14px; } .sp-ro { margin: -4px 0 8px; font-weight: 600; color: var(--food); }
.sp-ch { display: flex; flex-wrap: wrap; justify-content: center; gap: 7px; margin: 16px 0 0; } .sp-ch span { padding: 6px 12px; border-radius: 999px; background: color-mix(in srgb, var(--food) 13%, transparent); color: var(--food); font-size: 14px; font-weight: 600; } .sp-tx { margin: 16px 0 12px; white-space: pre-line; line-height: 1.5; overflow-wrap: anywhere; } .sp-cr { display: grid; gap: 10px; margin: 14px 0; padding: 0; list-style: none; } .sp-cr li { display: flex; gap: 10px; line-height: 1.4; } .sp-cr .i { flex: none; width: 20px; height: 20px; margin-top: 2px; color: var(--food); }
.sp-ga { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; } .sp-ga img { display: block; width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: 16px; } .sp-t { position: relative; } .sp-t.add { display: grid; place-items: center; aspect-ratio: 1; border-radius: 16px; background: var(--soft); color: var(--muted); cursor: pointer; } .sp-t button { position: absolute; top: 0; right: 0; display: grid; place-items: center; width: 44px; height: 44px; padding: 0; border: 0; background: none; color: #fff; cursor: pointer; } .sp-t button .i { width: 26px; height: 26px; padding: 5px; border-radius: 50%; background: rgba(0, 0, 0, .55); }
.sp-av { position: relative; } .sp-cam { position: absolute; right: 8px; bottom: 8px; display: grid; place-items: center; width: 44px; height: 44px; border-radius: 50%; background: rgba(0, 0, 0, .5); color: #fff; cursor: pointer; } .sp-av .sp-cam { right: -12px; bottom: -6px; border: 3px solid var(--card); background: #13915F; } .sp-cam .i { width: 21px; height: 21px; }
.sp-ed, .sp-f { margin-bottom: 12px !important; } .sp-f p.f { margin: 14px 0 8px; } .sp-f > :first-child { margin-top: 0; } .sp-save { position: sticky; z-index: 3; bottom: calc(env(safe-area-inset-bottom) + 12px); } .sp-ok .btn { margin-top: 16px; } .sp-ok a { color: var(--food); font-size: 15px; }
.sp-why { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 14px 0 6px; text-align: center; font-size: 14px; font-weight: 600; line-height: 1.25; } .sp-why span { display: grid; place-items: center; width: 50px; height: 50px; margin: 0 auto 7px; border-radius: 50%; background: color-mix(in srgb, var(--food) 14%, transparent); color: var(--food); } .sp-why .i { width: 24px; height: 24px; } .sp-done h3 { margin: 0; } .sp-done .xf-ic { width: 64px; height: 64px; } .sp-done { padding: 26px 12px; }
.ml-wk { display: flex; align-items: center; gap: 12px; padding: 12px 14px !important; } .ml-wk > span:nth-child(2) { flex: 1; } .ml-wk b { display: block; margin-bottom: 7px; font-size: 18px; } .ml-wk small { font-size: 14px; font-weight: 400; color: var(--muted); } .ml-wk > .i { width: 20px; height: 20px; color: var(--food); } .mn-who { margin-left: auto; color: var(--brand); } .ml-tel { margin-left: auto; color: var(--food); } .mn-inv { margin-bottom: 14px; }
.ml-bd { display: grid; grid-template-columns: minmax(0, 1fr) 132px minmax(0, 1fr); align-items: center !important; gap: 4px !important; margin: 4px -6px -4px; padding-bottom: 16px; border-bottom: 1px solid var(--line); } .ml-bd > div:not(.fig) { display: grid; gap: 14px; } .ml-bd > div:not(.fig) > div { display: grid; justify-items: center; text-align: center; color: var(--a); }
.ml-bd .a1 { --a: #E39A12; } .ml-bd .a2 { --a: #EA6A2C; } .ml-bd .a0 { --a: #22A55E; } .ml-bd div > span { display: grid; place-items: center; width: 36px; height: 36px; margin-bottom: 4px; border-radius: 50%; background: color-mix(in srgb, var(--a) 15%, transparent); } .ml-bd span .i { width: 18px; height: 18px; } .ml-ot .ml-bd b { font-size: 13.500px; color: var(--text); } .ml-ot .ml-h { margin: 0 0 -6px; } .ml-ot .ml-bd small { margin: 0; font-size: 12.500px; line-height: 1.2; color: var(--muted); }
.ml-bd .fig { position: relative; display: block; width: 132px; height: 132px; } .ml-bd .fig > svg { position: absolute; inset: 0; width: 100%; height: 100%; } .ml-bd .fig > svg:first-child { transform: rotate(-90deg); } .ml-bd circle[pathLength] { fill: none; stroke: var(--a); stroke-width: 6; stroke-linecap: round; } .ml-bd .fig .man { inset: 20px; width: 92px; height: 92px; }
.ml-way { margin: 16px 0 0; padding-top: 14px; border-top: 1px solid var(--line); } .ml-way svg { display: block; width: 100%; height: auto; overflow: visible; } .ml-way circle { stroke: var(--card); stroke-width: 3; } .ml-way .s { fill: #0A6B66; } .ml-way .h { fill: #1FA866; } .ml-way .e { fill: #F59E0B; } .ml-way > div { display: flex; justify-content: space-between; gap: 8px; margin-top: 6px; } .ml-way span { display: grid; text-align: center; } .ml-way span:first-child { text-align: left; } .ml-way span:last-child { text-align: right; } .ml-way small { font-size: 13px; color: var(--muted); } .ml-way b { font-size: 15px; }
.mk { position: fixed; inset: 0; z-index: 58; overflow-y: auto; background: var(--bg); animation: mkIn .4s ease-out; --p: 0; } .mk::before { content: ""; position: fixed; inset: 0; pointer-events: none; background: radial-gradient(80% 46% at 50% 8%, rgba(31, 168, 102, .2), transparent 72%), radial-gradient(70% 40% at 100% 100%, rgba(3, 144, 156, .15), transparent 72%); } .mk-on { overflow: hidden; }
.mk-in { position: relative; display: flex; flex-direction: column; align-items: center; max-width: 460px; min-height: 100%; margin: 0 auto; padding: calc(env(safe-area-inset-top) + 44px) 20px calc(env(safe-area-inset-bottom) + 24px); } .mk-x { position: fixed; z-index: 1; top: calc(env(safe-area-inset-top) + 10px); right: 12px; }
.mk h2 { margin: 20px 0 14px; font-size: 23px; letter-spacing: -.02em; text-align: center; } .mk-m { display: flex; align-items: center; gap: 12px; width: min(100%, 320px); } .mk-m > i { flex: 1; height: 7px; border-radius: 9px; overflow: hidden; background: var(--slot-line, var(--soft)); } .mk-m em { display: block; height: 100%; width: calc(var(--p) * 100%); border-radius: 9px; background: linear-gradient(90deg, #0A6B66, #13915F 60%, #4DB848); transition: width .9s ease-out; } .mk-m b { min-width: 42px; text-align: right; font-size: 15px; font-variant-numeric: tabular-nums; }
.mk-s { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px 15px; margin: 15px 0 18px; padding: 0; list-style: none; } .mk-s li { display: inline-flex; align-items: center; gap: 6px; font-size: 13.500px; font-weight: 600; color: var(--muted); } .mk-s i { width: 13px; height: 13px; border-radius: 50%; border: 2px solid currentColor; opacity: .55; } .mk-s .on { color: var(--food); } .mk-s .on i { opacity: 1; animation: mkPulse 1.6s ease-in-out infinite; } .mk-s .ok { color: var(--food); } .mk-s .ok i { opacity: 1; background: currentColor; }
.mk-l { display: grid; width: 100%; padding: 4px 16px; border-radius: 24px; background: var(--card); box-shadow: 0 10px 30px rgba(6, 40, 38, .08); } .mk-l:empty { display: none; } .mk-l > div { display: grid; grid-template-columns: 18px 1fr; column-gap: 12px; padding: 11px 0; animation: mkRow .45s ease-out both; } .mk-l > div + div { border-top: 1px solid var(--line); } .mk-l > div > i { grid-row: 1 / span 2; width: 17px; height: 17px; margin-top: 2px; border-radius: 50%; border: 2px solid var(--food); border-right-color: transparent; animation: mkSpin .8s linear infinite; } .mk-l .ok > i { border-color: var(--food); background: var(--food) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M4.500 8.200l2.400 2.400 4.600-4.900' fill='none' stroke='%23fff' stroke-width='2.200' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") center / 15px no-repeat; animation: none; } .mk-l small { font-size: 13px; font-weight: 600; color: var(--food); } .mk-l span { font-size: 15.500px; line-height: 1.35; }
.mk-e { display: contents; text-align: center; } .mk-e .btn { position: sticky; bottom: calc(env(safe-area-inset-bottom) + 14px); flex: none; } .mk-e p { margin: 0; padding: 16px 0 14px; text-align: center; font-size: 15.500px; line-height: 1.4; color: var(--muted); } .mk-e .btn { animation: mkRow .45s ease-out both; }
.mk-orb { position: relative; width: 148px; height: 148px; --q: var(--p); } .mk-orb img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; } .mk-orb .base { opacity: .13; } .mk-orb .fill { position: absolute; inset: 0; clip-path: inset(calc((1 - var(--q)) * 100%) 0 0 0); transition: clip-path .9s ease-out; } .mk-orb .gl { position: absolute; inset: -22%; border-radius: 50%; background: radial-gradient(closest-side, rgba(19, 145, 95, .28), rgba(10, 107, 102, .12) 55%, transparent); animation: mkGlow 5s ease-in-out infinite; } .mk-orb > u { position: absolute; left: 8%; right: 8%; bottom: calc(var(--q) * 100%); height: 2px; border-radius: 2px; background: linear-gradient(90deg, transparent, #fff, transparent); box-shadow: 0 0 14px 3px rgba(78, 217, 135, .55); transition: bottom .9s ease-out, opacity .4s; }
.mk .mk-orb { width: 122px; height: 122px; margin-top: 4px; } .mk-orb.pl .mn-pl { position: absolute; inset: 0; } .mk.ok .mk-orb { animation: mkDone .8s ease-out; } .mk.ok .mk-orb > u { opacity: 0; } .mk-orb.wait { --q: .62; margin: 6px 0 4px; } .mk-orb.wait .fill { animation: mkTide 6s ease-in-out infinite; } .mk-orb.wait > u { display: none; } .mk-orb.up { --q: 1; width: 104px; height: 104px; margin: 6px auto 14px; } .mk-orb.up .fill { animation: mkUp 1.6s ease-out; } .mk-orb.up > u { opacity: 0; animation: mkLine 1.6s ease-out; } .mk-orb .dk { display: none; } @media (prefers-color-scheme: dark) { .mk-orb .lt { display: none; } .mk-orb .dk { display: block; } .mk-orb .base { opacity: .2; } }
.mn-bls { display: grid; gap: 10px; margin: 12px 0; } .mn-bls > .xfood { margin: 0; cursor: default; } .mn-bls > .xfood > span { flex: 1; } .mn-bls .mn-st { margin-left: auto; }
.mn-bill { position: relative; display: grid; gap: 2px; } .mn-bill > b { font-size: 34px; letter-spacing: -.02em; line-height: 1.15; } .mn-bill > small, .mn-bill > span { color: var(--muted); font-size: 14px; } .mn-bill > .ibtn { position: absolute; top: 12px; right: 12px; } .mn-adm > .btn.mini { flex: none; width: auto; margin: 0; }
@keyframes mkUp { from { clip-path: inset(100% 0 0 0); } } @keyframes mkLine { from { opacity: 1; bottom: 0; } 90% { opacity: 1; } } @keyframes mkIn { from { opacity: 0; } } @keyframes mkRow { from { opacity: 0; transform: translateY(12px); } } @keyframes mkSpin { to { transform: rotate(360deg); } } @keyframes mkGlow { 0%, 100% { transform: scale(.94); opacity: .7; } 50% { transform: scale(1.06); opacity: 1; } } @keyframes mkDone { 45% { transform: scale(1.09); } } @keyframes mkPulse { 50% { box-shadow: 0 0 0 5px color-mix(in srgb, currentColor 22%, transparent); } } @keyframes mkTide { 0%, 100% { clip-path: inset(58% 0 0 0); } 50% { clip-path: inset(18% 0 0 0); } }
@media (prefers-reduced-motion: reduce) { .mk, .mk * { animation: none !important; transition: none !important; } .mk-orb.wait .fill, .mk-orb .gl { animation: none; } }
.mn-seg { display: flex; gap: 2px; margin: 0 0 12px; padding: 3px; border-radius: 16px; background: var(--soft); } .mn-seg button { flex: 1; min-height: 44px; border: 0; border-radius: 13px; background: none; color: var(--muted); font: inherit; font-size: 15px; font-weight: 600; cursor: pointer; } .mn-seg [aria-pressed="true"] { background: var(--card); color: var(--text); box-shadow: 0 1px 4px rgba(0, 0, 0, .1); }
.ml-h { display: flex; align-items: center; justify-content: space-between; min-height: 44px; margin: 8px 4px -4px; font-size: 18px; letter-spacing: -.01em; }
.ml-top { display: flex; align-items: center; gap: 12px; } .ml-top > div { flex: 1; } .ml-top small { color: var(--muted); font-size: 13px; } .ml-top > div b { display: block; font-size: 34px; font-weight: 800; letter-spacing: -.03em; line-height: 1.1; } .ml-top b i { font-style: normal; font-size: 17px; font-weight: 600; color: var(--muted); }
.ml-bar { position: relative; height: 14px; margin: 20px 0 16px; border-radius: 14px; background: var(--soft); } .ml-bar i { position: absolute; top: 0; bottom: 0; border-radius: 14px; background: linear-gradient(90deg, #2fbf71, #118a4e); } .ml-bar em { position: absolute; top: 50%; width: 26px; height: 26px; margin: -13px 0 0 -13px; border-radius: 50%; background: #4F7DF3; border: 5px solid var(--card); box-shadow: 0 2px 8px rgba(0, 0, 0, .28); } .ml-bar u { position: absolute; top: -5px; bottom: -5px; width: 5px; margin-left: -2.500px; border-radius: 5px; background: #F59E0B; box-shadow: 0 0 0 3px var(--card); }
.ml-bt { display: grid; grid-template-columns: repeat(auto-fit, minmax(96px, 1fr)); gap: 8px; margin-top: 14px; } .ml-bt div { display: grid; align-content: start; gap: 2px; padding: 11px 12px; border-radius: 14px; background: color-mix(in srgb, var(--food) 8%, transparent); } .ml-bt small { color: var(--muted); font-size: 13px; } .ml-bt b { font-size: 18px; } .ml-bt em { font-style: normal; font-size: 13px; font-weight: 600; color: var(--muted); } .ml-bt .ok { color: var(--food); } .ml-bt .hi, .ml-bt .lo { color: color-mix(in srgb, #D97706 72%, var(--text)); }
.mn-bl { display: grid; } .mn-bl > div { display: flex; align-items: center; gap: 10px; padding: 11px 2px; border-bottom: 1px solid var(--line); } .mn-bl > div:last-child { border: 0; } .mn-bl span { flex: 1; } .mn-bl b { display: block; font-size: 16px; font-weight: 600; } .mn-bl small { color: var(--muted); font-size: 14px; } .mn-note .btn { margin: 10px 0 0; } .mn-note.warn b { display: block; }
.ml-key { display: flex; flex-wrap: wrap; gap: 6px 18px; font-size: 14px; } .ml-key span { display: inline-flex; align-items: center; gap: 7px; } .ml-key i { width: 10px; height: 10px; border-radius: 50%; } .ml-key .ok { background: #22A55E; } .ml-key .go { background: #F59E0B; }
.ml-r { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; text-align: center; } .ml-r > div { display: grid; justify-items: center; gap: 1px; } .ml-r span { position: relative; width: 62px; height: 62px; margin-bottom: 6px; color: var(--food); } .ml-r svg:first-child { width: 100%; height: 100%; transform: rotate(-90deg); } .ml-r svg:first-child circle { fill: none; stroke: var(--soft); stroke-width: 10; } .ml-r .on { stroke: var(--food); stroke-linecap: round; } .ml-r .i { position: absolute; inset: 0; width: 24px; height: 24px; margin: auto; } .ml-r b { font-size: 15px; white-space: nowrap; } .ml-r small { font-size: 12.500px; color: var(--muted); } .ml-r .low span { color: var(--supp); } .ml-r .low .on { stroke: var(--supp); } .ml-r .no span, .ml-r .no b { color: var(--muted); } .ml-r .no svg:first-child circle { stroke-dasharray: 5 9; stroke: var(--line); stroke-width: 6; }
.ml-e { display: grid; gap: 14px; } .ml-e > div { display: grid; grid-template-columns: 1fr auto; gap: 6px; font-size: 15px; } .ml-e span { color: var(--muted); } .ml-e > div i { grid-column: 1 / -1; display: block; height: 12px; border-radius: 12px; background: var(--soft); } .ml-e em { display: block; height: 100%; border-radius: 12px; } .ml-e .a em { background: linear-gradient(90deg, #F59E0B, #EA580C); } .ml-e .b em { background: linear-gradient(90deg, #2fbf71, #118a4e); } .ml-e p { display: flex; align-items: center; gap: 9px; margin: 0; font-size: 15px; } .ml-e p span { color: var(--text); } .ml-e p .i { flex: none; width: 19px; height: 19px; color: var(--food); }
.ml-g { display: grid; padding-top: 6px !important; padding-bottom: 6px !important; } .ml-g > * { display: grid; grid-template-columns: 112px 1fr 22px; align-items: center; gap: 12px; min-height: 44px; padding: 0; border: 0; background: none; color: inherit; font: inherit; font-size: 15px; text-align: left; } .ml-g i { display: block; height: 8px; border-radius: 8px; background: var(--soft); } .ml-g em { display: block; height: 100%; border-radius: 8px; background: var(--food); } .ml-g .i { width: 20px; height: 20px; color: var(--food); } .ml-g .low { cursor: pointer; } .ml-g .low em { background: var(--supp); } .ml-g .low .i { color: var(--supp); }
.ml-c { display: grid; gap: 10px; margin-bottom: 12px; } .ml-c > div { display: flex; align-items: center; gap: 13px; padding: 14px; border-radius: 22px; background: var(--card); } .ml-c b { display: block; font-size: 16px; } .ml-c small { display: block; margin-top: 2px; font-size: 14px; line-height: 1.35; color: var(--muted); }
.ml-s { display: grid; grid-template-columns: 1fr 22px 1fr; align-items: center; gap: 8px; text-align: center; } .ml-s > div { display: grid; justify-items: center; align-content: center; gap: 6px; } .ml-s .fa-art { width: 48px; height: 48px; } .ml-s > div:first-child .fa-art { opacity: .55; filter: grayscale(.5); } .ml-s small { color: var(--muted); font-size: 13.500px; line-height: 1.25; } .ml-s b { font-size: 14px; line-height: 1.25; } .ml-s > .i { width: 22px; height: 22px; color: var(--food); }
.ml-l { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin-bottom: 8px; } .ml-l button { display: grid; gap: 10px; padding: 15px 15px 13px; border: 0; border-radius: 22px; background: linear-gradient(160deg, color-mix(in srgb, var(--g) 22%, var(--card)), var(--card)); color: inherit; font: inherit; text-align: left; cursor: pointer; } .ml-l span { display: flex; } .ml-l .fa-art { width: 44px; height: 44px; margin-right: -7px; } .ml-l b { display: flex; align-items: center; gap: 8px; font-size: 17px; } .ml-l b::before { content: ""; width: 11px; height: 11px; border-radius: 50%; background: var(--g); } .g1 { --g: #22A55E; } .g2 { --g: #F2B01E; } .g3 { --g: #F2792B; } .g4 { --g: #DC4040; }
.ml-t { display: flex; align-items: center; gap: 9px; } .ml-t i { width: 13px; height: 13px; border-radius: 50%; background: var(--g); } .ml-v { display: grid; gap: 4px; } .ml-v > div { display: flex; align-items: center; gap: 14px; min-height: 60px; padding: 6px 0; } .ml-v > div + div { border-top: 1px solid var(--line); } .ml-v .fa-art { flex: none; width: 42px; height: 42px; } .ml-v b { display: block; font-size: 16px; line-height: 1.25; } .ml-v small { display: block; margin-top: 3px; font-size: 14px; line-height: 1.35; color: var(--muted); }
.ml-n { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; margin-bottom: 8px; } .ml-n > div { display: grid; justify-items: center; align-content: start; padding: 13px 4px 12px; border-radius: 20px; background: var(--card); text-align: center; } .ml-n .xf-ic { width: 40px; height: 40px; margin-bottom: 8px; } .ml-n b { font-size: 15.500px; white-space: nowrap; } .ml-n small { font-size: 12px; line-height: 1.2; color: var(--muted); }
.ml-q { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin-bottom: 8px; } .ml-q button { display: flex; align-items: center; gap: 11px; min-height: 68px; padding: 11px 12px; border: 0; border-radius: 20px; background: var(--card); color: inherit; font: inherit; text-align: left; cursor: pointer; } .ml-q b { min-width: 0; font-size: 14.500px; line-height: 1.2; hyphens: manual; overflow-wrap: anywhere; } .ml-q .xf-ic { flex: none; width: 40px; height: 40px; } .ml-q button:last-child:nth-child(odd) { grid-column: 1 / -1; }
.ml-car { display: flex; gap: 10px; margin: 0 -16px 14px; padding: 2px 16px; overflow-x: auto; scroll-snap-type: x proximity; scrollbar-width: none; } .ml-car .ml-s { flex: 0 0 232px; padding: 15px 10px; border-radius: 22px; background: var(--card); scroll-snap-align: center; }
.ml-who { display: flex; align-items: center; gap: 14px; margin-bottom: 14px; } .ml-who .mn-av { width: 56px; height: 56px; font-size: 19px; } .ml-who b { display: block; font-size: 20px; } .ml-who small { font-size: 15px; color: var(--muted); } .ml-me .mn-3k.wk { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 0; } .ml-me .mn-3k.wk div { background: var(--soft); }
.ml-p { display: flex; flex-wrap: wrap; gap: 7px; margin-top: 12px; } .ml-p > span { display: inline-flex; align-items: center; gap: 6px; padding: 6px 11px 6px 8px; border-radius: 999px; background: var(--soft); font-size: 14px; font-weight: 600; } .ml-p .i { width: 16px; height: 16px; color: var(--food); } .ml-p .fa-art { width: 20px; height: 20px; } .ml-p .no { position: relative; display: inline-grid; } .ml-p .no::after { content: ""; position: absolute; left: 9px; top: -1px; width: 2px; height: 23px; border-radius: 2px; background: var(--stop); transform: rotate(45deg); }
.ml-sw > i { flex: none; position: relative; width: 50px; height: 30px; border-radius: 30px; background: var(--slot-line); transition: background .2s; } .ml-sw > i::after { content: ""; position: absolute; left: 3px; top: 3px; width: 24px; height: 24px; border-radius: 50%; background: #fff; box-shadow: 0 1px 4px rgba(0, 0, 0, .3); transition: transform .2s; } .ml-sw[aria-checked="true"] > i { background: var(--food); } .ml-sw[aria-checked="true"] > i::after { transform: translateX(20px); }
.mn-sm { margin: 0 0 4px; font-size: 14px; } .xchip .fa-art { width: 22px; height: 22px; }
.ml-ot { display: grid; gap: 13px; } .ml-ot > div { display: flex; align-items: center; gap: 12px; } .ml-ot > div > span { flex: none; display: grid; place-items: center; width: 38px; height: 38px; border-radius: 50%; color: var(--food); background: color-mix(in srgb, currentColor 14%, transparent); } .ml-ot .i { width: 19px; height: 19px; } .ml-ot .s1 > span { color: var(--supp); } .ml-ot .s2 > span { color: #EA6A2C; } .ml-ot b { display: block; font-size: 15.500px; line-height: 1.25; } .ml-ot small { display: block; margin-top: 1px; font-size: 13.500px; line-height: 1.3; color: var(--muted); }
.ml-pg.n1 { grid-template-columns: 1fr 1fr; } .ml-pg.n2 { grid-template-columns: 1fr 1fr; } .ml-pg.n3 { grid-template-columns: repeat(3, 1fr); } .ml-pg em { display: inline-grid; margin-left: 4px; vertical-align: -2px; color: var(--food); } .ml-pg em .i { width: 15px; height: 15px; }
.ml-b > div { display: grid; grid-template-columns: 1fr auto; gap: 3px 10px; padding: 11px 0 13px; font-size: 15px; } .ml-b > div + div { border-top: 1px solid var(--line); } .ml-b b { font-variant-numeric: tabular-nums; } .ml-b b small { font-size: 12.500px; font-weight: 500; color: var(--muted); } .ml-b i { position: relative; grid-column: 1 / -1; display: block; height: 8px; margin-top: 7px; border-radius: 8px; background: color-mix(in srgb, var(--supp) 24%, var(--soft)); } .ml-b u { position: absolute; top: 0; bottom: 0; border-radius: 8px; background: var(--food); } .ml-b em { position: absolute; top: 50%; width: 18px; height: 18px; margin: -9px 0 0 -9px; border-radius: 50%; background: var(--food); border: 4px solid var(--card); box-shadow: 0 1px 5px rgba(0, 0, 0, .3); } .ml-b .low b { color: var(--supp); } .ml-b .low em { background: var(--supp); } .ml-b p { display: flex; gap: 9px; margin: 4px 0 0; padding-top: 13px; border-top: 1px solid var(--line); font-size: 14.500px; } .ml-b p .i { flex: none; width: 19px; height: 19px; color: var(--supp); }
.ml-fr { display: grid; place-items: center; flex: none; width: 64px; height: 64px; border-radius: 50%; } .ml-fr .i { width: 28px; height: 28px; } .mn-dish .ml-fr { width: 96px; height: 96px; margin: 4px auto 10px; } .mn-dish .ml-fr .i { width: 42px; height: 42px; }
.ml-add { display: flex; align-items: center; justify-content: center; gap: 9px; width: 100%; min-height: 48px; margin: 0 0 12px; border: 0; border-radius: 18px; background: none; color: var(--food); font: inherit; font-size: 15.500px; font-weight: 600; cursor: pointer; } .ml-add .i { width: 18px; height: 18px; } .ml-x .mn-open { cursor: default; } .ml-x .ibtn { flex: none; margin-right: 8px; }
.ml-so p { margin-bottom: 8px !important; } .ml-so p b { flex: 1; } .mn-daily.ml-so button { min-height: 0; } .ml-so ol { display: grid; gap: 2px; margin: 0; padding: 0; list-style: none; } .ml-so li { display: flex; align-items: center; gap: 12px; min-height: 38px; font-size: 15.500px; } .ml-so li .i { flex: none; width: 20px; height: 20px; margin: 0 10px; color: var(--food); }
.ml-tm { display: grid; gap: 2px; margin: -4px 0 12px; padding: 4px 16px; border-radius: 20px; background: var(--card); } .ml-tm.hidden { display: none; } .ml-tm label { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 50px; font-size: 15.500px; } .ml-tm label + label { border-top: 1px solid var(--line); } .ml-tm input { width: auto; min-width: 104px; min-height: 40px; padding: 6px 10px; border: 0; border-radius: 12px; background: var(--soft); color: var(--text); font: inherit; font-size: 16px; text-align: center; }
.mn-por.ml-pp { margin: 14px 0 12px; } .ml-pp b { min-width: 92px; } .ml-pp button { width: 44px; height: 44px; } .ml-n.n3 { grid-template-columns: repeat(3, minmax(0, 1fr)); } .mn-adm small.ml-nd { color: #C2571B; } @media (prefers-color-scheme: dark) { .mn-adm small.ml-nd { color: #F5A06B; } }
.ml-sp { display: grid; padding-top: 4px !important; } .ml-sp button { display: flex; align-items: center; gap: 13px; min-height: 64px; padding: 8px 0; border: 0; border-bottom: 1px solid var(--line); background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; } .ml-sp button > span:nth-child(2) { flex: 1; } .ml-sp b { display: block; font-size: 16px; } .ml-sp small { font-size: 14px; color: var(--muted); } .ml-sp > button > .i { width: 18px; height: 18px; color: var(--muted); } .ml-sp p { display: flex; align-items: center; gap: 9px; margin: 13px 0 0; font-size: 14px; } .ml-sp p .i { flex: none; width: 18px; height: 18px; color: var(--supp); }
.ml-mv { display: flex; align-items: center; width: 100%; border: 0; color: inherit; font: inherit; text-align: center; cursor: pointer; } .ml-mv > span { flex: 1; display: grid; justify-items: center; gap: 2px; } .ml-mv > span .i { width: 23px; height: 23px; margin-bottom: 4px; color: var(--food); } .ml-mv b { font-size: 19px; letter-spacing: -.01em; white-space: nowrap; } .ml-mv small { font-size: 12.500px; line-height: 1.2; color: var(--muted); } .ml-mv > .i { flex: none; width: 18px; height: 18px; color: var(--muted); }
.ml-hw .xf-ic { flex: none; width: 42px; height: 42px; } .ml-hw > div { align-items: flex-start; padding: 12px 0; }
.ml-lb label { display: grid; grid-template-columns: 1fr 92px 82px; align-items: center; gap: 10px; min-height: 54px; font-size: 15.500px; } .ml-lb label + label { border-top: 1px solid var(--line); } .ml-lb input, .ml-lb select { width: 100%; min-height: 44px; border: 1px solid var(--line); border-radius: 12px; background: var(--card); color: inherit; font: inherit; } .ml-lb input { padding: 0 11px; text-align: right; font-weight: 700; } .ml-lb input:focus, .ml-lb select:focus { outline: none; border-color: var(--food); } .ml-lb small { font-size: 13.500px; color: var(--muted); } .ml-lb select { padding: 0 4px; font-size: 13.500px; }
body.menu-open #cal-card, body.menu-open #bnr, body.menu-open #sfoot, body.menu-open #bar, body.menu-open #next-btn { display: none !important; }
body.menu-wait #cal-card { visibility: hidden; }
#menu-home { --m0: #6366F1; --m1: #F59E0B; --m2: #F43F5E; } .mn-pl { --rim: #fff; --rim2: #E6E3EC; --in: #F8F7FB; }
.sheet, .adm { --m0: #6366F1; --m1: #F59E0B; --m2: #F43F5E; }
@media (prefers-color-scheme: dark) { .mn-pl { --rim: #34303C; --rim2: #4A4553; --in: #2A2731; } #menu-home, .sheet, .adm { --m0: #818CF8; --m1: #FBBF24; --m2: #FB7185; } }
.fa-rim { fill: var(--rim); stroke: var(--rim2); stroke-width: 1.500; } .fa-in { fill: var(--in); } .fa-art, .fa-plate { display: block; width: 100%; height: 100%; }
.mn-pl { flex: none; width: 64px; height: 64px; filter: drop-shadow(0 4px 10px rgba(20, 20, 40, .13)); } .mn-pl.big { width: 148px; height: 148px; }
.mn-pl.wait { animation: mnFloat 3.200s ease-in-out infinite; } @keyframes mnFloat { 50% { transform: translateY(-6px) rotate(4deg); } }
#menu-entry { display: flex; align-items: center; gap: 14px; width: 100%; text-align: left; font: inherit; color: var(--text); border: 0; cursor: pointer; padding: 14px; } #menu-entry.hidden { display: none; }
.mn-t { flex: 1; min-width: 0; display: grid; gap: 2px; } .mn-t b { font-size: 16px; font-weight: 650; line-height: 1.25; letter-spacing: -.01em; } .mn-t small { font-size: 13px; color: var(--muted); }
.mn-meta { display: flex; gap: 12px; } .mn-meta i { display: inline-flex; align-items: center; gap: 4px; font-style: normal; font-variant-numeric: tabular-nums; } .mn-meta .i { width: 14px; height: 14px; opacity: .8; }
.mn-go { color: var(--faint); flex: none; padding: 0 4px; } .mn-go .i { width: 18px; height: 18px; display: block; }
.mn-h { display: flex; align-items: center; margin: 6px 4px 14px; font-size: 26px; font-weight: 800; letter-spacing: -.025em; } .mn-h span { flex: 1; } .mn-h .ibtn { margin: -8px -6px; width: 44px; height: 44px; } .mn-h .ibtn .i { width: 21px; height: 21px; }
.mn-strip { display: grid; grid-template-columns: repeat(7, 1fr); gap: 5px; margin: 0 0 12px; } .mn-strip button { position: relative; min-height: 44px; padding: 8px 0 9px; border: 0; border-radius: 16px; background: none; color: var(--muted); font: inherit; display: grid; align-content: center; justify-items: center; gap: 2px; cursor: pointer; transition: background .2s, color .2s; }
.mn-strip .tr { position: absolute; top: 2px; right: 3px; color: #6366F1; line-height: 0; } .mn-strip .tr .i { width: 13px; height: 13px; } .mn-strip [aria-pressed="true"] .tr { color: #fff; }
.mn-h small { display: inline-block; margin-left: 10px; font-size: 14px; font-weight: 600; letter-spacing: 0; color: var(--muted); }
.mn-tags { display: flex; flex-wrap: wrap; gap: 6px; } .mn-tags em { font-style: normal; font-size: 13px; font-weight: 600; padding: 5px 10px; border-radius: 999px; background: color-mix(in srgb, var(--food) 14%, var(--card)); } .mn-rev .mn-tags { margin-top: 8px; } .mn-rev .mn-tags em { background: var(--card); }
.mn-big { display: grid; justify-items: center; gap: 4px; padding: 20px 12px 18px; margin: 4px 0 14px; border-radius: 22px; background: color-mix(in srgb, var(--food) 9%, var(--soft)); } .mn-big b { font-size: 46px; font-weight: 800; letter-spacing: -.03em; line-height: 1; font-variant-numeric: tabular-nums; } .mn-big b small { font-size: 18px; margin-left: 5px; color: var(--muted); letter-spacing: 0; } .mn-big em { font-style: normal; font-weight: 700; color: var(--food); } .mn-big span { display: flex; align-items: center; gap: 6px; font-size: 14px; color: var(--muted); } .mn-big .i { width: 17px; height: 17px; }
.mn-kns { display: grid; gap: 8px; margin: 12px 0 4px; } .mn-kn { margin: 0 !important; } .mn-kn > .i { color: var(--muted); } .mn-2f { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.mn-known { display: flex; align-items: center; gap: 10px; margin: 14px 0; padding: 12px 14px; border-radius: 18px; background: var(--soft); font-size: 15px; } .mn-known b { font-size: 21px; font-variant-numeric: tabular-nums; } .mn-prog.n3 { grid-template-columns: repeat(3, 1fr); }
.mn-lnk { display: flex; align-items: center; gap: 8px; min-height: 44px; padding: 0; border: 0; background: none; color: var(--food); font: inherit; font-size: 15px; font-weight: 600; } .mn-lnk .i { width: 19px; height: 19px; }
.mn-done { padding-top: 14px; } .mn-done p { margin: 0 0 14px; color: var(--muted); text-align: center; } .mn-done .mn-tags { justify-content: center; margin-bottom: 18px; } .mn-okb { margin: 0 auto 14px; display: grid; place-items: center; width: 76px; height: 76px; border-radius: 50%; color: #fff; background: linear-gradient(145deg, #2fbf71, #118a4e); box-shadow: 0 14px 30px -10px rgba(17, 138, 78, .6); } .mn-okb .i { width: 36px; height: 36px; } .mn-ctr { text-align: center; }
.mn-wk .mn-3k { margin: 2px 0 10px; } .mn-3k.wk div { padding: 10px 4px; border-radius: 16px; background: var(--card); text-align: center; } .sheet .mn-3k.wk div { background: var(--soft); } .mn-3k.wk b { display: block; font-size: 20px; font-variant-numeric: tabular-nums; } .mn-3k.wk small { font-size: 12px; color: var(--muted); } .mn-why { margin: 8px 2px 10px; font-size: 15px; line-height: 1.45; color: var(--muted); }
.mn-strip small { font-size: 12px; font-weight: 600; } .mn-strip b { font-size: 17px; color: var(--text); font-variant-numeric: tabular-nums; } .mn-strip .now::after { content: ""; position: absolute; bottom: 3px; width: 4px; height: 4px; border-radius: 50%; background: var(--food); }
.mn-strip [aria-pressed="true"] { background: linear-gradient(145deg, #2fbf71, #118a4e); color: #fff; box-shadow: 0 8px 18px -6px rgba(17, 138, 78, .55); } .mn-strip [aria-pressed="true"] b { color: #fff; } .mn-strip [aria-pressed="true"]::after { background: #fff; } .mn-strip button:not(:has(b)) small { font-size: 14px; }
.mn-card { margin-bottom: 12px !important; } .mn-hero { display: flex; align-items: center; gap: 20px; } .mn-rw { position: relative; flex: none; width: 126px; height: 126px; } .mn-rt { position: absolute; inset: 0; display: grid; align-content: center; justify-items: center; } .mn-rt b { font-size: 27px; font-weight: 800; letter-spacing: -.03em; line-height: 1.1; font-variant-numeric: tabular-nums; } .mn-rt small { color: var(--muted); font-size: 13px; }
.mn-ring { width: 100%; height: 100%; transform: rotate(-90deg); } .mn-ring circle { fill: none; stroke: var(--soft); stroke-width: 10; } .mn-ring .on { stroke: var(--food); stroke-linecap: round; transition: stroke-dasharray .5s cubic-bezier(.2, .8, .2, 1); } .mn-ring .m0 { stroke: var(--m0); } .mn-ring .m1 { stroke: var(--m1); } .mn-ring .m2 { stroke: var(--m2); }
.mn-rw.full .mn-rt { color: var(--food); } .mn-rw.full .mn-rt .i { width: 52px; height: 52px; stroke-width: 2.400; animation: mnPop .5s cubic-bezier(.3, 1.500, .5, 1) both; }
.mn-bars { flex: 1; min-width: 0; display: grid; gap: 11px; } .mn-bars div { display: grid; grid-template-columns: 1fr auto; gap: 5px 8px; align-items: baseline; font-size: 13px; } .mn-bars span { color: var(--muted); } .mn-bars b { font-size: 14px; font-variant-numeric: tabular-nums; }
.mn-bars i, .mn-prog1 { grid-column: 1 / -1; display: block; height: 6px; border-radius: 6px; background: var(--soft); overflow: hidden; } .mn-bars em, .mn-prog1 em { display: block; height: 100%; border-radius: 6px; background: var(--food); transition: width .5s cubic-bezier(.2, .8, .2, 1); } .mn-bars .m0 em { background: var(--m0); } .mn-bars .m1 em { background: var(--m1); } .mn-bars .m2 em { background: var(--m2); }
.mn-list { display: grid; gap: 10px; margin-bottom: 12px; } .mn-meal { display: flex; align-items: center; gap: 4px; padding-right: 10px; border-radius: 22px; background: var(--card); box-shadow: 0 1px 2px rgba(20, 20, 40, .04), 0 6px 20px -12px rgba(20, 20, 40, .16); transition: opacity .25s; }
.mn-open { flex: 1; min-width: 0; display: flex; align-items: center; gap: 13px; padding: 12px 0 12px 12px; border: 0; background: none; font: inherit; color: inherit; text-align: left; cursor: pointer; }
.mn-meal.now { box-shadow: 0 0 0 2px var(--food), 0 14px 30px -14px color-mix(in srgb, var(--food) 55%, transparent); } .mn-meal.now .mn-pl { width: 88px; height: 88px; } .mn-meal.now .mn-t b { font-size: 18px; } .mn-t em { font-style: normal; font-weight: 700; font-size: 12px; color: #fff; background: linear-gradient(145deg, #2fbf71, #118a4e); border-radius: 999px; padding: 2px 9px; margin-right: 7px; }
.mn-meal.done .mn-pl { filter: grayscale(.9); opacity: .5; } .mn-meal.done .mn-t { opacity: .55; }
.mn-ck { flex: none; width: 44px; height: 44px; padding: 0; border: 0; background: none; display: grid; place-items: center; cursor: pointer; } .mn-ck i { width: 32px; height: 32px; border-radius: 50%; border: 2px solid var(--slot-line); color: transparent; display: grid; place-items: center; transition: background .2s, border-color .2s; } .mn-ck .i { width: 18px; height: 18px; stroke-width: 2.800; } .mn-ck[aria-pressed="true"] i { background: var(--food); border-color: var(--food); color: #fff; } .mn-ck.pop i { animation: mnPop .45s cubic-bezier(.3, 1.500, .5, 1) both; } @keyframes mnPop { 0% { transform: scale(.4); } 65% { transform: scale(1.180); } 100% { transform: scale(1); } }
.mn-line { background: var(--card); margin: 0 0 10px !important; border-radius: 22px; box-shadow: 0 1px 2px rgba(20, 20, 40, .04), 0 6px 20px -12px rgba(20, 20, 40, .16); } .mn-line .mn-prog1 { margin-top: 8px; } .mn-w { cursor: default; } .mn-sp { flex: none; display: flex; align-items: center; gap: 10px; } .mn-sp svg { width: 80px; height: 36px; } .mn-sp polyline { fill: none; stroke: #4F7DF3; stroke-width: 2.600; stroke-linecap: round; stroke-linejoin: round; } .mn-sp circle { fill: #4F7DF3; } .mn-sp b { font-size: 15px !important; }
.mn-vio { background: linear-gradient(145deg, #A78BFA, #6D28D9) !important; } .mn-gry { background: linear-gradient(145deg, #94A3B8, #64748B) !important; }
.mn-empty { display: grid; justify-items: center; padding: 26px 18px 20px !important; } .mn-empty .btn { margin: 4px 0 0; } .mn-steps { list-style: none; width: 100%; display: flex; margin: 22px 0 18px; padding: 0; } .mn-steps li { position: relative; display: grid; justify-items: center; gap: 7px; flex: 1; font-size: 13px; color: var(--muted); } .mn-steps li + li::before { content: ""; position: absolute; top: 21px; right: calc(50% + 28px); width: calc(100% - 56px); height: 2px; border-radius: 2px; background: var(--line); } .mn-steps .done + li::before { background: var(--food); }
.mn-steps i { width: 44px; height: 44px; border-radius: 50%; display: grid; place-items: center; background: var(--soft); } .mn-steps .i { width: 20px; height: 20px; } .mn-steps .on { color: var(--text); font-weight: 650; } .mn-steps .on i { color: #fff; background: linear-gradient(145deg, #2fbf71, #118a4e); box-shadow: 0 8px 18px -6px rgba(17, 138, 78, .55); } .mn-steps .done i { color: var(--food); background: color-mix(in srgb, var(--food) 16%, transparent); }
.mn-note { display: flex; gap: 10px; align-items: flex-start; margin: 0 0 12px; padding: 13px 15px; border-radius: 18px; background: color-mix(in srgb, var(--food) 11%, var(--card)); font-size: 15px; line-height: 1.4; } .mn-note .i { flex: none; width: 20px; height: 20px; color: var(--food); } .mn-note.warn { background: color-mix(in srgb, var(--supp) 14%, var(--card)); } .mn-note.warn .i { color: var(--supp); } .sheet .mn-note { margin: 12px 0 4px; }
.mn-dish { display: block; text-align: center; margin: 4px 0 14px !important; } .mn-dish > .mn-pl { display: block; margin: 0 auto; } .mn-dish > small { display: block; color: var(--food); font-size: 13px; font-weight: 700; margin-top: 12px; } .mn-dish h3 { margin: 2px 0 12px; line-height: 1.2; text-wrap: balance; }
.mn-kpi { width: 100%; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; } .mn-kpi div { padding: 11px 2px 9px; border-radius: 16px; background: var(--soft); border-bottom: 3px solid var(--food); } .mn-kpi .m0 { border-color: var(--m0); } .mn-kpi .m1 { border-color: var(--m1); } .mn-kpi .m2 { border-color: var(--m2); } .mn-kpi b { display: block; font-size: 17px; letter-spacing: -.02em; } .mn-kpi small { font-size: 11.500px; color: var(--muted); letter-spacing: -.035em; }
.mn-tiles { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; } .mn-tiles > * { position: relative; min-width: 0; display: grid; justify-items: center; align-content: start; gap: 1px; padding: 12px 6px 10px; border: 0; border-radius: 18px; background: var(--soft); color: inherit; font: inherit; text-align: center; } .mn-tiles .fa-art { width: 42px; height: 42px; margin-bottom: 5px; transition: opacity .2s, filter .2s; } .mn-tiles b { font-size: 13.500px; font-weight: 600; line-height: 1.2; hyphens: auto; } .mn-tiles small { font-size: 12.500px; color: var(--muted); }
.mn-tiles button { cursor: pointer; } .mn-tiles button > i { position: absolute; top: 7px; right: 7px; width: 20px; height: 20px; border-radius: 50%; display: grid; place-items: center; color: #fff; background: var(--food); transform: scale(0); transition: transform .25s cubic-bezier(.3, 1.500, .5, 1); } .mn-tiles button > i .i { width: 12px; height: 12px; stroke-width: 3.200; } .mn-tiles [aria-pressed="true"] > i { transform: none; } .mn-tiles [aria-pressed="true"] .fa-art { opacity: .35; filter: grayscale(1); } .mn-tiles [aria-pressed="true"] b { color: var(--muted); } .mn-tiles.out button > i { background: var(--stop); }
.mn-rec .ico { font-style: normal; font-size: 15px; font-weight: 700; } .mn-rec span { padding-top: 7px; }
.mn-car { display: flex; gap: 10px; overflow-x: auto; margin: 0 -18px 12px; padding: 2px 18px 8px; scroll-snap-type: x proximity; scrollbar-width: none; } .mn-car::-webkit-scrollbar { display: none; } .mn-car button { flex: none; width: 138px; display: grid; justify-items: center; align-content: start; gap: 4px; padding: 14px 10px 12px; border: 0; border-radius: 20px; background: var(--soft); color: inherit; font: inherit; text-align: center; scroll-snap-align: center; cursor: pointer; } .mn-car .mn-pl { width: 76px; height: 76px; margin-bottom: 4px; } .mn-car b { font-size: 14px; font-weight: 600; line-height: 1.25; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; } .mn-car small { font-size: 13px; color: var(--muted); }
.mn-k { margin: 0 0 10px; color: var(--muted); font-size: 14px; } .mn-s { text-align: center; font-size: 13px; color: var(--muted); }
.mn-prog { display: flex; gap: 6px; margin: 4px 48px 14px 0; } .mn-prog i { flex: 1; height: 4px; border-radius: 4px; background: var(--soft); } .mn-prog .on { background: var(--food); } .mn-q { font-weight: 650; margin: 18px 0 10px; }
.mn-opt { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; } .mn-opt.n3 { grid-template-columns: repeat(3, 1fr); } .mn-opt button { display: grid; justify-items: center; align-content: start; gap: 9px; padding: 15px 6px 13px; border: 2px solid transparent; border-radius: 20px; background: var(--soft); color: inherit; font: inherit; text-align: center; cursor: pointer; transition: border-color .2s, background .2s; } .mn-opt b { font-size: 14px; font-weight: 600; line-height: 1.2; } .mn-opt [aria-pressed="true"] { border-color: var(--food); background: color-mix(in srgb, var(--food) 10%, var(--card)); }
.sheet .xchip:has(.fa-art) { display: inline-flex; align-items: center; gap: 7px; padding-left: 9px; min-height: 44px; } .xchip .fa-art { width: 24px; height: 24px; flex: none; }
.mn-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; align-items: end; margin-top: 10px; } .mn-nav { display: flex; gap: 10px; margin: 8px 0; } .mn-nav .btn { margin: 0; }
.mn-3k { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 0 0 12px; } .mn-3k button { position: relative; padding: 13px 6px 11px; border: 2px solid transparent; border-radius: 18px; background: var(--card); color: inherit; font: inherit; text-align: center; cursor: pointer; } .sheet .mn-3k button { background: var(--soft); } .mn-3k b { display: block; font-size: 22px; font-weight: 800; letter-spacing: -.02em; } .mn-3k.pick b { font-size: 19px; } .mn-3k small { font-size: 12.500px; color: var(--muted); } .mn-3k .warn { --d: var(--supp); } .mn-3k .ok { --d: var(--food); } .mn-3k .bad { --d: var(--stop); } .mn-3k:not(.pick) button::after { content: ""; position: absolute; top: 10px; right: 10px; width: 8px; height: 8px; border-radius: 50%; background: var(--d); } .mn-3k [aria-pressed="true"] { border-color: var(--d, var(--food)); }
.mn-av { flex: none !important; width: 46px; height: 46px; border-radius: 50%; display: grid; place-items: center; font-size: 15px; font-weight: 700; color: var(--brand); background: color-mix(in srgb, var(--brand) 13%, var(--card)); } .mn-adm.warn .mn-av { box-shadow: 0 0 0 2.500px var(--card), 0 0 0 4.500px var(--supp); } .mn-adm.ok .mn-av { box-shadow: 0 0 0 2.500px var(--card), 0 0 0 4.500px var(--food); } .mn-st { flex: none; font-style: normal; font-size: 13px; font-weight: 650; color: var(--supp); } .ok .mn-st { color: var(--food); } .bad .mn-st { color: var(--stop); }
#a-coach .mn-line { box-shadow: none; background: var(--soft); } .mn-none { display: grid; justify-items: center; gap: 16px; padding: 44px 24px; text-align: center; color: var(--muted); }
.mn-top { display: flex; align-items: center; gap: 12px; margin: 2px 0 14px; } .mn-top b { display: block; font-size: 20px; letter-spacing: -.02em; line-height: 1.2; } .mn-top small { color: var(--muted); font-size: 14px; } .mn-back { width: 44px; height: 44px; margin: 0 -8px 0 -12px; } .mn-back .i { transform: rotate(180deg); width: 22px; height: 22px; }
.policy:has(+ .mn-line), .policy:has(+ .mn-chk) { margin-bottom: 10px; }
.mn-chk { width: 100%; display: block; padding: 14px; margin: 0 0 10px; border: 0; border-radius: 22px; background: color-mix(in srgb, var(--food) 9%, var(--card)); color: inherit; font: inherit; text-align: left; cursor: pointer; } .mn-chk > b { display: flex; align-items: center; gap: 8px; font-size: 15px; margin-bottom: 10px; } .mn-chk > b .i { width: 20px; height: 20px; color: var(--food); } .mn-chk > b .i:last-child { margin-left: auto; width: 16px; height: 16px; color: var(--muted); } .mn-chk.warn { background: color-mix(in srgb, var(--supp) 11%, var(--card)); } .mn-chk.warn > b .i:first-child { color: var(--supp); }
.mn-chk > span { display: flex; flex-wrap: wrap; gap: 6px; } .mn-chk > span > span { display: inline-flex; align-items: center; gap: 6px; padding: 6px 11px 6px 8px; border-radius: 999px; background: var(--card); font-size: 13.500px; font-weight: 600; } .mn-chk span .i { width: 16px; height: 16px; color: var(--food); } .mn-chk span .warn .i { color: var(--supp); } .mn-chk .fa-art { width: 20px; height: 20px; } .mn-chk .no { position: relative; } .mn-chk .no::after { content: ""; position: absolute; left: -1px; right: -1px; top: 50%; height: 2px; border-radius: 2px; background: var(--stop); transform: rotate(-45deg); }
.mn-send { position: sticky; bottom: -36px; z-index: 5; display: flex; align-items: center; gap: 10px; margin-top: 14px; padding: 8px; border-radius: 24px; background: color-mix(in srgb, var(--card-solid, var(--card)) 82%, transparent); -webkit-backdrop-filter: blur(20px) saturate(1.600); backdrop-filter: blur(20px) saturate(1.600); box-shadow: 0 12px 34px -10px rgba(20, 20, 40, .35), inset 0 1px 0 var(--glass-edge, transparent); } .mn-send.low { bottom: -98px; } .mn-send .btn { margin: 0; flex: 1; } .mn-nt { position: relative; flex: none; width: 50px; height: 50px; border: 0; border-radius: 17px; background: var(--soft); color: var(--text); display: grid; place-items: center; cursor: pointer; } .mn-nt .i { width: 22px; height: 22px; } .mn-nt.on::after { content: ""; position: absolute; top: 9px; right: 9px; width: 9px; height: 9px; border-radius: 50%; background: var(--food); } .mn-ok { flex: 1; display: flex; align-items: center; justify-content: center; gap: 8px; min-height: 50px; font-weight: 650; color: var(--food); } .mn-ok .i { width: 20px; height: 20px; stroke-width: 2.600; }
.mn-ans { display: grid; } .mn-ans > div { display: grid; grid-template-columns: 34px 1fr; gap: 0 12px; padding: 10px 0; border-top: 1px solid var(--line); } .mn-ans > div:first-child { border: 0; } .mn-ans i { grid-row: span 2; width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center; color: var(--food); background: color-mix(in srgb, var(--food) 11%, transparent); } .mn-ans .i { width: 17px; height: 17px; } .mn-ans span { font-size: 13px; color: var(--muted); } .mn-ans b { font-size: 15.500px; font-weight: 600; overflow-wrap: anywhere; }
.mn-wt { display: flex; align-items: center; gap: 10px; } .mn-wt .f { flex: none; width: 92px; margin: 0; } .mn-wt .btn { flex: 1; margin: 0; }
.mn-por { display: flex; align-items: center; gap: 10px; margin: 0 0 6px; padding: 8px 8px 8px 16px; border-radius: 20px; background: var(--soft); } .mn-por span { flex: 1; font-weight: 600; } .mn-por b { min-width: 54px; text-align: center; font-size: 17px; font-variant-numeric: tabular-nums; } .mn-por button { width: 46px; height: 46px; border: 0; border-radius: 50%; background: var(--card); color: var(--text); font: inherit; font-size: 24px; line-height: 1; cursor: pointer; box-shadow: 0 3px 10px -4px rgba(20, 20, 40, .25); } .mn-por button:disabled { opacity: .35; }
.mn-alt { width: 100%; display: flex; align-items: center; gap: 12px; padding: 10px 0; border: 0; border-top: 1px solid var(--line); background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; } .mn-alt .mn-pl { width: 54px; height: 54px; } .mn-alt b { display: block; font-size: 15px; font-weight: 600; line-height: 1.25; } .mn-alt small { font-size: 13px; color: var(--muted); }
.mn-code { font-size: 38px; font-weight: 700; letter-spacing: .06em; text-align: center; margin: 14px 0 18px; font-variant-numeric: tabular-nums; } .mn-flt { margin: 0 0 12px !important; } .sheet .mn-tiles > *, .sheet .mn-car button, .sheet .mn-kpi div, .sheet .mn-3k button, .sheet .mn-opt button, .sheet .mn-por { background: var(--card); box-shadow: 0 4px 14px -10px rgba(20, 20, 40, .22); } .sheet .mn-por button { background: var(--soft); box-shadow: none; } .sheet .mn-opt [aria-pressed="true"] { background: color-mix(in srgb, var(--food) 10%, var(--card)); }
.mn-two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin: 0 0 12px; } .mn-two button { display: flex; align-items: center; gap: 10px; min-height: 64px; padding: 10px 12px; border: 0; border-radius: 22px; background: var(--card); color: inherit; font: inherit; font-size: 15px; text-align: left; line-height: 1.2; cursor: pointer; box-shadow: 0 1px 2px rgba(20, 20, 40, .04), 0 6px 20px -12px rgba(20, 20, 40, .16); } .mn-two .xf-ic { flex: none; }
.mn-blu { background: linear-gradient(145deg, #5AC8FA, #2F7BEA) !important; }
.mn-daily { margin: 0 0 12px; padding: 14px; border-radius: 22px; background: var(--card); box-shadow: 0 1px 2px rgba(20, 20, 40, .04), 0 6px 20px -12px rgba(20, 20, 40, .16); } .mn-daily p { display: flex; align-items: center; gap: 12px; margin: 0 0 12px; font-size: 16px; } .mn-daily .xf-ic, .mn-two .xf-ic { display: grid; place-items: center; width: 40px; height: 40px; border-radius: 13px; color: #fff; } .mn-daily > div { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 8px; }
.mn-daily button { min-height: 44px; border: 0; border-radius: 14px; background: var(--soft); color: inherit; font: inherit; font-size: 15px; font-weight: 600; cursor: pointer; }
.mn-feet { width: 100%; display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 6px; margin: 0 0 10px; padding: 14px 8px; border: 0; border-radius: 22px; background: var(--card); color: inherit; font: inherit; cursor: pointer; box-shadow: 0 1px 2px rgba(20, 20, 40, .04), 0 6px 20px -12px rgba(20, 20, 40, .16); } .mn-feet span { display: grid; justify-items: center; gap: 2px; } .mn-feet .i { width: 20px; height: 20px; color: #4F7DF3; } .mn-feet b { font-size: 19px; font-variant-numeric: tabular-nums; } .mn-feet small { font-size: 12px; color: var(--muted); }
.mn-ic .i { width: 26px; height: 26px; color: #4F7DF3; margin-bottom: 4px; }
.mn-goes { margin: 0 0 10px; padding: 12px 14px; border-radius: 18px; background: color-mix(in srgb, var(--food) 9%, var(--soft)); } .mn-goes.no { background: var(--soft); } .mn-goes p { display: flex; gap: 9px; margin: 0 0 6px; font-size: 15px; } .mn-goes p:last-child { margin: 0; } .mn-goes .i { flex: none; width: 18px; height: 18px; margin-top: 2px; color: var(--food); } .mn-goes.no .i { color: var(--muted); }
.mn-chat { display: grid; gap: 10px; } .mn-chat p { margin: 0; line-height: 1.45; } .mn-chat .me { justify-self: end; max-width: 84%; padding: 10px 14px; border-radius: 20px 20px 6px 20px; color: #fff; background: linear-gradient(145deg, #22a55f, #0f7a43); } .mn-chat .ai { justify-self: start; max-width: 90%; padding: 12px 14px; border-radius: 20px 20px 20px 6px; background: var(--soft); overflow-wrap: anywhere; } .mn-chat .ai > button { width: 100%; display: flex; align-items: center; gap: 10px; margin-top: 10px; padding: 8px 10px; border: 0; border-radius: 16px; background: var(--card); color: inherit; font: inherit; font-size: 14px; font-weight: 600; text-align: left; } .mn-chat .ai > button span:nth-child(2) { flex: 1; } .mn-chat .ai .mn-pl { width: 42px; height: 42px; } .mn-chat .ai > button .i { width: 16px; height: 16px; color: var(--faint); }
.mn-chat small, .mn-fine { font-size: 12.500px; color: var(--muted); } .mn-chat small button, .mn-fine button { min-height: 32px; padding: 4px 0; border: 0; background: none; color: inherit; font: inherit; text-decoration: underline; text-underline-offset: 3px; cursor: pointer; } .mn-fine { margin: 10px 0 0; text-align: center; }
.mn-chat .wait { display: flex; gap: 5px; padding: 16px; } .mn-chat .wait i { width: 8px; height: 8px; border-radius: 50%; background: var(--muted); animation: mnDot 1.100s ease-in-out infinite; } .mn-chat .wait i:nth-child(2) { animation-delay: .15s; } .mn-chat .wait i:nth-child(3) { animation-delay: .3s; } @keyframes mnDot { 50% { opacity: .25; transform: translateY(-3px); } }
.mn-chat > small { margin: -5px 6px 4px; } .mn-chat > small.r { justify-self: end; } .mn-chat .me, .mn-chat .ai > p { white-space: pre-line; overflow-wrap: anywhere; } .mn-say textarea { flex: 1; min-width: 0; min-height: 56px; margin: 0; padding: 13px 18px; border: 1px solid var(--slot-line); border-radius: 24px; background: var(--card); color: var(--text); font: inherit; font-size: 16px; line-height: 1.35; resize: none; } .mn-ask > span { flex: 1; overflow-wrap: anywhere; } .sheet .xchips { margin-top: 14px; }
.mn-try { display: grid; gap: 8px; } .mn-try button { min-height: 48px; padding: 10px 16px; border: 0; border-radius: 18px; background: var(--soft); color: inherit; font: inherit; font-size: 15px; font-weight: 600; text-align: left; cursor: pointer; }
.mn-say { display: flex; gap: 8px; align-items: center; } .mn-say input { flex: 1; min-width: 0; height: 48px; margin: 0; padding: 0 18px; border: 1px solid var(--slot-line); border-radius: 24px; background: var(--card); color: var(--text); font: inherit; font-size: 16px; } .mn-say button { flex: none; width: 48px; height: 48px; border: 0; border-radius: 50%; display: grid; place-items: center; color: #fff; background: linear-gradient(145deg, #2fbf71, #118a4e); cursor: pointer; } .mn-say button:disabled { opacity: .5; } .mn-say .i { width: 20px; height: 20px; transform: rotate(-90deg); }
.mn-cam { position: relative; display: grid; justify-items: center; gap: 4px; padding: 34px 16px; border-radius: 24px; background: color-mix(in srgb, var(--food) 9%, var(--soft)); cursor: pointer; } .mn-cam b { font-size: 18px; } .mn-cam small { color: var(--muted); font-size: 14px; } .mn-cam input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
.mn-look { position: relative; overflow: hidden; border-radius: 24px; margin-bottom: 12px; } .mn-look img { display: block; width: 100%; max-height: 52vh; object-fit: cover; } .mn-look i { position: absolute; left: 0; right: 0; height: 32%; background: linear-gradient(transparent, rgba(47, 191, 113, .5)); animation: mnScan 1.800s ease-in-out infinite alternate; } @keyframes mnScan { from { top: -32%; } to { top: 100%; } } .mn-ph { display: block; width: 148px; height: 148px; margin: 0 auto 12px; object-fit: cover; border-radius: 50%; }
@media (prefers-reduced-motion: reduce) { .mn-chat .wait i, .mn-look i { animation: none !important; } .mn-pl.wait, .mn-ck.pop i, .mn-rw.full .i { animation: none !important; } }`;

  function init() {
    if (mounted) { draw(); return; }
    if (A.cfg().menu === 'off') return;   // here only for the admin
    const cal = $('cal-card');
    cal.insertAdjacentHTML('beforebegin', '<button type="button" class="card hidden" id="menu-entry"></button><section class="hidden" id="menu-home"></section>');
    $('menu-home').onclick = onClick;
    $('menu-entry').onclick = show;
    mounted = true;
    if (first() && (!$('svlp') || (A.canBook && !A.canBook()))) document.body.classList.add('menu-open');
    draw(); refresh();
  }
  let looks = 0;   // „Менюто се подготвя“ open on the screen: it comes by itself (every 30 s, for 10 minutes at most)
  setInterval(() => { if (!mounted || !isOpen() || !waits() || document.visibilityState !== 'visible') { looks = 0; return; } if (looks++ < 20) refresh(); }, 30e3);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && mounted) { draw(); refresh(); } });

  window.StudioMenu = { talk: () => { if (talks() && signed()) openTalk(); }, body: () => ((st && st.menu && st.menu.body) || []).slice(-1)[0] || null, page: () => (isOpen() ? pg : ''), daily: daily24, init, show, hide, draw, refresh: () => refresh(true), admin, trainers, apply, APPLIES,
    reminder, feetOff, forget: () => { KEYS.forEach((k) => { try { localStorage.removeItem(key(k)); } catch (_) {} }); st = null; } };
  document.head.appendChild(css);   // the admin's part needs it too, when the menu is off for the client of this phone
  if (A.cfg() && A.cfg().menu && A.cfg().menu !== 'off') init();
})();
