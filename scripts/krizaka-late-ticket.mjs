// WHY   What the ticket of a late repository says, and when it opens and closes, is a decision, apart from GitHub (krizaka-internal#8172).
// WHAT  `planTicket` decides: open, update, keep or close. The robot's own part of the text is between two marks (`markOf`, `endOf`): a ticket
//       written by a person that holds the first mark is adopted, and everything outside the marks stays as the person wrote it.
// HOW   Imported by scripts/krizaka-late-issues.mjs. No network, no clock of its own. Tests: tests/krizaka-late-issues.test.mjs.
// OWNER krizaka/.github (lane platform).
import { dirname } from "node:path/posix";
import { byCodePoint } from "./conformance-basics.mjs";
import { compareVersions, daysSince, GRACE_DAYS } from "./conformance-versions.mjs";
import { isLockfile } from "./krizaka-late.mjs";
import { isBreaking } from "./krizaka-release.mjs";

export const markOf = (repo) => `<!-- krizaka-late:${repo} -->`;
export const endOf = (repo) => `<!-- /krizaka-late:${repo} -->`;
const MARK = /^<!-- krizaka-late:([\w.-]+) -->$/;
const titleOf = (repo) => `${repo} · fix(deps): every @krizaka package is at its latest version`;

const linesOf = (body) => body.replaceAll("\r\n", "\n").split("\n"); // GitHub's web editor writes \r\n

/** The lines of a body, a code block's own left empty: a text that shows a mark there does not carry it. */
function spokenLines(body) {
  let code = false;
  return linesOf(body).map((line) => {
    const fence = line.trimStart().startsWith("```");
    if (fence) code = !code;
    return fence || code ? "" : line.trim();
  });
}

/** The repository whose mark a body carries, alone on its line, wherever it is; null without one. */
export const repoMarkedIn = (body) => spokenLines(body).map((line) => MARK.exec(line)?.[1]).find(Boolean) ?? null;

/** The body with the robot's part replaced. Without the end mark only the first one is replaced: a person's text is never cut. */
export function withPart(body, repo, part) {
  const lines = linesOf(body);
  const spoken = spokenLines(body);
  const start = spoken.indexOf(markOf(repo));
  const end = spoken.indexOf(endOf(repo), start);
  return [...lines.slice(0, start), part, ...lines.slice(Math.max(start, end) + 1)].join("\n");
}

const legOf = ({ have, latest }) => (isBreaking(have, latest) ? "breaking" : "wave");

/** Does the pull request hold work, so the robot leaves it as it is, while a version newer than the one it carries is out? */
const isHeldBack = ({ work, moves }, { package: name, have, latest }) => work && compareVersions(moves[name] ?? have, latest) < 0;

/** Does a late package wait for a person? Its pull request is held back, or open for the days of grace; or it is overdue and has none. */
function needsHands(late, pulls, now) {
  const mine = pulls.filter(({ scope }) => scope === legOf(late));
  if (mine.length === 0) return late.overdue;
  return mine.some((pull) => isHeldBack(pull, late) || daysSince(pull.created, now) >= GRACE_DAYS);
}

function pullLine({ url, scope, work }) {
  const kind = scope === "breaking" ? "may break (a major or a 0.x minor), never merged by itself" : "patches and minors, merged by itself once green";
  return `- ${url}: ${kind}${work ? "; it holds work, the robot does not touch it" : ""}`;
}

/** What brings the moves: the robot's pull requests, a run of its workflow, or a person when the repository has none (`reason`, from the list). */
function wayOut({ pulls, receiver, reason }) {
  if (pulls.length > 0) return `The robot's pull requests:\n\n${pulls.map(pullLine).join("\n")}`;
  if (receiver) return "The robot has no pull request open: run « Bump @krizaka packages » in the repository, or move the versions by hand.";
  return `The repository has no bump workflow, so no robot moves them. ${reason ?? "Add it from `workflow-templates/bump-krizaka.yml` of krizaka/.github, or move the versions by hand."}`;
}

