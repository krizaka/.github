import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, readdirSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { closedNote, closeUselessPinPrs, consumerRuns, failure, fetchPinState, grantAskedScopes, movePins, pinBranch, pinFiles, pinPattern, pinMoveDecision, pinPrDecision, presentPins, propagateRepo, publishPinPr, pushArgs, readComparison } from "./propagate-pins.mjs";

const OLD = "a".repeat(40);
const NEW = "b".repeat(40);

test("movePins moves only the pins of krizaka/.github, in workflows and local actions", () => {
  const root = mkdtempSync(join(tmpdir(), "pins-test-"));
  mkdirSync(join(root, ".github/workflows"), { recursive: true });
  mkdirSync(join(root, "actions/x"), { recursive: true });
  const ci = `uses: krizaka/.github/.github/workflows/node-ci.yml@${OLD} # main\n  - uses: actions/checkout@${OLD} # v7\n`;
  writeFileSync(join(root, ".github/workflows/ci.yml"), ci);
  writeFileSync(join(root, "actions/x/action.yml"), `uses: krizaka/.github/actions/sonar-scan@${OLD} # main\n`);
  writeFileSync(join(root, "README.md"), `krizaka/.github/x@${OLD}\n`);
  assert.equal(pinFiles(root).length, 2);
  assert.equal(movePins(root, NEW).length, 2);
  const after = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
  assert.match(after, new RegExp(`node-ci.yml@${NEW} # main`));
  assert.match(after, new RegExp(`actions/checkout@${OLD} # v7`), "another repository's pin is left alone");
  assert.equal(readFileSync(join(root, "README.md"), "utf8"), `krizaka/.github/x@${OLD}\n`, "prose is not a pin");
  assert.equal(movePins(root, NEW).length, 0, "idempotent");
});

test("--source moves the component.yml pins of krizaka/sovkora and leaves the org's own pins alone", () => {
  const root = mkdtempSync(join(tmpdir(), "pins-src-"));
  mkdirSync(join(root, ".github/workflows"), { recursive: true });
  writeFileSync(
    join(root, ".github/workflows/ci.yml"),
    `uses: krizaka/sovkora/.github/workflows/component.yml@${OLD} # main\n  uses: krizaka/.github/.github/workflows/node-ci.yml@${OLD} # main\n`,
  );
  assert.equal(movePins(root, NEW, "sovkora").length, 1);
  const after = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
  assert.match(after, new RegExp(`krizaka/sovkora/.github/workflows/component.yml@${NEW} # main`));
  assert.match(after, new RegExp(`krizaka/.github/.github/workflows/node-ci.yml@${OLD} # main`));
  assert.equal(movePins(root, NEW, "sovkora").length, 0, "idempotent");
  assert.ok(pinPattern(".github").test("krizaka/.github/x@" + OLD), "the default source is the org's .github");
  assert.ok(!pinPattern("sovkora").test("krizaka/sovkora-edge-service/x@" + OLD), "the source name is exact");
});

test("the push carries the app's token through gh's credential helper (a runner has none: every push of 2026-10-29 failed), and a failure says why", () => {
  const args = pushArgs("/w/repo", "deps/x");
  assert.deepEqual(args.slice(-5), ["push", "-q", "-f", "origin", "deps/x"]);
  assert.ok(args.includes("credential.helper=!gh auth git-credential"));
  assert.ok(args.indexOf("credential.helper=") < args.indexOf("credential.helper=!gh auth git-credential"), "the helper list is reset first");
  assert.equal(failure(Object.assign(new Error("Command failed: git push\nsecond"), { stderr: "fatal: could not read Username\nmore" })), "Command failed: git push — fatal: could not read Username");
});

function fakeRun(open) {
  const calls = [];
  const run = (cmd, args) => {
    calls.push([cmd, ...args]);
    if (args[0] === "api" && String(args[1]).includes("/pulls?state=open")) return JSON.stringify(open);
    if (args[0] === "pr") return "https://github.com/krizaka/r/pull/9";
    return "";
  };
  return { run, calls };
}
const input = { repo: "r", branch: "deps/org-workflow-pins", title: "T", body: "B" };

