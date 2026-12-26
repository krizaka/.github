// A merge that changes what the org profile is made from regenerates it; the merge of the regenerated pages starts nothing
// (krizaka-internal#8319). The list of paths is compared with
// the modules the generators really import, and with the data files named below (a new data file is added in both places).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { posix } from "node:path";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const workflow = read(".github/workflows/profile.yml");
const push = /^ {2}push:\n((?: {4}.*\n)+)/m.exec(workflow)?.[1] ?? "";
const paths = [...push.matchAll(/^ {6}- (.+)$/gm)].map((m) => m[1]);

/** The scripts the workflow runs, and every local module they import. */
function sources() {
  const found = new Set();
  const visit = (path) => {
    if (found.has(path)) return;
    found.add(path);
    for (const [, file] of read(path).matchAll(/from "(\.[^"]+)"/g)) visit(posix.join(posix.dirname(path), file));
  };
  for (const [, script] of workflow.matchAll(/^.*\bnode (scripts\/[\w-]+\.mjs)/gm)) visit(script);
  return found;
}

test("a merge on main that changes the generators or their data runs the workflow", () => {
  assert.match(push, /^ {4}branches: \[main\]$/m);
  const needed = [...sources(), "profile/products.json", "docs/standards/rules.json", "repos.json"];
  assert.deepEqual([...paths].sort(), needed.sort());
});

test("a merge that only changes the regenerated pages does not run it again", () => {
  const pages = /^ *pages=\((.*)\)$/m.exec(workflow)[1].split(" ");
  assert.ok(pages.length > 0);
  for (const page of pages) assert.ok(!paths.includes(page), page);
  assert.ok(paths.every((path) => !path.includes("*")), "no pattern that could take a page in");
});

test("a deployment or a release of a product regenerates nothing: the only event followed is the brand's (krizaka-internal#8326)", () => {
  const types = /^ {2}repository_dispatch:\n {4}types: \[(.+)\]$/m.exec(workflow)[1];
  assert.deepEqual(types.split(", "), ["brand-changed"]);
});
