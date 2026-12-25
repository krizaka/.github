#!/usr/bin/env node
// A fix in krizaka/.github reaches every consumer without hand edits: the consumers pin the reusable workflows and
// composite actions by commit (`krizaka/.github/<path>@<sha> # main`), and their own Dependabot pull request comes once a
// month. Once a day (and on a release) this script opens or updates AT MOST ONE pin pull request per repository per UTC
// day, across all sources, on one stable branch (pinPrDecision), that moves those pins to the new commit, only when
// something the repository runs from those pins has changed (pinMoveDecision; an open pin pull request that became useless is
// closed). Run by .github/workflows/propagate-pins.yml (token: the app's).
//
//   node scripts/propagate-pins.mjs <sha> [--repos a,b,c] [--dry-run] [--work <folder>]
//
// Default repositories: the active ones of the conformance registry (scripts/conformance.mjs --repo-list).
//
// `--source <repo>` moves the pins of another repository's reusable workflows instead (default `.github`), in the
// `<repo>-*` repositories of the org: `node scripts/propagate-pins.mjs <its main sha> --source <repo>`. No repository
// shares a workflow that way today. The pull request is opened by the app, one per repository.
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

const CHECKOUT_REF = /^(\s+ref:\s*["']?)[0-9a-f]{40}(["']?\s*(#.*)?)$/;

/** The indexes of the `ref:` lines (a full sha) of the checkout steps whose `repository:` is krizaka/<source>. */
function checkoutRefLines(lines, source) {
  const repository = new RegExp(`^\\s+repository:\\s*["']?krizaka/${source.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']?\\s*(#.*)?$`);
  return lines.flatMap((line, at) => {
    if (!repository.test(line)) return [];
    const { from, to, indent } = siblingRange(lines, at);
    const block = lines.slice(from, to + 1).map((sibling, i) => ({ sibling, at: from + i }));
    return block.filter(({ sibling }) => /^ */.exec(sibling)[0].length === indent && CHECKOUT_REF.test(sibling)).map((row) => row.at);
  });
}

/** Moves the `ref:` (a full sha) of each checkout step whose `repository:` is krizaka/<source> to `sha`; a checkout of another repository keeps its ref. */
export function moveCheckoutRefs(text, sha, source = ".github") {
  const lines = text.split("\n");
  for (const at of checkoutRefLines(lines, source)) lines[at] = lines[at].replace(CHECKOUT_REF, (_, head, tail) => `${head}${sha}${tail}`);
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

/** The folders of krizaka/.github a consumer runs from the pinned commit: workflows, actions, and what the actions read there. */
const RUN_BY_CONSUMERS = [".github/workflows/", "actions/", "scripts/", "docs/standards/", "orchestration/"];
const ANY_FILE = "**";
const COMPARE_FILE_CAP = 300;

/** Does a change to `path` reach a consumer? `checkedOut`: what the repository itself checks out at a pin (presentPins). */
export function consumerRuns(path, checkedOut = []) {
  if (checkedOut.some((p) => p === ANY_FILE || path === p || path.startsWith(`${p}/`))) return true;
  const prose = path.startsWith("docs/") && path.endsWith(".md");
  return !prose && RUN_BY_CONSUMERS.some((folder) => path.startsWith(folder));
}

const PLAIN_PATH = /^[\w./-]+$/;
const depth = (line) => line.length - line.trimStart().length;

/** A sparse-checkout row as the folder or file it names; null when it is not a plain path. */
function plainPath(row) {
  const path = row.trim().replace(/^\/|\/$/g, "");
  const exact = PLAIN_PATH.test(path) && !path.split("/").some((part) => part === "." || part === "..");
  return exact ? path : null;
}

/**
 * The paths of the `sparse-checkout` of the `with:` block at lines from..to. Only two forms are read, one plain path on the line
 * or a `|` list, both with cone mode off; anything else is ANY_FILE, so a misread never says « nothing changed ».
 */
function sparsePaths(lines, from, to) {
  const block = lines.slice(from, to + 1);
  const at = from + block.findIndex((line) => /^\s+sparse-checkout:/.test(line));
  const exact = block.some((line) => /^\s+sparse-checkout-cone-mode:\s*false\b/.test(line));
  if (at < from || !exact) return [ANY_FILE];
  const inline = lines[at].split("sparse-checkout:")[1].replace(/\s#.*/, "").trim();
  const after = lines.slice(at + 1);
  const end = after.findIndex((line) => line.trim() !== "" && depth(line) <= depth(lines[at]));
  const nested = after.slice(0, end < 0 ? after.length : end).filter((line) => line.trim() !== "");
  if (inline !== "|" && nested.length) return [ANY_FILE];
  const paths = (inline === "|" ? nested : [inline]).map(plainPath);
  return paths.length && !paths.includes(null) ? paths : [ANY_FILE];
}

/** The commits of krizaka/<source> a clone is pinned on, and the files it checks out at one of them: { pins, checkedOut }. */
export function presentPins(root, source = ".github") {
  const pins = new Set();
  const checkedOut = new Set();
  for (const file of pinFiles(root)) {
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(pinPattern(source))) pins.add(match[2]);
    const lines = text.split("\n");
    for (const at of checkoutRefLines(lines, source)) {
      pins.add(/[0-9a-f]{40}/.exec(lines[at])[0]);
      const { from, to } = siblingRange(lines, at);
      for (const path of sparsePaths(lines, from, to)) checkedOut.add(path);
    }
  }
  return { pins: [...pins], checkedOut: [...checkedOut] };
}

/** The files changed in krizaka/.github from `pin` to `sha`: { files }, or { error } when the list cannot be trusted whole. */
export function readComparison({ pin, sha, run = sh }) {
  const jq = "{status,count:(.files|length),files:[.files[]|.filename,.previous_filename//empty]}";
  try {
    const out = JSON.parse(run("gh", ["api", `repos/krizaka/.github/compare/${pin}...${sha}`, "--jq", jq]));
    if (!["ahead", "identical"].includes(out.status)) return { error: `the pin is ${out.status} of the new commit` };
    if (out.count >= COMPARE_FILE_CAP) return { error: "the list of files is cut" };
    return { files: out.files };
  } catch (error) {
    return { error: failure(error) };
  }
}

/**
 * Is a pin pull request worth its CI? Pure: `comparisons` is one { pin, files | error } per pinned commit, so the change since
 * the oldest one is always counted. Unreadable or no pin: open, so a fix is never lost. Returns { open, reason }.
 */
export function pinMoveDecision({ comparisons, checkedOut = [] }) {
  if (!comparisons.length) return { open: true, reason: "no pin found to compare" };
  const unread = comparisons.find((c) => c.error);
  if (unread) return { open: true, reason: `cannot compare from ${unread.pin.slice(0, 8)} (${unread.error})` };
  const changed = [...new Set(comparisons.flatMap((c) => c.files))];
  const run = changed.filter((path) => consumerRuns(path, checkedOut));
  if (run.length) return { open: true, reason: `${run.length} file(s) a consumer runs changed: ${run.slice(0, 3).join(", ")}` };
  const since = comparisons.map((c) => c.pin.slice(0, 8)).join(", ");
  return { open: false, reason: `nothing a consumer runs changed since ${since} (${changed.length} other file(s): ${changed.slice(0, 3).join(", ") || "none"})` };
}

/** pinMoveDecision for a move from `pins` to `sha`, the comparisons read through `run`. */
function judgeMove({ pins, checkedOut, sha, run }) {
  return pinMoveDecision({ comparisons: pins.map((pin) => ({ pin, ...readComparison({ pin, sha, run }) })), checkedOut });
}

/** The judged move of one clone. Only the pins of krizaka/.github are judged: another source's pins always move. */
function readPinMove({ dir, sha, source, run }) {
  if (source !== ".github") return { open: true, reason: `the pins of ${source} always move`, checkedOut: [] };
  const { pins, checkedOut } = presentPins(dir, source);
  return { ...judgeMove({ pins, checkedOut, sha, run }), checkedOut };
}

/** Why the standing pull request can stay as it is: the commit its title names runs the same as `sha`; null when it must move. */
function standingKept({ prs, number, sha, source, checkedOut, run }) {
  const pinned = /@([0-9a-f]{8})$/.exec(prs.find((pr) => pr.number === number)?.title ?? "")?.[1];
  if (source !== ".github" || !pinned) return null;
  const move = judgeMove({ pins: [pinned], checkedOut, sha, run });
  return move.open ? null : `#${number} already carries what a consumer runs: ${move.reason}`;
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

/** The open pull requests of a repository: `[{ number, url, head, sha, from, title }]`, `from` the repository of the head (a fork's name, or null). */
export function openPullRequests({ repo, run = sh }) {
  const jq = "[.[]|{number,url:.html_url,head:.head.ref,sha:.head.sha,from:.head.repo.full_name,title,created:.created_at}]";
  const pages = run("gh", ["api", `repos/krizaka/${repo}/pulls?state=open&per_page=100`, "--paginate", "--jq", jq]);
  return pages.split("\n").filter(Boolean).flatMap((page) => JSON.parse(page)); // one array per page, one line each
}

/** Deletes a head branch only while it still is at `pr.sha`, the commit that was judged; a branch that moved is kept, with a notice. Runs in a clone of the repository. */
function deleteJudgedBranch({ pr, run, log }) {
  try {
    run("git", ["push", `--force-with-lease=${pr.head}:${pr.sha}`, "origin", `:${pr.head}`]);
  } catch (error) {
    const [now] = run("git", ["ls-remote", "origin", `refs/heads/${pr.head}`]).split("\t");
    if (now === pr.sha) throw error;
    if (now) log(`::notice::${pr.head} is kept: a commit arrived after it was read, and #${pr.number} is now closed`);
  }
}

/** Closes a pull request with one line that says why; `deleteBranch` also deletes its head branch (deleteJudgedBranch). */
export function closePullRequest({ repo, pr, comment, deleteBranch = false, run = sh, log = console.log }) {
  run("gh", ["api", "-X", "POST", `repos/krizaka/${repo}/issues/${pr.number}/comments`, "-f", `body=${comment}`]);
  run("gh", ["api", "-X", "PATCH", `repos/krizaka/${repo}/pulls/${pr.number}`, "-f", "state=closed"]);
  if (deleteBranch) deleteJudgedBranch({ pr, run, log });
}

/** Any other open pin PR is superseded: the sha-named branches of the old runs, and a pin PR (same title family) on any other head. */
function olderPinPr(branch, title) {
  const family = title.replace(/@[0-9a-f]{8}$/, "@");
  return (pr) => pr.head.startsWith(`${branch}-`) || (pr.title ?? "").startsWith(family);
}

/**
 * Opens the standing PR of `branch`, or updates the open one of the same head in place (REST only), then closes the older ones
 * with « Superseded by #n »: those `older(pr)` names (by default the pin PRs of olderPinPr), with their branch when
 * `deleteBranch(pr)` says so (by default never). `open` is the list it works on; `run(cmd, args)` runs a command (injected by
 * the tests). Returns the PR url.
 */
export function publishPinPr({ repo, branch, title, body, run = sh, open = openPullRequests({ repo, run }), older = olderPinPr(branch, title), deleteBranch = () => false, log = console.log }) {
  const api = (...a) => run("gh", ["api", ...a]);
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
  for (const pr of open.filter((other) => other.number !== number && older(other))) {
    closePullRequest({ repo, pr, comment: `Superseded by #${number}`, deleteBranch: deleteBranch(pr), run, log });
  }
  return url;
}

/** A pull request of the pin family, whatever its source: a `deps/…workflow-pins` head or a « ci(deps): the … workflow pins move to … » title. */
export function isPinPr(pr) {
  return (pr.head.startsWith("deps/") && pr.head.endsWith("workflow-pins")) || /^ci\(deps\): the .+ workflow pins move to /.test(pr.title ?? "");
}

/** A pin pull request of one source: its branch, an older sha-named one, or its title. */
function isPinPrOf(pr, branch, label) {
  return pr.head === branch || pr.head.startsWith(`${branch}-`) || (pr.title ?? "").startsWith(`ci(deps): the ${label} move to `);
}

/** Closes the open pin pull requests of this source, each with one line that says why (`dry`: none). Returns their numbers. */
export function closeUselessPinPrs({ repo, prs, branch, label, reason, dry = false, run = sh }) {
  const useless = prs.filter((pr) => pr.state === "open" && isPinPrOf(pr, branch, label));
  for (const pr of dry ? [] : useless) closePullRequest({ repo, pr, comment: `Closed by propagate-pins: ${reason}.`, run });
  return useless.map((pr) => pr.number);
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
  const sameSource = (pr) => isPinPrOf(pr, branch, label);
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
  const list = (query) => JSON.parse(api(`repos/krizaka/${repo}/pulls?${query}`, "--jq", jq) || "[]");
  // The open ones are read apart too: an open pin PR older than the 30 most recent is still found.
  const byNumber = new Map([...list("state=all&per_page=30"), ...list("state=open&per_page=100")].map((r) => [r.number, r]));
  const rows = [...byNumber.values()];
  const prs = rows.map((r) => ({ ...r, state: r.merged ? "merged" : r.state })).filter(isPinPr);
  const headDates = {};
  for (const pr of prs.filter((p) => p.state === "open" && p.head === branch)) {
    headDates[pr.number] = api(`repos/krizaka/${repo}/commits/${pr.sha}`, "--jq", ".commit.committer.date").trim();
  }
  return { prs, headDates };
}

/** What the log adds about the pin pull requests closed. No closing keyword before a number: the log is pasted in pull requests. */
export function closedNote(numbers, dry) {
  if (!numbers.length) return "";
  const list = numbers.map((n) => "#" + n).join(", ");
  return ` — pin PR ${list} ${dry ? "would be closed" : "is now closed"}`;
}

/** One repository: judge the move, close what became useless, else move the pins and publish the pull request. */
export function propagateRepo({ repo, dir, sha, source, label, branch, today, dry, run = sh, log = console.log }) {
  const state = fetchPinState({ repo, branch, run });
  run("gh", ["repo", "clone", `krizaka/${repo}`, dir, "--", "--depth=1", "--quiet"]);
  const move = readPinMove({ dir, sha, source, run });
  if (!move.open) {
    const closed = closeUselessPinPrs({ repo, prs: state.prs, branch, label, reason: move.reason, dry, run });
    log(`${repo}: left alone — ${move.reason}${closedNote(closed, dry)}`);
    return;
  }
  const decision = pinPrDecision({ ...state, branch, label, today });
  log(`${repo}: ${decision.action} — ${decision.reason}; ${move.reason}`);
  if (decision.action === "skip") return;
  const kept = decision.action === "update" && standingKept({ prs: state.prs, number: decision.pr, sha, source, checkedOut: move.checkedOut, run });
  if (kept) {
    log(`${repo}: skip — ${kept}`);
    return;
  }
  const changed = movePins(dir, sha, source);
  if (!changed.length) {
    log(`${repo}: already on ${sha.slice(0, 8)}`);
    return;
  }
  if (dry) {
    log(`${repo}: would move ${changed.length} file(s)`);
    return;
  }
  const git = (...a) => run("git", ["-C", dir, ...a]);
  git("switch", "-C", branch);
  git("add", "-A");
  git("-c", "user.name=krizaka-agents[bot]", "-c", "user.email=345578919+krizaka-agents[bot]@users.noreply.github.com", "commit", "-q", "-m", `ci(deps): the ${label} move to krizaka/${source}@${sha.slice(0, 8)}`);
  run("git", pushArgs(dir, branch));
  const title = `ci(deps): the ${label} move to krizaka/${source}@${sha.slice(0, 8)}`;
  const body = `A change in krizaka/${source} reaches this repository (propagate-pins, rule « a rule reaches every repo »). Only the \`@<sha>\` pins of krizaka/${source} change; CI decides. At most one pin pull request per repository per day, updated in place on the same branch.\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)`;
  const url = publishPinPr({ repo, branch, title, body, run });
  log(`${repo}: ${url}`);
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
    try {
      propagateRepo({ repo, dir: join(work, repo), sha, source, label, branch, today, dry });
    } catch (error) {
      console.error(`${repo}: ${failure(error)}`);
      process.exitCode = 1;
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
