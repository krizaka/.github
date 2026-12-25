#!/usr/bin/env node
// WHY   A warning nobody acts on is useless (krizaka-internal#8172): a @krizaka update that nothing will land by itself gets a ticket.
// WHAT  Each day, for each repository of release-consumers.json, at most one ticket in krizaka-internal, on the board in Next. It opens when a
//       bump pull request that may break (a major, a 0.x minor) has been open for the days of grace, or when a pull request holds work, so the
//       robot does not touch it any more, and a newer version is held back. It names every late package with both versions and the pull requests,
//       is refreshed in place, and closes when the repository is up to date. What is late is krizaka-late.mjs's answer, the delay too.
// HOW   node scripts/krizaka-late-issues.mjs [--apply]      without --apply: says what it would do, writes nothing
//       GH_TOKEN reads the repositories and their pull requests; TICKETS_TOKEN writes the tickets (issues: write on krizaka-internal) and
//       the board (organization projects: write). Run by .github/workflows/conformance.yml.
// OWNER krizaka/.github (lane platform). Tests: tests/krizaka-late-issues.test.mjs.
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { liveSnapshot } from "./conformance-live.mjs";
import { INTERNAL } from "./conformance-issues.mjs";
import { readJson } from "./conformance-registry.mjs";
import { compareVersions, daysSince, GRACE_DAYS } from "./conformance-versions.mjs";
import { dependenciesIn, lateDependencies, NPM, onceByName } from "./krizaka-late.mjs";
import { bumpPullRequests, isBreaking } from "./krizaka-release.mjs";

/** The board « Krizaka Board » (organisation project), and the column a team takes its work from. */
export const BOARD = 6;
const NEXT = "Next";
const ORG = "krizaka";
const TICKETS = `repos/${ORG}/${INTERNAL}/issues`;
const MARKER = "<!-- krizaka-late:";
const markerOf = (repo) => `${MARKER}${repo} -->`;
const titleOf = (repo) => `${repo} · chore(deps): move to the latest @krizaka packages`;

/** Does a pull request hold work while a version of its own leg, newer than what it carries, is out? The robot leaves it as it is. */
function isHeldBack({ work, scope, moves }, late) {
  const missing = ({ package: name, have, latest }) => isBreaking(have, latest) === (scope === "breaking") && compareVersions(moves[name] ?? have, latest) < 0;
  return work && late.some(missing);
}

const needsHands = (pull, late, now) => isHeldBack(pull, late) || (pull.scope === "breaking" && daysSince(pull.created, now) >= GRACE_DAYS);

/** The text of the ticket. It holds no count of days: it changes only when a version or a pull request does. */
export function bodyOf(repo, late, pulls) {
  const rows = late.map((d) => `| \`${d.folder}\` | ${d.package} | ${d.have} | ${d.latest} | ${d.since?.slice(0, 10) ?? "just out"} |`);
  const links = pulls.map(({ url, scope, work }) => `- ${url}: ${scope === "breaking" ? "may break (a major or a 0.x minor), never merged by itself" : "patches and minors"}${work ? "; it holds work, the robot does not touch it" : ""}`);
  const manifests = [...new Set(late.map(({ folder }) => (folder === "." ? "package.json" : `${folder}/package.json`)))];
  return [
    markerOf(repo),
    "## Problem",
    `\`${repo}\` is behind the @krizaka packages, and no robot can finish the move: an update may break and has waited, or a pull request holds work.`,
    ["| Folder | Package | Here | Published | Late since |", "|---|---|---|---|---|", ...rows].join("\n"),
    "## Design",
    `Migrate on the open pull request, with the package's changelog; its branch is no longer rebuilt once it has a commit made by hand:\n\n${links.join("\n") || "- No pull request is open: run « Bump @krizaka packages » in the repository."}`,
    "Admin: none, a version move.\nArchitecture: none, a version move.",
    "## Done when",
    `- When the lockfiles of \`${repo}\` are read on main, then no @krizaka package is behind npm (\`node scripts/krizaka-late.mjs <checkout>\` of krizaka/.github answers an empty \`late\`).`,
    "## Touches",
    manifests.map((path) => `- ${path}, and the lockfile that serves it`).join("\n"),
    "This text is written again every day by krizaka/.github (`scripts/krizaka-late-issues.mjs`), which closes the ticket when the repository is up to date.",
  ].join("\n\n");
}

/** Its repository, the product that owns it (products.json) and its lane: a product that is an app has its own. */
export function labelsOf(repo, products) {
  const product = products.find(({ repos }) => repos.some(({ name }) => name === repo));
  const lane = product?.kind === "app" ? product.id : "platform";
  return [`repo:${repo}`, `product:${product?.id ?? "platform"}`, `lane:${lane}`, "type:chore"];
}

/** What to do with the ticket of a repository: `{ action: open | update | keep | close, number?, title?, body? }`, or null for nothing. */
export function planTicket({ repo, late, unread, pulls, existing, now }) {
  if (late.length === 0) return existing && unread.length === 0 ? { action: "close", number: existing.number } : null;
  if (!existing && !pulls.some((pull) => needsHands(pull, late, now))) return null;
  const text = { title: titleOf(repo), body: bodyOf(repo, late, pulls) };
  if (!existing) return { action: "open", ...text };
  const same = existing.title === text.title && existing.body.trim() === text.body;
  return { action: same ? "keep" : "update", number: existing.number, ...text };
}

