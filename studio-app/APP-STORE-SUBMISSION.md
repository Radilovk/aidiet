# Подаване в App Store — личен акаунт, без причини за отхвърляне

> **Честно:** ревюто е от хора и никой не може да гарантира 100% одобрение. Тук са събрани **всички известни причини за
> отхвърляне**, проверени спрямо правилата на Apple (App Store Review Guidelines) — кое е вече оправено в кода, кое
> се прави при подаването и кои малки рискове остават. Правилата се променят: преди подаване прочети актуалните на
> https://developer.apple.com/app-store/review/guidelines/.

## 1. Личен (Individual) акаунт — какво означава
- Записване: приложението **Apple Developer** на iPhone → Enroll → Individual. Нужни са Apple ID с двуфакторна защита и
  документ за самоличност със снимка. Обикновено 1–2 дни. $99 на година.
- В магазина като „продавач“ се вижда **личното ти име** (не марка). Името на приложението е „XB-Studio“.
- **Закон за дигиталните услуги (DSA, ЕС):** в App Store Connect → Business → *Digital Services Act* трябва да обявиш
  статус **Trader** (търговец) — приложението обслужва търговски услуги — и да дадеш **адрес, телефон и имейл**, които
  се показват публично в страницата на приложението в ЕС. Без това приложението не се показва в ЕС. Ползвай адрес, който
  си готов да е публичен. Телефонът и имейлът се потвърждават с код.
- Безплатно приложение: не е нужно банкова сметка и данъчни форми (само ако някога стане платено).
- Правило **5.1.1(ix):** приложения в „силно регулирани области“ (банки, здравеопазване, хазарт…) или със „чувствителни
  данни“ трябва да са от юридическо лице. Записване на фитнес/EMS тренировки **не е** здравеопазване и картата минава
  през Stripe (не я пазим) — личен акаунт е допустим. Остатъчен малък риск: ако ревюиращият прецени другояче, пита се в
  Resolution Center; крайният вариант е фирмен акаунт.

## 2. Одит по правилата
| Правило | Какво изисква | Състояние |
|---|---|---|
| **2.1** Пълнота | Работещо приложение, достъпен бекенд, без „скоро“ и празни места; ревюиращият може да го изпробва | ✅ Демо студио `demo` (стъпка 4). Бекендът трябва да е включен по време на ревюто. |
| **2.3.1** Без скрити функции | Всичко трябва да е описано и достъпно | ✅ **Админ панелът (7 пъти върху логото) е изключен в приложението** — работи само в браузър на адреса на студиото. |
| **2.3.3** Скрийншоти | Показват реалното приложение, в допустим размер | ⚠️ Прави се при подаването (стъпка 6). |
| **2.3.7** Метаданни | Без чужди търговски марки в името/ключовите думи | ✅ Името е неутрално. **Не слагай „XBODY“ в ключови думи/снимки**, освен ако марката е твоя или имаш разрешение. |
| **2.5.2** Без изтеглен код, променящ предназначението | Приложението зарежда само своята страница за записване | ✅ Същото предназначение; страницата е наша. ⚠️ Промените по `studio.html` са промени на приложението — тествай ги преди публикуване. |
| **3.1.1 / 3.1.3(e)** Плащания | Услуги, ползвани **извън** приложението, не минават през In-App Purchase | ✅ Час в студио; плащането е на място. Картата е само гаранция (Stripe), не купуваме дигитално съдържание. |
| **4.2** Минимална функционалност | Не „само сайт в рамка“ | ⚠️ Има нативни локални известия (Safari не може да ги слага), haptics и избор на студио. Най-вероятната причина за отхвърляне при подобни приложения — вж. стъпка 5 (как се защитава) и раздел „Резервен план“. |
| **4.2.6** Шаблонни приложения | Приложение от шаблон/генератор се подава от самия доставчик на съдържанието | ✅ Едно общо приложение за много студиа (като агрегатор), не по приложение на студио. Платформата е твоя. |
| **4.3** Спам | Без дублирани приложения | ✅ Едно приложение. |
| **4.5.4** Известия | Не са задължителни и не са за реклама без съгласие | ✅ Напомняне за **собствен записан час**; по избор (изключено по подразбиране, отделна отметка „Седмицата и съвети“) — неделен преглед на **собствените** тренировки спрямо целта и един съвет след **собствен** записан час. Без реклама, оферти и промоции; само локални известия; приложението работи и без разрешение. Съобщението от студиото е **само банер**, не известие (премахнах го). |
| **4.8** Вход със социална мрежа | Само ако има вход с Google/Facebook… | ✅ Няма вход изобщо. |
| **5.1.1** Поверителност | Публична политика, точни декларации, съгласие, минимални данни | ✅ `studio-privacy.html` (поправена: казва точно какво отива в Google Calendar на студиото). ⚠️ Декларациите в App Store Connect — стъпка 3. |
| **5.1.1(v)** Изтриване на данни | Лесно изтриване от приложението | ✅ „Моят профил → Профил → Изтрий данните ми“. |
| **5.1.2** Споделяне на данни | Ясно кой ги получава | ✅ Cloudflare, Stripe, Google Calendar на студиото — изброени. Без реклами и проследяване. |
| **Privacy manifest** | `PrivacyInfo.xcprivacy` в пакета | ✅ Добавя се автоматично; процесът проверява, че е в пакета, преди качване. |
| **Export compliance** | Декларация за криптиране | ✅ `ITSAppUsesNonExemptEncryption=false` (само HTTPS). |
| **1.2** Съдържание от потребители | Филтър/докладване, ако клиенти публикуват | ✅ Клиентите не публикуват нищо; студиата се добавят само от теб. Има страница „Помощ и контакт“ за сигнали. |
| **1.5** Контакт | Работещ Support URL | ✅ `studio-support.html`. ⚠️ **Имейлът `radilov.k@gmail.com` (реален, четеш го)** и да му отговаряш. |
| **5.2** Интелектуална собственост | Без чужди марки/лога | ⚠️ Иконата е логото XBODY от PWA, а името „XB-Studio“ идва от него: имай право да ги ползваш (ти си ги ползвал до сега; ако марката е на друг — разрешение). Снимки и ревю само с неутрално студио „Demo Studio“. Лого на студио в списъка е на самото студио — писмено съгласие. |

