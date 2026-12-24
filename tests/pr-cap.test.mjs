import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pageOf } from "../scripts/conformance-publish.mjs";
import { exemptReason, laneOf, overCap, rulesFromPolicy, TRACKING_REPO, trackingBody, trackingWrite, verdict } from "../scripts/pr-cap.mjs";
import { findByKey } from "../scripts/red-run-issue.mjs";

const RULES = { enabled: true, cap: 5, fixMainExempt: true };
const lane = (name) => [{ name: `lane:${name}` }];
const pr = (number, extra = {}) => ({ number, user: { login: "someone" }, labels: lane("platform"), title: "feat: x", head: { ref: `feat/${number}` }, created_at: "2026-10-20T00:00:00Z", ...extra });
const open = (n, extra = {}) => Array.from({ length: n }, (_, i) => pr(i + 1, extra));

test("the rules come from policy.json: cap off by default, sixteen per lane, fix(main) exempt", () => assert.deepEqual(rulesFromPolicy(), { enabled: false, cap: 16, fixMainExempt: true }));

test("with the switch off, check passes every PR and report writes no over-the-cap issue", () => {
  const off = { ...RULES, enabled: false };
  assert.equal(verdict([...open(9), pr(50)], pr(50), off).ok, true);
  assert.match(verdict([...open(9), pr(50)], pr(50), off).message, /cap is off/);
  assert.deepEqual(overCap({ a: open(9) }, off), []);
  assert.match(trackingBody({ a: open(9) }, Date.parse("2026-10-21T00:00:00Z"), off), /cap is switched off/);
  assert.equal(trackingWrite({ org: "krizaka", issue: null, over: overCap({ a: open(9) }, off).length > 0, body: "x" }), null);
});

test("with the switch on, today's behaviour is back", () => {
  assert.equal(verdict([...open(5), pr(6)], pr(6), RULES).ok, false);
  assert.equal(overCap({ a: open(6) }, RULES).length, 1);
});

test("a PR with a lane label counts in that lane; the bot and the unlabelled have their own", () => {
  assert.equal(laneOf(pr(1, { labels: lane("verikora") })), "verikora");
  assert.equal(laneOf(pr(2, { labels: [], user: { login: "dependabot[bot]" } })), "dependabot");
  assert.equal(laneOf(pr(3, { labels: [{ name: "bug" }] })), "unlabelled");
});

test("a new PR passes while its lane's others are under the cap and fails as the one over it", () => {
  assert.equal(verdict(open(5), pr(5), RULES).ok, true, "4 others + itself = 5");
  assert.equal(verdict([...open(5), pr(6)], pr(6), RULES).ok, false, "5 others: it would be the 6th");
});

test("the cap is per lane: another lane's PRs do not fill it", () => {
  const others = open(8, { labels: lane("folioviv") });
  assert.equal(verdict([...others, pr(50)], pr(50), RULES).ok, true);
  assert.equal(verdict([...others, pr(50)], pr(50), RULES).others, 0);
  assert.equal(verdict([...others, ...open(5, { labels: lane("platform") }).map((p) => ({ ...p, number: p.number + 100 })), pr(50)], pr(50), RULES).ok, false);
});

test("the PR itself is not counted among the others", () => {
  assert.equal(verdict(open(5), pr(1), RULES).others, 4);
});

test("fix-main is neither blocked nor counted when the policy says so, and counted when it does not", () => {
  const full = [...open(5), pr(60, { title: "fix(main): red lint" })];
  assert.equal(verdict(full, pr(70, { title: "fix(main): x" }), RULES).ok, true, "fix-main by title");
  assert.equal(verdict(full, pr(71, { labels: [...lane("platform"), { name: "fix-main" }] }), RULES).ok, true, "fix-main by label");
  assert.equal(verdict([...open(4), pr(60, { title: "fix(main): red" })], pr(72), RULES).ok, true, "a fix-main PR does not fill the cap");
  assert.equal(verdict([...open(4), pr(60, { title: "fix(main): red" })], pr(72), { ...RULES, fixMainExempt: false }).ok, false, "counted when not exempt");
  assert.equal(verdict(full, pr(99, { title: "fix(ui): x" }), RULES).ok, false, "only fix(main)");
});

test("Dependabot security, the pin PR and release PRs are exempt, an ordinary Dependabot bump is not", () => {
  const full = open(6);
  const bot = { login: "dependabot[bot]" };
  assert.equal(verdict(full, pr(90, { user: bot, labels: [{ name: "security" }] }), RULES).ok, true);
  assert.equal(verdict([...open(5, { labels: [], user: bot })], pr(91, { user: bot, labels: [{ name: "dependencies" }] }), RULES).ok, false, "the dependabot lane is full");
  assert.equal(verdict(full, pr(92, { head: { ref: "deps/pins-eabaefb8" } }), RULES).ok, true);
  assert.equal(verdict(full, pr(93, { head: { ref: "changeset-release/main" }, title: "Version Packages" }), RULES).ok, true);
  assert.equal(verdict(full, pr(94, { head: { ref: "release-please--branches--main" } }), RULES).ok, true);
  assert.equal(exemptReason(pr(95), RULES), null);
  assert.equal(exemptReason(pr(96, { head: { ref: "deps/a/b" } }), RULES), null, "only the single-segment deps/<label> branch");
});

