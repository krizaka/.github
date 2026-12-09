# Products

`products.json` (repository root) is the one product registry of the org: 12 products, each with an `audience` (internal, public, commercial) and a `kind` (app, site, library, platform), and each of its repositories with a `code` class (private, fair-source, open-source). The three closed sets are in [products.schema.json](products.schema.json) and nowhere else.

The file stores no visibility and no SPDX id: `node scripts/products.mjs --check` reads GitHub (it needs a token that reads the org's private repositories) and refuses:

1. a non-archived repository in no product or in two, or a listed repository the org does not have;
2. `private` while GitHub says public; `fair-source` or `open-source` while GitHub says private;
3. `fair-source` without the Functional Source License text in its LICENSE; `open-source` with no licence of `actions/licence-check/policy.json` `allowed` detected;
4. a `commercial` product whose repositories are all `open-source`; a `library` with a repository that is not `open-source`.

CI runs it (`products-check.yml`, from `ci-gate.yml`) on a change of `products.json` or `repos.json`, and weekly. CODEOWNERS names the founder on `products.json`: a change of `code`, or of `audience` to or from `commercial`, is legal or money.
