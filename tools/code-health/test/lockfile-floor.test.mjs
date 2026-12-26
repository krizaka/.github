import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

/** The first version each major line may hold; a line the table does not name is refused, so a new copy is always judged. */
const FLOORS = { 3: [3, 1, 5], 11: [11, 0, 10] };

function isAtOrAbove(version, floor) {
  const parts = version.split(".").map(Number);
  const at = parts.findIndex((part, i) => part !== floor[i]);
  return at === -1 || parts[at] > floor[at];
}

const isAllowed = (version) => {
  const floor = FLOORS[version.split(".")[0]];
  return floor !== undefined && isAtOrAbove(version, floor);
};

test("every minimatch copy of the lockfile is at or above its floor", () => {
  const copies = Object.entries(read("../package-lock.json").packages).filter(([path]) => path.endsWith("node_modules/minimatch"));
  assert.ok(copies.length > 0, "the lockfile holds minimatch");
  assert.deepEqual(copies.filter(([, { version }]) => !isAllowed(version)).map(([path, { version }]) => `${path} ${version}`), []);
});

test("no override pins minimatch under its floor", () => {
  const pins = Object.values(read("../package.json").overrides).flatMap(({ minimatch }) => minimatch ?? []);
  assert.ok(pins.length > 0, "the overrides pin minimatch");
  assert.deepEqual(pins.filter((version) => !isAllowed(version)), []);
});