/** The robot's part of the text. It holds no count of days: it changes only when a version or a pull request does. It starts with a heading, so it closes the section above it. */
export function partOf(repo, state) {
  const rows = state.late.map((d) => `| \`${d.folder}\` | ${d.package} | ${d.have} | ${d.latest} | ${d.since?.slice(0, 10) ?? "just out"} |`);
  return [
    `${markOf(repo)}\n## What is late today`,
    ["| Folder | Package | Here | Published | Late since |", "|---|---|---|---|---|", ...rows].join("\n"),
    wayOut(state),
    `This part is written again every day by krizaka/.github (\`scripts/krizaka-late-issues.mjs\`); the rest of the text is left alone. The ticket closes by itself once only moves that the robot lands remain.\n${endOf(repo)}`,
  ].join("\n\n");
}

/** The lockfiles that serve a folder: the nearest ones, going up. */
function servedBy(folder, lockfiles) {
  const here = lockfiles.filter((path) => dirname(path) === folder);
  return here.length > 0 || folder === "." ? here : servedBy(dirname(folder), lockfiles);
}

/** What a move changes: the folders that install a @krizaka package (the root: its manifest) and the lockfiles that serve them. A path inside a listed folder is not said twice. */
export function touchesOf(dependencies, paths) {
  const folders = [...new Set(dependencies.map(({ folder }) => folder))];
  const lockfiles = paths.filter(isLockfile);
  const all = [...new Set(folders.flatMap((folder) => [folder === "." ? "package.json" : `${folder}/`, ...servedBy(folder, lockfiles)]))];
  return all.filter((path) => !all.some((other) => other !== path && other.endsWith("/") && path.startsWith(other))).sort(byCodePoint);
}

/** The text of a new ticket: the robot's part, then the form a team is launched on (Goal, Done when, Touches with one bare path per line). */
function bodyOf(repo, state) {
  const touches = state.touches.map((path) => `- ${path}`).join("\n");
  const form = `## Problem

\`${repo}\` runs on old versions of our own libraries, and no robot can finish the move by itself: a move may break and waits for a person, a pull request holds work or is stuck, or none was opened. The table above says which.

## Goal

\`${repo}\` runs on the latest published version of every @krizaka package it depends on.

## Design

- One pull request. The changelog of each package that moves by a major or a 0.x minor is read first, and what it asks is done in the same change.
- The robot's open pull requests that this one covers are closed as replaced; or the work goes on one of them: the robot no longer rebuilds its branch once it has a commit made by hand.

## Out of scope

- New features of the libraries that nobody asked for.
- An old copy that comes only through another package: it is named in the pull request, with the package that holds it.

## Done when

- When every lockfile of the repository is compared with npm (\`node scripts/krizaka-late.mjs <checkout>\` of krizaka/.github), then no @krizaka package that a manifest names is behind.
- When a package moved by a major or a 0.x minor, then the pull request says what its changelog asked and where it was done.
- When the repository's own lint, types and unit tests run, then they are green.

## Touches

${touches}`;
  return `${partOf(repo, state)}\n\n${form}`;
}

/** Its repository, the product that owns it (products.json) and its lane: a product that is an app has its own. */
export function labelsOf(repo, products) {
  const product = products.find(({ repos }) => repos.some(({ name }) => name === repo));
  const lane = product?.kind === "app" ? product.id : "platform";
  return [`repo:${repo}`, `product:${product?.id ?? "platform"}`, `lane:${lane}`, "type:fix"];
}

/**
 * What to do with the ticket of a repository, or null for nothing: `{ action: "open", title, body }`, `{ action: "update" | "keep", number, body }`
 * or `{ action: "close", number }`. `receiver`: the repository has the bump workflow, without it no move lands by itself.
 */
export function planTicket({ repo, existing, now, ...state }) {
  const { late, unread, pulls, receiver } = state;
  const waits = (d) => needsHands(d, pulls, now);
  const landsByItself = (d) => receiver && legOf(d) === "wave" && !waits(d);
  if (late.every(landsByItself)) return existing && unread.length === 0 ? { action: "close", number: existing.number } : null;
  if (!existing) return late.some(waits) ? { action: "open", title: titleOf(repo), body: bodyOf(repo, state) } : null;
  const body = withPart(existing.body, repo, partOf(repo, state));
  const same = body.trim() === linesOf(existing.body).join("\n").trim();
  return { action: same ? "keep" : "update", number: existing.number, body };
}
