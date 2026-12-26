#!/usr/bin/env node
// WHY   A warning nobody acts on is useless (krizaka-internal#8172): a @krizaka update that nothing will land by itself gets a ticket.
// WHAT  Each day, for each repository of release-consumers.json, at most one open ticket in krizaka-internal, on the board in Next. It opens
//       when a late package waits for a person: overdue with no pull request, a pull request open for the days of grace, or one that holds work
//       and misses a newer version. It names every late package with both versions, is refreshed in place, and closes when only moves that the
//       robot lands by itself remain. Closed while a package it names still waits, at the same version, the same ticket opens again; for any other
//       work a new one opens: a ticket that a merged pull request cites is never taken again (krizaka-internal#8184). A second ticket is
//       closed as a duplicate of the oldest; the one of a repository that left the list, or that the list excuses (`withoutTicket`), is closed with a
//       line that says why. What is late, and the delay, are krizaka-late.mjs's; the text and the decision krizaka-late-ticket.mjs's.
// HOW   node scripts/krizaka-late-issues.mjs [--apply]      without --apply: says what it would do, writes nothing
//       GH_TOKEN reads the repositories and their pull requests; TICKETS_TOKEN writes the tickets (issues: write on krizaka-internal) and
//       the board (organization projects: write). Run by .github/workflows/conformance.yml, one run at a time.
// OWNER krizaka/.github (lane platform). Tests: tests/krizaka-late-issues.test.mjs.
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { INTERNAL } from "./conformance-issues.mjs";
import { liveSnapshot } from "./conformance-live.mjs";
import { readJson } from "./conformance-registry.mjs";
import { dependenciesIn, lateDependencies, NPM, onceByName } from "./krizaka-late.mjs";
import { labelsOf, marksIn, namesOneOf, planTicket, repoMarkedIn, touchesOf, withPart } from "./krizaka-late-ticket.mjs";
import { bumpPullRequests } from "./krizaka-release.mjs";

/** The board « Krizaka Board » (organisation project), and the column a team takes its work from. */
export const BOARD = 6;
const NEXT = "Next";
const ORG = "krizaka";
const TICKETS = `repos/${ORG}/${INTERNAL}/issues`;

/** The tickets of a query that carry a mark, those closed as a duplicate left out: `[{ number, node, body, repo }]`, the oldest first. */
function markedTickets(query, run) {
  const jq = `.[]|select(.pull_request|not)|select(.state_reason!="duplicate")|select((.body//"")|contains("krizaka-late:"))|{number,node:.node_id,body}`;
  const lines = run("gh", ["api", `${TICKETS}?${query}&per_page=100`, "--paginate", "--jq", jq]);
  const tickets = lines.split("\n").filter(Boolean).map((line) => JSON.parse(line)).sort((a, b) => a.number - b.number);
  return tickets.map((ticket) => ({ ...ticket, repo: repoMarkedIn(ticket.body) })).filter(({ repo }) => repo !== null);
}

/** The newest closed ticket of a repository for the same work, or undefined: it opens again rather than a second one. */
const closedFor = (waiting, repo, run) =>
  markedTickets(new URLSearchParams({ state: "closed", labels: `repo:${repo}` }), run).findLast((ticket) => ticket.repo === repo && namesOneOf(ticket.body, repo, waiting));

const ON_BOARD = `query($org:String!,$board:Int!,$issue:ID!){
  organization(login:$org){projectV2(number:$board){id field(name:"Status"){... on ProjectV2SingleSelectField{id options{id name}}}}}
  node(id:$issue){... on Issue{projectItems(first:20){nodes{id project{number} status:fieldValueByName(name:"Status"){... on ProjectV2ItemFieldSingleSelectValue{name}}}}}}}`;
const ADD = "mutation($project:ID!,$issue:ID!){addProjectV2ItemById(input:{projectId:$project,contentId:$issue}){item{id}}}";
const MOVE = "mutation($project:ID!,$item:ID!,$field:ID!,$option:String!){updateProjectV2ItemFieldValue(input:{projectId:$project,itemId:$item,fieldId:$field,value:{singleSelectOptionId:$option}}){clientMutationId}}";

const DUPLICATE = "mutation($issue:ID!,$oldest:ID!){closeIssue(input:{issueId:$issue,stateReason:DUPLICATE,duplicateIssueId:$oldest}){clientMutationId}}";

