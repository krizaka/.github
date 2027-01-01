# Automation catalogue

Generated 2027-01-01T06:13:45.948Z by https://github.com/krizaka/.github/actions/runs/53099009975 from the files of 17 active repositories at their default branch (ADR-026). Machine-readable: [catalogue.json](catalogue.json), schema `krizaka.automation/1`; fields explained in docs/standards/automation-catalogue.md.

**1269 units.**

## By kind

| Kind | Units |
| :-- | :-- |
| CI check | 495 |
| agent hook | 17 |
| cron | 25 |
| deploy | 75 |
| dev tool | 224 |
| generator | 80 |
| git hook | 18 |
| library | 313 |
| one-off | 22 |

## By type

| Type | Units |
| :-- | :-- |
| action | 24 |
| agent-hook | 16 |
| entrypoint | 9 |
| hook-config | 6 |
| npm-script | 169 |
| script | 755 |
| template | 8 |
| workflow | 282 |

## By repository

| Repository | Units | Nothing calls it | No test | Regex over 80 characters | Over 400 lines | No header | Copied |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| krizaka-ui | 149 | 40 | 12 | 6 | 3 | 5 | 1 |
| sovkora | 173 | 31 | 10 | 12 | 6 | 5 | 0 |
| krizaka-agents | 70 | 33 | 0 | 3 | 0 | 7 | 0 |
| .github | 249 | 19 | 2 | 11 | 6 | 4 | 0 |
| folioviv | 106 | 25 | 3 | 2 | 2 | 4 | 1 |
| verikora | 120 | 25 | 3 | 0 | 1 | 3 | 3 |
| krizaka-com | 77 | 14 | 1 | 2 | 1 | 2 | 2 |
| krizaka-blog | 72 | 9 | 3 | 1 | 3 | 0 | 1 |
| kridoc | 33 | 10 | 1 | 0 | 0 | 2 | 1 |
| krizaka-infra | 47 | 7 | 3 | 2 | 1 | 0 | 0 |
| krizaka-ts | 63 | 4 | 3 | 1 | 1 | 2 | 2 |
| krizaka-social | 18 | 4 | 3 | 0 | 0 | 1 | 0 |
| krizaka-java | 33 | 3 | 1 | 1 | 0 | 1 | 0 |
| krizaka-ui-builder | 13 | 2 | 0 | 0 | 0 | 3 | 0 |
| krizaka-agents-site | 12 | 2 | 1 | 1 | 0 | 0 | 0 |
| krizaka-lab | 19 | 0 | 1 | 0 | 0 | 3 | 0 |
| krizaka-rust | 15 | 0 | 0 | 0 | 0 | 1 | 0 |

## Flags

### Nothing calls it (228)

- `.github` `.github/workflows/cla.yml` (CI check, 58 lines)
- `.github` `.github/workflows/journey-line.yml` (CI check, 40 lines)
- `.github` `.github/workflows/post-deploy-journeys.yml` (deploy, 209 lines)
- `.github` `.github/workflows/tauri-macos-release.yml` (deploy, 193 lines)
- `.github` `actions/artifact-repository/publish.mjs` (deploy, 145 lines)
- `.github` `actions/setup/install.sh` (dev tool, 34 lines)
- `.github` `actions/sonar-ratchet/action.yml` (CI check, 36 lines)
- `.github` `package.json#precheck` (CI check, 1 lines)
- `.github` `scripts/check-app-links.mjs` (CI check, 293 lines)
- `.github` `scripts/check-curl-downloads.mjs` (CI check, 42 lines)
- `.github` `scripts/check-no-generated-with.mjs` (generator, 35 lines)
- `.github` `scripts/check-ui-drift.mjs` (CI check, 99 lines)
- `.github` `scripts/code-names/lib.mjs` (dev tool, 179 lines)
- `.github` `scripts/dev-preview-probe.mjs` (CI check, 109 lines)
- `.github` `scripts/devx-local.mjs` (dev tool, 37 lines)
- `.github` `scripts/org-secrets-apply.mjs` (dev tool, 82 lines)
- `.github` `scripts/org-settings-drift.mjs` (CI check, 76 lines)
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
- `folioviv` `packages/db/package.json#repair:shop-owners` (dev tool, 1 lines)
- `folioviv` `packages/db/package.json#seed` (dev tool, 1 lines)
- `folioviv` `packages/db/package.json#seed:demos` (dev tool, 1 lines)
- … and 188 more in catalogue.json

