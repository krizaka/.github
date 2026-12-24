// The configuration file as loadConfig reads it (what validateConfig refuses is in guards.test.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../lib/config.mjs";

test("config: loads a file and resolves the health path against the site", () => {
  const dir = mkdtempSync(join(tmpdir(), "kd-config-"));
  writeFileSync(join(dir, "c.json"), JSON.stringify({ app: "a", url: "https://x.example/", health: "/h", indexing: "on", indexingVariable: false }));
  const c = loadConfig(join(dir, "c.json"));
  assert.equal(c.health, "https://x.example/h");
  assert.equal(c.indexingVariable, false);
  assert.throws(() => loadConfig(join(dir, "missing.json")), /cannot read/);
});
