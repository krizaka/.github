// The Sonar callers pass the main gate `full-on-default-push: ${{ inputs.sonar }}` (krizaka-internal#4310): Sonar analyses main
// only through the jobs that gate guards, so a docs-only push to main must not leave main's analysis stale.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const CALLERS = ["node-ci", "maven", "python-ci"];
const root = new URL("..", import.meta.url).pathname;
const read = (name) => readFileSync(new URL(`../.github/workflows/${name}.yml`, import.meta.url), "utf8");
const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();

/** The `uses: …changes.yml@<sha>` block of the job named `job`: its `with:` lines. */
function gateBlock(text, job) {
  const lines = text.split("\n");
  const start = lines.findIndex((l) => l === `  ${job}:`);
  const end = lines.findIndex((l, i) => i > start && /^ {2}[\w-]+:\s*$/.test(l));
  return lines.slice(start, end === -1 ? undefined : end).join("\n");
}

for (const name of CALLERS) {
  test(`${name}: the main changes gate passes full-on-default-push from inputs.sonar`, () => {
    assert.match(gateBlock(read(name), "changes"), /^ {6}full-on-default-push: \$\{\{ inputs\.sonar \}\}$/m);
  });

  // GitHub reads `with:` against the pinned commit: the changes.yml of that commit must declare the input (needs the pinned commit:
  // a shallow checkout skips, as tests/pinned-workflow-inputs.test.mjs does).
  test(`${name}: the changes gate pin is not older than the input`, (t) => {
    if (git(["rev-parse", "--is-shallow-repository"]) === "true") return t.skip("needs the history");
    const pin = /changes\.yml@([0-9a-f]{40})/.exec(gateBlock(read(name), "changes"))?.[1];
    assert.ok(pin, "the changes gate is pinned by a full commit SHA");
    assert.match(git(["show", `${pin}:.github/workflows/changes.yml`]), /^ {6}full-on-default-push:\s*$/m, `changes.yml@${pin.slice(0, 8)} predates full-on-default-push`);
  });
}

// The same guard by commit, not by caller: each commit a caller pins the gate at is read once.
test("the changes gate at the pinned commit declares full-on-default-push", (t) => {
  if (git(["rev-parse", "--is-shallow-repository"]) === "true") return t.skip("needs the history");
  const pins = new Set(CALLERS.map((name) => /changes\.yml@([0-9a-f]{40})/.exec(gateBlock(read(name), "changes"))?.[1]));
  assert.ok(!pins.has(undefined), "every caller pins the gate by a full commit SHA");
  for (const pin of pins) {
    const inputs = git(["show", `${pin}:.github/workflows/changes.yml`]).split(/^jobs:/m)[0];
    assert.match(inputs, /^ {6}full-on-default-push:\n {8}description: /m, `changes.yml@${pin.slice(0, 8)} does not declare the input`);
  }
});

test("node-ci: the docker and UI gates do not get full-on-default-push", () => {
  for (const job of ["docker-changes", "ui-changes"]) assert.doesNotMatch(gateBlock(read("node-ci"), job), /full-on-default-push/);
});
