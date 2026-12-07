// WHY  The org runs each repository's test suite once, in the shared CI workflow (krizaka-internal#5427); a workflow of the repository that runs it again is a second pass the CI pays for.
// WHAT `ownTestRuns(text)`: the `run:` lines of one workflow file that start a unit-test suite, as { line, command }; a reusable workflow (workflow_call) is the shared pass itself and has none.
// HOW  Imported by scripts/conformance-checks.mjs (check type `workflow-runs-no-tests`). Tests: tests/conformance.test.mjs.
// OWNER krizaka/.github (lane platform).

const TEST_COMMANDS = [
  /(?:^|[\s;&|(])(?:npm|pnpm|yarn)\s+(?:run\s+)?test(?:\s|$)/,
  /(?:^|[\s;&|(])(?:python3?\s+-m\s+)?(?:pytest|unittest)(?:\s|$)/,
  /(?:^|[\s;&|(])node\s+(?:\S+\s+)*--test(?:\s|$)/,
  /(?:^|[\s;&|(])(?:\.\/)?mvnw?\s(?:\S+\s+)*(?:test|verify)(?:\s|$)/,
  /(?:^|[\s;&|(])cargo\s+(?:nextest\s+run|test)(?:\s|$)/,
  /(?:^|[\s;&|(])(?:\.\/)?gradlew?\s(?:\S+\s+)*test(?:\s|$)/,
  /(?:^|[\s;&|(])vitest(?:\s|$)/,
];

const isReusable = (text) => text.split(/^jobs:/m)[0].split("\n").some((l) => l.includes("workflow_call") && !l.trim().startsWith("#"));

/** The lines of every `run:` value: the inline command and the lines of a block scalar (`|`, `>`), comments left out. */
function runLines(text) {
  const lines = text.split("\n");
  const found = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*)(?:- )?run:[ \t]*(.*)$/.exec(lines[i]);
    if (!m) continue;
    const inline = m[2].trim();
    if (inline && !/^[|>][+-]?$/.test(inline)) {
      found.push({ line: i + 1, command: inline.replace(/\s+#.*$/, "") });
      continue;
    }
    const indent = m[1].length;
    for (let j = i + 1; j < lines.length && (lines[j].trim() === "" || lines[j].search(/\S/) > indent); j++) {
      if (lines[j].trim() && !lines[j].trim().startsWith("#")) found.push({ line: j + 1, command: lines[j].trim() });
    }
  }
  return found;
}

/** @returns {{ line: number, command: string }[]} */
export function ownTestRuns(text) {
  if (isReusable(text)) return [];
  return runLines(text).filter(({ command }) => TEST_COMMANDS.some((re) => re.test(command)));
}
