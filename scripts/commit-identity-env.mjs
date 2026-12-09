// WHY  A commit made in CI carries one of our identities whatever a tool passes to git (krizaka-internal#5903): git reads GIT_AUTHOR_* and GIT_COMMITTER_* before any `-c user.email=…` or config file, so the step imposes the bot by environment.
// WHAT `commitsWithoutIdentity(text)`: the steps of one workflow file that run `git commit` without the four identity variables, as { line }; `IDENTITY_ENV` the four names.
// HOW  Imported by scripts/conformance-checks.mjs (check type `workflow-commit-identity`). Tests: tests/conformance.test.mjs.
// OWNER krizaka/.github (lane platform).

export const IDENTITY_ENV = ["GIT_AUTHOR_NAME", "GIT_AUTHOR_EMAIL", "GIT_COMMITTER_NAME", "GIT_COMMITTER_EMAIL"];

const STEP_KEYS = ["name", "run", "uses", "id", "if", "env", "with", "shell", "working-directory"];
const isStepStart = (line) => STEP_KEYS.some((k) => line.trimStart().startsWith(`- ${k}:`));
const isComment = (line) => line.trimStart().startsWith("#");

/** The words of one simple command after `git`, minus the `-c k=v` and `-C dir` options, start with `commit`. */
function isGitCommit(words) {
  if (words[0] !== "git") return false;
  let i = 1;
  while (["-c", "-C"].includes(words[i])) i += 2;
  return words[i] === "commit";
}

const commandsOf = (line) => line.split(/[;&|(]/).map((part) => part.trim().split(/\s+/).filter(Boolean));

/** The 1-based line of the first `git commit` in a step's lines, or 0. */
function commitLine(lines, first) {
  const at = lines.findIndex((l) => !isComment(l) && commandsOf(l).some(isGitCommit));
  return at < 0 ? 0 : first + at;
}

/** Steps of a workflow text as { first, lines }: a step runs from its `- key:` line to the next one. */
function stepsOf(text) {
  const all = text.split("\n");
  const steps = [];
  for (const [i, line] of all.entries()) {
    if (isStepStart(line)) steps.push({ first: i + 1, lines: [] });
    steps.at(-1)?.lines.push(line);
  }
  return steps;
}

/** Every step that commits without setting the four identity variables (in its `env:` or exported before the commit). */
export function commitsWithoutIdentity(text) {
  const problems = [];
  for (const { first, lines } of stepsOf(text)) {
    const line = commitLine(lines, first);
    const body = lines.filter((l) => !isComment(l)).join("\n");
    if (line && !IDENTITY_ENV.every((name) => body.includes(name))) problems.push({ line });
  }
  return problems;
}
