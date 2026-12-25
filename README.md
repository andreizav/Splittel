# Splittel

**Разделить счёт за минуту:** сфотографировать чек, отправить друзьям ссылку в WhatsApp, каждый отмечает, что заказывал, и видит свою сумму. Без регистрации. Русский, иврит (справа налево), английский.

- Сайт и приложение: https://splittel-production.up.railway.app
- Android: `com.andreizav.splittel` (Google Play, папка [`android/`](android/), материалы магазина в [`store/`](store/README.md))
- Инструменты для Gemini и других чатов: `https://splittel-production.up.railway.app/mcp`

## Как устроено

Один сервер (Node 24, Express 5, PostgreSQL, Redis) и одна страница (Preact, около 25 КБ), которая работает как сайт, приложение Android и виджет в чате.

| Папка | Что внутри |
| --- | --- |
| `src/core/` | модель общего счёта и расчёт долей в копейках; один и тот же код на сервере и на телефоне |
| `src/store/billBook.ts` | хранение приватных счетов: строка блокируется на время правки, счёт удаляется через 90 дней |
| `src/store/priceCatalog.ts` | публичная обезличенная база цен по ресторанам (`public_receipts`, `public_receipt_items`) без личных данных |
| `src/web/` | страницы, API, политика конфиденциальности |
| `src/reader/` | чтение чека: подготовка фото, Gemini, лимит запросов, запасное чтение без ИИ |
| `src/domain/` | распознавание букв (Tesseract), расчёты для чатов |
| `src/mcp/`, `src/auth/` | инструменты MCP и привязка аккаунта для них |
| `web/src/` | экраны: `Home`, `Review`, `BillView`; тексты на трёх языках в `texts.ts` |

### API общего счёта

| Запрос | Что делает |
| --- | --- |
| `POST /api/receipts/scan` | фото → строки чека; фото не сохраняется, не больше 5 в минуту с адреса |
| `POST /api/bills` | новый счёт → `{ bill, key, url }` |
| `GET /api/bills/:id`, `/events`, `/qr.svg` | счёт, изменения вживую (SSE), QR-код ссылки |
| `POST /api/bills/:id/ops` | `join`, `rename`, `leave`, `claim` может любой со ссылкой; `edit` только с ключом автора в `X-Bill-Key` |
| `DELETE /api/bills/:id` | удалить у всех, нужен ключ автора |

### Инструменты MCP

`parse_and_split_bill` (создаёт такой же общий счёт и показывает виджет `ui://splittel/bill-board`), `calculate_group_balance`, `generate_payment_card`, `get_food_price_index`; `settle_up_action` требует привязки аккаунта (OAuth 2.1, PKCE). Splittel не переводит деньги и не придумывает ссылки на оплату.

### Чтение чеков

Чек читает Gemini Flash-Lite. Перед каждым запросом сервер записывает его в счётчик в базе (`src/reader/budget.ts`): не больше 50 в сутки, 500 в месяц и 15 в сутки с одного адреса (сутки по UTC). Лимит исчерпан, Gemini не ответил или счётчик недоступен: запрос не уходит, чек читает сам сервер (Tesseract), это слабее, и телефон просит проверить каждую строку. Лимиты меняются переменными `GEMINI_MAX_PER_DAY`, `GEMINI_MAX_PER_MONTH`, `GEMINI_MAX_PER_ADDRESS`; `0` выключает Gemini.

## Разработка

```bash
pnpm install
pnpm dev         # https://localhost:3443
pnpm typecheck
pnpm test
pnpm build
```

Настройки перечислены в [`.env.example`](.env.example). На сервере нужны `DATABASE_URL`, `GEMINI_API_KEY` и `JWT_SECRET`.

Иконки рисует `node scripts/make-icons.mjs`.

## Выпуск

- **Сайт:** закоммитить изменения и запустить `scripts/deploy.sh`. Railway не связан с GitHub, один push на сервере ничего не меняет.
- **Android:** приложение показывает сайт, поэтому новый файл нужен только при смене значка, адреса или ключей: поднять `versionCode` и `versionName` в `android/app/build.gradle`, запустить `scripts/build-android.sh`, загрузить `~/Documents/splittel-play/splittel-<версия>.aab` в Play Console. Ключ загрузки хранится там же, в Git его нет.
