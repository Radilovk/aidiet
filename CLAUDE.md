# Карта на репото (чети първо това)

Едно репо, няколко проекта, общ плосък корен. GitHub Pages сервира корена като biocode.website — това е само
източникът; **публичният адрес на Nutriin е nutriin.app** (EmoEat — emoeat.app), през worker-а (`app-domain.js`).
В страниците, sitemap и canonical се пише nutriin.app, не biocode.website. Писмата към клиенти се пишат с връзки от
biocode.website (`PLAN_APP_BASE_URL`); при изпращане `email-domain.js` ги сменя с потвърдения домейн на пощата
(nutriin.app, преходно eatologix.com), а без потвърден домейн остават `info@biocode.online` и biocode.website. **Не местим страници** — адресите се чупят.
Правила за работа: `.cursorrules` и `PROJECT_NOTES.md` (промптове само в `KV/prompts/`).

## Качество — задължително, във всеки проект (`QUALITY_RULES.md`)
- Каквото определя другите въпроси (пол, възраст, ръст/тегло, режим, бременност), се пита първо. Неприложимото за човека
  не се предлага и не се пази: мъж без целулит/бременност/раждане/менопауза, жена над 52 без бременност, под 38 без менопауза,
  ИТМ < 18,5 без отслабване, веган без непоносимост към лактоза/яйца/риба. Правилата са една таблица на клиента и на сървъра, с тест.
- Точни професионални думи („Непоносимост или алергия“, не „Не понасям“). Род по пола, без „/на“. Еднородни отговори.
- Смисълът се дава с образ, цвят, графика; обясненията — зад (i); матово стъкло (`DESIGN_PRINCIPLES.md` 2а); цветът и логото на марката не се пипат.
- Преди „готово“: целият път с персоните (мъж 30, жена 30, жена 60, веган, ИТМ < 18,5, нов човек), снимки 390 px светла/тъмна,
  четене на всеки текст, тест на правилата, въпросът „би ли специалист видял груба грешка?“. Докладът казва какво не е проверено.

## Nutriin (PWA + Android APK, `com.biocode.nutriplan`)
- Страници: `index.html` (вход), `questionnaire2.html`, `plan.html`, `profile.html`, `analysis.html`,
  `plan-pending.html`, `plan-book.html`, `game-analytics.html`, `guidelines.html`, `quick-answer.html`,
  `food-picker.html`, `features.html`, `warning.html`, `privacy-policy.html`, `terms.html`, `help.html` (въпроси и отговори),
  `delete-account.html` (изтриване на профил — адресът за Google Play; в приложението: Профил → „Изтрий профила“, `/api/user/delete-account`).
- Публични страници извън приложението: `protocol-landing.html` + `protocol-<slug>.html`, `sitemap.xml` и общият футър
  (`site-footer.css`, между маркерите `site-footer:start/end`) се генерират от `protocol-states.js` със
  `npm run build:protocol-pages` (проверка: `test:protocol-pages`). Стил: `protocol-page.css`. Футърът не се редактира на ръка.
- Общ фронтенд JS: `app.js`, `app-ui.js`/`app-ui.css`, `design-system.css`, `platform.js`, `platform-compat.js`,
  `session-utils.js`, `auth-guard.js`, `plan-sync.js`, `local-scheduler.js`, `notification-launch.js`,
  `health-sync.js`, `progress-index.js` („Напредък“ в Напредък: мерими промени по водещите за целта показатели от `goal-model.js` — без старанието; история `np_checkins` от седмичния преглед; тест `test:progress-index`), `day-adherence.js` (спазване на целия план за деня — общ за телефона и сървъра; личните тежести — `goal-focus.js → adherenceWeights/dayPolicy`, вкл. реалните данни от 14 дни; по него се брои денят за наградите — ≥ 80%; тест `test:day-adherence`), `day-marks.js`/`.css` (маркерът на деня — процент/ябълка/личице + какво го е свалило; Напредък и картата на деня в плана), `weight-log.js` (теглото — без поле на екрана: пита се в седмичния преглед, сменя се от Профил; планът се настройва при прегледа), `daily-thoughts.js` + `thoughts/<език>.js` (мисъл за деня: тих ред в плана, известие само при отсъствие; преводите — ръчни, по един файл на език), `activity-tracker.js` (крачкомер + въпрос за тренировка; дневните цели — `nutrition-engine/metabolic.js`), `native-backup.js`, `drive-backup.js`, `meal-swaps.js`, `game-scoring.js`, `rewards-engine.js` + `rewards-ui.js`/`.css` (награди за постоянство, седмица, месечно предизвикателство; сървърът — `rewards.js`, лендинг за поканени — `invite-welcome.js`, админ — `admin-rewards.js`; виж PROJECT_NOTES), `sw.js`, `manifest.json`.
