# CI and deploy — one pipeline, one tool (epic [#113](https://github.com/krizaka/.github/issues/113))

<!-- summary: One shared, versioned pipeline for every repository, one required check, and one deploy tool with live checks and a rollback note. -->

<!-- intro:start -->
Krizaka runs **one pipeline, not forty**. A repository's CI is a few lines that call a shared, versioned workflow (`node-ci`, `maven`, `python-ci`, `expo-ci`, or the one-line build pack `krizaka-ci`) pinned by commit SHA. Every run ends in one always-reporting check, `ci / CI gate`; a docs-only change skips the heavy jobs and still turns green. Deploys go through one tool, `krizaka-deploy`, which refuses a wrong DigitalOcean team, a wrong indexing setting or a spec that would silently delete live variables, and prints the rollback target before it changes anything.

What we ask of a change before it reaches `main`: the quality gate of SonarCloud (a CI analysis, with test coverage), CodeQL, a secret scan (gitleaks) and a workflow audit (zizmor) that also run in a pre-commit hook, and strict up-to-date branches, with a merge queue rolling out repository by repository. A fix ships with the guard that would have caught it. Images are built and published only after the merge, from the production branch.

Releases are trains, not hand work: changesets for the npm packages, release-please for the sites, npm publishing through OIDC trusted publishing with provenance (the long-lived token fallback is being retired), Maven Central artifacts signed with OpenPGP.

- One reusable pipeline per stack, pinned by SHA, one required check
- SonarCloud CI analysis with coverage; CodeQL, gitleaks and zizmor alongside
- Merge queue and strict branches, so `main` never goes red from a stale base
- Shared guards: ratchets, ArchUnit, PMD and SpotBugs, the page audit
- Trusted publishing and provenance; release-please and changesets trains
- One deploy tool with live checks and a rollback note
<!-- intro:end -->

Thirty-nine repositories used to carry a near-identical CI, and each deploy lesson lived in one repository or in a rule. Two shared pieces
now hold them, released from this repository with one tag (`v1`, then `v1.x.y`). Repositories pin the **commit SHA** of a release
(`uses: krizaka/.github/.github/workflows/node-ci.yml@<sha> # v1.0.0`), as the supply-chain standard asks; Dependabot moves the pin.

## Reusable CI — `node-ci.yml`, `maven.yml`

A repository's `ci.yml` keeps its triggers, its `concurrency` and a read-only `permissions`, and calls the workflow:

```yaml
jobs:
  ci:
    permissions: { contents: read, actions: read }  # actions: read: the merge queue reuses a proven pull-request run's coverage (krizaka-internal#4840)
    uses: krizaka/.github/.github/workflows/node-ci.yml@<sha> # v1.0.0
    with:
      package-manager: pnpm
      typecheck-script: typecheck
```

