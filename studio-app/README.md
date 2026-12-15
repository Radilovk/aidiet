# Приложение „XB-Studio“ (iPhone и Android)

Една обвивка за **всички студиа**. Показва живата страница за записване (`https://biocode.website/studio.html`), затова
новите функции стигат до клиентите **без нова версия от магазина**. Клиентът избира студио (или въвежда неговия код),
записва час и **телефонът сам му напомня 4 часа преди часа** (локално известие — без сървър, без интернет в момента).
Студиото може да покаже съобщение на клиентите си (банер в страницата) от admin → Настройки → Известие — то **не** е известие на телефона.
Админ панелът на студиото работи **само в браузър** на адреса му (в приложението е изключен — правило на Apple за скрити функции).

Не се ползват push известия, затова **не са нужни** Firebase, APNs ключове и сертификати за известия.

**Едно приложение, много студиа:** клиентът го сваля, въвежда **кода на своето студио** (или студиото го е поканило с
връзка/QR) и оттам нататък вижда **само него** — приложението го помни. Студиата **не са в публичен списък по
подразбиране**; студио, което иска да се показва в списъка, го включва от admin → Настройки → Правила. Всяко студио има
в admin → Настройки → „Покана на клиенти“ готов код, връзка, съобщение за клиентите и QR код.

## Какво се прави веднъж (iPhone)

### 1. Apple Developer Program — $99 на година, **личен (Individual) акаунт**
Записване през приложението **Apple Developer** на iPhone → Enroll → Individual (Apple ID с двуфакторна защита +
документ със снимка; 1–2 дни). В магазина се вижда личното ти име. Подробности за личен акаунт (вкл. задължителния
статус „Trader“ по DSA за ЕС): **`APP-STORE-SUBMISSION.md`, раздел 1**.

### 2. Име и Bundle ID — реши ги ПРЕДИ следващата стъпка (Bundle ID не се сменя)
Сега са: **Bundle ID `com.biocode.studios`**, име **„XB-Studio“** (`studio-app/capacitor.config.json`:
`appId`, `appName`). Ако искаш други — смени ги там сега.

### 3. App Store Connect
1. **Bundle ID** — регистрира се автоматично: GitHub → Actions → „Студио приложение — Apple (App Store Connect)“ →
   действие `bundle-id` (след като си сложил секретите от точка 4). Ръчният начин: developer.apple.com → Identifiers → +.
2. https://appstoreconnect.apple.com → My Apps → **+ New App**: платформа iOS, име, език **Bulgarian**,
   Bundle ID — избираш регистрирания, SKU — каквото и да е (напр. `studio-1`).
3. Users and Access → **Integrations → App Store Connect API → +**: име „GitHub“, роля **Admin**. Изтегли
   `AuthKey_XXXX.p8` (дава се само веднъж!). Запиши **Key ID** и **Issuer ID** (най-горе на страницата).
4. GitHub → Settings → Secrets and variables → Actions → 4 нови секрета:
   | Секрет | Стойност |
   |---|---|
   | `APPLE_TEAM_ID` | developer.apple.com → Membership details → Team ID |
   | `APPSTORE_KEY_ID` | Key ID от стъпка 3 |
   | `APPSTORE_ISSUER_ID` | Issuer ID от стъпка 3 |
   | `APPSTORE_KEY_P8` | целият текст на `.p8` файла (с `-----BEGIN PRIVATE KEY-----`) |

### 4. Компилиране и качване — без Mac
Actions → **„Студио приложение — iOS (TestFlight)“** → Run workflow. Работи на облачен Mac на GitHub (безплатно за
публично репо), Xcode сам прави сертификата и профила чрез API ключа (без ръчно теглене на файлове). След 10–30
минути билдът е в App Store Connect → TestFlight. Добави себе си като вътрешен тестер и го инсталирай през
приложението TestFlight.

> Това не е изпробвано на истински Mac (тази среда е Linux). При първото пускане е възможна една-две дребни
> поправки в процеса — изпрати ми червения лог и ги оправям.

### 5. Подаване за ревю (App Store)
**Не подавай, преди да мине `TESTFLIGHT-CHECKLIST.md` на истински iPhone.** Всичко за подаването — одит по правилата на
Apple, отговори за App Store Connect, демо студио, текст за ревюиращия, скрийншоти, резервен план — е в
**`APP-STORE-SUBMISSION.md`**.

Накратко какво е направено, за да няма причини за връщане: няма скрити функции (админът е само в браузър), няма
известия за реклама (само напомняне за собствен час), има изтриване на данни в приложението, политика и страница за
помощ, манифест за поверителност в пакета, без проследяване, и демо студио за ревюиращия.

