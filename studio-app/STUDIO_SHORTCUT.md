# iPhone: изпращане при затворено приложение през „Бързи команди“ (временно, до 1.4)

От 1.4 приложението само чете Apple Health на заден план преди часа (`ios-extra/XbArrive.swift`) и тази команда не
трябва. Докато 1.4 е в ревю, клиентите с 1.3 могат да изпращат деня и без да отварят приложението чрез приложението на
Apple „Бързи команди“. Apple не го проверява и затова не иска ревю.

**Какво прави собственикът веднъж:** прави командата на своя iPhone (около 10 минути), натиска „Сподели“ →
„Копирай връзката в iCloud“ и праща връзката. Тя се слага в `studio.html` → `SC_LINK`. Докато е празна, бутонът не се показва.

**Какво прави клиентът (iPhone 1.3, свързано Apple Health):** Профил → „Лични данни и известия“ → „Активност за треньора“
→ „Изпращай и без да отваряте приложението“.
1. Отваря се бутонът на Apple „Добави командата“.
2. При първото пускане Apple пита за Health → „Разреши“. Командата си запазва адреса и ключа на клиента и изпраща деня веднъж.
3. Последната стъпка е в „Бързи команди“: Автоматизация → + → Пристигане → студиото → Веднага → XB-Studio Health.
   Само човекът може да направи автоматизация — Apple не позволява на приложение или връзка да я създаде.

От 1.4 бутонът изчезва сам: приложението вижда, че може да чете на заден план, и командата вече не е нужна.

## Командата „XB-Studio Health“ (името трябва да е точно това)

Вход: текст. Приложението подава JSON: `u` адрес, `s` студио, `p` телефон, `t` ключ, а при „Пристигнах“ и `c`.

1. **If** Shortcut Input **has any value**:
   - **Save File** — Shortcut Input → Shortcuts / `xb-studio.json`, **Ask Where to Save: Off**, **Overwrite If File Exists: On**.
   - **Set Variable** `Auto` = `false`.
   **Otherwise**: **Set Variable** `Auto` = `true`.
   **End If**
2. **Get File** — Shortcuts / `xb-studio.json`, Error If Not Found: Off → **Get Dictionary from** File → `In`.
   (Няма файл → командата спира: клиентът още не я е пуснал от приложението.)
3. **Find Health Samples** — Type: Steps, Start Date: is today → **Calculate Statistics** Sum → `Steps`.
4. **Find Health Samples** — Type: Active Energy, Start Date: is today → Sum → `Kcal`.
5. **Find Health Samples** — Type: Sleep Analysis, Value: Asleep (всички фази), Start Date: is in the last 18 hours →
   **Get Details** Duration → **Calculate Statistics** Sum (минути) → **Calculate** ÷ 60 → `Sleep` (часове).
6. **Find Health Samples** — Type: Resting Heart Rate, Sort by Start Date, Latest first, Limit 1 → `Rhr`.
7. **Find Health Samples** — Type: Heart Rate Variability, Latest first, Limit 1 → `Hrv`.
8. **Find Health Samples** — Type: Weight, Latest first, Limit 1 → `Weight` (kg).
9. **Dictionary** `Data`: steps=`Steps`, kcal=`Kcal`, sleep=`Sleep`, rhr=`Rhr`, hrv=`Hrv`, weight=`Weight` (Number).
10. **Get Contents of URL** — URL: `In`.u; Method: POST; Request Body: JSON:
    studio=`In`.s, phone=`In`.p, token=`In`.t, os=`ios`, checkin=`In`.c, auto=`Auto`, data=`Data`.

Без „Open App“ накрая: автоматизацията работи тихо, без да отваря приложението.

**Сървърът** (`/api/s/activity`) приема числата и като текст и пази само познатите полета в техните граници. Изпращане
с `auto` се пази само от 3 часа преди записан час до 15 минути след началото му (както казва съгласието). След „Спри и
изтрий“ изпращанията с `auto` се отхвърлят, докато приложението само не изпрати отново.

Проверка: пусни командата веднъж от приложението; треньорът вижда реда под часа в админа.
