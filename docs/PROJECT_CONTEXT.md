# Project Context

> Автоматически обновляется workflow `.github/workflows/sync-context.yml` при каждом push в `main`.

## Структура файлов
```text
"AI_INSTRUCTIONS\302\240\342\200\224 \320\272\320\276\320\277\320\270\321\217.md"
"LTEMPLATE_REFERENCE\302\240\342\200\224 \320\272\320\276\320\277\320\270\321\217.md"
.agents/project.conf
.agents/skills/auto-task/SKILL.md
.agents/skills/dispatch/SKILL.md
.agents/skills/start-ticket/SKILL.md
.agents/workflows/auto-task.md
.dockerignore
.github/ISSUE_TEMPLATE/agent-task.md
.github/workflows/sync-context.yml
.gitignore
AGENTS.md
CLAUDE.md
Dockerfile
GEMINI.md
HANDOFF.md
README.md
SPEC.md
cloudbuild.yaml
connected-app-manifest.json
docker-compose.yml
docs/PROJECT_CONTEXT.md
docs/PROJECT_INIT_TEMPLATE.md
docs/TASKS_HISTORY.md
package.json
pnpm-lock.yaml
pnpm-workspace.yaml
prisma/schema.prisma
railway.json
render.yaml
scripts/deploy-cloud-run.sh
scripts/drive-relay.sh
scripts/generate-cert.sh
src/app.ts
src/auth/middleware.ts
src/auth/oauthProvider.ts
src/config/env.ts
src/db/schema.sql
src/domain/anonymizer.ts
src/domain/billSplitter.ts
src/domain/cpaEngine.ts
src/domain/debtOptimizer.ts
src/domain/foodPriceTracker.ts
src/domain/fxConverter.ts
src/domain/paymentCardGenerator.ts
src/domain/receiptParser.ts
src/domain/recommendationEngine.ts
src/domain/types.ts
src/index.ts
src/mcp/server.ts
src/mcp/transportManager.ts
src/storage/r2Adapter.ts
src/storage/redisSync.ts
src/store/ledgerStore.ts
src/ui/billBoardTemplate.ts
src/ui/compiled.css
src/ui/styles.css
src/utils/devTls.ts
tests/anonymizer.test.ts
tests/billIsolation.test.ts
tests/domain.test.ts
tests/enterpriseInfra.test.ts
tests/mcpServer.integration.test.ts
tests/receiptParser.test.ts
tsconfig.json
```

## Последние 15 коммитов
- `700cfd5` 2026-12-16 — chore(init): bootstrap Servel Standard constitution, queue bridge and context sync (Andrey Zavoznenko)
- `1fe6d3f` 2026-11-01 — feat(ui): overhaul mobile-first design for modern iOS and Android HIG standards (Andrey Zavoznenko)
- `fec9809` 2026-10-31 — feat(ui): simplify bill board header and scan dialog per user specifications (Andrey Zavoznenko)
- `3a816c5` 2026-10-31 — feat: implement native WhatsApp bill sharing, interactive Google Sign-In & co-claiming modals (Andrey Zavoznenko)
- `7d52db4` 2026-10-31 — fix(docker): streamline production build and remove brittle CDN traineddata download (Andrey Zavoznenko)
- `71979a6` 2026-10-31 — fix(docker): install ca-certificates and curl for reliable traineddata bundling (Andrey Zavoznenko)
- `fbe5095` 2026-10-31 — feat(isolation): multi-tenant session isolation, oauth 2.1 role segmentation and shareable co-claiming (Andrey Zavoznenko)
- `d393e35` 2026-10-31 — perf: optimize Gemini Vision token consumption with Flash-Lite/2.0 economy tier, image downscaling, prompt compression & deduplication cache (Andrey Zavoznenko)
- `4696d51` 2026-10-31 — feat: implement mobile-first camera receipt scanner with Gemini 3.8 Flash Vision, Hebrew RTL & Russian OCR, PostGIS, Redis & Railway production deploy (Andrey Zavoznenko)

## Актуальный `HANDOFF.md`
# Splittel — Session Handoff State
Compact disk sync between **Antigravity IDE** and **Claude Code**. Keep under 40 lines.

## Completed (`main`)
- Bootstrapped Servel Standard constitution, queue bridge, and context sync (GitHub: `andreizav/Splittel`, Google Drive: `projects/splittel` / `1i-f9zwYO5qKsK5nruLfRqMS17Hrz8t-B`).

## Verification
- Bridges checked (`gh auth status`, Google Drive folder `projects/splittel` + `NEXT_TASK.md` verified), Zero-Seed `.gitignore` active.

## Next Atomic Step
- Run `next`, `/run-task`, or `/auto-task` to execute `T-001` or the first `ready` GitHub Issue.
