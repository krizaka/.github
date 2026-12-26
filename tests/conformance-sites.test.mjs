// Which repositories the site rules judge (krizaka-internal#8484): those of the family registry that the daily family-drift guard compares
// with @krizaka/org. A list of its own went stale unseen: two sites were in no site rule.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { appliesTo, FAMILY_SITES, loadRules, readJson, siteRepositories } from "../scripts/conformance-registry.mjs";

const SITE_RULES = ["site-kit-current", "site-no-raw-colour", "site-bird-from-org"];

test("the site rules judge the site repositories of the family registry", async () => {
  const sites = siteRepositories(readJson(FAMILY_SITES));
  assert.deepEqual(sites, ["krizaka-agents-site", "krizaka-blog", "krizaka-com", "krizaka-java", "krizaka-rust", "krizaka-ts", "krizaka-ui"]);
  for (const rule of loadRules().filter(({ id }) => SITE_RULES.includes(id))) {
    const judges = (name) => appliesTo(rule, { name }, { [FAMILY_SITES]: sites });
    assert.deepEqual([await judges("krizaka-rust"), await judges("krizaka-agents-site")], [true, true], rule.id);
    assert.deepEqual([await judges("krizaka-lab"), await judges("sovkora")], [false, false], rule.id);
  }
});

test("a product's page and the parked lab are not sites of the kit, and two sites of one repository count once", () => {
  const site = (kind, repo) => ({ id: repo, kind, repo });
  const sites = [site("product", "shop"), site("lab", "lab"), site("docs", "b"), site("blog", "b"), site("company", "a")];
  assert.deepEqual(siteRepositories({ sites }), ["a", "b"]);
});

test("no second list of the sites is left", () => {
  for (const path of ["../orchestration/sites.json", "../scripts/gen-sites.mjs"]) assert.equal(existsSync(new URL(path, import.meta.url)), false, path);
});
