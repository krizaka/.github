# Conformance matrix

Generated 2026-12-20 06:47 HNE by https://github.com/krizaka/.github/actions/runs/50620420280 from `docs/standards/rules.json` against main of every active repository of `repos.json`. Machine-readable: [matrix.json](matrix.json).

| rule | pass | fail | unknown | manual |
|---|---:|---:|---:|---:|
| security-scan | 18 | 0 | 0 | 0 |
| commit-trailers-required | 4 | 14 | 0 | 0 |
| ci-commit-identity | 16 | 2 | 0 | 0 |
| shared-ci | 12 | 1 | 0 | 0 |
| no-inline-sonar | 15 | 2 | 0 | 0 |
| scorecard | 14 | 0 | 0 | 0 |
| dependabot-config | 2 | 16 | 0 | 0 |
| org-labels | 0 | 18 | 0 | 0 |
| dependabot-automerge | 16 | 2 | 0 | 0 |
| visual-regression | 2 | 0 | 0 | 0 |
| agents-anti-slop | 10 | 8 | 0 | 0 |
| edit-hook | 17 | 1 | 0 | 0 |
| release-propagation | 0 | 9 | 0 | 0 |
| caller-permissions | 18 | 0 | 0 | 0 |
| maven-family-current | 1 | 0 | 0 | 0 |
| workspace-guard | 6 | 1 | 0 | 0 |
| expo-sdk-guard | 2 | 0 | 0 | 0 |
| turnstile-server-side | 2 | 0 | 0 | 0 |
| email-verification | 2 | 0 | 0 | 0 |
| no-departed-product | 17 | 1 | 0 | 0 |
| no-departed-published | 18 | 0 | 0 | 0 |
| commercial-names | 6 | 0 | 0 | 0 |
| lab-isolation | 17 | 0 | 0 | 0 |
| code-rules-ratchet | 2 | 0 | 0 | 0 |
| code-rules-sg | 7 | 0 | 0 | 0 |
| feature-surfaces | 3 | 0 | 0 | 0 |
| formatter | 9 | 5 | 0 | 0 |
| prepush-format-security | 13 | 5 | 0 | 0 |
| agents-template | 16 | 1 | 0 | 0 |
| journeys | 0 | 3 | 0 | 0 |
| merged-result-tested | 17 | 0 | 0 | 0 |
| main-protected | 21 | 0 | 0 | 0 |
| org-secret-scoped | 20 | 1 | 0 | 0 |
| required-checks-profile | 14 | 3 | 0 | 0 |
| merge-resolution | 14 | 3 | 0 | 0 |
| fail-closed-sg | 7 | 0 | 0 | 0 |
| time-limits | 5 | 13 | 0 | 0 |
| required-checks-report-in-queue | 7 | 10 | 0 | 0 |
| rust-guards | 4 | 0 | 0 | 0 |
| python-guards | 1 | 0 | 0 | 0 |
| sonar-ratchet | 11 | 0 | 0 | 0 |
| no-self-issues | 15 | 3 | 0 | 0 |
| public-no-founder-name | 5 | 0 | 0 | 0 |
| public-no-amount | 4 | 1 | 0 | 0 |
| code-name-hosts-noindex | 2 | 0 | 0 | 0 |
| privacy-officer | 3 | 0 | 0 | 0 |
| product-status-word | 3 | 2 | 0 | 0 |
| one-contact-path | 5 | 0 | 0 | 0 |
| docs-map | 11 | 6 | 0 | 0 |
| adr-internal | 18 | 0 | 0 | 0 |
| rules-register | 0 | 1 | 0 | 0 |
| no-public-email | 5 | 1 | 0 | 0 |
| no-github-packages-url | 17 | 1 | 0 | 0 |
| site-kit-current | 1 | 6 | 0 | 0 |
| site-no-raw-colour | 4 | 3 | 0 | 0 |
| site-bird-from-org | 6 | 1 | 0 | 0 |
| pages-site-shared-workflow | 2 | 3 | 0 | 0 |
| playwright-locked | 16 | 2 | 0 | 0 |
| no-scheduled-url-probe | 17 | 0 | 0 | 0 |
| tests-in-shared-ci | 12 | 5 | 0 | 0 |
| token-permissions | 16 | 2 | 0 | 0 |
| product-readme | 3 | 18 | 0 | 0 |
| **all** | **551** | **174** | **0** | **0** |

