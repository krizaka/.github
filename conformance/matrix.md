# Conformance matrix

Generated 2026-12-26 02:49 HNE by https://github.com/krizaka/.github/actions/runs/51907414732 from `docs/standards/rules.json` against main of every active repository of `repos.json`. Machine-readable: [matrix.json](matrix.json).

| rule | pass | fail | unknown | manual |
|---|---:|---:|---:|---:|
| security-scan | 17 | 0 | 0 | 0 |
| commit-trailers-required | 4 | 13 | 0 | 0 |
| ci-commit-identity | 15 | 2 | 0 | 0 |
| shared-ci | 11 | 1 | 0 | 0 |
| no-inline-sonar | 14 | 2 | 0 | 0 |
| scorecard | 14 | 0 | 0 | 0 |
| dependabot-config | 3 | 14 | 0 | 0 |
| org-labels | 0 | 17 | 0 | 0 |
| dependabot-automerge | 15 | 2 | 0 | 0 |
| visual-regression | 2 | 0 | 0 | 0 |
| agents-anti-slop | 10 | 7 | 0 | 0 |
| edit-hook | 16 | 1 | 0 | 0 |
| release-propagation | 12 | 6 | 0 | 0 |
| caller-permissions | 17 | 0 | 0 | 0 |
| maven-family-current | 1 | 0 | 0 | 0 |
| workspace-guard | 6 | 1 | 0 | 0 |
| expo-sdk-guard | 2 | 0 | 0 | 0 |
| turnstile-server-side | 2 | 0 | 0 | 0 |
| email-verification | 2 | 0 | 0 | 0 |
| no-departed-product | 16 | 1 | 0 | 0 |
| no-departed-published | 17 | 0 | 0 | 0 |
| commercial-names | 5 | 0 | 0 | 0 |
| lab-isolation | 16 | 0 | 0 | 0 |
| code-rules-ratchet | 2 | 0 | 0 | 0 |
| code-rules-sg | 6 | 0 | 0 | 0 |
| feature-surfaces | 3 | 0 | 0 | 0 |
| formatter | 7 | 6 | 0 | 0 |
| prepush-format-security | 12 | 5 | 0 | 0 |
| agents-template | 15 | 1 | 0 | 0 |
| journeys | 0 | 3 | 0 | 0 |
| merged-result-tested | 16 | 0 | 0 | 0 |
| main-protected | 21 | 0 | 0 | 0 |
| org-secret-scoped | 21 | 0 | 0 | 0 |
| required-checks-profile | 13 | 3 | 0 | 0 |
| merge-resolution | 13 | 3 | 0 | 0 |
| fail-closed-sg | 6 | 0 | 0 | 0 |
| time-limits | 4 | 13 | 0 | 0 |
| required-checks-report-in-queue | 7 | 9 | 0 | 0 |
| rust-guards | 4 | 0 | 0 | 0 |
| python-guards | 1 | 0 | 0 | 0 |
| sonar-ratchet | 11 | 0 | 0 | 0 |
| no-self-issues | 13 | 4 | 0 | 0 |
| public-no-founder-name | 4 | 0 | 0 | 0 |
| public-no-amount | 4 | 0 | 0 | 0 |
| code-name-hosts-noindex | 2 | 0 | 0 | 0 |
| privacy-officer | 3 | 0 | 0 | 0 |
| product-status-word | 3 | 1 | 0 | 0 |
| one-contact-path | 4 | 0 | 0 | 0 |
| docs-map | 10 | 6 | 0 | 0 |
| adr-internal | 17 | 0 | 0 | 0 |
| rules-register | 0 | 1 | 0 | 0 |
| no-public-email | 5 | 0 | 0 | 0 |
| no-github-packages-url | 16 | 1 | 0 | 0 |
| site-kit-current | 6 | 0 | 0 | 0 |
| site-no-raw-colour | 4 | 2 | 0 | 0 |
| site-bird-from-org | 5 | 1 | 0 | 0 |
| pages-site-shared-workflow | 3 | 2 | 0 | 0 |
| playwright-locked | 16 | 1 | 0 | 0 |
| no-scheduled-url-probe | 16 | 0 | 0 | 0 |
| tests-in-shared-ci | 11 | 5 | 0 | 0 |
| token-permissions | 14 | 3 | 0 | 0 |
| product-readme | 4 | 17 | 0 | 0 |
| **all** | **539** | **154** | **0** | **0** |

