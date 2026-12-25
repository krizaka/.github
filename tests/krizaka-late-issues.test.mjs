// The ticket of an update nobody takes (krizaka-internal#8172): one per repository, in Next, refreshed, closed when the repository is up to date.
// Every command is injected: no test reaches GitHub or npm.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { bodyOf, BOARD, labelsOf, planTicket, tendTickets } from "../scripts/krizaka-late-issues.mjs";

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-25T06:00:00Z");
const ago = (days) => new Date(NOW - days * DAY).toISOString();

const lateUi = { folder: "apps/mobile", package: "@krizaka/ui", range: "^4.0.0", have: "4.3.0", latest: "5.12.0", since: ago(42), days: 42, overdue: true };
const lateFonts = { folder: ".", package: "@krizaka/fonts", range: "^0.5.3", have: "0.5.3", latest: "0.5.4", since: ago(9), days: 9, overdue: true };
const breaking = (more = {}) => ({ number: 7, url: "https://github.com/krizaka/shop/pull/7", scope: "breaking", created: ago(4), work: false, moves: { "@krizaka/ui": "5.12.0" }, ...more });
const wave = (more = {}) => ({ number: 8, url: "https://github.com/krizaka/shop/pull/8", scope: "wave", created: ago(1), work: false, moves: { "@krizaka/fonts": "0.5.4" }, ...more });
const plan = (more) => planTicket({ repo: "shop", late: [lateUi, lateFonts], unread: [], pulls: [], existing: null, now: NOW, ...more });

describe("when an update gets its ticket", () => {
  it("opens it for an update that may break and is open for three days, not before", () => {
    assert.equal(plan({ pulls: [breaking({ created: ago(3) })] }).action, "open");
    assert.equal(plan({ pulls: [breaking({ created: ago(2.9) })] }), null);
  });
  it("opens it at once when work holds a pull request back from a newer version, not while it carries every one", () => {
    assert.equal(plan({ pulls: [wave({ work: true, moves: { "@krizaka/fonts": "0.5.2" } })] }).action, "open");
    assert.equal(plan({ pulls: [wave({ work: true, moves: {} })] }).action, "open");
    assert.equal(plan({ pulls: [wave({ work: true })] }), null);
    assert.equal(plan({ pulls: [wave({ moves: { "@krizaka/fonts": "0.5.2" } })] }), null, "without work the robot rebuilds it");
    assert.equal(plan({ pulls: [breaking({ created: ago(1), work: true })] }), null, "a migration that has everything goes on");
  });
  it("opens none for a repository without such a pull request: CI and the daily rule have it", () => {
    assert.equal(plan({ pulls: [] }), null);
    assert.equal(plan({ pulls: [wave({ created: ago(9) })] }), null);
  });
  it("names the packages, both versions, the folder and the pull request", () => {
    const { title, body } = plan({ pulls: [breaking()] });
    assert.equal(title, "shop · chore(deps): move to the latest @krizaka packages");
    assert.match(body, /\| `apps\/mobile` \| @krizaka\/ui \| 4\.3\.0 \| 5\.12\.0 \| 2026-11-13 \|/);
    assert.match(body, /https:\/\/github\.com\/krizaka\/shop\/pull\/7/);
    for (const section of ["## Problem", "## Design", "## Done when", "## Touches", "Admin: none", "Architecture: none"]) assert.ok(body.includes(section), section);
  });
});

describe("one ticket, and its end", () => {
  const existing = { number: 42, node: "I_42", title: "shop · chore(deps): move to the latest @krizaka packages", body: bodyOf("shop", [lateUi, lateFonts], [breaking()]) };

  it("keeps the ticket when nothing changed, a day later too, and refreshes it when something did", () => {
    assert.equal(plan({ existing, pulls: [breaking()], now: NOW + DAY, late: [{ ...lateUi, days: 43 }, { ...lateFonts, days: 10 }] }).action, "keep");
    const update = plan({ existing, pulls: [breaking({ url: "https://github.com/krizaka/shop/pull/9", number: 9 })] });
    assert.deepEqual([update.action, update.number], ["update", 42]);
  });
  it("keeps it while the repository is late, even without a pull request any more", () => {
    assert.deepEqual([plan({ existing }).action, plan({ existing }).number], ["update", 42]);
  });
  it("closes it once the repository is up to date, never on an answer npm did not give", () => {
    assert.deepEqual(plan({ existing, late: [] }), { action: "close", number: 42 });
    assert.equal(plan({ existing, late: [], unread: ["@krizaka/ui"] }), null);
    assert.equal(plan({ late: [] }), null);
  });
  it("is filed under the product that owns the repository", () => {
    const products = [{ id: "sovkora", kind: "app", repos: [{ name: "sovkora" }] }, { id: "ts", kind: "library", repos: [{ name: "krizaka-ts" }] }];
    assert.deepEqual(labelsOf("sovkora", products), ["repo:sovkora", "product:sovkora", "lane:sovkora", "type:chore"]);
    assert.deepEqual(labelsOf("krizaka-ts", products), ["repo:krizaka-ts", "product:ts", "lane:platform", "type:chore"]);
    assert.deepEqual(labelsOf("new", products), ["repo:new", "product:platform", "lane:platform", "type:chore"]);
  });
});

