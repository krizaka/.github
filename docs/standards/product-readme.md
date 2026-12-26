# The repository README standard

<!-- summary: The one template of every Krizaka repository's README: variants by kind from repos.json, generated blocks between markers, hand-written sections, and the guard that fails drift. -->

Founder, 2026-11-22 ([krizaka-internal#4362](https://github.com/krizaka/krizaka-internal/issues/4362),
[krizaka-internal#4672](https://github.com/krizaka/krizaka-internal/issues/4672)): every non-archived repository listed in
[repos.json](../../repos.json) follows the org README template. Generated blocks carry the identity, badges and licence line
from the org data; a reusable workflow and a conformance check fail when a README drifts.

## The template, in order

Every repository keeps the same five-part skeleton:

| # | Part | Who writes it | Content |
| :-- | :-- | :-- | :-- |
| 1 | **Head** (block `head`) | generated | light/dark mark from the brand CDN, name, one-line promise or role, variant/know-how and status or visibility pill; products also embed their C1 schema |
| 2 | `## Quick start` | by hand | the shortest commands to run, test or use the repository |
| 3 | **Badges** (block `badges`) | generated | at most three badges (CI, Security, Licence — only workflows present in the repository), never hidden when red |
| 4 | `## Details` | by hand | structure, configuration, licence or workflow notes specific to the repository |
| 5 | **Footer** (block `footer`) | generated | the licence line (FSL-1.1-ALv2 for products, Apache-2.0 / MIT for open repositories, private notice for private ones) and, for **public** repositories only, the family link |

Sober: no extra badge, no table of contents, no screenshot gallery. Private repositories have **no public family link**.

## Variants by repository kind

The closed set of variants and the mapping from `repos.json`'s `kind` live in one file:
[scripts/readme-variants.mjs](../../scripts/readme-variants.mjs). Adding a kind is one edit there (`KIND_VARIANTS`); a variant that keeps its own README when the repository is private (`infra`, `empty`) says `keepWhenPrivate`. An unknown kind is refused.

| Variant | Matches | Mark | C1 schema | Default licence | Public family link |
| :-- | :-- | :-- | :-- | :-- | :-- |
| `product` | Listed in `profile/products.json` (or `kind: app`) | `brand/<product>` | required (`docs/architecture/c1.mmd`) | FSL-1.1-ALv2 | yes (when public) |
| `library` | Public `npm`, `maven`, `rust`, `python` | `brand/krizaka` | none | Apache-2.0 (or `LICENSE`) | yes |
| `site` | Public `site` (non-product) | `brand/krizaka` | none | Apache-2.0 (or `LICENSE`) | yes |
| `infra` | `iac` | `brand/krizaka` | none | Apache-2.0 (or `LICENSE`) | only when public |
| `internal` | Private code/site repository | `brand/krizaka` | none | private (or `LICENSE`) | **never** |
| `empty` | `none` (data, issues, static pages) | `brand/krizaka` | none | private (or `LICENSE`) | only when public |

## Where each input comes from

- **Repository set**: [repos.json](../../repos.json) entries with `archived: false` only. Never hard-coded.
- **Product metadata**: name, know-how, status, optional `colour` (hex, defaults to `3e76a8`) and optional
  `priorApache` note come from [profile/products.json](../../profile/products.json). A status absent from `statuses` is refused.
- **Marks**: `https://krizaka-assets.b-cdn.net/brand/<brand>/mark-{light,dark}.svg?v=<hash>`. The hash is the one declared by
  krizaka-ui in [tools/brand-marks.json](https://github.com/krizaka/krizaka-ui/blob/main/tools/brand-marks.json), read when the
  README is written: GitHub's image proxy keeps its copy of an address that does not change. When it cannot be read, nothing is written.
- **Schema** (products only): `docs/architecture/c1.mmd` (Mermaid) or an image via `--schema`. An empty or missing schema fails
  the check.
- **Licences**: read from `LICENSE.md` / `LICENSE` (and `LICENSE-APACHE` when present alongside FSL-1.1-ALv2, e.g. Folioviv's
  commits before `4318e84 (2026-10-26)`).
- **Badges**: `ci.yml` and `security.yml` when present in `.github/workflows/`, plus the licence badge.

## The markers

Each generated block sits between `<!-- product-readme:<block>:start … -->` and `<!-- product-readme:<block>:end -->`
(`<block>` is `head`, `badges` or `footer`). Never edit between them. `head` is first, `footer` is last, `badges` sits between
`## Quick start` and `## Details`.

## Commands

```bash
node scripts/product-readme.mjs --repo verikora            # rewrite the three blocks of ./README.md
node scripts/product-readme.mjs --repo verikora --check    # exit 1: a block is stale or missing, or a section is missing
node scripts/product-readme.mjs --repo verikora --init     # first time: wrap a hand-written README in the skeleton (old body goes under Details)
node scripts/product-readme.mjs --repo verikora --print    # print the blocks, write nothing
```

`--product` stays as an alias for `--repo`. `--repos`, `--registry`, `--readme` and `--schema` override the default paths
(confined inside the repository or `.github`). Dependency-free Node; tests are in `tests/product-readme.test.mjs`.

## The guard

`--check` and the conformance rule ignore the version of a mark (`?v=`) and read no network: they run in every repository, and a new
mark is not a drift of the README that shows it. The rewrite puts the new version in. The Org profile workflow
(`.github/workflows/profile.yml`) does it for this repository's README and the org profile, every day, on `brand-changed` and on a
merge that changes its generators or their data;
in every other active repository, the brand fan-out (`scripts/brand-icons-fanout.mjs`, same moments) opens the pull request, for a
generated head and a hand-written one alike.

## One sentence per product and library

A product's or a library's sentence is its line in the family table (`packages/org/src/family.ts` of krizaka-ts, published as
[org.json](https://krizaka-assets.b-cdn.net/org/v1/org.json)): the sites' footers and krizaka.com's home read the same one. Any other
repository's is its role in [repositories.md](repositories.md) (`sentenceOf` in `scripts/readme-variants.mjs`). It shows in three places:

- the org profile, `profile/README.md` (`scripts/profile-readme.mjs`), rewritten by the Org profile workflow;
- the generated head of the repository's README, rewritten by the brand fan-out; `--check` reads no network, so it does not compare it;
- the GitHub description: `node scripts/repo-descriptions.mjs` prints the command for each one that differs, and runs none.

A README without the generated head keeps the sentence written by hand: today verikora, kridoc, krizaka-ui, krizaka-java and
krizaka-rust. Their heads, and the GitHub descriptions, follow in krizaka-internal#8479.

Every non-archived repository calls the reusable workflow from `.github/workflows/readme.yml`, on `pull_request` **and**
`merge_group` so the check reports in the merge queue:

```yaml
name: README

on:
  pull_request:
  merge_group:
  push:
    branches: [main]

permissions: {}

jobs:
  readme:
    name: README
    permissions:
      contents: read
    uses: krizaka/.github/.github/workflows/product-readme.yml@<sha> # main
    with:
      repo: verikora
```

Inputs: `repo` (optional; defaults to `product` or `github.event.repository.name`), `product` (deprecated alias), `schema`
(default `docs/architecture/c1.mmd`), `readme` (default `README.md`).

The conformance rule `product-readme` (`scripts/conformance-checks.mjs`, `docs/standards/rules.json`) fails any non-archived
repository of `repos.json` whose README drifts, that is missing from `repos.json`, or that does not call `product-readme.yml` on `pull_request` and `merge_group`.
