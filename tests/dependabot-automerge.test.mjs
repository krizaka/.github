import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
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

/** Runs the arming step of the workflow as written, with a `gh` that notes what it is asked and says whether auto-merge is on. */
function arm(names, { armed = false } = {}) {
  const step = reusable.slice(reusable.indexOf("- name: Enable auto-merge"));
  const script = step.slice(step.indexOf("run: |\n") + 7, step.indexOf("\n        env:")).replaceAll(/^ {10}/gm, "");
  const dir = mkdtempSync(join(tmpdir(), "dependabot-automerge-"));
  const log = join(dir, "log");
  writeFileSync(log, "");
  writeFileSync(join(dir, "gh"), `#!/bin/sh\necho "$*" >> "${log}"\n[ "$2" = view ] && echo ${armed}\nexit 0\n`);
  chmodSync(join(dir, "gh"), 0o755);
  execFileSync("bash", ["-eo", "pipefail", "-c", script], { env: { PATH: `${dir}${delimiter}${process.env.PATH}`, NAMES: names, PR_URL: "https://x/1" } });
  return readFileSync(log, "utf8").split("\n").filter((line) => line.startsWith("pr merge"));
}

test("an update that holds a Krizaka package is left to a person, and disarmed when it was armed", () => {
  for (const names of ["@krizaka/ui", "next, @krizaka/ui, react", "next,@krizaka/tokens", "org.slf4j:slf4j-api, com.krizaka:krizaka-bom"]) {
    assert.deepEqual(arm(names), [], names);
    assert.deepEqual(arm(names, { armed: true }), ["pr merge --disable-auto https://x/1"], names);
  }
});

test("an update without a Krizaka package is armed as before", () => {
  for (const names of ["next, react", "actions/checkout", "krizaka-like", ""]) {
    assert.deepEqual(arm(names), ["pr merge --auto --squash https://x/1"], names);
  }
});
