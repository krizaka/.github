// WHY  GitHub runs a step with no `shell:` as `bash -e`, without pipefail: `cmd | tee log` ends green when `cmd` fails. The
//      post-deploy wait did exactly that, so a site that never served its build stayed green for a month (krizaka-internal#7946).
// WHAT Every workflow and composite action step that pipes into `tee` has pipefail; the post-deploy wait step goes red.
// HOW  node --test tests/tee-pipefail.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const FILES = [
  ...readdirSync(".github/workflows").filter((f) => /\.ya?ml$/.test(f)).map((f) => `.github/workflows/${f}`),
  ...readdirSync("workflow-templates").filter((f) => /\.ya?ml$/.test(f)).map((f) => `workflow-templates/${f}`),
  ...readdirSync("actions", { recursive: true }).filter((f) => String(f).endsWith("action.yml")).map((f) => `actions/${f}`),
];

const PIPE_INTO_TEE = /(?<!\|)\|(?!\|)&?\s*(?:\\\n\s*)?(?:sudo\s+(?:-\S+\s+)*)?tee\b/;
const SETS_PIPEFAIL = /^\s*set\s+(?:[-+]\w+\s+)*-\w*o\s+pipefail\b/m;

const indentOf = (line) => line.length - line.trimStart().length;
const isBlank = (line) => line.trim() === "" || line.trimStart().startsWith("#");

/** The last index of the block opened at `start`: every following line blank or indented more than `indent`. */
function blockEnd(lines, start, indent) {
  let end = start;
  while (end + 1 < lines.length && (isBlank(lines[end + 1]) || indentOf(lines[end + 1]) > indent)) end++;
  return end;
}

function scriptOf(lines, at, column) {
  const value = lines[at].slice(lines[at].indexOf("run:") + 4).trim();
  if (!/^[|>]/.test(value)) return value;
  return lines.slice(at + 1, blockEnd(lines, at, column) + 1).join("\n");
}

/** The `shell:` of the step whose `run:` key sits on line `at`, at `column`. */
function stepShell(lines, at, column) {
  let first = at;
  while (first > 0 && !(indentOf(lines[first]) === column - 2 && lines[first].trimStart().startsWith("- "))) first--;
  const step = lines.slice(first, blockEnd(lines, first, column - 2) + 1);
  return step.map((l) => new RegExp(`^(?: {${column}}| {${column - 2}}- )shell:\\s*(.+)$`).exec(l)?.[1]).find(Boolean);
}

/** The `defaults.run.shell` that applies to line `at`: its job's, else the workflow's. */
function defaultShell(lines, at) {
  let job = at;
  while (job > 0 && !/^ {2}[\w-]+:\s*$/.test(lines[job])) job--;
  const shellUnder = (from, to, indent) => {
    const start = lines.findIndex((l, i) => i >= from && i <= to && l === `${" ".repeat(indent)}defaults:`);
    if (start < 0) return undefined;
    const block = lines.slice(start, blockEnd(lines, start, indent) + 1);
    return block.map((l) => /^\s+shell:\s*(.+)$/.exec(l)?.[1]).find(Boolean);
  };
  return shellUnder(job, blockEnd(lines, job, 2), 4) ?? shellUnder(0, lines.length - 1, 0);
}

/** Every `run:` step of a workflow or action text: its line, its script and the shell GitHub gives it. */
function runSteps(text) {
  const lines = text.split("\n");
  return lines.flatMap((line, at) => {
    const key = /^(\s*(?:- )?)run:\s*\S/.exec(line);
    if (!key) return [];
    const column = key[1].length;
    const shell = stepShell(lines, at, column) ?? defaultShell(lines, at);
    return [{ line: at + 1, shell: shell?.trim(), script: scriptOf(lines, at, column) }];
  });
}

const hasPipefail = ({ shell, script }) => shell === "bash" || /pipefail/.test(shell ?? "") || SETS_PIPEFAIL.test(script.split(PIPE_INTO_TEE)[0]);
const uncommented = (script) => script.replace(/^\s*#.*$/gm, "");
const teeWithoutPipefail = (text) => runSteps(text).filter((s) => PIPE_INTO_TEE.test(uncommented(s.script)) && !hasPipefail(s)).map((s) => s.line);

const workflow = (step, defaults = "") => `jobs:\n  one:\n    runs-on: x\n${defaults}    steps:\n${step}`;

test("the detector refuses a tee pipe in a step without pipefail", () => {
  assert.deepEqual(teeWithoutPipefail(workflow("      - run: make | tee log\n")), [5]);
  assert.deepEqual(teeWithoutPipefail(workflow("      - name: a\n        run: |\n          make 2>&1 |\n            tee log\n")), [6]);
  assert.deepEqual(teeWithoutPipefail(workflow("      - run: |\n          make | tee log\n          set -o pipefail\n")), [5]);
  assert.deepEqual(teeWithoutPipefail(workflow("      - shell: bash\n        run: a\n      - run: make |& sudo tee log\n")), [7]);
});

test("the detector accepts shell: bash, a default shell, set -o pipefail and a tee that is no pipe", () => {
  assert.deepEqual(teeWithoutPipefail(workflow("      - shell: bash\n        run: make | tee log\n")), []);
  assert.deepEqual(teeWithoutPipefail(workflow("      - run: make | tee log\n        shell: bash\n")), []);
  assert.deepEqual(teeWithoutPipefail(workflow("      - run: make | tee log\n", "    defaults:\n      run:\n        shell: bash\n")), []);
  assert.deepEqual(teeWithoutPipefail(workflow("      - run: |\n          set -euo pipefail\n          make | tee log\n")), []);
  assert.deepEqual(teeWithoutPipefail(workflow("      - run: |\n          # make | tee log\n          echo a || tee b\n")), []);
});

test("every workflow and action step that pipes into tee has pipefail", () => {
  const found = FILES.flatMap((file) => teeWithoutPipefail(readFileSync(file, "utf8")).map((line) => `${file}:${line}`));
  assert.deepEqual(found, [], "add `shell: bash` (or `set -o pipefail`) to these steps");
});

/** How GitHub runs a step's script: `shell: bash` adds pipefail, no `shell:` is `bash -e`. */
const BASH = { bash: ["--noprofile", "--norc", "-eo", "pipefail"], undefined: ["-e"] };

test("post-deploy: the job fails when the wait step's command fails, its output still in deploy.log", () => {
  const steps = runSteps(readFileSync(".github/workflows/post-deploy.yml", "utf8"));
  const wait = steps.find((s) => s.script.includes("post-deploy.mjs wait"));
  const dir = mkdtempSync(join(tmpdir(), "post-deploy-"));
  writeFileSync(join(dir, "node"), "#!/bin/sh\necho 'did not serve'\nexit 1\n");
  chmodSync(join(dir, "node"), 0o755);
  const result = spawnSync("bash", [...BASH[wait.shell], "-c", wait.script], { cwd: dir, env: { PATH: `${dir}:${process.env.PATH}` }, timeout: 20000 });
  const log = readFileSync(join(dir, "deploy.log"), "utf8");
  rmSync(dir, { recursive: true, force: true });
  assert.equal(result.status, 1);
  assert.match(log, /did not serve/);
});