/** The open tickets this script wrote, `{ repo: { number, node, title, body } }`: found by their marker, the oldest first. */
function openTickets(run) {
  const jq = `.[]|select(.pull_request|not)|select((.body//"")|startswith("${MARKER}"))|{number,node:.node_id,title,body}`;
  const lines = run("gh", ["api", `${TICKETS}?state=open&sort=created&direction=desc&per_page=100`, "--paginate", "--jq", jq]);
  const tickets = lines.split("\n").filter(Boolean).map((line) => JSON.parse(line)).sort((a, b) => b.number - a.number);
  return Object.fromEntries(tickets.map((ticket) => [ticket.body.slice(MARKER.length, ticket.body.indexOf(" -->")), ticket]));
}

const ON_BOARD = `query($org:String!,$board:Int!,$issue:ID!){
  organization(login:$org){projectV2(number:$board){id field(name:"Status"){... on ProjectV2SingleSelectField{id options{id name}}}}}
  node(id:$issue){... on Issue{projectItems(first:20){nodes{id project{number} status:fieldValueByName(name:"Status"){... on ProjectV2ItemFieldSingleSelectValue{name}}}}}}}`;
const ADD = "mutation($project:ID!,$issue:ID!){addProjectV2ItemById(input:{projectId:$project,contentId:$issue}){item{id}}}";
const MOVE = "mutation($project:ID!,$item:ID!,$field:ID!,$option:String!){updateProjectV2ItemFieldValue(input:{projectId:$project,itemId:$item,fieldId:$field,value:{singleSelectOptionId:$option}}){clientMutationId}}";

/** Puts a ticket in Next while no one has taken it: a card with no column, or the Backlog where the board puts a new issue. */
function placeInNext(issue, run) {
  const ask = (query, variables) => {
    const flags = Object.entries(variables).flatMap(([name, value]) => [typeof value === "number" ? "-F" : "-f", `${name}=${value}`]);
    return JSON.parse(run("gh", ["api", "graphql", "-f", `query=${query}`, ...flags])).data;
  };
  const { organization, node } = ask(ON_BOARD, { org: ORG, board: BOARD, issue });
  const { id: project, field } = organization.projectV2;
  const card = node.projectItems.nodes.find((item) => item.project.number === BOARD);
  if (card?.status && card.status.name !== "Backlog") return;
  const item = card?.id ?? ask(ADD, { project, issue }).addProjectV2ItemById.item.id;
  ask(MOVE, { project, item, field: field.id, option: field.options.find(({ name }) => name === NEXT).id });
}

/** Does what `planTicket` decided; `run` is the command runner that may write. */
function carryOut(step, { repo, existing, run }) {
  const text = () => ["-f", `title=${step.title}`, "-f", `body=${step.body}`];
  if (step.action === "close") {
    run("gh", ["api", "-X", "PATCH", `${TICKETS}/${step.number}`, "-f", "state=closed", "-f", "state_reason=completed"]);
    return;
  }
  if (step.action === "update") run("gh", ["api", "-X", "PATCH", `${TICKETS}/${step.number}`, ...text()]);
  const open = () => {
    const labels = labelsOf(repo, readJson("products.json").products).flatMap((label) => ["-f", `labels[]=${label}`]);
    return JSON.parse(run("gh", ["api", "-X", "POST", TICKETS, ...text(), ...labels, "--jq", "{number,node:.node_id,url:.html_url}"]));
  };
  placeInNext(step.action === "open" ? open().node : existing.node, run);
}

/**
 * One pass over the repositories. `read(repo)` gives a snapshot (`{ paths, read, error? }`), `run` reads GitHub and `write` changes it. A
 * repository that cannot be read, or whose ticket cannot be written, is named and fails the pass at its end; the others are still tended.
 */
export async function tendTickets({ repositories, read, npm, run, write = run, now = Date.now(), apply = false, log = console.log }) {
  const tickets = openTickets(write);
  let code = 0;
  for (const repo of repositories) {
    try {
      const snapshot = await read(repo);
      if (snapshot.error) throw new Error(snapshot.error);
      const { late, unread } = await lateDependencies(await dependenciesIn(snapshot), { npm, now });
      const pulls = late.length > 0 ? bumpPullRequests({ repo, base: "main", run }) : [];
      const step = planTicket({ repo, late, unread, pulls, existing: tickets[repo] ?? null, now });
      if (!step) continue;
      const ticket = step.number ? `#${step.number}` : "a ticket";
      log(`${repo}: ${apply ? "" : "would "}${step.action} ${ticket}`);
      if (apply) carryOut(step, { repo, existing: tickets[repo], run: write });
    } catch (error) {
      log(`::error::${repo}: ${error.message}`);
      code = 1;
    }
  }
  return code;
}

/** The GitHub CLI with a token of its own, absolute path (Sonar S4036). */
const ghWith = (token) => (_command, args) => execFileSync("/usr/bin/gh", args, { encoding: "utf8", env: { ...process.env, GH_TOKEN: token }, stdio: ["ignore", "pipe", "inherit"] }).trim();

async function main(argv) {
  const { repos } = readJson("orchestration/release-consumers.json");
  return tendTickets({
    repositories: Object.keys(repos),
    read: (name) => liveSnapshot({ name }),
    npm: { latest: onceByName(NPM.latest), dates: onceByName(NPM.dates) },
    run: ghWith(process.env.GH_TOKEN),
    write: ghWith(process.env.TICKETS_TOKEN),
    apply: argv.includes("--apply"),
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(await main(process.argv.slice(2)));
