import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { test } from "node:test";

import { globToRegExp } from "../scripts/ci-scope.mjs";
import { runLines } from "../scripts/own-test-runs.mjs";

// A test file that no CI job runs can go red on main and nobody sees it (krizaka/.github#489, krizaka-internal#2095). This guard
// lists the tracked `*.test.mjs` files and the runners of the workflows, and names each file no runner reaches. A runner is:
//   - a path argument of a `node --test` command in a `run:` step;
//   - `npm test` in a `run:` step: the `test` script of the package.json in the step's folder (its `working-directory:`, else the
//     job's `defaults.run.working-directory:`, else the root);
//   - a job that calls node-ci.yml or krizaka-ci.yml of this repository: the `test-script` of its `with:` (default `test`, empty
//     skips it) in its `working-directory:` (default the root); a pages-site.yml call when its `test-command` is `npm test`.
// Only `run:` values are read, so a path in a comment or in an input `description:` runs nothing.
const root = new URL("..", import.meta.url).pathname;

/** The called workflows that run the `test-script` of the caller's package.json. */
const RUNS_SCRIPT = ["node-ci.yml", "krizaka-ci.yml"];

const scalar = (value) =>
  value
    .replace(/\s+#.*$/, "")
    .trim()
    .replace(/^(["'])(.*)\1$/, "$2");
const indentOf = (line) => line.search(/\S/);
const folderOf = (value = "") => value.replace(/^\.\/?/, "").replace(/\/$/, "");

/** The value of `key:` at one indentation of a block, or undefined. */
function valueOf(lines, indent, key) {
  const line = lines.find((l) => l.startsWith(`${" ".repeat(indent)}${key}:`));
  return line === undefined ? undefined : scalar(line.slice(indent + key.length + 1));
}

/** The lines under `key:` at one indentation: every following line that is indented deeper. */
function blockOf(lines, indent, key) {
  const at = lines.findIndex((l) => l.startsWith(`${" ".repeat(indent)}${key}:`));
  if (at < 0) return [];
  const end = lines.findIndex((l, i) => i > at && l.trim() !== "" && indentOf(l) <= indent);
  return lines.slice(at + 1, end < 0 ? undefined : end);
}

/** The jobs of a workflow, each as its lines (GitHub's two-space layout, the one actionlint and prettier keep here). */
function jobsOf(text) {
  const jobs = [];
  for (const line of blockOf(text.split("\n"), 0, "jobs")) {
    if (/^ {2}[\w-]+:\s*(#.*)?$/.test(line)) jobs.push([]);
    else jobs.at(-1)?.push(line);
  }
  return jobs;
}

/** The steps of a job, each as its lines. */
function stepsOf(job) {
  const steps = [];
  for (const line of blockOf(job, 4, "steps")) {
    if (line.startsWith("      - ")) steps.push([]);
    steps.at(-1)?.push(line);
  }
  return steps;
}

const stepFolder = (step) => step.map((l) => /^ {6}(?:- | {2})working-directory:(.*)$/.exec(l)?.[1]).find((v) => v !== undefined);
const jobFolder = (job) => blockOf(job, 4, "defaults").map((l) => /^\s+working-directory:(.*)$/.exec(l)?.[1]).find((v) => v !== undefined);

const simpleCommands = (command) => command.split(/&&|\|\||[;|]/).map((part) => part.trim().split(/\s+/).filter(Boolean));
/** The path arguments of the `node --test` commands of one command line. */
const testPaths = (command) =>
  simpleCommands(command)
    .filter((words) => words[0] === "node" && words.includes("--test"))
    .flatMap((words) => words.slice(1).filter((word) => !word.startsWith("-")));
const runsNpmTest = (command) => simpleCommands(command).some((words) => words[0] === "npm" && words[1] === "test");

/**
 * The globs CI runs, relative to the root.
 * @param {{ workflows: Record<string, string>, packages: Record<string, { scripts?: Record<string, string> }> }} tree
 *   `workflows`: text by file name; `packages`: package.json by folder ("" is the root).
 */
function runnerGlobs({ workflows, packages }) {
  const under = (folder, globs) => globs.map((glob) => (folder ? `${folder}/${glob}` : glob));
  const scriptGlobs = (folder, script) => under(folder, testPaths(packages[folder]?.scripts?.[script] ?? ""));
  const ofCall = (called, job) => {
    const given = (key) => valueOf(blockOf(job, 4, "with"), 6, key);
    const folder = folderOf(given("working-directory"));
    if (RUNS_SCRIPT.includes(called)) return scriptGlobs(folder, given("test-script") ?? "test");
    return called === "pages-site.yml" && runsNpmTest(given("test-command") ?? "") ? scriptGlobs(folder, "test") : [];
  };
  const ofStep = (step, job) => {
    const folder = folderOf(scalar(stepFolder(step) ?? jobFolder(job) ?? ""));
    return runLines(step.join("\n")).flatMap(({ command }) => [...under(folder, testPaths(command)), ...(runsNpmTest(command) ? scriptGlobs(folder, "test") : [])]);
  };
  return Object.values(workflows)
    .flatMap(jobsOf)
    .flatMap((job) => {
      const called = /^\.\/\.github\/workflows\/([\w.-]+)$/.exec(valueOf(job, 4, "uses") ?? "")?.[1];
      return called ? ofCall(called, job) : stepsOf(job).flatMap((step) => ofStep(step, job));
    });
}

/** The test files no runner reaches. */
function unrun({ files, workflows, packages }) {
  const runners = runnerGlobs({ workflows, packages }).map(globToRegExp);
  return files.filter((file) => !runners.some((runner) => runner.test(file)));
}

const script = (globs, extra = {}) => ({ scripts: { test: `node --test --test-force-exit ${globs}`, ...extra } });

test("a tracked test file that no runner names is refused, by its path", () => {
  const workflows = {
    "ci.yml": `
on:
  workflow_call:
    inputs:
      note:
        description: "node --test described/*.test.mjs"
jobs:
  lint:
    runs-on: ubuntu-latest
    steps:
      # node --test commented/a.test.mjs
      - name: node --test named/a.test.mjs
        run: |
          # node --test commented/b.test.mjs
          echo lint
  skipped:
    uses: ./.github/workflows/node-ci.yml
    with:
      working-directory: skipped
      test-script: ""
  other:
    uses: ./.github/workflows/security-scan.yml
    with:
      working-directory: other
`,
  };
  const packages = {
    "": script("unused/*.test.mjs", { precheck: "node --test precheck/*.test.mjs" }),
    orphan: script("tests/*.test.mjs"),
    skipped: script("tests/*.test.mjs"),
    other: script("tests/*.test.mjs"),
  };
  const files = [
    "described/a.test.mjs",
    "commented/a.test.mjs",
    "commented/b.test.mjs",
    "named/a.test.mjs",
    "orphan/tests/a.test.mjs",
    "precheck/a.test.mjs",
    "skipped/tests/a.test.mjs",
    "other/tests/a.test.mjs",
    "unused/a.test.mjs",
  ];
  assert.deepEqual(unrun({ files, workflows, packages }), files, "no job runs the root script either: every path is named");
  const run = { "run.yml": "jobs:\n  unit:\n    steps:\n      - run: node --test commented/a.test.mjs\n" };
  assert.deepEqual(unrun({ files: ["commented/a.test.mjs", "commented/b.test.mjs"], workflows: run, packages }), ["commented/b.test.mjs"]);
});

test("each runner form runs the test files of its folder", () => {
  const workflows = {
    "lint.yml": `
jobs:
  lint:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Unit tests
        run: node --test direct/a.test.mjs direct/sub/*.test.mjs # the two suites
      - name: A package's own suite
        working-directory: stepdir
        run: |
          npm ci --ignore-scripts
          npm test
  tool:
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: tools/one
    steps:
      - run: npm ci && npm test
`,
    "selftest.yml": `
jobs:
  fixture:
    uses: ./.github/workflows/node-ci.yml
    with:
      working-directory: fixtures/app
      duplication: true
  pack:
    uses: ./.github/workflows/krizaka-ci.yml
    with:
      working-directory: "fixtures/pack"
  site:
    uses: ./.github/workflows/pages-site.yml
    with:
      working-directory: fixtures/site
      test-command: npm test
  sonar:
    uses: ./.github/workflows/node-ci.yml
    with:
      lint-script: ""
`,
  };
  const packages = {
    "": { scripts: { test: "mkdir -p coverage && node --test --test-reporter=lcov --test-reporter-destination=coverage/lcov.info tests/*.test.mjs actions/one/one.test.mjs" } },
    stepdir: script("tests/*.test.mjs"),
    "tools/one": script("test/*.test.mjs"),
    "fixtures/app": script("scripts/*.test.mjs"),
    "fixtures/pack": script("scripts/*.test.mjs"),
    "fixtures/site": script("scripts/*.test.mjs"),
  };
  const files = [
    "direct/a.test.mjs",
    "direct/sub/b.test.mjs",
    "stepdir/tests/a.test.mjs",
    "tools/one/test/a.test.mjs",
    "fixtures/app/scripts/a.test.mjs",
    "fixtures/pack/scripts/a.test.mjs",
    "fixtures/site/scripts/a.test.mjs",
    "tests/a.test.mjs",
    "actions/one/one.test.mjs",
  ];
  assert.deepEqual(unrun({ files, workflows, packages }), []);
  assert.deepEqual(unrun({ files: ["tests/deep/a.test.mjs", "direct/b.test.mjs"], workflows, packages }), ["tests/deep/a.test.mjs", "direct/b.test.mjs"], "a star stays in its folder");
  for (const [name, text] of Object.entries(workflows)) {
    const without = unrun({ files, workflows: { ...workflows, [name]: "" }, packages });
    assert.ok(without.length > 0, `${name} is what runs ${without.length} of them`);
  }
});

test("every tracked test file of the repository is run by a CI job", () => {
  const tracked = (...patterns) => execFileSync("git", ["ls-files", ...patterns], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean);
  const folder = `${root}.github/workflows/`;
  const workflows = Object.fromEntries(readdirSync(folder).filter((name) => name.endsWith(".yml")).map((name) => [name, readFileSync(folder + name, "utf8")]));
  const packages = Object.fromEntries(tracked("package.json", "*/package.json").map((file) => [folderOf(dirname(file)), JSON.parse(readFileSync(root + file, "utf8"))]));
  assert.deepEqual(unrun({ files: tracked("*.test.mjs"), workflows, packages }), [], "add the file to a runner (the root `npm test` of package.json, or its folder's own)");
});
