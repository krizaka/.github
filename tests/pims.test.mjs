import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const rec = JSON.parse(readFileSync("docs/privacy/pims/records-of-processing.json", "utf8"));

test("every product has a record with the fields Law 25 and 27701 need", () => {
  assert.deepEqual(rec.products.map((p) => p.id).sort(), ["folioviv", "sovkora", "verikora"]);
  for (const p of rec.products) {
    for (const k of ["purposes", "categories", "persons", "suppliers"]) assert.ok(Array.isArray(p[k]) && p[k].length, `${p.id}.${k}`);
    for (const k of ["retention", "transfers", "rights", "pia"]) assert.ok(typeof p[k] === "string" && p[k], `${p.id}.${k}`);
    assert.ok(p.role.every((r) => ["controller", "processor"].includes(r)) && p.role.length);
    assert.ok(existsSync(`docs/privacy/pims/${p.rights}`), `${p.id}: workflow file exists`);
  }
});

// Read from the records: the rights workflow each product's record names answers within the 30 days of art. 32, and tracks the same due date.
test("the rights workflow states the 30-day deadline", () => {
  const workflows = new Set(rec.products.map((p) => p.rights));
  assert.ok(workflows.size > 0);
  for (const file of workflows) {
    const text = readFileSync(`docs/privacy/pims/${file}`, "utf8");
    const answer = text.split("\n").find((line) => /^\| *\d+ Answer *\|/.test(line)) ?? "";
    assert.match(answer, /\*\*Within 30 days of receipt\*\* \(art\. 32\)/, `${file}: the Answer step gives the deadline`);
    assert.match(text, /due date \(received \+ 30 days\)/, `${file}: the tracked due date is the same deadline`);
  }
});

test("the feature-request template asks the privacy-by-design question", () => {
  assert.match(readFileSync(".github/ISSUE_TEMPLATE/feature_request.yml", "utf8"), /id: privacy[\s\S]*required: true/);
});
