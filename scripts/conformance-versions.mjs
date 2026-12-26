// Are the family versions current? (krizaka-internal#879) What a version comparison is, how long a repository has to follow a release, and
// the Java family: the krizaka-parent / krizaka-bom versions of a root pom.xml against the latest release of krizaka-java. The @krizaka/*
// npm packages are read and judged by krizaka-late.mjs (krizaka-internal#8172), with the comparison and the delays below. A repository is
// behind when the first version after its own has been out for its days of grace: the bump never happened.
const VERSION = /(\d{1,9})\.(\d{1,9})\.(\d{1,9})([\w.+-]*)/;
const DAY = 86_400_000;

/** Is it a plain `x.y.z`, neither a range, a tag nor a pre-release? */
export const isPlainVersion = (version) => /^\d+\.\d+\.\d+$/.test(version ?? "");

/** How many days a repository has to follow a release: the one delay of the organisation, with that of a new major below. */
export const GRACE_DAYS = 3;
/** How many days it has to follow a new major, from its first version: a migration is work (krizaka-internal#8367). */
export const MAJOR_GRACE_DAYS = 14;

/** Code-unit order (Sonar S2871). */
const byName = (a, b) => Number(a.name > b.name) - Number(a.name < b.name);

/** A release outranks any pre-release tag; two tags compare as text. */
function comparePreRelease(a, b) {
  if (a === b) return 0;
  if (a === "") return 1;
  if (b === "") return -1;
  return a < b ? -1 : 1;
}

/** The order of two versions, by number. */
export function compareVersions(a, b) {
  const pa = VERSION.exec(a);
  const pb = VERSION.exec(b);
  for (let i = 1; i <= 3; i++) if (Number(pa[i]) !== Number(pb[i])) return Number(pa[i]) - Number(pb[i]);
  return comparePreRelease(pa[4], pb[4]);
}

/** The Java family pins of a pom.xml: krizaka-parent, krizaka-bom (literal or through a property), `krizaka.version`. */
export function mavenPins(pom) {
  const props = Object.fromEntries([...pom.matchAll(/<([\w.-]+\.version)>([^<]+)<\/\1>/g)].map((m) => [m[1], m[2].trim()]));
  const resolve = (v) => {
    const ref = /^\$\{([\w.-]+)\}$/.exec(v.trim());
    const value = ref ? props[ref[1]] : v.trim();
    return value && isPlainVersion(value) ? value : null;
  };
  const out = new Map();
  for (const m of pom.matchAll(/<artifactId>(krizaka-parent|krizaka-bom)<\/artifactId>\s*<version>([^<]+)<\/version>/g)) {
    const have = resolve(m[2]);
    if (have) out.set(m[1], have);
  }
  if (!out.has("krizaka-bom") && props["krizaka.version"] && isPlainVersion(props["krizaka.version"])) out.set("krizaka-bom", props["krizaka.version"]);
  return [...out].map(([name, have]) => ({ name, have })).sort(byName);
}

/** The versions published after `have`, up to `version` (`times`, `{ version: ISO date }`). */
export const missedVersions = (have, { version, times }) => Object.keys(times).filter((v) => isPlainVersion(v) && compareVersions(v, have) > 0 && compareVersions(v, version) <= 0);

/** The first of some ISO dates, null without any. */
const firstDate = (dates) => dates.filter(Boolean).sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? null;

const majorOf = (version) => Number(VERSION.exec(version)[1]);

/** The whole days between an ISO date and `now` (milliseconds). */
export const daysSince = (date, now) => Math.floor((now - Date.parse(date)) / DAY);

/** Late since the first of these missed versions, which have `grace` days. */
function lateFor(versions, times, grace, now) {
  const since = firstDate(versions.map((v) => times[v]));
  const days = since === null ? 0 : daysSince(since, now);
  return { since, days, grace, overdue: days >= grace };
}

/**
 * Since when `have` is late on `version`: `since` (null when no date is known), the whole `days` since then, the days of `grace` and `overdue` once
 * they have passed. What is missed inside its own major and a newer major have each their delay: the answer is the one nearest its end, or furthest past it.
 * `changed(version)`: did that version change anything? One that did not makes nothing late.
 */
