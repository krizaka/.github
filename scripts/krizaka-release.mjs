#!/usr/bin/env node
// A @krizaka release reaches its consumers in minutes (krizaka/.github#388): the publisher sends a repository_dispatch
// `krizaka-release` to the repositories that depend on what it published, and each of them runs bump-krizaka.yml.
//
//   node scripts/krizaka-release.mjs consumers '<packages json>'        the repositories to tell (release-consumers.json)
//   node scripts/krizaka-release.mjs dispatch  '<packages json>' [--dry-run]   send the event (needs GH_TOKEN)
//   node scripts/krizaka-release.mjs bump '<packages json>' [--scope=wave|breaking] [--with-latest] [--dry-run] [--no-wait]   edit the package.json files of this checkout
//   node scripts/krizaka-release.mjs lock                                regenerate every lockfile of the manifests `bump` changed
//   node scripts/krizaka-release.mjs postbump                            run the repo's root `krizaka:postbump` script, when it has one (krizaka-internal#3721)
//   node scripts/krizaka-release.mjs publish [--scope=wave|breaking]     push the leg's standing branch, open or update its one pull request, close the older ones
//   node scripts/krizaka-release.mjs close [--scope=wave|breaking]       close the leg's pull requests: main already has every version
//
// `<packages json>` is `{ "@krizaka/ui": "3.74.0" }` or the `publishedPackages` of changesets (`[{ name, version }]`).
// `--scope=wave` moves patches and minors; `--scope=breaking` moves a major or a 0.x minor, for its own pull request (krizaka-internal#3396).
// `--with-latest` moves what is late, whatever the payload names (krizaka-internal#7905): what krizaka-late.mjs finds behind in the lockfiles
// goes, in its folder, to the last version of the major in use in the wave, and to the highest of the payload and npm's latest in the breaking leg when
// that is another major (krizaka-internal#8421); the output `complete` says whether npm gave every version. Without it, only the payload moves. The packages of one repository are a family (krizaka-internal#8362): npm's manifest names it, the title says it once with its
// version, and none of it moves, in either leg, when npm does not give the versions of one of them. What moves, package by package, is in the body of
// the commit, where the robot reads it back.
// `publish` and `close` read the workflow's environment: GITHUB_REPOSITORY, BASE, COMPLETE, and for `publish` TITLE and DETAILS.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { compareVersions, isBreaking, rowsOf } from "./conformance-versions.mjs";
import { detectPackageManager } from "./detect-package-manager.mjs";
import { behindLatest, checkout, dependenciesIn, MOVABLE_RANGE, namesOf, NPM, readAll } from "./krizaka-late.mjs";
import { closePullRequest, openPullRequests, publishPinPr } from "./propagate-pins.mjs";

const DEP_FIELDS = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];
/** The manifests `bump` changed, handed to `lock` (the runner's temp folder, never the checkout). */
const CHANGED_FILE = join(process.env.RUNNER_TEMP ?? tmpdir(), "krizaka-bump-changed.json");
export const CONSUMERS_FILE = new URL("../orchestration/release-consumers.json", import.meta.url);

/** `{ name: version }` from either shape a publisher gives. */
export function normalisePackages(input) {
  const entries = Array.isArray(input) ? input.map((p) => [p.name, p.version]) : Object.entries(input ?? {});
  return Object.fromEntries(entries.filter(([name, version]) => name.startsWith("@krizaka/") && /^\d+\.\d+\.\d+$/.test(version)));
}

/** Code-unit order (Sonar S2871). */
const byName = (a, b) => Number(a > b) - Number(a < b);
const GIT = "/usr/bin/git"; // absolute (Sonar S4036); the runners' gh is at /usr/bin too
const GH = "/usr/bin/gh";

/** The repositories that depend on at least one published package. `consumers` is `{ repo: [package names] }`. */
export function consumersOf(consumers, packages) {
  const names = new Set(Object.keys(packages));
  return Object.entries(consumers)
    .filter(([, deps]) => deps.some((name) => names.has(name)))
    .map(([repo]) => repo)
    .sort(byName);
}

