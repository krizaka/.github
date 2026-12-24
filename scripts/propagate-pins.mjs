#!/usr/bin/env node
// A fix in krizaka/.github reaches every consumer without hand edits: the consumers pin the reusable workflows and
// composite actions by commit (`krizaka/.github/<path>@<sha> # main`), and Dependabot cannot move a pin that follows a
// branch. Once a day (and on a release) this script opens or updates AT MOST ONE pin pull request per repository per UTC
// day, across all sources, on one stable branch (pinPrDecision), that moves those pins to the new commit. Run by .github/workflows/propagate-pins.yml (token: the app's).
//
//   node scripts/propagate-pins.mjs <sha> [--repos a,b,c] [--dry-run] [--work <folder>]
//
// Default repositories: the active ones of the conformance registry (scripts/conformance.mjs --repo-list).
//
// `--source <repo>` moves the pins of another repository's reusable workflows instead (default `.github`). The one
// that exists today is `sovkora`: every sovkora-* repository calls krizaka/sovkora/.github/workflows/component.yml@<sha>,
// and a change to it reaches them with `node scripts/propagate-pins.mjs <sovkora main sha> --source sovkora`
// (default repositories: the active sovkora-* ones of the org). The pull request is opened by the app, one per repository.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { askedBy } from "./caller-permissions.mjs";

/** The pins of one source repository's workflows and actions: `krizaka/<source>/<path>@<sha>`. */
export function pinPattern(source = ".github") {
  const escaped = source.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(krizaka/${escaped}/[A-Za-z0-9_./-]+@)([0-9a-f]{40})`, "g");
}
const sh = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...opts }).trim();

/** `git push` of a clone: the app's token reaches git through `gh` (the clone keeps a plain https remote, and a runner has no credential helper). */
export function pushArgs(dir, branch) {
  return ["-C", dir, "-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential", "push", "-q", "-f", "origin", branch];
}

/** The reason a command failed: its first line and the first line of what it printed on stderr (execFileSync hides it from `message`). */
export function failure(error) {
  const first = (text) => String(text ?? "").trim().split("\n")[0];
  const stderr = first(error?.stderr);
  return [first(error instanceof Error ? error.message : error), stderr].filter(Boolean).join(" — ");
}

/** The files of a clone that can hold a pin: workflows and local composite actions. */
export function pinFiles(root) {
  const out = [];
  const walk = (dir) => {
    if (!existsSync(dir)) return;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.ya?ml$/.test(e.name)) out.push(p);
    }
  };
  walk(join(root, ".github"));
  walk(join(root, "actions"));
  return out;
}

const LEVEL = { none: 0, read: 1, write: 2 };
const CALL = /^ {4}uses:\s*krizaka\/\.github\/\.github\/workflows\/([\w.-]+\.ya?ml)@/;
const ROW = /^ {6}([\w-]+):\s*(none|read|write)\b/;

/** The `permissions:` rows starting at line `from`: { rows: { scope: level }, end } (`end` the first line that is not a row). */
function rowsAfter(lines, from) {
  const rows = {};
  let end = from;
  let row = ROW.exec(lines[end] ?? "");
  while (row) {
    rows[row[1]] = row[2];
    end += 1;
    row = ROW.exec(lines[end] ?? "");
  }
  return { rows, end };
}

/** The caller jobs of a workflow's lines: [{ file, rows: { scope: level }, end }], `end` the line after the job's own `permissions:` rows. */
function callerBlocks(lines) {
  const out = [];
  let job = null;
  for (let i = 0; i < lines.length; i++) {
    if (/^ {2}[\w-]+:\s*(#.*)?$/.test(lines[i])) job = { file: null, rows: null, end: -1 };
    if (!job) continue;
    const call = CALL.exec(lines[i]);
    if (call) job.file = call[1];
    if (/^ {4}permissions:\s*(#.*)?$/.test(lines[i])) Object.assign(job, rowsAfter(lines, i + 1));
    if (job.file && job.rows && !out.includes(job)) out.push(job);
  }
  return out;
}

/**
 * Adds to a caller job's own `permissions:` block each scope the org reusable workflow it calls asks for and the job does not grant:
 * a pin that moves to a callee asking more (node-ci's `actions: read`, krizaka-internal#4840) would otherwise be a startup_failure.
 * `readCallee(file)` gives the callee's text at the new pin (null: unknown, left alone). A job with no block of its own is left to the
 * conformance check caller-permissions.
 */
export function grantAskedScopes(text, readCallee) {
  const lines = text.split("\n");
  for (const job of callerBlocks(lines).reverse()) {
    const callee = readCallee(job.file);
    if (!callee) continue;
    const missing = Object.entries(askedBy(callee)).filter(([scope, level]) => (LEVEL[job.rows[scope]] ?? 0) < LEVEL[level]);
    const rows = missing.filter(([scope]) => !Object.hasOwn(job.rows, scope)).map(([scope, level]) => `      ${scope}: ${level}  # asked by ${job.file} (propagate-pins)`);
    lines.splice(job.end, 0, ...rows);
  }
  return lines.join("\n");
}

