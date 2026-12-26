#!/usr/bin/env node
// WHY   Is a @krizaka package late, by which versions and since when? One answer for every tool (krizaka-internal#8172): the robot
//       (krizaka-release.mjs), the daily rule (`versions-current`), the tickets (krizaka-late-issues.mjs), the list of consumers
//       (gen-release-consumers.mjs), the precheck and the template's own check. None of them compares a version by itself.
// WHAT  `dependenciesIn` reads the @krizaka packages a repository depends on from its lockfiles, root and nested; `lateDependencies`
//       compares them with npm. The version comes from npm's /latest, which is never cached; the versions before it and their dates from the full
//       document, and what changed from the CHANGELOG of the package's repository, both read only for a package that is behind. A package whose missed
//       versions changed nothing is not late: it only follows the version of its family (krizaka-internal#8367).
//       A package behind on a minor of its major and on a new major has two entries, one per version to take (krizaka-internal#8421).
// HOW   node scripts/krizaka-late.mjs [<checkout>]      one JSON on stdout, `late` empty when all is current:
//         { "graceDays": 3, "late": [{ "folder", "package", "range", "have", "scope", "latest", "family", "since", "days", "grace", "overdue" }], "unread": [], "skipped": [] }
//       `scope` is the robot's pull request that brings the entry: `wave` (deps/krizaka), whose `latest` is the last version of the major in use (of
//       the minor for a 0.x), or `breaking` (deps/krizaka-breaking), whose `latest` is npm's. `family` is the repository that publishes it, null when it could not be read. `grace` is the delay of this one, longer for a new major, and
//       `overdue` is « out for these days or more ». `unread` names what npm did not answer: neither late nor current. `skipped` holds
//       the ranges nothing moves by itself (>=, a tag, a pre-release). Exit 0; 10 when something is overdue; 2 with the reason and no JSON when
//       the checkout or a lockfile is not readable. Any other code is a crash (node answers 1), never « overdue ».
// OWNER krizaka/.github (lane platform). Tests: tests/krizaka-late.test.mjs.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path/posix";
import { pathToFileURL } from "node:url";
import { byCodePoint } from "./conformance-basics.mjs";
import { compareVersions, GRACE_DAYS, isBreaking, isPlainVersion, lateSince, missedVersions, versionsToTake } from "./conformance-versions.mjs";

const SCOPE = "@krizaka/";
/** What a repository installs for itself. A peer is its user's to install: it is never late here. */
const INSTALLED_FIELDS = ["dependencies", "devDependencies", "optionalDependencies"];
const PEERS = "peerDependencies";
/** The ranges the robot moves (`^x.y.z`, `~x.y.z`, `x.y.z`): the only ones that count as late, or a rule would be red with nothing to fix it. */
export const MOVABLE_RANGE = /^([\^~]?)(\d+)\.(\d+)\.(\d+)$/;

/** A lockfile this module reads, in any folder of the repository. */
export const isLockfile = (path) => /(^|\/)(pnpm-lock\.yaml|package-lock\.json)$/.test(path) && !path.includes("node_modules");

const PNPM_LINE = /^( +)'?([^\s':]+)'?:(?: (.*))?$/;

/** The text of every `importers:` of a pnpm lockfile. pnpm 12 writes two YAML documents: the package manager's own dependencies, then the project's. */
const importersOf = (text) => text.split(/^importers:$/m).slice(1).map((after) => after.split(/^(?=\S)/m)[0]);

/** Every direct dependency of the `importers` of a pnpm lockfile: `[{ folder, package, range, have, counts }]`; one of the workspace does not count. */
function pnpmDependencies(text) {
  const out = [];
  const at = { folder: ".", field: "", package: "", range: "" };
  for (const line of importersOf(text).flatMap((importers) => importers.split("\n"))) {
    const [, indent = "", key, value = ""] = PNPM_LINE.exec(line) ?? [];
    if (indent.length === 2) at.folder = key;
    if (indent.length === 4) at.field = key;
    if (indent.length === 6) at.package = key;
    if (indent.length !== 8 || !INSTALLED_FIELDS.includes(at.field)) continue;
    if (key === "specifier") at.range = value.replace(/^'(.*)'$/, "$1");
    if (key === "version") out.push({ folder: at.folder, package: at.package, range: at.range, have: value.split("(")[0], counts: !value.startsWith("link:") });
  }
  return out;
}

