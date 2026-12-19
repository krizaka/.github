// WHY  A visual run that errors (timeout, crash, no test) is not a visual diff: only image diffs may stay a warning on a pull request (krizaka-internal#6193).
// WHAT Runs the `compare` step of .github/workflows/visual-regression.yml with a fake test command printing a Playwright-shaped report.
// HOW  node --test tests/visual-regression.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const WORKFLOW = readFileSync(new URL("../.github/workflows/visual-regression.yml", import.meta.url), "utf8").split("\n");

/** The `run:` block scalar of the step with `id: compare`, de-indented. */
function compareScript() {
  const start = WORKFLOW.findIndex((l) => l.trim() === "- id: compare");
  const run = WORKFLOW.findIndex((l, i) => i > start && l.trim() === "run: |");
  const indent = (l) => l.length - l.trimStart().length;
  const body = [];
  for (let i = run + 1; i < WORKFLOW.length && (WORKFLOW[i].trim() === "" || indent(WORKFLOW[i]) > indent(WORKFLOW[run])); i++) body.push(WORKFLOW[i]);
  const margin = indent(body[0]);
  return body.map((l) => l.slice(margin)).join("\n");
}

const DIFF = (n) => `  ${n}) [chromium] › journeys/home.spec.ts:3:1 › home\n\n    Error: Screenshot comparison failed:\n      12345 pixels differ\n`;
const TIMEOUT = (n) => `  ${n}) [chromium] › journeys/login.spec.ts:3:1 › login\n\n    TimeoutError: page.waitForURL: Timeout 30000ms exceeded.\n`;

function runStep(report, { exitCode = 1, blocking = "false" } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "visual-"));
  writeFileSync(join(dir, "report.txt"), report);
  const out = join(dir, "output");
  writeFileSync(out, "");
  const result = spawnSync("bash", ["-e", "-o", "pipefail", "-c", compareScript()], {
    encoding: "utf8",
    timeout: 20000,
    env: {
      PATH: process.env.PATH,
      RUNNER_TEMP: dir,
      WORKDIR: dir,
      UPDATE: "false",
      BLOCKING: blocking,
      TEST_COMMAND: `cat report.txt; exit ${exitCode}`,
      GITHUB_OUTPUT: out,
    },
  });
  return { status: result.status, text: result.stdout + result.stderr, output: readFileSync(out, "utf8") };
}

test("only_image_diffs_stay_a_warning", () => {
  const r = runStep(DIFF(1) + DIFF(2));
  assert.equal(r.status, 0);
  assert.match(r.text, /::warning/);
  assert.match(r.output, /differs=true/);
});

test("a_timeout_fails_the_check", () => {
  const r = runStep(DIFF(1) + TIMEOUT(2));
  assert.equal(r.status, 1);
  assert.match(r.text, /::error/);
});

test("a_run_with_no_journey_result_fails_the_check", () => {
  const r = runStep("Error: No tests found\n");
  assert.equal(r.status, 1);
  assert.match(r.text, /::error/);
});

test("a_green_run_stays_quiet", () => {
  const r = runStep("  2 passed\n", { exitCode: 0 });
  assert.equal(r.status, 0);
  assert.doesNotMatch(r.text, /::(warning|error)/);
});

test("a_blocking_run_fails_on_a_diff", () => {
  assert.equal(runStep(DIFF(1), { blocking: "true" }).status, 1);
});

test("the_summary_counts_failures_by_cause", () => {
  const r = runStep(DIFF(1) + DIFF(2) + TIMEOUT(3) + TIMEOUT(4) + TIMEOUT(5));
  assert.match(r.text, /2 journeys differ from the baselines/);
  assert.match(r.text, /3 journeys failed with an error/);
});
