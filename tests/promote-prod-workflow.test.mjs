// promote-prod.yml read as text (no YAML dependency): who reaches the one token that can change production.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../.github/workflows/promote-prod.yml", import.meta.url), "utf8");
const jobs = Object.fromEntries(
  source.slice(source.indexOf("\njobs:\n") + 7).split(/^ {2}(?=[a-z][\w-]*:$)/m).slice(1).map((text) => [text.slice(0, text.indexOf(":")), text]),
);
/** A job's `if:` as one line. */
const conditionOf = (job) => job.match(/^ {4}if: >-\n((?: {6}.*\n)+)/m)[1].replace(/\s+/g, " ").trim();

test("only the founder's approve reaches the apply job", () => {
  const writers = Object.keys(jobs).filter((id) => /create-github-app-token|PRODUCTION_TOKEN|contents: write/.test(jobs[id]));
  assert.deepEqual(writers, ["apply"], "one job mints the token that moves production");
  assert.deepEqual(conditionOf(jobs.apply).split(" && "), [
    "inputs.mode == 'apply'",
    "github.event_name == 'issue_comment'",
    "!github.event.issue.pull_request",
    "github.event.issue.state == 'open'",
    "github.event.issue.user.login == 'github-actions[bot]'",
    "contains(github.event.issue.labels.*.name, 'prod-approval')",
    "startsWith(github.event.issue.title, 'Promote ')",
    "github.event.comment.user.id == 7701298",
    "github.event.comment.body == 'approve'",
  ]);
  assert.equal(conditionOf(jobs.deny), conditionOf(jobs.apply).replace("'approve'", "'deny'"));
});

test("nothing of an issue or a comment reaches a step", () => {
  const steps = Object.values(jobs).map((job) => job.slice(job.indexOf("    steps:"))).join("\n");
  assert.equal(steps.match(/github\.event[\w.]*/g), null, "the script reads the event's file");
});

test("the DigitalOcean tokens only read, and only the script holds them", () => {
  assert.deepEqual([...new Set(source.match(/secrets\.\w+/g))].sort(), ["secrets.DO_DEV_READ_TOKEN", "secrets.DO_PROD_READ_TOKEN", "secrets.RELEASE_APP_PRIVATE_KEY"]);
  const script = readFileSync(new URL("../scripts/promote-prod.mjs", import.meta.url), "utf8");
  const calls = [...script.matchAll(/\b(?:ocean|dev|prod)\("(\w+)"/g)].map((call) => call[1]);
  assert.ok(calls.length > 0);
  assert.deepEqual(calls.filter((method) => method !== "GET"), []);
});

test("a promotion that reached prod is probed, and so is every daily run", () => {
  for (const id of ["probe", "public-face"]) assert.ok(jobs[id].includes("(inputs.mode == 'probe' || needs.apply.outputs.live == 'true')"), id);
  assert.match(jobs.probe, /^ {6}access: closed$/m);
});

test("the script that holds the token is the one of the pinned workflow", () => {
  for (const id of ["request", "deny", "apply"]) assert.ok(jobs[id].includes("ref: ${{ fromJSON(toJSON(job)).workflow_sha }}"), id);
});

test("no npm package runs beside the App's key", () => {
  const installs = Object.keys(jobs).filter((id) => /\bnpm (?:ci|install|i|exec)\b|\bnpx\b|node_modules/.test(jobs[id]));
  assert.deepEqual(installs, ["public-face"]);
  assert.doesNotMatch(jobs["public-face"], /secrets\./);
});

test("the guard runs in the folder of its lockfile, where it finds the organisation's facts", () => {
  const step = jobs["public-face"].slice(jobs["public-face"].indexOf("Every public route passes"));
  assert.match(step, /working-directory: tools\/export-guard\b/);
  const { dependencies } = JSON.parse(readFileSync(new URL("../tools/export-guard/package.json", import.meta.url), "utf8"));
  assert.deepEqual(Object.keys(dependencies), ["@krizaka/config", "@krizaka/org"]);
  for (const version of Object.values(dependencies)) assert.match(version, /^\d+\.\d+\.\d+$/);
});