## Активност за треньора — Apple Health / Health Connect (от версия 1.4)
- Плъгинът `@capgo/capacitor-health` (само **четене**): на iPhone — Apple Health (HealthKit: `ios-extra/App.entitlements`,
  `NSHealthShareUsageDescription` в `scripts/patch-ios.py`, HealthKit.framework в `scripts/add-entitlements.rb`, Health/Fitness
  в `PrivacyInfo.xcprivacy`; Bundle ID-то получава HEALTHKIT в стъпката „Възможности“ на iOS workflow-а); на Android —
  Health Connect (`scripts/patch-android.py`: само 7-те вида за четене, без запис, minSdk 26, екранът с политиката).
- Страницата (`studio.html`) показва „Активност за треньора“ само в приложение с плъгина — по-стари версии и браузърът не
  го виждат. Кога се чете и изпраща (само преди записан час, рядко) — `studio-platform/README.md`.
- App Store Connect → App Privacy: добави **Health** и **Fitness** (App Functionality, свързани, без проследяване) —
  таблицата в `APP-STORE-SUBMISSION.md`, раздел 3. Google Play (ако приложението отиде там): Health Connect иска
  декларация в Play Console за всеки вид данни.

## Android
- Actions → **„Студио приложение — Android“** → Run workflow → от Artifacts свали `studio-app-apk` и го инсталирай на
  Android (разрешаваш „инсталиране от неизвестен източник“) — това е за пробване.
- **Google Play** (по желание, $25 еднократно): направи ключ веднъж и сложи 4 секрета:
  ```
  keytool -genkeypair -v -keystore studio.keystore -alias studio -keyalg RSA -keysize 2048 -validity 10000
  base64 -w0 studio.keystore    # → секрет STUDIO_KEYSTORE_BASE64
  ```
  Още: `STUDIO_KEYSTORE_PASSWORD`, `STUDIO_KEY_ALIAS` (= `studio`), `STUDIO_KEY_PASSWORD`. Пази файла на сигурно място.
  Workflow-ът дава и подписан `studio-app-aab` за качване в Play Console. (Play Console изисква и политика за
  поверителност — същият адрес.)

## Как работи (за разработка)
- `capacitor.config.json` — идентичност, адресът на страницата (`server.url`), плъгини. `www/` е само началният и
  офлайн екранът.
- `scripts/patch-ios.py`, `scripts/patch-android.py` — малките поправки върху генерирания проект (идемпотентни);
  `scripts/add-privacy-manifest.rb` + `ios-extra/PrivacyInfo.xcprivacy` — манифестът за поверителност на Apple.
- `assets/icon-only.png` (iOS), `assets/icon-foreground.png` + `icon-background.png` (Android, адаптивна), `assets/splash.png` — логото като точен кръг върху бял
  фон без прозрачност (изискване на Apple); на Android кръгът е в безопасната зона, за да не се реже.
  На Android иконата се прави от **вектора** `brand/xbody-logo.svg` с `node studio-app/scripts/render-brand.cjs` (iOS не
  се пипа — иконата и splash-ът на iPhone остават както са). На Android стартовият екран (системният на Android 12+, фонът на прозореца
  и splash-ът на Capacitor) рисува логото **като вектор** (`android-extra/xb_logo_paths.xml`, от същото SVG с
  `cd studio-app && python3 scripts/svg-to-android.py`). Смяна на логото = смяна на SVG-то + двата скрипта.
- Проектите `ios/` и `android/` не се пазят в репото — правят се наново при всяко пускане.
- Локално (на Mac): `cd studio-app && npm ci && npx cap add ios && python3 scripts/patch-ios.py && npx cap open ios`.

## Промени и обновления — свободно
- **Страницата** (`studio.html`, бекенд на студиата): промяна в `main` → стига до всички клиенти веднага, без нова
  версия от Apple. Преди това я проверява `studio-ui-check.yml` (клиент, admin и приложение в истински браузър).
  Не променяй предназначението на приложението (записване на часове в студиа) — Apple го следи.
- **Обвивката** (икона, име, плъгини): пуска се наново процесът „iOS (TestFlight)“, после „нова версия“ в App Store
  Connect (ревю 1–2 дни). Нужно е рядко.
- Докато версията е в ревю, не публикувай големи промени по страницата.

## Такси и правни въпроси (накратко)
- **Apple:** само $99 на година. Безплатно приложение; за услуги, ползвани на място и платени извън приложението
  (Guideline 3.1.3(e)), Apple **не взема комисионна**.
- **Плащания:** всяко студио е със **свой Stripe акаунт** — парите отиват директно при студиото, платформата не ги
  държи и не е платежен посредник. Такси на Stripe плаща студиото само когато реално тегли (напр. неявяване).
  Приложението само записва карта като гаранция (SetupIntent), без таксуване при записване.
- **Данни (GDPR):** студиата са администратор на данните на клиентите си, платформата е обработващ. Добре е да има
  кратко писмено споразумение със студио (Data Processing Agreement) — не е правен съвет; питай юрист за точния текст.