## 3. App Store Connect — отговори (copy/paste)
**App Information**
- Име: `XB-Studio` · Подзаглавие (до 30 знака): `Часове и напомняния`
- Категория: **Health & Fitness** (вторична: Lifestyle) · Цена: Free
- Privacy Policy URL: `https://biocode.website/studio-privacy.html`
- Support URL: `https://biocode.website/studio-support.html`
- Content Rights → *Contains third-party content?* **Yes** — и потвърди, че имаш права (имената, цените и логата на студиата са дадени от самите студиа).

**App Privacy (въпросникът)** — *Do you or your third-party partners collect data?* **Yes**:
| Тип | Събира ли се | Цел | Свързано с потребителя | Проследяване |
|---|---|---|---|---|
| Contact Info → Name | Да | App Functionality | Да | **Не** |
| Contact Info → Phone Number | Да | App Functionality | Да | **Не** |
| Contact Info → Email Address (по желание) | Да | App Functionality | Да | **Не** |
| Financial Info → Payment Info (карта през Stripe, ако студиото иска) | Да | App Functionality | Да | **Не** |
| Identifiers → User ID (ключ на устройството) | Да | App Functionality | Да | **Не** |
| Health & Fitness → **Health** (пулс в покой, HRV, сън, тегло — само ако клиентът свърже Apple Health) | Да | App Functionality | Да | **Не** |
| Health & Fitness → **Fitness** (крачки, активни калории, тренировки — същото) | Да | App Functionality | Да | **Не** |
Всичко останало (местоположение, използване, диагностика, реклама) — **не се събира**. *Tracking:* **No**.

**Age Rating** — отговори честно на въпросника; приложението няма насилие, хазарт, неограничен достъп до интернет
(*Unrestricted Web Access:* **No**), потребителско съдържание (**No**). Резултатът е най-често 4+ (възможно 13+ заради темата за здраве/уелнес — не пречи на одобрението).

**Export Compliance** (ако пита): *Uses encryption?* Yes → *Exempt (само HTTPS)*; пакетът вече го декларира.

**Метаданни — на английски (Bulgarian не е сред езиците на App Store, затова основният език е English)**
- Name: `XB-Studio` · Subtitle (до 30 знака): `Appointments and reminders`
- Promotional text: `Book your studio appointment in seconds and get a reminder on your phone.`
- Description: „Book an appointment at your studio in seconds. Enter the code your studio gave you and you will see only your studio: its free days and hours — only really free hours are shown. The app reminds you a few hours before your appointment with a notification on your phone (works offline), and in “My appointments” you can move or cancel it. The app is in Bulgarian. You can delete your data at any time.“
- Keywords (до 100 знака): `booking,appointment,studio,training,fitness,reservation,reminder,schedule`
- What's New: `First version.`
- Категория: Health & Fitness · Support URL: `https://biocode.website/studio-support.html` · Privacy Policy URL: `https://biocode.website/studio-privacy.html`
Интерфейсът на приложението е на български — спомени го в описанието (по-горе е направено) и в бележките за ревюиращия.