/** GitHub in memory, behind the `gh` commands: the pull requests of one repository, the tickets of krizaka-internal and the board. */
function github({ pulls = [], commits = {} }) {
  const state = { issues: [], board: new Map(), writes: [] };
  const value = (args, name) => args.find((a) => a.startsWith(`${name}=`))?.slice(name.length + 1);
  const graphql = (args) => {
    const query = value(args, "query");
    if (query.includes("addProjectV2ItemById")) {
      state.board.set(value(args, "issue"), null);
      return { data: { addProjectV2ItemById: { item: { id: `item-${value(args, "issue")}` } } } };
    }
    if (query.includes("updateProjectV2ItemFieldValue")) {
      state.board.set(value(args, "item").replace("item-", ""), value(args, "option"));
      return { data: {} };
    }
    const issue = value(args, "issue");
    const nodes = state.board.has(issue) ? [{ id: `item-${issue}`, project: { number: BOARD }, status: state.board.get(issue) && { name: state.board.get(issue) } }] : [];
    const options = ["Backlog", "Next", "In progress"].map((name) => ({ id: name, name }));
    return { data: { organization: { projectV2: { id: "board", field: { id: "status", options } } }, node: { projectItems: { nodes } } } };
  };
  const write = (args) => {
    const [, , method, path] = args;
    const input = Object.fromEntries(args.filter((a) => /^(title|body|state|state_reason)=/.test(a)).map((a) => [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)]));
    state.writes.push(`${method} ${path}`);
    if (method === "POST") {
      const number = state.issues.length + 1;
      state.issues.push({ number, node: `I_${number}`, state: "open", labels: args.filter((a) => a.startsWith("labels[]=")).map((a) => a.slice(9)), ...input });
      return { number, node: `I_${number}`, url: `https://github.com/krizaka/krizaka-internal/issues/${number}` };
    }
    return Object.assign(state.issues.find((i) => path.endsWith(`/${i.number}`)), input);
  };
  const run = (command, args) => {
    assert.equal(command, "gh");
    const path = args.find((arg) => arg.startsWith("repos/")) ?? "";
    if (args[1] === "graphql") return JSON.stringify(graphql(args));
    if (args[1] === "-X") return JSON.stringify(write(args));
    if (path.includes("/pulls?")) return JSON.stringify(pulls);
    if (path.includes("/compare/")) return (commits[/\.\.\.(\w+)/.exec(path)[1]] ?? []).map((c) => JSON.stringify(c)).join("\n");
    if (path.includes("krizaka-internal/issues?")) return state.issues.filter((i) => i.state === "open").map(({ number, node, title, body }) => JSON.stringify({ number, node, title, body })).join("\n");
    throw new Error(`unexpected gh ${args.join(" ")}`);
  };
  return { state, run };
}

const lock = (version) => JSON.stringify({ lockfileVersion: 3, packages: { "": { dependencies: { "@krizaka/ui": `^${version}` } }, "node_modules/@krizaka/ui": { version } } });
const npm = { latest: async () => "5.12.0", dates: async () => ({ "4.3.0": ago(80), "5.12.0": ago(9) }) };
const snapshot = (version) => async (name) => ({ name, paths: ["package-lock.json"], read: async (path) => (path === "package-lock.json" ? lock(version) : null) });
const robotCommit = { parents: 1, message: "chore(deps): breaking @krizaka/ui 5.12.0", authored: "t", committed: "t", by: "krizaka-agents[bot]", verified: false };
const stale = { number: 7, url: "https://github.com/krizaka/shop/pull/7", head: "deps/krizaka-breaking", sha: "abc", from: "krizaka/shop", title: "chore(deps): breaking @krizaka/ui 5.12.0", created: ago(5) };
const quiet = () => {};