/** What `name` resolves to from a folder of a npm lockfile: the nearest `node_modules`, going up. */
function resolvedFrom(packages, folder, name) {
  const segments = folder === "" ? [] : folder.split("/");
  for (let depth = segments.length; depth >= 0; depth--) {
    const found = packages[[...segments.slice(0, depth), "node_modules", name].join("/")];
    if (found) return found;
  }
  return {};
}

/** Every direct dependency of a npm lockfile, one per folder and field: `[{ folder, package, range, have, counts }]`; one of the workspace, or a peer, does not count. */
function npmDependencies(text) {
  const { packages = {} } = JSON.parse(text);
  return Object.keys(packages)
    .filter((folder) => !folder.includes("node_modules"))
    .flatMap((folder) =>
      [...INSTALLED_FIELDS, PEERS].flatMap((field) =>
        Object.entries(packages[folder][field] ?? {}).map(([name, range]) => {
          const { version = "", link = false } = resolvedFrom(packages, folder, name);
          return { folder: folder || ".", package: name, range, have: version, counts: !link && field !== PEERS };
        }),
      ),
    );
}

function dependenciesOf(path, text) {
  try {
    return path.endsWith(".yaml") ? pnpmDependencies(text) : npmDependencies(text);
  } catch (error) {
    throw new Error(`${path}: ${error.message}`);
  }
}

/**
 * The @krizaka packages one lockfile locks for the folders it serves, without the workspace's own: `[{ folder, package, range, have }]`, `folder`
 * from the repository's root. A lockfile that names one and gives no dependency at all has a shape this module does not know: an error, never « up to date ».
 */
export function lockedPackages(path, text) {
  if (!text.includes(SCOPE)) return [];
  const all = dependenciesOf(path, text);
  if (all.length === 0) throw new Error(`${path}: it names a ${SCOPE}* package and no dependency could be read in it: a shape of lockfile this script does not know`);
  return all.filter((d) => d.package.startsWith(SCOPE) && d.counts).map(({ counts: _counts, ...d }) => ({ ...d, folder: join(path, "..", d.folder) }));
}

/** Is it only a peer in the manifest of its folder? pnpm locks a peer (`autoInstallPeers`) like any other dependency. */
async function isPeerOnly({ folder, package: name }, read) {
  const manifest = JSON.parse((await read(join(folder, "package.json"))) ?? "{}");
  return name in (manifest[PEERS] ?? {}) && !INSTALLED_FIELDS.some((field) => name in (manifest[field] ?? {}));
}

/**
 * Every @krizaka package a repository depends on, from all its lockfiles: `[{ folder, package, range, have }]`.
 * `paths` are its files and `read(path)` gives the text of one, or null: a checkout (`checkout`) or a snapshot of the matrix.
 */
export async function dependenciesIn({ paths, read }) {
  const found = [];
  for (const path of paths.filter(isLockfile)) {
    const text = await read(path);
    if (text === null) throw new Error(`${path}: could not be read`);
    for (const dependency of lockedPackages(path, text)) {
      if (!(await isPeerOnly(dependency, read))) found.push(dependency);
    }
  }
  return found;
}

/** A local checkout as `dependenciesIn` reads it: the lockfiles git tracks. */
export function checkout(root) {
  const tracked = execFileSync("/usr/bin/git", ["ls-files", "--", ":(glob)**/pnpm-lock.yaml", ":(glob)**/package-lock.json"], { cwd: root, encoding: "utf8" }); // absolute (Sonar S4036)
  const read = (path) => (existsSync(join(root, path)) ? readFileSync(join(root, path), "utf8") : null);
  return { paths: tracked.split("\n").filter((path) => path && existsSync(join(root, path))), read };
}

