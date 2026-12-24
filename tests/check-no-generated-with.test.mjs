import assert from "node:assert/strict";
import { test } from "node:test";
import { generatedWithProblems, readWorkflows } from "../scripts/check-no-generated-with.mjs";

test("a workflow with a Generated-with line is refused, naming the file and line", () => {
  const files = [{ path: "wf/a.yml", text: "run: |\n  body='🤖 Generated with [Claude Code](x)'\n" }];
  assert.deepEqual(generatedWithProblems(files), ["wf/a.yml:2 writes a « Generated with » line: remove it"]);
});

test("a clean workflow passes", () => {
  assert.deepEqual(generatedWithProblems([{ path: "wf/b.yml", text: "run: echo ok\n" }]), []);
});

test("« regenerated with » is not a Generated-with line", () => {
  assert.deepEqual(generatedWithProblems([{ path: "wf/c.yml", text: "# blocks regenerated with --remote\n" }]), []);
});

test("no workflow of this repository carries a Generated-with line", () => {
  const dir = new URL("../.github/workflows", import.meta.url).pathname;
  assert.deepEqual(generatedWithProblems(readWorkflows(dir)), []);
});
