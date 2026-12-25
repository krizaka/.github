import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { posix } from "node:path";
import { test } from "node:test";

// Guard: a caller runs the workflow file of its pinned commit with the scripts of main, so a script that starts to
// import a file its sparse checkout does not list fails in every repository at once (krizaka-internal#8172).
const WORKFLOWS = ".github/workflows";
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const indentOf = (line) => line.length - line.trimStart().length;

/** The sparse lists of one workflow: `sparse-checkout: a/file` or the lines of its block. */
function sparseLists(text) {
  const lines = text.split("\n");
  return lines.flatMap((line, at) => {
    const value = /^ *sparse-checkout: *(.+)$/.exec(line)?.[1].trim();
    if (value === undefined) return [];
    if (value !== "|") return [[value]];
    const rest = lines.slice(at + 1);
    const end = rest.findIndex((next) => next.trim() !== "" && indentOf(next) <= indentOf(line));
    return [rest.slice(0, end).map((next) => next.trim()).filter(Boolean)];
  });
}

/** What a list serves and a script of it cannot load: every import, followed from file to file. */
function missingFrom(list, readFile = read) {
  const served = (path) => list.some((entry) => path === entry || path.startsWith(`${entry}/`));
  const queue = list.filter((entry) => entry.endsWith(".mjs"));
  const seen = new Set();
  for (const path of queue) {
    if (seen.has(path)) continue;
    seen.add(path);
    if (!served(path)) continue;
    const imports = [...readFile(path).matchAll(/(?:\bfrom|\bimport|\bimport\() ?"(\.\.?\/[^"]+)"/g)];
    queue.push(...imports.map((found) => posix.join(posix.dirname(path), found[1])));
  }
  return [...seen].filter((path) => !served(path));
}

test("guard: a script a reusable workflow checks out alone imports nothing outside its sparse list", () => {
  const lists = readdirSync(new URL(`../${WORKFLOWS}`, import.meta.url))
    .flatMap((name) => sparseLists(read(`${WORKFLOWS}/${name}`)).map((list) => ({ name, list })));
  assert.ok(lists.some(({ name, list }) => name === "product-readme.yml" && list.length > 1), "a block list is read");
  assert.ok(lists.some(({ name, list }) => name === "journeys.yml" && list.length === 1), "a one-line list is read");
  for (const { name, list } of lists) assert.deepEqual(missingFrom(list), [], `${name}: imported, not checked out`);
});

test("the guard follows an import through a file of the list and names what is outside it", () => {
  const files = { "scripts/a.mjs": 'import { b } from "./b.mjs";', "scripts/b.mjs": 'export { c } from "./c.mjs";' };
  assert.deepEqual(missingFrom(["scripts/a.mjs", "scripts/b.mjs"], (path) => files[path]), ["scripts/c.mjs"]);
  assert.deepEqual(missingFrom(["scripts"], (path) => files[path]), []);
});
