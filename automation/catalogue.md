# Automation catalogue

Generated 2026-12-13T20:58:06.479Z by https://github.com/krizaka/.github/actions/runs/49162815677 from the files of 18 active repositories at their default branch (ADR-026). Machine-readable: [catalogue.json](catalogue.json), schema `krizaka.automation/1`; fields explained in docs/standards/automation-catalogue.md.

**1813 units.**

## By kind

| Kind | Units |
| :-- | :-- |
| CI check | 481 |
| agent hook | 35 |
| cron | 72 |
| deploy | 81 |
| dev tool | 276 |
| generator | 90 |
| git hook | 20 |
| library | 741 |
| one-off | 17 |

## By type

| Type | Units |
| :-- | :-- |
| action | 22 |
| agent-hook | 28 |
| cron | 22 |
| entrypoint | 9 |
| hook-config | 5 |
| launchagent | 2 |
| npm-script | 163 |
| script | 1285 |
| template | 8 |
| workflow | 269 |

## By repository

| Repository | Units | Nothing calls it | No test | Regex over 80 characters | Over 400 lines | No header | Copied |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| krizaka-agents | 647 | 99 | 5 | 17 | 91 | 7 | 0 |
| krizaka-ui | 144 | 39 | 12 | 6 | 3 | 4 | 2 |
| sovkora | 161 | 31 | 10 | 12 | 5 | 2 | 1 |
| .github | 232 | 16 | 3 | 11 | 5 | 4 | 0 |
| folioviv | 102 | 24 | 4 | 2 | 2 | 3 | 2 |
| verikora | 117 | 24 | 3 | 0 | 1 | 2 | 3 |
| krizaka-com | 94 | 16 | 1 | 2 | 2 | 1 | 2 |
| krizaka-blog | 68 | 10 | 3 | 1 | 3 | 0 | 2 |
| krizaka-ts | 61 | 5 | 3 | 1 | 1 | 1 | 4 |
| krizaka-infra | 38 | 6 | 4 | 2 | 1 | 0 | 0 |
| kridoc | 29 | 9 | 0 | 0 | 0 | 2 | 1 |
| krizaka-java | 32 | 3 | 2 | 2 | 0 | 1 | 1 |
| krizaka-social | 16 | 4 | 2 | 0 | 0 | 1 | 0 |
| krizaka-agents-site | 16 | 2 | 1 | 1 | 0 | 0 | 1 |
| krizaka-coming-soon | 15 | 1 | 2 | 0 | 0 | 1 | 1 |
| krizaka-lab | 19 | 0 | 2 | 0 | 0 | 3 | 0 |
| krizaka-ui-builder | 12 | 2 | 0 | 0 | 0 | 2 | 0 |
| krizaka-rust | 10 | 0 | 0 | 0 | 0 | 1 | 0 |

## Flags

### Nothing calls it (291)