/** One GraphQL request of the runner that may write. */
function ask(run, query, variables) {
  const flags = Object.entries(variables).flatMap(([name, value]) => [typeof value === "number" ? "-F" : "-f", `${name}=${value}`]);
  return JSON.parse(run("gh", ["api", "graphql", "-f", `query=${query}`, ...flags])).data;
}

/** Puts a ticket in Next while no one has taken it: a card with no column, or the Backlog where the board puts a new issue. One that `opens` again goes there from any column. */
function placeInNext(issue, run, opens = false) {
  const { organization, node } = ask(run, ON_BOARD, { org: ORG, board: BOARD, issue });
  const { id: project, field } = organization.projectV2;
  const card = node.projectItems.nodes.find((item) => item.project.number === BOARD);
  if (!opens && card?.status && card.status.name !== "Backlog") return;
  const item = card?.id ?? ask(run, ADD, { project, issue }).addProjectV2ItemById.item.id;
  ask(run, MOVE, { project, item, field: field.id, option: field.options.find(({ name }) => name === NEXT).id });
}

const close = (run, number, reason) => run("gh", ["api", "-X", "PATCH", `${TICKETS}/${number}`, "-f", "state=closed", "-f", `state_reason=${reason}`]);

/** Closes a ticket that has no object any more, with a line that says why. */
function closeWith(why, number, run) {
  run("gh", ["api", "-X", "POST", `${TICKETS}/${number}/comments`, "-f", `body=${why}`]);
  close(run, number, "not_planned");
}

/** Writes the robot's part in the text the ticket has now, not the one read when the pass began: what a person wrote in between stays. */
function writePart({ number, body: before }, { repo, part, run, fields = [] }) {
  const { body } = JSON.parse(run("gh", ["api", `${TICKETS}/${number}`, "--jq", '{body:(.body//"")}']));
  if (marksIn(body, repo) < marksIn(before, repo)) throw new Error(`#${number} lost a mark of the robot during the run: nothing is written in it`);
  run("gh", ["api", "-X", "PATCH", `${TICKETS}/${number}`, ...fields, "-f", `body=${withPart(body, repo, part)}`]);
}

function openTicket({ title, body }, repo, run) {
  const labels = labelsOf(repo, readJson("products.json").products).flatMap((label) => ["-f", `labels[]=${label}`]);
  return JSON.parse(run("gh", ["api", "-X", "POST", TICKETS, "-f", `title=${title}`, "-f", `body=${body}`, ...labels, "--jq", "{number,node:.node_id,url:.html_url}"]));
}

/** What each decision of `planTicket` does; `run` is the command runner that may write, `ticket` the one it is about. */
const DEEDS = {
  open: (step, { repo, run }) => placeInNext(openTicket(step, repo, run).node, run),
  reopen: ({ part }, { repo, run, ticket }) => {
    writePart(ticket, { repo, part, run, fields: ["-f", "state=open", "-f", "state_reason=reopened"] });
    placeInNext(ticket.node, run, true);
  },
  update: ({ part }, { repo, run, ticket }) => {
    writePart(ticket, { repo, part, run });
    placeInNext(ticket.node, run);
  },
  keep: (_step, { run, ticket }) => placeInNext(ticket.node, run),
  excuse: (_step, { run, ticket, excused }) => closeWith(`This repository has no ticket for its late packages (\`withoutTicket\` of \`orchestration/release-consumers.json\`, krizaka/.github). ${excused}`, ticket.number, run),
  close: (_step, { run, ticket }) => close(run, ticket.number, "completed"),
};

/** The bump workflow a repository has: `none`, `outdated` when the version it pins catches nothing up, or `current`. */
async function receiverOf(snapshot) {
  const call = /uses: *krizaka\/([\w.-]+)\/\.github\/workflows\/(bump-krizaka\.yml)@([\w.-]+)/.exec(await snapshot.workflows());
  if (!call) return "none";
  const [, holder, file, pin] = call;
  const pinned = await snapshot.reusable(holder, file, pin);
  return pinned?.includes("--with-latest") ? "current" : "outdated";
}

/** What the decision needs to know of a repository. An error when it cannot be read: nothing is decided on half a repository. */
async function stateOf(repo, { read, npm, run, now }) {
  const snapshot = await read(repo);
  if (snapshot.error) throw new Error(snapshot.error);
  const dependencies = await dependenciesIn(snapshot);
  const { late, unread } = await lateDependencies(dependencies, { npm, now });
  return {
    late,
    unread,
    pulls: late.length > 0 ? bumpPullRequests({ repo, base: "main", run }) : [],
    receiver: await receiverOf(snapshot),
    touches: touchesOf(dependencies, snapshot.paths),
  };
}