### No test (47)

- `.github` `scripts/actions-audit.sh` (CI check, 26 lines)
- `.github` `scripts/hooks/zizmor-workflows.sh` (git hook, 11 lines)
- `folioviv` `apps/web/scripts/default-media/build.mjs` (generator, 89 lines)
- `folioviv` `scripts/check-founder-name.mjs` (CI check, 23 lines)
- `folioviv` `scripts/check-maps.mjs` (CI check, 48 lines)
- `kridoc` `apps/web/scripts/build-public.mjs` (generator, 76 lines)
- `krizaka-agents-site` `site/scripts/check-overflow.mjs` (CI check, 70 lines)
- `krizaka-blog` `scripts/gen-architecture-cover.mjs` (generator, 148 lines)
- `krizaka-blog` `scripts/gen-issue-curve.mjs` (generator, 91 lines)
- `krizaka-blog` `scripts/newsletter-probe.mjs` (CI check, 21 lines)
- `krizaka-com` `scripts/check-page-templates.mjs` (CI check, 22 lines)
- `krizaka-infra` `scripts/coverage-python.sh` (CI check, 9 lines)
- `krizaka-infra` `scripts/dns-plan.sh` (CI check, 55 lines)
- `krizaka-infra` `scripts/env-values-from-live.py` (CI check, 31 lines)
- `krizaka-java` `site/scripts/build-info.d.mts` (generator, 1 lines)
- `krizaka-lab` `scripts/check-demos.mjs` (CI check, 111 lines)
- `krizaka-social` `scripts/lint.mjs` (CI check, 8 lines)
- `krizaka-social` `scripts/upload-films.mjs` (CI check, 9 lines)
- `krizaka-social` `scripts/upload-hosted-film.mjs` (CI check, 16 lines)
- `krizaka-ts` `.githooks/pre-push` (git hook, 26 lines)
- `krizaka-ts` `packages/org/scripts/emit.mjs` (generator, 14 lines)
- `krizaka-ts` `site/scripts/gen-packages.mjs` (generator, 123 lines)
- `krizaka-ui` `apps/site/scripts/crawl-check.mjs` (CI check, 144 lines)
- `krizaka-ui` `apps/site/scripts/motion-check.mjs` (CI check, 57 lines)
- `krizaka-ui` `apps/site/scripts/scan-ui-usage.mjs` (CI check, 134 lines)
- `krizaka-ui` `apps/storybook/scripts/test-linux.mjs` (CI check, 35 lines)
- `krizaka-ui` `apps/storybook/scripts/test.mjs` (CI check, 43 lines)
- `krizaka-ui` `packages/charts/scripts/build-registry.mjs` (generator, 70 lines)
- `krizaka-ui` `packages/charts/scripts/dist-check.mjs` (CI check, 50 lines)
- `krizaka-ui` `packages/email/scripts/gen-themes.mjs` (generator, 64 lines)
- `krizaka-ui` `packages/fonts/scripts/subset.py` (generator, 265 lines)
- `krizaka-ui` `packages/sovkora-design-system/scripts/build-registry.mjs` (generator, 52 lines)
- `krizaka-ui` `packages/ui/scripts/build-registry.mjs` (generator, 73 lines)
- `krizaka-ui` `tools/consumer-smoke/run.mjs` (CI check, 171 lines)
- `sovkora` `apps/cli/scripts/pack-smoke.mjs` (CI check, 153 lines)
- `sovkora` `apps/desktop/scripts/build-sidecar.mjs` (generator, 45 lines)
- `sovkora` `apps/web/scripts/build-public.mjs` (generator, 113 lines)
- `sovkora` `apps/web/scripts/serve-public.mjs` (CI check, 55 lines)
- `sovkora` `apps/web/scripts/sync-models.mjs` (generator, 71 lines)
- `sovkora` `scripts/architecture-target.mjs` (CI check, 153 lines)
- … and 7 more in catalogue.json

### Regex over 80 characters (42)

