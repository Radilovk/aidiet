# iPhone: Apple Health през „Бързи команди“ (временно, до одобрението на билда с Apple Health)

Страницата в приложението няма достъп до Apple Health. Приложението на Apple „Бързи команди“ има. Командата се прави
**веднъж** от собственика на iPhone, споделя се с iCloud връзка, а връзката се слага в `studio.html` → `SC_LINK`.
Клиентът натиска „Свържи Apple Health“ → бутона на Apple „Добави командата“ → при първото пускане „Разреши“ за Health.
После приложението само пуска командата: при отваряне до 3 часа преди час (най-много веднъж на 90 минути) и от
известието 10 минути преди часа („Пристигнах“). Командата праща данните и отваря приложението отново.

## Командата „XB-Studio Health“ (името трябва да е точно това)

Вход: текст (приложението подава JSON: `u` адрес, `s` студио, `p` телефон, `t` ключ, `c` пристигнал).

1. **Get Dictionary from** Shortcut Input → `In`.
2. **Find Health Samples** — Type: Steps, Start Date: is today → **Calculate Statistics** Sum → `Steps`.
3. **Find Health Samples** — Type: Active Energy, Start Date: is today → Sum → `Kcal`.
4. **Find Health Samples** — Type: Sleep Analysis, Value: Asleep (всички фази), Start Date: is in the last 18 hours →
   **Get Details** Duration → **Calculate Statistics** Sum (минути) → **Calculate** ÷ 60 → `Sleep` (часове).
5. **Find Health Samples** — Type: Resting Heart Rate, Sort by Start Date, Latest first, Limit 1 → `Rhr`.
6. **Find Health Samples** — Type: Heart Rate Variability, Latest first, Limit 1 → `Hrv`.
7. **Find Health Samples** — Type: Weight, Latest first, Limit 1 → `Weight` (kg).
8. **Dictionary** `Data`: steps=`Steps`, kcal=`Kcal`, sleep=`Sleep`, rhr=`Rhr`, hrv=`Hrv`, weight=`Weight` (Number).
9. **Get Contents of URL** — URL: `In`.u; Method: POST; Request Body: JSON:
   studio=`In`.s, phone=`In`.p, token=`In`.t, os=`ios`, checkin=`In`.c, data=`Data`.
10. **Open App** — XB-Studio.

Сървърът (`/api/s/activity`) приема числата и като текст и пази само познатите полета в техните граници.
Липсващо поле (няма часовник → няма пулс) просто не се показва.

Проверка: пусни командата веднъж от приложението; треньорът вижда реда под часа в админа.
