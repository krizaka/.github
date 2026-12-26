#!/usr/bin/env node
// A brand change never reaches a repository as a red test (krizaka/.github#388, krizaka-ui#393 broke eleven repositories at
// once). When krizaka-ui's `export-brand` publishes the brand files, it sends the event `brand-changed` here; this script then
// runs each repository's own `sync-brand-icons.mjs` and opens ONE pull request per repository whose committed icons drifted,
// with auto-merge on. In the same pull request, the marks of the repository's README.md files get the version krizaka-ui declares
// (krizaka-internal#8237), and the head of a product's or a library's README the family's sentence (krizaka-internal#8326); a repository without a sync script has no icons to compare, only its READMEs.
//
// The marks change in place on the media CDN, which keeps one copy per encoding for 30 days: the workflow first purges
// `--purge-list` (actions/cdn-purge), then this script reads the manifest in every encoding and compares nothing while they
// differ (krizaka-internal#8160).
//
//   node scripts/brand-icons-fanout.mjs [--repos a,b,c] [--dry-run] [--work <folder>] | --purge-list
//
// Default repositories: the active ones of the conformance registry (scripts/conformance.mjs --repo-list), never a list kept
// by hand. Reads and writes GitHub with GH_TOKEN (the app token: the pull requests are the agents'). Run by
// .github/workflows/brand-icons-sync.yml. The sync scripts only download public CDN files: the CDN key never reaches them.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { fetchDeclaration, fetchFamily, withSentence } from "./product-readme.mjs";
import { pushArgs } from "./propagate-pins.mjs";
import { UNREAD_SENTENCE, sentenceOf, withMarkVersions } from "./readme-variants.mjs";

const CDN = "https://krizaka-assets.b-cdn.net";
const MANIFEST = `${CDN}/brand/manifest.json`;
const ENCODINGS = ["br", "gzip", "identity"];
const TAB_ICONS = ["favicon.svg", "favicon-32.png", "apple-touch-icon.png", "icon-192.png", "icon-512.png"];
/** What each brand's consumers download at a stable address; syncOne refuses a consumer that fetches something else. */
const SYNCED = { krizaka: TAB_ICONS, folioviv: [...TAB_ICONS, "mark-dark.svg"], sovkora: TAB_ICONS, verikora: [...TAB_ICONS, "logo-dark.svg"] };

/** The URLs that change in place and that a consumer's sync reads. */
export function purgeUrls() {
  return [MANIFEST, ...Object.entries(SYNCED).flatMap(([brand, files]) => files.map((file) => `${CDN}/brand/${brand}/${file}`))];
}

/** The URLs a sync script fetches that the purge list does not hold. */
export function unpurged({ brand, files }) {
  const listed = new Set(purgeUrls());
  return files.map((file) => `${CDN}/brand/${brand}/${file}`).filter((url) => !listed.has(url));
}

/** The manifest as the CDN serves it for each encoding: [{ encoding, version, modified, body }]. */
export async function readManifests(fetchImpl = fetch) {
  const copies = [];
  for (const encoding of ENCODINGS) {
    const res = await fetchImpl(MANIFEST, { headers: { "accept-encoding": encoding } });
    if (!res.ok) throw new Error(`${MANIFEST} (${encoding}): HTTP ${res.status}`);
    const body = await res.text();
    copies.push({ encoding, version: JSON.parse(body).generatedFrom, modified: res.headers.get("last-modified"), body });
  }
  return copies;
}

/** Why the manifest cannot be trusted: its copies differ, so one is older than the published one; null when they agree. */
export function staleness(copies) {
  if (new Set(copies.map((c) => c.body)).size < 2) return null;
  const each = copies.map((c) => `${c.encoding}: ${c.version} (${c.modified})`).join(", ");
  return `the CDN serves different manifests, so one is older than the published one: ${each}`;
}

/** The line that says why a command failed: its error line, else the first one. */
export function reasonOf(error) {
  const lines = String(error.stderr || error.message).split("\n");
  return lines.find((line) => /^(\w*Error|fatal|error):/.test(line)) ?? lines[0];
}

/** The sync script among the files of a repository, wherever its app is; null when it has none. */
export const syncScriptOf = (files) => files.find((path) => basename(path) === "sync-brand-icons.mjs") ?? null;

/** One branch per day, so a second dispatch updates the same pull request. */
export const branchFor = (date) => `chore/brand-icons-${date.toISOString().slice(0, 10)}`;

/** The pull request of one repository; the strategy is the repository's (a merge queue refuses one), `squashArgs` is the fallback. */
export function pullRequestOf(repo, branch) {
  const mergeArgs = ["pr", "merge", "--auto", "-R", `krizaka/${repo}`, branch];
  return {
    title: "chore(brand): the icons and the README marks follow the brand",
    body: "Re-synced by krizaka/.github `scripts/brand-icons-fanout.mjs` after a brand export of krizaka-ui (event `brand-changed`), so the `brand-icons` guard never goes red on an unrelated change and the README shows the current mark (its `?v=` is the one krizaka-ui declares) and the family's sentence.\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)",
    mergeArgs,
    squashArgs: [...mergeArgs, "--squash"],
  };
}

