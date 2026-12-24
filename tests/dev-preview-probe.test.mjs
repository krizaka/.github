import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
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
test("every commercial app of the registry is probed with its repositories", () => {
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

// The `--seo <file>` option left with the file it ran, but the hand-written reader kept accepting it: the flag was ignored, and its
// value was taken as the product when it came first (krizaka-internal#7945, STD-06, STD-10). The stub names any request made.
test("an option the probe does not have is refused before anything is probed", () => {
  const stub = `data:text/javascript,${encodeURIComponent('globalThis.fetch = async (url) => { throw new Error("requested " + url); };')}`;
  const run = (...args) => spawnSync(process.execPath, ["--import", stub, new URL("../scripts/dev-preview-probe.mjs", import.meta.url).pathname, ...args], { env: { PATH: "" }, encoding: "utf8" });
  for (const args of [["sovkora", "--seo", "seo.json"], ["--seo", "seo.json", "sovkora"]]) {
    const gone = run(...args);
    assert.notEqual(gone.status, 0, args.join(" "));
    assert.match(gone.stderr, /Unknown option '--seo'/, args.join(" "));
    assert.doesNotMatch(gone.stderr + gone.stdout, /requested /, args.join(" "));
  }
  const two = run("sovkora", "verikora", "--json");
  assert.notEqual(two.status, 0);
  assert.match(two.stderr, /one product, or all/);
  assert.match(run("nope").stderr, /unknown product nope/);
});
