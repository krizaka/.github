// The rule registry and the conformance matrix (krizaka/.github#393).
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FIX_TYPES } from "../scripts/conformance-basics.mjs";
import { CHECK_TYPES } from "../scripts/conformance-checks.mjs";
import { readJson, missingFromOrg, missingMessage, appliesTo, evaluate, loadRules, patternOf, render, runCheck, scopeOf, snapshotOf, summarise, validateRules } from "../scripts/conformance.mjs";

const snap = (name, kind, files) => snapshotOf(name, kind, Object.keys(files), async (p) => files[p]);
const call = (w) => `jobs:\n  x:\n    uses: krizaka/.github/.github/workflows/${w}@${"a".repeat(40)} # main\n`;

test("the registry is valid: every rule has an issue, a check and a fix", () => {
  assert.deepEqual(validateRules(loadRules()), []);
});

test("it registers the rules the founder listed", () => {
  const ids = loadRules().map((r) => r.id);
  for (const id of ["security-scan", "shared-ci", "no-inline-sonar", "scorecard", "dependabot-config", "dependabot-automerge", "visual-regression", "agents-anti-slop", "edit-hook", "release-propagation", "workspace-guard", "expo-sdk-guard"]) {
    assert.ok(ids.includes(id), id);
  }
});

test("a rule without its check, or with an incomplete one, is refused", () => {
  assert.match(validateRules([{ id: "x", title: "t", issue: "krizaka/.github#1", fix: { type: "manual" } }]).join(), /no check/);
  assert.match(validateRules([{ id: "x", title: "t", issue: "krizaka/.github#1", fix: { type: "manual" }, check: { type: "file-exists" } }]).join(), /incomplete/);
  assert.match(validateRules([{ id: "x", title: "t", issue: "oops", check: { type: "file-exists", paths: ["a"] }, fix: { type: "manual" } }]).join(), /no issue/);
});

// A fix type that wrote for none of the 62 rules is gone with its branch of the fan-out (krizaka-internal#7945, STD-14).
test("a fix type is one the fan-out writes, or manual: any other is refused", () => {
  const fixed = (type) => validateRules([{ id: "x", title: "t", issue: "krizaka/.github#1", check: { type: "file-exists", paths: ["a"] }, fix: { type } }]).join();
  assert.match(fixed("write-section"), /no fix/);
  for (const type of FIX_TYPES) assert.equal(fixed(type), "", type);
  assert.deepEqual(FIX_TYPES, ["copy", "settings-hook", "agents-template", "manual"]);
});