const registry = (name) => `https://registry.npmjs.org/${name.replaceAll("/", "%2F")}`;
const patience = () => ({ signal: AbortSignal.timeout(30_000) });

/** npm's `latest` of a package, or null when npm does not answer 200. This address is never cached, unlike the full document (5 minutes). */
export async function npmLatest(name, get = fetch) {
  const response = await get(`${registry(name)}/latest`, patience());
  return response.ok ? (await response.json()).version : null;
}

/** When each version that npm serves of a package was published, `{ version: ISO date }`, or null when npm does not answer 200. A withdrawn version keeps its date there: it is left out. */
export async function npmDates(name, get = fetch) {
  const response = await get(registry(name), patience());
  if (!response.ok) return null;
  const { time, versions } = await response.json();
  return time && versions ? Object.fromEntries(Object.keys(versions).map((version) => [version, time[version]])) : null;
}

const OUR_REPOSITORY = /^(?:git\+)?https:\/\/github\.com\/krizaka\/([\w-][\w.-]*?)(?:\.git)?$/;

/**
 * The repository of ours that a version of a package names in its npm manifest, its family: `{ family, directory }`, `family` null when it names
 * another one or none. Null when npm does not answer 200.
 */
export async function npmFamily(name, version = "latest", get = fetch) {
  const manifest = await get(`${registry(name)}/${version}`, patience());
  if (!manifest.ok) return null;
  const { url = "", directory = "" } = (await manifest.json()).repository ?? {};
  return { family: OUR_REPOSITORY.exec(url)?.[1] ?? null, directory };
}

/** Where a package comes from: `{ family, changelog }`, with the text of its CHANGELOG on main (null when GitHub does not answer 200). Null without a family. */
export async function npmSource(name, get = fetch) {
  const { family = null, directory } = (await npmFamily(name, "latest", get)) ?? {};
  if (family === null) return null;
  const response = await get(`https://raw.githubusercontent.com/krizaka/${family}/main/${join(directory, "CHANGELOG.md")}`, patience());
  return { family, changelog: response.ok ? await response.text() : null };
}

/** What changesets writes under a version that only follows its family. */
const NOTHING_CHANGED = "No changes in this release.";

