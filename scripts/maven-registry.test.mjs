// The `registry` input of maven.yml (ADR-021): the shell step that parses it is run here for each value.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const workflow = readFileSync(new URL("../.github/workflows/maven.yml", import.meta.url), "utf8");
const step = workflow.split("# registry-parse:begin\n")[1].split("          # registry-parse:end")[0];

function parse(registry) {
  const out = join(mkdtempSync(join(tmpdir(), "reg-")), "output");
  const run = spawnSync("bash", ["-c", step], { env: { ...process.env, REGISTRY: registry, GITHUB_OUTPUT: out }, encoding: "utf8" });
  const text = run.status === 0 ? readFileSync(out, "utf8") : "";
  return { status: run.status, stdout: run.stdout, outputs: Object.fromEntries(text.split("\n").filter(Boolean).map((l) => l.split("="))) };
}

test("none is the default of the input and publishes nowhere; central only when the caller passes it (krizaka-internal#3554)", () => {
  assert.match(workflow, /registry:\n {8}description: [^\n]*\n {8}required: false\n {8}default: "none"/);
  assert.deepEqual(parse("none").outputs, { central: "false", "artifact-repository": "false" });
  assert.deepEqual(parse("central").outputs, { central: "true", "artifact-repository": "false" });
  const mixed = parse("none central");
  assert.equal(mixed.status, 1);
  assert.match(mixed.stdout, /none cannot be combined/);
});

test("the tag-run copy of the parser is the verify copy, and a none tag run says so in the step summary", () => {
  const copy = workflow.split("# registry-parse:copy-begin\n")[1].split("          # registry-parse:copy-end")[0];
  assert.equal(copy, step);
  assert.match(workflow, /deploys nothing/);
});

test("central parses correctly; github is an error (GitHub Packages removed, krizaka-internal#2701)", () => {
  assert.equal(parse("central").outputs.central, "true");
  const github = parse("github");
  assert.equal(github.status, 1);
  assert.match(github.stdout, /no longer supported/);
  assert.equal(parse("github,central").status, 1);
});

test("an empty or unknown registry fails, never publishes nowhere", () => {
  assert.equal(parse("").status, 1);
  const bad = parse("nexus");
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /unknown registry: nexus/);
});

test("one release job for central; release-central requires the maven-central environment", () => {
  assert.doesNotMatch(workflow, /release-github:/, "release-github job removed");
  assert.match(workflow.split("  release-central:")[1], /environment: maven-central/);
});

// --- registry: artifact-repository (krizaka-internal#3345, #8322): from main, for the release tag the caller has just created.

/** The text of one job of the workflow, from its id to the next one. */
const job = (id) => workflow.split(`\n  ${id}:\n`)[1].split(/\n {2}[a-z][a-z-]*:\n/)[0];

test("artifact-repository is a registry of its own, never mixed with another", () => {
  assert.deepEqual(parse("artifact-repository").outputs, { central: "false", "artifact-repository": "true" });
  for (const mixed of ["artifact-repository central", "none artifact-repository"]) {
    assert.equal(parse(mixed).status, 1, mixed);
    assert.match(parse(mixed).stdout, /cannot be combined/);
  }
});

test("a caller that gives no release tag gets the release jobs of a v* tag only, as before", () => {
  assert.match(workflow, /\n {6}release-tag:\n {8}description: [^\n]*\n {8}required: false\n {8}default: ""/);
  assert.match(job("registry"), /if: startsWith\(github\.ref, 'refs\/tags\/v'\) \|\| inputs\.release-tag != ''/);
  assert.match(job("release-central"), /if: needs\.registry\.outputs\.central == 'true' && startsWith\(github\.ref, 'refs\/tags\/v'\)/);
  assert.match(job("sign-release"), /if: needs\.registry\.outputs\.artifact-repository == 'true'/);
});

test("the release tag is what is verified and signed, and the change gate never skips its verification", () => {
  assert.match(job("verify"), /ref: \$\{\{ inputs\.release-tag && format\('refs\/tags\/\{0\}', inputs\.release-tag\) \|\| '' \}\}/);
  assert.match(job("verify"), /inputs\.release-tag != '' \|\| needs\.changes\.outputs\.code != 'false'/);
  assert.match(job("sign-release"), /ref: refs\/tags\/\$\{\{ inputs\.release-tag \}\}/);
});

test("the job that signs never reads the publish key, the job that publishes runs no Maven and reads no signing key", () => {
  const sign = job("sign-release");
  const publish = job("publish-release");
  assert.match(sign, /MAVEN_GPG_KEY: \$\{\{ secrets\.MAVEN_GPG_KEY \}\}/);
  assert.doesNotMatch(sign, /MAVEN_PUBLISH_/);
  assert.match(publish, /access-key-id: \$\{\{ secrets\.MAVEN_PUBLISH_KEY_ID \}\}/);
  assert.match(publish, /secret-access-key: \$\{\{ secrets\.MAVEN_PUBLISH_SECRET \}\}/);
  assert.doesNotMatch(publish, /MAVEN_GPG_|mvnw|setup-java/);
  for (const text of [sign, publish]) assert.match(text, /\n {4}environment: release\n/);
  assert.match(publish, /uses: krizaka\/\.github\/actions\/artifact-repository@[0-9a-f]{40} # main/);
  assert.match(publish, /concurrency:\n {6}group: artifact-repository\n {6}cancel-in-progress: false/);
});

const releaseTag = workflow.split("# release-tag:begin\n")[1]?.split("          # release-tag:end")[0];

/** A repository with a tag `v1.2.3` on main and a tag `v9.9.9` on a commit main does not have; the step run on `tag`. */
function checkTag(tag, pomVersion = "1.2.3") {
  const dir = mkdtempSync(join(tmpdir(), "release-tag-"));
  const git = (...args) => {
    const run = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd: dir, encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
  };
  git("init", "-q", "-b", "main");
  git("commit", "-q", "--allow-empty", "-m", "release");
  git("tag", "v1.2.3");
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  git("commit", "-q", "--allow-empty", "-m", "never merged");
  git("tag", "v9.9.9");
  writeFileSync(join(dir, "mvnw"), `#!/bin/sh\necho ran >> mvnw.ran\necho ${pomVersion}\n`, { mode: 0o755 });
  const out = join(dir, "output");
  const run = spawnSync("bash", ["-euo", "pipefail", "-c", releaseTag], { cwd: dir, env: { ...process.env, TAG: tag, GITHUB_OUTPUT: out }, encoding: "utf8" });
  return { status: run.status, stdout: run.stdout, output: run.status === 0 ? readFileSync(out, "utf8") : "", ranMaven: existsSync(join(dir, "mvnw.ran")) };
}

test("a release tag that is not a version, or whose commit is not on main, is never signed", () => {
  assert.equal(checkTag("v1.2.3").output, "version=1.2.3\n");
  for (const [tag, why] of [["main", /not a version tag/], ["v1.2.3-rc.1", /not a version tag/], ["v9.9.9", /not on main/], ["v4.5.6", /does not exist/]]) {
    const refused = checkTag(tag);
    assert.equal(refused.status, 1, tag);
    assert.match(refused.stdout, why);
    assert.equal(refused.ranMaven, false, `${tag}: no code of the repository runs before the refusal`);
  }
});

test("a release whose POM says another version than its tag is never signed", () => {
  const refused = checkTag("v1.2.3", "1.2.4");
  assert.equal(refused.status, 1);
  assert.match(refused.stdout, /the POM says 1\.2\.4/);
});
