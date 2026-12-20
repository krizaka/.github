import { test } from "node:test";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { upgradesWithoutRefresh, check } from "../scripts/check-security-refresh.mjs";

const action = readFileSync(new URL("../actions/build/action.yml", import.meta.url), "utf8");

test("the build action passes SECURITY_REFRESH with the UTC date of the day", () => {
  assert.match(action, /date -u \+%F/);
  assert.match(action, /build-args: \|\n\s+\$\{\{ inputs\.container-build-args \}\}\n\s+SECURITY_REFRESH=\$\{\{ steps\.refresh\.outputs\.date \}\}/);
  assert.match(action, /inputs\.container-build-args/);
});

test("the argument is the date only, so one day shares one cache layer", () => {
  assert.doesNotMatch(action, /SECURITY_REFRESH=[^\n]*(github\.sha|run_id|run_number)/);
});

test("apk and apt upgrades without the argument are reported with their line", () => {
  assert.deepEqual(upgradesWithoutRefresh("FROM alpine\nRUN apk upgrade --no-cache\n"), [{ line: 2 }]);
  assert.deepEqual(upgradesWithoutRefresh("FROM debian\nRUN apt-get update && apt-get upgrade -y\n"), [{ line: 2 }]);
});

test("the argument above the upgrade clears it; below it does not", () => {
  assert.deepEqual(upgradesWithoutRefresh("FROM alpine\nARG SECURITY_REFRESH\nRUN apk upgrade\n"), []);
  assert.deepEqual(upgradesWithoutRefresh("FROM alpine\nRUN apk upgrade\nARG SECURITY_REFRESH\n"), [{ line: 2 }]);
});

test("each stage declares its own argument; comments and installs are ignored", () => {
  assert.deepEqual(upgradesWithoutRefresh("FROM a\nARG SECURITY_REFRESH\nFROM b\nRUN apk upgrade\n"), [{ line: 4 }]);
  assert.deepEqual(upgradesWithoutRefresh("FROM a\n# apk upgrade\nRUN apk add curl\n"), []);
});

test("check names the file and line of a Dockerfile in the tree", () => {
  const dir = mkdtempSync(join(tmpdir(), "refresh-"));
  writeFileSync(join(dir, "Dockerfile"), "FROM alpine\nRUN apk upgrade\n");
  assert.deepEqual(check(dir), [`${join(dir, "Dockerfile")}:2 package upgrade without \`ARG SECURITY_REFRESH\` above it`]);
  writeFileSync(join(dir, "Dockerfile"), "FROM alpine\nARG SECURITY_REFRESH\nRUN apk upgrade\n");
  assert.deepEqual(check(dir), []);
});

test("two builds on one day read the upgrade layer from the cache: same scope, same argument, layers exported on main", () => {
  assert.match(action, /cache-from: type=gha,scope=\$\{\{ github\.repository \}\}-container/);
  assert.match(action, /cache-to: .*refs\/heads\/main.*mode=max,scope=\{0\}-container/);
  assert.doesNotMatch(action, /scope=[^\n]*(github\.sha|run_id|date)/);
  const refresh = action.match(/id: refresh[\s\S]*?run: (.*)/)[1];
  assert.equal(refresh, 'echo "date=$(date -u +%F)" >> "$GITHUB_OUTPUT"');
});

test("with a fixed clock, one day gives one value and the next day another", () => {
  const dir = mkdtempSync(join(tmpdir(), "clock-"));
  const run = (day) => {
    const shim = join(dir, "date");
    writeFileSync(shim, `#!/bin/sh\necho ${day}\n`, { mode: 0o755 });
    const out = join(dir, "out");
    writeFileSync(out, "");
    const step = action.match(/id: refresh[\s\S]*?run: (.*)/)[1];
    execFileSync("bash", ["-c", step], { env: { PATH: `${dir}:${process.env.PATH}`, GITHUB_OUTPUT: out } });
    return readFileSync(out, "utf8").trim();
  };
  assert.equal(run("2026-12-19"), run("2026-12-19"));
  assert.notEqual(run("2026-12-19"), run("2026-12-20"));
});