test("the pin branch is stable: no sha in its name", () => {
  assert.equal(pinBranch("org workflow pins"), "deps/org-workflow-pins");
});

test("an open PR of the same head is updated in place, never created again", () => {
  const { run, calls } = fakeRun([{ number: 4, url: "https://github.com/krizaka/r/pull/4", head: "deps/org-workflow-pins" }]);
  assert.equal(publishPinPr({ ...input, run }), "https://github.com/krizaka/r/pull/4");
  assert.ok(!calls.some((c) => c[1] === "pr"), "no gh pr create");
  assert.ok(calls.some((c) => c.includes("repos/krizaka/r/pulls/4") && c.includes("PATCH") && c.includes("title=T")));
});

test("without an open PR one is created, and the older sha-named PRs are closed as superseded", () => {
  const { run, calls } = fakeRun([
    { number: 2, url: "u2", head: "deps/org-workflow-pins-1234abcd" },
    { number: 3, url: "u3", head: "deps/other-thing" },
  ]);
  assert.equal(publishPinPr({ ...input, run }), "https://github.com/krizaka/r/pull/9");
  assert.ok(calls.some((c) => c[1] === "pr" && c[2] === "create"));
  assert.ok(calls.some((c) => c.includes("repos/krizaka/r/issues/2/comments") && c.includes("body=Superseded by #9")));
  assert.ok(calls.some((c) => c.includes("repos/krizaka/r/pulls/2") && c.includes("state=closed")));
  assert.ok(!calls.some((c) => c.some((x) => String(x).includes("/3"))), "unrelated PRs are left alone");
  assert.ok(!calls.some((c) => c[0] === "git" || c.includes("DELETE")), "a superseded pin branch is not deleted unless the caller asks");
});

test("the org pins never wait for .github to be at 0 open pull requests (CTO rules review 2026-11-05)", () => {
  const src = readFileSync(new URL("./propagate-pins.mjs", import.meta.url), "utf8");
  assert.ok(!src.includes("repos/krizaka/.github/pulls"), "no count of .github's open pull requests");
  assert.ok(!/openPrsToWait/.test(src));
});

test("any other open pin PR of the repository is closed as superseded, whatever its head", () => {
  const { run, calls } = fakeRun([
    { number: 5, url: "u5", head: "deps/org-workflow-pins", title: "ci(deps): the org workflow pins move to krizaka/.github@aaaaaaaa" },
    { number: 6, url: "u6", head: "chore/pins-by-hand", title: "ci(deps): the org workflow pins move to krizaka/.github@cccccccc" },
  ]);
  publishPinPr({ ...input, title: "ci(deps): the org workflow pins move to krizaka/.github@bbbbbbbb", run });
  assert.ok(calls.some((c) => c.includes("repos/krizaka/r/issues/6/comments") && c.includes("body=Superseded by #5")));
  assert.ok(!calls.some((c) => c.includes("repos/krizaka/r/issues/5/comments")), "the standing PR is never closed");
});

test("guard: the workflow cannot open a second pin PR in a repository (no push trigger, one serial run, a stable branch)", () => {
  const yml = readFileSync(new URL("../.github/workflows/propagate-pins.yml", import.meta.url), "utf8");
  const on = yml.slice(yml.indexOf("\non:"), yml.indexOf("\npermissions:"));
  assert.ok(!/^\s{2}push:/m.test(on), "pins move once a day or on a release, not on every merge");
  assert.match(on, /schedule:/);
  assert.match(yml, /concurrency:\s*\n\s+group: propagate-pins\s*\n\s+cancel-in-progress: false/, "runs are serial");
  const src = readFileSync(new URL("./propagate-pins.mjs", import.meta.url), "utf8");
  assert.ok(!/pinBranch\([^)]*sha/i.test(src) && !/branch\s*=\s*`[^`]*\$\{sha/.test(src), "the branch never carries a sha");
});

