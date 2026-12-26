# Conformance: a rule reaches every repository (krizaka/.github#393)

An org rule is declared in [`rules.json`](rules.json) with the check that proves it in a repository, and is rolled out to
**every active repository** in the same work. Active = `repos.json` minus archived, `Archive` and `Paused` repositories, which the
matrix lists as out of scope. There are no exceptions.

- **Registry**: `docs/standards/rules.json`, one entry per rule (`id`, `issue`, `applies`, `check`, `fix`). A rule without its check
  or its fix fails `tests/conformance.test.mjs`. Checks: `workflow-calls`, `workflow-matches`, `workflow-forbids`, `workflow-runs-no-tests`, `file-exists`,
  `file-matches`, `manifests-forbid {pattern}` (no manifest, workspace file, submodule list, POM or Gradle file names the pattern),
  `path-forbids {pattern, except}` (no tracked path matches the pattern: `adr-internal` refuses any ADR file outside krizaka-internal, krizaka-internal#3335),
  `versions-current`, `agents-template` (AGENTS.md is rendered from the one template [`agents-template.md`](agents-template.md) (v2, krizaka-internal#4509) by `scripts/agents-md.mjs`: its marker, the six
  headings in order, at most 150 lines, the krizaka-engineering skill linked, every relative link resolves, and `CLAUDE.md` is the one line `@AGENTS.md` or a symlink to AGENTS.md.
  **Report-only**: the rule is not a security rule, so the matrix shows each repository's gap and the daily run stays green; making it blocking (`security: true`, so also fanned out) is krizaka-internal#4517).
- **Deterministic** (founder 2026-11-06, « la matrice doit le prouver d'une façon déterministe », krizaka-internal#2635): each
  repository is read at **one pinned commit** (its default branch SHA, recorded in every cell); every file a check reads is recorded
  with the SHA-256 of what it judged (and the line that matched), a live setting (rulesets, npm) with its URL, HTTP status and
  SHA-256. No judgement, no sampling. A cell is `pass`, `fail`, `unknown` (a fetch error or nothing to read, with its reason: never
  pass, never fail), `manual` (no deterministic check exists yet: never shown as pass) or `n/a`. `tests/conformance.test.mjs` runs the
  matrix twice on a fixture and asserts the same bytes. Per-repo tests a rule requires are found by file name (`path-matches`): the
  name says the rule (`public-no-amount.test.*`, `privacy-officer.test.*`…).
- **The matrix confirms**: a rule holds in a repository only if its cell says `pass`; cite rule id × repo × run date (× commit).
- **Matrix**: `node scripts/conformance.mjs` (repo x rule, pass / fail / unknown / manual / n/a, then the family versions each repository pins). **Daily**
  against main of every active repository, and on every pull request that touches the rules (`.github/workflows/conformance.yml`);
  the 3-hour checkpoint prints it (`checkpoint-gen.sh`, « Conformance »).
- **Where to read it**: the daily run publishes [`conformance/matrix.md`](https://github.com/krizaka/.github/blob/conformance-matrix/conformance/matrix.md)
  and `conformance/matrix.json` on the data branch `conformance-matrix` (`scripts/conformance-publish.mjs`; the cockpit and
  `session-start` read the JSON, never GitHub per view). Its schema 2: `generatedAt`, `runUrl`, `rulesCommit`, `rules` (id, title,
  issue, security, check type, link to its text), `repos` (commit), `summary` (pass, fail, unknown, manual per rule), `cells`, and
  `results`: one line per cell with rule, repo, commit, check, status, why, evidence, runDate and link.
  It opens or refreshes one issue per red repository and closes it when the repository is green (`scripts/conformance-issues.mjs`).
- **The rules really reach the repositories** (krizaka-internal#879): `versions-current {ecosystems}` is red when a repository
  still has a family version (`@krizaka/*` on npm; `krizaka-parent` / `krizaka-bom` from the krizaka-java releases) older than one
  out for three days, fourteen for a new major, each counted by itself. `release-propagation` asks for the receiver (or its reason in `withoutReceiver` of `release-consumers.json`) **and** the landed bump, and names both when both fail; `maven-family-current` does it for Java.
  The npm half is the answer of [`krizaka-late.mjs`](ci-and-deploy.md#is-a-krizaka-package-late-krizaka-internal8172): every lockfile, root and
  nested, and the failure names the folder, the package (or its family, once, when it is late as a whole) and both versions. The delays are `GRACE_DAYS` and `MAJOR_GRACE_DAYS`
  (`scripts/conformance-versions.mjs`), the only ones: a rule that brings its own is refused by `--validate`. What npm did not answer for is unknown, never green. A paused repository counts too.
- **A site stays on the kit** (krizaka-internal#3783): the rules `site-kit-current`, `site-no-raw-colour` and `site-bird-from-org` apply to the site repositories of
  [`family-surfaces.json`](family-surfaces.json), the registry the daily family-drift guard compares with @krizaka/org: all but the products' pages and the parked lab. `kit-lag {packages, maxMinors}` is
  red when a kit package is more than one minor behind the latest (minors, not days; the same reading of the lockfiles), or behind a major whose fourteen days have passed. `raw-colour {except, known}` counts `#rgb`, `#rrggbb`, `rgb(`
  and `hsl(` in `app/`, `lib/` and stylesheets outside a `var(--kz-…, fallback)`; `known` is a per-repository ratchet that may only go down.
  `bird-literal {allow}` is red on a string literal for a mascot's `bird` (or a `tone` other than `own`); data files of content birds go in `allow`.
- **A caller grants what the called job asks for** (krizaka-internal#3342): `caller-permissions` reads each workflow that calls a reusable
  workflow of the org, fetches the called file at the SHA the caller pins, and is red when the calling job (its own `permissions:`, else the
  workflow's) grants less than the called jobs ask for. GitHub refuses such a run as `startup_failure` with 0 jobs and no log: « Bump @krizaka
  packages » never ran in any consumer because the caller declared `permissions: {}` and its `bump` job granted nothing while the called
  job asks `contents: read`. The caller template `workflow-templates/bump-krizaka.yml` carries `permissions: contents: read` on the job; the rule's fix copies that template (it is reported, not a
  security rule, so the consumers are fixed by one pull request each, not by `conformance-fanout.mjs --apply`).
- **« Bump @krizaka packages » runs in npm repositories and in a sub-folder** (krizaka-internal#3342): the shared `bump-krizaka.yml` reads the
  lockfile of its `working-directory` input (default `.`) with `scripts/detect-package-manager.mjs`: `pnpm-lock.yaml` runs pnpm,
  `package-lock.json` runs `npm install --package-lock-only`, neither fails with a clear error (krizaka-java passes `working-directory: site`).
- **Scheduled guards are never red in silence**: a red scheduled run of `audit-guards` opens (or comments) one issue in
  krizaka-internal, and the next green run closes it (`scripts/red-run-issue.mjs`). Any alert passes `alert-key` to `actions/alert-issue`:
  one issue per key whatever its title does (comment, reopen, or close with the green run as proof; krizaka-internal#2282).
- **Fan-out**: `node scripts/conformance-fanout.mjs --matrix matrix.json [--rules a,b] [--repos x] [--apply]` opens one pull request per
  red repository for the rules that have a template (`copy`, `settings-hook`, `agents-template` — it renders AGENTS.md from the
  repository's line of `repos.json` and its scripts, writes `CLAUDE.md` as `@AGENTS.md`, and moves the old AGENTS.md (and a former CLAUDE.md) to `docs/agents.md`, never overwriting one); `manual` rules are listed, never guessed.
- **Closing**: the issue of a rule closes when its column is green in every active repository. Report the matrix, not « done for most ».
- **Adding a rule**: add the entry (and its template under `workflow-templates/` when it can be one), run the matrix, fan out, fix the rest.