- Марка **Nutriin** (nutri + **in** — вътре, отвътре; преди Eatologix, още преди NutriPlan): знакът е ябълка, нарисувана
  с една линия, която вътре изписва „in“, + листо. Лого/икони в `brand/nutriin-*` + `icon-*.png|svg`, `favicon.svg` —
  генерират се с `npm run build:brand` (`scripts/build-brand.mjs`; източници `brand/nutriin-mark.json` и
  `brand/nutriin-wordmark-glyphs.json`; не рисувай на ръка). Надписът „nutri“ лек + „in“ плътен зелен. `brand/eatologix-*` са
  копия на новите (за изпратени писма и стари версии). Цветове: токени `--brand-*` в `design-system.css`, класове `.ex-logo` / `.ex-mark`.
  Вътрешните имена остават старите: `window.EatologixI18n`, `EatologixBotCheck`, `EatologixPricing`, `__EATOLOGIX_BETA_UNLOCK`.
- **Визуален език „Светлина · Стъкло · Спокойствие“:** `ambient-glass.css` + `ambient-glass.js` (във всяка страница на
  приложението, в края на `<head>`; `?ui=classic` връща стария вид). Публичните страници — `html.ui-glass` в `protocol-page.css`.
- **Дизайн: `DESIGN_PRINCIPLES.md`** — ролите на цветовете (60-30-10), структурата на екрана (хиро без кутия →
  обобщение → разгъващи се секции/карти), разделенията, думите за нивата. Всяка промяна по вида — оттам и с токените. Идентификаторите остават старите: `window.NutriPlan*`, `com.biocode.nutriplan`,
  `NutriPlan-v*.apk` (по тях старите версии намират обновления), ключове в localStorage.
- Домейн nutriin.app: `app-domain.js` във worker-а (страниците от biocode.website, `/api/` същият), `APP_HOSTS` и `MAIN_HOST`
  в `wrangler.toml`. nutriin.eu → 301 към nutriin.app. eatologix.com (старото име) се обслужва, а браузърът пренася паметта
  и препраща към nutriin.app (`i18n.js`, само ако nutriin.app отговаря). Пощата: подател „Nutriin“ от info@nutriin.app, щом
  Resend потвърди домейна (`email-domain.js`, workflow „Domain setup“); дотогава — от вече потвърдения info@eatologix.com.
- Преводи: `i18n.js` + `i18n/<език>/common.json` и `i18n/<език>/<страница>.json` (bg е изходният език; ръчен речник
  „точен български текст → превод“, `data-i18n` за двусмислени текстове, `patterns` за текст с числа). Поддържани: bg, en, de, es, ru (руският е на кирилица — текст с ы/э/ё не се превежда).
  Каквото липсва в речника → резервен AI превод `/api/i18n/translate` (`i18n-server.js`, кеш в KV, общ за всички).
  Езикът стига до сървъра в тялото на заявките (`lang`, `userData.lang`) → AI пише на него (`languageDirective`), пазачът
  `text-guard.js` не маха латиницата при чужд език. Проверка: `npm run test:i18n`; след деплой: `npm run i18n:prewarm`.
  Нова страница на приложението → `<script src="./i18n.js?v=…">` веднага след `<meta charset>`.
- APK: `capacitor.config.json` (webDir `capacitor-shell`, генерира се в CI), `android-res/` (Java/gradle/patch-ове),
  `.github/workflows/build-apk.yml` (копира корена в shell с изключения), `publish-apk-release.yml`.
  Нов root файл влиза в APK автоматично, освен ако не е в изключенията на `scripts/capacitor-shell.sh` (общ за APK и iOS).
- iOS (TestFlight, ръчно пускане): `.github/workflows/build-ios.yml` — същите страници, `ios-res/` (Info.plist, икона,
  манифест за поверителност; иконата — `node scripts/build-ios-assets.mjs`), плъгините за iOS — `ios.includePlugins` в
  `capacitor.config.json`. **Без обновяване отвътре и без скрити/тестови режими на iPhone** (отказ по App Store 2.5.19 —
  не ги връщай; проверката е в `build-ios.yml`). Подписването — общите `scripts/apple-signing.mjs`/`apple-connect.mjs` (`APP_CONFIG`). План: `IOS_APP_STORE_PLAN.md`.

