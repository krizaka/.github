import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PRODUCTS, blockingAlerts } from "../scripts/dev-preview-probe.mjs";

const json = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
const registry = json("products.json").products;
const profile = json("profile/products.json");
const live = new Set(json("repos.json").repositories.filter((r) => !r.archived).map((r) => r.name));

test("only high and critical CodeQL and Dependabot alerts block; Scorecard findings do not", () => {
  const r = blockingAlerts({
    codeql: [
      { tool: { name: "CodeQL" }, rule: { security_severity_level: "high" } },
      { tool: { name: "CodeQL" }, rule: { security_severity_level: "medium" } },
      { tool: { name: "Scorecard" }, rule: { security_severity_level: "high" } },
    ],
    dependabot: [{ security_advisory: { severity: "critical" } }, { security_advisory: { severity: "low" } }],
    secrets: [{}],
  });
  assert.deepEqual(r, { codeql: 1, dependabot: 1, secrets: 1 });
});

// The probe kept its own product table: 15 of the 16 Sovkora repositories it read were deleted and Kridoc was missing (krizaka-internal#7945, STD-06).
test("the probed products are the apps of the org profile: each a commercial app of products.json, with the registry's repositories and no other", () => {
  assert.deepEqual(Object.keys(PRODUCTS), profile.order);
  for (const [id, p] of Object.entries(PRODUCTS)) {
    const known = registry.find((r) => r.id === id);
    assert.equal(`${known?.audience} ${known?.kind}`, "commercial app", id);
    assert.deepEqual(p.repos, known.repos.map((r) => r.name));
    assert.deepEqual(p.repos.filter((r) => !live.has(r)), [], `${id}: a repository that repos.json does not hold`);
    assert.ok(p.repos.includes(p.ci), `${id}: CI is read on one of its repositories`);
  }
});

test("every app is probed on the dev host of the org profile (dev.<product>.com): www is the coming-soon face (krizaka-internal#2659)", () => {
  for (const [id, p] of Object.entries(PRODUCTS)) {
    assert.equal(p.host, profile.products[id].dev.host);
    assert.equal(p.host, `dev.${id}.com`);
    assert.notEqual(p.host, profile.products[id].prod.host);
    assert.equal(p.health, profile.healthPath);
  }
});

test("every probed app has a sign-up endpoint to refuse, and the checklist schema accepts exactly the probed products", () => {
  for (const [id, p] of Object.entries(PRODUCTS)) assert.ok(p.signup.length >= 1 && p.signup.every((path) => path.startsWith("/api/")), id);
  assert.deepEqual(json("docs/standards/dev-preview.schema.json").properties.product.enum.toSorted(), Object.keys(PRODUCTS).toSorted());
});
