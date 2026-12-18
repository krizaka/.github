// No pull request, commit or comment carries a « Generated with » line (org rule). A workflow that writes one into a PR body
// reached a product repo's PR list (krizaka-internal#6485). This guard refuses the phrase in any workflow file and names the file.
//   node scripts/check-no-generated-with.mjs [workflow-dir]   (default .github/workflows)
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const PHRASE = "generated with";

/** True when the line says « generated with » as its own words (« regenerated with » is not it). */
function saysGeneratedWith(line) {
  const lower = line.toLowerCase();
  for (let at = lower.indexOf(PHRASE); at !== -1; at = lower.indexOf(PHRASE, at + 1)) {
    const before = at === 0 ? " " : lower[at - 1];
    if (!(before >= "a" && before <= "z")) return true;
  }
  return false;
}

/** files: [{ path, text }] -> one message per line that says « Generated with » (case-insensitive), naming file and line. */
export function generatedWithProblems(files) {
  const problems = [];
  for (const f of files) {
    f.text.split("\n").forEach((line, i) => {
      if (saysGeneratedWith(line)) problems.push(`${f.path}:${i + 1} writes a « Generated with » line: remove it`);
    });
  }
  return problems;
}

/** The workflow files (.yml, .yaml) directly under `dir`. */
export function readWorkflows(dir) {
  return readdirSync(dir)
    .filter((n) => n.endsWith(".yml") || n.endsWith(".yaml"))
    .map((n) => ({ path: join(dir, n), text: readFileSync(join(dir, n), "utf8") }));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const problems = generatedWithProblems(readWorkflows(process.argv[2] ?? ".github/workflows"));
  for (const p of problems) console.log(`::error::${p}`);
  console.log(problems.length ? `${problems.length} workflow line(s) carry a « Generated with » line` : "no workflow carries a « Generated with » line");
  process.exit(problems.length ? 1 : 0);
}