## 4. Демо студио за ревюиращия (задължително)
Actions → „Студиа“ → `create`, id `demo`, име `Demo Studio`. После (на уеб адреса `https://biocode.website/studio.html?s=demo`,
7 пъти върху логото → код) в Настройки:
- Часове: **всеки ден** 09:00–18:00; „До колко дни напред“ **60**; „Часове на ден“ **10**; „Предстоящи общо“ **20**.
- Гаранция: **Без гаранция**; Stripe **не** се свързва (иначе иска карта).
- Списък на студиата в приложението няма (12.2026): ревюиращият отваря демото с кода `demo` — полето „Имам код от студиото“ е винаги на първия екран (тест в `test-studio-ui-app.mjs`). Бележката от стъпка 5 за текущото ревю („list … or type the code“) продължава да важи през кода. Цена и текстове — неутрални, без твърдения за здраве.
Така ревюиращият винаги има свободни часове и не иска карта. **Не изтривай и не променяй демото, докато е в ревю.**

## 5. App Review Information → Notes (copy/paste, English)
```
The app has no accounts or logins. It is a booking utility for fitness/EMS studios: studios are added by the operator;
a client picks a studio and books an appointment that takes place ON SITE at the studio (a physical service — payment is
made in person, Guideline 3.1.3(e); no In-App Purchase is used and nothing digital is sold).

How to test (all labels are in Bulgarian):
1. Open the app. Under "Имам код от студиото" type the code "demo" and tap "Отвори".
2. Tap any day marked with a dot, then tap one or more free hours (e.g. 10:00). A bar at the bottom appears: tap "Запази".
3. Enter any name and phone number (e.g. "Test User", "0888123456"), tick the terms checkbox, tap "Запази ... час".
4. The app asks to allow notifications (the app is fully usable if you decline). Allow them.
   The appointment now shows under "Моите часове". The app schedules ONE local reminder on the device a few hours
   before the appointment (not a push notification; no data leaves the device for this). This is a native capability
   a website cannot provide.
5. "Моите часове" -> "Промени" -> "Премести в друг час" / "Откажи часа" to move or cancel.
6. "Моят профил" -> "Профил" -> "Изтрий данните ми" deletes the user's data (Guideline 5.1.1(v)).
Privacy policy and support: links at the bottom of the main screen and under "Моят профил" -> "Студиото".
No tracking, no ads, no analytics. Notifications are local only: reminders for the user's own booked appointments and,
only if the user ticks "Седмицата и съвети" (off by default), a Sunday summary of the user's own trainings against their
goal and one practical tip after a booked appointment (e.g. "drink water"). Never promotional (Guideline 4.5.4).
The studios' own admin tools are web-only and are not part of this app.
Apple Health (HealthKit, read only, optional): "Моят профил" -> "Профил" -> "Биометрични данни" -> "Синхронизирай",
or "Продължи" on the "Свържете телефона си" screen after the first booking. Only after the user taps it, and only before the user's own booked appointment (when the app is opened in the
3 hours before it, and when the user taps "Пристигнах" / "I have arrived" on the reminder 10 minutes before), the app reads a day summary — steps and active
energy so far today, last night's sleep, resting heart rate and HRV against the user's own 14-day average, workouts in
the last 48 hours, the latest weight — and sends it to the user's studio, so the trainer can adjust the intensity of
the in-person EMS session. Never in the background, never for advertising, not shared with anyone else (Guideline
5.1.3). "Спри и изтрий" deletes it from the server at once. The app never writes to Apple Health.
Contact: radilov.k@gmail.com
```
И **прикачи кратко видео** (екранен запис на iPhone, 40–60 сек) на тези стъпки — решава езиковата бариера.

## 6. Скрийншоти (най-честата дребна причина за връщане)
- Допустими размери за iPhone: **6.9"** 1320×2868 или 1290×2796; **6.5"** 1284×2778 или 1242×2688. Скрийншот от
  iPhone с по-малък екран (напр. 1179×2556) **не се приема** — трябва да се запълни/преоразмери без да се изкривява:
  ```
  convert shot.png -resize 1290x -background "#f6f6f8" -gravity center -extent 1290x2796 shot-1290x2796.png
  ```