## Бекенд (Cloudflare Worker, общ за Nutriin, fitness, studio)
- Източник: `worker.entry.js` + импортираните модули в корена, `nutrition-engine/`, `fitness/worker.js`, `studio-platform/`.
- **`worker.js` е генериран (4MB) — не го редактирай и не го чети.** Сглобява се с `npm run build:worker`.
- Данни: `data/`, `data/engine/`, `nutrition-library/`, `*-data.js`. Промптове/KV: `KV/`.
- **DeepSeek е спрян за лични данни (01.2027):** съгласието на клиента и бележките до Apple изброяват само Gemini, OpenAI и
  Anthropic. Всичко от Nutriin минава през Gemini (`deepSeekAllowed`/`withoutDeepSeek` в `deepseek-models.js`, `test:deepseek`);
  редовете по-долу за DeepSeek важат само за арената. Връща се само след ново съгласие и нова версия за iPhone.
- AI доставчици: Gemini (`gemini-models.js`) и DeepSeek (`deepseek-models.js`, `callDeepSeek`; ключ `DEEPSEEK_API_KEY` от
  GitHub secret `Deepseek_api` при деплой). Изборът е в админа (план/чат/снимки/протоколи); DeepSeek откаже ли — поема Gemini.
  Преводът `/api/i18n/translate` и кратките задачи (AI_TASKS tier 'lite', вместо Flash-Lite) вървят на DeepSeek, щом има
  ключ (KV `admin_ai_model_lite` го сменя). Вътрешните задачи на плана (`PLAN_TEXT_TASKS`: intake_hints, menu_review —
  JSON с кодове) — DeepSeek Flash с мислене high (KV `admin_plan_text_ai_provider` = `same` ги връща на общия модел).
  **Текст, който клиентът чете на български (`CLIENT_TEXT_TASKS`: plan_voice, plan_voice_repair, health_digest), е само
  на Gemini Flash** — нито на евтиния модел, нито на DeepSeek (той е само резерва). Фитнес: планът и чатът — Gemini първи (`callAI`).
  Разходът се брои в `spend.js` и за двата. Тест: `test:deepseek`. Български по EuroEval (12.2026, по-малкото е по-добро):
  gemini-3.6-flash 1.36, deepseek-flash 1.44, gemini-3.5-flash-lite 1.75 — силен в граматика и четене, по-слаб в знания.
  Artificial Analysis (12.2026): deepseek-flash max 32 / high 29 / без мислене 19; gemini-3.8-flash high 31; v4-pro 23
  (по-слаб и ~4× по-скъп — не се ползва). DeepSeek измисля повече, когато не знае (AA-Omniscience 5 срещу 30 за
  Gemini 3.8) и мисли бавно (първи токен ~40 с при max) → върху готови данни/текст да, свободни медицински факти и
  живи отговори — Gemini. Инструкции на английски, изход на български. Решението е от публичните данни; арената
  (`scripts/ai-arena/`, workflow „AI arena“, харчи пари) остава само по изрично решение.
- Проверка: `npm run test:worker` (bundle + health); тематични тестове: `npm run test:*` (виж `package.json`, `scripts/`).

## Други проекти (отделни, не пипай при работа по Nutriin)
- **EmoEat** (`emoeat.html`, emoeat.app) — тест за емоционалното хранене, без въпроси за храна. Въпросите, вариантите на
  сцените по човека (пол, възраст, ден, дом, детство, здраве), чертите и тълкуването са в `emoeat-v3.js`; основата и
  решенията — `EMOEAT_PSYCH_REVIEW.md`, `EMOEAT_V3_QUESTIONS.md`, `EMOEAT_V3_CALIBRATION.md`. Проверка: `npm run test:emoeat`.
  Преводите на въпросите са в `i18n/<език>/emoeat.json` (английският е изходът; на живо без AI превод — `data-i18n-dict`);
  липсващите показва `node scripts/emoeat-v3-strings.mjs --missing i18n/<език>/emoeat.json`. `scripts/emoeat-v3-translate.mjs`
  харчи кредити от OpenAI — само по изрично решение.
- `fitness/` — KA-TRAINER (собствен `package.json`, бекендът е в общия worker).
- `xbody.html` (+ `xbody-*`, `acuity/`), `studio.html` + `studio-platform/`, `emoeat.html`, `kids.html`,
  `longevity.html`, `protocols.html`, `protocol-landing.html`, `pep*.html`, `reta.html`, `aix.html`,
  `lqto2026.html`, `vaprosnikhomeo.html`, `dopamine-test.html`, `health.html`.
