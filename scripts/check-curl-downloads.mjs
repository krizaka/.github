#!/usr/bin/env node
// A download never reddens a job on a short outage (krizaka-internal#7306): every `curl` of an action, a workflow or a
// workflow template carries `--retry` and a `--connect-timeout`. Dependency-free; prints each offending file and line.
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";

/** The curl commands of a file's text lacking a retry or a connect timeout: [{ line, missing }]. */
export function curlProblems(text) {
  const lines = text.split("\n");
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/(^|[\s;&|(`"'])curl\s/.test(lines[i]) || lines[i].trimStart().startsWith("#")) continue;
    let command = lines[i];
    let j = i;
    while (command.trimEnd().endsWith("\\") && j + 1 < lines.length) command += ` ${lines[++j]}`;
    const missing = [/--retry\b/.test(command) ? null : "--retry", /--connect-timeout\b/.test(command) ? null : "--connect-timeout"].filter(Boolean);
    if (missing.length) out.push({ line: i + 1, missing });
  }
  return out;
}

function filesUnder(dir, test, found = []) {
  if (!existsSync(dir)) return found;
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (e === "node_modules" || e === "fixtures") continue;
    if (statSync(p).isDirectory()) filesUnder(p, test, found);
    else if (test(e)) found.push(p);
  }
  return found;
}

export function check(root) {
  const files = [
    ...filesUnder(join(root, ".github/workflows"), (n) => /\.ya?ml$/.test(n)),
    ...filesUnder(join(root, "workflow-templates"), (n) => /\.ya?ml$/.test(n)),
    ...filesUnder(join(root, "actions"), (n) => /\.(ya?ml|sh)$/.test(n)),
  ];
  return files.flatMap((f) =>
    curlProblems(readFileSync(f, "utf8")).map((p) => `${f.slice(root.length + 1)}:${p.line} curl without ${p.missing.join(" and ")}`),
  );
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const problems = check(process.argv[2] ?? ".");
  for (const p of problems) console.error(p);
  if (problems.length) process.exit(1);
  console.log("curl downloads: every curl retries and has a connect timeout");
}
