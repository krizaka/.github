# The org policy

<!-- summary: policy.json, the one manifest of how the org runs: why it exists, each value, who reads it, how it changes, what never goes in it. -->

Founder, 2026-11-06: « une seule source de vérité, un seul manifest ». Before, one rule (the open-PR cap) had four values in
four places and five tools bypassed the check on purpose. [policy.json](../../policy.json) at the root of this repository is the
one place; every guard, cron and CI job reads it, and the cockpit shows it
([krizaka-internal#2781](https://github.com/krizaka/krizaka-internal/issues/2781)).

## The files

| File | What it is |
| :-- | :-- |
| [policy.json](../../policy.json) | the values |
| [policy.schema.json](policy.schema.json) | JSON Schema (draft 2020-12): every key described, every object closed (`additionalProperties: false`), numbers bounded, strings a constant or one of a set |
| `scripts/policy.mjs` | the Node reader (CI scripts): validates, fails closed; `node scripts/policy.mjs get train.prCapPerLane` prints one value, `check` validates the file |
| krizaka-agents `tools/policy.py` | the Python reader (the agents' tools): same schema, same verdicts, found through `~/.local/bin/kz-config policy` |

## The values (version 1)

| Key | Value | Meaning | Unit |
| :-- | :-- | :-- | :-- |
| `version` | `1` | the shape of the file; a reader refuses a version it does not know | whole number |
| `train.prCapPerLane` | `5` | the most open pull requests one lane may hold in one repository; a new pull request that would be the next one over fails the `PR cap` check | pull requests, 1 to 10 |
| `train.capScope` | `lane-per-repository` | what the cap counts: the open pull requests of one lane (its `lane:<name>` label) in one repository. A Dependabot pull request without a lane label counts in the lane `dependabot`, any other unlabelled one in the lane `unlabelled` | the only value known today |
| `train.fixMainExempt` | `true` | a `fix(main)` pull request (title `fix(main)` or label `fix-main`) is neither blocked by the cap nor counted in it, so a red main can always be repaired | true or false |
| `observability.provider` | `grafana-cloud` | the vendor behind the consoles: a value, never a name in code or keys | the only value known today |
| `observability.dashboards.enforcement` | `warn` | how `krizaka-dashboards check` (`@krizaka/config`) treats a finding on a deployed repository's reading surfaces: `warn` prints it and passes, `block` fails the push and CI; `block` once every deployed repository is green (ADR-028 §5) | `warn` or `block` |
| `observability.environments.dev.state` | `live` | the dev Grafana stack exists | `live` or `to-create` |
| `observability.environments.dev.console` | the dev stack's origin | **the one place the dev Grafana address is written** (ADR-028 §2). The cockpit, the lane, the provisioning and probe scripts and the onboarding docs read it; a link is this origin plus Grafana's own path (`/d/<uid>`, `/a/…`, `/alerting/list`) | an `https://` origin pinned by `enum` in the schema |
| `observability.environments.prod.state` | `to-create` | the prod stack does not exist: the free tier allows one stack, so a prod stack is the founder's money and account decision (ADR-028, « What the founder decides »). Readers show « à créer »; when it exists, a `console` key is added to the schema and here | `live` or `to-create` |
| `sonar.qualityGate.name` | `Krizaka` | the name of the organization's default SonarCloud quality gate | the only value known today |
| `sonar.qualityGate.conditions.<metric>` | `{ op, error }` | one entry per condition the default gate holds, as `api/qualitygates/list` answers it today (`op` `GT` or `LT`, `error` the threshold as a string). No coverage condition: decision 9 was rolled back (krizaka-internal#3490); re-applying it adds `new_coverage` here and in SonarCloud, and `scripts/sonar-drift.mjs` checks both agree | a metric of the schema, `GT` or `LT` |
| `sonar.privateRepositoryProject` | `private` | a private GitHub repository's SonarCloud project is private (kridoc and krizaka-infra were public until 2026-11-14) | the only value known today |
| `org.actions.allowedActions` | `selected` | which Actions the org's repositories may use (A-14, krizaka-internal#6825). **TO VALIDATE**: the founder decides the target; an org owner applies it | `all`, `local_only` or `selected` |
| `org.actions.githubOwnedAllowed / verifiedAllowed` | `true` / `false` | with `selected`: GitHub's own actions and Marketplace verified creators. **TO VALIDATE** | booleans |
| `org.actions.patternsAllowed` | `none` | with `selected`: the extra allow-list patterns; the check counts the live ones and never prints them. **TO VALIDATE** | `none` (a new list is a founder-reviewed schema change) |
| `org.membersCanCreatePublicRepositories` | `false` | whether members may create public repositories. **TO VALIDATE** | boolean |

Still exempt from the check, and still counted: Dependabot security updates, the repository's one pin PR (`deps/<label>`), the
release PRs. They land the backlog, so the cap never blocks them.

## Who reads it

- CI: `scripts/sonar-drift.mjs` (the `Sonar drift` workflow, daily): the default gate and every project's visibility in SonarCloud against `sonar`, and the repositories' visibility from GitHub; any difference is named and raises the alert `sonar-drift`.
- `scripts/org-settings-drift.mjs` (read-only, three GET requests, `GH_TOKEN` with org admin read): the live org's Actions permissions and public-repository creation against `org`; each difference is one `DRIFT` line, exit 1. It changes nothing: an org owner applies the setting.
- CI: `scripts/pr-cap.mjs` (the `PR cap` check of every product repository, and the scheduled report that keeps the tracking issue — in krizaka/krizaka-internal, alert key `pr-cap`, never in a public repository).
- krizaka-agents tools, through `tools/policy.py`: `kz.PR_CAP` (so `pr-open`, `pr-train.sh`, `train-queue.py`, `infra-retry.py`, `watchdog.py`), `crack-metrics.py`, `lane-dispatch.py`.
- The cockpit: shows the policy and the live open-PR counts against it, and its « Observabilité » block reads `observability` (krizaka-internal#2838).
- `@krizaka/config` `krizaka-dashboards check` reads `observability.dashboards.enforcement` through the hook chain's `readOrgFile` (krizaka-internal#2820); krizaka-infra's provisioning and probe scripts read the consoles (krizaka-internal#2822).

A reader that finds the file missing, not JSON, with an unknown key, a wrong type or a value out of bounds **stops with a message
that names the problem**. It never falls back to a default and never guesses.

## How to change it

1. Open an issue in krizaka-internal saying which value moves and why.
2. A pull request changes `policy.json` (and the schema and this page when a key is added or its meaning moves). `CODEOWNERS`
   asks the founder's review for `policy.json` and `policy.schema.json`.
3. After the merge, the 15-minute pull refreshes the reference copy of this repository, so the agents' tools read the new value;
   CI reads it from the branch it checks out. The cockpit shows the new value.

A new key needs its schema entry first (description with the unit and who reads it, bounds or a set), the test of
`tests/policy.test.mjs` that keeps the schema closed, and a line in the table above.

## What never goes in it

- **Secrets**: no key, token, password. A test fails when a key is named like one (`secret`, `token`, `key`, `password`, `url`).
- **Machine paths and addresses**: those are the local, never committed `krizaka.config.json`, which only points here (its key `policy`). One narrow exception (ADR-028 §2): `observability.environments.<env>.console`, the `https://` origin of an operator console, with no path, no query and no credential, pinned by an `enum` in the schema so a new stack is a schema change the founder reviews. The key-name test still refuses `url`, `token`, `key`, `secret` and `password`.
- **Product display data** (names, status, footer): the app admin settings in the database, not the org policy.
- **Public discovery data** (API URLs, app versions): the org JSON.
- **Free text**: a string value is a constant or one of a fixed set, so the file cannot carry a payload.
- **Kill switches**: they stay local.

## Open next steps (same epic)

Apps and lanes, sessions (models, caps, budgets) and the freeze as data move into this file one step at a time, each with its
schema entry and its docs.