const sh = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const READ_SCRIPT = "const m = await import(process.argv[1]); console.log(JSON.stringify({ brand: m.BRAND, files: Object.keys(m.ICONS ?? {}) }))";

/** Throws when the script fetches a file the workflow did not purge: its comparison would read a stale copy. */
function refuseUnpurged(path, run) {
  const used = JSON.parse(run("node", ["--input-type=module", "-e", READ_SCRIPT, pathToFileURL(path).href]));
  const missing = unpurged(used);
  if (missing.length) throw new Error(`not purged, add to SYNCED of brand-icons-fanout.mjs: ${missing.join(" ")}`);
}

/** The family's sentence for a product or a library, else null: another repository's sentence is its role, which its own check compares. */
export function movingSentence(repo, productsData, family) {
  return sentenceOf({ name: repo }, productsData) === UNREAD_SENTENCE ? sentenceOf({ name: repo }, productsData, family) : null;
}

/** The declared version in every mark a README.md of the repository shows, and the sentence in the head of its own; a file that already has them is not written. */
function refreshReadmes(dir, files, { declaration, sentence }) {
  for (const path of files.filter((file) => basename(file) === "README.md").map((file) => join(dir, file))) {
    const text = readFileSync(path, "utf8");
    const marked = withMarkVersions(text, declaration);
    const next = sentence && path === join(dir, "README.md") ? withSentence(marked, sentence) : marked;
    if (next !== text) writeFileSync(path, next);
  }
}

function syncIcons(dir, script, run) {
  refuseUnpurged(join(dir, script), run);
  run("node", [script], dir);
}

export function syncOne(repo, work, { dry = false, declaration, sentence = null, run = sh }) {
  const dir = join(work, repo);
  run("gh", ["repo", "clone", `krizaka/${repo}`, dir, "--", "--depth=1", "--quiet"]);
  const files = run("git", ["ls-files"], dir).split("\n");
  const script = syncScriptOf(files);
  if (script) syncIcons(dir, script, run);
  refreshReadmes(dir, files, { declaration, sentence });
  const changed = run("git", ["status", "--porcelain"], dir).split("\n").filter(Boolean);
  if (!changed.length) return `${repo}: in sync`;
  if (dry) return `${repo}: DRIFT (${changed.length} files)`;
  const branch = branchFor(new Date());
  const git = (...a) => run("git", ["-C", dir, ...a]);
  const pr = pullRequestOf(repo, branch);
  git("switch", "-C", branch);
  git("add", "-A");
  git("-c", "user.name=krizaka-agents[bot]", "-c", "user.email=345578919+krizaka-agents[bot]@users.noreply.github.com", "commit", "-q", "-m", pr.title);
  run("git", pushArgs(dir, branch));
  return `${repo}: ${publish(repo, pr, branch, run)}`;
}

/** Asks for auto-merge: the repository's strategy, else squash. */
function autoMerge(pr, run) {
  try {
    run("gh", pr.mergeArgs);
  } catch {
    run("gh", pr.squashArgs);
  }
}

/** The pull request of the pushed branch: the open one is kept (the push updated it), else one is created. Returns its address. */
function publish(repo, pr, branch, run) {
  const open = run("gh", ["pr", "list", "-R", `krizaka/${repo}`, "--head", branch, "--state", "open", "--json", "url", "--jq", ".[0].url // empty"]);
  const url = open || run("gh", ["pr", "create", "-R", `krizaka/${repo}`, "--head", branch, "--title", pr.title, "--body", pr.body]);
  try {
    autoMerge(pr, run);
  } catch (error) {
    // An open one may already be queued or merging: it was armed when it was created.
    if (!open) throw error;
  }
  return url;
}

/** Every repository, unless the manifest is stale in a real run; `--dry-run` writes nothing, so it still reports. Returns the exit code. */
export function fanout({ repos, copies, dry, sync, log = console.log, fail = console.error }) {
  const stale = staleness(copies);
  if (stale) fail(`brand-icons: ${stale}`);
  if (stale && !dry) return 1;
  let code = stale ? 1 : 0;
  for (const repo of repos) {
    try {
      log(sync(repo));
    } catch (error) {
      fail(`${repo}: ERROR ${reasonOf(error)}`);
      code = 1;
    }
  }
  return code;
}

async function main(argv) {
  const { values } = parseArgs({ args: argv, options: { repos: { type: "string" }, work: { type: "string" }, "dry-run": { type: "boolean", default: false }, "purge-list": { type: "boolean", default: false } } });
  if (values["purge-list"]) return console.log(purgeUrls().join("\n"));
  const dry = values["dry-run"];
  const list = values.repos ?? sh("node", ["scripts/conformance.mjs", "--repo-list"]);
  const repos = list.split(",").filter((r) => r && r !== ".github");
  const work = values.work ?? mkdtempSync(join(tmpdir(), "brand-"));
  const declaration = await fetchDeclaration();
  const family = await fetchFamily();
  const productsData = JSON.parse(readFileSync(new URL("../profile/products.json", import.meta.url), "utf8"));
  const sync = (repo) => {
    try {
      return syncOne(repo, work, { dry, declaration, sentence: movingSentence(repo, productsData, family) });
    } finally {
      rmSync(join(work, repo), { recursive: true, force: true });
    }
  };
  process.exitCode = fanout({ repos, copies: await readManifests(), dry, sync });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
