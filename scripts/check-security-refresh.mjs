#!/usr/bin/env node
// A Dockerfile that upgrades packages declares `ARG SECURITY_REFRESH` above the upgrade line, so the build cache
// never keeps an old security upgrade (krizaka-internal#7351). Dependency-free; run by lint-workflows.yml.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const UPGRADE = /\b(?:apk\s+(?:[\w-]+\s+)*upgrade|apt(?:-get)?\s+(?:[\w-]+\s+)*upgrade|apt(?:-get)?\s+(?:[\w-]+\s+)*dist-upgrade)\b/;
const DECLARE = /^\s*ARG\s+SECURITY_REFRESH\b/;
const NEW_STAGE = /^\s*FROM\b/i;

/** The upgrade lines of a Dockerfile text with no `ARG SECURITY_REFRESH` above them in their stage: [{ line }]. */
export function upgradesWithoutRefresh(text) {
  const out = [];
  let declared = false;
  text.split("\n").forEach((l, i) => {
    if (NEW_STAGE.test(l)) declared = false;
    else if (DECLARE.test(l)) declared = true;
    else if (!l.trimStart().startsWith("#") && UPGRADE.test(l) && !declared) out.push({ line: i + 1 });
  });
  return out;
}

function dockerfiles(dir, found = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === ".git" || e.name === "fixtures") continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) dockerfiles(p, found);
    else if (/^Dockerfile(\..+)?$|\.Dockerfile$/.test(e.name)) found.push(p);
  }
  return found;
}

export function check(root) {
  return dockerfiles(root).flatMap((p) =>
    upgradesWithoutRefresh(readFileSync(p, "utf8")).map(({ line }) => `${p}:${line} package upgrade without \`ARG SECURITY_REFRESH\` above it`),
  );
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const problems = check(process.argv[2] ?? ".");
  for (const p of problems) console.error(`::error::${p}`);
  if (problems.length) process.exit(1);
  console.log("security refresh: every package upgrade is below its ARG SECURITY_REFRESH");
}
