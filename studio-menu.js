/* „Моето меню“ в XB-Studio (studio.html зарежда файла само при студио с настройка menu: on | first).
   Клиентът: въпросник → чака → меню (Днес · Седмица · Пазаруване). Специалистът: Клиенти → Менюта.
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
  const DIET = [['omni', 'Ям всичко'], ['vegetarian', 'Вегетарианско'], ['vegan', 'Веганско']];
  const INTOL = [['lactose', 'Лактоза'], ['gluten', 'Глутен'], ['nuts', 'Ядки'], ['eggs', 'Яйца'], ['fish', 'Риба и морски дарове'], ['soy', 'Соя']];
  const COND = [['diabetes', 'Диабет или инсулинова резистентност'], ['bp', 'Високо кръвно налягане'], ['cholesterol', 'Висок холестерол'], ['thyroid', 'Заболяване на щитовидната жлеза'],
    ['reflux', 'Рефлукс'], ['ibs', 'Раздразнено черво'], ['celiac', 'Целиакия'], ['liver', 'Мастен черен дроб'], ['gout', 'Подагра'], ['anemia', 'Анемия'],
    ['pcos', 'Поликистозни яйчници'], ['menopause', 'Менопауза'], ['postpartum', 'Раждане през последната година'],
    ['pregnancy', 'Бременност или кърмене'], ['kidney', 'Бъбречно заболяване'], ['eating', 'Хранително разстройство']];
  const name = (list, k) => (list.find((x) => x[0] === k) || ['', ''])[1];

  let st = load('state', null);      // { at, a, stop, menuAt, menu } — the server's last word
  let tab = 'today', day = -1, busy = false, mounted = false;
  const first = () => A.cfg().menu === 'first';
  const signed = () => Boolean(A.me().token && A.me().phone);
  const who = () => ({ phone: A.me().phone, token: A.me().token });
  const todayIx = () => (new Date(A.todayYmd() + 'T12:00:00Z').getUTCDay() + 6) % 7;   // Monday = 0
  const week = () => { const d = new Date(A.todayYmd() + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - todayIx()); return d.toISOString().slice(0, 10); };

  /* asked only when there is a reason: the hours' answer says a newer menu was sent; or the client waits for the first one */
  const waits = () => Boolean(st && st.a && !st.menu && !st.stop.length);
  async function refresh(force, age) {
    if (!signed() || busy) return;
    if (!force && st && !(A.menuAt() > st.menuAt) && Date.now() - (st.got || 0) < (age || (waits() ? 20e3 : 6 * 3600e3))) return;
    busy = true;
    const r = await A.api('POST', 'menu', { ...who(), v: st && st.menu ? st.menuAt : 0 }).catch(() => null);
    busy = false;
    if (!r || r.status !== 200) return;
    const isNew = r.d.menuAt && (!st || st.menuAt !== r.d.menuAt);
    st = { who: A.me().phone, at: r.d.at, a: r.d.a || null, stop: r.d.stop || [], menuAt: r.d.menuAt || 0, menu: r.d.same ? st.menu : r.d.menu || null, trainers: r.d.trainers || [], trainer: r.d.trainer || '', got: Date.now() };
    save('state', st);
    if (isNew) { save('swap', {}); save('cart', null); }   // another menu: the old changes do not fit it
    draw();
  }

  /* ── the chosen dish of each meal (the client's own „Друго ястие“ stays on the phone) ── */
  const swaps = () => load('swap', {});
  const mealAt = (d, i) => { const m = st.menu.days[d][i], k = swaps()[d + '.' + i]; return k >= 0 && m.alt[k] ? { ...m.alt[k], s: m.s } : m; };
  const dayMeals = (d) => st.menu.days[d].map((_, i) => mealAt(d, i));
  const eatenOf = () => { const e = load('eaten', {}); return e.day === A.todayYmd() ? e.l || [] : []; };

  /* ── the page ── */
  const IC = { 'Закуска': 'sun', 'Обяд': 'plate', 'Следобедна закуска': 'apple', 'Вечеря': 'moon', 'Късна закуска': 'clock' };
  const grams = (l) => { const m = /^(.*?)\s+(\d+)g(.*)$/.exec(l); return m ? [m[1], Number(m[2]), m[3]] : [l, 0, '']; };
  function ring(done, all) {
    const r = 42, c = 2 * Math.PI * r, p = all ? Math.min(1, done / all) : 0;
    return `<svg class="mn-ring" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="${r}"/><circle class="on" cx="50" cy="50" r="${r}" stroke-dasharray="${(c * p).toFixed(1)} ${c.toFixed(1)}"/></svg>`;
  }
  const mealRow = (d, i, check) => {
    const m = mealAt(d, i), on = check && eatenOf().includes(i);
    return `<div class="mn-meal${on ? ' done' : ''}"><button type="button" class="mn-open" data-meal="${d}.${i}"><span class="mn-ic">${ic(IC[m.s] || 'plate')}</span>
      <span class="mn-t"><small>${esc(m.s)}</small><b>${esc(m.n)}</b><small>${thou(m.k)} kcal${m.t ? ` · ${esc(m.t)} мин` : ''}</small></span></button>
      ${check ? `<button type="button" class="mn-ck" data-eat="${i}" aria-pressed="${on}" aria-label="Изядох го: ${esc(m.s)}"><i>${ic('check')}</i></button>` : `<span class="mn-go">${ic('chev')}</span>`}</div>`;
  };
  const DAYS = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'нд'];
  const sum = (ms, f) => ms.reduce((x, m) => x + f(m), 0);
  const macros = (ms) => `<div class="mn-mac">${[['Белтъчини', 0], ['Въглехидрати', 1], ['Мазнини', 2]].map(([t, k]) => `<div class="m${k}"><b>${Math.round(sum(ms, (m) => m.m[k]))} г</b><small>${t}</small></div>`).join('')}</div>`;

  function todayHtml() {
    const d = todayIx(), ms = dayMeals(d), e = eatenOf(), all = sum(ms, (m) => m.k), eaten = ms.reduce((x, m, i) => x + (e.includes(i) ? m.k : 0), 0);
    const body = st.menu.body || [], last = body[body.length - 1];
    return `<div class="mn-hero"><div class="mn-rw">${ring(eaten, all)}<div class="mn-rt"><b>${thou(eaten)}</b><small>от ${thou(all)} kcal</small></div></div>${macros(ms)}</div>
      ${st.menu.note ? `<div class="mn-note">${ic('chat')}<span>${esc(st.menu.note)}</span></div>` : ''}
      <div class="mn-list">${ms.map((_, i) => mealRow(d, i, true)).join('')}</div>
      ${last ? `<div class="mn-w">${ic('scale')}<span><b>${num(last.w)} кг</b><small>на кантара, ${date(last.t)}</small></span>${body.length > 1 ? `<span class="mn-wd"><b>${delta(last.w - body[0].w)} кг</b><small>от ${date(body[0].t)}</small></span>` : ''}</div>` : ''}`;
  }
  const delta = (x) => { const v = Math.round(x * 10) / 10; return (v > 0 ? '+' : v < 0 ? '−' : '') + num(Math.abs(v)); };
  function weekHtml() {
    const d = day < 0 ? todayIx() : day, ms = dayMeals(d);
    return `<div class="mn-days" role="group" aria-label="Ден">${DAYS.map((t, i) => `<button type="button" data-day="${i}" aria-pressed="${i === d}"${i === todayIx() ? ' class="now"' : ''}>${t}</button>`).join('')}</div>
      <p class="mn-sum"><b>${thou(sum(ms, (m) => m.k))} kcal</b></p>${macros(ms)}<div class="mn-list">${ms.map((_, i) => mealRow(d, i, false)).join('')}</div>`;
  }
  /* the week's foods added up on the phone; what is ticked stays ticked until Monday */
  const SHELF = ['Плодове и зеленчуци', 'Месо, риба и белтъчини', 'Млечни', 'Зърнени и варива', 'Ядки, мазнини и подправки'];
  const cart = () => { const c = load('cart', null); return c && c.week === week() ? c.l : []; };
  function shopHtml() {
    const tot = {}, got = cart();
    for (let d = todayIx(); d < 7; d++) for (const m of dayMeals(d)) for (const l of m.d) { const [n, g] = grams(l); tot[n] = (tot[n] || 0) + g; }
    const kg = (g) => (g >= 1000 ? num(Math.round(g / 100) / 10) + ' кг' : Math.ceil(g / 10) * 10 + ' г');
    const by = SHELF.map(() => []);
    Object.keys(tot).sort((a, b) => a.localeCompare(b, 'bg')).forEach((n) => by[(st.menu.shelf || {})[n] ?? 4].push(n));
    return `<p class="mn-sum">${todayIx() === 6 ? 'За днес' : 'От днес до неделя'}</p>${by.map((l, i) => (l.length ? `<p class="sec-title">${SHELF[i]}</p><div class="mn-shop">${l.map((n) =>
      `<button type="button" data-buy="${esc(n)}" aria-pressed="${got.includes(n)}"><i>${ic('check')}</i><span>${esc(n)}</span><small>${/^Яйца$/.test(n) ? Math.ceil(tot[n] / 50) + ' бр.' : kg(tot[n])}</small></button>`).join('')}</div>` : '')).join('')}`;
  }
  const head1 = (t, edit) => `<h2 class="mn-h"><span>${t}</span>${edit ? `<button type="button" class="ibtn" data-mn="ask" aria-label="Промени отговорите">${ic('pen')}</button>` : ''}<button type="button" class="ibtn" data-mn="info" aria-label="Как работи">${ic('info')}</button></h2>`;

  function body() {
    const steps = (n) => `<ol class="mn-steps">${[['doc', 'Въпросник'], ['scale', 'Кантар'], ['plate', 'Меню']].map(([i, t], k) => `<li class="${k < n ? 'done' : k === n ? 'on' : ''}"><i>${ic(k < n ? 'check' : i)}</i>${t}</li>`).join('')}</ol>`;
    if (!signed()) return `${head1('Моето меню')}${steps(0)}<button class="btn" data-mn="sign">Вход или регистрация</button>`;
    if (!st) return '<p class="muted" style="padding:30px 0;text-align:center">Зареждане…</p>';
    if (!st.a) return `${head1('Моето меню')}${steps(0)}<button class="btn" data-mn="ask">Попълни въпросника</button>`;
    if (st.stop.length && !st.menu) return `${head1('Моето меню', true)}<p class="mn-p">При ${esc(st.stop.join(', '))} храненето се определя с лекар.</p>`;
    if (!st.menu) return `${head1('Менюто се подготвя', true)}${steps(1)}`;
    return `${head1('Моето меню', true)}<div class="seg mn-seg">${[['today', 'Днес'], ['week', 'Седмица'], ['shop', 'Пазаруване']].map(([k, t]) => `<button type="button" data-tab2="${k}" aria-pressed="${tab === k}">${t}</button>`).join('')}</div>
      <div class="mn-body">${tab === 'today' ? todayHtml() : tab === 'week' ? weekHtml() : shopHtml()}</div>`;
  }
  const isOpen = () => document.body.classList.contains('menu-open');
  function draw() {
    if (!mounted) return;
    if (st && signed() && st.who !== A.me().phone) { ['state', 'swap', 'eaten', 'cart', 'draft'].forEach((k) => { try { localStorage.removeItem(key(k)); } catch (_) {} }); st = null; }   // another client on this phone
    if (signed() && (!st || A.menuAt() > st.menuAt)) refresh();
    const on = A.cfg().menu !== 'off';
    $('menu-entry').classList.toggle('hidden', !on || isOpen());
    $('menu-home').classList.toggle('hidden', !on || !isOpen());
    const sub = st && st.menu ? `Днес: ${thou(sum(dayMeals(todayIx()), (m) => m.k))} kcal` : st && st.a ? (st.stop.length ? '' : 'Подготвя се') : 'Меню по Вашите цели';
    $('menu-entry').innerHTML = `<span class="mn-ic">${ic('plate')}</span><span class="mn-t"><b>Моето меню</b>${sub ? `<small>${sub}</small>` : ''}</span><span class="mn-go">${ic('chev')}</span>`;
    if (isOpen()) $('menu-home').innerHTML = `<div class="card mn-card">${body()}</div>
      <button type="button" class="card mn-row" data-mn="cal"><span class="mn-ic">${ic('cal')}</span><span class="mn-t"><b>${first() ? 'Запази консултация' : 'Към часовете'}</b></span><span class="mn-go">${ic('chev')}</span></button>`;
  }
  function show() { if (!mounted || A.cfg().menu === 'off') return; A.closeSheet(); document.body.classList.add('menu-open'); draw(); window.scrollTo(0, 0); refresh(false, 30e3); }
  function hide() { if (!isOpen()) return; document.body.classList.remove('menu-open'); draw(); window.scrollTo(0, 0); }

  function onClick(e) {
    const q = (s) => e.target.closest(s);
    const go = q('[data-mn]'), t = q('[data-tab2]'), d = q('[data-day]'), m = q('[data-meal]'), eat = q('[data-eat]'), buy = q('[data-buy]');
    if (go) { const k = go.dataset.mn; if (k === 'ask') openAsk(); else if (k === 'sign') A.signIn(); else if (k === 'cal') { hide(); } else if (k === 'info') showInfo(); return; }
    if (t) { tab = t.dataset.tab2; draw(); return; }
    if (d) { day = Number(d.dataset.day); draw(); return; }
    if (eat) { const i = Number(eat.dataset.eat), l = eatenOf(); save('eaten', { day: A.todayYmd(), l: l.includes(i) ? l.filter((x) => x !== i) : [...l, i] }); draw(); return; }
    if (buy) { const n = buy.dataset.buy, l = cart(); save('cart', { week: week(), l: l.includes(n) ? l.filter((x) => x !== n) : [...l, n] }); draw(); return; }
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
  const showInfo = () => note('Моето меню', `<p>Отговаряте на няколко въпроса, специалистът съставя менюто и го изпраща тук.</p>
    <p>Калориите са по пол, възраст, ръст, тегло и движение. Ястията — по целта, режима и храните, които избягвате.</p>
    <p>Примерно меню, не лечение. При заболяване, лекарства или тежка алергия — първо с лекаря Ви.</p>
    <p class="small muted">Източници: <a href="https://pubmed.ncbi.nlm.nih.gov/2305711/" target="_blank" rel="noopener">Mifflin–St Jeor, 1990</a> · <a href="https://ncpha.government.bg" target="_blank" rel="noopener">НЦОЗА</a></p>`);

  /* ── one meal: the amounts, the recipe, the other dishes ── */
  const mealHtml = (m) => `<div class="mn-amt">${m.d.map((l) => { const [n, g, x] = grams(l); return `<div><span>${esc(n)}</span><b>${g ? g + ' г' : ''}${esc(x.replace(/^\s*—\s*/, ' · '))}</b></div>`; }).join('')}</div>
    ${m.r && m.r.length ? `<p class="sec-title">Приготвяне${m.t ? ` · ${esc(m.t)} мин` : ''}</p><ol class="mn-rec">${m.r.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>` : ''}
    ${m.tip ? `<div class="mn-note">${ic('spark')}<span>${esc(m.tip)}</span></div>` : ''}`;
  const head = (m) => `<p class="small muted" style="margin:0">${esc(m.s)}</p><h3 style="margin-top:2px">${esc(m.n)}</h3><p class="mn-k">${thou(m.k)} kcal · белтъчини ${Math.round(m.m[0])} г · въглехидрати ${Math.round(m.m[1])} г · мазнини ${Math.round(m.m[2])} г</p>`;
  const altRow = (x, j) => `<button type="button" class="mn-alt" data-alt="${j}"><span><b>${esc(x.n)}</b><small>${thou(x.k)} kcal${x.t ? ` · ${esc(x.t)} мин` : ''}</small></span>${ic('swap')}</button>`;
  function openMeal(d, i) {
    const base = st.menu.days[d][i], m = mealAt(d, i), now = swaps()[d + '.' + i] ?? -1;
    const others = [base, ...base.alt].map((x, j) => [x, j - 1]).filter(([, j]) => j !== now);
    A.sheet(`${head(m)}${mealHtml(m)}${others.length ? `<p class="sec-title">Друго ястие</p>${others.map(([x, j]) => altRow(x, j)).join('')}` : ''}<button class="btn quiet" data-close>Затвори</button>`, (e) => {
      const b = e.target.closest('[data-alt]');
      if (!b) return;
      const s = swaps(), j = Number(b.dataset.alt);
      if (j < 0) delete s[d + '.' + i]; else s[d + '.' + i] = j;
      save('swap', s); draw(); openMeal(d, i);
    });
  }

  /* ── the questionnaire: five short steps, kept on the phone until it is sent ── */
  let q = null, step = 0, tried = false, agree = false;
  const STEPS = ['За Вас', 'Цел и движение', 'Хранене', 'Храни, които избягвате', 'Здраве'];
  async function openAsk() {
    if (st && Date.now() - st.got > 60e3) await refresh(false, 60e3);   // the trainers as they are now
    const coach = (st && st.trainer) || '';
    const p = window.Xems && window.Xems.profile ? window.Xems.profile() : null;   // what the client has already said in „Моите цели“
    const was = p ? { sex: p.sex || '', by: p.by || '', h: p.h || '', w: p.w || '', diet: p.diet || '', intol: p.intol || [], cond: [...(p.fcond || []).filter((c) => COND.some((x) => x[0] === c))] } : {};
    q = { intol: [], cond: [], ...was, ...((st && st.a) || {}), coach, ...load('draft', {}) };
    if (!((st && st.trainers) || []).some((t) => t.id === q.coach)) q.coach = '';
    step = 0; tried = false; agree = false; drawAsk();
  }
  const chips = (k, list, many) => `<div class="xchips">${list.filter((o) => applies(o[0], q)).map(([v, t]) => `<button type="button" class="xchip" data-k="${k}" data-v="${v}"${many ? ' data-m="1"' : ''} aria-pressed="${many ? (q[k] || []).includes(v) : String(q[k] ?? '') === v}">${t}</button>`).join('')}</div>`;
  const field = (k, t, o = '') => `<label class="f">${t}<input data-f="${k}" value="${esc(typeof q[k] === 'number' ? num(q[k]) : q[k] || '')}" ${o}></label>`;
  const T = (t) => `<p class="mn-q">${t}</p>`;
  const askHtml = () => [
    () => `${T('Пол')}${chips('sex', [['F', 'Жена'], ['M', 'Мъж']])}<div class="mn-3">${field('by', 'Година на раждане', 'inputmode="numeric" maxlength="4" placeholder="1985"')}${field('h', 'Ръст, см', 'inputmode="numeric" maxlength="3" placeholder="170"')}${field('w', 'Тегло, кг', 'inputmode="decimal" maxlength="5" placeholder="70"')}</div>${st && st.trainers && st.trainers.length ? `<label class="f">Треньор<select data-f="coach"><option value="">Без треньор</option>${st.trainers.map((t) => `<option value="${esc(t.id)}"${q.coach === t.id ? ' selected' : ''}>${esc(t.n + (t.p ? ' · ' + t.p : ''))}</option>`).join('')}</select></label>` : ''}`,
    () => `${T('Цел')}${chips('goal', GOAL)}${q.goal === 'loss' ? field('tw', 'Желано тегло, кг (по желание)', 'inputmode="decimal" maxlength="5"') : ''}${T('През деня')}${chips('move', MOVE)}${T('Тренировки седмично')}${chips('sport', SPORT)}`,
    () => `${T('Хранения на ден')}${chips('meals', MEALS)}${T('Закусвате ли?')}${chips('breakfast', [['true', 'Да'], ['false', 'Не']])}${T('Режим')}${chips('diet', DIET)}`,
    () => `${T('Непоносимост или алергия')}${chips('intol', INTOL, true)}${field('avoid', 'Други храни, които не ядете', 'maxlength="200" placeholder="напр. гъби, черен дроб"')}${field('loves', 'Любими храни (по желание)', 'maxlength="200"')}`,
    () => `${T('Имате ли някое от тези?')}${chips('cond', COND, true)}${field('meds', 'Лекарства, които приемате', 'maxlength="200" placeholder="празно, ако не приемате"')}${field('note', 'Друго, което да знаем (по желание)', 'maxlength="300"')}
      <label class="tick"><input type="checkbox" id="mn-ok" ${agree ? 'checked' : ''}><span>Съгласен съм ${esc(A.cfg().brand.name)} да обработва тези отговори, включително за здравето ми, за да състави менюто.${st && st.trainers && st.trainers.length ? ' Треньорът ми вижда отговорите без заболяванията, лекарствата и бележката.' : ''}</span></label>`,
  ][step]();
  const AGREE = () => (q.sex === 'F' ? 'Съгласна' : 'Съгласен');
  function collect() {
    document.querySelectorAll('.sheet [data-f]').forEach((i) => { q[i.dataset.f] = i.value.trim(); });
    for (const k of ['by', 'h', 'w', 'tw']) if (q[k] !== undefined) { const n = Number(String(q[k]).replace(',', '.')); q[k] = n > 0 ? n : ''; }
    const ok = $('mn-ok'); if (ok) agree = ok.checked;
    for (const k of ['intol', 'cond']) q[k] = (q[k] || []).filter((x) => applies(x, q));   // what no longer fits the person is not kept
    if (q.goal && !applies(q.goal, q)) q.goal = '';
    save('draft', q);
  }
  function missing() {
    const y = new Date().getFullYear();
    if (step === 0) return !q.sex ? 'Изберете пол.' : !(q.by >= y - 95 && q.by <= y - 10) ? 'Проверете годината на раждане.' : y - q.by < 18 ? 'Менюто е за хора над 18 години.' : !(q.h >= 130 && q.h <= 220) ? 'Проверете ръста.' : !(q.w >= 35 && q.w <= 250) ? 'Проверете теглото.' : '';
    if (step === 1) {
      const lo = Math.ceil(18.5 * (q.h / 100) ** 2);
      return !q.goal ? 'Изберете цел.' : q.goal === 'loss' && q.tw && !(q.tw >= lo && q.tw <= q.w) ? `Желаното тегло е между ${lo} и ${num(q.w)} кг.` : !q.move ? 'Изберете колко се движите през деня.' : !q.sport ? 'Изберете колко тренирате.' : '';
    }
    if (step === 2) return !q.meals ? 'Изберете колко пъти се храните.' : typeof q.breakfast !== 'boolean' ? 'Отбележете дали закусвате.' : !q.diet ? 'Изберете режим.' : '';
    if (step === 4) return !agree ? 'Без съгласието менюто не може да се състави.' : '';
    return '';
  }
  function drawAsk() {
    const last = step === STEPS.length - 1;
    A.sheet(`<div class="mn-prog" aria-hidden="true">${STEPS.map((_, i) => `<i class="${i <= step ? 'on' : ''}"></i>`).join('')}</div><h3>${STEPS[step]}</h3>${askHtml().replace('Съгласен съм', AGREE() + ' съм')}
      <p class="err" id="mn-err">${tried ? missing() : ''}</p><div class="mn-nav">${step ? '<button class="btn sec" data-q="back">Назад</button>' : ''}<button class="btn" data-q="next">${last ? 'Изпрати' : 'Напред'}</button></div>`, askClick);
    document.querySelector('.sheet').oninput = () => { $('mn-err').textContent = ''; };   // being corrected: the message goes
  }
  async function askClick(e) {
    const c = e.target.closest('.xchip'), b = e.target.closest('[data-q]');
    if (c) {
      collect();
      const { k, v, m } = c.dataset;
      if (m) q[k] = q[k].includes(v) ? q[k].filter((x) => x !== v) : [...q[k], v];
      else q[k] = k === 'breakfast' ? v === 'true' : v;
      collectKeep(); return;
    }
    if (!b) { if (e.target.id === 'mn-ok') $('mn-err').textContent = ''; return; }
    collect();
    if (b.dataset.q === 'back') { step--; tried = false; drawAsk(); return; }
    const miss = missing();
    if (miss) { tried = true; $('mn-err').textContent = miss; return; }
    tried = false;
    if (step < STEPS.length - 1) { step++; drawAsk(); return; }
    A.busy(b, 'Изпращане…');
    const r = await A.api('POST', 'menu/intake', { ...who(), consent: true, a: q, ...(st && st.trainers && st.trainers.length ? { trainer: q.coach || '' } : {}) }).catch(() => null);
    A.unbusy(b);
    if (!r || r.status !== 200) { $('mn-err').textContent = r && r.status === 401 ? 'Влезте отново в профила си и опитайте пак.' : 'Няма връзка. Отговорите са запазени на телефона — опитайте отново.'; return; }
    st = { ...(st || { who: A.me().phone, menuAt: 0, menu: null }), at: r.d.at, a: r.d.a, stop: r.d.stop, trainer: r.d.trainer || '', got: Date.now() };
    save('state', st); save('draft', {});
    A.closeSheet(); draw(); A.toast(st.stop.length ? 'Отговорите са запазени' : 'Изпратено');
  }
  function collectKeep() {   // the same step again, without jumping to its top
    for (const k of ['intol', 'cond']) q[k] = (q[k] || []).filter((x) => applies(x, q));
    save('draft', q);
    const sh = document.querySelector('.sheet'), y = sh ? sh.scrollTop : 0;
    drawAsk(); if (sh) { sh.classList.remove('swap'); sh.scrollTop = y; }
  }

  /* ── the specialist: admin → Клиенти → Менюта ── */
  let adm = null;   // { box, api, list, cur, day }
  async function admin(box, api, trainer) {
    adm = { box, api, trainer: Boolean(trainer), list: null, names: [], show: '', cur: null, day: 0, open: {} };
    box.innerHTML = '<p class="muted">Зареждане…</p>';
    box.onclick = admClick;
    await admList();
  }
  const status = (m) => (m.stop.length ? ['bad', 'Без меню: ' + m.stop.join(', ')] : m.askAt ? ['warn', adm.trainer ? 'Чака одобрение' : 'За одобрение'] : !m.menuAt ? (m.draftAt ? ['warn', 'Чернова'] : ['warn', 'Чака меню']) : m.at > m.menuAt ? ['warn', 'Нови отговори'] : m.draftAt > m.menuAt ? ['warn', 'Неизпратена промяна'] : ['ok', m.seenAt ? 'Видяно' : 'Изпратено']);
  async function admList() {
    const r = await adm.api('GET', 'admin/menus');
    if (!adm || !adm.box.isConnected) return;
    if (r.status !== 200) { adm.box.innerHTML = '<p class="err">Не успях да заредя.</p>'; return; }
    adm.list = r.d.menus; adm.names = r.d.trainers || []; adm.cur = null;
    admListDraw();
  }
  const coachOf = (id) => adm.names.find((t) => t.id === id);
  function admListDraw() {
    const places = [...new Set(adm.names.map((t) => t.place).filter(Boolean))], f = adm.show;
    const list = adm.list.filter((m) => { const t = coachOf(m.trainer); return !f || (f === '-' ? !m.trainer : f[0] === 'p' ? t && t.place === f.slice(1) : m.trainer === f.slice(1)); });
    const opt = (v, t) => `<option value="${esc(v)}"${f === v ? ' selected' : ''}>${esc(t)}</option>`;
    const rank = (m) => (m.askAt && !m.stop.length ? -1 : ['warn', 'ok', 'bad'].indexOf(status(m)[0]));
    adm.box.innerHTML = `${adm.names.length ? `<label class="f mn-flt"><select id="ma-f" aria-label="Покажи">${opt('', 'Всички клиенти')}${places.length ? `<optgroup label="Студио">${places.map((p) => opt('p' + p, p)).join('')}</optgroup>` : ''}<optgroup label="Треньор">${adm.names.map((t) => opt('t' + t.id, t.name)).join('')}${opt('-', 'Без треньор')}</optgroup></select></label>` : ''}<div class="card">${list.length ? list.sort((a, b) => rank(a) - rank(b) || b.at - a.at).map((m) => { const [c, t] = status(m);
      return `<button type="button" class="mn-adm" data-mc="${esc(m.phone)}"><span><b>${esc(m.name || m.phone)}</b><small>${esc([name(GOAL, m.goal), coachOf(m.trainer) ? coachOf(m.trainer).name : date(m.at), m.cond ? 'здраве' : ''].filter(Boolean).join(' · '))}</small></span><span class="chip ${c}">${esc(t)}</span></button>`; }).join('')
      : `<p class="empty">${adm.list.length ? 'Няма клиенти.' : 'Няма попълнени въпросници.'}</p>`}</div>`;
    if ($('ma-f')) $('ma-f').onchange = (e) => { adm.show = e.target.value; admListDraw(); };
  }
  function admDraw() {
    const c = adm.cur, a = c.a, d = c.draft, y = new Date().getFullYear(), o = c.opts || {}, last = c.scale[c.scale.length - 1];
    const line = (t, v) => (v ? `<div><span>${t}</span><b>${esc(v)}</b></div>` : '');
    const conds = a.cond.map((x) => name(COND, x)).join(', ');
    const changed = Boolean(d) && c.at > c.draftAt;
    const fold = (k, t, more, inner) => `<details class="sec mn-sec" data-fold="${k}"${adm.open[k] ? ' open' : ''}><summary><span>${t}${more}</span></summary><div>${inner}</div></details>`;
    const i1 = (k) => `<button type="button" class="ibtn" data-ma="${k}" aria-label="Подробно">${ic('info')}</button>`;
    const answers = `<div class="mn-amt">${line('Тяло', `${a.h} см, ${num(a.w)} кг`)}${last ? line('Кантар', `${num(last.w)} кг${last.fat ? ` · мазнини ${num(last.fat)}%` : ''} · ${date(last.t)}`) : ''}${line('Движение', `${name(MOVE, a.move)} · ${name(SPORT, a.sport).toLowerCase()}`)}
      ${line('Хранене', `${a.meals} пъти · ${a.breakfast ? 'закусва' : 'не закусва'} · ${name(DIET, a.diet).toLowerCase()}`)}${line('Непоносимост или алергия', a.intol.map((x) => name(INTOL, x)).join(', '))}${line('Не яде', a.avoid)}${line('Любими', a.loves)}${line('Здраве', conds)}
      ${a.meds ? `<div><span>Лекарства${c.cautions.length ? i1('meds') : ''}</span><b>${esc(a.meds)}</b></div>` : ''}${line('Бележка', a.note)}${adm.trainer && c.review ? `<div><span>Здраве${i1('review')}</span><b>Одобрява центърът</b></div>` : ''}</div>`;
    const mine = coachOf(c.trainer);
    const who = `${a.sex === 'F' ? 'Жена' : 'Мъж'}, ${y - a.by} г. · ${name(GOAL, a.goal).toLowerCase()}${a.tw ? ` до ${num(a.tw)} кг` : ''}${mine ? ` · ${mine.name}` : ''}`;
    const coach = adm.names.length ? `<label class="f">Треньор<select id="ma-t"><option value="">Без треньор</option>${adm.names.map((t) => `<option value="${esc(t.id)}"${t.id === c.trainer ? ' selected' : ''}>${esc(t.name + (t.place ? ' · ' + t.place : ''))}</option>`).join('')}</select></label>` : '';
    const ask = adm.trainer && c.review;   // the owner approves this one
    const top = `<button class="link mn-back" data-ma="list">‹ Всички</button><h3 class="mn-an">${esc(c.name || c.phone)}</h3><p class="mn-who">${esc(who)}</p>`;
    if (!d || c.stop.length) {
      adm.box.innerHTML = `${top}<div class="card">${answers}</div>${c.stop.length ? `<div class="policy">${ic('info')}<div>Без меню: ${esc(c.stop.join(', '))}. ${adm.trainer ? '' : ' Насочете към лекар.'}</div></div>` : '<button class="btn" data-ma="make">Създай меню</button>'}${coach}`;
      coachOn();
      return;
    }
    adm.box.innerHTML = `${top}
      <div class="card"><div class="mn-days">${DAYS.map((t, i) => `<button type="button" data-md="${i}" aria-pressed="${i === adm.day}">${t}</button>`).join('')}</div>
        <p class="mn-sum"><b>${thou(sum(d.days[adm.day], (m) => m.k))} kcal</b></p>${macros(d.days[adm.day])}
        <div class="mn-list">${d.days[adm.day].map((m, i) => `<div class="mn-meal"><button type="button" class="mn-open" data-mm="${i}"><span class="mn-ic">${ic(IC[m.s] || 'plate')}</span><span class="mn-t"><small>${esc(m.s)} · ${thou(m.k)} kcal</small><b>${esc(m.n)}</b></span></button><span class="mn-go">${ic('chev')}</span></div>`).join('')}</div></div>
      ${fold('ans', 'Отговори', c.cautions.length || conds ? `<i class="mn-dot"></i>` : '', answers)}
      ${fold('set', 'Настройки', '', `<div class="mn-3"><label class="f">kcal<input id="ma-k" inputmode="numeric" maxlength="4" value="${d.kcal}"></label>
        <label class="f">Тегло, кг<input id="ma-w" inputmode="decimal" maxlength="5" value="${num(o.w || a.w)}"></label>
        <label class="f">Хранения<select id="ma-m">${MEALS.map(([v]) => `<option${(o.meals || a.meals) === v ? ' selected' : ''}>${v}</option>`).join('')}</select></label></div>
        <label class="f">Без тези храни<input id="ma-x" maxlength="200" value="${esc(o.exclude || '')}"></label>
        <button class="btn" data-ma="apply">Приложи</button><div class="mn-nav"><button class="btn sec" data-ma="other">Други ястия</button><button class="btn sec" data-ma="scale">${ic('scale')}От кантара</button>${i1('calc')}</div>${coach}`)}
      <div class="card">${changed ? '<button class="btn" data-ma="make">Нови отговори — създай наново</button>' : `<label class="f"><input id="ma-n" maxlength="400" aria-label="Бележка към клиента" placeholder="Бележка към клиента" value="${esc(o.note || '')}"></label><button class="btn" data-ma="send">${ask ? 'Изпрати за одобрение' : adm.trainer ? 'Изпрати' : 'Одобри и изпрати'}</button>
        ${c.askAt || c.menuAt || c.by ? `<p class="mn-s">${esc([c.askAt ? (adm.trainer ? 'Чака одобрение' : 'За одобрение') : !c.menuAt ? '' : c.draftAt > c.menuAt ? 'Има неизпратена промяна' : `${c.seenAt ? 'Видяно' : 'Изпратено'} · ${date(c.menuAt)}`, c.by ? `последно: ${c.by}` : adm.trainer && c.byAt ? 'последно: центърът' : ''].filter(Boolean).join(' · '))}</p>` : ''}`}</div>`;
    coachOn();
    adm.box.querySelectorAll('[data-fold]').forEach((x) => { x.ontoggle = () => { adm.open[x.dataset.fold] = x.open; }; });
  }
  function coachOn() { if ($('ma-t')) $('ma-t').onchange = (e) => admDo(null, 'admin/menu-trainer', { trainer: e.target.value }, () => 'Запазено'); }
  async function admDo(b, path, data, say) {
    const at = adm.cur;
    const note = $('ma-n') ? $('ma-n').value : '';
    if (b) A.busy(b, '…');
    const r = await adm.api('POST', path, { phone: at.phone, v: at.draftAt, ...data }).catch(() => ({ status: 0, d: {} }));
    if (b) A.unbusy(b);
    if (!adm || adm.cur !== at) return false;
    if (r.status === 409 && r.d.error === 'stale') {   // the other person was first: what is there now
      const x = await adm.api('GET', 'admin/menu?phone=' + encodeURIComponent(at.phone));
      if (x.status === 200) { A.closeSheet(); adm.cur = x.d; admDraw(); }
      A.toast('Менюто вече е променено. Това е последното.'); return false;
    }
    if (r.status === 404) { A.closeSheet(); admList(); A.toast('Клиентът вече не е във Вашата група.'); return false; }
    if (r.status === 409 && r.d.error === 'range') { A.toast(`Денят трябва да остане между ${thou(r.d.lo)} и ${thou(r.d.hi)} kcal.`); return false; }
    if (r.status !== 200) { A.toast(r.status === 422 ? 'Менюто не се събира — махнете част от ограниченията.' : r.status === 409 ? 'Има нови отговори. Създайте менюто отново.' : 'Не успя. Опитайте отново.'); return false; }
    adm.cur = r.d; admDraw();
    if ($('ma-n') && path !== 'admin/menu-send') $('ma-n').value = note;
    if (say) A.toast(say(r.d));
    return true;
  }
  async function admClick(e) {
    const c = e.target.closest('[data-mc]'), a = e.target.closest('[data-ma]'), d = e.target.closest('[data-md]'), m = e.target.closest('[data-mm]');
    if (c) { adm.box.innerHTML = '<p class="muted">Зареждане…</p>'; const r = await adm.api('GET', 'admin/menu?phone=' + encodeURIComponent(c.dataset.mc)); if (r.status !== 200) { admList(); return; } adm.cur = r.d; adm.day = 0; adm.open = {}; admDraw(); window.scrollTo(0, 0); return; }
    if (d) {   // another day: what is typed and not applied yet stays
      const typed = ['ma-k', 'ma-w', 'ma-m', 'ma-x', 'ma-n'].map((x) => [x, $(x) && $(x).value]);
      adm.day = Number(d.dataset.md); admDraw(); typed.forEach(([x, v]) => { if ($(x)) $(x).value = v; }); return;
    }
    if (m) { admMeal(Number(m.dataset.mm)); return; }
    if (!a) return;
    const k = a.dataset.ma;
    if (/^(make|scale|other|apply)$/.test(k) && adm.cur.draft && (adm.cur.opts || {}).hand && !confirm('Ръчните промени по ястията ще се изгубят. Да продължа ли?')) return;
    if (k === 'list') admList();
    else if (k === 'review') note('Здраве', '<p>Клиентът е посочил нещо за здравето си или е оставил бележка. Вижда ги само центърът и затова той одобрява менюто.</p>');
    else if (k === 'meds') note('Лекарства', adm.cur.cautions.map((x) => `<p>${esc(x)}</p>`).join(''));
    else if (k === 'calc') { const q1 = adm.cur.draft; note('Калории и тегло', `<p>Изчислени: ${thou(q1.auto)} kcal.<br>Безопасни граници: ${thou(q1.lo)}–${thou(q1.hi)} kcal.</p>${q1.more ? `<p>${q1.more} хранения: калориите не се събират в по-малко${q1.breakfast ? ', затова има и закуска' : ''}.</p>` : ''}<p>„От кантара“ взема последното измерване и смята наново. „Други ястия“ прави ново меню със същите калории.</p>`); }
    else if (k === 'make') admDo(a, 'admin/menu-make', { scale: true });
    else if (k === 'scale') admDo(a, 'admin/menu-make', { scale: true }, (x) => (x.scale.length ? 'Теглото е обновено от кантара' : 'Няма измерване на кантара за този телефон и имейл'));
    else if (k === 'other') admDo(a, 'admin/menu-make', { other: true });
    else if (k === 'apply') {
      const o = adm.cur.opts || {}, kc = Number($('ma-k').value) || 0, w = Number($('ma-w').value.replace(',', '.')) || 0;
      // the calories are sent only when they were changed by hand: another weight makes its own
      const byHand = kc !== adm.cur.draft.kcal ? { kcal: kc } : w !== (o.w || adm.cur.a.w) ? { kcal: 0 } : {};
      admDo(a, 'admin/menu-make', { ...byHand, w, meals: $('ma-m').value, exclude: $('ma-x').value });
    } else if (k === 'send') admDo(a, 'admin/menu-send', { note: $('ma-n').value }, (x) => (x.askAt ? 'Изпратено за одобрение' : x.pushed ? 'Изпратено. Клиентът получи известие.' : 'Изпратено. Клиентът ще го види, щом отвори приложението.'));
  }
  /* the editor of one meal: the portion, another dish — the calories follow by themselves */
  function admMeal(i) {
    const at = adm.cur, x = at.draft.days[adm.day][i], p = x.p || 100;
    const rec = mealHtml({ ...x, d: [] }).replace('<div class="mn-amt"></div>', '').trim();
    A.sheet(`${head(x)}<div class="mn-por"><span>Порция</span><button type="button" data-p="${p - 10}"${p <= 50 ? ' disabled' : ''} aria-label="По-малко">−</button><b>${p}%</b><button type="button" data-p="${p + 10}"${p >= 150 ? ' disabled' : ''} aria-label="Повече">+</button></div>
      ${mealHtml({ d: x.d })}<p class="sec-title">Смени с</p>${x.alt.map(altRow).join('')}<button type="button" class="btn sec" data-find>Търси друго</button>
      ${rec ? `<details class="sec mn-sec"><summary><span>Рецепта</span></summary><div>${rec}</div></details>` : ''}`, async (e) => {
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
    if (r.status !== 200) { A.toast(r.status === 409 ? 'Менюто е променено. Отворете го отново.' : 'Не успя. Опитайте отново.'); return; }
    const x = at.draft.days[adm.day][i];
    const rows = (w) => { const l = r.d.dishes.filter((d) => d.n.toLowerCase().includes(w)); return l.length ? l.map((d) => `<button type="button" class="mn-alt" data-n="${esc(d.n)}"><span><b>${esc(d.n)}</b><small>${thou(d.k)} kcal${d.t ? ` · ${esc(d.t)} мин` : ''}</small></span>${ic('swap')}</button>`).join('') : '<p class="empty">Няма такова ястие за този клиент.</p>'; };
    A.sheet(`<h3>${esc(x.s)}<button type="button" class="ibtn" data-fi aria-label="Кои ястия са тук">${ic('info')}</button></h3><label class="f"><input id="ma-q" placeholder="Търси ястие или продукт" autocomplete="off"></label><div id="ma-r">${rows('')}</div>`, async (e) => {
      if (e.target.closest('[data-fi]')) { note('Ястия', '<p>Само ястия, които отговарят на целта, режима и ограниченията на клиента. Най-горе са с най-близки калории.</p>'); return; }
      const c = e.target.closest('[data-n]');
      if (c && (await admDo(null, 'admin/menu-pick', { day: adm.day, i, n: c.dataset.n }))) A.closeSheet();
    });
    $('ma-q').oninput = (e) => { $('ma-r').innerHTML = rows(e.target.value.trim().toLowerCase()); };
  }

  /* ── the trainers (Настройки → Треньори): a name, the studio, the code — shown once ── */
  async function trainers(box, api) {
    const link = `${location.origin}${location.pathname.replace(/\/admin\/?$/, '/')}?${/studio\.html$/.test(location.pathname) ? `s=${encodeURIComponent(A.studio())}&` : ''}trainer`;
    let list = [];
    const draw = () => { box.innerHTML = `${list.map((t) => `<button type="button" class="mn-adm" data-t="${esc(t.id)}"><span><b>${esc(t.name)}</b><small>${esc([t.place, `${t.clients} ${t.clients === 1 ? 'клиент' : 'клиенти'}`].filter(Boolean).join(' · '))}</small></span>${t.active ? '' : '<span class="chip bad">Спрян</span>'}</button>`).join('')}<button class="btn sec" type="button" data-t="">Добави треньор</button>`; };
    const post = async (b, data) => {
      A.busy(b, '…');
      const r = await api('POST', 'admin/trainer', data).catch(() => ({ status: 0, d: {} }));
      A.unbusy(b);
      if (r.status !== 200) { A.toast(r.d && r.d.error === 'name' ? 'Напишете име.' : 'Не успя. Опитайте отново.'); return null; }
      list = r.d.trainers; draw(); return r.d;
    };
    const showCode = (t, code) => A.sheet(`<h3>${esc(t.name)}</h3><p class="small muted">Кодът се показва само сега.</p><p class="mn-code">${code.slice(0, 3)} ${code.slice(3)}</p><button class="btn" data-c>Копирай за треньора</button>`, async (e) => {
      if (!e.target.closest('[data-c]')) return;
      try { await navigator.clipboard.writeText(`Менюта на клиентите: ${link}\nКод: ${code}`); A.toast('Копирано'); } catch (_) { A.toast(`Адрес: ${link}`); }
    });
    const edit = (t) => A.sheet(`<h3>${t ? esc(t.name) : 'Нов треньор'}</h3><label class="f">Име<input id="mt-n" maxlength="60" value="${esc(t ? t.name : '')}" autocomplete="off"></label><label class="f">Студио<input id="mt-p" maxlength="60" value="${esc(t ? t.place : '')}" autocomplete="off"></label>
      <button class="btn" data-k="save">${t ? 'Запази' : 'Създай код'}</button>${t ? `<div class="mn-nav"><button class="btn sec" data-k="code">Нов код</button><button class="btn sec" data-k="stop">${t.active ? 'Спри достъпа' : 'Пусни достъпа'}</button></div>` : ''}`, async (e) => {
      const b = e.target.closest('[data-k]'); if (!b) return;
      const k = b.dataset.k, d = { ...(t ? { id: t.id } : {}), name: $('mt-n').value, place: $('mt-p').value };
      if (k === 'code' && !confirm('Старият код ще спре да работи. Да продължа ли?')) return;
      const r = await post(b, { ...d, ...(k === 'code' ? { code: true } : k === 'stop' ? { active: !t.active } : {}) });
      if (!r) return;
      if (r.code) showCode(list.find((x) => x.id === r.id), r.code); else { A.closeSheet(); A.toast(k === 'stop' ? (t.active ? 'Достъпът е спрян' : 'Достъпът е пуснат') : 'Запазено'); }
    });
    box.onclick = (e) => { const b = e.target.closest('[data-t]'); if (b) edit(list.find((t) => t.id === b.dataset.t) || null); };
    const r = await api('GET', 'admin/trainers').catch(() => ({ status: 0 }));
    if (r.status !== 200) { box.innerHTML = '<p class="err">Не успях да заредя.</p>'; return; }
    list = r.d.trainers; draw();
  }

  const css = document.createElement('style');
  css.textContent = `
.mn-por { display: flex; align-items: center; gap: 10px; margin: 6px 0 10px; } .mn-por span { flex: 1; font-weight: 600; } .mn-por b { min-width: 52px; text-align: center; font-variant-numeric: tabular-nums; } .mn-por button { width: 44px; height: 44px; border: 0; border-radius: 50%; background: var(--soft); color: var(--text); font: inherit; font-size: 22px; cursor: pointer; } .mn-por button:disabled { opacity: .35; }
.mn-code { font-size: 38px; font-weight: 700; letter-spacing: .06em; text-align: center; margin: 14px 0 18px; font-variant-numeric: tabular-nums; } .mn-flt { margin-bottom: 12px; }
body.menu-open #cal-card, body.menu-open #bnr, body.menu-open #sfoot, body.menu-open #bar, body.menu-open #next-btn { display: none !important; }
.mn-row, #menu-entry { display: flex; align-items: center; gap: 12px; width: 100%; text-align: left; font: inherit; color: var(--text); border: 0; cursor: pointer; }
#menu-entry.hidden { display: none; }
.mn-ic { flex: none; width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; color: var(--food); background: color-mix(in srgb, var(--food) 12%, transparent); } .mn-ic .i { width: 20px; height: 20px; }
.mn-t { flex: 1; min-width: 0; display: grid; gap: 1px; } .mn-t b { font-size: 16px; font-weight: 650; line-height: 1.25; } .mn-t small { font-size: 13px; color: var(--muted); }
.mn-go { color: var(--faint); flex: none; } .mn-go .i { width: 18px; height: 18px; }
.mn-h { display: flex; align-items: center; gap: 10px; margin: 0 0 14px; font-size: 22px; letter-spacing: -.02em; } .mn-h span { flex: 1; } .mn-h .ibtn { margin: -6px 0; width: 36px; height: 36px; } .mn-h .ibtn .i { width: 20px; height: 20px; } .mn-p { margin: 0; color: var(--muted); line-height: 1.45; } .mn-s { text-align: center; font-size: 13px; color: var(--muted); margin: 10px 0 0; }
.mn-steps { list-style: none; display: flex; justify-content: space-between; margin: 4px 0 20px; padding: 0 8px; } .mn-steps li { display: grid; justify-items: center; gap: 6px; flex: 1; font-size: 13px; color: var(--muted); } .mn-steps i { width: 44px; height: 44px; border-radius: 50%; display: grid; place-items: center; background: var(--soft); } .mn-steps .i { width: 20px; height: 20px; }
.mn-steps .on { color: var(--text); font-weight: 600; } .mn-steps .on i { color: var(--food); box-shadow: 0 0 0 2px var(--food); } .mn-steps .done i { background: color-mix(in srgb, var(--food) 16%, transparent); color: var(--food); }
.mn-hero { display: grid; justify-items: center; margin: 18px 0 6px; } .mn-rw { position: relative; width: 148px; height: 148px; } .mn-rt { position: absolute; inset: 0; display: grid; align-content: center; justify-items: center; } .mn-rt b { font-size: 32px; letter-spacing: -.03em; line-height: 1.1; } .mn-rt small { color: var(--muted); font-size: 13px; }
.mn-ring { width: 100%; height: 100%; transform: rotate(-90deg); } .mn-ring circle { fill: none; stroke: var(--soft); stroke-width: 8; } .mn-ring .on { stroke: var(--food); stroke-linecap: round; transition: stroke-dasharray .4s ease; } .mn-ring .on[stroke-dasharray^="0.0"] { stroke: none; }
.mn-mac { display: grid; grid-template-columns: repeat(3, 1fr); width: 100%; margin: 12px 0 4px; text-align: center; } .mn-mac b { display: block; font-size: 17px; } .mn-mac small::before { content: ""; display: inline-block; width: 7px; height: 7px; border-radius: 50%; margin-right: 5px; background: #6366F1; } .mn-mac .m1 small::before { background: #F59E0B; } .mn-mac .m2 small::before { background: #F43F5E; } .mn-mac small { font-size: 12px; color: var(--muted); }
.mn-meal { display: flex; align-items: center; gap: 8px; border-top: 1px solid var(--line); } .mn-list { margin-top: 12px; }
.mn-open { flex: 1; min-width: 0; display: flex; align-items: center; gap: 12px; padding: 12px 0; border: 0; background: none; font: inherit; color: inherit; text-align: left; cursor: pointer; }
.mn-ck { flex: none; width: 44px; height: 44px; margin-right: -6px; padding: 0; border: 0; background: none; display: grid; place-items: center; cursor: pointer; } .mn-ck i { width: 32px; height: 32px; border-radius: 50%; border: 1.5px solid var(--slot-line); color: transparent; display: grid; place-items: center; } .mn-ck .i { width: 18px; height: 18px; stroke-width: 2.6; } .mn-ck[aria-pressed="true"] i { background: var(--food); border-color: var(--food); color: var(--card-solid, #fff); } .mn-meal.done .mn-t b { color: var(--muted); }
.mn-note { display: flex; gap: 10px; padding: 12px 14px; border-radius: 16px; background: color-mix(in srgb, var(--food) 9%, transparent); margin: 12px 0; font-size: 14px; line-height: 1.45; } .mn-note .i { flex: none; width: 20px; height: 20px; color: var(--food); } .mn-note b { display: block; } .mn-note.warn { background: color-mix(in srgb, var(--supp) 12%, transparent); } .mn-note.warn .i { color: var(--supp); }
.mn-w { display: flex; align-items: center; gap: 12px; border-top: 1px solid var(--line); padding: 14px 0 2px; } .mn-w > .i { width: 22px; height: 22px; color: var(--muted); margin: 0 9px; } .mn-w span { display: grid; } .mn-w small { font-size: 13px; color: var(--muted); } .mn-wd { margin-left: auto; text-align: right; }
.mn-days { display: grid; grid-template-columns: repeat(7, 1fr); gap: 4px; margin: 14px 0 10px; } .mn-days button { min-height: 44px; border: 0; border-radius: 14px; background: none; color: var(--muted); font: inherit; font-size: 15px; font-weight: 600; cursor: pointer; } .mn-days .now { color: var(--food); } .mn-days button[aria-pressed="true"] { background: var(--food); color: var(--card-solid, #fff); }
.mn-sum { text-align: center; margin: 12px 0 0; color: var(--muted); } .mn-sum b { font-size: 22px; color: var(--text); letter-spacing: -.02em; }
.mn-body .sec-title { margin-top: 18px; } .mn-shop button { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 48px; border: 0; border-top: 1px solid var(--line); background: none; font: inherit; color: inherit; text-align: left; cursor: pointer; } .mn-shop span { flex: 1; } .mn-shop small { color: var(--muted); font-size: 14px; } .mn-shop i { width: 24px; height: 24px; border-radius: 8px; border: 1.5px solid var(--slot-line); display: grid; place-items: center; color: transparent; } .mn-shop i .i { width: 16px; height: 16px; stroke-width: 2.6; }
.mn-shop [aria-pressed="true"] span { color: var(--muted); text-decoration: line-through; } .mn-shop [aria-pressed="true"] i { background: var(--food); border-color: var(--food); color: var(--card-solid, #fff); }
.mn-k { margin: 0 0 12px; font-size: 14px; color: var(--muted); } .mn-amt { margin: 0 0 16px; } .mn-amt > div { display: flex; justify-content: space-between; gap: 16px; padding: 9px 0; border-bottom: 1px solid var(--line); font-size: 15px; } .mn-amt span { color: var(--muted); } .mn-amt b { text-align: right; font-weight: 600; overflow-wrap: anywhere; }
.mn-rec { margin: 0 0 12px; padding-left: 22px; line-height: 1.5; } .mn-rec li { margin: 6px 0; }
.mn-alt, .mn-adm { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 56px; padding: 8px 0; border: 0; border-top: 1px solid var(--line); background: none; font: inherit; color: inherit; text-align: left; cursor: pointer; } .mn-alt > span, .mn-adm > span:first-child { flex: 1; min-width: 0; display: grid; } .mn-alt small, .mn-adm small { font-size: 13px; color: var(--muted); } .mn-alt .i { width: 20px; height: 20px; color: var(--food); } .mn-adm:first-child { border-top: 0; } .mn-adm .chip { max-width: 46%; }
.mn-prog { display: flex; gap: 6px; margin: 4px 44px 14px 0; } .mn-prog i { flex: 1; height: 4px; border-radius: 4px; background: var(--soft); } .mn-prog .on { background: var(--food); }
.mn-q { font-weight: 600; margin: 16px 0 8px; } .mn-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; align-items: end; margin-top: 10px; } .mn-nav { display: flex; gap: 10px; margin-top: 8px; } .mn-nav .btn { margin: 0; }
.mn-back { display: inline-block; padding: 10px 0; } .mn-an { margin: 0; font-size: 22px; } .mn-who { margin: 2px 0 0; color: var(--muted); font-size: 15px; } .mn-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: var(--supp); margin-left: 8px; } .mn-nav .ibtn { flex: none; width: 44px; height: 44px; margin: auto 0; }`;

  function init() {
    if (mounted) { draw(); return; }
    document.head.appendChild(css);
    const cal = $('cal-card');
    cal.insertAdjacentHTML('beforebegin', '<button type="button" class="card hidden" id="menu-entry"></button><section class="hidden" id="menu-home"></section>');
    $('menu-home').onclick = onClick;
    $('menu-entry').onclick = show;
    mounted = true;
    if (first() && !$('svlp')) document.body.classList.add('menu-open');
    draw(); refresh();
  }
  let looks = 0;   // „Менюто се подготвя“ open on the screen: it comes by itself (every 30 s, for 10 minutes at most)
  setInterval(() => { if (!mounted || !isOpen() || !waits() || document.visibilityState !== 'visible') { looks = 0; return; } if (looks++ < 20) refresh(); }, 30e3);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && mounted) { draw(); refresh(); } });

  window.StudioMenu = { init, show, hide, draw, refresh: () => refresh(true), admin, trainers, APPLIES,
    forget: () => { ['state', 'swap', 'eaten', 'cart', 'draft'].forEach((k) => { try { localStorage.removeItem(key(k)); } catch (_) {} }); st = null; } };
  if (A.cfg() && A.cfg().menu && A.cfg().menu !== 'off') init();
})();
