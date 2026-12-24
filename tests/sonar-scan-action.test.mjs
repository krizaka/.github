import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const action = readFileSync(new URL("../actions/sonar-scan/action.yml", import.meta.url), "utf8");

test("the shared Sonar action pins the scanner by commit and takes the token as an input", () => {
  assert.match(action, /SonarSource\/sonarqube-scan-action@[0-9a-f]{40}/);
  assert.match(action, /token:\n\s+description:[^\n]*\n\s+required: true/);
  assert.match(action, /SONAR_TOKEN: \$\{\{ inputs\.token \}\}/);
});

test("a merge_group scan measures new code against main and says so", () => {
  assert.match(action, /id: new-code/);
  assert.match(action, /EVENT_NAME: \$\{\{ github\.event_name \}\}/);
  assert.match(action, /\[ "\$EVENT_NAME" = "merge_group" \]/);
  assert.match(action, /-Dsonar\.newCode\.referenceBranch=main/);
  assert.match(action, /sonar-scan: new code reference = /);
  assert.match(action, /args: \$\{\{ inputs\.args \}\} \$\{\{ steps\.new-code\.outputs\.args \}\}/);
});

test("nothing is weakened: no quality-gate or exclusion flag is added by the action, a PR scan gets no extra argument", () => {
  assert.doesNotMatch(action, /-Dsonar\.qualitygate\.wait=false/);
  assert.doesNotMatch(action, /sonar\.exclusions|sonar\.coverage\.exclusions/);
  assert.match(action, /echo "args=" >> "\$GITHUB_OUTPUT"/);
});

// The shared CI workflows still write the scanner step inline (krizaka-internal#7497): each copy carries what the action does.
const INLINE = ["node-ci", "maven", "python-ci"];
const workflow = (name) => readFileSync(new URL(`../.github/workflows/${name}.yml`, import.meta.url), "utf8");
/** The inline scanner steps of a workflow: from `uses: SonarSource/…` to the next step. */
const scannerSteps = (src) => src.split(/\n {6}- /).filter((step) => /uses: SonarSource\/sonarqube-scan-action@/.test(step));

test("every scanner step written inline in the shared workflows measures a merge_group against main", () => {
  for (const name of INLINE) {
    const steps = scannerSteps(workflow(name));
    assert.ok(steps.length > 0, `${name} has a scanner step`);
    for (const step of steps) {
      const args = step.match(/^ {10}args: (.*)$/m)?.[1] ?? "";
      assert.ok(
        args.includes("${{ github.event_name == 'merge_group' && '-Dsonar.newCode.referenceBranch=main' || '' }}"),
        `${name}: a scanner step does not pass the reference branch on merge_group (args: ${args})`,
      );
    }
  }
});

test("the action runs the scanner the workflows pin: one commit for the organisation", () => {
  const pins = new Set(INLINE.flatMap((name) => [...workflow(name).matchAll(/SonarSource\/sonarqube-scan-action@([0-9a-f]{40}) # (v[\d.]+)/g)].map((m) => `${m[1]} ${m[2]}`)));
  assert.equal(pins.size, 1, `one scanner pin in the workflows, got ${[...pins].join(", ")}`);
  const own = action.match(/SonarSource\/sonarqube-scan-action@([0-9a-f]{40}) # (v[\d.]+)/);
  assert.equal(`${own[1]} ${own[2]}`, [...pins][0]);
});