- `.github` `.github/workflows/cla.yml` (CI check, 58 lines)
- `.github` `.github/workflows/journey-line.yml` (CI check, 40 lines)
- `.github` `.github/workflows/post-deploy-journeys.yml` (deploy, 204 lines)
- `.github` `.github/workflows/tauri-macos-release.yml` (deploy, 193 lines)
- `.github` `actions/setup/install.sh` (dev tool, 34 lines)
- `.github` `actions/sonar-ratchet/action.yml` (CI check, 36 lines)
- `.github` `package.json#precheck` (CI check, 1 lines)
- `.github` `scripts/check-ui-drift.mjs` (CI check, 99 lines)
- `.github` `scripts/code-names/lib.mjs` (dev tool, 179 lines)
- `.github` `scripts/conformance-fanout.mjs` (generator, 180 lines)
- `.github` `scripts/dev-preview-probe.mjs` (CI check, 111 lines)
- `.github` `scripts/devx-local.mjs` (dev tool, 37 lines)
- `.github` `scripts/gen-release-consumers.mjs` (deploy, 24 lines)
- `.github` `scripts/org-secrets-apply.mjs` (dev tool, 82 lines)
- `.github` `scripts/scorecard-report.mjs` (dev tool, 51 lines)
- `.github` `tools/code-health/package.json#measure` (CI check, 1 lines)
- `folioviv` `apps/desktop/package.json#tauri` (dev tool, 1 lines)
- `folioviv` `apps/web/package.json#qa-accounts` (dev tool, 1 lines)
- `folioviv` `apps/web/scripts/default-media/build.mjs` (generator, 89 lines)
- `folioviv` `apps/web/scripts/enrich-saint-henri.mjs` (one-off, 27 lines)
- `folioviv` `apps/web/scripts/explore-plan.mjs` (dev tool, 129 lines)
- `folioviv` `apps/web/scripts/qa-reset-walker.mjs` (dev tool, 35 lines)
- `folioviv` `apps/web/scripts/seed-staff-day.mjs` (dev tool, 87 lines)
- `folioviv` `package.json#db:rebuild` (dev tool, 1 lines)
- `folioviv` `package.json#payments:setup` (dev tool, 1 lines)
- `folioviv` `package.json#request-files:move` (dev tool, 1 lines)
- `folioviv` `package.json#seo:check` (CI check, 1 lines)
- `folioviv` `package.json#sg:fix` (dev tool, 1 lines)
- `folioviv` `package.json#sg:ratchet:update` (CI check, 1 lines)
- `folioviv` `package.json#shots:docs` (dev tool, 1 lines)
- `folioviv` `package.json#shots:storefront` (dev tool, 1 lines)
- `folioviv` `packages/db/package.json#db:drift` (CI check, 1 lines)
- `folioviv` `packages/db/package.json#db:generate` (dev tool, 1 lines)
- `folioviv` `packages/db/package.json#db:rebuild` (dev tool, 1 lines)
- `folioviv` `packages/db/package.json#seed` (dev tool, 1 lines)
- `folioviv` `packages/db/package.json#seed:demos` (dev tool, 1 lines)
- `folioviv` `scripts/record-hero.mjs` (dev tool, 223 lines)
- `folioviv` `scripts/record-journey.mjs` (dev tool, 305 lines)
- `folioviv` `scripts/record-krizaka-first-client.mjs` (dev tool, 307 lines)
- `folioviv` `scripts/setup-krizaka-shop.mjs` (dev tool, 161 lines)
- … and 251 more in catalogue.json

### No test (57)

