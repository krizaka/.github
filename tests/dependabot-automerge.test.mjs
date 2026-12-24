import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { unpinnedUses } from "../scripts/pin-supply-chain.mjs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const reusable = read(".github/workflows/dependabot-automerge.yml");
const template = read("workflow-templates/dependabot-automerge.yml");

test("the reusable workflow is callable (a file that only calls itself never runs)", () => {
  assert.match(reusable, /^on:\n {2}workflow_call:/m);
  assert.doesNotMatch(reusable, /uses: krizaka\/\.github\/\.github\/workflows\/dependabot-automerge\.yml/);
});

test("every uses: of the reusable workflow is pinned by SHA", () => {
  assert.deepEqual(unpinnedUses(reusable), []);
});

test("the caller template is read-only at the top and writes only on its job (Scorecard Token-Permissions)", () => {
  const top = template.slice(0, template.indexOf("\njobs:")).split("\n").filter((l) => !l.startsWith("#")).join("\n");
  assert.match(top, /^permissions:\n {2}contents: read\n/m);
  assert.doesNotMatch(top, /write/);
  // Each write carries its reason on its line (the conformance rule token-permissions, krizaka-internal#4204).
  assert.match(template.slice(template.indexOf("\njobs:")), /permissions:\n {6}contents: write # \S.*\n {6}pull-requests: write # \S.*\n/);
});

test("dependabot_zone_is_montreal", () => {
  const zones = [...read(".github/dependabot.yml").matchAll(/timezone: (\S+)/g)].map((m) => m[1]);
  assert.equal(zones.length, 4);
  assert.deepEqual([...new Set(zones)], ["America/Toronto"]);
});