test("overCap names the lanes above the cap per repository, most loaded first, with their oldest PRs", () => {
  const old = pr(1, { created_at: "2026-10-01T00:00:00Z" });
  const byRepo = { a: open(5), b: [old, ...open(8).slice(1)], c: open(10), d: [], e: [...open(6, { labels: lane("x") }), ...open(6, { labels: lane("y") }).map((p) => ({ ...p, number: p.number + 50 }))] };
  const over = overCap(byRepo, RULES);
  assert.deepEqual(over.map((o) => [o.repo, o.lane, o.count]), [["c", "platform", 10], ["b", "platform", 8], ["e", "x", 6], ["e", "y", 6]]);
  assert.equal(over[1].oldest[0].number, 1);
  assert.equal(over[1].oldest.length, 3);
});

test("the tracking body lists the lanes over the cap, or says all is well", () => {
  const now = Date.parse("2026-10-30T12:00:00Z");
  const body = trackingBody({ a: open(5), c: [pr(7, { created_at: "2026-10-17T12:00:00Z" }), ...open(5)] }, now, RULES);
  assert.match(body, /\| c \| platform \| 6 \| #7 \(13 d\)/);
  assert.doesNotMatch(body, /\| a \|/);
  assert.match(trackingBody({ a: open(3) }, now, RULES), /at or under the cap of 5/);
});

test("the workflow runs the report on a schedule and the check as a reusable, literally named job", () => {
  const text = readFileSync(".github/workflows/pr-cap.yml", "utf8");
  assert.match(text, /schedule:/);
  assert.match(text, /workflow_call:/);
  assert.match(text, /name: PR cap\n/);
  assert.match(text, /pr-cap\.mjs check/);
  assert.match(text, /pr-cap\.mjs report/);
});

test("the tracking issue lives in krizaka-internal, never in a public repository (krizaka-internal#2794)", () => {
  assert.equal(TRACKING_REPO, "krizaka-internal");
  const opened = trackingWrite({ org: "krizaka", issue: undefined, over: true, body: "table" });
  assert.equal(opened.path, "repos/krizaka/krizaka-internal/issues");
  assert.equal(opened.method, "POST");
  assert.ok(opened.body.labels.includes("alert"), "the alert label keeps the lookup small");
  const updated = trackingWrite({ org: "krizaka", issue: { number: 2792 }, over: false, body: "table" });
  assert.deepEqual([updated.path, updated.method, updated.body.state], ["repos/krizaka/krizaka-internal/issues/2792", "PATCH", "closed"]);
  for (const w of [opened, updated]) assert.doesNotMatch(w.path, /\/\.github\//);
});

test("the report finds its own tracking issue again by its key, and writes nothing when no lane is over and none exists", () => {
  const written = trackingWrite({ org: "krizaka", issue: undefined, over: true, body: "table" });
  const issues = [{ number: 9, body: "another alert" }, { number: 2792, body: written.body.body }];
  assert.equal(findByKey(issues, "pr-cap").number, 2792);
  assert.equal(trackingWrite({ org: "krizaka", issue: undefined, over: false, body: "table" }), null);
});

test("footer_is_montreal_time_with_zone", () => {
  const winter = trackingBody({}, Date.parse("2026-12-10T15:30:00Z"), RULES);
  assert.match(winter, /\(2026-12-10 10:30 HNE\)/);
  const summer = trackingBody({}, Date.parse("2026-07-10T15:30:00Z"), RULES);
  assert.match(summer, /\(2026-07-10 11:30 HAE\)/);
});

test("conformance_page_is_montreal_time", () => {
  const page = pageOf({ generatedAt: "2026-12-10T03:30:00.000Z", runUrl: null, matrix: "m" });
  assert.match(page, /Generated 2026-12-09 22:30 HNE by/);
});

// The flag reader was `argv[argv.indexOf(name) + 1]`: with the flag absent, indexOf is -1 and the value read was the first argument,
// so the script asked GitHub for a repository named after it. The command line is parsed by node:util `parseArgs`, strict.
test("a missing flag is never the first argument", () => {
  // GitHub as a stub that refuses every call and names it: a request means a value was read from somewhere.
  const stub = `data:text/javascript,${encodeURIComponent('globalThis.fetch = async (url) => { throw new Error("requested " + url); };')}`;
  const run = (args) => spawnSync(process.execPath, ["--import", stub, new URL("../scripts/pr-cap.mjs", import.meta.url).pathname, ...args], { encoding: "utf8" });
  const missing = run(["check", "--pr", "5"]);
  assert.notEqual(missing.status, 0);
  assert.doesNotMatch(missing.stderr, /requested /, "no request is made without the repository");
  assert.match(missing.stderr, /--repo/, "the message names the missing flag");
  assert.match(run(["check", "--repo", "krizaka/example", "--nope", "1"]).stderr, /Unknown option '--nope'/, "an unknown flag is refused");
  assert.match(run(["check", "--repo"]).stderr, /'--repo <value>' argument missing/, "a flag with no value is refused");
});