describe("the daily pass", () => {
  it("opens one ticket in Next, never a second, puts it back in Next from the Backlog only, and closes it when the repository is up to date", async () => {
    const { state, run } = github({ pulls: [stale], commits: { abc: [robotCommit] } });
    const pass = (version) => tendTickets({ repositories: ["shop"], read: snapshot(version), npm, run, now: NOW, apply: true, log: quiet });
    assert.equal(await pass("4.3.0"), 0);
    assert.equal(await pass("4.3.0"), 0);
    assert.deepEqual(state.issues.map((i) => [i.state, i.title]), [["open", "shop · chore(deps): move to the latest @krizaka packages"]]);
    assert.deepEqual(state.writes, ["POST repos/krizaka/krizaka-internal/issues"]);
    assert.equal(state.board.get("I_1"), "Next");
    state.board.set("I_1", "Backlog");
    await pass("4.3.0");
    assert.equal(state.board.get("I_1"), "Next");
    state.board.set("I_1", "In progress");
    await pass("4.3.0");
    assert.equal(state.board.get("I_1"), "In progress");
    await pass("5.12.0");
    assert.deepEqual([state.issues[0].state, state.issues[0].state_reason], ["closed", "completed"]);
  });
  it("goes on with the oldest when two exist for one repository, and leaves the other", async () => {
    const { state, run } = github({ pulls: [stale], commits: { abc: [robotCommit] } });
    const twin = (number) => ({ number, node: `I_${number}`, state: "open", title: "by hand", body: "<!-- krizaka-late:shop -->\nold" });
    state.issues.push(twin(1), twin(2));
    await tendTickets({ repositories: ["shop"], read: snapshot("4.3.0"), npm, run, now: NOW, apply: true, log: quiet });
    assert.deepEqual(state.writes, ["PATCH repos/krizaka/krizaka-internal/issues/1"]);
  });
  it("writes nothing without --apply, and says what it would do", async () => {
    const { state, run } = github({ pulls: [stale], commits: { abc: [robotCommit] } });
    const said = [];
    await tendTickets({ repositories: ["shop"], read: snapshot("4.3.0"), npm, run, now: NOW, apply: false, log: (line) => said.push(line) });
    assert.deepEqual(state.writes, []);
    assert.deepEqual(state.issues, []);
    assert.deepEqual(said, ["shop: would open a ticket"]);
  });
  it("goes on after a repository it cannot read, and fails at the end", async () => {
    const { state, run } = github({ pulls: [stale], commits: { abc: [robotCommit] } });
    const read = (name) => (name === "gone" ? Promise.resolve({ name, error: "502" }) : snapshot("4.3.0")(name));
    assert.equal(await tendTickets({ repositories: ["gone", "shop"], read, npm, run, now: NOW, apply: true, log: quiet }), 1);
    assert.equal(state.issues.length, 1);
  });
  it("ignores a pull request of a fork and any other branch", async () => {
    const { state, run } = github({ pulls: [{ ...stale, from: "someone/shop" }, { ...stale, head: "feat/x" }], commits: { abc: [robotCommit] } });
    await tendTickets({ repositories: ["shop"], read: snapshot("4.3.0"), npm, run, now: NOW, apply: true, log: quiet });
    assert.deepEqual(state.issues, []);
  });
});

describe("the daily workflow", () => {
  const workflow = readFileSync(new URL("../.github/workflows/conformance.yml", import.meta.url), "utf8");
  const job = workflow.slice(workflow.indexOf("\n  late:"));

  it("checks the list and tends the tickets, never on a pull request", () => {
    assert.match(job, /if: \$\{\{ github\.event_name != 'pull_request' \}\}/);
    assert.match(job, /node scripts\/gen-release-consumers\.mjs --check/);
    assert.match(job, /node scripts\/krizaka-late-issues\.mjs --apply/);
    assert.match(job, /node scripts\/red-run-issue\.mjs --guard release-consumers /, "a stale list has its one issue");
  });
  it("reads the repositories with one token and writes the tickets with another, which reaches krizaka-internal only", () => {
    const [read, write] = job.split("- id: ").filter((step) => /^(read|write)\n/.test(step));
    assert.doesNotMatch(read, /: write/);
    assert.match(write, /repositories: krizaka-internal\n/);
    assert.match(write, /permission-issues: write/);
    assert.match(write, /permission-organization-projects: write/);
  });
});