- „Моето меню“ в XB-Studio (настройка `menu`: off | named | on | first; `menuName` — името пред клиента: Nutriin при menulab, xbody и ergoline; само демото за ревюто на Apple остава Menu Lab. При „Nutriin“ — знакът, надписът и светлината на Nutriin, `nutriin()` в `studio.html`; екранът „Изготвяне на менюто“ — `making()`, картината на профила — `bodyPic()` и `areasOf`, пътят до целта — `wayChart()`): клиентът — `studio-menu.js` (зарежда се от `studio.html` само при включена
  настройка; същият файл е и „Клиенти → Менюта“ в админа; рисунките на храните — `studio-food-art.js`, нов продукт → ред в `NAMES`), сървърът — `studio-platform/menu.js` с двигателя на Nutriin (самото меню — без AI); менюто се
  съставя само при отварянето на клиента, специалистът или треньорът го одобрява. Седмиците — `studio-platform/menu-week.js` (преглед след 7 дни от телефона → решението на `nutrition-engine/monitoring.js`, кантар, записани часове = тренировъчни дни; таблица `menu_weeks`; `menuWeek: auto` — следващите седмици без одобрение). Телефонът — `menu-phone.js` (отделно включване „Движение и сън“, пазят се само средни; ежедневните въпроси стоят на телефона до прегледа). Съветник и снимка — `menu-ai.js` (`menuAi`, само Gemini, отделно съгласие, таблица `menu_ai`): към модела **никога** име, тегло, заболявания, лекарства или данни от Apple Health; въпрос за здраве отговаря сървърът. **Известното не се пита** (`knownOf` в `studio-menu.js`, `POST menu/known`): профилът от XEMS и „Моите цели“, теглото от кантара и тренировките от проведените часове излизат като готови редове („Вече знаем за Вас“, 5 стъпки вместо 7); алергиите и здравето винаги се потвърждават. **Само за избрани клиенти** (`menu: named`, таблица `menu_named`): публичната настройка казва `off`, менюто се зарежда само при клиентите, на които админът го е включил (Клиенти → „Включи …“; `POST mine` → `menuMine`); при спиране отговорите се пазят; входът `-menu` там не важи. **Nutriin самостоятелно** (първото име беше Menu Lab; място `menulab`, `menu: only`, `studio-platform/presets/menulab.json`; връзката за хората — nutriin.xbody.online, menulab.xbody.online е същото (`menu-lab.html` води там); след регистрация се предлага приложението, в него — телефон и ПИН; при повече регистрации „Къде искате да влезете?“, без ПИН — и името, после входът на самото студио, поверителност — `menu-lab-privacy.html`): нито дума за студио, тренировки, треньор, кантар и приложението XB-Studio (`alone()` в `studio.html`, `food()` в `studio-menu.js`; пази го `test-studio-ui-food.mjs` с `MENU_MODE=only`). **Само меню** (`studio-platform/menu-access.js`, таблица `menu_access`): вход с код/връзка `<студио>-menu` (`?s=demo-menu`) или `menu: only` — приложението е само за хранене (Меню · Анализ · Съвети · Профил), сървърът отказва часове (`food_only`), докато админът не ги отключи за клиента (Клиенти → „Отключи часовете“). Опростяването (01.2027, решение на собственика): сложното остава в двигателя, на екрана няма оценка с точки, мисъл за деня и повторени съвети; текстът е естествен български, без термини. Свободно хранене (`menu.free`, правилото е `policy.allowsFreeMeal`; `nofree` го маха), „Хапнах нещо друго“ (`ELSE` в `studio-menu.js`, само на телефона; в прегледа влиза средното), труден час (`hardHour`), часове на хранене, готвене за повече хора и „Имат нужда от внимание“ (`needOf`). Навици, добавки, движение, изследвания и „Какво да подобрим“ — `studio-platform/menu-habits.js` (правилата са на Nutriin; тук са само въпросите и думите на „Вие“, нова тема в двигателя → ред там; специалистът маха добавка с `menu-sup`; изследванията са ръчни и не отиват към AI). „Анализ“ и „Съвети“ — `studio-platform/menu-life.js` (от двигателя на Nutriin, без AI; праща се само при промяна). Без меню при бременност, бъбречно заболяване, хранително разстройство, под 18 г. Тестове: `test:studio-menu`,
  `scripts/ui/test-studio-ui-menu.mjs`, `scripts/ui/test-studio-ui-food.mjs`. Измервания (`studio-platform/menu-body.js`, таблици `client_body`, `client_base`): кантарите от XEMS (`xems` + `scales`) и въведеното на ръка са един списък; в място без свой `xems` студийните кантари се четат само след потвърждение от специалиста (`ok` — иначе с чужд телефон се вижда чуждо тегло); без измерване менюто е по въпросника, при ново — `byBody()` в `menu.js` преизчислява (същите ястия с предимство; `menuWeek: auto` праща веднага, иначе чака одобрение; ръчните промени не се губят — `opts.nb`). Мазнините определят енергията (`bmrOf`, Katch–McArdle до ±15% от формулата на Nutriin), висцерални ≥ 10 добавят целта за коремни мазнини. „Нов клиент“ (`POST admin/menu-client`): име, телефон, основни данни и измерване + ПИН, показан веднъж; въпросникът после не ги пита. Отговорите допълват и „Моите цели“ (`Xems.learn`), а измерването влиза и в „Хранене за целите“. Въпроси към специалиста (`studio-platform/menu-talk.js`, `menuTalk`, таблица `menu_talk`): човек на човек, без AI, в един екран със съветника; темата `own` е до собственика и специалистът не я вижда; известията и писмата (`noticeEmail` — собственикът) са без думи от текста. Преминаване в истинския Nutriin (`studio-platform/menu-move.js`, `menuMove`, изключено до излизането му): пратка `nutriin_menu` в `handoff.js`, вход с телефон и ПИН на `handoff.html?from=menu` (промените в `handoff.html` и `questionnaire2.html` са задържани, докато Nutriin 1.0 е в ревю — връщат се с `git revert` на commit „Nutriin: страниците на приложението остават без промяна до края на ревюто“). Такса на специалистите (`studio-platform/menu-bill.js`, `menuFee` = първият платен месец, изключена; таблици `menu_active`, `trainer_paid`): по активни клиенти, плаща само специалистът, отбелязва собственикът; клиентът и приложението не виждат нищо за нея. Сметките и директната продажба — `docs/PRICING_SPECIALISTS.md`. Моделите на съветника и снимката — `STUDIO_CHAT_MODEL`, `STUDIO_PLATE_MODEL` в `worker.entry.js`, без мислене. Страница на специалиста (`studio-platform/specialist.js`, таблици `trainer_page`, `trainer_apply`): `<адрес>/<име>` (сървърна, без скриптове; адресът не се сменя заради отпечатаните QR), подрежда я сам; професията и скриването са на собственика. `/specialist` → `?apply` — кандидатстване, само в `only` и само в браузър; правила — `nutriin-specialists.html`. Клиентът не избира специалист: идва от връзка или остава при собственика. Треньорите (`studio-platform/trainers.js`, Настройки → Треньори): свой код, само своята група, но
  с всички данни за нея и без одобрение от собственика (негово решение, 01.2027; пише го в съгласието). Една роля: треньор = специалист = диетолог (в `only` думата е „Специалист“). Вход само в браузър, от личния адрес: `studio.html?s=<id>&trainer=<id на треньора>` + код от 6 цифри (грешните опити се броят поотделно за всеки). Лична връзка/QR за клиенти: `?t=<id>` (on/first/only, не при `named`) — който се регистрира оттук, влиза в групата; клиент с активен треньор не се мести от връзка, а само от собственика. Може: само своята група — отговори, меню, прегледи, нов ПИН, махане от групата; не може настройки, часове, други групи (`TRAINER_ALLOWED`). Телефонът му — таблица `trainer_info`. В Nutriin `menuWeek: auto`; админът на `only` място е само „Клиенти“ и „Настройки“ (`admSolo`). Демото е студиото за ревюто на Apple: там само `on`, нищо скрито.
- `xb-studio.html` (+ `studio-app/landing/`) — публичната страница на приложението XB-Studio (iOS/Android сваляне, студиата от живия списък).
- `admin.html` (+ `admin-*`) — админ панел на Nutriin, не влиза в приложението.
- `viber-sender/`, `workflows/`, `migrations/`, `samples/`, `clients/` — помощни.

## Големи файлове (чети на части, търси с Grep)
`admin.html` ~760KB, `worker.entry.js` ~740KB, `plan.html` ~600KB, `questionnaire2.html` ~370KB,
`profile.html` ~250KB, `index.html` ~220KB.

## Документация
Активна в корена (`README.md`, `ARCHITECTURE.md`, `DOCS.md`, `PROJECT_NOTES.md`, API_*). Старите отчети са в
`docs/archive/` (вкл. `docs/archive/root/`) — история, може да е остаряла; не ги чети без нужда.
Файлът `.ignore` скрива генерирани файлове, дъмпове и архива от търсенето.