- `.github` `scripts/actions-audit.sh` (CI check, 26 lines)
- `.github` `scripts/gen-release-consumers.mjs` (deploy, 24 lines)
- `.github` `scripts/hooks/zizmor-workflows.sh` (git hook, 11 lines)
- `folioviv` `apps/web/scripts/default-media/build.mjs` (generator, 89 lines)
- `folioviv` `apps/web/scripts/showcase-web.mjs` (CI check, 145 lines)
- `folioviv` `scripts/check-founder-name.mjs` (CI check, 23 lines)
- `folioviv` `scripts/check-maps.mjs` (CI check, 48 lines)
- `krizaka-agents-site` `site/scripts/extract-pages.mjs` (deploy, 52 lines)
- `krizaka-agents` `scripts/heavy-lock-rounds.sh` (CI check, 13 lines)
- `krizaka-agents` `tools/codegraph-index.sh` (cron, 16 lines)
- `krizaka-agents` `tools/db-drift-cron.sh` (cron, 6 lines)
- `krizaka-agents` `tools/krizaka_agents/console/web/app/scripts/generate-types.mjs` (generator, 21 lines)
- `krizaka-agents` `tools/own_tools/precheck_sg.py` (CI check, 41 lines)
- `krizaka-blog` `scripts/gen-architecture-cover.mjs` (generator, 148 lines)
- `krizaka-blog` `scripts/gen-issue-curve.mjs` (generator, 91 lines)
- `krizaka-blog` `scripts/newsletter-probe.mjs` (CI check, 21 lines)
- `krizaka-com` `scripts/check-page-templates.mjs` (CI check, 22 lines)
- `krizaka-coming-soon` `scripts/build-all.mjs` (generator, 24 lines)
- `krizaka-coming-soon` `scripts/ci-after-build.sh` (CI check, 18 lines)
- `krizaka-infra` `scripts/coverage-python.sh` (CI check, 9 lines)
- `krizaka-infra` `scripts/dev-stack.sh` (CI check, 144 lines)
- `krizaka-infra` `scripts/dns-plan.sh` (CI check, 61 lines)
- `krizaka-infra` `scripts/env-values-from-live.py` (CI check, 31 lines)
- `krizaka-java` `site/scripts/build-info.d.mts` (generator, 1 lines)
- `krizaka-java` `site/scripts/check-hero.mjs` (CI check, 51 lines)
- `krizaka-lab` `scripts/check-demos.mjs` (CI check, 111 lines)
- `krizaka-lab` `scripts/check-maps.mjs` (CI check, 58 lines)
- `krizaka-social` `scripts/lint.mjs` (CI check, 8 lines)
- `krizaka-social` `scripts/upload-films.mjs` (CI check, 9 lines)
- `krizaka-ts` `.githooks/pre-push` (git hook, 26 lines)
- `krizaka-ts` `packages/org/scripts/emit.mjs` (generator, 14 lines)
- `krizaka-ts` `site/scripts/gen-packages.mjs` (generator, 114 lines)
- `krizaka-ui` `apps/site/scripts/crawl-check.mjs` (CI check, 144 lines)
- `krizaka-ui` `apps/site/scripts/motion-check.mjs` (CI check, 57 lines)
- `krizaka-ui` `apps/site/scripts/scan-ui-usage.mjs` (CI check, 134 lines)
- `krizaka-ui` `apps/storybook/scripts/test-linux.mjs` (CI check, 35 lines)
- `krizaka-ui` `apps/storybook/scripts/test.mjs` (CI check, 43 lines)
- `krizaka-ui` `packages/charts/scripts/build-registry.mjs` (generator, 70 lines)
- `krizaka-ui` `packages/charts/scripts/dist-check.mjs` (CI check, 50 lines)
- `krizaka-ui` `packages/email/scripts/gen-themes.mjs` (generator, 64 lines)
- … and 17 more in catalogue.json

### Regex over 80 characters (57)

