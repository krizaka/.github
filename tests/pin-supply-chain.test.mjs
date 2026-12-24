import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { bestTag, exactVersion, parseRefs, pinDockerfileText, pinWorkflowText, resolveRef, unpinnedUses } from "../scripts/pin-supply-chain.mjs";

const A = "a".repeat(40);
const B = "b".repeat(40);
const LS = [`${B}\trefs/heads/main`, `${A}\trefs/tags/v7`, `${A}\trefs/tags/v7.0.1`, `${A}\trefs/tags/v7.0^{}`].join("\n");

test("bestTag prefers the most precise version", () => {
  assert.equal(bestTag(["v7", "v7.0.1", "v7.0"]), "v7.0.1");
});

test("resolveRef gives the commit and the precise tag, or the branch name", () => {
  const refs = parseRefs(LS);
  assert.deepEqual(resolveRef(refs, "v7"), { sha: A, label: "v7.0.1" });
  assert.deepEqual(resolveRef(refs, "main"), { sha: B, label: "main" });
  assert.throws(() => resolveRef(refs, "nope"), /ref not found/);
});

test("pinWorkflowText pins uses lines, keeps pinned, local and docker ones", () => {
  const src = [
    "      - uses: actions/checkout@v7",
    `      - uses: actions/setup-node@${B} # v4`,
    "    uses: krizaka/sovkora/.github/workflows/component.yml@main",
    "      - uses: ./.github/actions/x",
    "      - uses: docker://alpine:3",
    "      - run: echo uses: foo@v1",
  ].join("\n");
  const { text, changes } = pinWorkflowText(src, (repo, ref) => ({ sha: A, label: `${repo}:${ref}` }));
  assert.equal(changes.length, 2);
  const lines = text.split("\n");
  assert.equal(lines[0], `      - uses: actions/checkout@${A} # actions/checkout:v7`);
  assert.equal(lines[1], src.split("\n")[1]);
  assert.equal(lines[2], `    uses: krizaka/sovkora/.github/workflows/component.yml@${A} # krizaka/sovkora:main`);
  assert.equal(lines.slice(3).join("\n"), src.split("\n").slice(3).join("\n"));
});

// The one reader of « is this `uses:` pinned » for the tests of this repository (ci-workflows, dependabot-automerge, workflow-templates-pin).
test("unpinnedUses lists the remote uses lines that are not a full commit SHA: a tag, a branch, no ref; never a comment, a local or a docker one", () => {
  const sha = "a".repeat(40);
  const text = ["# uses: a/b@main", "    - uses: a/b@v1", "      uses: ./local", `      uses: c/d/.github/workflows/x.yml@${sha} # main`, "    - uses: e/f@main # a branch", "      uses: g/h", `      uses: i/j@${sha.slice(0, 12)}`, "      uses: docker://alpine:3"].join("\n");
  assert.deepEqual(unpinnedUses(text), ["a/b@v1", "e/f@main", "g/h", `i/j@${sha.slice(0, 12)}`]);
  assert.deepEqual(unpinnedUses(`    - uses: c/d@${sha} # v1.2.3\n`), []);
});

test("pinWorkflowText is idempotent", () => {
  const once = pinWorkflowText("- uses: a/b@v1", () => ({ sha: A, label: "v1.2.3" })).text;
  assert.equal(pinWorkflowText(once, () => assert.fail("must not resolve")).changes.length, 0);
});

test("pinDockerfileText pins images, not stages, args or scratch", () => {
  const src = ["FROM node:22-slim AS build", "FROM --platform=linux/amd64 nvidia/cuda:12.8.1-devel AS dev", "FROM build", "FROM scratch", "FROM $BASE", "FROM eclipse-temurin:21-jre"].join("\n");
  const d = "sha256:" + "c".repeat(64);
  const { text, changes } = pinDockerfileText(src, () => d);
  assert.equal(changes.length, 3);
  assert.match(text, /^FROM node:22-slim@sha256:c{64} AS build$/m);
  assert.match(text, /^FROM --platform=linux\/amd64 nvidia\/cuda:12\.8\.1-devel@sha256:c{64} AS dev$/m);
  assert.match(text, /^FROM build$/m);
  assert.match(text, /^FROM eclipse-temurin:21-jre@sha256:c{64}$/m);
});

test("--refresh moves branch-commented pins only", () => {
  const src = [`    uses: o/r/.github/workflows/w.yml@${A} # main`, `      - uses: actions/checkout@${A} # v7.0.1`].join("\n");
  const { text, changes } = pinWorkflowText(src, () => ({ sha: B, label: "main" }), { refresh: true });
  assert.equal(changes.length, 1);
  assert.equal(text.split("\n")[0], `    uses: o/r/.github/workflows/w.yml@${B} # main`);
  assert.equal(text.split("\n")[1], src.split("\n")[1]);
  assert.equal(pinWorkflowText(src, () => assert.fail("no refresh without the flag")).changes.length, 0);
});