/** `[major, minor, patch]` of a plain version, or null. */
function parts(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

/** What a bump is: `major`, `minor` or `patch` (the digit that moved). */
export function levelOf(from, to) {
  const [a, b] = [parts(from), parts(to)];
  if (b[0] !== a[0]) return "major";
  return b[1] !== a[1] ? "minor" : "patch";
}

/**
 * The bump of one range. Only plain `^x.y.z`, `~x.y.z` and `x.y.z` ranges are touched, in the style they already have.
 * @returns {{ range: string, level: string, breaking: boolean } | { skip: string }}
 */
export function bumpRange(range, version) {
  const match = MOVABLE_RANGE.exec(range);
  if (!match) return { skip: `range ${range} is not plain` };
  const current = `${match[2]}.${match[3]}.${match[4]}`;
  if (compareVersions(version, current) <= 0) return { skip: "already at or above" };
  return { range: `${match[1]}${version}`, level: levelOf(current, version), breaking: isBreaking(current, version) };
}

/** The names of the packages a set of manifests declares: their own dependencies are `workspace:`, never bumped here. */
export function workspaceNames(manifests) {
  return new Set(manifests.map((m) => m.name).filter(Boolean));
}

/** The bumps of one manifest: `[{ name, field, from, to, level, breaking }]`; `scope` keeps only the `wave` (not breaking) or the `breaking` ones. */
export function planManifest(manifest, packages, own = new Set(), scope = "all") {
  const plan = [];
  for (const field of DEP_FIELDS) {
    for (const [name, range] of Object.entries(manifest[field] ?? {})) {
      if (!(name in packages) || own.has(name) || field === "peerDependencies") continue;
      const bump = bumpRange(range, packages[name]);
      if ("skip" in bump || (scope === "wave" && bump.breaking) || (scope === "breaking" && !bump.breaking)) continue;
      plan.push({ name, field, from: range, to: bump.range, level: bump.level, breaking: bump.breaking });
    }
  }
  return plan;
}

/** Where a manifest is edited in place, keeping its indentation and its final newline. */
export function applyPlan(text, plan) {
  const manifest = JSON.parse(text);
  for (const { name, field, to } of plan) manifest[field][name] = to;
  const second = text.split("\n")[1] ?? "";
  const indent = second.slice(0, second.length - second.trimStart().length) || "  ";
  const newline = text.endsWith("\n") ? "\n" : "";
  return JSON.stringify(manifest, null, indent) + newline;
}

/** The title (conventional commits), the breaking flag, whether anything moves and the details of the pull request. `families`: `{ name: family }`. */
export function summarise(packages, plans, scope = "wave", families = {}) {
  const bumped = new Map();
  for (const { name, from, to, level, breaking } of plans.flat()) bumped.set(name, { from, version: to.replace(/^[\^~]/, ""), breaking: breaking ?? level === "major" });
  const list = [...bumped].sort(([a], [b]) => byName(a, b));
  const names = rowsOf(list.map(([name, { version }]) => ({ name, have: version, latest: version, family: families[name] }))).map((row) => `${row.name} ${row.latest}`);
  return {
    title: "chore(deps): " + (scope === "breaking" ? "breaking " : "") + names.join(", "),
    major: list.some(([, { breaking }]) => breaking),
    changed: list.length > 0,
    details: list.map(([name, { from, version }]) => `${name} ${from} -> ${version}`).join("; "),
  };
}

/** The nearest folder at or above `dir` that has a lockfile, or null. */
function lockfileDir(root, dir) {
  for (let d = dir; ; d = dirname(d)) {
    if (existsSync(join(root, d, "pnpm-lock.yaml")) || existsSync(join(root, d, "package-lock.json"))) return d;
    if (d === ".") return null;
  }
}

/** The lockfiles to regenerate for the changed manifests (root and nested): `[{ dir, manager }]`, once each, in order. */
export function lockfileTargets(root, changedPaths) {
  const dirs = new Set(changedPaths.map((p) => lockfileDir(root, dirname(p))).filter((d) => d !== null));
  return [...dirs].sort(byName).map((dir) => ({ dir, manager: detectPackageManager(join(root, dir)) }));
}

const LOCK_COMMANDS = {
  pnpm: ["pnpm", ["install", "--lockfile-only", "--no-frozen-lockfile", "--ignore-scripts"]],
  npm: ["npm", ["install", "--package-lock-only", "--ignore-scripts"]],
};

/**
 * Removes the lockfiles git does not know: the robot moves those a repository has, it never adds one. In a workspace with one lockfile per app
 * (`sharedWorkspaceLockfile: false`) pnpm also writes an empty one at the root. Its `recursive-install=false` is no way out: a shared lockfile
 * then misses the change of a package below it (krizaka-internal#8197).
 */
function removeNewLockfiles(root) {
  const lockfiles = [":(top,glob)**/pnpm-lock.yaml", ":(top,glob)**/package-lock.json"];
  const found = execFileSync(GIT, ["ls-files", "--others", "--exclude-standard", "--", ...lockfiles], { cwd: root, encoding: "utf8" });
  for (const path of found.split("\n").filter(Boolean)) rmSync(join(root, path));
}

/** Regenerates each lockfile with its own folder's manager, and adds none; `run(command, args, cwd)` is injected. */
export function regenerateLockfiles(root, targets, run = (command, args, cwd) => execFileSync(command, args, { cwd, stdio: "inherit" })) {
  for (const { dir, manager } of targets) {
    const [command, args] = LOCK_COMMANDS[manager];
    run(command, args, join(root, dir));
  }
  if (targets.length > 0) removeNewLockfiles(root);
}

const POSTBUMP_SCRIPT = "krizaka:postbump";
const INSTALL_COMMANDS = {
  pnpm: ["pnpm", ["install", "--frozen-lockfile", "--ignore-scripts"]],
  npm: ["npm", ["ci", "--ignore-scripts"]],
};

/**
 * The repository's own regeneration of what it derives from the installed @krizaka packages (a generated rule list, an exports map):
 * its root `package.json` script `krizaka:postbump`. Installs the bumped lockfile, runs the script; a failing command throws (the job fails,
 * no red pull request is opened). Returns false when the repository declares none. `run(command, args, cwd)` is injected.
 */
export function runPostbump(root, run = (command, args, cwd) => execFileSync(command, args, { cwd, stdio: "inherit" })) {
  const manifest = join(root, "package.json");
  if (!existsSync(manifest) || typeof JSON.parse(readFileSync(manifest, "utf8")).scripts?.[POSTBUMP_SCRIPT] !== "string") return false;
  const manager = detectPackageManager(root);
  const [command, args] = INSTALL_COMMANDS[manager];
  run(command, args, root);
  run(manager, ["run", POSTBUMP_SCRIPT], root);
  return true;
}

/** Waits (with backoff) until the registry serves every version; returns the ones still missing. */
export async function waitForPublished(packages, { fetchVersion, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), attempts = 12 } = {}) {
  let missing = Object.entries(packages);
  for (let attempt = 0; attempt < attempts && missing.length > 0; attempt++) {
    if (attempt > 0) await sleep(Math.min(5000 * 2 ** (attempt - 1), 60_000));
    const served = await Promise.all(missing.map(async ([name, version]) => (await fetchVersion(name, version)) === true));
    missing = missing.filter((_, i) => !served[i]);
  }
  return missing.map(([name, version]) => `${name}@${version}`);
}