- `krizaka-agents` `tools/krizaka_agents/console/web/static/app/console.js` (dev tool, 49 lines, longest regex 347)
- `krizaka-agents-site` `site/scripts/publication-rules.mjs` (library, 108 lines, longest regex 277)
- `krizaka-ui` `apps/site/scripts/scan-ui-usage.mjs` (CI check, 134 lines, longest regex 214)
- `sovkora` `scripts/lib/krizaka-versions.mjs` (library, 150 lines, longest regex 181)
- `folioviv` `scripts/check-hydration.mjs` (CI check, 365 lines, longest regex 180)
- `krizaka-agents` `tools/krizaka_agents/console/privacy.py` (dev tool, 62 lines, longest regex 163)
- `sovkora` `scripts/generate-docs.mjs` (generator, 2797 lines, longest regex 159)
- `krizaka-agents` `tools/ops/rotations.py` (library, 222 lines, longest regex 156)
- `krizaka-agents` `scripts/validate-skills.mjs` (dev tool, 300 lines, longest regex 150)
- `sovkora` `scripts/ci-plan.mjs` (CI check, 60 lines, longest regex 144)
- `krizaka-agents` `scripts/check-skip-ratchet.mjs` (CI check, 67 lines, longest regex 130)
- `folioviv` `scripts/lib/public-surface.mjs` (library, 17 lines, longest regex 128)
- `krizaka-agents` `tools/kz.py` (library, 1301 lines, longest regex 115)
- `sovkora` `scripts/lib/java-layout.mjs` (library, 76 lines, longest regex 115)
- `.github` `scripts/check-app-links.mjs` (library, 292 lines, longest regex 114)
- `sovkora` `apps/web/scripts/check-app-links.mjs` (CI check, 322 lines, longest regex 114)
- `.github` `scripts/conformance-checks.mjs` (library, 561 lines, longest regex 113)
- `sovkora` `scripts/check-code-names.mjs` (CI check, 164 lines, longest regex 112)
- `krizaka-agents` `tools/ownership.py` (library, 946 lines, longest regex 111)
- `.github` `scripts/audit-guards.mjs` (CI check, 259 lines, longest regex 107)
- `krizaka-com` `scripts/gen-registry-versions.mjs` (generator, 175 lines, longest regex 107)
- `krizaka-ui` `apps/site/scripts/builder-check.mjs` (generator, 260 lines, longest regex 106)
- `.github` `scripts/repository-names.mjs` (CI check, 67 lines, longest regex 105)
- `krizaka-agents` `tools/done_when.py` (library, 576 lines, longest regex 104)
- `krizaka-blog` `scripts/capture-cockpit.mjs` (dev tool, 621 lines, longest regex 104)
- `krizaka-infra` `scripts/check-commercial-dns.sh` (library, 66 lines, longest regex 101)
- `krizaka-ui` `packages/charts/scripts/dist-check.mjs` (CI check, 50 lines, longest regex 100)
- `sovkora` `scripts/lib/bakeoff/verify.mjs` (library, 136 lines, longest regex 100)
- `.github` `scripts/scheduled-probe.mjs` (library, 60 lines, longest regex 98)
- `krizaka-agents` `scripts/check-no-private.mjs` (CI check, 107 lines, longest regex 97)
- `sovkora` `scripts/lib/doc-patterns.mjs` (library, 91 lines, longest regex 95)
- `krizaka-agents` `tools/team_brief_checks.py` (library, 442 lines, longest regex 94)
- `krizaka-agents` `tools/train_auth_alerts.py` (library, 80 lines, longest regex 94)
- `krizaka-com` `scripts/pr-assets.mjs` (library, 300 lines, longest regex 94)
- `krizaka-ui` `tools/export-defaults.mjs` (generator, 142 lines, longest regex 94)
- `krizaka-agents` `tools/push_refusal.py` (library, 72 lines, longest regex 92)
- `krizaka-java` `site/scripts/gen-building-blocks.mjs` (generator, 169 lines, longest regex 91)
- `krizaka-ts` `scripts/check-aws-sdk.mjs` (CI check, 58 lines, longest regex 91)
- `sovkora` `scripts/architecture-target.mjs` (CI check, 153 lines, longest regex 88)
- `.github` `scripts/pin-supply-chain.mjs` (CI check, 209 lines, longest regex 87)
- … and 17 more in catalogue.json

### Over 400 lines (114)

- `.github` `actions/detect/detect.mjs` (CI check, 483 lines)
- `.github` `scripts/conformance-checks.mjs` (library, 561 lines)
- `.github` `scripts/family-drift.mjs` (CI check, 453 lines)
- `.github` `scripts/product-readme.mjs` (CI check, 442 lines)
- `.github` `scripts/profile-readme.mjs` (CI check, 544 lines)
- `folioviv` `apps/web/scripts/seed-cast.mjs` (dev tool, 408 lines)
- `folioviv` `scripts/shots-storefront.mjs` (dev tool, 413 lines)
- `krizaka-agents` `scripts/run-tests.py` (library, 403 lines)
- `krizaka-agents` `tools/agents_registry.py` (library, 555 lines)
- `krizaka-agents` `tools/agy_guard.py` (git hook, 610 lines)
- `krizaka-agents` `tools/alerts_db.py` (library, 619 lines)
- `krizaka-agents` `tools/board-cache.py` (library, 548 lines)
- `krizaka-agents` `tools/board-structure.py` (library, 482 lines)
- `krizaka-agents` `tools/board-sync.py` (cron, 638 lines)
- `krizaka-agents` `tools/chain.py` (library, 631 lines)
- `krizaka-agents` `tools/codegraph-first-hook.py` (library, 471 lines)
- `krizaka-agents` `tools/competence.py` (library, 448 lines)
- `krizaka-agents` `tools/conflicts.py` (library, 800 lines)
- `krizaka-agents` `tools/control.py` (library, 450 lines)
- `krizaka-agents` `tools/coord/registry.py` (generator, 1125 lines)
- `krizaka-agents` `tools/credential_age.py` (library, 563 lines)
- `krizaka-agents` `tools/credential_rotation/adapters.py` (library, 619 lines)
- `krizaka-agents` `tools/debt-meter.py` (cron, 442 lines)
- `krizaka-agents` `tools/dispatch_plan.py` (library, 612 lines)
- `krizaka-agents` `tools/dispatch_plan_cli.py` (library, 615 lines)
- `krizaka-agents` `tools/done_when.py` (library, 576 lines)
- `krizaka-agents` `tools/engine.py` (library, 876 lines)
- `krizaka-agents` `tools/events_db.py` (library, 787 lines)
- `krizaka-agents` `tools/fake-github.py` (library, 794 lines)
- `krizaka-agents` `tools/fmt.py` (git hook, 484 lines)
- `krizaka-agents` `tools/freshness.py` (library, 561 lines)
- `krizaka-agents` `tools/gh-identity-guard.py` (agent hook, 430 lines)
- `krizaka-agents` `tools/git-guard.py` (git hook, 799 lines)
- `krizaka-agents` `tools/git_hook_skip.py` (library, 415 lines)
- `krizaka-agents` `tools/how_docs.py` (library, 425 lines)
- `krizaka-agents` `tools/install.py` (library, 723 lines)
- `krizaka-agents` `tools/knobs.py` (library, 491 lines)
- `krizaka-agents` `tools/krizaka-precheck` (git hook, 1258 lines)
- `krizaka-agents` `tools/krizaka_agents/console/attention.py` (library, 495 lines)
- `krizaka-agents` `tools/krizaka_agents/console/fakes.py` (library, 799 lines)
- … and 74 more in catalogue.json

