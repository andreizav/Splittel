# Splittel — Session Handoff State
Compact disk sync between **Antigravity IDE** and **Claude Code**. Keep under 40 lines.

## Status (2026-12-25)
- **Новая версия на сервере:** фото чека → проверка → ссылка → каждый отмечает своё. Preact + esbuild, три языка, тёмная тема, работа без сети для просмотра. Описание и решения владельца: `SPEC.md`.
- **Android:** `android/` (Trusted Web Activity, `com.andreizav.splittel`, 1.0.0 (1)). Сборка: `scripts/build-android.sh`. Ключ загрузки только в `~/Documents/splittel-play/key/`: сделать копию, в Git не класть.
- **Google Play:** приложение `4975755664145548348`; страница на трёх языках, анкеты, закрытый тест Alpha (Израиль, список как у Israel LPG Finder) с выпуском 1.0.0 (1) лежат в «Обзоре публикации». Осталось: возрастной рейтинг (условия IARC принимает владелец), затем «Отправить на проверку» с его согласия. Для публичного выпуска Google требует 12 тестировщиков и 14 дней.

## How to release
- Сервер: коммит → `scripts/deploy.sh`. Railway не связан с GitHub, один push ничего не обновляет.
- Android: нужен только при смене значка, адреса сайта или ключа.

## Verification
- `pnpm test` 67/67, `pnpm run typecheck`; живой сервер: создание, 15 одновременных отметок, живое обновление, MCP, удаление. Чеки на иврите и русском Gemini прочитал без ошибок (около 3 с).
- Эмулятор Android 17: запуск на весь экран, галерея, камера, WhatsApp, ссылка `/b/…` открывается в приложении.

## Known Risks
- `railway.json` перестаёт действовать 2027-01-01. Публикации продолжат работать через `Dockerfile`, но проверку `/health` надо включить в настройках сервиса на сайте Railway (Settings → Deploy → Healthcheck Path = `/health`).
- Библиотека `androidbrowserhelper` падает при запуске, если в манифесте нет `ManageDataLauncherActivity`.
- Google хранит запросы к Gemini до 55 дней (платный тариф): это сказано в политике и в форме Data safety, менять только вместе.
- На Railway остались ненужные переменные `R2_*` и `UI_ACTION_SECRET`; в хранилище R2 могли остаться старые тестовые фото чеков.
