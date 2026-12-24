import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { countRuff, countClippy, countPyright, compare } from "../scripts/lang-ratchet.mjs";

test("ruff findings are counted per rule code", () => {
  const out = countRuff(JSON.stringify([{ code: "S101" }, { code: "S101" }, { code: "B006" }, { code: null }]));
  assert.deepEqual(out, { "ruff:S101": 2, "ruff:B006": 1, "ruff:syntax": 1 });
});

test("clippy counts warnings and errors of compiler messages only", () => {
  const lines = [
    JSON.stringify({ reason: "compiler-message", message: { level: "warning", code: { code: "clippy::unwrap_used" } } }),
    JSON.stringify({ reason: "compiler-message", message: { level: "warning", code: { code: "clippy::unwrap_used" } } }),
    JSON.stringify({ reason: "compiler-message", message: { level: "note", code: { code: "clippy::x" } } }),
    JSON.stringify({ reason: "build-finished", success: true }),
    "not json",
  ].join("\n");
  assert.deepEqual(countClippy(lines), { "clippy:clippy::unwrap_used": 2 });
});

test("pyright counts errors per rule", () => {
  const out = countPyright(JSON.stringify({ generalDiagnostics: [{ severity: "error", rule: "reportOptionalMemberAccess" }, { severity: "warning", rule: "x" }] }));
  assert.deepEqual(out, { "pyright:reportOptionalMemberAccess": 1 });
});

test("a count above its baseline fails, an unrecorded rule must be zero", () => {
  const { failures } = compare({ "ruff:S101": 2 }, { "ruff:S101": 3, "ruff:B006": 1 });
  assert.deepEqual(failures, ["ruff:S101: 3 > 2", "ruff:B006: 1 > 0"]);
});

test("update lowers a count and never raises one", () => {
  const { failures, next } = compare({ "ruff:S101": 5, "ruff:E501": 1 }, { "ruff:S101": 3, "ruff:E501": 4 });
  assert.equal(next["ruff:S101"], 3);
  assert.equal(next["ruff:E501"], 1);
  assert.equal(failures.length, 1);
});

// `--file` was read by hand (`rest[rest.indexOf("--file") + 1]`): given last it named no file, so the run compared against an
// empty baseline, and a mistyped flag was ignored (krizaka-internal#7945, STD-10).
test("the ratchet file is the one --file names; a flag with no value or an unknown flag is refused", () => {
  const dir = mkdtempSync(join(tmpdir(), "kz-lang-"));
  const report = join(dir, "ruff.json");
  const file = join(dir, "debt.json");
  writeFileSync(report, JSON.stringify([{ code: "S101" }]));
  const run = (...args) => spawnSync(process.execPath, [new URL("../scripts/lang-ratchet.mjs", import.meta.url).pathname, "ruff", report, ...args], { cwd: dir, encoding: "utf8" });
  assert.equal(run("--file", file, "--update").status, 0);
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { "ruff:S101": 1 });
  assert.equal(run("--file", file).status, 0, "at its recorded count the rule passes");
  assert.equal(run().status, 1, "without --file the default lang-ratchet.json of the folder is read: none here, so the rule is above zero");
  const noValue = run("--file");
  assert.notEqual(noValue.status, 0);
  assert.match(noValue.stderr, /'--file <value>' argument missing/);
  const unknown = run("--file", file, "--updat");
  assert.notEqual(unknown.status, 0);
  assert.match(unknown.stderr, /Unknown option '--updat'/);
});