/** Does npm serve this exact version? */
async function npmServes(name, version) {
  const response = await fetch(`https://registry.npmjs.org/${name.replaceAll("/", "%2F")}/${version}`);
  return response.ok;
}

/** The package.json files of a checkout (git-tracked, not node_modules). */
function manifestPaths(root) {
  const files = execFileSync(GIT, ["ls-files", "--", "package.json", "**/package.json"], { cwd: root, encoding: "utf8" });
  return files.split("\n").filter(Boolean);
}

/**
 * Edits this checkout's manifests (`scope`: `wave`, `breaking` or `all`); returns the plans and the paths of the changed manifests. `packages` goes
 * to every manifest but the workspace's own names; with `late`, each manifest moves exactly what is late in its folder (krizaka-late.mjs), for this leg.
 */
export function bumpCheckout(root, packages, dryRun, scope = "all", late = null) {
  const paths = manifestPaths(root);
  const texts = paths.map((p) => readFileSync(join(root, p), "utf8"));
  const own = late ? new Set() : workspaceNames(texts.map((t) => JSON.parse(t)));
  const movesOf = (path) => (late ? Object.fromEntries(late.filter((d) => d.folder === dirname(path)).map((d) => [d.package, d.latest])) : packages);
  const plans = texts.map((t, i) => planManifest(JSON.parse(t), movesOf(paths[i]), own, scope));
  const changed = paths.filter((_, i) => plans[i].length > 0);
  if (!dryRun) {
    plans.forEach((plan, i) => {
      if (plan.length > 0) writeFileSync(join(root, paths[i]), applyPlan(texts[i], plan));
    });
  }
  return { plans, paths: changed };
}

