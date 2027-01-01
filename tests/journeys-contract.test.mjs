// The inputs of journeys.yml are a published contract: the products call it pinned by commit, so an input is added, never changed
// (krizaka-internal#8035).
import test from "node:test";
import assert from "node:assert/strict";
import { inputsOf, preflightReadsAccess, workflow } from "./workflow-inputs.mjs";

const source = workflow("journeys.yml");

test("the inputs stay backward compatible and the gate always reports", () => {
  assert.deepEqual(inputsOf(source), {
    "setup-command": "string true -",
    access: 'string - ""',
    personas: 'string - ""',
    command: 'string - "npx playwright test --project=critical --reporter=json,html"',
    "working-directory": 'string - "."',
    "base-url": 'string - "http://localhost:3000"',
    "node-version": 'string - "22"',
    "needs-payments": "boolean - false",
    "timeout-minutes": "number - 30",
  });
  assert.ok(preflightReadsAccess(source), "the preflight reads the access");
  const gate = source.slice(source.indexOf("\n  gate:\n"));
  assert.match(gate, /^ {4}name: gate$/m);
  assert.match(gate, /^ {4}if: \$\{\{ always\(\) \}\}$/m);
  assert.match(gate, /^ {4}needs: \[run\]$/m);
});
