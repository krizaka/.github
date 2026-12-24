// The org requires every action and reusable workflow pinned to a full commit SHA (Actions policy `sha_pinning_required`,
// turned on 2026-11-06, krizaka-internal#2801). A starter workflow in workflow-templates/ is copied into a new repository as is,
// so a template that says `@main` would hand that repository a workflow the policy refuses. scripts/pin-supply-chain.mjs pins
// and refreshes this folder; this test keeps it pinned, with the reader of that script (`unpinnedUses`, tested in pin-supply-chain.test.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { unpinnedUses } from "../scripts/pin-supply-chain.mjs";

const DIR = "workflow-templates";

test("every starter workflow pins a full commit SHA", () => {
  const files = readdirSync(DIR).filter((f) => f.endsWith(".yml") || f.endsWith(".yaml"));
  assert.ok(files.length > 0, "the templates folder is read");
  for (const f of files) assert.deepEqual(unpinnedUses(readFileSync(`${DIR}/${f}`, "utf8")), [], `${DIR}/${f}: not pinned to a full SHA`);
});