// At most one pin PR per repository per UTC day, across all sources (founder, 2026-11-05: 173 pin PRs closed unmerged in 14 days).
const TODAY = "2026-11-05";
const ORG = { branch: "deps/org-workflow-pins", label: "org workflow pins" };
const pr = (number, head, state, created, title = `ci(deps): the org workflow pins move to krizaka/.github@aaaaaaaa`) => ({
  number,
  head,
  state,
  title,
  createdAt: `${created}T10:17:00Z`,
});

test("pinPrDecision: no pin PR at all → create", () => {
  const d = pinPrDecision({ ...ORG, prs: [pr(1, "feat/x", "open", TODAY, "feat: x")], today: TODAY, headDates: {} });
  assert.equal(d.action, "create");
});

test("pinPrDecision: the open pin PR on the same branch, head from an earlier day → update in place", () => {
  const d = pinPrDecision({ ...ORG, prs: [pr(4, ORG.branch, "open", "2026-11-03")], today: TODAY, headDates: { 4: "2026-11-04T10:17:00Z" } });
  assert.equal(d.action, "update");
  assert.equal(d.pr, 4);
});

test("pinPrDecision: the open pin PR on the same branch already moved today → skip", () => {
  const d = pinPrDecision({ ...ORG, prs: [pr(4, ORG.branch, "open", "2026-11-03")], today: TODAY, headDates: { 4: `${TODAY}T10:17:00Z` } });
  assert.equal(d.action, "skip");
  assert.match(d.reason, /today/);
});