/** The versions of a CHANGELOG that changed nothing. One it does not name is not among them. */
const unchangedIn = (changelog) =>
  changelog
    .split(/^## /m)
    .slice(1)
    .map((entry) => entry.split("\n"))
    .filter(([, ...text]) => text.join("\n").trim() === NOTHING_CHANGED)
    .map(([version]) => version.trim());

/** `read(name)`, asked once per name: a run over every repository asks npm once per package. */
export function onceByName(read) {
  const answers = new Map();
  return (name) => {
    if (!answers.has(name)) answers.set(name, read(name));
    return answers.get(name);
  };
}

const SECOND_TRY_AFTER_MS = 1000;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** `read`, asked a second time after a pause when npm gives nothing: an error, or null. The second answer stands, whatever it is. */
export function askedTwice(read, sleep = pause) {
  return async (...question) => {
    const first = await read(...question).catch(() => null);
    if (first !== null) return first;
    await sleep(SECOND_TRY_AFTER_MS);
    return read(...question);
  };
}

/** What every tool asks npm. */
export const NPM = { latest: askedTwice(npmLatest), dates: askedTwice(npmDates), source: askedTwice(npmSource), family: askedTwice(npmFamily) };

/** `{ name: what read(name) gives }`; a read that throws is null. */
export async function readAll(names, read) {
  const one = async (name) => {
    try {
      return [name, await read(name)];
    } catch {
      return [name, null];
    }
  };
  return Object.fromEntries(await Promise.all(names.map(one)));
}

/** The names of some dependencies, each once. */
export const namesOf = (dependencies) => [...new Set(dependencies.map((d) => d.package))].sort(byCodePoint);

/**
 * The dependencies older than the highest of npm's latest and the version a release announces (`released`, `{ name: version }`), once per version to
 * take (versionsToTake), with its `scope` and its `latest`. Only one that a new major awaits needs the versions npm lists. `unread`: the names whose
 * latest npm did not give; `unlisted`: those whose versions it did not; `skipped`: those whose range or version is not a plain one. No date: the robot moves at once.
 */
export async function behindLatest(dependencies, released, npm = NPM) {
  const counts = ({ range, have }) => MOVABLE_RANGE.test(range) && isPlainVersion(have);
  const counted = dependencies.filter(counts);
  const read = await readAll(namesOf(counted), npm.latest);
  const highest = (name) => [read[name], released[name]].filter(isPlainVersion).sort(compareVersions).at(-1);
  const older = counted.map((d) => ({ ...d, latest: highest(d.package) })).filter(({ have, latest }) => latest && compareVersions(have, latest) < 0);
  const listed = await readAll(namesOf(older.filter((d) => isBreaking(d.have, d.latest))), npm.dates);
  const versionsOf = ({ package: name, latest }) => [latest, released[name], ...Object.keys(listed[name] ?? {})];
  return {
    behind: older.flatMap((d) => versionsToTake(d.have, d.latest, versionsOf(d)).map((leg) => ({ ...d, ...leg }))),
    unread: Object.keys(read).filter((name) => !isPlainVersion(read[name])),
    unlisted: Object.keys(listed).filter((name) => listed[name] === null),
    skipped: dependencies.filter((d) => !counts(d)),
  };
}

/** An entry of `behindLatest` with why it is late, or null when no version it misses changed the package. Without the dates or the changelog it is late: nothing proves the contrary. */
function judge({ have, latest, ...dependency }, { times, source, now }) {
  const unchanged = unchangedIn(source?.changelog ?? "");
  const changed = (version) => !unchanged.includes(version);
  const missed = times === null ? [] : [latest, ...missedVersions(have, { version: latest, times })];
  if (missed.length > 0 && !missed.some(changed)) return null;
  return { ...dependency, have, latest, family: source?.family ?? null, ...lateSince(have, { version: latest, times: times ?? {}, changed }, now) };
}

/**
 * What is late on npm: `{ late, unread, skipped }`. A late dependency has its `scope`, its `latest`, its `family` and what `lateSince` says of the versions that
 * changed it: `since`, `days`, `grace` and `overdue`. A `family` or a changelog that cannot be read is no reason to be `unread`.
 */
export async function lateDependencies(dependencies, { npm = NPM, now = Date.now() } = {}) {
  const readDates = onceByName(npm.dates);
  const { behind, unread, skipped } = await behindLatest(dependencies, {}, { latest: npm.latest, dates: readDates });
  const [dates, sources] = await Promise.all([readAll(namesOf(behind), readDates), readAll(namesOf(behind), npm.source ?? (() => null))]);
  const late = behind.map((d) => judge(d, { times: dates[d.package], source: sources[d.package], now })).filter(Boolean);
  const undated = Object.keys(dates).filter((name) => dates[name] === null);
  return { late, unread: [...unread, ...undated].sort(byCodePoint), skipped };
}

/** What the command prints for a checkout. */
export async function report(root, options) {
  return { graceDays: GRACE_DAYS, ...(await lateDependencies(await dependenciesIn(checkout(root)), options)) };
}

/** The exit code of « something is overdue »: not 1, which node gives for any crash. */
export const OVERDUE = 10;

/** `OVERDUE` when something is: a check needs no JSON. What npm did not answer for never fails it. */
export const exitCodeOf = ({ late }) => (late.some(({ overdue }) => overdue) ? OVERDUE : 0);

async function main([root = "."]) {
  try {
    const answer = await report(root);
    console.log(JSON.stringify(answer, null, 2));
    return exitCodeOf(answer);
  } catch (error) {
    console.error(error.message);
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(await main(process.argv.slice(2)));