| repo | commit | failing rules | unknown |
|---|---|---|---|
| .github | c7362fe | commit-trailers-required, org-labels, dependabot-automerge, formatter, prepush-format-security, required-checks-profile, merge-resolution, time-limits, required-checks-report-in-queue, docs-map, no-github-packages-url, playwright-locked | none |
| folioviv | de0e74f | commit-trailers-required, dependabot-config, org-labels, release-propagation, journeys, required-checks-report-in-queue, public-no-amount, product-status-word, no-public-email, product-readme | none |
| kridoc | 72d05aa | commit-trailers-required, dependabot-config, org-labels, agents-anti-slop, product-readme | none |
| krizaka-agents | 1815b93 | commit-trailers-required, shared-ci, no-inline-sonar, dependabot-config, org-labels, agents-anti-slop, no-departed-product, prepush-format-security, agents-template, org-secret-scoped, required-checks-profile, merge-resolution, time-limits, rules-register, product-readme | none |
| krizaka-agents-site | 38767ff | commit-trailers-required, dependabot-config, org-labels, time-limits, playwright-locked, tests-in-shared-ci, product-readme | none |
| krizaka-blog | f4521cf | commit-trailers-required, dependabot-config, org-labels, release-propagation, time-limits, site-kit-current, site-no-raw-colour, product-readme | none |
| krizaka-cla-signatures | 80e8eb8 | product-readme | none |
| krizaka-com | 3c2ae31 | commit-trailers-required, ci-commit-identity, dependabot-config, org-labels, agents-anti-slop, release-propagation, time-limits, required-checks-report-in-queue, product-status-word, site-no-raw-colour, site-bird-from-org, product-readme | none |
| krizaka-coming-soon | c3ff3bb | commit-trailers-required, dependabot-config, org-labels, agents-anti-slop, release-propagation, required-checks-report-in-queue, site-kit-current, product-readme | none |
| krizaka-infra | b992a1c | commit-trailers-required, dependabot-config, org-labels, time-limits, no-self-issues, docs-map, tests-in-shared-ci, product-readme | none |
| krizaka-internal | ae51a79 | product-readme | none |
| krizaka-java | ca92e08 | commit-trailers-required, dependabot-config, org-labels, release-propagation, time-limits, site-kit-current, pages-site-shared-workflow, tests-in-shared-ci, product-readme | none |
| krizaka-lab | d36028f | dependabot-config, org-labels, release-propagation, time-limits, required-checks-report-in-queue, docs-map, site-kit-current, pages-site-shared-workflow, product-readme | none |
| krizaka-rust | 916855d | no-inline-sonar, dependabot-config, org-labels, time-limits, required-checks-report-in-queue, docs-map, pages-site-shared-workflow, tests-in-shared-ci, product-readme | none |
| krizaka-social | f44db82 | commit-trailers-required, dependabot-config, org-labels, dependabot-automerge, agents-anti-slop, edit-hook, formatter, prepush-format-security, merge-resolution, time-limits, required-checks-report-in-queue, docs-map, product-readme | none |
| krizaka-template | e05aa5b | product-readme | none |
| krizaka-ts | ab582bd | commit-trailers-required, dependabot-config, org-labels, agents-anti-slop, release-propagation, time-limits, required-checks-report-in-queue, site-kit-current | none |
| krizaka-ui | ca53380 | dependabot-config, org-labels, agents-anti-slop, release-propagation, formatter, prepush-format-security, time-limits, required-checks-report-in-queue, site-kit-current, site-no-raw-colour, product-readme | none |
| krizaka-ui-builder | 2c21bf3 | dependabot-config, org-labels, agents-anti-slop, workspace-guard, formatter, required-checks-profile, time-limits, docs-map, product-readme | none |
| sovkora | 09025d8 | commit-trailers-required, ci-commit-identity, org-labels, formatter, prepush-format-security, journeys, no-self-issues, tests-in-shared-ci, token-permissions | none |
| verikora | 3be116b | commit-trailers-required, dependabot-config, org-labels, release-propagation, journeys, required-checks-report-in-queue, no-self-issues, token-permissions, product-readme | none |

Out of scope (paused or archived): krizaka-cla-signatures, krizaka-internal, krizaka-template, krizaka-template-desktop, krizaka-template-web.

Same-day rollout (security rules): security-scan, commit-trailers-required, ci-commit-identity, scorecard, dependabot-config, turnstile-server-side, email-verification, main-protected, org-secret-scoped, token-permissions. The other rules are reported here, never fanned out.

### Family versions