| Job | What it does |
| :--- | :--- |
| `changes` | The [`changes.yml`](../../.github/workflows/changes.yml) gate: a docs-only change skips the heavy jobs. In the merge queue, an entry whose tree is the very tree a green pull-request run of the same workflow tested (the pull request up to date with main, alone in its group) skips them too: the required checks still report, and main moved, several pull requests in the group, no green run or an API error run in full ([krizaka-internal#4840](https://github.com/krizaka/krizaka-internal/issues/4840); `reuse-pr-run: false` opts out; public repositories only, a private one cannot list runs with `contents: read`). Security scans are separate workflows and always run. A caller with SonarCloud must not let the light scan take such an entry (no coverage: the full queue gate fails); its Sonar job runs on the `proven-run` output with that run's coverage artifact (`actions/download-artifact` with `run-id`, `actions: read` on that job). **Fail-open**: the heavy jobs run unless the gate answered exactly `false`. |
| `verify` | Checkout, install (npm / pnpm store cached), lint, typecheck, tests, build (`.next/cache` restored), optional PostgreSQL, optional Playwright (browsers cached), a repository script after the build. Java: JDK + `~/.m2` cache, `mvnw verify`, OpenRewrite dry run. |
| `container` | (node, optional) **After `verify`**: no image is built when lint or tests fail. `docker build` (loaded into the runner, never pushed), a Trivy scan that **fails on a fixable HIGH or CRITICAL finding** (accepted exceptions live in the repository's `.trivyignore.yaml`: id, statement, `expired_at`), a CycloneDX SBOM artifact, then a repository smoke script against the image. |
| `sonar` | (optional, `sonar: true`) **After `verify`**: the SonarCloud **CI analysis**, with the coverage the test leg uploaded (lcov, JaCoCo, `coverage.xml`), and the quality gate awaited (`sonar.qualitygate.wait`). On a pull request only the Security rating blocks (`scripts/sonar-gate.mjs` reads the gate; reliability, maintainability, coverage and duplication warn, rules review of 2026-11-05); on main, in the merge queue and for the release the full gate fails: A/A/A stays the target before production. `SONAR_TOKEN` is the org secret, passed as `secrets: SONAR_TOKEN`, never printed. The project's automatic analysis is switched off only once this job is green, so a repository is never left unanalysed. With `sonar: true`, a missing coverage report fails the collect step (it names the expected paths); a repository with nothing to cover says so with `sonar-no-coverage-reason: "<why>"` (printed in the job summary), never by omission. |
| `gate` | **Always reports.** Aggregates verify, duplication, e2e, container and sonar. Red on a failure, a cancellation, or a heavy job skipped without the gate's `false`; green otherwise. One required check, `ci / CI gate`, covers the pipeline. |

### The jobs, read from the workflows

Generated from `.github/workflows/*.yml` by `scripts/gen-docs.mjs` (a change to a workflow that is not reflected here fails the « docs are current » check; regenerate, never hand-edit).

<!-- gen:ci-jobs:start -->
| Workflow | For | Job | Name (the check) | Needs |
| :--- | :--- | :--- | :--- | :--- |
| `node-ci.yml` | Next.js, Node, monorepos | `changes` | Changed files | — |
| `node-ci.yml` | Next.js, Node, monorepos | `docker-changes` | Changed Docker files | — |
| `node-ci.yml` | Next.js, Node, monorepos | `ui-changes` | Changed UI files | — |
| `node-ci.yml` | Next.js, Node, monorepos | `plan` | Plan | — |
| `node-ci.yml` | Next.js, Node, monorepos | `verify` | one check per matrix leg | `changes`, `plan` |
| `node-ci.yml` | Next.js, Node, monorepos | `e2e` | one check per matrix leg | `changes`, `ui-changes`, `plan` |
| `node-ci.yml` | Next.js, Node, monorepos | `duplication` | Duplicate code | `changes` |
| `node-ci.yml` | Next.js, Node, monorepos | `container` | Container image | `changes`, `docker-changes`, `verify` |
| `node-ci.yml` | Next.js, Node, monorepos | `guard` | Fix needs a guard | — |
| `node-ci.yml` | Next.js, Node, monorepos | `sonar-light` | SonarCloud (docs only) | `changes` |
| `node-ci.yml` | Next.js, Node, monorepos | `sonar` | SonarCloud | `changes`, `verify` |
| `node-ci.yml` | Next.js, Node, monorepos | `gate` | CI gate | `changes`, `ui-changes`, `docker-changes`, `plan`, `verify`, `e2e`, `duplication`, `container`, `sonar`, `sonar-light`, `guard` |
| `maven.yml` | JVM repositories | `changes` | — | — |
| `maven.yml` | JVM repositories | `verify` | Verify (tests, javadoc, sources) | `changes` |
| `maven.yml` | JVM repositories | `duplication` | Duplicate code | `changes` |
| `maven.yml` | JVM repositories | `sonar-light` | SonarCloud (docs only) | `changes` |
| `maven.yml` | JVM repositories | `sonar` | SonarCloud | `changes`, `verify` |
| `maven.yml` | JVM repositories | `gate` | CI gate | `changes`, `verify`, `sonar`, `sonar-light` |
| `maven.yml` | JVM repositories | `registry` | Registry | `verify` |
| `maven.yml` | JVM repositories | `sign-release` | Build and sign the release | `verify`, `registry` |
| `maven.yml` | JVM repositories | `publish-release` | Publish to our artifact repository | `sign-release` |
| `expo-ci.yml` | Expo apps | `changes` | Changed files | — |
| `expo-ci.yml` | Expo apps | `checks` | one check per matrix leg | `changes` |
| `expo-ci.yml` | Expo apps | `eas` | EAS build (tag) | `changes`, `checks` |
| `expo-ci.yml` | Expo apps | `gate` | CI gate | `changes`, `checks`, `eas` |
| `python-ci.yml` | workers, scripts | `changes` | Changed files | — |
| `python-ci.yml` | workers, scripts | `checks` | one check per matrix leg | `changes` |
| `python-ci.yml` | workers, scripts | `sonar` | SonarCloud | `changes`, `checks` |
| `python-ci.yml` | workers, scripts | `gate` | CI gate | `changes`, `checks`, `sonar` |
<!-- gen:ci-jobs:end -->

## Gates before the merge (2026-10-27)

- **Merge queue.** Verified on krizaka-ts: a CI analysis of SonarCloud also reports on `gh-readonly-queue/main/...` branches, and the `changes` gate reads a queue entry against its base. It is rolling out repository by repository ([guards.md §2.1](guards.md)). Until a repository joins, **strict up-to-date branches** are on (`required_status_checks.strict`).
- **Coverage goes to Sonar.** The test leg uploads lcov, JaCoCo or `coverage.xml`; the `sonar` job imports it and waits for the gate.
- **Each CI scan carries a project version** (`ci-<run number>`), so Sonar's new-code period « previous version » is the change since the last analysis, not the whole history; legacy findings stay visible but do not turn the gate red.
- **A fix needs a guard.** The `guard` job of `node-ci` refuses a `fix` PR with no test, rule, audit or lowered ratchet (`guard-paths.json`; label `guard-exempt` plus a `Guard exemption:` line). Its sibling, **a feat needs its e2e** (Playwright, Maestro), is specified in [#344](https://github.com/krizaka/.github/issues/344) and not yet enforced.
- **Secrets and workflows.** `security-scan.yml` runs gitleaks and zizmor on every PR, and the same two run as pre-commit hooks ([secrets-and-workflows.md](secrets-and-workflows.md)). Both are required checks on repositories that adopted them.
- **Every commit carries our identity** ([krizaka-internal#5903](https://github.com/krizaka/krizaka-internal/issues/5903)). `Security scan / commit trailers` (author, committer and co-authors in [`commit-identities.json`](../../scripts/commit-identities.json)) is a required check on main of every repository that calls `security-scan.yml` (rule `commit-trailers-required`). A workflow step that commits sets `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL`, `GIT_COMMITTER_NAME` and `GIT_COMMITTER_EMAIL` in its `env:` to a bot of that file: git reads them before `-c user.email=…` or any config, so nothing a tool passes changes the identity (rule `ci-commit-identity`).
- **Shared rule sets** ([guards.md §3](guards.md)): `@krizaka/config` (ESLint with sonarjs and cognitive-complexity, ast-grep, dependency-cruiser, the ratchets), `@krizaka/page-audit` (overflow, overlap, contrast, both themes), ArchUnit rules in `krizaka-test-support`, and PMD and SpotBugs in `krizaka-parent`. A repository consumes them; nothing is copied.

### Required checks and merge queue, read from GitHub

Generated by the scheduled `docs-current` workflow (`node scripts/gen-docs.mjs --remote`) from the branch protection and the rulesets of each public repository; it opens a pull request when one changes.

<!-- gen:required-checks:start -->
| Repository | Required checks on main | Strict | Merge queue |
| :--- | :--- | :--- | :--- |
| `.github` | `SonarCloud Code Analysis`, `CI gate` | yes | no |
| `folioviv` | `ci / CI gate`, `SonarCloud Code Analysis`, `mobile-e2e / gate`, `Security scan / gitleaks (secrets)`, `Security scan / zizmor (workflows)`, `visual / Visual regression`, `journeys / gate` | no | yes |
| `kridoc` | `Lint · Typecheck · Tests · Build`, `Security scan / gitleaks (secrets)`, `Security scan / zizmor (workflows)`, `SonarCloud Code Analysis` | yes | no |
| `krizaka-agents-site` | — | ? | no |
| `krizaka-blog` | `Lint, tests, build`, `SonarCloud Code Analysis`, `Security scan / gitleaks (secrets)` | yes | no |
| `krizaka-com` | `ci / CI gate`, `SonarCloud Code Analysis`, `Security scan / gitleaks (secrets)`, `Security scan / zizmor (workflows)` | no | yes |
| `krizaka-java` | `maven / Verify (tests, javadoc, sources)`, `Static site`, `SonarCloud Code Analysis`, `Security scan / gitleaks (secrets)`, `Security scan / zizmor (workflows)` | yes | no |
| `krizaka-lab` | `Typecheck, build, test`, `SonarCloud Code Analysis`, `Security scan / gitleaks (secrets)`, `Security scan / zizmor (workflows)`, `Security scan / commit trailers` | yes | no |
| `krizaka-rust` | `Security scan / gitleaks (secrets)`, `Security scan / zizmor (workflows)`, `SonarCloud Code Analysis`, `CI gate`, `Security scan / commit trailers` | yes | no |
| `krizaka-template` | `Template CI`, `Security scan / gitleaks (secrets)`, `Security scan / zizmor (workflows)`, `SonarCloud` | yes | yes |
| `krizaka-ts` | `ci / CI gate`, `SonarCloud Code Analysis`, `Security scan / gitleaks (secrets)`, `Security scan / zizmor (workflows)` | yes | yes |
| `krizaka-ui` | `Type-check, test, build`, `Documentation site (ui.krizaka.com)`, `SonarCloud Code Analysis`, `Security scan / gitleaks (secrets)`, `Security scan / zizmor (workflows)`, `Security scan / commit trailers` | no | yes |
| `krizaka-ui-builder` | `ci / CI gate`, `Security scan / gitleaks (secrets)`, `Security scan / zizmor (workflows)`, `ci / SonarCloud`, `Security scan / commit trailers` | yes | yes |
| `sovkora` | `Security scan / gitleaks (secrets)`, `Security scan / zizmor (workflows)`, `SonarCloud Code Analysis`, `workspace`, `python-packs / Python guards`, `python-media / Python guards` | yes | no |
| `verikora` | `ci / CI gate`, `SonarCloud Code Analysis`, `mobile-e2e / gate`, `Security scan / gitleaks (secrets)`, `Security scan / zizmor (workflows)`, `visual / Visual regression` | no | yes |
<!-- gen:required-checks:end -->

### The review gate in the merge queue

A ruleset that requires `review-gate` waits for it on the group a merge queue builds, where the status posted on the pull request's head does not exist.
A repository with a merge queue adds this file as `.github/workflows/review-gate.yml` **before** its main requires the check: red when a pull request of the
group has no `review-gate` success of the agents' app on its head, and when the group cannot be read ([`actions/review-gate`](../../actions/review-gate/action.yml)).
The job keeps this exact name, with no `name:`, `if:` or called workflow: under any other, the queue waits for ever.

```yaml
name: Review gate in the merge queue

on:
  merge_group:

permissions: {}

jobs:
  review-gate:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    permissions:
      contents: read
      pull-requests: read
      statuses: read
    steps:
      - uses: krizaka/.github/actions/review-gate@<sha> # main
```

### Published versions of the shared packages

Generated from the npm registry (`latest`) by the same workflow.

<!-- gen:versions:start -->
| Package | Latest |
| :--- | :--- |
| `@krizaka/config` | 0.29.3 |
| `@krizaka/ui` | 5.11.0 |
| `@krizaka/query` | 0.4.0 |
| `@krizaka/i18n` | 0.2.9 |
| `@krizaka/tokens` | 5.11.0 |
| `@krizaka/tailwind` | 5.11.0 |
| `@krizaka/icons` | 0.12.0 |
| `@krizaka/fonts` | 0.5.4 |
| `@krizaka/charts` | 1.1.0 |
| `@krizaka/email` | 1.2.3 |
<!-- gen:versions:end -->

## Release trains

Packages release from changesets (`krizaka-ui`, `krizaka-ts`): a release PR, then a tagged publish. Sites and apps release through release-please: a release PR, a tag, the production branch, then the deploy. Merges to `main` alone do not deploy. npm publishes from Actions by OIDC with provenance; per package, the *Trusted Publisher* setting names the workflow ([supply-chain.md](supply-chain.md)), after which the token fallback is removed. Maven Central artifacts are signed with OpenPGP by `maven.yml`.

**CodeQL stays outside the workflow**, a separate, parallel, required check (default setup + the ruleset): it scans the source and needs neither the build nor the tests, so in parallel it gives the fastest feedback. SonarCloud moved in because coverage only comes from a CI analysis (automatic analysis cannot import it). **Images are published only after the merge**: PR images are never pushed; the deploy builds from the production branch (`krizaka-deploy`, force-rebuild), so only code that passed every required check ships.

Every job has a timeout, every action is pinned by SHA, the token is `contents: read`. The unit tests of the gate verdict are
`tests/ci-workflows.test.mjs`; `selftest-ci.yml` runs both workflows on the fixtures of `tests/fixtures/` and proves that a relevant
change runs the jobs and an irrelevant one skips them while the gate stays green.

**Required checks.** GitHub names a reusable workflow's checks `<caller job> / <job>`. A repository whose protection still requires `Build & Validate`
keeps that name with a three-line shim job (see the header of `node-ci.yml`); once the protection requires `ci / CI gate`, the shim goes.

**The `ignore` expression.** Keep out of it every file a test reads (a README whose env table is checked, `AGENTS.md` read by a lint, `content/`).
The default only skips the files that no test or build can read: changesets, licence and policy text, issue and PR templates.

### v1.3 — parallel, sharded, per technology (CI-CARBURE, [#113](https://github.com/krizaka/.github/issues/113))

| Workflow | For | What it adds |
| :--- | :--- | :--- |
| `node-ci.yml` | Next.js, Node, monorepos | **Merge queue**: an entry proven by a green pull-request run (`proven-run`) skips verify, e2e and duplication; its `sonar` job runs on that run's coverage (`actions: read` on the job, so every caller grants `actions: read` on its `ci:` job) and the `container` job still builds and Trivy-scans the image (`docker-changes` has `reuse-pr-run: false`). `parallel: true`: lint, typecheck, test and build are **side by side** legs (each installs from the npm / pnpm cache) instead of one serial job. `turbo-cache: true`: `.turbo` restored and saved. `e2e-script` + `e2e-shards` (1 to 8) + `e2e-relevant`: Playwright runs as **shards in parallel**, and **only when a changed file matches `e2e-relevant`** (the UI files; a second `changes.yml` call). The gate stays one check, `ci / CI gate`. |
| `expo-ci.yml` | Expo apps | lint, typecheck and test side by side; the **EAS build exists only on a `v*` tag** and when `eas-profile` is set (official `expo/expo-github-action`, secret `EXPO_TOKEN`). |
| `mobile-e2e.yml` | Expo apps with `.maestro/` flows | Builds a self-contained x86_64 Android APK (prebuild + Gradle), boots an emulator with KVM (SHA-pinned action), installs the pinned, sha256-checked Maestro CLI and runs the flows; screenshots, screen recording and JUnit report are artifacts. `setup-command` starts a backend and seeds the demo account (persona « Eric », masked credentials). The required check is **`mobile-e2e / gate`** (caller job named `mobile-e2e`), required on main after three green runs in a row; a flaky flow is fixed or tagged `manual` with an issue, never deleted. A capture is a proof: after the flows, every `takeScreenshot` name of the selected flows (tags applied, sub-flows included) must have its PNG, or the job fails and names it; the job summary lists them; no image baseline is kept. Inputs `retention-days` (default 90) and `animations` (default `false`; `true` leaves the three Android scales at 1 and the emulator runner's `disable-animations` off, for showcases only). Input `ios` (default `false`): a second job on a hosted Mac (`macos-latest`) that builds an unsigned simulator app (Expo prebuild, Xcode 26 or later), runs the flows of `ios-include-tags` (`ios-setup-command` is empty by default; the Android Postgres setup is not reused), then the same capture check, and uploads the artifact `maestro-e2e-ios`; it runs on main and on PRs labelled `ios`, never on a merge-queue entry, and is not part of `gate` nor a required check until it has been green on main for a while; Xcode 27 simulators need Maestro 2.12.0 and its new sha256 ([#241](https://github.com/krizaka/.github/issues/241)). |
| `python-ci.yml` | workers, scripts | `pip` (setup-python wheel cache) or `uv` (setup-uv cache); lint and test side by side; `pytest -n auto` (pytest-xdist). |

All of them: the `changes.yml` gate (fail-open), an always-reporting `gate`, `contents: read`, a timeout per job, actions pinned by SHA
(Dependabot's `github-actions` group moves the SHAs of the actions here **once**; a caller only moves the pin of this repository's release).
`concurrency` with `cancel-in-progress` on pull requests stays in the caller's `ci.yml` (a reusable workflow cannot cancel its caller's runs):

```yaml
concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}
```

`paths` filters are replaced by the gate (a path filter on a required check leaves it pending forever; the gate reports « skipped » instead).

## The build pack — `krizaka-ci.yml` (v2, slice 1)

One line for a repository; the pack detects the stack and runs the right pipeline:

```yaml
jobs:
  ci:
    uses: krizaka/.github/.github/workflows/krizaka-ci.yml@<sha> # main
```

(The commit is pinned, as the supply-chain standard asks, and the pack reads no secret. A `v2` tag is cut after review.)
Jobs: `detect` (the stack, a few seconds) → `changes` (the same `changes.yml` gate, fail-open, with the stack's paths) →
`verify` → `CI gate` (always reports; red when no stack is found or `.krizaka/ci.json` is invalid). The required check is
`ci / CI gate`. Inputs: `working-directory` (default `.`), `timeout-minutes` (default: the stack's).

### Detection order (`actions/detect`)

The first match wins, in the caller's checkout (`working-directory`):

| # | Stack | When | Pipeline | Timeout |
| --: | :--- | :--- | :--- | --: |
| 1 | `maven` | `pom.xml` | Java 21 (Temurin, `~/.m2` cached), Spotless check and OpenRewrite dry run (when the pom names them or inherits `krizaka-parent`/`sovkora-*`; `"rewrite": false` opts out), `mvnw`/`mvn verify`. | 45 |
| 2 | `blog` | `package.json` **and** MDX under `content/` | The Node pipeline. | 25 |
| 3 | `node` | `pnpm-workspace.yaml` or `package.json` | `node-ci.yml`'s: npm or pnpm (from the lockfile), lint, quality scripts that exist (depcruise, ast-grep, ratchets), typecheck, test, build, a container image when there is a `Dockerfile`, the after-build script; jscpd when `dup-ratchet.json` exists. | 25 |
| 4 | `python` | `pyproject.toml` | Python (uv when `uv.lock` exists, else pip), ruff when configured, `pytest -n auto` when there are tests. | 20 |
| 5 | `iac` | `*.tf` | OpenTofu `fmt -check`, `init -backend=false`, `validate`, `test`. **Never `apply`, never `plan` against real state, never a deploy**: a `run` block without `command = plan` makes `tofu test` refuse to start. | 15 |

The blog is checked **before** plain Node, not last as listed in the epic: every Krizaka blog is a Next.js app, so an
MDX `content/` folder only tells a blog apart from another Node repository; MDX alone is "no stack detected".

The steps are composite actions in [`actions/`](../../actions), so `node-ci.yml` and the pack run the same code:
`setup` (toolchains, caches, `.krizaka/ci.json` env, PostgreSQL, install), `quality`, `test`, `build` (the build script,
then a buildx image when there is a Dockerfile, layers cached, written on main only), `after-build` (Playwright browsers,
the repository's script, `CI_IMAGE` set when an image was built).

### `.krizaka/ci.json` — values, never steps

Optional, in the project folder. Unknown keys are an error ("it never lists steps"); keys starting with `$` are comments.

```json
{
  "$comment": "Read by krizaka-ci.yml (docs/standards/ci-and-deploy.md).",
  "postgres": "pgvector/pgvector:pg17",
  "postgresName": "folioviv",
  "env": { "NEXT_TELEMETRY_DISABLED": "1", "AUTH_URL": "http://localhost:3000" },
  "ignore": "^docs/",
  "afterBuild": "scripts/ci-after-build.sh",
  "playwright": "chromium"
}
```

Keys: `workingDirectory`, `postgres`, `postgresName`, `env`, `ignore`, `relevant`, `afterBuild`, `playwright`, `rewrite`,
`nodeVersion`, `javaVersion`, `pythonVersion`, `timeoutMinutes`. `ignore`/`relevant` replace the stack's defaults of the
`changes` gate.

### Migrating a caller

1. Replace the `jobs:` of `ci.yml` with the three lines above (keep the triggers, `concurrency`, `permissions: contents: read`).
2. Move what the old inputs said into `.krizaka/ci.json` (PostgreSQL, env, after-build, ignore); drop what the pack detects
   (package manager, scripts, Java version).
3. Required checks become `ci / CI gate` (or keep a shim job until protection is switched).
4. `node-ci.yml` callers do not have to move: it keeps its inputs, jobs and check names and runs the same actions.

The pack's own action pins are `@<sha> # main`: after the merge, `node scripts/pin-supply-chain.mjs --refresh` moves them
to main's head, then `v2` is tagged.

### The registry — `repos.json`

One row per repository: `name`, `owner` (product or `krizaka`), `role` (from [repositories.md](repositories.md)), `team`
(the owner until GitHub teams exist — to validate), `kind` (`maven`, `npm`, `app`, `site`, `iac`, `python`, `rust`, `none`),
`deploy` (its apps in `deploy/apps.json`), `archived`, `visibility`, `status` (and `renameTo` / `foldInto`). Generated by
`node scripts/gen-repos.mjs` from the GitHub API, the standard and `deploy/apps.json`, never by hand; the weekly
**Repository registry** workflow runs `--check` and reports drift in its summary (read-only). Repositories the token cannot
see (private) keep what the standard says.

### Renames — `scripts/rename-repo.mjs`

`GITHUB_TOKEN=… node scripts/rename-repo.mjs <from> <to> --dry-run` checks `<from>` in the registry and `<to>` against the
naming checker, then lists every file of the org that names `<from>` (code search, whole-name matches only) and what code
search cannot see (deploy targets, settings). It changes nothing. The real mode is not written yet (TODO in the script).

## `krizaka-deploy` — `deploy/` (CLI)

Located **here** and not in a new repository: the CI workflows and the deploy tool share one release tag and one review path; this repository
already holds the org's shared tooling and standards; a repository of 600 lines would need its own protection, CI and Dependabot for nothing.

A repository adds `.krizaka-deploy.json`:

```json
{
  "app": "folioviv-dev",
  "url": "https://dev.folioviv.com",
  "health": "/api/healthz",
  "indexing": "off",
  "spec": "deploy/digitalocean/app.yaml",
  "product": "folioviv",
  "seoFamily": { "script": "scripts/check-seo-family.mjs" }
}
```

`krizaka-deploy deploy` (locally: `node <this repo>/deploy/bin/krizaka-deploy.mjs deploy`, after `npm ci` in `deploy/`):

1. **Context.** doctl runs with `--context default` only; `DIGITALOCEAN_CONTEXT` or `--context` set to anything else is refused. It also asks `doctl account get`
   and refuses credentials that are not the `Krizaka-team` team (`KRIZAKA_DO_TEAM` overrides the name).
2. **Indexing.** `indexing` is mandatory (`on` for an indexed site, `off` for a noindex one). `APP_SEARCH_INDEXING` is asserted on the live spec, on the file with `--apply`,
   on the merged spec, and on the live spec again after the deployment is ACTIVE. A mismatch is refused. (`"indexingVariable": false` for an app that has no such switch.)
3. **Apply (opt-in, `--apply`).** The repository's spec is completed from the live app so nothing is blanked: a variable without a value keeps the live (encrypted) value; a `__NAME__`
   placeholder or a missing secret comes from `KRIZAKA_SECRET_<NAME>` (CI) or `secret.sh @<product> <NAME>` (local); a live variable the file omits would be deleted and is refused unless
   `--allow-drop KEY`. Secrets are never printed: errors name keys only.
4. **Force-rebuild.** `create-deployment --force-rebuild`, then it waits for ACTIVE (ERROR, CANCELED, SUPERSEDED and a timeout are failures). `--expect-sha` refuses a deployment that built another commit.
   (An apply alone keeps the previous image; and a Dockerfile change needs apply **then** force-rebuild.)
5. **Live checks.** The health URL, `robots.txt` (indexed: no `Disallow: /` and a Sitemap; noindex: `Disallow: /` and a noindex header or meta), and `scripts/check-seo-family.mjs` if configured.

**A static site on GitHub Pages (krizaka-internal#4149).** A docs site calls `pages-site.yml` and keeps no `deploy-pages` job of its own. The `check` job (named `Site build`) runs on `pull_request` and `merge_group`: install, the caller's `test-command`, `build-command`, then it asserts `index.html` and the `expect-files`; it never deploys, and the caller's trigger has no `paths:` filter (a filtered required check stays pending). On a push to `main`, a schedule or a manual run of `main` the same job also uploads the folder (`output-dir`, relative to the repository root) with a `CNAME` (input `cname`) and `/build.json` = `{"commit": GITHUB_SHA}`, and the `deploy` job publishes it (`configure-pages`, `upload-pages-artifact`, `deploy-pages`; `pages: write` and `id-token: write` on that job only, environment `github-pages`, `concurrency: pages`). There is no secret input: Pages deploys with the job's OIDC token. Limits to respect: 1 GB per published site (measured 2026-11-17: ts 39 MiB, java 16 MiB, ui 837 MiB), no custom response header. `deploy: false` turns the deploy off (the self-test, `selftest-ci.yml`, builds the fixture `tests/fixtures/pages-site`). The conformance rule `pages-site-shared-workflow` reports the sites that still carry their own copy; it is not required yet. The caller grants `contents: read, pages: write, id-token: write`.

**After every production deploy of a public site (krizaka/.github#438).** A public site calls `post-deploy.yml` once its deploy is triggered (`on: push` to its deploy branch, or `release` for krizaka-com): it polls the live `version-url` until it holds the new build id (`expect`: no fixed sleep, red when `timeout-minutes` is up), tells IndexNow about the URLs whose sitemap `lastmod` moved since the last submission only (the key is a public input; a noindex site, `indexed: false` or `Disallow: /`, is skipped), runs `check-seo-family.mjs` against the LIVE host with the site's `seo-args`, and on red opens (or comments on) `Post-deploy check failing: <host>` in the calling repository. The script is `scripts/post-deploy.mjs`, tested by `scripts/post-deploy.test.mjs`. krizaka-com and krizaka-blog call it first; the other sites join their next fan-out PR.
6. **Rollback note.** The previous ACTIVE deployment id and commit, printed (and put in the job summary) before anything changes and again on any failure.

`--dry-run` reads everything (guards, live spec, the merge, the live site) and changes nothing. `krizaka-deploy check` runs only the live checks.

In CI, run the CLI with the Krizaka team's DigitalOcean token as a repository secret and `contents: read` (the composite action that wrapped it had no caller and was removed, ADR-026 phase A).
The unit tests (`deploy/tests`) mock doctl and HTTP and cover each guard.

## What it costs and saves (phase 1, measured)

GitHub bills **each job rounded up to a minute**, so a pipeline of small jobs costs more than its seconds. The shared pipeline has a `changes` job
(krizaka-com and the Sovkora repositories already had one), the `gate` job and, while the required checks keep their old names, one shim job per name.
Measured on the pilots, pull-request runs of `ci.yml`: **billed minutes** (sum of jobs rounded up) · **compute** (sum of job seconds) · wall clock.

| Pilot | Code PR, before | Code PR, after | Docs-only PR, before | Docs-only PR, after |
| :--- | :--- | :--- | :--- | :--- |
| sovkora-knowledge-service | 3 min · 146 s · ~190 s | 6 min · 174 s · 184 s | 3 min · ~150 s (everything ran) | 3 min · **13 s** · 19 s |
| folioviv | 5 min · 249 s · 269 s | 8 min · 282 s · 292 s (warm main push: 9 · 315 s) | 5 min · ~250 s (everything ran) | 3 min · **10 s** · 17 s |
| krizaka-com | 8 min · 352 s · 265 s (gate and `.next` cache already there) | 12 min · 452 s · 405 s (includes a check another PR added to the container smoke, +~60 s) | ~1 min · ~5 s (gate already there) | 4 min · **15 s** · 19 s |

What the numbers say, honestly:

- The **seconds** of a code PR do not fall: the Next.js build cache saves ~15–20 s and the Playwright browsers cache ~10 s; PostgreSQL in Docker and the
  gate add about as much. The big costs (tests, the browser checks after the build, the Maven build of the upstreams) are not cache problems.
- The **billed minutes** of a code PR rise by the three small jobs (`changes` where it did not exist, `gate`, one shim per required check).
- A **docs-only PR** stops building: 10–15 s of compute instead of 2.5–4.5 minutes, and a green required check at once.
- The repositories are public: nothing is charged today, but the report that counts minutes counts these.

Two follow-ups remove most of the rise: (1) require `ci / CI gate` instead of the former names and delete the shims (−1 to −2 billed minutes per PR);
(2) take the `changes` decision inside the verify job instead of in a job of its own (−1). A buildx + Actions-cache layer cache for the container job was
tried and removed: 94 s against 77 s for a plain `docker build`, and its export competes with the other caches for the repository's 10 GB.

## Findings the pilots surfaced

- A reusable workflow's **skipped** job shows its raw `name:` expression (`inputs.x`): job names are static.
- `defaults.run.working-directory` applies to the first `run` step, before the checkout: validate inputs after it.
- Repositories' own tests read `ci.yml` (`check:overflow`, `check-motion`): when a step moves to a script, the test reads the script.
- `krizaka-deploy --dry-run --apply` found real drift in `folioviv-dev` (the file lacked the `MEDIA_*` variables, a lowered connection budget and a second allowed address that the live app has): an apply of the file would have deleted or reverted them.
- doctl parses a spec as YAML 1.1, where an unquoted `off` is a boolean: the tool sends JSON.
- A flaky or externally-driven check surfaced on the way (`check-motion` once, `java-redirects` against krizaka-java's guide list, the Dev-preview evidence of `admin.sovkora.com/robots.txt`): the pilots never merged red, and each was fixed or waited for at its source.

## Rolling out

Phase 1 piloted both on `krizaka-com`, `sovkora-knowledge-service` and `folioviv`; the rollout list for the other repositories is in the epic.

## Ingress routes — never one by one (2026-10-21)

- App Platform's `ingress.rules[].match` takes `path` and `authority`, each with `prefix` **or** `exact`. **No regex** (checked 2026-10-21: absent from the app-spec reference; `doctl apps spec validate` answers `unknown field "regex"`; regex exists only in `cors`).
- So a spec keeps **one broad prefix per component** (`/`, plus one sibling-service prefix such as `/api` or `/edge`), and the fine routing — redirects, locale, which page — is done **in the app** with regex or matchers (Next.js `proxy.ts` / `next.config` `redirects` with `source` patterns, Spring path patterns), as tested code.
- `krizaka-deploy` refuses a spec with more than `MAX_PATH_RULES` (3) routing rules (those with a `component`) for one component (`assertIngressRoutes`, run by `deploy --apply`). Redirects of **retired URLs** keep their real 308 in the spec, capped at `MAX_REDIRECT_RULES` (10) per app, all listed there; more than that belongs in the app. Offline, in a repository's CI: `krizaka-deploy routes deploy/…/app.yaml`. Authority-only rules (the apex → www 308) are free.

## This repository's own CI — `CI gate`

The suites of krizaka/.github itself (workflow lint, the CI self-test, the org profile, the registry, the repository names, the roadmap sync, and « docs are current ») were
path-filtered workflows, which cannot be required (a PR outside their paths would wait forever); two PRs merged with a red `test`. They are now
called by [`ci-gate.yml`](../../.github/workflows/ci-gate.yml) on **every** pull request; `scripts/ci-scope.mjs` (tested) decides which apply from the
changed files, read from the base branch so a PR cannot narrow its own checks; a suite that does not apply is skipped, and the job `CI gate` fails
when an applicable one did not succeed. Fail-open: a broken scope runs everything. **Required checks on main: `CI gate` and `SonarCloud Code Analysis`** (CodeQL stays its own).

**Docs are current** ([`docs-current.yml`](../../.github/workflows/docs-current.yml), [#351](https://github.com/krizaka/.github/issues/351)): the fact blocks of the standards (`<!-- gen:<name>:start -->` … `<!-- gen:<name>:end -->`) are written by `node scripts/gen-docs.mjs` from the workflows, `guard-paths.json`, the rulesets and branch protection, and npm. The pull request check regenerates the blocks read from this repository and fails on a difference (fix: regenerate, never hand-edit); a weekly run regenerates the ones read from outside (`--remote`) and opens a pull request when one changed. Converted so far: this page and [guards.md](guards.md); the other standards follow, one pull request each.

## Brand icons follow the brand export (krizaka/.github#388)

A site commits its icons (`sync-brand-icons.mjs`, byte for byte from the CDN) and a `brand-icons` test compares them with the
CDN manifest. When krizaka-ui's `export-brand` changes the brand files, that test would go red in every consumer at its next
unrelated change. So the export tells `krizaka/.github`: krizaka-ui's `release.yml` sends `repository_dispatch` `brand-changed`
after `export-brand --upload`, and `.github/workflows/brand-icons-sync.yml` runs `scripts/brand-icons-fanout.mjs`: for every
active repository of the conformance registry (never a list kept by hand), it runs the repository's own sync script and opens
ONE pull request (`chore/brand-icons-<day>`, the app as author, auto-merge) where the icons drifted. In the same pull request, the
marks shown by the repository's `README.md` files get the version declared by krizaka-ui ([product-readme.md](product-readme.md)).
A repository in sync gets nothing; one without a script of that name, in any folder, has only its READMEs compared. A daily run is the safety net for a lost event; by hand:
`gh workflow run brand-icons-sync.yml -R krizaka/.github` (`-f dry-run=true` only reports). Tested by
`scripts/brand-icons-fanout.test.mjs`.

The marks change in place and the CDN keeps one copy per encoding for 30 days, so the workflow purges them before it compares
(`--purge-list` then [`actions/cdn-purge`](../../actions/cdn-purge/action.yml), secret `MEDIA_ACCOUNT_API_KEY`; nothing is
purged with `dry-run`): `brand/manifest.json` and the icons the consumers fetch. A failed purge ends the run before the
comparison. The script then reads the manifest with `br`, `gzip` and no encoding: while they differ, a real run compares
nothing and ends red (`dry-run` still reports). A consumer that starts to fetch another file or brand is refused until it is
added to `SYNCED` in the script.

## A @krizaka release reaches its consumers (krizaka/.github#388)

The publishers (krizaka-ui, krizaka-ts) send `krizaka-release` to the repositories of `orchestration/release-consumers.json`; each
runs [`bump-krizaka.yml`](../../.github/workflows/bump-krizaka.yml), whose logic is `scripts/krizaka-release.mjs`.

- **One pass catches every late package** (`bump --with-latest`): what the lockfiles hold behind the highest of the payload and npm's
  `latest` moves, in its own folder, whoever published it.
- **A product stays supported on its major while it prepares the next one** (krizaka-internal#8421): the ordinary pull request moves a package to
  the last version of the major in use, the breaking one to npm's `latest` when that is another major. Both may be open at once for the same
  package. For a 0.x version, the minor plays the part of the major. Once the major is on main, the next run of the robot closes the ordinary one.
- **One standing pull request per leg**, rebuilt from the default branch at each release and updated in place: `deps/krizaka` (patches
  and minors, auto-merged on green, or merged by a person, see below) and `deps/krizaka-breaking` (a major or a 0.x minor, labelled `breaking`, waits for its
  migration). The older `deps/krizaka-<hash>` ones are closed as superseded.
- **A release that changes nothing in a standing pull request leaves its commit** (krizaka-internal#8472): when the rebuild gives the same tree on the
  same parent, nothing is pushed, so its checks and its review stand. One in the merge queue, where GitHub refuses a push, is left to land. The run
  says so in both cases, and stays green.
- **A family is named once, and a silence of npm holds all of it** (krizaka-internal#8362): a family is the packages whose npm manifest names
  the same repository. The title says « chore(deps): breaking krizaka-ts 2.0.1, krizaka-ui 6.0.0 »; the body of the commit lists each package,
  where the robot reads back what the branch moves. npm is asked twice, one second apart. When it still does not give the latest version of one
  package, or the list of its versions when a new major awaits it, none of that family moves in this run, in either pull request, and the run says
  so. Otherwise each package goes to its own latest version, also when npm serves the family at two versions.
- **No lockfile is added**: each one a repository has is regenerated by its own manager; one that git does not know after that is removed
  (pnpm writes an empty one at the root of a workspace whose apps keep their own).
- **Work on a bump branch is kept, when in doubt too**. Only two kinds of commit are replaced: the robot's own (exactly its message, never
  amended: author and committer dates equal) and a merge made and signed by GitHub (« Update branch »). Anything else, a merge made on a
  machine included, stops the rebuild, and a notice of the run names the moves held back. The push and the deletion of a closed
  branch both carry the commit that was read: a commit that arrived in between stays, and the run says so. A closed pull request
  keeps its branch when it holds work; if the robot needs that name again, the work moves to `<branch>-kept-<sha8>` first.
  One limit: a conflict solved in GitHub's own web editor looks like « Update branch », so what is typed there is lost at the next
  rebuild. Solve it in a clone.
- **npm unreachable closes nothing**: when one `latest` or one list of versions was not read (`complete=false`), no pull request is closed, and a standing one
  is not rebuilt without a move it already carries. A standing pull request is never rebuilt at a lower version than it carries.

### Is a @krizaka package late? (krizaka-internal#8172)

One function answers, `scripts/krizaka-late.mjs`; the robot, the daily rule `release-propagation`, the tickets below and any other tool read it.
None has its own comparison, delay or list. Another repository or language runs the command and reads its JSON:

```bash
node scripts/krizaka-late.mjs <checkout>   # { "graceDays": 3, "late": [{ folder, package, range, have, scope, latest, family, since, days, grace, overdue }], "unread": [], "skipped": [] }
```

Exit 0; 10 when something is `overdue`; 2, with the reason and no JSON, when the checkout or a lockfile cannot be read. Any other code is a crash
(node answers 1), never « overdue ». It reads the lockfiles git tracks (pnpm, npm), root and nested, both documents of a pnpm 12 lockfile included; one that
names a `@krizaka/*` package and gives no dependency it can read is an error, never « up to date »:

- **What counts**: a direct dependency from outside the workspace, with a range the robot moves (`^x.y.z`, `~x.y.z`, `x.y.z`). A peer does not
  count (its user installs it). Another range (`>=`, a tag, a pre-release) is listed under `skipped`: a rule is never red on what nothing moves.
- **What it misses** (krizaka-internal#8367): the packages of a library repository have one version, so a package gets a new number when only its
  neighbours changed. It is late only when a version it misses changed it: under the others, its CHANGELOG in the repository its npm manifest names
  (`family`) says « No changes in this release. ». A changelog that cannot be read makes it late, like one that names no such version. The robot
  still moves it, so a repository keeps one version per family.
- **One entry per version to take** (krizaka-internal#8421): a package behind on a minor of its major and on a new major has two. `scope` names the robot's
  pull request that answers each: `wave` (`deps/krizaka`), whose `latest` is the last version of the major in use, and `breaking`
  (`deps/krizaka-breaking`), whose `latest` is npm's. A reader keys on the folder, the package and the `scope`.
- **Since when**: the first missed version that changed it, among those the same pull request brings. Three days of grace (`GRACE_DAYS`), a 0.x minor
  included; fourteen when the version to take is a new major (`MAJOR_GRACE_DAYS`). Neither shortens the other.
- **How it is named**: when several packages of one family are late on the same version, the matrix and the ticket say the family once for each pull request,
  « krizaka-ui 5.13.0 → 6.0.0 » (`rowsOf`).
- **npm does not answer**: the package is under `unread`, neither late nor current; the caller says so and blocks nothing.

**The list of consumers** (`orchestration/release-consumers.json`) is generated from the lockfiles of every repository of `repos.json`, the paused
ones included (`scripts/gen-release-consumers.mjs`). `--check` runs every day and fails, naming each repository the list has wrong, with one issue
while it is red; run the script and open a pull request. A repository on the list has the receiver of `workflow-templates/bump-krizaka.yml` (this one: `bump-own-krizaka.yml`),
or its reason in `withoutReceiver`: why no robot moves its packages, and who does. `withoutTicket` holds the reason of a repository whose late packages open
no ticket. `withoutAutoMerge` holds the sites that a merge to `main` puts online by itself: their wave opens, is never armed (one armed before is
disarmed), and waits for a person who has looked at the site (krizaka-internal#8648). Dependabot is the other way in: `dependabot-automerge.yml` arms no
update that holds a Krizaka package, in any repository; a caller runs it at the commit it pins, so a change there reaches it with its next pin update. These three maps are the part of the file written by hand; the
generator keeps them.

**An update nobody can land by itself gets one ticket** (`scripts/krizaka-late-issues.mjs`, daily) in krizaka-internal, in Next, under the product
that owns the repository.

- **It opens** when a late package waits for a person: it is overdue and has no pull request; it is overdue and its pull request has been open for three
  days (one that may break, or patches that never landed); or its pull request holds work and misses a newer version.
- **It closes** when only moves that the robot lands by itself remain: patches and minors, in a repository that has the receiver, neither stuck nor held back.
- **It opens again** only for the same work: one of the packages that wait for a person is written in the closed ticket at the version still installed.
  The next pass then puts it back in Next with its own text. Otherwise a new ticket opens: a new release after the catch-up is new work, and a ticket that
  a merged pull request cites is never taken again.
- **One per repository**: the mark `<!-- krizaka-late:<repo> -->`, alone on its line anywhere in the body, makes a ticket the repository's. A second one is
  closed as a duplicate of the oldest. The ticket of a repository that left the list is closed with a line that says why. A mark inside a code block does not
  count, and one whose name is not in `repos.json` is an error that closes nothing.
- **A ticket written by a person is adopted**: put the two marks in it, the first and `<!-- /krizaka-late:<repo> -->`, each alone on its line, above the first heading. The robot
  writes between them only, in the text read again just before the write; the rest, « Done when » included, stays as it is. A mark removed during the run: nothing is written.
- **A repository can be excused** (`withoutTicket`): nothing opens, its ticket is closed with the reason, and it is still said to be late: in the run, in the
  versions of the matrix with the reason, and red in `release-propagation`.
- It goes back to Next from the Backlog only: a ticket somebody took stays where it is. A repository that was not read whole (an error, a truncated
  tree) has nothing opened nor closed that day.

## Dispatch events have a sender and a listener

Every `repository_dispatch` event an org workflow sends (`event_type`) has a workflow that listens to it (`types:`), and every
listener has a sender; `docs/dispatch-events.json` names the listeners an event must keep (the org profile listens to
`brand-changed`, the changelog to `product-release`). `scripts/dispatch-contract.mjs` reads the workflows of every active repository through the
GitHub API and fails otherwise; the **Dispatch contract** workflow runs it on pull requests, in the merge queue and daily
(krizaka-internal#4080). A new event means: a sender, a listener, and a line in the registry if a listener is mandatory.
