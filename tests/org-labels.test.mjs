// The org labels (krizaka-internal#7078): LABELS.md is the one source; the sync creates what a repository lacks; a conformance rule is
// red for a repository missing one, and `dependabot-config` is red when an `updates` entry misses one of the four Dependabot labels.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { catalogueOf, labelsFor, missingLabels, planSync, syncOrg, dependabotLabelProblems } from "../scripts/org-labels.mjs";
import { runCheck } from "../scripts/conformance-checks.mjs";
import { loadRules, snapshotOf } from "../scripts/conformance-registry.mjs";

const MD = [
  "## Label catalogue",
  "",
  "| Label | Colour | Description |",
  "| :--- | :--- | :--- |",
  "| `type:chore` | cfd3d7 | Maintenance |",
  "| `area:deps` | 0366d6 | Dependencies |",
  "| `repo:<repo>` | ededed | The repository |",
  "| `lane:platform` | 5319e7 | The platform lane |",
  "",
  "## Next section",
  "| `ignored` | 000000 | not in the catalogue |",
].join("\n");

test("the catalogue is read from the table of LABELS.md only, with colour and description", () => {
  assert.deepEqual(catalogueOf(MD).map((l) => l.name), ["type:chore", "area:deps", "repo:<repo>", "lane:platform"]);
  assert.deepEqual(catalogueOf(MD)[0], { name: "type:chore", color: "cfd3d7", description: "Maintenance" });
});

test("a repo:<repo> label is expanded for the repository it is read for", () => {
  assert.deepEqual(labelsFor(catalogueOf(MD), "kridoc").map((l) => l.name), ["type:chore", "area:deps", "repo:kridoc", "lane:platform"]);
});

test("the real LABELS.md holds the four Dependabot labels and the repo and lane families", () => {
  const names = labelsFor(catalogueOf(readFileSync(new URL("../LABELS.md", import.meta.url), "utf8")), "x").map((l) => l.name);
  for (const n of ["area:deps", "type:chore", "repo:x", "lane:platform", "priority:P0", "owner:oussama"]) assert.ok(names.includes(n), n);
});

test("missing labels: case-insensitive, planted then cleared", () => {
  const wanted = labelsFor(catalogueOf(MD), "kridoc");
  assert.deepEqual(missingLabels(wanted, ["Type:Chore", "area:deps"]), ["repo:kridoc", "lane:platform"]);
  assert.deepEqual(missingLabels(wanted, wanted.map((l) => l.name)), []);
});

test("the plan creates a missing label and updates a label whose colour or description drifted", () => {
  const wanted = labelsFor(catalogueOf(MD), "kridoc");
  const existing = [{ name: "type:chore", color: "ffffff", description: "Maintenance" }, { name: "area:deps", color: "0366d6", description: "Dependencies" }];
  const plan = planSync(wanted, existing);
  assert.deepEqual(plan.create.map((l) => l.name), ["repo:kridoc", "lane:platform"]);
  assert.deepEqual(plan.update.map((l) => l.name), ["type:chore"]);
});

test("the sync writes to every repository of the registry, and a second run changes nothing", async () => {
  const store = { a: [], b: [{ name: "area:deps", color: "0366d6", description: "Dependencies" }] };
  const api = {
    list: async (repo) => store[repo],
    create: async (repo, l) => void store[repo].push({ ...l }),
    update: async (repo, l) => void Object.assign(store[repo].find((x) => x.name.toLowerCase() === l.name.toLowerCase()), l),
  };
  const first = await syncOrg({ repos: ["a", "b"], catalogue: catalogueOf(MD), ...api });
  assert.deepEqual(first, { a: { created: 4, updated: 0 }, b: { created: 3, updated: 0 } });
  assert.deepEqual(await syncOrg({ repos: ["a", "b"], catalogue: catalogueOf(MD), ...api }), { a: { created: 0, updated: 0 }, b: { created: 0, updated: 0 } });
});

test("the sync names a repository it could not read and goes on with the others", async () => {
  const api = { list: async (repo) => { if (repo === "a") throw new Error("403"); return []; }, create: async () => {}, update: async () => {} };
  const out = await syncOrg({ repos: ["a", "b"], catalogue: catalogueOf(MD), ...api });
  assert.deepEqual(out.a, { error: "403" });
  assert.equal(out.b.created, 4);
});

const entry = (labels) => `  - package-ecosystem: npm\n    directory: /\n    labels: ${labels}\n`;
const HEAD = "version: 2\nupdates:\n";
const FOUR = '["area:deps", "type:chore", "repo:kridoc", "lane:platform"]';

test("dependabot labels: an entry with the four labels is clean", () => {
  assert.deepEqual(dependabotLabelProblems(HEAD + entry(FOUR) + entry(FOUR), { repo: "kridoc" }), []);
  const block = `${HEAD}  - package-ecosystem: npm\n    labels:\n      - area:deps\n      - "type:chore"\n      - repo:kridoc\n      - lane:platform\n`;
  assert.deepEqual(dependabotLabelProblems(block, { repo: "kridoc" }), []);
});

test("dependabot labels: each missing label is named, per entry", () => {
  const old = HEAD + entry('["area:deps"]');
  assert.deepEqual(dependabotLabelProblems(old, { repo: "kridoc" }), ["entry 1 (npm): no type:chore", "entry 1 (npm): no repo:kridoc", "entry 1 (npm): no lane:<lane>"]);
  assert.deepEqual(dependabotLabelProblems(`${HEAD}  - package-ecosystem: pip\n    directory: /\n`, { repo: "k" }).length, 4);
});

test("dependabot labels: the lane must be the one of the registry when it is known", () => {
  assert.deepEqual(dependabotLabelProblems(HEAD + entry(FOUR), { repo: "kridoc", lane: "verikora" }), ["entry 1 (npm): no lane:verikora"]);
});

test("dependabot-config is red without the labels and green with them; org-labels reads the repository's labels", async () => {
  const rules = loadRules();
  const dep = rules.find((r) => r.id === "dependabot-config").check;
  const mk = (text) => snapshotOf("kridoc", "app", [".github/dependabot.yml"], async () => text);
  assert.equal((await runCheck(dep, mk(HEAD + entry('["area:deps"]')))).ok, false);
  assert.equal((await runCheck(dep, mk(HEAD + entry(FOUR)))).ok, true);
  assert.equal((await runCheck(dep, snapshotOf("kridoc", "app", [], async () => null))).ok, false, "no file is still red");

  const labels = rules.find((r) => r.id === "org-labels").check;
  const withLabels = (names) => snapshotOf("kridoc", "app", [], async () => null, { labels: names === null ? null : async () => names });
  const all = labelsFor(catalogueOf(readFileSync(new URL("../LABELS.md", import.meta.url), "utf8")), "kridoc").map((l) => l.name);
  assert.equal((await runCheck(labels, withLabels(all))).ok, true);
  const red = await runCheck(labels, withLabels(all.filter((n) => n !== "area:deps")));
  assert.equal(red.ok, false);
  assert.match(red.why, /area:deps/);
  assert.equal((await runCheck(labels, withLabels(null))).ok, null, "unreadable is unknown, never green");
});

test("this repository's own dependabot.yml carries the four labels on each entry", () => {
  const text = readFileSync(new URL("../.github/dependabot.yml", import.meta.url), "utf8");
  assert.deepEqual(dependabotLabelProblems(text, { repo: ".github", lane: "platform" }), []);
});