test("exactVersion keeps a backed full version, else the most precise tag, else null", () => {
  assert.equal(exactVersion(["v7", "v7.0", "v7.0.1"], "v7"), "v7.0.1");
  assert.equal(exactVersion(["v7.0.1", "v7.0.0"], "v7.0.0"), "v7.0.0");
  assert.equal(exactVersion(["v7"], "v7"), null);
  assert.equal(exactVersion([], "v1.5.2"), null);
});

test("--exact makes a version comment exact, keeps the rest of the comment and lists what no tag backs", () => {
  const tags = { [A]: ["v7", "v7.0.1"], [B]: ["main"] };
  const src = [
    `      - uses: actions/checkout@${A} # v7`,
    `      - uses: actions/checkout@${A} # v7 # zizmor: ignore[artipacked] reason`,
    `      - uses: actions/setup-node@${A} # v7.0.1`,
    `    uses: o/r/.github/workflows/w.yml@${B} # main`,
    `      - uses: o/r@${B} # v2`,
  ].join("\n");
  const { text, changes, unresolved } = pinWorkflowText(src, () => assert.fail("pinned lines are not resolved"), { tagsAt: (_repo, sha) => tags[sha] });
  const lines = text.split("\n");
  assert.equal(lines[0], `      - uses: actions/checkout@${A} # v7.0.1`);
  assert.equal(lines[1], `      - uses: actions/checkout@${A} # v7.0.1 # zizmor: ignore[artipacked] reason`);
  assert.equal(lines.slice(2).join("\n"), src.split("\n").slice(2).join("\n"));
  assert.equal(changes.length, 2);
  assert.equal(unresolved.length, 1);
  assert.match(unresolved[0], /# v2: no release tag/);
});

test("--refresh moves the pin and keeps the reason of its comment", () => {
  const src = [`    uses: o/r/.github/workflows/w.yml@${A} # main (krizaka/.github#303)`, `    uses: o/r/.github/workflows/x.yml@${A} # main`].join("\n");
  const resolve = (_repo, ref) => (ref === "main" ? { sha: B, label: "main" } : assert.fail(ref));
  const { text } = pinWorkflowText(src, resolve, { refresh: true });
  assert.deepEqual(text.split("\n"), [`    uses: o/r/.github/workflows/w.yml@${B} # main (krizaka/.github#303)`, `    uses: o/r/.github/workflows/x.yml@${B} # main`]);
  const unchanged = `    uses: o/r/.github/workflows/w.yml@${B} # main (krizaka/.github#303)`;
  assert.equal(pinWorkflowText(unchanged, resolve, { refresh: true }).text, unchanged);
});

test("--exact keeps the reason after a version comment", () => {
  const src = `      - uses: a/b@${A} # v7 (pinned for the cache fix)`;
  const { text } = pinWorkflowText(src, () => assert.fail("no resolve"), { tagsAt: () => ["v7", "v7.0.1"] });
  assert.equal(text, `      - uses: a/b@${A} # v7.0.1 (pinned for the cache fix)`);
});

// Dependabot reads `.github/workflows` (and a root action.yml) for the directory `/`, and the YAML files of any other directory it is
// given. The composite actions and the starter workflows pin actions too: left out, their pins lagged behind the workflows' (eight
// of them, 2026-12).
test("Dependabot reads every folder that pins an action", () => {
  const root = new URL("..", import.meta.url).pathname;
  const read = (path) => readFileSync(root + path, "utf8");
  const entry = read(".github/dependabot.yml").split("  - package-ecosystem: ").find((e) => e.startsWith("github-actions"));
  const directories = JSON.parse(entry.match(/^ {4}directories: (\[.*\])$/m)[1]);
  assert.deepEqual(directories, ["/", "/actions/*", "/workflow-templates"]);
  // What each entry reads: the files directly in the folder (`/` is .github/workflows, `*` is one folder name).
  const reads = directories.map((dir) => new RegExp(`^${dir === "/" ? ".github/workflows" : dir.slice(1).replaceAll("*", "[^/]+")}/[^/]+$`));
  const tracked = execFileSync("git", ["ls-files", "*.yml", "*.yaml"], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean);
  const pinning = tracked.filter((path) => /^\s*(?:- )?uses: [^.\s][^\s]*@[0-9a-f]{40}/m.test(read(path)));
  for (const read of reads) assert.ok(pinning.some((path) => read.test(path)), `${read} reads a file that pins an action`);
  assert.deepEqual(pinning.filter((path) => !reads.some((read) => read.test(path))), [], "a file that pins an action in a folder Dependabot does not read");
});