| repo | commit | failing rules | unknown |
|---|---|---|---|
| .github | 85c174d | commit-trailers-required, org-labels, dependabot-automerge, formatter, prepush-format-security, required-checks-profile, merge-resolution, time-limits, required-checks-report-in-queue, docs-map, no-github-packages-url, playwright-locked | none |
| folioviv | 3b21d7c | commit-trailers-required, org-labels, journeys, required-checks-report-in-queue, no-self-issues, token-permissions | none |
| kridoc | 549786a | commit-trailers-required, dependabot-config, org-labels, agents-anti-slop, product-readme | none |
| krizaka-agents | 84cab04 | commit-trailers-required, shared-ci, no-inline-sonar, dependabot-config, org-labels, agents-anti-slop, no-departed-product, formatter, prepush-format-security, agents-template, required-checks-profile, merge-resolution, time-limits, rules-register, product-readme | none |
| krizaka-agents-site | e939441 | commit-trailers-required, dependabot-config, org-labels, release-propagation, time-limits, tests-in-shared-ci, product-readme | none |
| krizaka-blog | 20544e4 | commit-trailers-required, dependabot-config, org-labels, time-limits, site-no-raw-colour, product-readme | none |
| krizaka-cla-signatures | 80e8eb8 | product-readme | none |
| krizaka-com | 0fe4ea5 | commit-trailers-required, ci-commit-identity, dependabot-config, org-labels, agents-anti-slop, time-limits, required-checks-report-in-queue, product-status-word, site-bird-from-org, product-readme | none |
| krizaka-coming-soon | 9c67f35 | release-propagation, product-readme | none |
| krizaka-infra | 34c15ac | commit-trailers-required, dependabot-config, org-labels, release-propagation, time-limits, no-self-issues, docs-map, tests-in-shared-ci, product-readme | none |
| krizaka-internal | 6c9f99e | product-readme | none |
| krizaka-java | 0ea1faa | commit-trailers-required, dependabot-config, org-labels, time-limits, pages-site-shared-workflow, tests-in-shared-ci, product-readme | none |
| krizaka-lab | 3a01e14 | dependabot-config, org-labels, time-limits, required-checks-report-in-queue, docs-map, pages-site-shared-workflow, product-readme | none |
| krizaka-rust | 16a3cef | no-inline-sonar, dependabot-config, org-labels, release-propagation, time-limits, required-checks-report-in-queue, docs-map, tests-in-shared-ci, product-readme | none |
| krizaka-social | 4c22364 | commit-trailers-required, dependabot-config, org-labels, dependabot-automerge, agents-anti-slop, edit-hook, release-propagation, formatter, prepush-format-security, merge-resolution, time-limits, required-checks-report-in-queue, docs-map, product-readme | none |
| krizaka-template | 9aea1d0 | release-propagation, product-readme | none |
| krizaka-ts | 83f2b87 | commit-trailers-required, dependabot-config, org-labels, agents-anti-slop, time-limits, required-checks-report-in-queue | none |
| krizaka-ui | 2064886 | dependabot-config, org-labels, agents-anti-slop, formatter, prepush-format-security, time-limits, required-checks-report-in-queue, site-no-raw-colour, product-readme | none |
| krizaka-ui-builder | 79d0dd8 | dependabot-config, org-labels, agents-anti-slop, workspace-guard, formatter, required-checks-profile, time-limits, docs-map, product-readme | none |
| sovkora | 0ea257a | commit-trailers-required, ci-commit-identity, org-labels, formatter, prepush-format-security, journeys, no-self-issues, tests-in-shared-ci, token-permissions | none |
| verikora | 12ef986 | commit-trailers-required, dependabot-config, org-labels, journeys, required-checks-report-in-queue, no-self-issues, token-permissions, product-readme | none |