- `krizaka-agents-site` `site/scripts/publication-rules.mjs` (dev tool, 116 lines, longest regex 277)
- `krizaka-ui` `apps/site/scripts/scan-ui-usage.mjs` (CI check, 134 lines, longest regex 214)
- `sovkora` `scripts/lib/krizaka-versions.mjs` (library, 148 lines, longest regex 181)
- `folioviv` `scripts/check-hydration.mjs` (CI check, 361 lines, longest regex 180)
- `sovkora` `scripts/generate-docs.mjs` (generator, 2797 lines, longest regex 159)
- `sovkora` `scripts/ci-plan.mjs` (CI check, 60 lines, longest regex 144)
- `krizaka-agents` `scripts/check-skip-ratchet.mjs` (CI check, 74 lines, longest regex 132)
- `folioviv` `scripts/lib/public-surface.mjs` (library, 17 lines, longest regex 128)
- `sovkora` `scripts/lib/java-layout.mjs` (library, 76 lines, longest regex 115)
- `.github` `scripts/check-app-links.mjs` (CI check, 293 lines, longest regex 114)
- `sovkora` `apps/web/scripts/check-app-links.mjs` (CI check, 322 lines, longest regex 114)
- `.github` `scripts/conformance-checks.mjs` (library, 596 lines, longest regex 113)
- `sovkora` `scripts/check-code-names.mjs` (CI check, 164 lines, longest regex 112)
- `.github` `scripts/audit-guards.mjs` (CI check, 261 lines, longest regex 107)
- `krizaka-com` `scripts/gen-registry-versions.mjs` (generator, 175 lines, longest regex 107)
- `krizaka-ui` `apps/site/scripts/builder-check.mjs` (generator, 263 lines, longest regex 106)
- `.github` `scripts/repository-names.mjs` (CI check, 64 lines, longest regex 105)
- `krizaka-blog` `scripts/capture-cockpit.mjs` (dev tool, 621 lines, longest regex 104)
- `krizaka-infra` `scripts/check-commercial-dns.sh` (library, 68 lines, longest regex 101)
- `krizaka-ui` `packages/charts/scripts/dist-check.mjs` (CI check, 50 lines, longest regex 100)
- `sovkora` `scripts/lib/bakeoff/verify.mjs` (library, 136 lines, longest regex 100)
- `.github` `scripts/propagate-pins.mjs` (generator, 462 lines, longest regex 99)
- `.github` `scripts/scheduled-probe.mjs` (library, 60 lines, longest regex 98)
- `krizaka-agents` `scripts/check-no-private.mjs` (CI check, 121 lines, longest regex 97)
- `sovkora` `scripts/lib/doc-patterns.mjs` (library, 91 lines, longest regex 95)
- `krizaka-com` `scripts/pr-assets.mjs` (library, 300 lines, longest regex 94)
- `krizaka-ui` `tools/export-defaults.mjs` (generator, 142 lines, longest regex 94)
- `krizaka-java` `site/scripts/gen-building-blocks.mjs` (generator, 169 lines, longest regex 91)
- `krizaka-ts` `scripts/check-aws-sdk.mjs` (CI check, 58 lines, longest regex 91)
- `sovkora` `scripts/architecture-target.mjs` (CI check, 153 lines, longest regex 88)
- `.github` `scripts/pin-supply-chain.mjs` (CI check, 215 lines, longest regex 87)
- `krizaka-ui` `packages/tokens/scripts/build.mjs` (generator, 770 lines, longest regex 87)
- `.github` `scripts/callers-report.mjs` (CI check, 86 lines, longest regex 86)
- `.github` `scripts/check-public-issues-ours.mjs` (CI check, 101 lines, longest regex 86)
- `krizaka-agents` `tools/precheck-sonar-eslint.mjs` (CI check, 91 lines, longest regex 85)
- `krizaka-ui` `apps/site/scripts/crawl-check.mjs` (CI check, 144 lines, longest regex 85)
- `sovkora` `apps/mobile/scripts/check-app-links.mjs` (CI check, 384 lines, longest regex 85)
- `.github` `scripts/conformance-versions.mjs` (library, 163 lines, longest regex 84)
- `sovkora` `scripts/dev-deploy.mjs` (deploy, 833 lines, longest regex 84)
- `sovkora` `scripts/lib/migration-probes.mjs` (library, 162 lines, longest regex 84)
- … and 2 more in catalogue.json