export function lateSince(have, { version, times, changed = () => true }, now) {
  const missed = missedVersions(have, { version, times }).filter(changed);
  const isNewerMajor = (v) => majorOf(v) > majorOf(have);
  const graceOf = (v) => (isNewerMajor(v) ? MAJOR_GRACE_DAYS : GRACE_DAYS);
  if (missed.length === 0) return lateFor([], times, graceOf(version), now);
  const legs = [...Map.groupBy(missed, graceOf)].map(([grace, versions]) => lateFor(versions, times, grace, now));
  return legs.toSorted((a, b) => b.days - b.grace - (a.days - a.grace))[0];
}

/** The Java pins behind `release` (latestJava: `{ version, times }`, or null when it was not read). */
export function lateJava(pins, release, now) {
  const behind = release ? pins.filter(({ have }) => compareVersions(have, release.version) < 0) : [];
  return behind.map((pin) => ({ ...pin, latest: release.version, ...lateSince(pin.have, release, now) }));
}

const distinct = (values) => [...new Set(values)];
/** Between the versions one row holds of a family. */
export const HAVE_SEPARATOR = " / ";

/** One row for late packages said together: `{ name, have, latest, folders, since, days }`. */
function rowOf(late, name) {
  const have = distinct(late.map((d) => d.have)).sort(compareVersions).join(HAVE_SEPARATOR);
  return { name, have, latest: late[0].latest, folders: distinct(late.map((d) => d.folder)), since: firstDate(late.map((d) => d.since)), days: Math.max(...late.map((d) => d.days)) };
}

/**
 * The late packages as a text names them, for the matrix, the tickets and their reasons. The packages of one repository have one version
 * (krizaka-internal#8366): when several are late on the same one, the family is one row under the repository's name. Any other package is a row by itself.
 */
export function rowsOf(late) {
  const nameOf = (d) => d.name ?? d.package;
  const families = Map.groupBy(late.filter((d) => d.family), (d) => d.family);
  const isWhole = (all) => distinct(all.map(nameOf)).length > 1 && distinct(all.map((d) => d.latest)).length === 1;
  const whole = new Map([...families].filter(([, all]) => isWhole(all)));
  const groups = Map.groupBy(late, (d) => (whole.has(d.family) ? d.family : d));
  return [...groups.values()].map((all) => rowOf(all, whole.has(all[0].family) ? all[0].family : nameOf(all[0])));
}

/** `name have → latest` of each late package or family, each said once: the same one in many folders is one move. */
export const movesOf = (late) => distinct(rowsOf(late).map((row) => `${row.name} ${row.have} → ${row.latest}`)).join(", ");

/** Green when nothing is late; the reason names each late version, the folder it is in and what is published. */
export function versionsVerdict(late) {
  if (late.length === 0) return { ok: true, why: "" };
  const place = ({ folders }) => (folders.some((folder) => folder && folder !== ".") ? ` in ${folders.join(", ")}` : "");
  const list = rowsOf(late).map((p) => `${p.name} ${p.have} < ${p.latest}${place(p)} (published ${p.days} days ago)`).join(", ");
  return { ok: false, why: `the bump never landed: ${list}` };
}

/** The versions section of the matrix: per repository, what it pins and what is behind. */
export function renderVersions(byRepo) {
  const lines = ["| repo | family versions | behind |", "|---|---|---|"];
  for (const [repo, { pins, behind: late, excused }] of Object.entries(byRepo)) {
    if (pins.length === 0) continue;
    const have = pins.map((p) => `${p.name} ${p.have}`).join(", ");
    const why = excused ? ` (no ticket: ${excused})` : "";
    const lateText = late.length > 0 ? `${movesOf(late)}${why}` : "current";
    lines.push(`| ${repo} | ${have} | ${lateText} |`);
  }
  return lines.join("\n");
}

let javaFamily;
/** The latest release of krizaka-java and the date of each, read once per run: krizaka-parent and krizaka-bom are released together (one version, ADR-021). */
export function latestJava(api) {
  javaFamily ??= readJavaReleases(api);
  return javaFamily;
}

async function readJavaReleases(api) {
  const releases = ((await api("/repos/krizaka/krizaka-java/releases?per_page=50")) ?? []).filter((r) => !r.draft && !r.prerelease);
  const times = Object.fromEntries(releases.map((r) => [String(r.tag_name).replace(/^\D+/, ""), r.published_at]).filter(([v]) => isPlainVersion(v)));
  const version = Object.keys(times).sort(compareVersions).at(-1);
  return version ? { version, times } : null;
}
