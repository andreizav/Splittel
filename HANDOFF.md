# Splittel — Session Handoff State
Compact disk sync between **Antigravity IDE** and **Claude Code**. Keep under 40 lines.

## Status (2026-12-25)
- **Сайт на сервере:** фото чека → проверка → ссылка → каждый отмечает своё. Preact + esbuild, три языка, тёмная тема, работа без сети для просмотра. Решения владельца: `SPEC.md`.
- **Чеки читает Gemini Flash-Lite** с потолком 50 в сутки / 500 в месяц / 15 с адреса (`src/reader/budget.ts`, таблица `gemini_usage`); сверх него чек читает сам сервер. Локальную модель владелец отклонил 2026-12-25 из-за скорости.
- **Android:** `android/` (Trusted Web Activity, `com.andreizav.splittel`, 1.0.0 (1)). Сборка: `scripts/build-android.sh`. Ключ загрузки только в `~/Documents/splittel-play/key/`: сделать копию, в Git не класть. Google подтвердил оба ключа в `assetlinks.json`.
- **Google Play:** приложение `4975755664145548348`; страница на трёх языках, все анкеты, возрастной рейтинг, закрытый тест Alpha (Израиль, список как у Israel LPG Finder), выпуск 1.0.0 (1). Для публичного выпуска Google требует 12 тестировщиков и 14 дней. На проверку не отправлено.

## How to release
- Сервер: коммит → `scripts/deploy.sh`. Railway не связан с GitHub, один push ничего не обновляет.
- Android: нужен только при смене значка, адреса сайта или ключа.

## Verification
- `pnpm test` 74/74, `pnpm run typecheck`; лимит проверен на настоящем PostgreSQL при 40 одновременных запросах.
- Без ИИ на 6 тестовых чеках найдено 30 из 31 строки, итог и часть цен читаются не всегда. На настоящих мятых чеках не проверено.
- Эмулятор Android 17: запуск на весь экран, галерея, камера, WhatsApp, ссылка `/b/…` открывается в приложении.

## Known Risks
- Ключ Gemini на платном тарифе (Tier 1), в AI Studio нет месячного лимита расходов: владельцу поставить его на странице Spend.
- Google хранит запросы к Gemini до 55 дней (платный тариф). При переходе на бесплатный ключ Google использует фото для обучения: тогда менять политику, форму Data safety и описания.
- Изменение пути фото: сразу менять `src/web/legal.ts`, форму Data safety и `store/*/full_description.txt`.
- `railway.json` перестаёт действовать 2027-01-01. Публикации продолжат работать через `Dockerfile`, но проверку `/health` надо включить в настройках сервиса на сайте Railway (Settings → Deploy → Healthcheck Path = `/health`).
- Библиотека `androidbrowserhelper` падает при запуске, если в манифесте нет `ManageDataLauncherActivity`.
- На Railway остались ненужные переменные `R2_*` и `UI_ACTION_SECRET`; в хранилище R2 могли остаться старые тестовые фото чеков.