### No header (35)

- `.github` `actions/app-videos/action.yml` (CI check, 62 lines)
- `.github` `actions/cdn-purge/action.yml` (deploy, 32 lines)
- `.github` `actions/security-tools/action.yml` (CI check, 35 lines)
- `.github` `scripts/repository-names.mjs` (CI check, 67 lines)
- `folioviv` `scripts/e2e-shoot.mjs` (library, 16 lines)
- `folioviv` `scripts/lib/e2e-pricing.mjs` (library, 22 lines)
- `folioviv` `scripts/lib/tool-path.mjs` (library, 27 lines)
- `kridoc` `.github/workflows/ci.yml` (CI check, 51 lines)
- `kridoc` `.github/workflows/drift.yml` (one-off, 22 lines)
- `krizaka-agents` `.github/workflows/ci.yml` (CI check, 205 lines)
- `krizaka-agents` `tools/krizaka_agents/console/ui/views/events.py` (library, 211 lines)
- `krizaka-agents` `tools/krizaka_agents/console/web/app/scripts/bundle-budget.ts` (generator, 49 lines)
- `krizaka-agents` `tools/krizaka_agents/console/web/static/app/console.js` (dev tool, 49 lines)
- `krizaka-agents` `tools/ports/adapters/storage.py` (library, 65 lines)
- `krizaka-agents` `tools/top` (library, 23 lines)
- `krizaka-agents` `tools/wt-new` (dev tool, 3 lines)
- `krizaka-com` `.github/workflows/ci.yml` (CI check, 48 lines)
- `krizaka-coming-soon` `.github/workflows/ci.yml` (CI check, 43 lines)
- `krizaka-java` `site/scripts/build-info.d.mts` (generator, 1 lines)
- `krizaka-lab` `.github/workflows/ci.yml` (CI check, 44 lines)
- `krizaka-lab` `.github/workflows/deploy-pages.yml` (deploy, 59 lines)
- `krizaka-lab` `scripts/generate-routes.mjs` (generator, 113 lines)
- `krizaka-rust` `.github/workflows/ci.yml` (CI check, 87 lines)
- `krizaka-social` `.github/workflows/ci.yml` (CI check, 37 lines)
- `krizaka-ts` `.github/workflows/ci.yml` (CI check, 42 lines)
- `krizaka-ui-builder` `.github/workflows/ci.yml` (CI check, 37 lines)
- `krizaka-ui-builder` `.github/workflows/editor-task-cost.yml` (CI check, 40 lines)
- `krizaka-ui` `.github/workflows/release.yml` (deploy, 137 lines)
- `krizaka-ui` `tools/ci-filter.mjs` (CI check, 30 lines)
- `krizaka-ui` `tools/consumer-smoke/next/app/api/events/route.ts` (library, 13 lines)
- `krizaka-ui` `tools/consumer-smoke/next/lib/i18n.ts` (library, 10 lines)
- `sovkora` `apps/web/scripts/public-routes.mjs` (library, 48 lines)
- `sovkora` `scripts/lib/walk.mjs` (library, 27 lines)
- `verikora` `scripts/demo-documents/index.mjs` (library, 43 lines)
- `verikora` `scripts/demo-documents/render.mjs` (library, 82 lines)

