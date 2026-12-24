# XB-Studio в Google Play

Пакет `com.biocode.studios`. Workflow „Студио приложение — Google Play“ (`studio-app-play.yml`): `check` (права), `internal`
(сглобяване + вътрешен тест), `closed` (същата версия като чернова в закрития тест), `listing` (текстове и снимки от `studio-app/play/`). Production се пуска само по изрично „да“.
APK-то от GitHub (`studio-app-android.yml`) остава отделно; версията за Play се познава по `XBStudioPlay` в user agent и не
предлага наш APK (`checkApkUpdate`). Кодовете са 1000 + номер на пускането — над тези на APK-то.
Снимките: `node studio-app/scripts/play-pictures.mjs`.

## Първото качване (само в Play Console, веднъж)
1. **Create app**: име `XB-Studio`, език Bulgarian (bg), App, Free.
2. **Test and release → Internal testing → Create release**. ПРЕДИ качване: избор на ключа за подписване (App signing) →
   „Use a different key“ → „Export and upload a key from Java keystore“. Свали `encryption_public_key.pem` и го сложи в
   `studio-app/play/` → workflow-ът дава `play-signing-key.zip` (шифрован, само Google го отваря). Качи zip-а.
   **Не приемай нов ключ от Google**: телефоните с нашето APK няма да могат да минат към Play без изтриване.
   Отпечатък, който трябва да се вижда после: `4D:C9:E4:90:B9:8B:D2:78:…:C2:76`.
3. Качи `XB-Studio.aab` от Artifacts. Оттук нататък качва workflow-ът.

## Закрит тест (личен акаунт: 12 тестери, 14 дни без прекъсване)
1. Попълнени са всички формуляри от „App content“ по-долу.
2. `closed` слага черновата. В Play Console → Closed testing → Alpha: държава България, тестери — групата xbstudio@googlegroups.com (`testers`), Start rollout.
3. Google преглежда версията; после тестерите отварят връзката, приемат и инсталират. Вътрешният тест не се брои.
4. След 14 дни с поне 12 записани: Dashboard → Apply for production.

## App content (Policy) — отговори
- **Privacy policy:** `https://biocode.website/studio-privacy.html`
- **Ads:** No. **App access:** All functionality is available, но с инструкция: *Open the app, type the code `demo`, tap
  „Отвори“. Enter any name, e-mail and phone, tick the rules box, tap „Продължи“. No password is needed.*
- **Content rating:** Utility / Other; навсякъде No. **Target audience:** 18+. **News / Government / Financial features:** No.
- **Advertising ID:** No.
- **Data deletion:** в приложението „Моят профил → Лични данни и известия → Изтрий данните ми“; адрес
  `https://biocode.website/studio-support.html`.
- **Full-screen intent:** не е будилник или обаждания; напомняне за собствения записан час, само ако клиентът го включи.
- **Exact alarms:** `SCHEDULE_EXACT_ALARM`, разрешава се от клиента; напомняне 10 минути преди часа.

## Data safety
Събира се: да. Шифровано при пренос: да. Може да се поиска изтриване: да. Споделяне с трети страни: не (Cloudflare, Stripe,
Google са обработващи; студиото е получателят, за който клиентът записва часа).

| Тип | Задължително | Цел |
|---|---|---|
| Name, Email, Phone number | да | App functionality, Account management |
| User IDs (ключ на устройството) | да | App functionality |
| Health info, Fitness info | по желание | App functionality, Personalization |
| Purchase history (карти и пакети в студиото) | да | App functionality |
| Device or other IDs (адрес за известия, FCM) | по желание | App functionality; Developer communications, Advertising or marketing (оферти само със съгласие) |

Картата се въвежда в Stripe и не минава през нас.

## Health apps declaration
Категории: **Activity and fitness**, **Sleep management**, **Nutrition and weight management**. Не е медицинско изделие.
Обща обосновка: *XB-Studio books in-person EMS trainings. With the user's consent a summary of the last 48 hours is sent to the
user's own studio before a booked training, so the trainer can adapt that session. Read only; never used for advertising;
the user can stop it and delete it in the app at any time.*

| Permission | Why |
|---|---|
| READ_STEPS | Movement today and yesterday against the 7-day average: shows an unusually active day before the training. |
| READ_ACTIVE_CALORIES_BURNED | Active energy today, shown to the trainer next to the steps. |
| READ_EXERCISE | Workouts in the last 48 hours: the muscles may still be recovering. |
| READ_SLEEP | The last two nights: poor sleep calls for a lighter session. |
| READ_RESTING_HEART_RATE | Compared with the user's own 14-day average as a sign of recovery. |
| READ_HEART_RATE_VARIABILITY | Compared with the user's own 14-day average as a sign of recovery. |
| READ_WEIGHT | The latest weight, for the training profile and the general nutrition guidance. |
| READ_HEALTH_DATA_IN_BACKGROUND | Sent once about 10 minutes before the user's own booked appointment, when the app is usually closed. |