Out of scope (paused or archived): krizaka-cla-signatures, krizaka-coming-soon, krizaka-internal, krizaka-template, krizaka-template-desktop, krizaka-template-web.

Same-day rollout (security rules): security-scan, commit-trailers-required, ci-commit-identity, scorecard, dependabot-config, turnstile-server-side, email-verification, main-protected, org-secret-scoped, token-permissions. The other rules are reported here, never fanned out.

### Family versions

| repo | family versions | behind |
|---|---|---|
| .github | @krizaka/architecture 0.4.0, @krizaka/org 1.15.0 | current |
| folioviv | @krizaka/a11y-audit 0.3.0, @krizaka/api-keys 0.3.2, @krizaka/app-client 0.3.2, @krizaka/auth 0.15.0, @krizaka/brief 0.1.2, @krizaka/charts 1.1.0, @krizaka/config 0.30.0, @krizaka/db 0.4.0, @krizaka/discovery 0.1.4, @krizaka/email 1.2.3, @krizaka/email-verification 0.1.1, @krizaka/fonts 0.5.4, @krizaka/i18n 0.2.9, @krizaka/icons 0.12.0, @krizaka/intl 0.4.1, @krizaka/org 1.14.1, @krizaka/organize 0.6.0, @krizaka/page-audit 0.8.3, @krizaka/payments 0.9.0, @krizaka/privacy 0.2.5, @krizaka/query 0.4.0, @krizaka/rate-limit 0.3.1, @krizaka/realtime 0.2.2, @krizaka/settings 0.7.1, @krizaka/storage 0.14.0, @krizaka/tailwind 5.12.0, @krizaka/tokens 5.12.0, @krizaka/ui 5.12.0, @krizaka/webhooks 0.3.6 | current |
| kridoc | @krizaka/a11y-audit 0.3.0, @krizaka/api-keys 0.3.3, @krizaka/audit 0.1.9, @krizaka/auth 0.15.1, @krizaka/config 0.30.0, @krizaka/db 0.4.0, @krizaka/fonts 0.5.4, @krizaka/i18n 0.2.9, @krizaka/icons 0.12.0, @krizaka/intl 0.4.1, @krizaka/org 1.15.0, @krizaka/query 0.4.0, @krizaka/rate-limit 0.3.2, @krizaka/settings 0.7.2, @krizaka/storage 0.14.1, @krizaka/tailwind 5.13.0, @krizaka/time 0.3.0, @krizaka/tokens 5.13.0, @krizaka/ui 5.13.0 | current |
| krizaka-agents | @krizaka/config 0.30.0, @krizaka/fonts 0.5.4, @krizaka/i18n 0.2.9, @krizaka/icons 0.12.0, @krizaka/query 0.4.0, @krizaka/tailwind 5.13.0, @krizaka/tokens 5.13.0, @krizaka/ui 5.13.0 | current |
| krizaka-agents-site | @krizaka/fonts 0.5.4, @krizaka/icons 0.12.0, @krizaka/org 1.14.1, @krizaka/query 0.4.0, @krizaka/tailwind 5.12.0, @krizaka/tokens 5.12.0, @krizaka/ui 5.12.0 | current |
| krizaka-blog | @krizaka/architecture 0.4.0, @krizaka/charts 1.1.0, @krizaka/config 0.29.3, @krizaka/email 1.2.3, @krizaka/fonts 0.5.4, @krizaka/i18n 0.2.9, @krizaka/icons 0.12.0, @krizaka/org 1.15.0, @krizaka/query 0.4.0, @krizaka/rate-limit 0.3.2, @krizaka/tailwind 5.13.0, @krizaka/tokens 5.13.0, @krizaka/ui 5.13.0 | current |
| krizaka-com | @krizaka/a11y-audit 0.3.0, @krizaka/charts 1.1.0, @krizaka/config 0.30.0, @krizaka/discovery 0.1.4, @krizaka/email-verification 0.1.2, @krizaka/fonts 0.5.4, @krizaka/i18n 0.2.9, @krizaka/icons 0.12.0, @krizaka/org 1.14.1, @krizaka/query 0.4.0, @krizaka/rate-limit 0.3.2, @krizaka/tailwind 5.13.0, @krizaka/time 0.3.0, @krizaka/tokens 5.13.0, @krizaka/ui 5.13.0, @krizaka/visits 0.3.0 | current |
| krizaka-infra | @krizaka/db 0.3.1, @krizaka/visits 0.2.0 | @krizaka/visits 0.2.0 → 0.3.0 (no ticket: A person moves the package together with the database migration it brings.) |
| krizaka-java | @krizaka/config 0.30.0, @krizaka/fonts 0.5.4, @krizaka/i18n 0.2.9, @krizaka/icons 0.12.0, @krizaka/org 1.15.0, @krizaka/query 0.4.0, @krizaka/tailwind 5.13.0, @krizaka/tokens 5.13.0, @krizaka/ui 5.13.0, krizaka-parent 0.19.8 | current |
| krizaka-lab | @krizaka/charts 1.1.0, @krizaka/config 0.29.3, @krizaka/fonts 0.5.4, @krizaka/i18n 0.2.9, @krizaka/icons 0.12.0, @krizaka/query 0.4.0, @krizaka/tailwind 5.13.0, @krizaka/tokens 5.13.0, @krizaka/ui 5.13.0 | current |
| krizaka-rust | @krizaka/config 0.29.3, @krizaka/fonts 0.5.4, @krizaka/i18n 0.2.9, @krizaka/org 1.14.1, @krizaka/query 0.4.0, @krizaka/tailwind 5.12.0, @krizaka/tokens 5.12.0, @krizaka/ui 5.12.0 | current |
| krizaka-social | @krizaka/org 1.14.1 | current |
| krizaka-ts | @krizaka/a11y-audit 0.3.0, @krizaka/config 0.30.0, @krizaka/fonts 0.5.4, @krizaka/i18n 0.2.9, @krizaka/icons 0.12.0, @krizaka/intl 0.4.1, @krizaka/org 1.15.0, @krizaka/query 0.4.0, @krizaka/tailwind 5.13.0, @krizaka/tokens 5.13.0, @krizaka/ui 5.13.0 | current |
| krizaka-ui | @krizaka/architecture 0.4.0, @krizaka/config 0.30.0, @krizaka/org 1.15.0, @krizaka/organize 0.6.1, @krizaka/ui-builder 0.4.2 | current |
| sovkora | @krizaka/a11y-audit 0.3.0, @krizaka/app-config 0.2.3, @krizaka/auth 0.15.1, @krizaka/charts 1.1.0, @krizaka/config 0.30.0, @krizaka/discovery 0.1.4, @krizaka/fonts 0.5.4, @krizaka/i18n 0.2.9, @krizaka/icons 0.12.0, @krizaka/intl 0.4.1, @krizaka/orazaka-design-system 3.4.0, @krizaka/orazaka-shared 1.5.0, @krizaka/org 1.15.0, @krizaka/page-audit 0.8.3, @krizaka/query 0.4.0, @krizaka/settings 0.7.2, @krizaka/storage 0.14.1, @krizaka/tailwind 5.13.0, @krizaka/tokens 5.13.0, @krizaka/ui 5.13.0 | current |
| verikora | @krizaka/a11y-audit 0.3.0, @krizaka/api-keys 0.3.3, @krizaka/app-client 0.3.2, @krizaka/app-config 0.2.3, @krizaka/app-desktop 0.1.3, @krizaka/audit 0.1.9, @krizaka/auth 0.15.1, @krizaka/brief 0.1.2, @krizaka/charts 1.1.0, @krizaka/config 0.30.0, @krizaka/contract 0.1.0, @krizaka/coupons 0.1.7, @krizaka/credits 0.1.7, @krizaka/db 0.4.0, @krizaka/discovery 0.1.4, @krizaka/email 1.2.3, @krizaka/fonts 0.5.4, @krizaka/i18n 0.2.9, @krizaka/icons 0.12.0, @krizaka/intl 0.4.1, @krizaka/org 1.15.0, @krizaka/organize 0.6.1, @krizaka/page-audit 0.8.3, @krizaka/payments 0.9.0, @krizaka/privacy 0.2.6, @krizaka/query 0.4.0, @krizaka/rate-limit 0.3.2, @krizaka/settings 0.7.2, @krizaka/sovkora-client 1.2.0, @krizaka/storage 0.14.1, @krizaka/tailwind 5.13.0, @krizaka/time 0.3.0, @krizaka/tokens 5.13.0, @krizaka/ui 5.13.0, @krizaka/webhooks 0.3.7 | current |
| krizaka-coming-soon | @krizaka/config 0.29.3, @krizaka/fonts 0.5.4, @krizaka/i18n 0.2.9, @krizaka/org 1.14.1, @krizaka/query 0.3.1, @krizaka/tailwind 5.3.0, @krizaka/tokens 5.3.0, @krizaka/ui 5.3.0 | @krizaka/query 0.3.1 → 0.4.0, @krizaka/tailwind 5.3.0 → 5.13.0, @krizaka/tokens 5.3.0 → 5.13.0, @krizaka/ui 5.3.0 → 5.13.0 (no ticket: Retired, to be archived (krizaka-internal#7954): nobody works on it any more.) |
| krizaka-template | @krizaka/app-client 0.1.0, @krizaka/app-desktop 0.1.0, @krizaka/config 0.17.0, @krizaka/fonts 0.4.0, @krizaka/i18n 0.2.3, @krizaka/icons 0.5.1, @krizaka/intl 0.2.1, @krizaka/pacer 0.2.0, @krizaka/tailwind 3.46.0, @krizaka/tokens 3.46.0, @krizaka/ui 3.46.0 | @krizaka/config 0.17.0 → 0.30.0, @krizaka/app-client 0.1.0 → 0.3.2, @krizaka/app-desktop 0.1.0 → 0.1.3, @krizaka/i18n 0.2.3 → 0.2.9, @krizaka/icons 0.7.0 → 0.12.0, @krizaka/tailwind 3.46.0 → 5.13.0, @krizaka/tokens 3.46.0 → 5.13.0, @krizaka/ui 3.46.0 → 5.13.0, @krizaka/i18n 0.2.7 → 0.2.9, @krizaka/icons 0.5.1 → 0.12.0, @krizaka/intl 0.2.1 → 0.4.1, @krizaka/pacer 0.2.0 → 0.2.2, @krizaka/tokens 3.87.0 → 5.13.0, @krizaka/ui 3.87.0 → 5.13.0, @krizaka/config 0.18.0 → 0.30.0, @krizaka/config 0.25.0 → 0.30.0, @krizaka/i18n 0.2.4 → 0.2.9, @krizaka/fonts 0.4.0 → 0.5.4, @krizaka/icons 0.9.0 → 0.12.0, @krizaka/tailwind 3.54.0 → 5.13.0, @krizaka/tokens 3.54.0 → 5.13.0, @krizaka/ui 3.54.0 → 5.13.0 |