### Copied (20)

- `folioviv` `scripts/sg-fix.mjs` (dev tool, 62 lines)
- `folioviv` `scripts/sync-brand-icons.mjs` (library, 86 lines)
- `kridoc` `scripts/promote-production.mjs` (deploy, 87 lines)
- `krizaka-agents-site` `site/scripts/proofs.mjs` (dev tool, 93 lines)
- `krizaka-blog` `scripts/proofs.mjs` (dev tool, 93 lines)
- `krizaka-blog` `scripts/sync-brand-icons.mjs` (library, 40 lines)
- `krizaka-com` `scripts/promote-production.mjs` (deploy, 87 lines)
- `krizaka-com` `scripts/sg-fix.mjs` (dev tool, 61 lines)
- `krizaka-coming-soon` `scripts/promote-production.mjs` (deploy, 87 lines)
- `krizaka-java` `site/scripts/sync-brand-icons.mjs` (generator, 40 lines)
- `krizaka-ts` `.githooks/pre-push` (git hook, 26 lines)
- `krizaka-ts` `scripts/publish-packages.sh` (deploy, 32 lines)
- `krizaka-ts` `scripts/sg-fix.mjs` (dev tool, 62 lines)
- `krizaka-ts` `site/scripts/sync-brand-icons.mjs` (generator, 40 lines)
- `krizaka-ui` `apps/site/scripts/sync-brand-icons.mjs` (library, 41 lines)
- `krizaka-ui` `tools/publish-packages.sh` (deploy, 31 lines)
- `sovkora` `apps/web/scripts/sg-fix.mjs` (dev tool, 64 lines)
- `verikora` `.githooks/pre-push` (git hook, 26 lines)
- `verikora` `scripts/sg-fix.mjs` (dev tool, 62 lines)
- `verikora` `scripts/sync-brand-icons.mjs` (library, 89 lines)

## Over time

| Day | Units | Nothing calls it | No test | Regex over 80 characters | Over 400 lines | No header | Copied |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| 2026-11-29 | 1551 | 267 | 56 | 57 | 78 | 34 | 20 |
| 2026-11-30 | 1591 | 269 | 56 | 57 | 81 | 34 | 20 |
| 2026-12-02 | 1625 | 273 | 55 | 57 | 87 | 34 | 20 |
| 2026-12-03 | 1646 | 274 | 55 | 57 | 88 | 34 | 20 |
| 2026-12-04 | 1691 | 271 | 55 | 56 | 92 | 34 | 20 |
| 2026-12-05 | 1711 | 273 | 55 | 56 | 95 | 34 | 20 |
| 2026-12-06 | 1726 | 274 | 56 | 56 | 96 | 34 | 20 |
| 2026-12-07 | 1739 | 282 | 57 | 56 | 97 | 34 | 20 |
| 2026-12-08 | 1748 | 281 | 57 | 56 | 101 | 33 | 20 |
| 2026-12-09 | 1771 | 286 | 57 | 56 | 105 | 33 | 20 |
| 2026-12-10 | 1785 | 289 | 56 | 56 | 107 | 33 | 20 |
| 2026-12-11 | 1804 | 292 | 57 | 57 | 110 | 35 | 20 |
| 2026-12-12 | 1813 | 291 | 57 | 57 | 114 | 35 | 20 |
| 2026-12-13 | 1813 | 291 | 57 | 57 | 114 | 35 | 20 |