// One handler per check type, and the list is its keys: a type with no handler cannot be listed, a handler cannot be left out.
test("the check types are the handlers' keys", async () => {
  const checked = (type) => validateRules([{ id: "x", title: "t", issue: "krizaka/.github#1", check: { type, checks: [{ type: "manual" }] }, fix: { type: "manual", note: "n" } }]).join();
  assert.ok(CHECK_TYPES.length > 30 && new Set(CHECK_TYPES).size === CHECK_TYPES.length);
  for (const type of CHECK_TYPES) {
    assert.doesNotMatch(checked(type), /no check/, `${type} is a check a rule may name`);
    const answer = await runCheck({ type, checks: [], paths: [], pattern: "x" }, snap("r", "npm", {})).catch((error) => ({ why: String(error) }));
    assert.doesNotMatch(String(answer.why), /^unknown check/, `${type} has its handler`);
  }
  assert.match(checked("nope"), /no check/);
  assert.deepEqual(await runCheck({ type: "nope" }, snap("r", "npm", {})), { ok: false, why: "unknown check nope" });
  // The registry describes some types and the fixes in its `checks` text: it names no type without a handler, and the fan-out's fixes.
  const [types, scope] = readJson(new URL("../docs/standards/rules.json", import.meta.url).pathname).checks.split("`applies`");
  const named = (text) => [...text.matchAll(/(?:^|[|:] )([a-z][a-z-]*) \{/g)].map((m) => m[1]);
  assert.ok(named(types).length > 10);
  for (const type of named(types)) assert.ok(CHECK_TYPES.includes(type), `rules.json describes ${type}, which has no handler`);
  assert.deepEqual(named(scope.split("`fix`")[1]), FIX_TYPES);
});

test("paused, archived and « Archive » repositories are out of scope", () => {
  const { active, paused } = scopeOf([
    { name: "a", status: "Complies", archived: false },
    { name: "b", status: "Rename → c", archived: false },
    { name: "p", status: "Paused (2026-10-25), private", archived: false },
    { name: "z", status: "Archive", archived: null },
    { name: "y", status: "Complies", archived: true },
  ]);
  assert.deepEqual(active.map((r) => r.name), ["a", "b"]);
  assert.deepEqual(paused.map((r) => r.name), ["p", "z", "y"]);
});

test("workflow-calls reads the called workflows, per stack", async () => {
  const check = { type: "workflow-calls", byKind: { site: ["node-ci.yml"], maven: ["maven.yml", "krizaka-ci.yml"] } };
  assert.equal((await runCheck(check, snap("b", "site", { ".github/workflows/ci.yml": call("node-ci.yml") }))).ok, true);
  assert.equal((await runCheck(check, snap("b", "site", { ".github/workflows/ci.yml": "steps:\n  - run: npm ci\n" }))).ok, false);
  assert.equal((await runCheck(check, snap("m", "maven", { ".github/workflows/ci.yml": call("node-ci.yml") }))).ok, false);
  assert.equal((await runCheck(check, snap("m", "maven", { ".github/workflows/ci.yml": call("krizaka-ci.yml") }))).ok, true);
});

test("a Sovkora component calls component.yml of krizaka/sovkora", async () => {
  const text = "uses: krizaka/sovkora/.github/workflows/component.yml@" + "b".repeat(40);
  const check = { type: "workflow-calls", byKind: { maven: ["component.yml"] } };
  assert.equal((await runCheck(check, snap("c", "maven", { ".github/workflows/ci.yml": text }))).ok, true);
});

test("an inline Sonar scanner step is refused", async () => {
  const check = loadRules().find((r) => r.id === "no-inline-sonar").check;
  const inline = "steps:\n  - uses: SonarSource/sonarcloud-github-action@v3\n";
  assert.equal((await runCheck(check, snap("ui", "npm", { ".github/workflows/ci.yml": inline }))).ok, false);
  assert.equal((await runCheck(check, snap("ui", "npm", { ".github/workflows/ci.yml": call("node-ci.yml") }))).ok, true);
});

test("file checks: exists, and contains", async () => {
  const hook = loadRules().find((r) => r.id === "edit-hook").check;
  assert.equal((await runCheck(hook, snap("a", "app", {}))).ok, false);
  assert.equal((await runCheck(hook, snap("a", "app", { ".claude/settings.json": "{}" }))).ok, false);
  assert.equal((await runCheck(hook, snap("a", "app", { ".claude/settings.json": '{"command":"npx krizaka-edit-check"}' }))).ok, true);
  const dep = loadRules().find((r) => r.id === "dependabot-config").check;
  assert.equal((await runCheck(dep, snap("a", "app", { ".github/dependabot.yml": "v" }))).ok, true);
});

test("conditions: kinds, pnpm workspaces, Expo apps, release consumers", async () => {
  const by = (id) => loadRules().find((r) => r.id === id);
  assert.equal(await appliesTo(by("visual-regression"), snap("m", "maven", {})), false);
  assert.equal(await appliesTo(by("visual-regression"), snap("a", "app", {})), true);
  assert.equal(await appliesTo(by("workspace-guard"), snap("a", "app", {})), false);
  assert.equal(await appliesTo(by("workspace-guard"), snap("a", "app", { "pnpm-workspace.yaml": "packages:\n  - a\n" })), true);
  assert.equal(await appliesTo(by("workspace-guard"), snap("a", "app", { "pnpm-workspace.yaml": "minimumReleaseAge: 1\n" })), false);
  assert.equal(await appliesTo(by("expo-sdk-guard"), snap("a", "app", { "apps/mobile/eas.json": "{}" })), true);
  assert.equal(await appliesTo(by("expo-sdk-guard"), snap("a", "app", { "package.json": "{}" })), false);
  const lists = { "orchestration/release-consumers.json": ["a"] };
  assert.equal(await appliesTo(by("release-propagation"), snap("a", "app", {}), lists), true);
  assert.equal(await appliesTo(by("release-propagation"), snap("b", "app", {}), lists), false);
  assert.equal(await appliesTo(by("no-inline-sonar"), snap(".github", "none", {})), false);
});

test("the matrix counts red and green per rule and lists what is out of scope", async () => {
  const rules = loadRules().filter((r) => ["security-scan", "dependabot-config"].includes(r.id));
  const cells = await evaluate(rules, [
    snap("ok", "app", { ".github/workflows/s.yml": call("security-scan.yml"), ".github/dependabot.yml": "version: 2\nupdates:\n  - package-ecosystem: npm\n    labels: [\"area:deps\", \"type:chore\", \"repo:ok\", \"lane:platform\"]\n" }),
    snap("bad", "app", {}),
  ]);
  const summary = summarise(rules, cells);
  assert.deepEqual(summary, [
    { id: "security-scan", pass: 1, fail: 1, unknown: 0, manual: 0 },
    { id: "dependabot-config", pass: 1, fail: 1, unknown: 0, manual: 0 },
  ]);
  const md = render(rules, cells, summary, [{ name: "paused-one" }]);
  assert.match(md, /\| bad \| \? \| security-scan, dependabot-config \| none \|/);
  assert.match(md, /Out of scope .*paused-one/);
});

test("a rule may exempt a repository, with a reason of 30+ characters; the cell is n/a and shows it (krizaka/.github#393)", async () => {
  const rule = { id: "r", title: "t", issue: "krizaka/.github#1", check: { type: "file-exists", paths: ["x"] }, fix: { type: "manual" } };
  assert.deepEqual(validateRules([{ ...rule, exempt: { a: "tofu with tflint and checkov, not a node stack at all" } }]), []);
  assert.match(validateRules([{ ...rule, exempt: { a: "too short" } }]).join(), /needs a reason/);
  const cells = await evaluate([{ ...rule, exempt: { a: "tofu with tflint and checkov, not a node stack at all" } }], [snap("a", "iac", {}), snap("b", "iac", {})]);
  assert.equal(cells.a.r.status, "n/a");
  assert.match(cells.a.r.why, /^exempt: tofu/);
  assert.equal(cells.b.r.status, "fail");
});

test("onlyRepos limits a rule to the repositories that carry the thing (the Turnstile forms)", async () => {
  const rule = { id: "r", applies: { onlyRepos: ["krizaka-com"] } };
  assert.equal(await appliesTo(rule, snap("krizaka-com", "site", {})), true);
  assert.equal(await appliesTo(rule, snap("other", "site", {})), false);
});

test("the email-verification rule: the two public e-mail forms, each with the file that proves the address", async () => {
  const { loadRules, runCheck } = await import("../scripts/conformance.mjs");
  const rule = loadRules().find((r) => r.id === "email-verification");
  assert.ok(rule, "the rule is in the registry");
  assert.deepEqual(rule.applies.onlyRepos, ["krizaka-com", "krizaka-blog"]);
  assert.equal((await runCheck(rule.check, { paths: ["lib/contact-verification.ts"] })).ok, true);
  assert.equal((await runCheck(rule.check, { paths: ["functions/packages/newsletter/confirm/index.js"] })).ok, true);
  assert.equal((await runCheck(rule.check, { paths: ["lib/contact.ts"] })).ok, false);
});

test("no-mention: a departed product named outside the allow list is red, history is allowed", async () => {
  const check = { type: "no-mention", pattern: "acme|globex", allow: ["CHANGELOG.md"], allowIn: { r: ["notes/"] } };
  const withScan = (name, hits) => ({ ...snap(name, "app", { a: "" }), scan: async () => hits });
  assert.deepEqual(await runCheck(check, withScan("x", ["CHANGELOG.md"])), { ok: true, why: "" });
  assert.deepEqual(await runCheck(check, withScan("x", ["packages/ui/CHANGELOG.md"])), { ok: true, why: "" }, "a package changelog is history too");
  assert.deepEqual(await runCheck(check, withScan("r", ["notes/a.md"])), { ok: true, why: "" });
  const red = await runCheck(check, withScan("x", ["notes/a.md", "CHANGELOG.md"]));
  assert.equal(red.ok, false);
  assert.match(red.why, /notes\/a\.md/);
  assert.equal((await runCheck(check, snap("x", "app", { a: "" }))).ok, null, "offline: no scan, unknown");
});

test("published-no-mention: a package whose built files name a departed product is red, its changelog is history", async () => {
  const check = { type: "published-no-mention", pattern: "acme|initech", allow: ["CHANGELOG.md"] };
  const withPub = (hits) => ({ ...snap("x", "app", { a: "" }), published: async () => hits });
  assert.deepEqual(await runCheck(check, withPub(["@krizaka/ui@1.0.0:CHANGELOG.md"])), { ok: true, why: "" });
  const red = await runCheck(check, withPub(["@krizaka/charts@0.6.0:dist/index.js", "@krizaka/ui@1.0.0:CHANGELOG.md"]));
  assert.equal(red.ok, false);
  assert.match(red.why, /charts@0\.6\.0:dist\/index\.js/);
  assert.equal((await runCheck(check, snap("x", "app", { a: "" }))).ok, null, "offline: nothing published is read, unknown");
  const rule = loadRules().find((r) => r.id === "no-departed-published");
  assert.ok(rule, "the rule is in the registry");
});

test("tarballMatches reads the text files of a GitHub tarball and skips the binaries", async () => {
  const { gzipSync } = await import("node:zlib");
  const { tarballMatches } = await import("../scripts/conformance.mjs");
  const entry = (name, body) => {
    const head = Buffer.alloc(512);
    head.write(name);
    head.write(body.length.toString(8).padStart(11, "0"), 124);
    head[156] = 48;
    return Buffer.concat([head, body, Buffer.alloc((512 - (body.length % 512)) % 512)]);
  };
  const tar = Buffer.concat([entry("top/a.md", Buffer.from("see Acme")), entry("top/b.md", Buffer.from("clean")), entry("top/c.bin", Buffer.from([0, 1, 2])), Buffer.alloc(1024)]);
  assert.deepEqual(tarballMatches(gzipSync(tar), /acme/i), ["a.md"]);
});

test("the lab-isolation rule: nothing outside the lab depends on the lab", async () => {
  const rule = loadRules().find((r) => r.id === "lab-isolation");
  assert.ok(rule, "the rule is in the registry");
  assert.equal(await appliesTo(rule, snap("krizaka-lab", "npm", {})), false);
  assert.equal(await appliesTo(rule, snap("krizaka-ui", "npm", {})), true);
  const clean = snap("krizaka-ui", "npm", { "package.json": '{"dependencies":{"@krizaka/tokens":"1"}}' });
  assert.equal((await runCheck(rule.check, clean)).ok, true);
  for (const body of ['{"dependencies":{"krizaka-lab":"github:krizaka/krizaka-lab"}}', '{"dependencies":{"@krizaka/motion":"1"}}']) {
    assert.equal((await runCheck(rule.check, snap("x", "npm", { "package.json": body }))).ok, false, body);
  }
  const sub = snap("x", "npm", { ".gitmodules": "[submodule]\n url = https://github.com/krizaka/krizaka-lab" });
  assert.equal((await runCheck(rule.check, sub)).ok, false);
  const doc = snap("x", "npm", { "README.md": "see krizaka-lab", "package.json": "{}" });
  assert.equal((await runCheck(rule.check, doc)).ok, true, "prose is not a dependency");
});

test("formatter: a config, the format:check script and its CI step are all required (krizaka/.github#427)", async () => {
  const rule = loadRules().find((r) => r.id === "formatter");
  assert.ok(rule);
  const pkg = JSON.stringify({ scripts: { "format:check": 'prettier --check "**/*.{ts,tsx}"' } });
  const full = { "package.json": pkg, "prettier.config.js": "x", ".github/workflows/ci.yml": `${call("node-ci.yml")}    with:\n      format-script: format:check\n` };
  assert.equal(await appliesTo(rule, snap("r", "site", { "pom.xml": "" })), false);
  assert.equal((await runCheck(rule.check, snap("r", "site", full))).ok, true);
  const { "prettier.config.js": _config, ...noConfig } = full;
  assert.equal((await runCheck(rule.check, snap("r", "site", noConfig))).ok, false);
  assert.match((await runCheck(rule.check, snap("r", "site", { ...full, "package.json": "{}" }))).why, /format:check/);
  assert.equal((await runCheck(rule.check, snap("r", "site", { ...full, ".github/workflows/ci.yml": call("node-ci.yml") }))).ok, false);
  // The same step as the lint script's tail, for a pipeline that is not node-ci.
  const inLint = { ...full, ".github/workflows/ci.yml": call("expo-ci.yml"), "package.json": JSON.stringify({ scripts: { lint: "eslint . && pnpm run format:check", "format:check": "prettier --check ." } }) };
  assert.equal((await runCheck(rule.check, snap("r", "site", inLint))).ok, true);
});

test("all-of must list real, non-nested checks", () => {
  const base = { id: "x", title: "t", issue: "krizaka/.github#1", fix: { type: "manual" } };
  assert.match(validateRules([{ ...base, check: { type: "all-of", checks: [] } }]).join(), /incomplete/);
  assert.match(validateRules([{ ...base, check: { type: "all-of", checks: [{ type: "all-of" }] } }]).join(), /incomplete/);
});

test("a check may store its pattern encoded, so the registry spells none of the words it refuses (krizaka/.github#413)", async () => {
  const { patternOf } = await import("../scripts/conformance.mjs");
  assert.equal(patternOf({ pattern: "a|b" }), "a|b");
  assert.equal(patternOf({ patternBase64: Buffer.from("acme|globex").toString("base64") }), "acme|globex");
  assert.equal(patternOf({}), undefined);
  for (const id of ["no-departed-product", "no-departed-published"]) {
    const rule = loadRules().find((r) => r.id === id);
    assert.ok(rule.check.patternBase64 && !rule.check.pattern, id);
    assert.ok(new RegExp(patternOf(rule.check), "i").test(Buffer.from(rule.check.patternBase64, "base64").toString()), id);
  }
});

test("kridoc is the managed storage, not a departed product (krizaka-internal#2033)", () => {
  for (const id of ["no-departed-product", "no-departed-published"]) {
    const pattern = new RegExp(patternOf(loadRules().find((r) => r.id === id).check), "i");
    assert.equal(pattern.test("kridoc"), false, id);
    assert.equal(pattern.test(Buffer.from("eW9yb3Jpcw==", "base64").toString()), true, id);
  }
});

test("commercial-names: a repository that runs the code-name guard passes, one without it fails", async () => {
  const rule = loadRules().find((r) => r.id === "commercial-names");
  assert.equal(rule.issue, "krizaka/krizaka-internal#2036");
  const pkg = (scripts) => snapshotOf("verikora", "app", ["package.json"], async () => JSON.stringify({ scripts }));
  assert.equal((await runCheck(rule.check, pkg({ "lint:names": "krizaka-code-names .next/server/app messages" }))).ok, true);
  assert.equal((await runCheck(rule.check, pkg({ lint: "eslint ." }))).ok, false);
});

test("journeys: both callers and `journeys / gate` required on main; a missing one is red, offline proves nothing", async () => {
  const rule = loadRules().find((r) => r.id === "journeys");
  const files = { ".github/workflows/ci.yml": call("journeys.yml") + call("post-deploy-journeys.yml") };
  const withChecks = (list) => snapshotOf("folioviv", "app", Object.keys(files), async (p) => files[p], { requiredChecks: async () => list });
  assert.equal((await runCheck(rule.check, withChecks(["journeys / gate"]))).ok, true);
  const red = await runCheck(rule.check, withChecks(["ci / CI gate"]));
  assert.equal(red.ok, false);
  assert.match(red.why, /journeys \/ gate/);
  assert.equal((await runCheck(rule.check, snap("folioviv", "app", files))).ok, null); // offline: unknown, never pass
  const noPost = { ".github/workflows/ci.yml": call("journeys.yml") };
  assert.equal((await runCheck(rule.check, snap("folioviv", "app", noPost))).ok, false);
  assert.deepEqual(rule.applies.onlyRepos, ["folioviv", "verikora", "sovkora"]);
});

test("merged-result-tested: a merge queue or strict passes, neither fails, offline proves nothing", async () => {
  const rule = loadRules().find((r) => r.id === "merged-result-tested");
  const files = { "package.json": "{}" };
  const guarded = (g) => snapshotOf("x", "npm", Object.keys(files), async (p) => files[p], { mergeGuard: async () => g });
  assert.equal((await runCheck(rule.check, guarded({ mergeQueue: true, strict: false }))).ok, true);
  assert.equal((await runCheck(rule.check, guarded({ mergeQueue: false, strict: true }))).ok, true);
  const red = await runCheck(rule.check, guarded({ mergeQueue: false, strict: false }));
  assert.equal(red.ok, false);
  assert.match(red.why, /merge queue/);
  assert.equal((await runCheck(rule.check, snap("x", "npm", files))).ok, null); // offline: unknown
});

test("required-checks-profile: apps need journeys/visual only where they call them; a missing group is named", async () => {
  const rule = loadRules().find((r) => r.id === "required-checks-profile");
  const base = ["ci / CI gate", "SonarCloud Code Analysis", "Security scan / gitleaks (secrets)"];
  const mk = (kind, files, req) => snapshotOf("x", kind, Object.keys(files), async (p) => files[p], { requiredChecks: async () => req });
  const none = { ".github/workflows/ci.yml": "on: push" };
  assert.equal((await runCheck(rule.check, mk("app", none, base))).ok, true);
  const withJ = { ".github/workflows/ci.yml": call("journeys.yml") + call("visual-regression.yml") };
  const red = await runCheck(rule.check, mk("app", withJ, base));
  assert.equal(red.ok, false);
  assert.match(red.why, /lack: journeys gate$/, "visual regression warns on a pull request: never a required check (rules review 2026-11-05)");
  assert.equal((await runCheck(rule.check, mk("app", withJ, [...base, "journeys / gate"]))).ok, true);
  const lib = await runCheck(rule.check, mk("maven", withJ, ["component / verify"]));
  assert.match(lib.why, /Sonar, security scan/);
  assert.equal((await runCheck(rule.check, snap("x", "app", withJ))).ok, null);
});

test("required-checks-profile: a private repository named in skipRepos owes no SonarCloud check, but still the gate and the scan", async () => {
  const rule = loadRules().find((r) => r.id === "required-checks-profile");
  const mk = (name, kind, req) => snapshotOf(name, kind, [".github/workflows/ci.yml"], async () => "on: push", { requiredChecks: async () => req });
  const noSonar = ["CI gate", "Security scan / gitleaks (secrets)"];
  assert.equal((await runCheck(rule.check, mk("krizaka-infra", "iac", noSonar))).ok, true);
  assert.equal((await runCheck(rule.check, mk("kridoc", "app", noSonar))).ok, true);
  const other = await runCheck(rule.check, mk("krizaka-ui", "app", noSonar));
  assert.equal(other.ok, false);
  assert.match(other.why, /Sonar/);
  const noGate = await runCheck(rule.check, mk("krizaka-infra", "iac", ["Security scan / gitleaks (secrets)"]));
  assert.match(noGate.why, /CI gate/);
  for (const groups of Object.values(rule.check.byKind)) {
    for (const g of groups.filter((x) => x.skipRepos)) assert.ok(g.skipWhy && g.skipWhy.length >= 30, "a skip says why");
  }
});

test("versions-current: red when a family pin is older than a version out for longer than the grace", async () => {
  const now = Date.parse("2026-11-01T00:00:00Z");
  const files = { "package-lock.json": JSON.stringify({ packages: { "": { devDependencies: { "@krizaka/config": "^0.19.0" } }, "node_modules/@krizaka/config": { version: "0.19.0" } } }) };
  const versions = (publishedAt) => ({ npm: { latest: async () => "0.20.0", dates: async () => ({ "0.20.0": publishedAt }) }, java: async () => null });
  const live = snapshotOf("a", "app", Object.keys(files), async (p) => files[p], { versions: versions("2026-10-20T00:00:00Z"), now });
  const red = await runCheck({ type: "versions-current", ecosystems: ["npm"] }, live);
  assert.equal(red.ok, false);
  assert.match(red.why, /@krizaka\/config 0\.19\.0 < 0\.20\.0/);
  const fresh = snapshotOf("a", "app", Object.keys(files), async (p) => files[p], { versions: versions("2026-10-30T00:00:00Z"), now });
  assert.equal((await runCheck({ type: "versions-current" }, fresh)).ok, true);
  assert.equal((await runCheck({ type: "versions-current" }, snap("a", "app", files))).ok, null); // offline: unknown
});

test("versions-current: the Java family of a root pom.xml, against the latest krizaka-java release", async () => {
  const now = Date.parse("2026-11-10T00:00:00Z");
  const files = { "pom.xml": "<parent><artifactId>krizaka-parent</artifactId><version>0.8.0</version></parent>" };
  const judged = (release) => runCheck({ type: "versions-current", ecosystems: ["maven"] }, snapshotOf("a", "maven", Object.keys(files), async (p) => files[p], { versions: { npm: {}, java: async () => release }, now }));
  const red = await judged({ version: "0.9.0", times: { "0.8.0": "2026-10-01T00:00:00Z", "0.9.0": "2026-11-07T00:00:00Z" } });
  assert.deepEqual(red, { ok: false, why: "the bump never landed: krizaka-parent 0.8.0 < 0.9.0 (published 3 days ago)" });
  assert.equal((await judged({ version: "0.9.0", times: { "0.9.0": "2026-11-07T00:00:01Z" } })).ok, true);
  assert.equal((await judged({ version: "0.8.0", times: { "0.8.0": "2026-10-01T00:00:00Z" } })).ok, true);
});

test("release-propagation proves the bump landed, not only that the receiver exists", () => {
  const rule = loadRules().find((r) => r.id === "release-propagation");
  assert.equal(rule.check.type, "all-of");
  assert.deepEqual(rule.check.checks.map((c) => c.type).sort(), ["any-of", "versions-current"]);
  assert.deepEqual(rule.check.checks.flatMap((c) => c.checks ?? []).map((c) => c.type), ["workflow-calls", "stated-reason"]);
  const java = loadRules().find((r) => r.id === "maven-family-current");
  assert.deepEqual(java.check, { type: "versions-current", ecosystems: ["maven"] });
});

test("required-checks-report-in-queue: a required check's workflow runs on merge_group, and an app check needs a CI scan", async () => {
  const rule = loadRules().find((r) => r.id === "required-checks-report-in-queue");
  assert.ok(rule, "the rule is registered");
  assert.deepEqual(validateRules([rule]), []);
  const mk = (files, req) => snapshotOf("x", "app", Object.keys(files), async (p) => files[p], { requiredChecks: async () => req });
  const req = ["workspace", "SonarCloud Code Analysis", "Security scan / gitleaks (secrets)"];
  const ci = (queue, sonar) =>
    `name: CI\non:\n  pull_request:\n${queue ? "  merge_group:\n" : ""}jobs:\n  workspace:\n    runs-on: x\n${sonar ? "  sonar:\n    steps:\n      - uses: krizaka/.github/actions/sonar-scan@" + "a".repeat(40) + "\n" : ""}`;
  const sec = (queue) => `name: Security scan\non:\n  pull_request:\n${queue ? "  merge_group:\n" : ""}jobs:\n  gitleaks:\n    runs-on: x\n`;
  const ok = await runCheck(rule.check, mk({ ".github/workflows/ci.yml": ci(true, true), ".github/workflows/security.yml": sec(true) }, req));
  assert.equal(ok.ok, true, ok.why);
  const noQueue = await runCheck(rule.check, mk({ ".github/workflows/ci.yml": ci(false, true), ".github/workflows/security.yml": sec(true) }, req));
  assert.equal(noQueue.ok, false);
  assert.match(noQueue.why, /ci\.yml.*merge_group/);
  const noScan = await runCheck(rule.check, mk({ ".github/workflows/ci.yml": ci(true, false), ".github/workflows/security.yml": sec(true) }, req));
  assert.equal(noScan.ok, false);
  assert.match(noScan.why, /SonarCloud Code Analysis.*scan/);
  assert.equal((await runCheck(rule.check, snap("x", "app", { ".github/workflows/ci.yml": ci(false, false) }))).ok, null);
});

test("required-checks-report-in-queue: in a repo with a merge queue the app's SonarCloud check is refused, and a required job that skips merge_group fails (krizaka-internal#5049)", async () => {
  const rule = loadRules().find((r) => r.id === "required-checks-report-in-queue");
  const mk = (files, req, mergeQueue) => snapshotOf("x", "app", Object.keys(files), async (p) => files[p], { requiredChecks: async () => req, mergeGuard: async () => ({ mergeQueue, strict: false }) });
  const sonarJob = (cond) => `name: CI\non:\n  pull_request:\n  merge_group:\njobs:\n  sonar:\n    name: SonarCloud\n${cond ? `    if: \${{ ${cond} }}\n` : ""}    steps:\n      - uses: krizaka/.github/actions/sonar-scan@${"a".repeat(40)}\n`;
  const files = (cond) => ({ ".github/workflows/ci.yml": sonarJob(cond) });
  const ok = await runCheck(rule.check, mk(files(), ["SonarCloud"], true));
  assert.equal(ok.ok, true, ok.why);
  const app = await runCheck(rule.check, mk(files(), ["SonarCloud Code Analysis", "SonarCloud"], true));
  assert.equal(app.ok, false);
  assert.match(app.why, /SonarCloud Code Analysis.*never reports on merge_group.*require the CI job/);
  assert.equal((await runCheck(rule.check, mk(files(), ["SonarCloud Code Analysis"], false))).ok, true, "no merge queue: the app check keeps its CI scan proof");
  const skipped = await runCheck(rule.check, mk(files("github.event_name != 'merge_group'"), ["SonarCloud"], true));
  assert.equal(skipped.ok, false);
  assert.match(skipped.why, /ci\.yml.*SonarCloud.*skips merge_group/);
});

test("rules review 2026-11-05: the same-day rollout is for the security rules only; the run fails only on a red security cell", async () => {
  const { failing } = await import("../scripts/conformance.mjs");
  const all = loadRules();
  const security = all.filter((r) => r.security === true).map((r) => r.id).sort();
  assert.deepEqual(security, ["ci-commit-identity", "commit-trailers-required", "dependabot-config", "email-verification", "main-protected", "org-secret-scoped", "scorecard", "security-scan", "token-permissions", "turnstile-server-side"]);
  for (const r of all) assert.ok(r.security === undefined || r.security === true, `${r.id}: security is true or absent`);
  const base = { id: "r", title: "t", issue: "krizaka/.github#1", check: { type: "file-exists", paths: ["x"] }, fix: { type: "manual" } };
  assert.match(validateRules([{ ...base, security: "yes" }]).join(), /security is true or absent/);
  const rules = all.filter((r) => ["security-scan", "shared-ci"].includes(r.id));
  assert.deepEqual(failing(rules, [{ id: "security-scan", pass: 1, fail: 0 }, { id: "shared-ci", pass: 0, fail: 3 }]), []);
  assert.deepEqual(failing(rules, [{ id: "security-scan", pass: 0, fail: 1 }, { id: "shared-ci", pass: 0, fail: 3 }]), ["security-scan"]);
  assert.deepEqual(failing(rules, [{ id: "security-scan", pass: 0, fail: 0, unknown: 2 }]), [], "unknown is not a failure");
  const cells = { a: { "security-scan": { status: "pass" }, "shared-ci": { status: "fail" } } };
  assert.match(render(rules, cells, summarise(rules, cells)), /Same-day rollout \(security rules\): security-scan\. The other rules are reported here, never fanned out\./);
});

// Founder 2026-11-06: « la matrice doit le prouver d'une façon déterministe » (krizaka-internal#2635).
const fixture = () => {
  const files = {
    ".github/workflows/s.yml": call("security-scan.yml"),
    ".github/dependabot.yml": "version: 2\nupdates:\n  - package-ecosystem: npm\n    labels: [\"area:deps\", \"type:chore\", \"repo:good\", \"lane:platform\"]\n",
    "apps/web/lib/privacy-officer.test.ts": "it('names the officer', () => expect(page).toMatch('confidentialite@krizaka.com'))\n",
    "apps/web/app/[locale]/privacy/page.tsx": "export default function Page() {}\n",
    "docs/rules-register.md": "x\n<!-- org-rules:start -->\n| `security-scan` | a |\n| `privacy-officer` | b |\n<!-- org-rules:end -->\n",
  };
  return [
    snapshotOf("good", "app", Object.keys(files), async (p) => files[p], { commit: "a".repeat(40) }),
    snapshotOf("bare", "app", ["README.md"], async () => "readme", { commit: "b".repeat(40) }),
    { ...snapshotOf("down", "app", [], async () => null, { commit: null }), error: "could not read the repository: 502" },
  ];
};

test("determinism: the same content at the same commit gives the same matrix, byte for byte", async () => {
  const { reportOf } = await import("../scripts/conformance.mjs");
  const rules = loadRules();
  const run = async () => {
    const cells = await evaluate(rules, fixture());
    return JSON.stringify(reportOf({ rules, cells, summary: summarise(rules, cells), generatedAt: "2026-11-06T06:00:00.000Z", rulesCommit: "c".repeat(40) }));
  };
  const first = await run();
  assert.equal(await run(), first);
  const report = JSON.parse(first);
  assert.equal(report.schema, 2);
  const cell = report.results.find((r) => r.rule === "privacy-officer" && r.repo === "good");
  assert.deepEqual(
    { status: cell.status, commit: cell.commit, check: cell.check, runDate: cell.runDate },
    { status: "pass", commit: "a".repeat(40), check: "path-matches", runDate: "2026-11-06T06:00:00.000Z" },
  );
  assert.equal(cell.evidence[0].path, "apps/web/lib/privacy-officer.test.ts");
  assert.equal(cell.evidence[0].line, 1);
  assert.match(cell.evidence[0].sha256, /^[0-9a-f]{64}$/);
  assert.match(cell.link, /docs\/standards\/rules\.json/);
  for (const r of report.results) assert.ok(["pass", "fail", "unknown", "manual", "n/a"].includes(r.status), `${r.rule} × ${r.repo}: ${r.status}`);
});

test("a repository that cannot be read is unknown in every cell, never pass nor fail; a check that throws is unknown with its reason", async () => {
  const rules = loadRules().filter((r) => ["security-scan", "dependabot-config"].includes(r.id));
  const cells = await evaluate(rules, fixture());
  assert.deepEqual(Object.values(cells.down).map((c) => c.status), ["unknown", "unknown"]);
  assert.match(cells.down["security-scan"].why, /502/);
  const throwing = snapshotOf("t", "app", [".github/dependabot.yml"], async () => {
    throw new Error("socket hang up");
  });
  const out = await evaluate(rules, [throwing]);
  assert.equal(out.t["dependabot-config"].status, "unknown", "the labels are read from the file: unreadable is unknown, never pass");
  assert.equal(out.t["security-scan"].status, "fail", "no workflow tracked: a real fail");
  const reading = snapshotOf("r", "app", [".github/workflows/ci.yml"], async () => {
    throw new Error("socket hang up");
  });
  const read = await evaluate(rules, [reading]);
  assert.equal(read.r["security-scan"].status, "unknown");
  assert.match(read.r["security-scan"].why, /socket hang up/);
});

test("a manual check is never pass", async () => {
  const rule = { id: "m", title: "t", issue: "krizaka/.github#1", check: { type: "manual", note: "a person looks" }, fix: { type: "manual", note: "n" } };
  assert.deepEqual(validateRules([rule]), []);
  const cells = await evaluate([rule], [snap("a", "app", {})]);
  assert.equal(cells.a.m.status, "manual");
  assert.equal(summarise([rule], cells)[0].pass, 0);
});

test("path-matches: the per-repo test named by convention, with its content when asked", async () => {
  const check = { type: "path-matches", pattern: "(^|/)[^/]*(no-amount)[^/]*\\.test\\.mjs$", contains: "amount" };
  assert.equal((await runCheck(check, snap("a", "site", { "tests/no-amount.test.mjs": "refuses an amount" }))).ok, true);
  assert.equal((await runCheck(check, snap("a", "site", { "tests/no-amount.test.mjs": "empty" }))).ok, false);
  assert.equal((await runCheck(check, snap("a", "site", { "tests/other.test.mjs": "amount" }))).ok, false);
});

test("the public-face rules of réunion 6 are org rules with a deterministic check", () => {
  const rules = loadRules();
  for (const id of ["public-no-founder-name", "public-no-amount", "commercial-names", "code-name-hosts-noindex", "privacy-officer", "product-status-word", "one-contact-path", "rules-register"]) {
    const rule = rules.find((r) => r.id === id);
    assert.ok(rule, id);
    assert.notEqual(rule.check.type, "manual", `${id} has a real check`);
  }
});

test("rules-register: the register names exactly the rules of the registry", async () => {
  const { registerVerdict } = await import("../scripts/conformance.mjs");
  const table = (ids) => `<!-- org-rules:start -->\n| Rule | x |\n| :-- | :-- |\n${ids.map((i) => `| \`${i}\` | y |`).join("\n")}\n<!-- org-rules:end -->`;
  assert.equal(registerVerdict(table(["a", "b"]), ["a", "b"]).ok, true);
  assert.match(registerVerdict(table(["a"]), ["a", "b"]).why, /missing: b/);
  assert.match(registerVerdict(table(["a", "b", "c"]), ["a", "b"]).why, /not in rules\.json: c/);
  assert.match(registerVerdict("no table", ["a"]).why, /org-rules:start/);
});

test("the docs-map rule asks every repository to call docs-map.yml, and the fan-out copies the template", async () => {
  const rule = loadRules().find((r) => r.id === "docs-map");
  assert.deepEqual(rule.check, { type: "workflow-calls", workflows: ["docs-map.yml"] });
  assert.deepEqual(rule.fix, { type: "copy", from: "workflow-templates/docs-map.yml", to: ".github/workflows/docs-map.yml" });
  const caller = "jobs:\n  docs-map:\n    uses: krizaka/.github/.github/workflows/docs-map.yml@main\n";
  assert.equal((await runCheck(rule.check, snap("ui", "npm", { ".github/workflows/docs-map.yml": caller }))).ok, true);
  assert.equal((await runCheck(rule.check, snap("ui", "npm", { ".github/workflows/ci.yml": call("node-ci.yml") }))).ok, false);
});

// ADR-026 phase D: the file-name regexes became lists and small functions; the expectations were recorded from the regex version
// (a comparison on 30,000 generated paths and 5,000 generated workflows gave no difference).
import { isManifest, isPackageManifest, isTestConfig, MANIFEST_FILES, REUSABLE_WORKFLOW_REPOS } from "../scripts/conformance.mjs";

test("file-name tests: a test runner's config, a manifest, a package.json outside node_modules", () => {
  for (const p of ["playwright.config.ts", "apps/web/vitest.config.mjs", "jest.config.cjs", "junit-platform.properties", "x/junit-platform.properties"]) assert.equal(isTestConfig(p), true, p);
  for (const p of ["my-jest.config.js", "jest.config.json", "xjunit-platform.properties", "vitest.config.ts.bak"]) assert.equal(isTestConfig(p), false, p);
  for (const p of ["package.json", "a/pom.xml", "pnpm-workspace.yaml", "x/.gitmodules", "build.gradle", "b/build.gradle.kts"]) assert.equal(isManifest(p), true, p);
  for (const p of ["xpackage.json", "package.json5", "build.gradle.kt", "a/pom.xml/b"]) assert.equal(isManifest(p), false, p);
  assert.equal(isPackageManifest("apps/web/package.json"), true);
  assert.equal(isPackageManifest("node_modules/x/package.json"), false);
  assert.equal(isPackageManifest("xpackage.json"), false);
  assert.ok(MANIFEST_FILES.includes("pom.xml") && REUSABLE_WORKFLOW_REPOS.includes(".github"));
});

test("workflow-calls counts the reusable workflows of the org's own repositories only", async () => {
  const caller = (repo, file) => `jobs:\n  x:\n    uses: krizaka/${repo}/.github/workflows/${file}@v1\n`;
  const check = { type: "workflow-calls", workflows: ["a.yml"] };
  for (const repo of [".github", "sovkora"]) assert.equal((await runCheck(check, snap("r", "npm", { ".github/workflows/c.yml": caller(repo, "a.yml") }))).ok, true, repo);
  for (const repo of ["sovkora-web", "other"]) assert.equal((await runCheck(check, snap("r", "npm", { ".github/workflows/c.yml": caller(repo, "a.yml") }))).ok, false, repo);
});

test("the guard names each listed repository the org does not have, before any token is minted", () => {
  const org = ["a", "b", "krizaka-internal"];
  assert.deepEqual(missingFromOrg(["a", "b", "krizaka-template-web", "krizaka-composer", "a"], org), ["krizaka-composer", "krizaka-template-web"]);
  assert.match(missingMessage(["x", "y"]), /: x, y\./);
  assert.equal(missingMessage(missingFromOrg(["a", "krizaka-internal"], org)), null);
});

test("every active repository of repos.json exists by its current name in the registry lists", () => {
  const names = readJson("repos.json").repositories.map((r) => r.name);
  assert.equal(names.includes("krizaka-composer"), false);
  const { active } = scopeOf(readJson("repos.json").repositories);
  assert.equal(active.some((r) => /^krizaka-template-(web|desktop)$/.test(r.name)), false);
});

test("path-forbids: a tracked path that matches is red, one that matches only the allowed pattern is not", async () => {
  const check = { type: "path-forbids", pattern: "^docs/adr/", except: "^docs/adr/README\\.md$" };
  assert.equal((await runCheck(check, snap("a", "site", { "docs/adr/README.md": "stub", "src/a.ts": "" }))).ok, true);
  const red = await runCheck(check, snap("a", "site", { "docs/adr/README.md": "stub", "docs/adr/ADR-001-x.md": "" }));
  assert.equal(red.ok, false);
  assert.match(red.why, /docs\/adr\/ADR-001-x\.md/);
});

test("adr-internal (krizaka-internal#3335): an ADR file in any repository other than krizaka-internal is refused", async () => {
  const rule = loadRules().find((r) => r.id === "adr-internal");
  assert.ok(rule, "rules.json carries adr-internal");
  assert.deepEqual(validateRules([rule]), []);
  assert.equal(await appliesTo(rule, snap("krizaka-internal", "none", {})), false);
  assert.equal(await appliesTo(rule, snap("krizaka-infra", "none", {})), true);
  const ok = (files) => runCheck(rule.check, snap("krizaka-infra", "none", files)).then((r) => r.ok);
  assert.equal(await ok({ "docs/adr/README.md": "stub pointing at krizaka-internal", "README.md": "" }), true);
  assert.equal(await ok({ "docs/adr/ADR-001-dns-apply.md": "" }), false);
  assert.equal(await ok({ "docs/decisions/ADR-012-x.md": "" }), false);
});

test("own-test-run: a workflow that runs the test suite itself is red, the shared CI call is green (krizaka-internal#5427)", async () => {
  const rule = loadRules().find((r) => r.id === "tests-in-shared-ci");
  assert.equal(rule.check.type, "workflow-runs-no-tests");
  const wf = (steps) => snapshotOf("ui", "npm", [".github/workflows/ci.yml"], async () => `name: CI\non: pull_request\njobs:\n  t:\n    runs-on: ubuntu-latest\n    steps:\n${steps}`);
  const own = await runCheck(rule.check, wf("      - run: npm ci\n      - run: npm test\n"));
  assert.equal(own.ok, false);
  assert.match(own.why, /ci\.yml:8.*npm test/);
  assert.equal((await runCheck(rule.check, wf("      - run: |\n          set -e\n          pytest -q tests\n"))).ok, false);
  assert.equal((await runCheck(rule.check, wf("      - run: ./mvnw -B verify\n"))).ok, false);
  assert.equal((await runCheck(rule.check, wf("      # npm test runs in the shared CI\n      - run: npm run build\n"))).ok, true);
  assert.equal((await runCheck(rule.check, snap("ui", "npm", { ".github/workflows/ci.yml": call("krizaka-ci.yml") }))).ok, true);
  const reusable = "name: component\non:\n  workflow_call:\njobs:\n  t:\n    steps:\n      - run: npm test\n";
  assert.equal((await runCheck(rule.check, snap("sovkora", "api", { ".github/workflows/component.yml": reusable }))).ok, true);
});

test("commit-trailers-required: the commit trailers check is required on main where security-scan.yml is called (krizaka-internal#5903)", async () => {
  const rule = loadRules().find((r) => r.id === "commit-trailers-required");
  assert.ok(rule, "rules.json carries commit-trailers-required");
  assert.deepEqual(validateRules([rule]), []);
  assert.equal(rule.check.type, "required-check");
  assert.equal(rule.check.context, "Security scan / commit trailers");
  const calling = snap("ui", "npm", { ".github/workflows/security.yml": call("security-scan.yml") });
  assert.equal(await appliesTo(rule, calling), true);
  assert.equal(await appliesTo(rule, snap("ui", "npm", { ".github/workflows/ci.yml": call("node-ci.yml") })), false);
  const withRequired = (contexts) => ({ ...calling, requiredChecks: async () => contexts });
  assert.equal((await runCheck(rule.check, withRequired(["Security scan / commit trailers", "ci / CI gate"]))).ok, true);
  const missing = await runCheck(rule.check, withRequired(["Security scan / gitleaks (secrets)"]));
  assert.equal(missing.ok, false);
  assert.match(missing.why, /commit trailers/);
});

test("ci-commit-identity: a workflow step that commits without the identity environment is refused (krizaka-internal#5903)", async () => {
  const rule = loadRules().find((r) => r.id === "ci-commit-identity");
  assert.ok(rule, "rules.json carries ci-commit-identity");
  assert.deepEqual(validateRules([rule]), []);
  const names = ["GIT_AUTHOR_NAME", "GIT_AUTHOR_EMAIL", "GIT_COMMITTER_NAME", "GIT_COMMITTER_EMAIL"];
  const env = names.map((n) => `          ${n}: bot\n`).join("");
  const step = (envBlock, run) => `jobs:\n  j:\n    steps:\n      - name: Commit\n        env:\n${envBlock}        run: |\n          ${run}\n`;
  const wf = (text) => snap("ui", "npm", { ".github/workflows/x.yml": text });
  const bare = await runCheck(rule.check, wf(step("          T: 1\n", "git config user.email a@b.c && git commit -m x")));
  assert.equal(bare.ok, false);
  assert.match(bare.why, /x\.yml:8/);
  assert.equal((await runCheck(rule.check, wf(step("          T: 1\n", 'git -c user.email=a@b.c commit -m x')))).ok, false);
  assert.equal((await runCheck(rule.check, wf(step(env.replace("GIT_COMMITTER_EMAIL", "OTHER"), "git commit -m x")))).ok, false);
  assert.equal((await runCheck(rule.check, wf(step(env, "git commit -m x")))).ok, true);
  assert.equal((await runCheck(rule.check, wf(step("          T: 1\n", "git add . && git push")))).ok, true);
  assert.equal((await runCheck(rule.check, wf(step("          T: 1\n", "# git commit comes later\n          echo ok")))).ok, true);
});

test("ci-commit-identity: every workflow of this repository that commits passes the rule, with an allow-listed bot (krizaka-internal#5903)", async () => {
  const rule = loadRules().find((r) => r.id === "ci-commit-identity");
  const dir = new URL("../.github/workflows/", import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith(".yml"));
  const read = async (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  const here = snapshotOf(".github", "npm", files.map((f) => `.github/workflows/${f}`), read);
  assert.deepEqual(await runCheck(rule.check, here), { ok: true, why: "" });
  const bots = readJson("scripts/commit-identities.json").bots;
  const text = files.map((f) => readFileSync(new URL(f, dir), "utf8")).join("\n");
  const emails = [...text.matchAll(/GIT_(?:AUTHOR|COMMITTER)_EMAIL(?::\s*|=)'?(\S+?)'?\s/g)].map((m) => m[1]);
  assert.ok(emails.length >= 8, "the committing workflows set the identity");
  for (const email of emails) assert.ok(bots.some((b) => b.emails.includes(email)), `${email} is a bot of commit-identities.json`);
});

test("ci-commit-identity: git imposes the environment identity over `-c user.email` and the local config (krizaka-internal#5903)", () => {
  const bot = readJson("scripts/commit-identities.json").bots[0];
  const dir = mkdtempSync(join(tmpdir(), "identity-"));
  const git = (args, env = {}) => execFileSync("git", args, { cwd: dir, encoding: "utf8", env: { PATH: process.env.PATH, HOME: dir, GIT_CONFIG_NOSYSTEM: "1", ...env } }).trim();
  try {
    git(["init", "-q"]);
    git(["config", "user.email", "local@example.com"]);
    git(["config", "user.name", "Local"]);
    writeFileSync(join(dir, "a.txt"), "a");
    git(["add", "a.txt"]);
    const imposed = { GIT_AUTHOR_NAME: bot.login, GIT_AUTHOR_EMAIL: bot.emails[0], GIT_COMMITTER_NAME: bot.login, GIT_COMMITTER_EMAIL: bot.emails[0] };
    git(["-c", "user.email=someone@example.com", "-c", "user.name=Someone", "commit", "-q", "-m", "x"], imposed);
    assert.equal(git(["log", "-1", "--format=%an <%ae>|%cn <%ce>"]), `${bot.login} <${bot.emails[0]}>|${bot.login} <${bot.emails[0]}>`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