- Снимай от **TestFlight версията** на истинския телефон, със студио „Demo Studio“: календар със свободни часове,
  избор на час, потвърждение „Записани ✓“, „Моите часове“. 3–5 снимки. Без рамки на други марки, без „XBODY“.
- Снимките да показват приложението в употреба (2.3.3) — не само заглавна картинка.

## 7. Преди да натиснеш „Submit for Review“
1. Мина целият списък в `TESTFLIGHT-CHECKLIST.md` на истински iPhone (особено карта и напомняне).
2. Демо студиото работи, а бекендът (`aidiet.radilov-k.workers.dev`) и `biocode.website/studio.html` отговарят.
3. Поддръжката (`radilov.k@gmail.com`) получава поща.
4. DSA „Trader“ е попълнен, политиката за поверителност се отваря, декларациите са попълнени.
5. **Замразяване:** докато е в ревю и след пускането, промени по `studio.html`/бекенда се правят само след проверка —
   приложението зарежда тази страница на живо.

## 8. Резервен план, ако ревюто върне приложението
Отговаряш в Resolution Center (обикновено до 1 ден). По-вероятните случаи:
- **4.2 (само сайт):** обясни, че основната функция е локалното напомняне и избор на студио; ако настояват, следващата
  версия **вгражда страницата в самото приложение** (без `server.url`) и добавя още нативна функция (запис в календара
  на телефона, споделяне) — подготвено е в архитектурата, но е по-тежка промяна.
- **2.1 (не работи):** почти винаги е демо студио без свободни часове или спрян бекенд — вж. стъпка 4.
- **5.1.1 (поверителност):** уточни декларациите; политиката е в `studio-privacy.html`.
- **5.1.1(ix) (личен акаунт):** обясни, че услугата е фитнес/спорт, не регулирана; при настояване — фирмен акаунт.

## При следващата версия: „Моето меню“ (01.2027)

В бележките до ревюто и в описанието се добавя (функцията се вижда в демото, код `demo`, най-горе на екрана):

> "My menu" (Моето меню): the client fills in a short questionnaire (health answers only with separate consent). A specialist of the studio
> prepares a sample 7-day menu, reviews it and sends it to the app. It is general guidance by goal and calories, not a diet for a disease
> and not treatment; for pregnancy, kidney disease, eating disorders and people under 18 no menu is made. No payment in the app.
> The data is deleted with "Изтрий данните ми".
> "Движение и сън" (optional switch inside the menu): steps, sleep, resting pulse, HRV, workouts and weight of the last 28 days from Apple Health
> tune the calories and the weekly review. Only averages are kept. Never sent to AI or used for ads. "Изключи и изтрий" deletes them.
> "Съветник" and "Снимка на храна" (optional): answers by Google Gemini after a separate consent screen that names Google and lists what is sent
> (the question or photo, today's dishes, foods the person does not eat) and what is not (name, phone, weight, diseases, medicines, Apple Health data).
> Questions about health are answered by the app itself with "ask your doctor" and are not sent. Every AI answer has "Докладвай" (report).

> The questionnaire also asks about sleep, stress, water and eating habits. "Analysis" shows what to improve from these answers (no score, not a medical
> assessment) and, if the client types them, blood test values beside the usual adult range with "show them to your doctor". "Tips" shows general
> eating-habit, activity and food-supplement suggestions with sources (WHO, EFSA, NIH ODS) and "ask a doctor or pharmacist before taking".
> All of it is rule based on our server, without AI. Low eGFR or high potassium: no menu, the client is sent to a doctor.

> The code "demo-menu" opens the same studio for a client who comes only for nutrition: My menu, Analysis, Tips, Profile, without booking.
> Booking is a setting of the studio for each client (its admin turns it on); with the code "demo" everything is visible as before.

Кодът `demo` остава пълен (часове + меню) — по него е прегледът на Apple. Изолираният вид е само за клиент, влязъл с `demo-menu`; не сменяй демото на `menu: only`.

**App Privacy заради въпросника на менюто** (вече работи): *Sensitive Info* (пита за бременност и кърмене) и *User Content → Other User Content* (свободен текст в отговорите) — App Functionality, свързано: Да, проследяване: Не. Данните от кантара и въпросника са под вече отметнатото *Health*.

**App Privacy** при включване на съветника (`menuAi`) или на въпросите към специалиста (`menuTalk` — само *Other User Content*) (App Store Connect → App Privacy; сменя се без ново ревю): добави *User Content → Photos or Videos* и
*User Content → Other User Content* — App Functionality, свързано с потребителя: Да, проследяване: Не. В Google Play → Data safety: същото.
