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
