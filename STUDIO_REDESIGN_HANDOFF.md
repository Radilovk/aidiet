# Редизайн на клиентския екран на студиото (studio.html) — докладът за предаване

Клон: `claude/studio-sheet-close-1797467709` (PR #1733, не е слят). Обновява се при всяка стъпка.

## Направено
- Сървър (`studio-platform/settings.js`, `index.js`): `banners` (до 3, {id, v, link: '' | 'svc:<id>' | 'offers'}),
  у услугите `about, text, effects, faq[], photos[≤3]`, `social.viber/whatsapp/telegram`;
  `POST admin/image {kind:'banner'|'svc', id, n, dataUrl}` → KV `studio:img:<studio>:<kind>:<id>:<n>`; `GET /api/s/image`.
  Тест: `node scripts/test-studio-platform.mjs` (45 проверки, минаваше).
- Клиент (`studio.html`): горе име + икони (`#s-links`), ред „Следващ час“ (`#next-btn`), банери (`#bnr`),
  „Изберете услуга и запазете час“ (`#svc-main` → списък: докосване избира, (i) отваря страницата; `openService`),
  „Информация“ (`openInfo`, бутон `#sf-info`), долна лента `#tbar` Часове · План · Анализ · Профил (`openTab`).
- UI тестовете са пренаписани за новата навигация; app/cards/activity минават.

## Остава
1. Админ: банери, полета на услугите (about, text, effects, FAQ, снимки), месинджъри.
2. `npm run test:studio`, `npm run test:studio-ui`, `npm run test:worker` след последните промени.
3. Снимки 390 px светло/тъмно на новия екран, страница на услуга, „Информация“, лентата.
4. Сливане само след одобрение от собственика.