| repo | family versions | behind |
|---|---|---|
| .github | @krizaka/org 1.13.0, @krizaka/architecture 0.4.0 | @krizaka/org 1.13.0 → 1.14.1 |
| folioviv | @krizaka/app-client 0.3.2, @krizaka/config 0.29.3, @krizaka/discovery 0.1.4, @krizaka/i18n 0.2.9, @krizaka/icons 0.11.0, @krizaka/intl 0.4.1, @krizaka/query 0.4.0, @krizaka/tokens 5.10.0, @krizaka/ui 5.10.0, @krizaka/api-keys 0.3.1, @krizaka/auth 0.14.0, @krizaka/brief 0.1.1, @krizaka/charts 1.0.3, @krizaka/email 1.2.3, @krizaka/email-verification 0.1.1, @krizaka/fonts 0.5.4, @krizaka/org 1.2.0, @krizaka/organize 0.5.1, @krizaka/payments 0.7.2, @krizaka/privacy 0.2.4, @krizaka/rate-limit 0.3.1, @krizaka/realtime 0.2.2, @krizaka/settings 0.7.0, @krizaka/storage 0.11.4, @krizaka/tailwind 5.10.0, @krizaka/webhooks 0.3.4, @krizaka/a11y-audit 0.2.0, @krizaka/page-audit 0.8.1, @krizaka/db 0.3.1 | @krizaka/icons 0.11.0 → 0.12.0, @krizaka/api-keys 0.3.1 → 0.3.2, @krizaka/auth 0.14.0 → 0.14.1, @krizaka/brief 0.1.1 → 0.1.2, @krizaka/charts 1.0.3 → 1.1.0, @krizaka/org 1.2.0 → 1.14.1, @krizaka/organize 0.5.1 → 0.6.0, @krizaka/payments 0.7.2 → 0.8.0, @krizaka/privacy 0.2.4 → 0.2.5, @krizaka/settings 0.7.0 → 0.7.1, @krizaka/storage 0.11.4 → 0.14.0, @krizaka/webhooks 0.3.4 → 0.3.6, @krizaka/page-audit 0.8.1 → 0.8.3 |
| kridoc | @krizaka/api-keys 0.3.2, @krizaka/audit 0.1.8, @krizaka/auth 0.14.0, @krizaka/config 0.25.0, @krizaka/db 0.3.1, @krizaka/fonts 0.5.4, @krizaka/i18n 0.2.4, @krizaka/icons 0.11.0, @krizaka/org 1.12.0, @krizaka/query 0.3.0, @krizaka/rate-limit 0.3.1, @krizaka/settings 0.7.1, @krizaka/storage 0.13.0, @krizaka/tailwind 5.4.1, @krizaka/time 0.2.0, @krizaka/tokens 5.4.1, @krizaka/ui 5.4.1 | @krizaka/auth 0.14.0 → 0.14.1, @krizaka/config 0.25.0 → 0.29.3, @krizaka/i18n 0.2.4 → 0.2.9, @krizaka/icons 0.11.0 → 0.12.0, @krizaka/org 1.12.0 → 1.14.1, @krizaka/query 0.3.0 → 0.4.0, @krizaka/storage 0.13.0 → 0.14.0, @krizaka/tailwind 5.4.1 → 5.11.0, @krizaka/tokens 5.4.1 → 5.11.0, @krizaka/ui 5.4.1 → 5.11.0 |
| krizaka-agents | @krizaka/config 0.29.3, @krizaka/fonts 0.5.4, @krizaka/query 0.4.0, @krizaka/tailwind 5.9.1, @krizaka/tokens 5.9.1, @krizaka/ui 5.9.1 | @krizaka/tailwind 5.9.1 → 5.11.0, @krizaka/tokens 5.9.1 → 5.11.0, @krizaka/ui 5.9.1 → 5.11.0 |
| krizaka-agents-site | @krizaka/fonts 0.5.4, @krizaka/icons 0.11.0, @krizaka/org 1.14.1, @krizaka/tailwind 5.3.3, @krizaka/tokens 5.3.3, @krizaka/ui 5.3.3 | @krizaka/icons 0.11.0 → 0.12.0, @krizaka/tailwind 5.3.3 → 5.11.0, @krizaka/tokens 5.3.3 → 5.11.0, @krizaka/ui 5.3.3 → 5.11.0 |
| krizaka-blog | @krizaka/architecture 0.3.0, @krizaka/charts 1.1.0, @krizaka/config 0.10.0, @krizaka/email 1.2.3, @krizaka/fonts 0.5.4, @krizaka/i18n 0.2.9, @krizaka/icons 0.12.0, @krizaka/org 1.13.0, @krizaka/query 0.4.0, @krizaka/rate-limit 0.2.0, @krizaka/tailwind 5.10.0, @krizaka/tokens 5.10.0, @krizaka/ui 5.10.0 | @krizaka/architecture 0.3.0 → 0.4.0, @krizaka/config 0.10.0 → 0.29.3, @krizaka/org 1.13.0 → 1.14.1, @krizaka/rate-limit 0.2.0 → 0.3.1 |
| krizaka-com | @krizaka/a11y-audit 0.2.0, @krizaka/charts 1.1.0, @krizaka/config 0.29.3, @krizaka/discovery 0.1.4, @krizaka/email-verification 0.1.1, @krizaka/fonts 0.5.4, @krizaka/i18n 0.2.9, @krizaka/icons 0.12.0, @krizaka/org 1.14.1, @krizaka/query 0.4.0, @krizaka/rate-limit 0.3.1, @krizaka/tailwind 5.10.0, @krizaka/time 0.2.0, @krizaka/tokens 5.10.0, @krizaka/ui 5.10.0, @krizaka/visits 0.1.0 | @krizaka/visits 0.1.0 → 0.3.0 |
| krizaka-coming-soon | @krizaka/config 0.29.3, @krizaka/fonts 0.5.4, @krizaka/i18n 0.2.9, @krizaka/org 1.14.1, @krizaka/query 0.3.1, @krizaka/tailwind 5.3.0, @krizaka/tokens 5.3.0, @krizaka/ui 5.3.0 | @krizaka/query 0.3.1 → 0.4.0, @krizaka/tailwind 5.3.0 → 5.11.0, @krizaka/tokens 5.3.0 → 5.11.0, @krizaka/ui 5.3.0 → 5.11.0 |
| krizaka-infra | @krizaka/db 0.3.1, @krizaka/visits 0.2.0 | @krizaka/visits 0.2.0 → 0.3.0 |
| krizaka-java | @krizaka/config 0.25.0, @krizaka/fonts 0.5.4, @krizaka/i18n 0.2.9, @krizaka/icons 0.12.0, @krizaka/org 1.14.0, @krizaka/query 0.4.0, @krizaka/tailwind 5.10.0, @krizaka/tokens 5.10.0, @krizaka/ui 5.10.0, krizaka-parent 0.19.7 | @krizaka/config 0.25.0 → 0.29.3, @krizaka/org 1.14.0 → 1.14.1 |
| krizaka-lab | @krizaka/charts 1.1.0, @krizaka/config 0.17.0, @krizaka/fonts 0.5.4, @krizaka/i18n 0.2.9, @krizaka/icons 0.12.0, @krizaka/query 0.4.0, @krizaka/tailwind 5.10.0, @krizaka/tokens 5.10.0, @krizaka/ui 5.10.0 | @krizaka/config 0.17.0 → 0.29.3 |
| krizaka-social | @krizaka/org 1.14.1 | current |
| krizaka-ts | @krizaka/intl 0.4.1, @krizaka/ui 5.10.0, @krizaka/a11y-audit 0.2.0, @krizaka/config 0.4.0, @krizaka/fonts 0.5.4, @krizaka/i18n 0.2.9, @krizaka/icons 0.12.0, @krizaka/org 1.14.0, @krizaka/query 0.4.0, @krizaka/tailwind 5.10.0, @krizaka/tokens 5.10.0 | @krizaka/config 0.4.0 → 0.29.3, @krizaka/org 1.14.0 → 1.14.1 |
| krizaka-ui | @krizaka/config 0.29.3, @krizaka/org 1.1.0, @krizaka/ui-builder 0.4.0, @krizaka/architecture 0.3.0, @krizaka/organize 0.4.0, @krizaka/query 0.4.0, @krizaka/tailwind 5.11.0 | @krizaka/org 1.1.0 → 1.14.1, @krizaka/ui-builder 0.4.0 → 0.4.2, @krizaka/architecture 0.3.0 → 0.4.0, @krizaka/organize 0.4.0 → 0.6.0 |
| sovkora | @krizaka/config 0.22.0, @krizaka/i18n 0.2.7, @krizaka/icons 0.5.1, @krizaka/orazaka-design-system 3.4.0, @krizaka/org 0.7.0, @krizaka/query 0.3.0, @krizaka/tailwind 5.3.0, @krizaka/tokens 3.30.0, @krizaka/ui 4.0.0, @krizaka/app-config 0.2.2, @krizaka/charts 0.8.0, @krizaka/discovery 0.1.0, @krizaka/intl 0.4.1, @krizaka/orazaka-shared 1.4.0, @krizaka/a11y-audit 0.2.0, @krizaka/auth 0.13.1, @krizaka/fonts 0.5.3, @krizaka/page-audit 0.8.0, @krizaka/settings 0.5.2, @krizaka/storage 0.11.1 | @krizaka/config 0.22.0 → 0.29.3, @krizaka/i18n 0.2.7 → 0.2.9, @krizaka/icons 0.5.1 → 0.12.0, @krizaka/org 0.7.0 → 1.14.1, @krizaka/query 0.3.0 → 0.4.0, @krizaka/tailwind 5.3.0 → 5.11.0, @krizaka/tokens 3.30.0 → 5.11.0, @krizaka/ui 4.0.0 → 5.11.0, @krizaka/app-config 0.2.2 → 0.2.3, @krizaka/charts 0.8.0 → 1.1.0, @krizaka/discovery 0.1.0 → 0.1.4, @krizaka/orazaka-shared 1.4.0 → 1.5.0, @krizaka/auth 0.13.1 → 0.14.1, @krizaka/fonts 0.5.3 → 0.5.4, @krizaka/page-audit 0.8.0 → 0.8.3, @krizaka/settings 0.5.2 → 0.7.1, @krizaka/storage 0.11.1 → 0.14.0 |
| verikora | @krizaka/app-client 0.3.2, @krizaka/app-desktop 0.1.3, @krizaka/i18n 0.2.9, @krizaka/icons 0.12.0, @krizaka/query 0.4.0, @krizaka/tailwind 5.10.0, @krizaka/tokens 5.10.0, @krizaka/ui 5.10.0, @krizaka/app-config 0.2.3, @krizaka/config 0.29.2, @krizaka/discovery 0.1.4, @krizaka/api-keys 0.3.1, @krizaka/audit 0.1.7, @krizaka/auth 0.14.0, @krizaka/brief 0.1.1, @krizaka/charts 1.1.0, @krizaka/contract 0.1.0, @krizaka/coupons 0.1.5, @krizaka/credits 0.1.5, @krizaka/db 0.3.1, @krizaka/email 1.2.3, @krizaka/fonts 0.5.4, @krizaka/intl 0.4.1, @krizaka/org 1.6.0, @krizaka/organize 0.6.0, @krizaka/payments 0.7.2, @krizaka/privacy 0.2.4, @krizaka/rate-limit 0.3.1, @krizaka/settings 0.7.0, @krizaka/sovkora-client 1.0.0, @krizaka/storage 0.12.0, @krizaka/time 0.2.0, @krizaka/webhooks 0.3.4, @krizaka/a11y-audit 0.2.0, @krizaka/page-audit 0.8.2 | @krizaka/config 0.29.2 → 0.29.3, @krizaka/api-keys 0.3.1 → 0.3.2, @krizaka/audit 0.1.7 → 0.1.8, @krizaka/auth 0.14.0 → 0.14.1, @krizaka/brief 0.1.1 → 0.1.2, @krizaka/coupons 0.1.5 → 0.1.6, @krizaka/credits 0.1.5 → 0.1.6, @krizaka/org 1.6.0 → 1.14.1, @krizaka/payments 0.7.2 → 0.8.0, @krizaka/privacy 0.2.4 → 0.2.5, @krizaka/settings 0.7.0 → 0.7.1, @krizaka/sovkora-client 1.0.0 → 1.2.0, @krizaka/storage 0.12.0 → 0.14.0, @krizaka/webhooks 0.3.4 → 0.3.6, @krizaka/page-audit 0.8.2 → 0.8.3 |
| krizaka-template | @krizaka/config 0.17.0, @krizaka/app-client 0.1.0, @krizaka/app-desktop 0.1.0, @krizaka/i18n 0.2.1, @krizaka/icons 0.5.1, @krizaka/tailwind 3.46.0, @krizaka/tokens 3.30.0, @krizaka/ui 3.30.0, @krizaka/intl 0.2.1, @krizaka/pacer 0.2.0, @krizaka/fonts 0.4.0 | @krizaka/config 0.17.0 → 0.29.3, @krizaka/app-client 0.1.0 → 0.3.2, @krizaka/app-desktop 0.1.0 → 0.1.3, @krizaka/i18n 0.2.1 → 0.2.9, @krizaka/icons 0.5.1 → 0.12.0, @krizaka/tailwind 3.46.0 → 5.11.0, @krizaka/tokens 3.30.0 → 5.11.0, @krizaka/ui 3.30.0 → 5.11.0, @krizaka/intl 0.2.1 → 0.4.1, @krizaka/pacer 0.2.0 → 0.2.2, @krizaka/fonts 0.4.0 → 0.5.4 |
