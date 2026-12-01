/**
 * Nutriin за iPhone — клиентско приложение (IOS_APP_STORE_PLAN.md, „Клиентският режим“).
 *
 * Профилът, въпросникът, анализът, плащането и модулите са на сайта. Приложението за iPhone е входът към вече
 * съществуващия профил: планът и денят, напредъкът, наградите, напомнянията, данните от телефона и помощта.
 * Зарежда го i18n.js само на iPhone; пренасочването от страниците само за сайта е в i18n.js (преди рисуването).
 *
 *  - крие входовете към страниците само за сайта и анализа (картонът, изследванията, документите,
 *    редакцията на профила и новият план от нея остават — минават без въпросника);
 *  - index.html без вход → екран само за вход; с вход, но без план → „Планът ти още не е готов“.
 */
(function (global) {
    'use strict';
    if (global.__nutriinCompanion) return;
    global.__nutriinCompanion = true;
    var doc = global.document;

    // Ограниченията за App Store — само при html.ios-store (без тестовия профил, i18n.js)
    var HIDE = [
        // Връзки към страниците само за сайта и към началната страница за посетители
        'a[href*="questionnaire2.html"]', 'a[href*="analysis.html"]', 'a[href*="pricing.html"]',
        'a[href*="index.html?stay=1"]:not([href*="#contact"]):not([href*="#how-it-works"])', '#loginSwitchBtn', '#startNowBtn', '#heroCTABtn',
        // Бутони към въпросника („Нямаш профил? Попълни въпросника“, при грешка) — профилът се създава в сайта
        '[onclick*="questionnaire2.html"]', 'p:has(>button[onclick*="questionnaire2.html"])',
        // Профил: само анализът (оценка на здравето, рискове, прогноза) е в сайта. Картонът, изследванията,
        // документите и редакцията остават — данни за плана, добавени от човека (без редовете за EmoEat/IrisMap).
        '#analysisSection'
    ];
    var css =
        HIDE.map(function (sel) { return 'html.ios-store ' + sel; }).join(',') +
        '{display:none!important}' +
        '#npCompanion{position:fixed;inset:0;z-index:9000;display:flex;flex-direction:column;align-items:center;justify-content:center;' +
        'gap:14px;padding:max(24px,env(safe-area-inset-top)) 28px max(28px,env(safe-area-inset-bottom));text-align:center;' +
        'background:#032E36;color:#EAF4F3;font:16px/1.5 -apple-system,system-ui,sans-serif}' +
        '#npCompanion img{width:96px;height:96px;margin-bottom:6px}' +
        '#npCompanion h1{margin:0;font-size:1.6rem;font-weight:700;letter-spacing:.2px}' +
        '#npCompanion p{margin:0;max-width:340px;color:#BFD0CE}' +
        '#npCompanion .np-c-actions{display:flex;flex-direction:column;gap:10px;width:100%;max-width:320px;margin-top:12px}' +
        '#npCompanion button{min-height:50px;border-radius:14px;font:inherit;font-weight:700;cursor:pointer}' +
        '#npCompanion .np-c-main{border:0;background:#2CCB82;color:#04211F}' +
        '#npCompanion .np-c-alt{border:1.5px solid rgba(234,244,243,.35);background:transparent;color:#EAF4F3;font-weight:600}' +
        '#loginModal{z-index:9500!important}';
    var style = doc.createElement('style');
    style.id = 'np-companion';
    style.textContent = css;
    (doc.head || doc.documentElement).appendChild(style);

    function get(k) { try { return global.localStorage.getItem(k); } catch (_) { return null; } }

    function screen(kind) {
        if (doc.getElementById('npCompanion')) return;
        var guest = kind === 'guest';
        var el = doc.createElement('div');
        el.id = 'npCompanion';
        el.setAttribute('role', 'dialog');
        el.setAttribute('aria-labelledby', 'npCompanionTitle');
        el.innerHTML =
            '<img src="brand/nutriin-mark-big.svg" alt="">' +
            '<h1 id="npCompanionTitle">' + (guest ? 'Nutriin' : 'Планът ти още не е готов') + '</h1>' +
            '<p>' + (guest
                ? 'Влез с профила си: планът и денят, напредъкът, напомнянията и данните от телефона — на едно място.'
                : 'Ще получиш имейл, когато е готов. Тогава го отвори тук.') + '</p>' +
            '<div class="np-c-actions">' +
            (guest
                ? '<button type="button" class="np-c-main" data-c="login">Вход</button>'
                : '<button type="button" class="np-c-main" data-c="again">Провери пак</button>' +
                  '<button type="button" class="np-c-alt" data-c="out">Изход</button>') +
            '</div>';
        el.addEventListener('click', function (e) {
            var b = e.target.closest('[data-c]');
            if (!b) return;
            var c = b.getAttribute('data-c');
            if (c === 'login') openLogin();
            if (c === 'again') global.location.replace('index.html');
            if (c === 'out' && typeof global.indexSignOut === 'function') global.indexSignOut();
        });
        doc.body.appendChild(el);
        if (guest) openLogin();
    }

    /** Формата за вход идва от модула на Firebase в index.html — изчаква го до 15 секунди. */
    function openLogin(tries) {
        tries = tries || 0;
        if (typeof global.indexOpenLoginModal === 'function') return global.indexOpenLoginModal();
        if (tries < 60) setTimeout(function () { openLogin(tries + 1); }, 250);
    }

    function onIndex() {
        var page = (global.location.pathname.split('/').pop() || 'index.html').toLowerCase();
        if (page !== 'index.html' && page !== '') return;
        var params = new URLSearchParams(global.location.search);
        if (params.has('app')) return;                                 // обвивката на приложението (табовете)
        var user = (get('userId') || '').indexOf('fb_') === 0;
        var plan = !!get('dietPlan');
        var store = doc.documentElement.classList.contains('ios-store');
        if (params.get('companion') === 'noplan' || (store && user && !plan && !params.has('login'))) return screen('noplan');
        if (!user) return screen('guest');
    }
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', onIndex, { once: true }); else onIndex();

    // Връзка от писмо или сайта (Universal Links — .well-known/apple-app-site-association): отваря същата страница
    // в приложението. Страниците само за сайта ги пренасочва пазачът в i18n.js.
    (function bindLinks() {
        try { if (global.top !== global) return; } catch (_) { return; }
        var app = global.Capacitor && global.Capacitor.Plugins && global.Capacitor.Plugins.App;
        if (!app || typeof app.addListener !== 'function' || global.__nutriinLinksBound) return;
        global.__nutriinLinksBound = true;
        app.addListener('appUrlOpen', function (e) {
            try {
                var u = new URL(e && e.url);
                if (!/^(nutriin\.app|www\.nutriin\.app|biocode\.website)$/.test(u.hostname)) return;
                var page = u.pathname.replace(/^\/+/, '') || 'index.html';
                if (!/^[\w-]+\.html$/.test(page)) return;
                global.location.href = page + u.search + u.hash;
            } catch (_) {}
        });
    })();

    // Тестовият профил (сървърът — /api/app/ios-flags по входа): на iPhone всичко като на Android, за да се тества.
    // Само за профилите в списъка (админ → тестови профили за iPhone); ревюиращият и клиентите — одобреният набор.
    // При промяна страницата се презарежда веднъж, за да вземе новия режим (i18n.js чете np_ios_full).
    (function testerFlags() {
        try { if (global.top !== global) return; } catch (_) { return; }
        var uid = get('userId') || '';
        var was = get('np_ios_full') === '1';
        if (uid.indexOf('fb_') !== 0) { if (was) { try { global.localStorage.removeItem('np_ios_full'); } catch (_) {} } return; }
        var last = Number(get('np_ios_full_at') || 0);
        if (Date.now() - last < 10 * 60 * 1000) return;
        setTimeout(function () {
            var sync = global.NutriPlanPlanSync;
            var tok = sync && typeof sync.getFirebaseIdToken === 'function' ? sync.getFirebaseIdToken(uid) : Promise.resolve(null);
            Promise.resolve(tok).then(function (idToken) {
                if (!idToken) return null;
                return fetch('https://aidiet.radilov-k.workers.dev/api/app/ios-flags', {
                    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId: uid, idToken: idToken })
                }).then(function (r) { return r.ok ? r.json() : null; });
            }).then(function (f) {
                if (!f) return;
                try {
                    global.localStorage.setItem('np_ios_full_at', String(Date.now()));
                    if (f.full) global.localStorage.setItem('np_ios_full', '1'); else global.localStorage.removeItem('np_ios_full');
                } catch (_) {}
                if (!!f.full !== was) global.location.reload();
            }).catch(function () { /* следващия път */ });
        }, 3000);
    })();

    global.NutriinCompanion = { screen: screen };
})(window);
