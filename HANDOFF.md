# Splittel — Session Handoff State
Compact disk sync between **Antigravity IDE** and **Claude Code**. Keep under 40 lines.

## Status (2026-12-26)
- **Сайт на сервере:** фото чека → проверка → ссылка → каждый отмечает своё. Preact + esbuild, 3 языка, тёмная тема. Короткая строка «Фото читает AI-модель. Конфиденциальность» вынесена мелким шрифтом в низ главного экрана. Режим гостя по ссылке скрывает кнопки отправки/QR/«Отправить итог» и переключения чужих имён (`web/src/billRole.ts`). Решения владельца: `SPEC.md`.
- **Чеки читает Gemini Flash-Lite** с потолком 50/сутки, 500/месяц, 15/адрес (`src/reader/budget.ts`, таблица `gemini_usage`); сверх него — Tesseract. Извлекаются также дата, время, город и адрес заведения.
- **Публичная база цен:** `src/store/priceCatalog.ts` (`public_receipts`, `public_receipt_items`) сохраняет обезличенные публичные данные чеков (заведение, город/адрес, дата/время, блюда, количество, цены, валюта, итоги) без имён, телефонов, карт и связи с приватными счетами (`source_ref_hash` сбрасывается при удалении счёта и при его истечении через 90 дней). Готово к выборке цен по ресторанам (`queryPrices`).
- **Реклама:** на первых этапах без рекламы и рекламных SDK; планируется позже (`SPEC.md`, `src/web/legal.ts`). Перед включением рекламы обновить `legal.ts` и анкеты Google Play (Ads, Data safety).
- **Android / Google Play:** `com.andreizav.splittel` (TWA, приложение `4975755664145548348`), закрытый тест Alpha (Израиль, 1.0.0 (1)). 2026-12-26 отправлен на проверку (16 изменений, до 7 дней), после одобрения выходит сам (управляемая публикация выключена). Ключ загрузки только в `~/Documents/splittel-play/key/`.

## How to release
- Сервер: коммит → `scripts/deploy.sh` (Railway не связан с GitHub).
- Android: пересобирать только при смене значка, адреса сайта или ключа (`scripts/build-android.sh`).

## Verification
- `pnpm run typecheck`, `pnpm test`, `pnpm build`; `PriceCatalog` проверен на реальном PostgreSQL.
- Пересняты все 9 стартовых скриншотов `store/*/{phone,tablet-7,tablet-10}/1-start.png` с новым нижним футером.

## Known Risks
- **Google AI Studio Spend:** месячный лимит расходов для проекта `Splittel` (`Tier 1`) установлен и проверен: **`₪10.00 / мес`** (текущий расход `₪0.06`).
- **Google Play Data safety:** проверено 2026-12-25, всё совпадает 100% (`Name`, `Photos`, `Other user-generated content` — Collected, Optional, Ephemeral=No, App functionality; Shared=None; encrypted in transit=Yes; deletion URL=`/privacy`).
- Google хранит запросы к Gemini до 55 дней (платный тариф). Изменение пути фото, рекламы или хранения данных сразу отражать в `src/web/legal.ts`, `store/*/full_description.txt` и Data safety в Play Console.
- Для рабочей версии в Play нужны 12 тестеров в течение 14 дней подряд.
- База цен: названия, введённые руками, фильтруются только по узнаваемым именам и телефонам; брошенные и повторные сканы тоже сохраняются (`verified_by_user=false`): учесть перед показом цен. Проверять продакшен чеком с нулевыми ценами, такие строки не сохраняются.
- `railway.json` перестаёт действовать 2027-01-01; Healthcheck Path `/health` уже задан в настройках сервиса Railway (2026-12-26), выкладка с ним прошла.
- На Railway остались старые переменные `R2_*` и `UI_ACTION_SECRET`.
