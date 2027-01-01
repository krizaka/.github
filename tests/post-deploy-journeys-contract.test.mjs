// The inputs of post-deploy-journeys.yml are a published contract: the products call it pinned by commit, so an input is added, never changed
// (krizaka-internal#8035).
import test from "node:test";
import assert from "node:assert/strict";
import { inputsOf, preflightReadsAccess, workflow } from "./workflow-inputs.mjs";

const source = workflow("post-deploy-journeys.yml");

test("the inputs stay backward compatible", () => {
  assert.deepEqual(inputsOf(source), {
    product: "string true -",
    lane: "string true -",
    environment: "string true -",
    "site-url": "string true -",
    ref: 'string - ""',
    "version-url": 'string - ""',
    expect: 'string - ""',
    access: 'string - ""',
    personas: 'string - ""',
    "setup-command": 'string - "npm ci && npx playwright install --with-deps chromium"',
    command: 'string - "npx playwright test --project=critical --reporter=json,html"',
    "working-directory": 'string - "."',
    "node-version": 'string - "22"',
    "needs-payments": "boolean - false",
    "timeout-minutes": "number - 30",
  });
  assert.ok(preflightReadsAccess(source), "the preflight reads the access");
});
