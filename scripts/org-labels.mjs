// WHY  Every repository of the org carries the same labels (LABELS.md), so a Dependabot PR is labelled like an agent PR (krizaka-internal#7078).
// WHAT `catalogueOf` (the table of LABELS.md), `labelsFor`, `missingLabels`, `planSync`, `syncOrg` (create what lacks), `dependabotLabelProblems`.
// HOW  `node scripts/org-labels.mjs sync [--dry]` (GH_TOKEN, run by .github/workflows/label-sync.yml). Pure functions; the API is passed in.
// OWNER krizaka/.github (lane platform). Tests: tests/org-labels.test.mjs.

import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const ORG = "krizaka";
const HEADING = "## Label catalogue";
const REPO_PLACEHOLDER = "<repo>";
const DEPENDABOT_FIXED = ["area:deps", "type:chore"];

const cells = (line) => line.split("|").slice(1, -1).map((c) => c.trim());
const unquote = (s) => s.replaceAll("`", "");

/** The rows of the table under « Label catalogue » in LABELS.md: [{ name, color, description }]. */
export function catalogueOf(markdown) {
  const out = [];
  let inside = false;
  for (const line of markdown.split("\n")) {
    if (line.startsWith("## ")) inside = line.trim() === HEADING;
    if (!inside || !line.startsWith("| `")) continue;
    const [name, color, description] = cells(line);
    out.push({ name: unquote(name), color: color.toLowerCase(), description });
  }
  return out;
}

/** The labels one repository must hold: the `repo:<repo>` row is expanded for it. */
export const labelsFor = (catalogue, repo) => catalogue.map((l) => ({ ...l, name: l.name.replaceAll(REPO_PLACEHOLDER, repo) }));

const key = (name) => name.toLowerCase();

/** The wanted label names a repository lacks (GitHub compares names without case). */
export function missingLabels(wanted, existingNames) {
  const have = new Set(existingNames.map(key));
  return wanted.filter((l) => !have.has(key(l.name))).map((l) => l.name);
}

/** What to write: labels to create, labels whose colour or description drifted from the file. */
export function planSync(wanted, existing) {
  const byName = new Map(existing.map((l) => [key(l.name), l]));
  const create = wanted.filter((l) => !byName.has(key(l.name)));
  const update = wanted.filter((l) => {
    const have = byName.get(key(l.name));
    return have && (have.color?.toLowerCase() !== l.color || (have.description ?? "") !== l.description);
  });
  return { create, update };
}

/** Sync every repository: one failing repository is named and does not stop the others. Returns { repo: { created, updated } | { error } }. */
export async function syncOrg({ repos, catalogue, list, create, update, dry = false }) {
  const out = {};
  for (const repo of repos) {
    try {
      const plan = planSync(labelsFor(catalogue, repo), await list(repo));
      if (!dry) {
        for (const l of plan.create) await create(repo, l);
        for (const l of plan.update) await update(repo, l);
      }
      out[repo] = { created: plan.create.length, updated: plan.update.length };
    } catch (error) {
      out[repo] = { error: error.message };
    }
  }
  return out;
}

const ENTRY_START = "  - package-ecosystem:";

function entriesOf(text) {
  const entries = [];
  for (const line of text.split("\n")) {
    if (line.startsWith(ENTRY_START)) entries.push({ ecosystem: line.slice(ENTRY_START.length).trim(), lines: [] });
    else entries.at(-1)?.lines.push(line);
  }
  return entries;
}

const stripQuotes = (s) => s.trim().replace(/^["']|["']$/g, "");

function labelsOfEntry(lines) {
  const at = lines.findIndex((l) => l.trimStart().startsWith("labels:"));
  if (at < 0) return [];
  const inline = lines[at].slice(lines[at].indexOf(":") + 1).trim();
  if (inline.startsWith("[")) return inline.replace(/^\[|\]$/g, "").split(",").map(stripQuotes).filter(Boolean);
  const block = [];
  for (const l of lines.slice(at + 1)) {
    if (!l.trimStart().startsWith("- ")) break;
    block.push(stripQuotes(l.trimStart().slice(2)));
  }
  return block;
}

/** What each `updates` entry of a dependabot.yml lacks of area:deps, type:chore, repo:<repo> and lane:<lane>. */
export function dependabotLabelProblems(text, { repo, lane = null }) {
  const wanted = [...DEPENDABOT_FIXED, `repo:${repo}`];
  return entriesOf(text).flatMap(({ ecosystem, lines }, i) => {
    const have = new Set(labelsOfEntry(lines).map(key));
    const missing = wanted.filter((n) => !have.has(key(n)));
    const laneOk = lane ? have.has(`lane:${lane}`) : [...have].some((n) => n.startsWith("lane:"));
    if (!laneOk) missing.push(`lane:${lane ?? "<lane>"}`);
    return missing.map((n) => `entry ${i + 1} (${ecosystem}): no ${n}`);
  });
}

/** The catalogue of this repository's LABELS.md (the matrix runs here, so the file is read once from disk). */
export const ownCatalogue = () => catalogueOf(readFileSync(new URL("../LABELS.md", import.meta.url), "utf8"));

async function github(path, { method = "GET", body } = {}) {
  const token = process.env.LABEL_SYNC_TOKEN || process.env.GH_TOKEN;
  const res = await fetch(`https://api.github.com${path}`, {
    method,
    headers: { accept: "application/vnd.github+json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status}`);
  return res.status === 204 ? null : res.json();
}

async function main(argv) {
  const dry = argv.includes("--dry");
  const registry = JSON.parse(readFileSync(new URL("../repos.json", import.meta.url), "utf8"));
  const repos = registry.repositories.filter((r) => !r.archived).map((r) => r.name);
  const base = (repo) => `/repos/${ORG}/${repo}/labels`;
  const out = await syncOrg({
    repos,
    dry,
    catalogue: ownCatalogue(),
    list: (repo) => github(`${base(repo)}?per_page=100`),
    create: (repo, l) => github(base(repo), { method: "POST", body: l }),
    update: (repo, l) => github(`${base(repo)}/${encodeURIComponent(l.name)}`, { method: "PATCH", body: { color: l.color, description: l.description } }),
  });
  for (const [repo, r] of Object.entries(out)) {
    const result = r.error ? `not synced (${r.error})` : `${r.created} created, ${r.updated} updated`;
    console.log(`${repo}: ${result}`);
  }
  if (Object.values(out).some((r) => r.error)) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
