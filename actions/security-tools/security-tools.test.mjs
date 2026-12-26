// krizaka/.github#324 and #325: a fixture secret fails the central gitleaks config, and a fixture workflow with
// `${{ github.event.pull_request.title }}` inside `run:` fails zizmor. Fixtures are written at run time into a temp
// directory, so this repository never holds a secret-looking value. The tools are installed by the workflow
// (lint-workflows.yml); a missing tool FAILS the test, it is never skipped.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";

const root = resolve(import.meta.dirname, "../..");
const run = (cmd, args, cwd) => spawnSync(cmd, args, { cwd, encoding: "utf8" });

test("gitleaks: the hook refuses a fixture config holding a GitHub-token-shaped value, and passes a clean one", () => {
  const dir = mkdtempSync(join(tmpdir(), "kz-gl-"));
  const git = (...a) => run("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], dir);
  git("init", "-q");
  const token = "ghp_" + randomBytes(27).toString("base64url").replace(/[-_]/g, "a").slice(0, 36);
  writeFileSync(join(dir, "config.yml"), `github_token: ${token}\n`);
  git("add", ".");
  const bad = run("bash", [join(root, "scripts/hooks/gitleaks-staged.sh")], dir);
  assert.equal(bad.error, undefined, "gitleaks must be installed");
  assert.notEqual(bad.status, 0, "a staged secret must fail the hook");
  assert.ok(!(bad.stdout + bad.stderr).includes(token), "the value is never printed");
  writeFileSync(join(dir, "config.yml"), "name: example\n");
  git("add", ".");
  assert.equal(run("bash", [join(root, "scripts/hooks/gitleaks-staged.sh")], dir).status, 0);
});

// krizaka-internal#8475: an IndexNow key is public by protocol (the site serves it at /<key>.txt). Every key here is synthetic, made at
// run time, the same at each run. Three readings are tried: the index, a folder, and the folder through a configuration that extends
// ours, as the agents' hook does (it copies the changed files to `tree/`). An entry can hold in one of them and not in another.
const POST_DEPLOY = ".github/workflows/post-deploy.yml";
const hex = (label, length = 32) => createHash("sha256").update(label).digest("hex").slice(0, length);

/** The rules of the findings gitleaks reports for one file holding `line`, inline `gitleaks:allow` ignored: { index, folder, hook }. */
function rulesFound(path, line) {
  const dir = mkdtempSync(join(tmpdir(), "kz-in-"));
  const file = join(dir, "tree", path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `jobs:\n  post-deploy:\n    with:\n      ${line}\n`);
  const ours = join(root, "actions/security-tools/gitleaks.toml");
  const extended = join(dir, "scan.toml");
  writeFileSync(extended, `[extend]\npath = ${JSON.stringify(ours)}\n`);
  const scan = (name, args, cwd, config = ours) => {
    const report = join(dir, `${name}.json`);
    const r = run("gitleaks", [...args, "--redact", "--no-banner", "--ignore-gitleaks-allow", "--config", config, "--report-path", report], cwd);
    assert.equal(r.error, undefined, "gitleaks must be installed");
    assert.ok([0, 1].includes(r.status), `gitleaks ran (exit ${r.status})`);
    return JSON.parse(readFileSync(report, "utf8")).map((f) => f.RuleID);
  };
  run("git", ["init", "-q"], join(dir, "tree"));
  run("git", ["add", "."], join(dir, "tree"));
  return {
    index: scan("index", ["git", "--staged", "."], join(dir, "tree")),
    folder: scan("folder", ["dir", "tree"], dir),
    hook: scan("hook", ["dir", "tree"], dir, extended),
  };
}
const everyReading = (...rules) => ({ index: rules, folder: rules, hook: rules });
const NOTHING = everyReading();
const REFUSED = everyReading("generic-api-key");

test("gitleaks: the public IndexNow key of the post-deploy workflow is no finding", () => {
  assert.deepEqual(rulesFound(POST_DEPLOY, `indexnow-key: ${hex("site")}`), NOTHING);
  assert.deepEqual(rulesFound(POST_DEPLOY, `indexnow-key: ${hex("site")} # public by design`), NOTHING);
});

test("gitleaks: any other key in the post-deploy workflow is still refused", () => {
  assert.deepEqual(rulesFound(POST_DEPLOY, `api-key: ${hex("site")}`), REFUSED, "another input");
  assert.deepEqual(rulesFound(POST_DEPLOY, `my-indexnow-key: ${hex("site")}`), REFUSED, "a longer name");
  assert.deepEqual(rulesFound(POST_DEPLOY, `indexnow-key: ${hex("site", 40)}`), REFUSED, "a longer value");
  const token = `ghp_${hex("token", 36)}`;
  assert.deepEqual(rulesFound(POST_DEPLOY, `indexnow-key: ${hex("site")} # ${token}`), everyReading("github-pat"), "a token on the same line");
});

test("gitleaks: the IndexNow line in another file is still refused", () => {
  assert.deepEqual(rulesFound(".github/workflows/deploy.yml", `indexnow-key: ${hex("site")}`), REFUSED);
  assert.deepEqual(rulesFound("docs/post-deploy.yml", `indexnow-key: ${hex("site")}`), REFUSED);
});

test("zizmor: a workflow with the pull request title inside run: fails", () => {
  const dir = mkdtempSync(join(tmpdir(), "kz-zz-"));
  mkdirSync(join(dir, ".github/workflows"), { recursive: true });
  writeFileSync(
    join(dir, ".github/workflows/bad.yml"),
    "name: bad\non: pull_request\npermissions: {}\njobs:\n  j:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo \"${{ github.event.pull_request.title }}\"\n",
  );
  const r = run("zizmor", ["--offline", "--min-severity", "medium", "--no-progress", dir], dir);
  assert.equal(r.error, undefined, "zizmor must be installed");
  assert.notEqual(r.status, 0);
  assert.match(r.stdout + r.stderr, /template-injection/);
});