/** The callee of the org's own workflows, read from this checkout (propagate-pins.yml checks out the commit it propagates). */
const localCallee = (file) => {
  const path = new URL(`../.github/workflows/${file}`, import.meta.url);
  return existsSync(path) ? readFileSync(path, "utf8") : null;
};

/** The lines of the `with:` block around line `at`: its siblings of the same indent, up and down. */
function siblingRange(lines, at) {
  const indent = /^ */.exec(lines[at])[0].length;
  const sameBlock = (i) => lines[i].trim() !== "" && /^ */.exec(lines[i])[0].length >= indent && !/^\s*- /.test(lines[i]);
  let from = at;
  let to = at;
  while (from > 0 && sameBlock(from - 1)) from -= 1;
  while (to < lines.length - 1 && sameBlock(to + 1)) to += 1;
  return { from, to, indent };
}

/** Moves the `ref:` (a full sha) of each checkout step whose `repository:` is krizaka/<source> to `sha`; a checkout of another repository keeps its ref. */
export function moveCheckoutRefs(text, sha, source = ".github") {
  const lines = text.split("\n");
  const repository = new RegExp(`^\\s+repository:\\s*["']?krizaka/${source.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']?\\s*(#.*)?$`);
  const ref = /^(\s+ref:\s*["']?)[0-9a-f]{40}(["']?\s*(#.*)?)$/;
  lines.forEach((line, at) => {
    if (!repository.test(line)) return;
    const { from, to, indent } = siblingRange(lines, at);
    for (let i = from; i <= to; i++) {
      if (/^ */.exec(lines[i])[0].length === indent) lines[i] = lines[i].replace(ref, (_, head, tail) => `${head}${sha}${tail}`);
    }
  });
  return lines.join("\n");
}

/** Moves every pin of krizaka/.github to `sha`, granting what the moved callees ask (grantAskedScopes); returns the files changed. */
export function movePins(root, sha, source = ".github", readCallee = localCallee) {
  const pin = pinPattern(source);
  const changed = [];
  for (const file of pinFiles(root)) {
    const before = readFileSync(file, "utf8");
    const moved = moveCheckoutRefs(before.replace(pin, (_, head) => `${head}${sha}`), sha, source);
    const after = source === ".github" && moved !== before ? grantAskedScopes(moved, readCallee) : moved;
    if (after !== before) {
      writeFileSync(file, after);
      changed.push(file);
    }
  }
  return changed;
}

/** Where the pins live: the conformance registry for the org's own workflows, the `<source>-*` repositories otherwise. */
export function defaultRepos(source) {
  if (source === ".github") return sh("node", ["scripts/conformance.mjs", "--repo-list"]);
  const rows = sh("gh", ["repo", "list", "krizaka", "-L", "200", "--json", "name,isArchived", "-q", ".[]|select(.isArchived|not)|.name"]);
  return rows.split("\n").filter((n) => n.startsWith(`${source}-`)).join(",");
}

/** One stable branch per source: the pin PR of a repository is updated in place, not duplicated at every merge. */
export function pinBranch(label) {
  return `deps/${label.replace(/ /g, "-")}`;
}

/**
 * Opens the pin PR of `repo`, or updates the open one of the same head in place (REST only), then closes the PRs of the
 * older `deps/<label>-<sha8>` branches with « Superseded by #n ». `run(cmd, args)` runs a command (injected by the tests).
 * Returns the PR url.
 */
export function publishPinPr({ repo, branch, title, body, run = sh }) {
  const api = (...a) => run("gh", ["api", ...a]);
  const open = JSON.parse(api(`repos/krizaka/${repo}/pulls?state=open&per_page=100`, "--jq", "[.[]|{number,url:.html_url,head:.head.ref,title}]") || "[]");
  const same = open.find((pr) => pr.head === branch);
  let url;
  let number;
  if (same) {
    api("-X", "PATCH", `repos/krizaka/${repo}/pulls/${same.number}`, "-f", `title=${title}`, "-f", `body=${body}`);
    ({ url, number } = same);
  } else {
    url = run("gh", ["pr", "create", "-R", `krizaka/${repo}`, "--head", branch, "--title", title, "--body", body]);
    number = Number(url.split("/").pop());
  }
  // Any other open pin PR is superseded: the sha-named branches of the old runs, and a pin PR (same title family) on any other head.
  const family = title.replace(/@[0-9a-f]{8}$/, "@");
  const older = open.filter((pr) => pr.number !== number && (pr.head.startsWith(`${branch}-`) || (pr.title ?? "").startsWith(family)));
  for (const old of older) {
    api("-X", "POST", `repos/krizaka/${repo}/issues/${old.number}/comments`, "-f", `body=Superseded by #${number}`);
    api("-X", "PATCH", `repos/krizaka/${repo}/pulls/${old.number}`, "-f", "state=closed");
  }
  return url;
}

/** A pull request of the pin family, whatever its source: a `deps/…workflow-pins` head or a « ci(deps): the … workflow pins move to … » title. */
export function isPinPr(pr) {
  return (pr.head.startsWith("deps/") && pr.head.endsWith("workflow-pins")) || /^ci\(deps\): the .+ workflow pins move to /.test(pr.title ?? "");
}

const day = (iso) => String(iso ?? "").slice(0, 10);

/**
 * At most one pin PR per repository per UTC day, across all sources (founder, 2026-11-05: robots were 60 % of the merges,
 * 173 pin PRs closed unmerged in 14 days). Pure: `prs` are the repository's recent PRs ({ number, head, title, state:
 * open|closed|merged, createdAt }), `headDates` the head commit date of the open ones by number, `today` YYYY-MM-DD (UTC).
 * Returns { action: "create" | "update" | "skip", reason, pr? }.
 */
export function pinPrDecision({ prs, branch, label, today, headDates = {} }) {
  const pins = prs.filter(isPinPr);
  const family = `ci(deps): the ${label} move to `;
  const sameSource = (pr) => pr.head === branch || pr.head.startsWith(`${branch}-`) || (pr.title ?? "").startsWith(family);
  const otherOpen = pins.find((pr) => pr.state === "open" && !sameSource(pr));
  if (otherOpen) return { action: "skip", reason: `another pin PR is open (#${otherOpen.number}, ${otherOpen.head}): one pin PR per repository at a time` };
  const standing = pins.find((pr) => pr.state === "open" && pr.head === branch);
  if (standing && day(headDates[standing.number]) === today) {
    return { action: "skip", reason: `#${standing.number} already moved today`, pr: standing.number };
  }
  const outToday = pins.find((pr) => pr !== standing && day(pr.createdAt) === today);
  if (outToday) return { action: "skip", reason: `pin PR #${outToday.number} already went out today (${outToday.state}): next one tomorrow` };
  if (standing) return { action: "update", reason: `#${standing.number} is from an earlier day: updated in place`, pr: standing.number };
  return { action: "create", reason: "no pin PR today" };
}

/** The repository's recent pin PRs and the head commit date of the open one on `branch` (thin gh wrapper; `run` injected by the tests). */
export function fetchPinState({ repo, branch, run = sh }) {
  const api = (...a) => run("gh", ["api", ...a]);
  const jq = "[.[]|{number,head:.head.ref,sha:.head.sha,state,merged:(.merged_at!=null),title,createdAt:.created_at}]";
  const rows = JSON.parse(api(`repos/krizaka/${repo}/pulls?state=all&per_page=30`, "--jq", jq) || "[]");
  const prs = rows.map((r) => ({ ...r, state: r.merged ? "merged" : r.state })).filter(isPinPr);
  const headDates = {};
  for (const pr of prs.filter((p) => p.state === "open" && p.head === branch)) {
    headDates[pr.number] = api(`repos/krizaka/${repo}/commits/${pr.sha}`, "--jq", ".commit.committer.date").trim();
  }
  return { prs, headDates };
}

function main(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { source: { type: "string", default: ".github" }, repos: { type: "string" }, work: { type: "string" }, "dry-run": { type: "boolean", default: false } },
  });
  const sha = positionals[0];
  if (!/^[0-9a-f]{40}$/.test(sha ?? "")) throw new Error("usage: propagate-pins.mjs <40-hex sha> [--source .github] [--repos a,b] [--work <folder>] [--dry-run]");
  const dry = values["dry-run"];
  const source = values.source;
  // The pins move on every merge to main: they never wait for .github to be at 0 open pull requests (the « .github
  // first » rule was retired by the CTO rules review of 2026-11-05; .github goes first only when it blocks a product PR).
  const repos = (values.repos ?? defaultRepos(source)).split(",").filter((r) => r && r !== source);
  const work = values.work ?? mkdtempSync(join(tmpdir(), "pins-"));
  const label = source === ".github" ? "org workflow pins" : `${source} workflow pins`;
  const branch = pinBranch(label);
  const today = new Date().toISOString().slice(0, 10); // the UTC day: at most one pin PR per repository per day
  for (const repo of repos) {
    const dir = join(work, repo);
    try {
      const decision = pinPrDecision({ ...fetchPinState({ repo, branch }), branch, label, today });
      console.log(`${repo}: ${decision.action} — ${decision.reason}`);
      if (decision.action === "skip") continue;
      sh("gh", ["repo", "clone", `krizaka/${repo}`, dir, "--", "--depth=1", "--quiet"]);
      const changed = movePins(dir, sha, source);
      if (!changed.length) {
        console.log(`${repo}: already on ${sha.slice(0, 8)}`);
        continue;
      }
      if (dry) {
        console.log(`${repo}: would move ${changed.length} file(s)`);
        continue;
      }
      const git = (...a) => sh("git", ["-C", dir, ...a]);
      git("switch", "-C", branch);
      git("add", "-A");
      git("-c", "user.name=krizaka-agents[bot]", "-c", "user.email=345578919+krizaka-agents[bot]@users.noreply.github.com", "commit", "-q", "-m", `ci(deps): the ${label} move to krizaka/${source}@${sha.slice(0, 8)}`);
      sh("git", pushArgs(dir, branch));
      const title = `ci(deps): the ${label} move to krizaka/${source}@${sha.slice(0, 8)}`;
      const body = `A change in krizaka/${source} reaches this repository (propagate-pins, rule « a rule reaches every repo »). Only the \`@<sha>\` pins of krizaka/${source} change; CI decides. At most one pin pull request per repository per day, updated in place on the same branch.\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)`;
      const url = publishPinPr({ repo, branch, title, body });
      console.log(`${repo}: ${url}`);
    } catch (error) {
      console.error(`${repo}: ${failure(error)}`);
      process.exitCode = 1;
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