function dispatchAll(consumers, packages, dryRun) {
  for (const repo of consumersOf(consumers, packages)) {
    console.log((dryRun ? "would tell " : "telling ") + repo);
    if (dryRun) continue;
    const body = JSON.stringify({ event_type: "krizaka-release", client_payload: { packages } });
    execFileSync(GH, ["api", "-X", "POST", `repos/krizaka/${repo}/dispatches`, "--input", "-"], { input: body, stdio: ["pipe", "inherit", "inherit"] });
  }
  return 0;
}

/**
 * The families of what is behind, `{ name: family }`, and what stays because npm did not give the versions of a package of the same family
 * (`unread`): a family on two versions is worse than a family one day late. The family of an unread package is asked of the version in use, which npm
 * gave once. One that npm does not name, as for a package withdrawn whole since, may be any of them: it holds them all.
 */
async function familiesOf(behind, unread, dependencies, readFamily) {
  const inUse = Object.fromEntries(dependencies.map((d) => [d.package, d.have]));
  const read = await readAll([...new Set([...namesOf(behind), ...unread])], (name) => readFamily(name, unread.includes(name) ? inUse[name] : "latest"));
  const families = Object.fromEntries(Object.entries(read).map(([name, source]) => [name, source?.family]));
  const mayBeOne = (a, b) => a !== null && b !== null && (a === undefined || b === undefined || a === b);
  return { families, held: namesOf(behind).filter((name) => unread.some((other) => other === name || mayBeOne(families[name], families[other]))) };
}

/** The `bump` command: edits the manifests of `root`, writes what moved to `output`. The registry reads are injected. */
export async function bumpCommand(packages, flags, { root = process.cwd(), output = process.env.GITHUB_OUTPUT, changedFile = CHANGED_FILE, fetchVersion = npmServes, readLatest = NPM.latest, readDates = NPM.dates, readFamily = NPM.family } = {}) {
  const dryRun = flags.includes("--dry-run");
  const missing = flags.includes("--no-wait") ? [] : await waitForPublished(packages, { fetchVersion });
  if (missing.length > 0) {
    console.error(`npm does not serve ${missing.join(", ")} yet`);
    return 1;
  }
  const scope = scopeOf(flags);
  const withLatest = flags.includes("--with-latest");
  const dependencies = withLatest ? await dependenciesIn(checkout(root)) : [];
  const { behind, unread, unlisted } = await behindLatest(dependencies, packages, { latest: readLatest, dates: readDates });
  const silent = [...unread, ...unlisted];
  if (silent.length > 0) console.error(`npm's versions were not read for ${silent.join(", ")}`);
  const { families, held } = await familiesOf(behind, [...unread.filter((name) => !(name in packages)), ...unlisted], dependencies, readFamily);
  if (held.length > 0) console.error(`::warning::not moved, npm did not give the versions of a package of the same family: ${held.join(", ")}`);
  const moves = behind.filter((d) => (scope === "all" || d.scope === scope) && !held.includes(d.package));
  const { plans, paths } = bumpCheckout(root, packages, dryRun, scope, withLatest ? moves : null);
  const summary = summarise(packages, plans, scope, families);
  console.log(JSON.stringify(summary));
  if (!dryRun) writeFileSync(changedFile, JSON.stringify(paths));
  if (output) {
    appendFileSync(output, `changed=${summary.changed}\nmajor=${summary.major}\ntitle=${summary.title}\ndetails=${summary.details}\n`);
    if (withLatest) appendFileSync(output, `complete=${silent.length === 0}\n`);
  }
  return 0;
}

