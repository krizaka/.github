# Supply chain — the Krizaka standard (OpenSSF Scorecard)

<!-- summary: OpenSSF Scorecard on every public repository, pinned actions, and npm publishing with provenance. -->

Every public repository of the org runs the [OpenSSF Scorecard](https://scorecard.dev) (`.github/workflows/scorecard.yml`, weekly and on
push to `main`, `publish_results: true`), and shows its badge. The public viewer
(`https://scorecard.dev/viewer/?uri=github.com/krizaka/<repo>`) is what search engines show for our projects, so it is kept honest and as high
as it can truthfully be. **A check is never weakened, silenced or faked to raise a score.**

Measure the whole org: `node scripts/scorecard-report.mjs > scorecard.md` (reads `api.scorecard.dev`, table repo x check).

## What every repository owes

| Check | The rule | How it is kept |
| :--- | :--- | :--- |
| Pinned-Dependencies | Every `uses:` by full commit SHA with the exact release as comment (`# v8.0.2`, [action-pinning](action-pinning.md)); every Docker `FROM` by digest. | `node scripts/pin-supply-chain.mjs [dir]` (`--exact --check` in CI, `--refresh` for first-party pins commented `# main`); Dependabot bumps the SHAs and digests; a weekly online audit of the org. |
| Token-Permissions | A read-only top-level `permissions:` (`{}`, `read-all` or read scopes) in every workflow; a write only on the job that needs it, with a comment saying why. | The conformance rule `token-permissions` (security, krizaka-internal#4204). |
| Dependency-Update-Tool | `.github/dependabot.yml`: one ecosystem per manifest kind (npm, maven, pip, cargo, docker, github-actions), **monthly, one grouped PR per ecosystem, limit 1** (decision of 2026-10-13: fewer mails). Security updates arrive grouped apart. | Copy the file of a sibling repository. |
| Security-Policy | The org default `SECURITY.md` of this repository is detected on every repo (check = 10); a repository may add its own. | Nothing to do. |
| SAST | CodeQL default setup, on every repository with code. It reads 10 only once the last 30 commits all went through a CodeQL-checked PR: it climbs by itself. Private repositories have no CodeQL: they carry the org configuration « Krizaka private (Secret Protection only) » (secret scanning + push protection, no GitHub Code Security, decision of 2026-11-19, krizaka-internal#6843); gitleaks and SonarCloud cover them. | Nothing to do. |
| License | A licence file in every repository: `LICENSE` (Apache-2.0) for the libraries, `LICENSE.md` (FSL-1.1-ALv2) for the products (ADR-012). Third-party licences are checked by `actions/licence-check`. | Nothing to do. |
| Vulnerabilities | No known OSV advisory on a dependency in a lockfile. | Dependabot security updates; for a transitive dependency without a bump, a pinned override (`pnpm.overrides` / `overrides` / constraint) with the advisory in the commit. |
| Branch-Protection | `main`: PR required, required status checks, administrators included, **linear history, conversation resolution, no force push, no deletion**. | Same on all repositories (checked by `gh api repos/krizaka/<repo>/branches/main/protection`). |

Pinning our own reusable workflows (`krizaka/.github/.github/workflows/node-ci.yml`, `krizaka/.github/.github/workflows/maven.yml`) by SHA is
what Scorecard asks for, and it has a price: a change of the shared pipeline reaches a repository when its pin moves. The daily run of `propagate-pins.yml` moves those pins, at most one pull request per
repository; by hand, `node scripts/pin-supply-chain.mjs --refresh` does it in one repository.

## What cannot reach 10, and why

- **Code-Review** (0) counts the last 30 changesets that were approved by someone other than their author. Krizaka has one maintainer: nobody can
  review Oussama's PRs. We do **not** self-approve through a second account that is the same person, nor a bot that approves on green CI — that would
  satisfy the number and not the intent. Real options, in order of honesty:
  1. **A second maintainer** (a person, or a machine account Oussama controls but that does the review work: a real read of the diff) with
     write access, then *Require 1 approval* on `main`. Scorecard then counts their approvals and Branch-Protection climbs.
  2. **A review GitHub App** that runs a reviewer (an AI code review such as Claude's `/code-review`, or CodeRabbit) and posts a formal *Approve* only
     when its review finds nothing blocking. Scorecard counts it as a reviewer; whether it is a *review* is a judgement the repository owner makes
     and states in `CONTRIBUTING.md`.
  3. Stay as is and document it (this page). Never enable *Require approvals* without 1 or 2: with one maintainer it blocks every merge.
- **Branch-Protection** (3) is capped for the same reason (the higher tiers need required reviewers), and the Scorecard Action's default token cannot
  read the "PR required" rules (the viewer says "PRs are not required ... or we don't have data"). A fine-grained token with *Administration: read*
  stored as the secret `SCORECARD_TOKEN` and passed as `repo_token:` lets the Action see the real settings (an `oussama-action`: a token is a secret).
- **Maintained** (0) needs the repository to be older than 90 days; it rises by itself with age and activity. Nothing to fake.
- **Contributors** (0) counts contributing organisations. Nothing to fake.
- **CII-Best-Practices** (0) needs a project registered at <https://www.bestpractices.dev> by a signed-in maintainer (GitHub login). Done by
  Oussama for `sovkora` and `krizaka-ui`; the answers come from this page, `CONTRIBUTING.md`, `SECURITY.md` and the CI.
- **Fuzzing** (0): not applicable to most of our code (Spring services, UI). Skipped on purpose; a property-based test is added where it is cheap
  (parsers, the pack catalogue), and Scorecard only recognises OSS-Fuzz, ClusterFuzzLite, Go native fuzzing, fast-check and similar.
- **Signed-Releases** and **Packaging** (-1 = not applicable) appear when a repository publishes releases / packages through a workflow Scorecard
  recognises. npm: see below. Maven: `maven.yml` can sign every artifact with OpenPGP and publish it to our own repository, refusing an unsigned file
  and a version already there (`actions/artifact-repository`); it does so once a repository asks for it (`registry: artifact-repository`),
  and none does yet. No release goes to Maven Central for now (ADR JAVA-003).

## npm provenance and trusted publishing (steps for Oussama)

`krizaka-ui`'s `release.yml` already publishes with `NPM_CONFIG_PROVENANCE=true` from Actions (OIDC), but npm refuses the publish until each
package trusts the workflow, which needs the 2FA-protected settings page. Per `@krizaka/*` package (about 20, one minute each):

1. npmjs.com > the package > *Settings* > *Trusted Publisher* > *GitHub Actions*.
2. Organization `krizaka`, repository `krizaka-ui`, workflow filename `release.yml`, environment empty. Save (2FA code).
3. Optionally *Publishing access* > *Require two-factor authentication and disallow tokens*: from then on only the workflow publishes.
4. Re-run the workflow (`workflow_dispatch`): the version page then shows the *Provenance* badge, and the local `pnpm changeset publish` step
   of the orchestrator addendum is no longer needed.

The same for every other repository that publishes to npm (`release.yml`).

## Secrets never reach a pull request

No secret on `pull_request` jobs. Signing and deploy secrets live in a protected environment (`release`), used only on `main` or tags.
A caller of a reusable workflow lists the secrets it passes by name (never `secrets: inherit`) and only from the job that runs on `push`;
the pull-request job passes none. Coding agents' PRs run CI before any human review, so a secret there is a secret handed to unreviewed code.
`tauri-macos.yml` enforces it (the pull-request path: no secret, nothing written, `sign: true` refused) and `tauri-macos-release.yml`
signs only on a `push` to `main` or a tag, its `release` job the only one that writes (krizaka-internal#4204: a called workflow
cannot ask more than its caller grants, even for a skipped job); `tests/tauri-macos.test.mjs` checks both.
