// WHY  The org runs each repository's test suite once, in the shared CI workflow (krizaka-internal#5427); a workflow of the repository that runs it again is a second pass the CI pays for.
// WHAT `ownTestRuns(text)`: the `run:` lines of one workflow file that start a unit-test suite, as { line, command }; a reusable workflow (workflow_call) is the shared pass itself and has none.
//      `runLines(text)`: the lines of every `run:` value, whatever they start; `commandsOf(line)`: its simple commands, as words.
// HOW  Imported by scripts/conformance-checks.mjs (check type `workflow-runs-no-tests`) and tests/every-test-runs.test.mjs. Tests: tests/conformance.test.mjs.
// OWNER krizaka/.github (lane platform).

const PACKAGE_MANAGERS = ["npm", "pnpm", "yarn"];
const RUNNERS = ["pytest", "unittest", "vitest"];
const BUILD_TOOLS = { mvn: ["test", "verify"], mvnw: ["test", "verify"], gradle: ["test"], gradlew: ["test"] };
const baseName = (word) => word.split("/").pop();

/** Does one simple command (its words) start a unit-test suite? */
function isTestCommand(words) {
  const [tool, ...rest] = words.map((w, i) => (i === 0 ? baseName(w) : w));
  if (PACKAGE_MANAGERS.includes(tool)) return rest[0] === "test" || (rest[0] === "run" && rest[1] === "test");
  if (RUNNERS.includes(tool)) return true;
  if (tool === "python" || tool === "python3") return rest[0] === "-m" && RUNNERS.includes(rest[1]);
  if (tool === "node") return rest.includes("--test");
  if (tool === "cargo") return rest[0] === "test" || (rest[0] === "nextest" && rest[1] === "run");
  return (BUILD_TOOLS[tool] ?? []).some((goal) => rest.includes(goal));
}

/** A command line as its simple commands, split on `;`, `&&`, `||`, `|` and `(`, each as words. */
export const commandsOf = (line) => line.split(/[;&|(]/).map((part) => part.trim().split(/\s+/).filter(Boolean)).filter((w) => w.length > 0);

const isReusable = (text) => text.split(/^jobs:/m)[0].split("\n").some((l) => l.includes("workflow_call") && !l.trim().startsWith("#"));

/** `run:` key of a step line as { indent, value }, or null: string methods only, no backtracking. */
function runKey(line) {
  const body = line.trimStart();
  const key = ["- run:", "run:"].find((k) => body.startsWith(k));
  if (!key) return null;
  return { indent: line.length - body.length, value: body.slice(key.length).trim() };
}
const withoutComment = (text) => {
  const at = text.indexOf(" #");
  return (at < 0 ? text : text.slice(0, at)).trim();
};

/** The lines of every `run:` value: the inline command and the lines of a block scalar (`|`, `>`), comments left out. */
export function runLines(text) {
  const lines = text.split("\n");
  const found = [];
  for (let i = 0; i < lines.length; i++) {
    const key = runKey(lines[i]);
    if (!key) continue;
    const inline = withoutComment(key.value);
    if (inline && !["|", ">", "|-", ">-", "|+", ">+"].includes(inline)) {
      found.push({ line: i + 1, command: inline });
      continue;
    }
    for (let j = i + 1; j < lines.length && (lines[j].trim() === "" || lines[j].length - lines[j].trimStart().length > key.indent); j++) {
      if (lines[j].trim() && !lines[j].trim().startsWith("#")) found.push({ line: j + 1, command: lines[j].trim() });
    }
  }
  return found;
}

/** @returns {{ line: number, command: string }[]} */
export function ownTestRuns(text) {
  if (isReusable(text)) return [];
  return runLines(text).filter(({ command }) => commandsOf(command).some(isTestCommand));
}
