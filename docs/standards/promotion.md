# Promotion: prod runs dev's exact commit (krizaka-internal#8036)

<!-- summary: `main` is dev, `production` is prod. One reusable workflow moves dev's commit to prod after the founder's approve. -->

`main` deploys to dev by itself. Prod builds the branch `production`, and only [`promote-prod.yml`](../../.github/workflows/promote-prod.yml)
moves that branch: forward, to the commit dev runs, after the founder's `approve`. Nothing is copied by hand and nothing differs at build.

| Mode | When | What it does |
| :-- | :-- | :-- |
| `request` | dev's journeys are green, or by hand | checks dev's commit, opens one issue « Promote … to prod » (label `prod-approval`), closes the one it supersedes |
| `apply` | the founder's comment on that issue | `approve`: `production` moves forward, the run waits until every prod component runs the commit, sets the tag, probes the site. `deny`: closes the issue |
| `probe` | every day, and after each promotion | the product's Playwright project `closed` on the live site, and `krizaka-export-guard --origin` on each public route |

## What refuses a promotion

- The named components of the dev app do not run one commit.
- The commit is not on `main`, or `production` is ahead of it or has diverged from it.
- The check of dev's journeys (`journeys-check`) is absent from that commit, or its last run is not green.
- Dev and prod would not build alike: a variable read at build (`BUILD_TIME`, `RUN_AND_BUILD_TIME`, or no scope) has another value in the
  other app or is missing there, a secret is read at build, or the build command, the Dockerfile, the source folder or the environment differ.
  The key is named, never its value. While no prod app builds `production`, only the commit (`${<component>.COMMIT_HASH}`) may be read at
  build.
- The prod app is absent, lacks a named component, deploys `production` on some components only, or not by itself. Before a product's cutover
  the caller says `before-cutover: true`, and removes it at the cutover.
- The prod app builds a component from the repository that the caller did not name. Dev may build more (jobs, services): they are not promoted.

`apply` takes what was approved from the event of the comment: the issue must still be open with the same text. It then asks again every
question that git and GitHub answer. A `deny` or a newer request that comes before the branch moves stops it; after, the issue says so.
A failed promotion says on its issue where `production` stands; a new comment `approve` tries again,
after a new deployment on App Platform when the deployment itself failed. Promotions run one at a time, and only one can
wait: a third `approve` drops the one that waits.

## The name of a release

The issue's title and the tag carry it. It is the release tag the commit already has (`YYYY.MM.DD.N`, `vX.Y.Z`), else
`prod-YYYY.MM.DD.N`, the day in Montréal, never a name an open promotion already carries. The tag is set once prod runs the commit; a tag is never moved.

## The caller, one per product

`.github/workflows/promote-prod.yml` of the product:

```yaml
name: Promote to prod
on:
  workflow_run: { workflows: ["Dev journeys"], types: [completed], branches: [main] }
  workflow_dispatch:
  issue_comment: { types: [created] }
  schedule: [{ cron: "17 10 * * *" }]
permissions: {}
jobs:
  promote:
    if: github.event_name != 'workflow_run' || github.event.workflow_run.conclusion == 'success'
    permissions: { contents: read, checks: read, issues: write }
    uses: krizaka/.github/.github/workflows/promote-prod.yml@<sha> # main
    with:
      mode: ${{ github.event_name == 'issue_comment' && 'apply' || github.event_name == 'schedule' && 'probe' || 'request' }}
      product: verikora
      lane: verikora
      dev-app: verikora-dev
      prod-app: verikora-coming-soon
      components: web
      site-url: https://www.verikora.com
      public-routes: '["/fr", "/en"]'
      guard-version: <the exact version of @krizaka/config>
    secrets:
      DO_DEV_READ_TOKEN: ${{ secrets.DO_DEV_READ_TOKEN }}
      DO_PROD_READ_TOKEN: ${{ secrets.DO_PROD_READ_TOKEN }}
      RELEASE_APP_PRIVATE_KEY: ${{ secrets.RELEASE_APP_PRIVATE_KEY }}
```

Before a product's first promotion:

- **Dev's journeys leave their check on the deployed commit.** The caller of `post-deploy-journeys.yml` runs on the push to `main`, in a job
  named `dev-journeys`, and waits for the deployment with `version-url` and `expect: ${{ github.sha }}`. On a `workflow_run`, GitHub puts the
  check on the head of `main` instead, and a promotion is refused.
- **`production` is protected**: no deletion, no force push, no bypass (krizaka-internal#8478); only the release App pushes it. The App's key is
  an org secret that other workflows can read: a key of its own for `production`, held in the environment `prod`, would close that.
- **The environment `prod` exists**, limited to `main`.
- **The App can move the branch over a change of workflow files**: GitHub may refuse it to a token that only writes contents. Try it on the
  first promotion; a refusal moves nothing.
- **The daily probe is added after the first promotion**: it checks out `production`, which does not exist before.
- **Any older workflow of the repository that answers `approve` on a `prod-approval` issue is deleted first** (`sovkora-www-apply.yml`,
  `folioviv-www-apply.yml`, the www jobs of Verikora's `deploy-spec-apply.yml`): it does not read the issue's title, so the founder's
  `approve` of a promotion would also apply its spec. So is Kridoc's `production.yml`, which moves `production` at each release, with no approve.
- **The two DigitalOcean tokens only read** (scope `app:read`), one per team. This workflow never writes to DigitalOcean: the prod app deploys
  `production` by itself.

## The way back

`production` never moves backwards. A bad commit is reverted on `main` and the revert is promoted like any commit. When prod cannot wait,
DigitalOcean redeploys the app's previous deployment (« Activity », « Rollback »), then the revert follows. A rollback can turn the automatic deployment off: turn it back on, or the next
promotion is refused. The rehearsal on dev and its
time: not done yet, due before the first promotion.