/** A second ticket of the same repository is closed as a duplicate of the oldest. */
const endDuplicate = (oldest, write) => ({ number, node }) => ({
  says: `close #${number} as a duplicate of #${oldest.number}`,
  does: () => ask(write, DUPLICATE, { issue: node, oldest: oldest.node }),
});

/** The end of the ticket of a repository that is not on the list any more. */
function endOfUnlisted(repo, { number }, write) {
  const why = `\`${repo}\` left the list of the repositories that depend on a @krizaka package (\`orchestration/release-consumers.json\` of krizaka/.github): it installs none any more, or it is archived.`;
  return { says: `close #${number}: the repository left the list`, does: () => closeWith(why, number, write) };
}

/** What stays said of a repository the list excuses: its late packages, and the reason. */
function excuseOf(late, excused) {
  const moves = new Set(late.map((d) => `${d.package} ${d.have} → ${d.latest}`));
  return { says: `late, excused from a ticket: ${[...moves].join(", ")}. ${excused}` };
}

/** The steps of one repository, `[{ says, does? }]`: its second tickets first, then its own. One without `does` only says something. */
async function stepsOf(repo, { tickets, listed, reason, excused, write, ...reading }) {
  const [oldest, ...extra] = tickets;
  const steps = extra.map(endDuplicate(oldest, write));
  if (!listed) return [...steps, endOfUnlisted(repo, oldest, write)];
  const state = await stateOf(repo, reading);
  if (excused && state.late.length > 0) steps.push(excuseOf(state.late, excused));
  const step = planTicket({ repo, existing: oldest ?? null, now: reading.now, reason, excused, ...state });
  if (!step) return steps;
  const ticket = step.action === "open" ? closedFor(step.waiting, repo, write) : oldest;
  const action = step.action === "open" && ticket ? "reopen" : step.action;
  const name = ticket ? `#${ticket.number}` : "a ticket";
  steps.push({ says: `${action} ${name}`, does: () => DEEDS[action](step, { repo, ticket, excused, run: write }) });
  return steps;
}

/** A mark that names no repository is a typing error: its ticket is somebody's, so it is named and left as it is. */
function assertKnown(repo, known, tickets) {
  const names = tickets.map(({ number }) => `#${number}`).join(", ");
  if (!known.includes(repo)) throw new Error(`${names} has the mark of a repository that is not in repos.json: correct the name in the mark`);
}

/**
 * One pass over the repositories of the list and those that still have a ticket. `read(repo)` gives a snapshot; `reasons` says why a repository has no
 * bump workflow, `excused` why it has no ticket; `known` are the names a mark may hold. `run` reads GitHub and `write` changes it. A repository that
 * cannot be read, or whose ticket cannot be written, is named and fails the pass at its end; the others are still tended.
 */
export async function tendTickets({ repositories, known = repositories, reasons = {}, excused = {}, read, npm, run, write = run, now = Date.now(), apply = false, log = console.log }) {
  const open = Object.groupBy(markedTickets("state=open", write), ({ repo }) => repo);
  let code = 0;
  for (const repo of new Set([...repositories, ...Object.keys(open)])) {
    const tickets = open[repo] ?? [];
    try {
      assertKnown(repo, [...known, ...repositories], tickets);
      for (const { says, does } of await stepsOf(repo, { tickets, listed: repositories.includes(repo), reason: reasons[repo], excused: excused[repo], read, npm, run, write, now })) {
        log(`${repo}: ${does && !apply ? "would " : ""}${says}`);
        if (apply) does?.();
      }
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
  const { repos, withoutReceiver, withoutTicket } = readJson("orchestration/release-consumers.json");
  return tendTickets({
    repositories: Object.keys(repos),
    known: readJson("repos.json").repositories.map(({ name }) => name),
    reasons: withoutReceiver,
    excused: withoutTicket,
    read: (name) => liveSnapshot({ name }),
    npm: { latest: onceByName(NPM.latest), dates: onceByName(NPM.dates) },
    run: ghWith(process.env.GH_TOKEN),
    write: ghWith(process.env.TICKETS_TOKEN),
    apply: argv.includes("--apply"),
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(await main(process.argv.slice(2)));
