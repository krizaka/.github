// krizaka-internal#7306: the gitleaks download retries with a connect timeout, the cache avoids it, and a check
// refuses a curl download without retry and connect timeout. curl is a fake on PATH: no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, chmodSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { check, curlProblems } from "../scripts/check-curl-downloads.mjs";

const root = resolve(import.meta.dirname, "..");
const script = join(root, "actions/security-tools/install-gitleaks.sh");
const ARCHIVE = Buffer.from("not a real archive");
const SHA = createHash("sha256").update(ARCHIVE).digest("hex");

function sandbox() {
  const dir = mkdtempSync(join(tmpdir(), "kz-gl-dl-"));
  const bin = join(dir, "bin");
  mkdirSync(bin);
  const log = join(dir, "curl.log");
  const payload = join(dir, "payload");
  writeFileSync(payload, ARCHIVE);
  writeFileSync(
    join(bin, "curl"),
    `#!/bin/sh\necho "$*" >> "${log}"\nwhile [ $# -gt 0 ]; do [ "$1" = "-o" ] && out="$2"; shift; done\ncp "${payload}" "$out"\n`,
  );
  chmodSync(join(bin, "curl"), 0o755);
  // tar and install are faked too: only the download and the checksum are under test
  for (const tool of ["tar", "install"]) {
    writeFileSync(join(bin, tool), "#!/bin/sh\nexit 0\n");
    chmodSync(join(bin, tool), 0o755);
  }
  return { dir, bin, log, cache: join(dir, "cache") };
}

function install(s, os, sha = SHA) {
  return spawnSync("bash", [script], {
    encoding: "utf8",
    env: {
      PATH: `${s.bin}:${process.env.PATH}`,
      HOME: s.dir,
      TMPDIR: s.dir,
      RUNNER_OS: os,
      GITLEAKS_VERSION: "0.0.0",
      GITLEAKS_SHA256_LINUX_X64: sha,
      GITLEAKS_SHA256_DARWIN_ARM64: sha,
      GITLEAKS_CACHE_DIR: s.cache,
      GITLEAKS_INSTALL_DIR: s.dir,
      GITLEAKS_SUDO: "",
    },
  });
}

for (const os of ["Linux", "macOS"]) {
  test(`gitleaks download on ${os}: at least two retries and a connect timeout of 15 s or less`, () => {
    const s = sandbox();
    const r = install(s, os);
    assert.equal(r.status, 0, r.stderr);
    const args = readFileSync(s.log, "utf8");
    assert.ok(Number(/--retry (\d+)/.exec(args)?.[1]) >= 2, args);
    assert.match(args, /--retry-all-errors/);
    assert.ok(Number(/--connect-timeout (\d+)/.exec(args)?.[1]) <= 15, args);
  });
}

test("gitleaks: a cached archive with the right sha256 downloads nothing; a wrong one is refused", () => {
  const s = sandbox();
  mkdirSync(s.cache);
  writeFileSync(join(s.cache, "gitleaks_0.0.0_linux_x64.tar.gz"), ARCHIVE);
  const hit = install(s, "Linux");
  assert.equal(hit.status, 0, hit.stderr);
  assert.ok(!existsSync(s.log), "curl must not run on a cache hit");
  const bad = install(s, "Linux", "0".repeat(64));
  assert.notEqual(bad.status, 0, "a sha256 that does not match is refused");
});

test("curl check: a download without retry or connect timeout is refused and its file named", () => {
  const dir = mkdtempSync(join(tmpdir(), "kz-curl-"));
  mkdirSync(join(dir, ".github/workflows"), { recursive: true });
  const file = join(dir, ".github/workflows/bad.yml");
  writeFileSync(file, "jobs:\n  j:\n    steps:\n      - run: curl -fsSL -o x https://example.com/x\n");
  const planted = check(dir);
  assert.equal(planted.length, 1);
  assert.match(planted[0], /\.github\/workflows\/bad\.yml:4 curl without --retry and --connect-timeout/);
  writeFileSync(file, "jobs:\n  j:\n    steps:\n      - run: |\n          curl -fsSL \\\n            --retry 3 --connect-timeout 10 -o x https://example.com/x\n");
  assert.deepEqual(check(dir), []);
});

test("curl check: this repository's own actions and workflows are clean", () => {
  assert.deepEqual(check(root), []);
  assert.deepEqual(curlProblems("# curl x\n"), []);
});

test("security-tools action: no step leaves a post hook, since security-scan's zizmor job deletes the action's folder before the job ends", () => {
  // A post hook (actions/cache's save) runs after `rm -rf .krizaka-guards` and fails: « Can't find 'action.yml' » (.github#993).
  // restore and save are their own steps; any other action used here must be judged against that job first.
  const POST_FREE = ["actions/cache/restore@", "actions/cache/save@"];
  const action = readFileSync(join(root, "actions/security-tools/action.yml"), "utf8");
  const uses = [...action.matchAll(/^\s*(?:-\s+)?uses:\s*(\S+)/gm)].map((m) => m[1]);
  assert.ok(uses.length > 0, "the action restores the gitleaks archive from the cache");
  assert.deepEqual(
    uses.filter((u) => !POST_FREE.some((p) => u.startsWith(p))),
    [],
  );
});