### Over 400 lines (24)

- `.github` `actions/detect/detect.mjs` (CI check, 445 lines)
- `.github` `scripts/conformance-checks.mjs` (library, 596 lines)
- `.github` `scripts/family-drift.mjs` (CI check, 453 lines)
- `.github` `scripts/krizaka-release.mjs` (deploy, 533 lines)
- `.github` `scripts/product-readme.mjs` (CI check, 496 lines)
- `.github` `scripts/propagate-pins.mjs` (generator, 462 lines)
- `folioviv` `apps/web/scripts/seed-cast.mjs` (dev tool, 408 lines)
- `folioviv` `scripts/shots-storefront.mjs` (dev tool, 413 lines)
- `krizaka-blog` `scripts/capture-cockpit.mjs` (dev tool, 621 lines)
- `krizaka-blog` `scripts/gen-downloads.mjs` (generator, 554 lines)
- `krizaka-blog` `scripts/gen-junction-cover.mjs` (generator, 1026 lines)
- `krizaka-com` `scripts/cdn-assets.mjs` (CI check, 996 lines)
- `krizaka-infra` `scripts/observability_probes.py` (library, 516 lines)
- `krizaka-ts` `packages/config/bin/krizaka-seo-family.mjs` (CI check, 407 lines)
- `krizaka-ui` `packages/tokens/scripts/build.mjs` (generator, 770 lines)
- `krizaka-ui` `tools/export-brand.mjs` (generator, 420 lines)
- `krizaka-ui` `tools/usage-inventory.mjs` (CI check, 1041 lines)
- `sovkora` `apps/web/scripts/check-public-export.mjs` (CI check, 436 lines)
- `sovkora` `apps/web/scripts/record-tour.mjs` (dev tool, 549 lines)
- `sovkora` `apps/web/scripts/videos-preflight.mjs` (CI check, 455 lines)
- `sovkora` `scripts/dev-deploy.mjs` (deploy, 833 lines)
- `sovkora` `scripts/generate-docs.mjs` (generator, 2797 lines)
- `sovkora` `scripts/gpu-dev.sh` (CI check, 434 lines)
- `verikora` `scripts/demo-documents/catalogue.mjs` (library, 472 lines)

### No header (43)

- `.github` `actions/app-videos/action.yml` (CI check, 62 lines)
- `.github` `actions/cdn-purge/action.yml` (deploy, 32 lines)
- `.github` `actions/security-tools/action.yml` (CI check, 44 lines)
- `.github` `scripts/repository-names.mjs` (CI check, 64 lines)
- `folioviv` `.github/workflows/review-gate.yml` (CI check, 17 lines)
- `folioviv` `scripts/e2e-shoot.mjs` (library, 16 lines)
- `folioviv` `scripts/lib/e2e-pricing.mjs` (library, 22 lines)
- `folioviv` `scripts/lib/tool-path.mjs` (library, 27 lines)
- `kridoc` `.github/workflows/ci.yml` (CI check, 57 lines)
- `kridoc` `.github/workflows/drift.yml` (one-off, 22 lines)
- `krizaka-agents` `.github/workflows/ci.yml` (CI check, 347 lines)
- `krizaka-agents` `install.sh` (dev tool, 3 lines)
- `krizaka-agents` `tools/githooks/run` (git hook, 95 lines)
- `krizaka-agents` `tools/heavy-lock.sh` (dev tool, 228 lines)
- `krizaka-agents` `tools/kz-config` (dev tool, 7 lines)
- `krizaka-agents` `tools/pr-cost.sh` (dev tool, 30 lines)
- `krizaka-agents` `tools/secret.sh` (library, 132 lines)
- `krizaka-com` `.github/workflows/ci.yml` (CI check, 46 lines)
- `krizaka-com` `.github/workflows/review-gate.yml` (CI check, 17 lines)
- `krizaka-java` `site/scripts/build-info.d.mts` (generator, 1 lines)
- `krizaka-lab` `.github/workflows/ci.yml` (CI check, 44 lines)
- `krizaka-lab` `.github/workflows/deploy-pages.yml` (deploy, 59 lines)
- `krizaka-lab` `scripts/generate-routes.mjs` (generator, 113 lines)
- `krizaka-rust` `.github/workflows/ci.yml` (CI check, 87 lines)
- `krizaka-social` `.github/workflows/ci.yml` (CI check, 37 lines)
- `krizaka-ts` `.github/workflows/ci.yml` (CI check, 42 lines)
- `krizaka-ts` `.github/workflows/review-gate.yml` (CI check, 17 lines)
- `krizaka-ui-builder` `.github/workflows/ci.yml` (CI check, 37 lines)
- `krizaka-ui-builder` `.github/workflows/editor-task-cost.yml` (CI check, 40 lines)
- `krizaka-ui-builder` `.github/workflows/review-gate.yml` (CI check, 17 lines)
- `krizaka-ui` `.github/workflows/release.yml` (deploy, 136 lines)
- `krizaka-ui` `.github/workflows/review-gate.yml` (CI check, 17 lines)
- `krizaka-ui` `tools/ci-filter.mjs` (CI check, 30 lines)
- `krizaka-ui` `tools/consumer-smoke/next/app/api/events/route.ts` (library, 13 lines)
- `krizaka-ui` `tools/consumer-smoke/next/lib/i18n.ts` (library, 10 lines)
- `sovkora` `.github/workflows/review-gate.yml` (CI check, 17 lines)
- `sovkora` `apps/web/scripts/public-capture.mjs` (library, 30 lines)
- `sovkora` `apps/web/scripts/public-links.mjs` (library, 57 lines)
- `sovkora` `apps/web/scripts/public-routes.mjs` (library, 75 lines)
- `sovkora` `scripts/lib/walk.mjs` (library, 27 lines)
- … and 3 more in catalogue.json

