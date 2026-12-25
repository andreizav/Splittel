# Splittel — Session Handoff State
Compact disk sync between **Antigravity IDE** and **Claude Code**. Keep under 40 lines.

## Status (2026-12-25)
- **Сайт на сервере:** фото чека → проверка → ссылка → каждый отмечает своё. Preact + esbuild, три языка, тёмная тема, работа без сети для просмотра. Решения владельца: `SPEC.md`.
- **Чеки читает локальная модель владельца** (решение 2026-12-25, вместо Gemini): `src/reader/` на сервере, `home/reader.mjs` на Mac. Модель даёт строки и цифры, уверенные слова Tesseract дают ивритские названия, итог чека уточняет сервис, налог и скидку. Устройство: `README.md`, раздел «Чтение чеков».
- **Android:** `android/` (Trusted Web Activity, `com.andreizav.splittel`, 1.0.0 (1)). Сборка: `scripts/build-android.sh`. Ключ загрузки только в `~/Documents/splittel-play/key/`: сделать копию, в Git не класть. Google подтвердил оба ключа в `assetlinks.json`.
- **Google Play:** приложение `4975755664145548348`; страница на трёх языках, все анкеты, возрастной рейтинг, закрытый тест Alpha (Израиль, список как у Israel LPG Finder), выпуск 1.0.0 (1). Для публичного выпуска Google требует 12 тестировщиков и 14 дней.

## How to release
- Сервер: коммит → `scripts/deploy.sh`. Railway не связан с GitHub, один push ничего не обновляет.
- Программа на Mac: после правки `home/reader.mjs` снова `node home/reader.mjs install`.
- Android: нужен только при смене значка, адреса сайта или ключа.

## Verification
- `pnpm test` 79/79, `pnpm run typecheck`, 8 проверок экранов в Chrome, живой сервер: создание, отметки, живое обновление, MCP, удаление.
- Живой сервер с моделью: иврит, русский и английский, 20 из 20 строк верны, 3–12 с. Без модели на 6 чеках найдено 30 из 31 строки, итог и часть цен читаются не всегда; телефон просит проверить строки. Все чеки тестовые, на настоящих мятых чеках не проверено.
- Эмулятор Android 17: запуск на весь экран, галерея, камера, WhatsApp, ссылка `/b/…` открывается в приложении.

## Known Risks
- Модель читает чеки, только пока Mac не спит, Magnitude запущена и работает `home/reader.mjs`: `node home/reader.mjs status`. На батарее 2026-12-25 чек занимал 74 с вместо 7: Mac держать на зарядке. Дольше 45 с телефон не ждёт.
- Изменение пути фото: сразу менять `src/web/legal.ts`, форму Data safety и `store/*/full_description.txt`.
- `railway.json` перестаёт действовать 2027-01-01. Публикации продолжат работать через `Dockerfile`, но проверку `/health` надо включить в настройках сервиса на сайте Railway (Settings → Deploy → Healthcheck Path = `/health`).
- Библиотека `androidbrowserhelper` падает при запуске, если в манифесте нет `ManageDataLauncherActivity`.
- На Railway остались ненужные переменные `GEMINI_API_KEY`, `R2_*` и `UI_ACTION_SECRET`; в хранилище R2 могли остаться старые тестовые фото чеков.
