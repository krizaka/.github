import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { lowerBound, minorOf, status } from "./check-ui-drift.mjs";

test("lowerBound reads the floor of a range", () => {
  assert.equal(lowerBound("^3.18.2"), "3.18.2");
  assert.equal(lowerBound("3.11.0"), "3.11.0");
  assert.equal(lowerBound(">=0.2.1"), "0.2.1");
  assert.equal(lowerBound("workspace:*"), null);
  assert.equal(lowerBound("*"), null);
});

test("minorOf keeps major.minor", () => assert.equal(minorOf("3.21.4"), "3.21"));

test("status compares minors, ignores workspace ranges", () => {
  assert.equal(status("^3.21.0", "3.21.2"), "ok");
  assert.equal(status("^3.20.0", "3.21.0"), "behind");
  assert.equal(status("workspace:*", "3.21.0"), "n/a");
});

// `--org` and `--packages` were read by hand (`args[args.indexOf(name) + 1]`): a mistyped flag was ignored and the report ran on
// the defaults (krizaka-internal#7945, STD-10). The empty PATH proves the refusal comes before npm or gh is called.
test("a flag with no value or an unknown flag is refused, before npm or gh is called", () => {
  const run = (...args) => spawnSync(process.execPath, [new URL("./check-ui-drift.mjs", import.meta.url).pathname, ...args], { env: { PATH: "" }, encoding: "utf8" });
  const noValue = run("--packages");
  assert.notEqual(noValue.status, 0);
  assert.match(noValue.stderr, /'--packages <value>' argument missing/);
  const unknown = run("--strct");
  assert.notEqual(unknown.status, 0);
  assert.match(unknown.stderr, /Unknown option '--strct'/);
});