/** The leg a command works on (`--scope=wave|breaking`), the wave by default. */
function scopeOf(flags) {
  return flags.find((f) => f.startsWith("--scope="))?.slice("--scope=".length) ?? "wave";
}

/** One standing branch per leg (krizaka-internal#5050), and the hash-named ones the older workflow file opened, which it supersedes. */
const LEGS = {
  wave: { branch: "deps/krizaka", hashed: /^deps\/krizaka-[0-9a-f]{8}$/ },
  breaking: { branch: "deps/krizaka-breaking", hashed: /^deps\/krizaka-breaking-[0-9a-f]{8}$/ },
};
const PROGRAMS = { git: GIT, gh: GH };
const runProgram = (command, args) => execFileSync(PROGRAMS[command], args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();

function legOf(scope) {
  if (!Object.hasOwn(LEGS, scope)) throw new Error(`unknown leg ${scope}: --scope=wave or --scope=breaking`);
  return LEGS[scope];
}

const BUMP_TITLE = /^chore\(deps\): (?:breaking )?(\S.*)$/;
/** A package, or a family by the name of its repository, and its version. */
const SAID = /^(?:@krizaka\/)?[a-z0-9-]+ \d+\.\d+\.\d+$/;
/** One line of the body: « @krizaka/ui ^5.13.0 -> 6.0.0 ». */
const MOVE = /^(@krizaka\/[a-z0-9-]+) \S+ -> (\d+\.\d+\.\d+)$/;

/** What some lines move, `[[name, version]]`; nothing when one of them is not a move. */
function movesIn(lines) {
  const moves = lines.map((line) => MOVE.exec(line)?.slice(1));
  return moves.every(Boolean) ? moves : [];
}

/**
 * What the whole message of a bump commit moves, `[[name, version]]`; nothing when it is not exactly what the robot writes. The body holds the moves,
 * one per line; a commit older than krizaka-internal#8362 has none, its title holds them all.
 */
function movedBy(message) {
  const [title, blank = "", ...body] = message.trim().split("\n");
  const said = BUMP_TITLE.exec(title)?.[1].split(", ") ?? [];
  if (blank !== "" || said.length === 0 || !said.every((name) => SAID.test(name))) return [];
  if (body.length > 0) return movesIn(body);
  return said.every((name) => name.startsWith("@krizaka/")) ? said.map((move) => move.split(" ")) : [];
}

/** Is the commit one a rebuild loses nothing of? A merge made by GitHub (« Update branch »), or a bump of the robot never amended since. When in doubt, no. */
function isRebuilt({ parents, message, authored, committed, by, verified }) {
  if (parents > 1) return by === "web-flow" && verified;
  return authored === committed && movedBy(message).length > 0;
}

/** What the branch at `sha` holds over the default branch: `work`, a commit that a rebuild would lose (isRebuilt), and what its bumps move. */
function contentOf({ repo, base, sha, run }) {
  const jq = ".commits[]|{parents:(.parents|length),message:.commit.message,authored:.commit.author.date,committed:.commit.committer.date,by:.committer.login,verified:.commit.verification.verified}";
  const lines = run("gh", ["api", "--paginate", `repos/krizaka/${repo}/compare/${base}...${sha}?per_page=100`, "--jq", jq]);
  const commits = lines.split("\n").filter(Boolean).map((line) => JSON.parse(line));
  return { work: !commits.every(isRebuilt), moves: commits.flatMap(({ message }) => movedBy(message)) };
}

/** The repository's own open pull requests: anyone can name a branch `deps/krizaka` in a fork. */
function ownPullRequests({ repo, run }) {
  return openPullRequests({ repo, run }).filter((pr) => pr.from === `krizaka/${repo}`);
}

/** The open bump pull requests of a repository, of the standing branches and of the older ones: `[{ number, url, scope, created, work, moves }]`. */
export function bumpPullRequests({ repo, base, run = runProgram }) {
  return ownPullRequests({ repo, run }).flatMap(({ number, url, head, sha, created }) => {
    const scope = Object.keys(LEGS).find((leg) => LEGS[leg].branch === head || LEGS[leg].hashed.test(head));
    if (!scope) return [];
    const { work, moves } = contentOf({ repo, base, sha, run });
    return [{ number, url, scope, created, work, moves: Object.fromEntries(moves) }];
  });
}

/** The bump branches of the remote: `{ branch: sha }`. */
function remoteBranches(run) {
  const lines = run("git", ["ls-remote", "origin", `refs/heads/${LEGS.wave.branch}*`]);
  return Object.fromEntries(lines.split("\n").filter(Boolean).map((line) => line.split("\t")).map(([sha, ref]) => [ref.replace("refs/heads/", ""), sha]));
}

/**
 * Why the standing pull request must stay as it is, or null when a rebuild from the default branch loses nothing of it: no work, no
 * version lower than the one it carries, and no move missing unless npm was read whole (main then has it).
 */
function standingKept({ held, moves, complete }) {
  if (held.work) return "it holds work that a rebuild would lose";
  const next = new Map(moves);
  const loses = ([name, version]) => (next.has(name) ? compareVersions(next.get(name), version) < 0 : !complete);
  const lost = held.moves.filter(loses).map((move) => move.join(" "));
  if (lost.length === 0) return null;
  const why = complete ? "" : " (npm's versions were not read)";
  return `a rebuild would lose ${lost.join(", ")}${why}`;
}

/** Keeps the work of a branch that no open pull request uses any more under a name of its own, so the branch can be used again. */
function setWorkAside({ repo, branch, tip, remote, run, log }) {
  const kept = `${branch}-kept-${tip.slice(0, 8)}`;
  if (!(kept in remote)) run("gh", ["api", "-X", "POST", `repos/krizaka/${repo}/git/refs`, "-f", `ref=refs/heads/${kept}`, "-f", `sha=${tip}`]);
  log(`::notice::${branch} held work and no open pull request: its commits are on ${kept}`);
}

/** Commits the bump on the leg's branch, here only. */
function commitBump({ branch, title, body, run }) {
  run("git", ["switch", "-C", branch]);
  run("git", ["add", "-A", "--", ":!.krizaka-org"]);
  run("git", ["commit", "-m", title, "-m", body]);
}

/** Does the remote branch, at `tip`, already hold the commit made here: the same tree on the same parent? A push would only lose its checks and its review. */
function alreadyThere({ repo, tip, run }) {
  if (!tip) return false;
  const there = run("gh", ["api", `repos/krizaka/${repo}/commits/${tip}`, "--jq", '.commit.tree.sha,([.parents[].sha]|join(" "))']);
  return there === run("git", ["rev-parse", "HEAD^{tree}", "HEAD^"]);
}

const IN_QUEUE = "query($repo:String!,$number:Int!){repository(owner:\"krizaka\",name:$repo){pullRequest(number:$number){isInMergeQueue}}}";

/**
 * Replaces the remote branch, only while it still is at `tip` (empty: no such branch). False when its pull request is in the merge queue, where GitHub
 * refuses every push: it is about to land. Any other refusal is an error.
 */
function replaceBranch({ repo, branch, tip, standing, run }) {
  try {
    run("git", ["push", `--force-with-lease=${branch}:${tip}`, "origin", branch]);
    return true;
  } catch (error) {
    const queued = standing && run("gh", ["api", "graphql", "-f", `query=${IN_QUEUE}`, "-f", `repo=${repo}`, "-F", `number=${standing.number}`, "--jq", ".data.repository.pullRequest.isInMergeQueue"]);
    if (queued === "true") return false;
    throw error;
  }
}

const TITLE_LIMIT = 256; // GitHub refuses a longer title

/** The title of the pull request: the bump's, its last moves counted instead of named when it is too long. */
function pullRequestTitle(title) {
  if (title.length <= TITLE_LIMIT) return title;
  const moves = title.split(", ");
  const cut = (kept) => `${moves.slice(0, kept).join(", ")}, and ${moves.length - kept} more`;
  let kept = moves.length - 1;
  while (cut(kept).length > TITLE_LIMIT) kept -= 1;
  return cut(kept);
}

const isArmed = ({ url, run }) => run("gh", ["pr", "view", url, "--json", "autoMergeRequest", "--jq", ".autoMergeRequest != null"]) === "true";

/** The wave arms auto-merge (CI decides), or waits for a person, disarmed, where a merge publishes a public site; a breaking release is labelled and waits for its migration. */
const FINISH = {
  wave: ({ url, byPerson, run }) => {
    if (!byPerson) run("gh", ["pr", "merge", url, "--auto", "--squash"]);
    else if (isArmed({ url, run })) run("gh", ["pr", "merge", url, "--disable-auto"]);
  },
  breaking: ({ repo, url, run }) => {
    run("gh", ["label", "create", "breaking", "-R", `krizaka/${repo}`, "--force", "--description", "A major or a 0.x release: migrate before merging", "--color", "B60205"]);
    run("gh", ["pr", "edit", url, "--add-label", "breaking"]);
  },
};

const BODY = {
  wave: (details, byPerson) => `The @krizaka packages behind the last version of the major they use, after a release (krizaka/.github#388). It moves: ${details}. ${byPerson ? "A person merges it: a merge publishes a public site (`withoutAutoMerge`)" : "CI decides"}; majors and 0.x minors come in their own pull request. One standing pull request, rebuilt from the default branch at each release until a commit is added by hand.`,
  breaking: (details) => `The breaking @krizaka releases (a major, or a 0.x minor) this repository has not taken (krizaka/.github#388). It moves: ${details}. Not auto-merged: migrate what breaks, then merge. One standing pull request, rebuilt from the default branch at each release until a commit is added by hand.`,
};

/**
 * Pushes the bump of this checkout on the leg's standing branch and opens its pull request, or updates the open one in place, then
 * closes the older hash-named ones. A standing pull request that would lose something, that has nothing to change (krizaka-internal#8472) or that is
 * in the merge queue keeps its commit, with a notice.
 */
export function publishLeg({ repo, scope, title, details, base, complete, byPerson = false, run = runProgram, log = console.log }) {
  const { branch, hashed } = legOf(scope);
  const lines = details.split("; ");
  const open = ownPullRequests({ repo, run });
  const standing = open.find((pr) => pr.head === branch);
  const remote = remoteBranches(run);
  const tip = remote[branch] ?? "";
  const held = tip ? contentOf({ repo, base, sha: tip, run }) : { work: false, moves: [] };
  const kept = standing && standingKept({ held, moves: movesIn(lines), complete });
  if (kept) {
    log(`::notice::#${standing.number} (${branch}) is left as it is: ${kept}. Held back: ${details}`);
    return;
  }
  if (held.work) setWorkAside({ repo, branch, tip, remote, run, log });
  commitBump({ branch, title, body: lines.join("\n"), run });
  const same = alreadyThere({ repo, tip, run });
  if (same && standing?.title === pullRequestTitle(title)) {
    log(`::notice::#${standing.number} (${branch}) keeps its commit: this release changes nothing in it`);
    FINISH[scope]({ repo, url: standing.url, byPerson, run }); // a run that stopped after its push is finished by this one
    return;
  }
  if (!same && !replaceBranch({ repo, branch, tip, standing, run })) {
    log(`::notice::#${standing.number} (${branch}) is in the merge queue: it is left to land, the next run sees main with it. Held back: ${details}`);
    return;
  }
  const url = publishPinPr({
    repo, branch, title: pullRequestTitle(title), body: BODY[scope](details, byPerson), run, open, log,
    older: (pr) => complete && hashed.test(pr.head),
    deleteBranch: (pr) => !contentOf({ repo, base, sha: pr.sha, run }).work,
  });
  FINISH[scope]({ repo, url, byPerson, run });
  log(url);
}

/** Closes the leg's pull requests: main has every version, those of a major that landed included. A branch that holds work stays. Nothing on an incomplete read of npm. */
export function closeLeg({ repo, scope, base, complete, run = runProgram, log = console.log }) {
  const { branch, hashed } = legOf(scope);
  if (!complete) {
    log(`${branch}: npm's versions were not read for every package, nothing closed`);
    return;
  }
  const comment = "Nothing left to bump here: main has these versions, or a newer major.";
  for (const pr of ownPullRequests({ repo, run }).filter(({ head }) => head === branch || hashed.test(head))) {
    closePullRequest({ repo, pr, comment, deleteBranch: !contentOf({ repo, base, sha: pr.sha, run }).work, run, log });
    log(`${branch}: #${pr.number} is now closed`);
  }
}

/** Regenerates the lockfiles of the manifests the last `bump` changed. */
function lockCommand() {
  const targets = lockfileTargets(process.cwd(), JSON.parse(readFileSync(CHANGED_FILE, "utf8")));
  regenerateLockfiles(process.cwd(), targets);
  return 0;
}

function postbumpCommand() {
  console.log(runPostbump(process.cwd()) ? `${POSTBUMP_SCRIPT} ran` : `no ${POSTBUMP_SCRIPT} script: nothing to regenerate`);
  return 0;
}

const readConsumers = () => JSON.parse(readFileSync(CONSUMERS_FILE, "utf8"));

/** The leg `publish` and `close` work on, from their flags and the workflow's environment. */
function legFrom(flags, env = process.env) {
  const repo = env.GITHUB_REPOSITORY.split("/")[1];
  const byPerson = repo in readConsumers().withoutAutoMerge;
  return { repo, byPerson, scope: scopeOf(flags), title: env.TITLE, details: env.DETAILS, base: env.BASE, complete: env.COMPLETE === "true" };
}

async function main([command, ...rest]) {
  if (command === "publish" || command === "close") {
    (command === "publish" ? publishLeg : closeLeg)(legFrom(rest));
    return 0;
  }
  const [argument, ...flags] = rest;
  const consumers = readConsumers().repos;
  const dryRun = flags.includes("--dry-run");
  // An empty argument is « nothing published » (the publisher passes PACKAGES="" then): nobody to tell, not an error.
  const packages = normalisePackages(JSON.parse(argument?.trim() || "{}"));
  if (command === "consumers") {
    console.log(JSON.stringify(consumersOf(consumers, packages)));
    return 0;
  }
  if (command === "dispatch") return dispatchAll(consumers, packages, dryRun);
  if (command === "bump") return bumpCommand(packages, flags);
  if (command === "lock") return lockCommand();
  if (command === "postbump") return postbumpCommand();
  console.error("Usage: krizaka-release.mjs <consumers|dispatch|bump|lock|postbump|publish|close> …");
  return 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(await main(process.argv.slice(2)));