### Copied (11)

- `folioviv` `scripts/sync-brand-icons.mjs` (library, 86 lines)
- `kridoc` `scripts/promote-production.mjs` (deploy, 87 lines)
- `krizaka-blog` `scripts/sync-brand-icons.mjs` (library, 41 lines)
- `krizaka-com` `scripts/promote-production.mjs` (deploy, 87 lines)
- `krizaka-com` `scripts/sg-fix.mjs` (dev tool, 61 lines)
- `krizaka-ts` `.githooks/pre-push` (git hook, 26 lines)
- `krizaka-ts` `site/scripts/sync-brand-icons.mjs` (generator, 40 lines)
- `krizaka-ui` `apps/site/scripts/sync-brand-icons.mjs` (library, 41 lines)
- `verikora` `.githooks/pre-push` (git hook, 26 lines)
- `verikora` `scripts/sg-fix.mjs` (dev tool, 62 lines)
- `verikora` `scripts/sync-brand-icons.mjs` (library, 89 lines)

## Over time

| Day | Units | Nothing calls it | No test | Regex over 80 characters | Over 400 lines | No header | Copied |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| 2026-12-19 | 1244 | 226 | 52 | 45 | 23 | 37 | 20 |
| 2026-12-20 | 1249 | 226 | 52 | 45 | 23 | 37 | 20 |
| 2026-12-21 | 1245 | 223 | 52 | 45 | 23 | 37 | 18 |
| 2026-12-22 | 1246 | 223 | 52 | 45 | 23 | 37 | 18 |
| 2026-12-23 | 1250 | 223 | 51 | 45 | 23 | 37 | 16 |
| 2026-12-24 | 1262 | 226 | 49 | 45 | 23 | 37 | 17 |
| 2026-12-25 | 1246 | 227 | 47 | 44 | 23 | 36 | 16 |
| 2026-12-26 | 1271 | 231 | 45 | 43 | 26 | 36 | 15 |
| 2026-12-27 | 1264 | 227 | 46 | 42 | 23 | 43 | 11 |
| 2026-12-28 | 1265 | 227 | 46 | 42 | 23 | 43 | 11 |
| 2026-12-29 | 1265 | 227 | 46 | 42 | 23 | 43 | 11 |
| 2026-12-30 | 1269 | 227 | 47 | 42 | 23 | 43 | 11 |
| 2026-12-31 | 1270 | 227 | 47 | 42 | 23 | 43 | 11 |
| 2027-01-01 | 1269 | 228 | 47 | 42 | 24 | 43 | 11 |
