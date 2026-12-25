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
| `src/store/billBook.ts` | хранение счетов: строка блокируется на время правки, счёт удаляется через 90 дней |
| `src/web/` | страницы, API, политика конфиденциальности |
| `src/reader/` | чтение чека: подготовка фото, очередь для модели, сборка строк из её ответа |
| `home/reader.mjs` | программа на Mac владельца, которая читает чеки его локальной моделью |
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

Чек читает модель на Mac (`Qwen4-35B` в приложении Magnitude), в облачный ИИ фото не уходит. Дома ничего не открыто в интернет: программа `home/reader.mjs` сама спрашивает у сервера, есть ли фото, и подписывает каждый запрос своим ключом.

1. Сервер вырезает чек из фото; на ивритских чеках Tesseract читает строки и отмечает, в каких словах уверен.
2. Модель читает позиции, количество и суммы (в цифрах она не ошибается, а ивритские буквы путает), ивритские названия берутся из уверенных строк.
3. Сервис, налог и скидка сверяются с напечатанным итогом.

Если Mac спит или модель выключена, сервер читает чек сам: это слабее, и телефон просит проверить каждую строку.

```bash
node home/reader.mjs install     # запустить сейчас и при каждом входе в систему
node home/reader.mjs status      # работает ли программа, модель и связь с сервером
node home/reader.mjs uninstall   # выключить и удалить
```

Ключ лежит в `~/Library/Application Support/Splittel Reader/key.pem`. Новый ключ: удалить файл, `node home/reader.mjs key`, вставить ответ в `src/config/env.ts` и выпустить сервер.

## Разработка

```bash
pnpm install
pnpm dev         # https://localhost:3443
pnpm typecheck
pnpm test
pnpm build
```

Настройки перечислены в [`.env.example`](.env.example). На сервере нужны `DATABASE_URL` и `JWT_SECRET`.

Иконки рисует `node scripts/make-icons.mjs`.

## Выпуск

- **Сайт:** закоммитить изменения и запустить `scripts/deploy.sh`. Railway не связан с GitHub, один push на сервере ничего не меняет.
- **Android:** приложение показывает сайт, поэтому новый файл нужен только при смене значка, адреса или ключей: поднять `versionCode` и `versionName` в `android/app/build.gradle`, запустить `scripts/build-android.sh`, загрузить `~/Documents/splittel-play/splittel-<версия>.aab` в Play Console. Ключ загрузки хранится там же, в Git его нет.
