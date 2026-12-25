#!/usr/bin/env node
// WHY   A warning nobody acts on is useless (krizaka-internal#8172): a @krizaka update that nothing will land by itself gets a ticket.
// WHAT  Each day, for each repository of release-consumers.json, at most one open ticket in krizaka-internal, on the board in Next. It opens
//       when a late package waits for a person: overdue with no pull request, a pull request open for the days of grace, or one that holds work
//       and misses a newer version. It names every late package with both versions, is refreshed in place, and closes when only moves that the
//       robot lands by itself remain. A second ticket is closed as a duplicate of the oldest; the one of a repository that left the list is
//       closed with a line that says why. What is late, and the delay, are krizaka-late.mjs's; the text and the decision krizaka-late-ticket.mjs's.
// HOW   node scripts/krizaka-late-issues.mjs [--apply]      without --apply: says what it would do, writes nothing
//       GH_TOKEN reads the repositories and their pull requests; TICKETS_TOKEN writes the tickets (issues: write on krizaka-internal) and
//       the board (organization projects: write). Run by .github/workflows/conformance.yml, one run at a time.
// OWNER krizaka/.github (lane platform). Tests: tests/krizaka-late-issues.test.mjs.
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { callsOf } from "./conformance-checks.mjs";
import { INTERNAL } from "./conformance-issues.mjs";
import { liveSnapshot } from "./conformance-live.mjs";
import { readJson } from "./conformance-registry.mjs";
import { dependenciesIn, lateDependencies, NPM, onceByName } from "./krizaka-late.mjs";
import { labelsOf, planTicket, repoMarkedIn, touchesOf } from "./krizaka-late-ticket.mjs";
import { bumpPullRequests } from "./krizaka-release.mjs";

/** The board « Krizaka Board » (organisation project), and the column a team takes its work from. */
export const BOARD = 6;
const NEXT = "Next";
const ORG = "krizaka";
const TICKETS = `repos/${ORG}/${INTERNAL}/issues`;
const RECEIVER = "bump-krizaka.yml";

/** The open tickets that carry a mark, `{ repo: [{ number, node, body }] }`, the oldest first. */
function openTickets(run) {
  const jq = `.[]|select(.pull_request|not)|select((.body//"")|contains("krizaka-late:"))|{number,node:.node_id,body}`;
  const lines = run("gh", ["api", `${TICKETS}?state=open&per_page=100`, "--paginate", "--jq", jq]);
  const tickets = lines.split("\n").filter(Boolean).map((line) => JSON.parse(line)).sort((a, b) => a.number - b.number);
  const marked = tickets.map((ticket) => ({ ...ticket, repo: repoMarkedIn(ticket.body) })).filter(({ repo }) => repo !== null);
  return Object.groupBy(marked, ({ repo }) => repo);
}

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

/** Puts a ticket in Next while no one has taken it: a card with no column, or the Backlog where the board puts a new issue. */
function placeInNext(issue, run) {
  const { organization, node } = ask(run, ON_BOARD, { org: ORG, board: BOARD, issue });
  const { id: project, field } = organization.projectV2;
  const card = node.projectItems.nodes.find((item) => item.project.number === BOARD);
  if (card?.status && card.status.name !== "Backlog") return;
  const item = card?.id ?? ask(run, ADD, { project, issue }).addProjectV2ItemById.item.id;
  ask(run, MOVE, { project, item, field: field.id, option: field.options.find(({ name }) => name === NEXT).id });
}

const closed = (run, number, reason) => run("gh", ["api", "-X", "PATCH", `${TICKETS}/${number}`, "-f", "state=closed", "-f", `state_reason=${reason}`]);

/** Does what `planTicket` decided; `run` is the command runner that may write. */
function carryOut(step, { repo, existing, run }) {
  if (step.action === "close") {
    closed(run, step.number, "completed");
    return;
  }
  if (step.action === "update") run("gh", ["api", "-X", "PATCH", `${TICKETS}/${step.number}`, "-f", `body=${step.body}`]);
  const open = () => {
    const labels = labelsOf(repo, readJson("products.json").products).flatMap((label) => ["-f", `labels[]=${label}`]);
    return JSON.parse(run("gh", ["api", "-X", "POST", TICKETS, "-f", `title=${step.title}`, "-f", `body=${step.body}`, ...labels, "--jq", "{number,node:.node_id,url:.html_url}"]));
  };
  placeInNext(step.action === "open" ? open().node : existing.node, run);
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
    receiver: callsOf(await snapshot.workflows()).has(RECEIVER),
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
  const does = () => {
    write("gh", ["api", "-X", "POST", `${TICKETS}/${number}/comments`, "-f", `body=${why}`]);
    closed(write, number, "not_planned");
  };
  return { says: `close #${number}: the repository left the list`, does };
}

/** The steps of one repository, `[{ says, does }]`: its second tickets first, then its own. */
async function stepsOf(repo, { tickets, listed, reason, write, ...reading }) {
  const [oldest, ...extra] = tickets;
  const steps = extra.map(endDuplicate(oldest, write));
  if (!listed) return [...steps, endOfUnlisted(repo, oldest, write)];
  const existing = oldest ?? null;
  const step = planTicket({ repo, existing, now: reading.now, reason, ...(await stateOf(repo, reading)) });
  const ticket = step?.number ? `#${step.number}` : "a ticket";
  if (step) steps.push({ says: `${step.action} ${ticket}`, does: () => carryOut(step, { repo, existing, run: write }) });
  return steps;
}

/**
 * One pass over the repositories of the list and those that still have a ticket. `read(repo)` gives a snapshot, `reasons` why a repository has no
 * bump workflow, `run` reads GitHub and `write` changes it. A repository that cannot be read, or whose ticket cannot be written, is named and
 * fails the pass at its end; the others are still tended.
 */
export async function tendTickets({ repositories, reasons = {}, read, npm, run, write = run, now = Date.now(), apply = false, log = console.log }) {
  const tickets = openTickets(write);
  let code = 0;
  for (const repo of new Set([...repositories, ...Object.keys(tickets)])) {
    try {
      for (const { says, does } of await stepsOf(repo, { tickets: tickets[repo] ?? [], listed: repositories.includes(repo), reason: reasons[repo], read, npm, run, write, now })) {
        log(`${repo}: ${apply ? "" : "would "}${says}`);
        if (apply) does();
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
  const { repos, withoutReceiver } = readJson("orchestration/release-consumers.json");
  return tendTickets({
    repositories: Object.keys(repos),
    reasons: withoutReceiver,
    read: (name) => liveSnapshot({ name }),
    npm: { latest: onceByName(NPM.latest), dates: onceByName(NPM.dates) },
    run: ghWith(process.env.GH_TOKEN),
    write: ghWith(process.env.TICKETS_TOKEN),
    apply: argv.includes("--apply"),
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(await main(process.argv.slice(2)));