test("pinPrDecision: a pin PR created today and already merged or closed → skip until tomorrow", () => {
  for (const state of ["closed", "merged"]) {
    const d = pinPrDecision({ ...ORG, prs: [pr(7, ORG.branch, state, TODAY)], today: TODAY, headDates: {} });
    assert.equal(d.action, "skip", state);
    assert.match(d.reason, /#7/);
  }
});

test("pinPrDecision: another source's pin PR open in the repository → skip (one pin PR per repository at a time)", () => {
  const other = pr(8, "deps/sovkora-workflow-pins", "open", "2026-11-01", "ci(deps): the sovkora workflow pins move to krizaka/sovkora@cccccccc");
  const d = pinPrDecision({ ...ORG, prs: [other], today: TODAY, headDates: { 8: "2026-11-01T00:00:00Z" } });
  assert.equal(d.action, "skip");
  assert.match(d.reason, /#8/);
});

test("pinPrDecision: another source's pin PR created today (merged) counts for the day too", () => {
  const other = pr(8, "deps/sovkora-workflow-pins", "merged", TODAY, "ci(deps): the sovkora workflow pins move to krizaka/sovkora@cccccccc");
  assert.equal(pinPrDecision({ ...ORG, prs: [other], today: TODAY, headDates: {} }).action, "skip");
  const mine = pr(4, ORG.branch, "open", "2026-11-02");
  assert.equal(pinPrDecision({ ...ORG, prs: [other, mine], today: TODAY, headDates: { 4: "2026-11-02T00:00:00Z" } }).action, "skip", "no update the day another pin PR went out");
});

test("pinPrDecision: a new day after yesterday's merge → create", () => {
  const d = pinPrDecision({ ...ORG, prs: [pr(7, ORG.branch, "merged", "2026-11-04")], today: TODAY, headDates: {} });
  assert.equal(d.action, "create");
});

test("pinPrDecision: an old sha-named pin PR of the same source still open does not block (publishPinPr supersedes it)", () => {
  const old = pr(2, "deps/org-workflow-pins-1234abcd", "open", "2026-10-20");
  assert.equal(pinPrDecision({ ...ORG, prs: [old], today: TODAY, headDates: {} }).action, "create");
});

test("listPinPrs keeps only the pin family and reads the head date of the open one through gh (no network in tests)", () => {
  const rows = [
    { number: 4, head: ORG.branch, sha: "s4", state: "open", merged: false, title: "ci(deps): the org workflow pins move to krizaka/.github@aaaaaaaa", createdAt: "2026-11-03T10:17:00Z" },
    { number: 5, head: "feat/x", sha: "s5", state: "open", merged: false, title: "feat: x", createdAt: "2026-11-05T01:00:00Z" },
    { number: 6, head: "chore/pins-by-hand", sha: "s6", state: "closed", merged: true, title: "ci(deps): the org workflow pins move to krizaka/.github@bbbbbbbb", createdAt: "2026-11-05T01:00:00Z" },
  ];
  const calls = [];
  const run = (cmd, args) => {
    calls.push([cmd, ...args]);
    if (String(args[1]).startsWith("repos/krizaka/r/pulls?state=all&per_page=30")) return JSON.stringify(rows);
    if (args[1] === "repos/krizaka/r/commits/s4") return "2026-11-04T10:17:00Z\n";
    if (String(args[1]).startsWith("repos/krizaka/r/pulls?state=open&per_page=100")) return JSON.stringify(rows.filter((r) => r.state === "open"));
    throw new Error(`unexpected ${args.join(" ")}`);
  };
  const { prs, headDates } = fetchPinState({ repo: "r", branch: ORG.branch, run });
  assert.deepEqual(prs.map((p) => [p.number, p.state]), [[4, "open"], [6, "merged"]]);
  assert.deepEqual(headDates, { 4: "2026-11-04T10:17:00Z" });
  assert.equal(calls.length, 3, "the recent ones, the open ones, one head commit");
});

test("guard: the pins move once a day, never hourly", () => {
  const yml = readFileSync(new URL("../.github/workflows/propagate-pins.yml", import.meta.url), "utf8");
  const crons = [...yml.matchAll(/cron:\s*"([^"]+)"/g)].map((m) => m[1]);
  assert.equal(crons.length, 1);
  const [minute, hour] = crons[0].split(/\s+/);
  assert.match(minute, /^\d+$/);
  assert.match(hour, /^\d+$/, "one hour of the day, not `*`");
  assert.match(yml, /at most one pin PR per repository per day/);
  const src = readFileSync(new URL("./propagate-pins.mjs", import.meta.url), "utf8");
  assert.ok(src.indexOf("pinPrDecision(") < src.indexOf('"repo", "clone"'), "the decision comes before the clone");
});

// A pin that moves to a reusable workflow asking a new scope would be a startup_failure in the caller (krizaka-internal#4840:
// node-ci's sonar job asks actions: read for the proven pull-request run's coverage): the pin pull request grants it on the caller job.
const CALLEE = "name: node-ci\non:\n  workflow_call:\npermissions:\n  contents: read\njobs:\n  sonar:\n    runs-on: ubuntu-latest\n    permissions:\n      contents: read\n      actions: read  # the coverage\n    steps:\n      - run: echo\n";
const callerOf = (perms) => `name: CI\non: push\npermissions:\n  contents: read\njobs:\n  ci:\n    uses: krizaka/.github/.github/workflows/node-ci.yml@${NEW} # main\n${perms}    with:\n      sonar: true\n  other:\n    runs-on: ubuntu-latest\n    permissions:\n      contents: read\n    steps:\n      - run: echo\n`;
const readCallee = (file) => (file === "node-ci.yml" ? CALLEE : null);

test("grantAskedScopes adds the scope the moved reusable workflow asks to the caller job's own block, once", () => {
  const before = callerOf("    permissions:\n      contents: read\n");
  const after = grantAskedScopes(before, readCallee);
  assert.match(after, /\n {4}permissions:\n {6}contents: read\n {6}actions: read {2}# asked by node-ci\.yml \(propagate-pins\)\n {4}with:/);
  assert.equal(after.match(/actions: read/g).length, 1, "only the caller job, not the other job");
  assert.equal(grantAskedScopes(after, readCallee), after, "idempotent");
});

test("grantAskedScopes leaves a job that already grants enough, an unknown callee and a job with no block of its own", () => {
  const enough = callerOf("    permissions:\n      contents: read\n      actions: write # reruns\n");
  assert.equal(grantAskedScopes(enough, readCallee), enough);
  const unknown = callerOf("    permissions:\n      contents: read\n").replace("node-ci.yml", "expo-ci.yml");
  assert.equal(grantAskedScopes(unknown, readCallee), unknown);
  const noBlock = callerOf("");
  assert.equal(grantAskedScopes(noBlock, readCallee), noBlock, "the conformance check caller-permissions names it");
});

test("movePins grants the asked scopes in the files whose pins moved, read from the new callee", () => {
  const root = mkdtempSync(join(tmpdir(), "pins-grant-"));
  mkdirSync(join(root, ".github/workflows"), { recursive: true });
  const file = join(root, ".github/workflows/ci.yml");
  writeFileSync(file, callerOf("    permissions:\n      contents: read\n").replace(NEW, OLD));
  assert.equal(movePins(root, NEW, ".github", readCallee).length, 1);
  assert.match(readFileSync(file, "utf8"), new RegExp(`node-ci.yml@${NEW}[^]*actions: read`));
});

test("movePins reads the callee from this checkout: the real node-ci.yml asks actions: read, so its callers get it", () => {
  const root = mkdtempSync(join(tmpdir(), "pins-real-"));
  mkdirSync(join(root, ".github/workflows"), { recursive: true });
  const file = join(root, ".github/workflows/ci.yml");
  writeFileSync(file, callerOf("    permissions:\n      contents: read\n").replace(NEW, OLD));
  movePins(root, NEW);
  assert.match(readFileSync(file, "utf8"), /actions: read {2}# asked by node-ci\.yml/);
});

// A pin PR moves every reference to the krizaka/.github sha: the `uses:` lines and the `ref:` of a checkout of krizaka/.github (krizaka-internal#7221).
test("movePins also moves the ref of a checkout of krizaka/.github, and leaves the ref of another repository's checkout", () => {
  const root = mkdtempSync(join(tmpdir(), "pins-ref-"));
  mkdirSync(join(root, ".github/workflows"), { recursive: true });
  const step = (repository, order) => {
    const rows = [`          repository: ${repository}`, `          ref: ${OLD} # main`];
    return `      - uses: actions/checkout@${OLD} # v7\n        with:\n${(order === "ref-first" ? rows.reverse() : rows).join("\n")}\n          path: x\n`;
  };
  const wf = `jobs:\n  a:\n    uses: krizaka/.github/.github/workflows/node-ci.yml@${OLD} # main\n  b:\n    steps:\n${step("krizaka/.github")}${step("krizaka/.github", "ref-first")}${step("krizaka/other")}`;
  writeFileSync(join(root, ".github/workflows/ci.yml"), wf);
  assert.equal(movePins(root, NEW).length, 1);
  const after = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
  assert.match(after, new RegExp(`node-ci.yml@${NEW} # main`), "the uses: line moves");
  assert.equal(after.split(`ref: ${NEW} # main`).length - 1, 2, "both checkouts of krizaka/.github move their ref, comment kept");
  assert.equal(after.split(`ref: ${OLD} # main`).length - 1, 1, "the checkout of another repository keeps its ref");
  assert.match(after, new RegExp(`krizaka/other\\n\\s+ref: ${OLD}`));
  assert.equal(movePins(root, NEW).length, 0, "idempotent");
});

// No pin pull request when nothing a consumer runs has changed (krizaka-internal#8158: seven pull requests for one profile/README.md).
const seen = (...files) => ({ files });
const move = (comparisons, checkedOut = []) => pinMoveDecision({ comparisons, checkedOut });

test("only files a consumer does not run changed: the repository is left alone, with the reason", () => {
  const d = move([{ pin: OLD, ...seen("profile/README.md", "docs/standards/guards.md", "README.md", "repos.json") }]);
  assert.equal(d.open, false);
  assert.match(d.reason, /nothing a consumer runs changed since aaaaaaaa/);
});

test("a workflow, an action, or a file they read from the pinned commit changed: the pull request is opened as today", () => {
  for (const file of [".github/workflows/node-ci.yml", "actions/test/action.yml", "scripts/check-expo-sdk.mjs", "docs/standards/expo-sdk.json", "docs/standards/lang/ruff.toml", "orchestration/release-consumers.json"]) {
    const d = move([{ pin: OLD, ...seen("profile/README.md", file) }]);
    assert.equal(d.open, true, file);
    assert.ok(d.reason.includes(file), file);
  }
});

test("pins on several commits: the change since the oldest one counts", () => {
  const d = move([{ pin: NEW, ...seen("profile/README.md") }, { pin: OLD, ...seen("actions/setup/action.yml") }]);
  assert.equal(d.open, true);
});

test("a comparison that cannot be read, or no pin found: the pull request is opened as today", () => {
  assert.equal(move([{ pin: OLD, ...seen("profile/README.md") }, { pin: NEW, error: "HTTP 404" }]).open, true);
  assert.equal(move([]).open, true);
});

test("readComparison: the files of an ahead comparison (renames included); an error, a diverged pin or a cut list is unreadable", () => {
  const answer = (out) => () => JSON.stringify(out);
  const read = (run) => readComparison({ pin: OLD, sha: NEW, run });
  assert.deepEqual(read(answer({ status: "ahead", count: 1, files: ["a", "old/a"] })), { files: ["a", "old/a"] });
  assert.ok(read(() => { throw new Error("HTTP 404"); }).error.includes("404"));
  assert.ok(read(answer({ status: "diverged", count: 0, files: [] })).error);
  assert.ok(read(answer({ status: "ahead", count: 300, files: [] })).error);
});

function consumer(ci) {
  const root = mkdtempSync(join(tmpdir(), "pins-consumer-"));
  mkdirSync(join(root, ".github/workflows"), { recursive: true });
  writeFileSync(join(root, ".github/workflows/ci.yml"), ci);
  return root;
}
const checkout = (withLines) => `    steps:\n      - uses: actions/checkout@${NEW} # v7\n        with:\n          repository: krizaka/.github\n          ref: ${OLD} # main\n${withLines}      - run: true\n`;

test("presentPins: every pinned commit, and the files a repository checks out at a pin count for it", () => {
  const root = consumer(`uses: krizaka/.github/.github/workflows/node-ci.yml@${NEW} # main\n${checkout("          sparse-checkout: |\n            repos.json\n            scripts/sonar-gate.mjs\n          sparse-checkout-cone-mode: false\n")}`);
  const { pins, checkedOut } = presentPins(root);
  assert.deepEqual(pins.sort(), [OLD, NEW]);
  assert.deepEqual(checkedOut, ["repos.json", "scripts/sonar-gate.mjs"]);
  assert.ok(consumerRuns("repos.json", checkedOut));
  assert.ok(!consumerRuns("repos.json"));
});

test("an open pin pull request older than the 30 most recent is still found", () => {
  const old = { number: 2, head: ORG.branch, sha: "s2", state: "open", merged: false, title: "ci(deps): the org workflow pins move to krizaka/.github@aaaaaaaa", createdAt: "2026-09-01T10:00:00Z" };
  const run = (cmd, args) => {
    const url = String(args[1]);
    if (url.includes("state=all")) return "[]";
    if (url.includes("state=open&per_page=100")) return JSON.stringify([old]);
    return "2026-09-01T10:00:00Z";
  };
  assert.deepEqual(fetchPinState({ repo: "r", branch: ORG.branch, run }).prs.map((p) => p.number), [2]);
});

test("presentPins: a sparse-checkout that is not a plain list counts every file, a blank line inside the list loses nothing", () => {
  const checkedOut = (lines) => presentPins(consumer(checkout(lines))).checkedOut;
  const cone = "          sparse-checkout-cone-mode: false\n";
  for (const form of ["|-\n            repos.json\n", ">-\n            repos.json\n", '|\n            "policy.json"\n', '"policy.json"\n', "/\n", "|\n            /\n", "\n            repos.json\n", "repos.json\n            policy.json\n", "|\n", "./repos.json\n"]) {
    assert.deepEqual(checkedOut(`          sparse-checkout: ${form}${cone}`), ["**"], JSON.stringify(form));
  }
  assert.deepEqual(checkedOut(`${cone}          sparse-checkout: |\n            repos.json\n\n            policy.json\n`), ["repos.json", "policy.json"]);
  assert.deepEqual(checkedOut(`          sparse-checkout: /scripts/\n${cone}`), ["scripts"]);
});

test("presentPins: a whole or cone-mode checkout at a pin reads any file", () => {
  for (const lines of ["", "          sparse-checkout: deploy\n"]) {
    assert.ok(consumerRuns("profile/README.md", presentPins(consumer(checkout(lines))).checkedOut), lines);
  }
});

test("an open pin pull request that became useless is closed with one line that says why; --dry-run closes nothing", () => {
  const prs = [pr(5, ORG.branch, "open", TODAY), pr(6, "feat/x", "open", TODAY, "feat: x"), pr(4, ORG.branch, "merged", TODAY)];
  const calls = [];
  const run = (cmd, args) => (calls.push([cmd, ...args]), "");
  const input = { repo: "r", prs, ...ORG, sha: NEW, reason: "nothing changed", run };
  assert.deepEqual(closeUselessPinPrs({ ...input, dry: true }), [5]);
  assert.equal(calls.length, 0);
  assert.deepEqual(closeUselessPinPrs(input), [5]);
  const comment = calls.find((c) => c.includes("repos/krizaka/r/issues/5/comments")).at(-1);
  assert.equal(comment, "body=Closed by propagate-pins: nothing changed.");
  assert.ok(calls.some((c) => c.includes("repos/krizaka/r/pulls/5") && c.includes("state=closed")));
  assert.equal(calls.length, 2);
});

test("the log names a closed pin pull request without a closing keyword before its number (it is pasted in pull requests)", () => {
  for (const dry of [true, false]) {
    assert.ok(closedNote([923], dry).includes("#923"));
    assert.doesNotMatch(closedNote([923], dry), /\b(close[sd]?|fix(es|ed)?|resolve[sd]?):?\s+#/i);
  }
  assert.equal(closedNote([], true), "");
});

// What the script does with its decision, on a fake gh and git: the clone writes the repository's pins.
const MID = "c".repeat(40);
const titled = (number, pinned) => ({ number, head: ORG.branch, sha: `s${number}`, state: "open", merged: false, title: `ci(deps): the org workflow pins move to krizaka/.github@${pinned.slice(0, 8)}`, createdAt: "2026-11-03T10:17:00Z" });

/** Runs propagateRepo on a repository pinned on `pins`; `changed` gives the files between a pin (8 hex) and the new commit. */
function propagate({ pins = [OLD], changed, prs = [], dry = false }) {
  const calls = [];
  const logs = [];
  const run = (cmd, args) => {
    calls.push([cmd, ...args].join(" "));
    const url = String(args[1]);
    if (cmd === "gh" && args[0] === "repo") {
      mkdirSync(join(args[3], ".github/workflows"), { recursive: true });
      writeFileSync(join(args[3], ".github/workflows/ci.yml"), pins.map((pin) => `uses: krizaka/.github/actions/test@${pin} # main\n`).join(""));
    }
    if (url.includes("/compare/")) {
      const files = changed[url.split("/compare/")[1].slice(0, 8)];
      return JSON.stringify({ status: "ahead", count: files.length, files });
    }
    if (url.includes("/pulls?state=")) return JSON.stringify(prs);
    if (url.includes("/commits/")) return "2026-11-04T10:17:00Z";
    return args[0] === "pr" ? "https://github.com/krizaka/r/pull/9" : "";
  };
  const dir = mkdtempSync(join(tmpdir(), "pins-run-"));
  propagateRepo({ repo: "r", dir, sha: NEW, source: ".github", ...ORG, today: TODAY, dry, run, log: (line) => logs.push(line) });
  return { calls, log: logs.join("\n"), pushed: calls.some((c) => c.includes(" push ")) };
}
const IDLE = ["profile/README.md"];
const USEFUL = ["actions/test/action.yml"];

test("propagateRepo: nothing a consumer runs changed: no push, no pull request, the reason is printed", () => {
  const { calls, log, pushed } = propagate({ changed: { aaaaaaaa: IDLE } });
  assert.equal(pushed, false);
  assert.ok(!calls.some((c) => c.startsWith("gh pr create")));
  assert.match(log, /r: left alone — nothing a consumer runs changed/);
});

test("propagateRepo: a useful change is pushed and its pull request opened", () => {
  const { calls, log, pushed } = propagate({ changed: { aaaaaaaa: USEFUL } });
  assert.equal(pushed, true);
  assert.ok(calls.some((c) => c.startsWith("gh pr create")));
  assert.match(log, /pull\/9/);
});

test("propagateRepo: two pins, the older one listed second, still move", () => {
  assert.equal(propagate({ pins: [MID, OLD], changed: { cccccccc: IDLE, aaaaaaaa: USEFUL } }).pushed, true);
});

test("propagateRepo: a useless standing pull request is closed, and left open by --dry-run", () => {
  const input = { changed: { aaaaaaaa: IDLE }, prs: [titled(5, MID)] };
  const real = propagate(input);
  assert.ok(real.calls.some((c) => c.includes("repos/krizaka/r/pulls/5 -f state=closed")));
  assert.equal(real.pushed, false);
  const dry = propagate({ ...input, dry: true });
  assert.ok(!dry.calls.some((c) => c.includes("state=closed")));
  assert.match(dry.log, /pin PR #5 would be closed/);
});

test("propagateRepo: a standing pull request that already carries what a consumer runs is not pushed again", () => {
  const { log, pushed, calls } = propagate({ changed: { aaaaaaaa: USEFUL, cccccccc: IDLE }, prs: [titled(5, MID)] });
  assert.equal(pushed, false);
  assert.ok(!calls.some((c) => c.includes("state=closed")));
  assert.match(log, /r: skip — #5 already carries what a consumer runs/);
});

test("propagateRepo: a standing pull request behind a useful change is updated", () => {
  const { calls, pushed } = propagate({ changed: { aaaaaaaa: USEFUL, cccccccc: USEFUL }, prs: [titled(5, MID)] });
  assert.equal(pushed, true);
  assert.ok(calls.some((c) => c.includes("PATCH repos/krizaka/r/pulls/5")));
});

// Guard: the folders consumerRuns counts are held against what the actions really read from their own commit.
const repoFile = (path) => new URL(`../${path}`, import.meta.url);
const under = (path) => path.replace(/^\.\.\//, "");

function readsOf(script) {
  const text = readFileSync(repoFile(script), "utf8");
  const dir = script.slice(0, script.lastIndexOf("/"));
  const imports = [...text.matchAll(/(?:from|new URL\()\s*"(\.\.?\/[^"]+)"/g)].map((m) => new URL(m[1], `file:///${dir}/`).pathname.slice(1));
  const joins = [...text.matchAll(/join\(here, "\.\.", ((?:"[^"]+",?\s*)+)\)/g)].map((m) => [...m[1].matchAll(/"([^"]+)"/g)].map((s) => s[1]).join("/"));
  return [...imports, ...joins];
}

test("guard: every file an action runs from the pinned commit, and what that file reads, counts as run by a consumer", () => {
  const queue = readdirSync(repoFile("actions")).flatMap((name) => {
    const yml = repoFile(`actions/${name}/action.yml`);
    return existsSync(yml) ? [...readFileSync(yml, "utf8").matchAll(/(?:action_path \}\}|ACTION_PATH\}?)\/\.\.\/(\.\.\/[\w./-]+)/g)].map((m) => under(m[1])) : [];
  });
  assert.ok(queue.includes("scripts/krizaka-release.mjs"), "the guard reads the actions");
  const read = new Set();
  for (const path of queue) {
    if (read.has(path)) continue;
    read.add(path);
    assert.ok(consumerRuns(path), `${path} is run from the pinned commit: add its folder to RUN_BY_CONSUMERS`);
    if (path.endsWith(".mjs")) queue.push(...readsOf(path));
  }
  assert.ok(read.has("docs/standards/expo-sdk.json") && read.has("orchestration/release-consumers.json"), "data files are followed");
});
