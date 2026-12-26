// The ticket of an update nobody takes (krizaka-internal#8172): one per repository, in Next, refreshed, closed when the repository is up to date.
// Every command is injected: no test reaches GitHub or npm.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { snapshotOf } from "../scripts/conformance-registry.mjs";
import { BOARD, tendTickets } from "../scripts/krizaka-late-issues.mjs";
import { endOf, labelsOf, markOf, namesOneOf, planTicket, repoMarkedIn, touchesOf, withPart } from "../scripts/krizaka-late-ticket.mjs";

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-25T06:00:00Z");
const ago = (days) => new Date(NOW - days * DAY).toISOString();

const lateUi = { folder: "apps/mobile", package: "@krizaka/ui", range: "^4.0.0", have: "4.3.0", scope: "breaking", latest: "5.12.0", since: ago(42), days: 42, grace: 14, overdue: true };
const lateFonts = { folder: ".", package: "@krizaka/fonts", range: "^0.5.3", have: "0.5.3", scope: "wave", latest: "0.5.4", since: ago(9), days: 9, grace: 3, overdue: true };
const recent = (late) => ({ ...late, since: ago(1), days: 1, overdue: false });
const breaking = (more = {}) => ({ number: 7, url: "https://github.com/krizaka/shop/pull/7", scope: "breaking", created: ago(4), work: false, moves: { "@krizaka/ui": "5.12.0" }, ...more });
const wave = (more = {}) => ({ number: 8, url: "https://github.com/krizaka/shop/pull/8", scope: "wave", created: ago(1), work: false, moves: { "@krizaka/fonts": "0.5.4" }, ...more });
const touches = ["apps/mobile/", "package.json", "pnpm-lock.yaml"];
const plan = (more) => planTicket({ repo: "shop", late: [lateUi, lateFonts], unread: [], pulls: [], receiver: "current", touches, existing: null, now: NOW, ...more });

describe("when an update gets its ticket", () => {
  it("opens it for an update that may break and is open for three days, not before", () => {
    assert.equal(plan({ late: [lateUi], pulls: [breaking({ created: ago(3) })] }).action, "open");
    assert.equal(plan({ late: [lateUi], pulls: [breaking({ created: ago(2.9) })] }), null);
  });
  it("leaves a new major its own delay, whatever the age of its pull request", () => {
    const major = (days) => ({ ...lateUi, since: ago(days), days, overdue: days >= 14 });
    assert.equal(plan({ late: [major(13)], pulls: [breaking({ created: ago(13) })] }), null);
    assert.equal(plan({ late: [major(14)], pulls: [breaking({ created: ago(14) })] }).action, "open");
  });
  it("opens it for a repository that is overdue with no pull request, patches included, not during the grace", () => {
    assert.equal(plan({ late: [lateFonts] }).action, "open");
    assert.equal(plan({ late: [lateUi], pulls: [wave()] }).action, "open", "the other leg's pull request does not carry it");
    assert.equal(plan({ late: [recent(lateUi), recent(lateFonts)] }), null);
  });
  it("opens it for a pull request of patches that has not landed in three days, not while the robot is at it", () => {
    assert.equal(plan({ late: [lateFonts], pulls: [wave({ created: ago(3) })] }).action, "open");
    assert.equal(plan({ late: [lateFonts], pulls: [wave()] }), null);
  });
  it("opens it at once when work holds a pull request back from a newer version, not while it carries every one", () => {
    const held = (more) => plan({ late: [recent(lateFonts)], pulls: [wave(more)] });
    assert.equal(held({ work: true, moves: { "@krizaka/fonts": "0.5.2" } }).action, "open");
    assert.equal(held({ work: true, moves: {} }).action, "open");
    assert.equal(held({ work: true }), null);
    assert.equal(held({ moves: { "@krizaka/fonts": "0.5.2" } }), null, "without work the robot rebuilds it");
    assert.equal(plan({ late: [lateUi], pulls: [breaking({ created: ago(1), work: true })] }), null, "a migration that has everything goes on");
  });
  it("names the packages, both versions, the folder and the pull request", () => {
    const { title, body } = plan({ pulls: [breaking()] });
    assert.equal(title, "shop · fix(deps): every @krizaka package is at its latest version");
    assert.match(body, /\| `apps\/mobile` \| @krizaka\/ui \| 4\.3\.0 \| 5\.12\.0 \| 2026-11-13 \| 14 \| https:\/\/github\.com\/krizaka\/shop\/pull\/7 \|/);
  });
  it("says three days for a minor and fourteen for the major, each with the pull request that answers it (krizaka-internal#8421)", () => {
    const minor = { ...lateUi, scope: "wave", latest: "4.9.0", since: ago(4), days: 4, grace: 3 };
    const row = (body, version) => body.split("\n").find((line) => line.includes(`| ${version} |`));
    const { body } = plan({ late: [minor, lateUi], pulls: [breaking(), wave()] });
    assert.match(row(body, "4.9.0"), /\| 4\.3\.0 \| 4\.9\.0 \| 2026-12-21 \| 3 \| \S+\/pull\/8 \|$/);
    assert.match(row(body, "5.12.0"), /\| 4\.3\.0 \| 5\.12\.0 \| 2026-11-13 \| 14 \| \S+\/pull\/7 \|$/);
    assert.match(row(plan({ late: [minor, lateUi], pulls: [breaking()] }).body, "4.9.0"), /\| 3 \| none \|$/);
  });
  it("names a family that is late as a whole once, with both versions, whatever the number of its packages", () => {
    const late = Array.from({ length: 20 }, (_, i) => ({ ...lateUi, package: `@krizaka/part-${i}`, family: "krizaka-ui", folder: i === 0 ? "." : "apps/mobile" }));
    const { body } = plan({ late });
    assert.match(body, /\| `\.`, `apps\/mobile` \| krizaka-ui \| 4\.3\.0 \| 5\.12\.0 \| 2026-11-13 \|/);
    assert.doesNotMatch(body, /@krizaka\/part-/);
  });
  it("says what to do without a pull request: run the workflow, or why the repository has none", () => {
    assert.match(plan({}).body, /run its bump workflow with `\{\}`/);
    assert.match(plan({ receiver: "outdated" }).body, /catches nothing up.*Move its pin/);
    assert.match(plan({ receiver: "none" }).body, /has no bump workflow.*workflow-templates\/bump-krizaka\.yml/);
    assert.match(plan({ receiver: "none", reason: "A person moves them with the migration." }).body, /has no bump workflow.*A person moves them with the migration\./);
  });
});

describe("a ticket the factory launches a team on", () => {
  const { body } = plan({ pulls: [breaking(), wave({ work: true })] });
  const section = (name) => body.split(/^## /m).find((part) => part.startsWith(`${name}\n`))?.split("\n").slice(1).filter(Boolean);

  it("has the sections of the form, and under Touches one bare path per line", () => {
    for (const name of ["Problem", "Goal", "Design", "Out of scope", "Done when", "Touches"]) assert.ok(section(name)?.length > 0, name);
    assert.deepEqual(section("Touches"), ["- apps/mobile/", "- package.json", "- pnpm-lock.yaml"]);
  });
  it("has Done-when lines a team can prove before the merge, on its own machine", () => {
    for (const line of section("Done when")) assert.match(line, /^- When .+, then .+\.$/);
    assert.doesNotMatch(section("Done when").join("\n"), /merge|on main|live|journey|visual/i);
  });
  it("touches the folders that install the packages and the lockfiles that serve them, each once", () => {
    const at = (...folders) => folders.map((folder) => ({ folder }));
    assert.deepEqual(touchesOf(at(".", "apps/web"), ["pnpm-lock.yaml", "README.md"]), ["apps/web/", "package.json", "pnpm-lock.yaml"]);
    assert.deepEqual(touchesOf(at("apps/a", "apps/a/e2e", "tools/x"), ["apps/a/pnpm-lock.yaml", "tools/package-lock.json", "package-lock.json"]), ["apps/a/", "tools/package-lock.json", "tools/x/"]);
  });
});

describe("one ticket, and its end", () => {
  const opened = plan({ pulls: [breaking()] });
  const existing = { number: 42, node: "I_42", body: opened.body };

  it("keeps the ticket when nothing changed, a day later too, and refreshes it when something did", () => {
    assert.equal(plan({ existing, pulls: [breaking()], now: NOW + DAY, late: [{ ...lateUi, days: 43 }, { ...lateFonts, days: 10 }] }).action, "keep");
    const update = plan({ existing, pulls: [breaking({ url: "https://github.com/krizaka/shop/pull/9", number: 9 })] });
    assert.deepEqual([update.action, update.number], ["update", 42]);
    assert.match(update.part, /pull\/9/);
    assert.doesNotMatch(update.part, /pull\/7/);
  });
  it("closes it once the repository is up to date, never on an answer npm did not give", () => {
    assert.deepEqual(plan({ existing, late: [] }), { action: "close", number: 42 });
    assert.equal(plan({ existing, late: [], unread: ["@krizaka/ui"] }), null);
    assert.equal(plan({ late: [] }), null);
  });
  it("closes it when only moves that the robot lands by itself remain", () => {
    assert.deepEqual(plan({ existing, late: [lateFonts], pulls: [wave()] }), { action: "close", number: 42 });
    assert.deepEqual(plan({ existing, late: [recent(lateFonts)] }), { action: "close", number: 42 });
    assert.equal(plan({ existing, late: [lateFonts], pulls: [wave()], unread: ["@krizaka/ui"] }), null);
  });
  it("keeps it while a move may break, is stuck, is held back, or has no robot to land it", () => {
    const open = (more) => assert.equal(plan({ existing, ...more }).action, "update", JSON.stringify(more));
    open({ late: [recent(lateUi)] });
    open({ late: [lateFonts], pulls: [wave({ created: ago(3) })] });
    open({ late: [lateFonts], pulls: [wave({ work: true, moves: {} })] });
    open({ late: [recent(lateFonts)], receiver: "none" });
  });
  it("is filed under the product that owns the repository", () => {
    const products = [{ id: "sovkora", kind: "app", repos: [{ name: "sovkora" }] }, { id: "ts", kind: "library", repos: [{ name: "krizaka-ts" }] }];
    assert.deepEqual(labelsOf("sovkora", products), ["repo:sovkora", "product:sovkora", "lane:sovkora", "type:fix"]);
    assert.deepEqual(labelsOf("krizaka-ts", products), ["repo:krizaka-ts", "product:ts", "lane:platform", "type:fix"]);
    assert.deepEqual(labelsOf("new", products), ["repo:new", "product:platform", "lane:platform", "type:fix"]);
  });
});

describe("a ticket written by a person", () => {
  const text = ["## Problem", "", "Shop runs on old versions.", "", "## Done when", "", "- When X, then Y.", "", "## Touches", "", "- apps/", ""].join("\n");
  const adopted = (body) => {
    const step = plan({ existing: { number: 5, node: "I_5", body } });
    return { ...step, body: withPart(body, "shop", step.part) };
  };

  it("is adopted by its mark: the robot writes between its two marks and leaves the rest as it is", () => {
    const first = adopted(`${markOf("shop")}\n${endOf("shop")}\n\n${text}`);
    assert.deepEqual([first.action, first.number, first.title], ["update", 5, undefined]);
    assert.ok(first.body.endsWith(`${endOf("shop")}\n\n${text}`));
    assert.match(first.body, /@krizaka\/ui \| 4\.3\.0 \| 5\.12\.0/);
    assert.equal(adopted(first.body).action, "keep");
    assert.equal(adopted(first.body.replaceAll("\n", "\r\n")).action, "keep", "GitHub's web editor writes \\r\\n");
  });
  it("is found wherever the mark is, and loses nothing when the end mark is missing", () => {
    const { body } = adopted(`${text}\n${markOf("shop")}\nA note under it.`);
    assert.ok(body.startsWith(text));
    assert.ok(body.endsWith(`${endOf("shop")}\nA note under it.`));
  });
  it("is not taken for a ticket that only shows the mark: in a sentence or in a code block", () => {
    assert.equal(repoMarkedIn(`a\n  ${markOf("shop")} \r\nb`), "shop");
    assert.equal(repoMarkedIn(`Put \`${markOf("shop")}\` in the body.`), null);
    assert.equal(repoMarkedIn(`\`\`\`html\n${markOf("shop")}\n\`\`\`\n`), null);
    assert.equal(repoMarkedIn(`~~~\n${markOf("shop")}\n~~~`), null);
    assert.equal(repoMarkedIn(`\`\`\`\n~~~\n${markOf("shop")}\n\`\`\``), null, "another fence inside does not close the block");
    assert.equal(repoMarkedIn(`An example:\n\n    ${markOf("shop")}\n\n\t${markOf("shop")}`), null);
    assert.equal(repoMarkedIn(endOf("shop")), null);
  });
});

/** GitHub in memory, behind the `gh` commands: the pull requests of one repository, the tickets of krizaka-internal and the board. */
function github({ pulls = [], commits = {} }) {
  const state = { issues: [], board: new Map(), writes: [], said: [] };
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
    if (query.includes("closeIssue")) {
      state.writes.push(`duplicate ${issue} of ${value(args, "oldest")}`);
      Object.assign(state.issues.find((i) => i.node === issue), { state: "closed", state_reason: /stateReason:(\w+)/.exec(query)[1] });
      return { data: {} };
    }
    const options = ["Backlog", "Next", "In progress"].map((name) => ({ id: name, name }));
    return { data: { organization: { projectV2: { id: "board", field: { id: "status", options } } }, node: { projectItems: { nodes } } } };
  };
  const write = (args) => {
    const [, , method, path] = args;
    const input = Object.fromEntries(args.filter((a) => /^(title|body|state|state_reason)=/.test(a)).map((a) => [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)]));
    state.writes.push(`${method} ${path}`);
    if (path.endsWith("/comments")) {
      state.said.push(input.body);
      return {};
    }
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
    const single = /krizaka-internal\/issues\/(\d+)$/.exec(path);
    if (single) return JSON.stringify({ body: state.issues.find((i) => i.number === Number(single[1])).body });
    if (path.includes("krizaka-internal/issues?")) {
      const wanted = new URLSearchParams(path.split("?")[1]);
      const inList = (i) => i.state === wanted.get("state") && (!wanted.has("labels") || i.labels?.includes(wanted.get("labels")));
      const jq = args.at(-1);
      const kept = state.issues.filter(inList).filter((i) => !jq.includes('.state_reason!="duplicate"') || i.state_reason !== "duplicate");
      return kept.map(({ number, node, title, body }) => JSON.stringify({ number, node, title, body })).join("\n");
    }
    throw new Error(`unexpected gh ${args.join(" ")}`);
  };
  return { state, run };
}

const lock = (version) => JSON.stringify({ lockfileVersion: 3, packages: { "": { dependencies: { "@krizaka/ui": `^${version}` } }, "node_modules/@krizaka/ui": { version } } });
const npm = { latest: async () => "5.12.0", dates: async () => ({ "4.3.0": ago(80), "5.12.0": ago(19) }) };
const published = (latest) => ({ latest: async () => latest, dates: async () => ({ "4.3.0": ago(80), "5.12.0": ago(30), [latest]: ago(19) }) });
const files = (version) => ({ "package-lock.json": lock(version), ".github/workflows/bump.yml": "    uses: krizaka/.github/.github/workflows/bump-krizaka.yml@abc # main\n" });
const snapshot = (version) => async (name) => snapshotOf(name, "site", Object.keys(files(version)), async (path) => files(version)[path], { reusable: async () => "run: bump --with-latest" });
const robotCommit = { parents: 1, message: "chore(deps): breaking @krizaka/ui 5.12.0", authored: "t", committed: "t", by: "krizaka-agents[bot]", verified: false };
const stale = { number: 7, url: "https://github.com/krizaka/shop/pull/7", head: "deps/krizaka-breaking", sha: "abc", from: "krizaka/shop", title: "chore(deps): breaking @krizaka/ui 5.12.0", created: ago(5) };
const quiet = () => {};

describe("the same work as a closed ticket", () => {
  const row = (d) => `| \`${d.folder}\` | ${d.package} | ${d.have} | ${d.latest} | just out |`;
  const closed = (...lines) => ["The text of a person.", markOf("shop"), ...lines, endOf("shop")].join("\n");

  it("is a move written in the robot's part, by its package and its version here, wherever the folder and whatever was published then", () => {
    const body = closed(row(lateFonts), row({ ...lateUi, folder: "apps/web", latest: "5.0.0" }));
    assert.equal(namesOneOf(body, "shop", [lateUi]), true);
    assert.equal(namesOneOf(body.replaceAll("\n", "\r\n"), "shop", [lateUi]), true);
    assert.equal(namesOneOf(body, "shop", [{ ...lateUi, have: "4.3" }, { ...lateUi, package: "@krizaka/u" }]), false);
    assert.equal(namesOneOf(body, "shop", []), false);
  });
  it("is found under the name of its family too, at one of the versions the row holds", () => {
    const body = closed("| `.` | krizaka-ui | 4.2.0 / 4.3.0 | 5.0.0 | just out |");
    const ui = { ...lateUi, family: "krizaka-ui" };
    assert.equal(namesOneOf(body, "shop", [ui]), true);
    assert.equal(namesOneOf(body, "shop", [{ ...ui, have: "4.4.0" }]), false);
    assert.equal(namesOneOf(body, "shop", [{ ...ui, family: "krizaka-ts" }]), false);
    assert.equal(namesOneOf(body, "shop", [lateUi]), false);
  });
  it("is never read outside the robot's part, nor in a code block", () => {
    assert.equal(namesOneOf(`${row(lateUi)}\n${closed()}\n${row(lateUi)}`, "shop", [lateUi]), false);
    assert.equal(namesOneOf(closed("```", row(lateUi), "```"), "shop", [lateUi]), false);
    assert.equal(namesOneOf(closed(row(lateUi)), "other", [lateUi]), false);
    assert.equal(namesOneOf(closed(row(lateUi)).replace(endOf("shop"), "end"), "shop", [lateUi]), false);
  });
  it("counts only what waits for a person today: not a small update that the robot lands by itself", () => {
    const { waiting } = plan({ late: [lateUi, recent(lateFonts)], pulls: [breaking(), wave()] });
    assert.deepEqual(waiting.map((d) => d.package), ["@krizaka/ui"]);
  });
});

describe("the daily pass", () => {
  it("opens one ticket in Next, never a second, puts it back in Next from the Backlog only, and closes it when the repository is up to date", async () => {
    const { state, run } = github({ pulls: [stale], commits: { abc: [robotCommit] } });
    const pass = (version) => tendTickets({ repositories: ["shop"], read: snapshot(version), npm, run, now: NOW, apply: true, log: quiet });
    assert.equal(await pass("4.3.0"), 0);
    assert.equal(await pass("4.3.0"), 0);
    assert.deepEqual(state.issues.map((i) => [i.state, i.title]), [["open", "shop · fix(deps): every @krizaka package is at its latest version"]]);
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
  it("opens the same ticket again each time a person closes it while the same package stays late: five closings, one ticket", async () => {
    const { state, run } = github({ pulls: [stale], commits: { abc: [robotCommit] } });
    const pass = (latest = "5.12.0") => tendTickets({ repositories: ["shop"], read: snapshot("4.3.0"), npm: published(latest), run, now: NOW, apply: true, log: quiet });
    const text = "## Done when\n\n- When a person wrote this, then it stays.";
    state.issues.push({ number: 1, node: "I_1", state: "open", title: "by hand", labels: ["repo:shop"], body: `${markOf("shop")}\n${endOf("shop")}\n\n${text}` });
    await pass();
    for (let closing = 1; closing <= 5; closing++) {
      Object.assign(state.issues[0], { state: "closed", state_reason: closing % 2 ? "completed" : "not_planned" });
      state.board.set("I_1", "Done");
      await pass(closing === 5 ? "5.13.0" : "5.12.0");
      assert.deepEqual(state.issues.map((i) => [i.number, i.state]), [[1, "open"]], `closing ${closing}`);
      assert.equal(state.board.get("I_1"), "Next");
    }
    assert.ok(state.issues[0].body.endsWith(text));
    assert.match(state.issues[0].body, /\| 4\.3\.0 \| 5\.13\.0 \|/, "a newer release over the same late version is the same work");
  });
  it("opens a new ticket for a new release after the catch-up, and leaves the closed one as it is", async () => {
    const { state, run } = github({ pulls: [stale], commits: { abc: [robotCommit] } });
    const pass = (version, latest) => tendTickets({ repositories: ["shop"], read: snapshot(version), npm: published(latest), run, now: NOW, apply: true, log: quiet });
    await pass("4.3.0", "5.12.0");
    await pass("5.12.0", "5.12.0");
    const { body } = state.issues[0];
    await pass("5.12.0", "6.0.0");
    assert.deepEqual(state.issues.map((i) => [i.number, i.state]), [[1, "closed"], [2, "open"]]);
    assert.equal(state.issues[0].body, body);
    assert.equal(state.board.get("I_2"), "Next");
  });
  it("opens again the newest closed ticket of that repository, never one closed as a duplicate", async () => {
    const { state, run } = github({ pulls: [stale], commits: { abc: [robotCommit] } });
    const ended = (number, reason, repo = "shop") => ({ number, node: `I_${number}`, state: "closed", state_reason: reason, title: "t", labels: ["repo:shop"], body: `${markOf(repo)}\n| \`.\` | @krizaka/ui | 4.3.0 | 5.0.0 | just out |\n${endOf(repo)}` });
    state.issues.push(ended(1, "completed"), ended(2, "completed"), ended(3, "duplicate"), ended(4, "completed", "other"));
    state.issues[3].body += `\n${state.issues[1].body}`; // the ticket of another repository, which also quotes this one's part
    await tendTickets({ repositories: ["shop"], read: snapshot("4.3.0"), npm, run, now: NOW, apply: true, log: quiet });
    assert.deepEqual(state.issues.map((i) => i.state), ["closed", "open", "closed", "closed"]);
  });
  it("keeps what a person writes in the ticket during the run", async () => {
    const { state, run } = github({ pulls: [stale], commits: { abc: [robotCommit] } });
    state.issues.push({ number: 1, node: "I_1", state: "open", title: "t", body: `${markOf("shop")}\n${endOf("shop")}\n\nold` });
    const read = (name) => {
      state.issues[0].body = `A line added on top.\n${markOf("shop")}\n${endOf("shop")}\n\nnew`;
      return snapshot("4.3.0")(name);
    };
    assert.equal(await tendTickets({ repositories: ["shop"], read, npm, run, now: NOW, apply: true, log: quiet }), 0);
    assert.match(state.issues[0].body, /^A line added on top\.\n<!-- krizaka-late:shop -->\n## What is late today[\s\S]*\nnew$/);
  });
  it("writes nothing and says so when a mark is gone from the ticket at the time of the write", async () => {
    for (const left of ["no mark any more", `${markOf("shop")}\nno end`]) {
      const { state, run } = github({ pulls: [stale], commits: { abc: [robotCommit] } });
      state.issues.push({ number: 1, node: "I_1", state: "open", title: "t", body: `${markOf("shop")}\n${endOf("shop")}` });
      const read = (name) => {
        state.issues[0].body = left;
        return snapshot("4.3.0")(name);
      };
      const said = [];
      assert.equal(await tendTickets({ repositories: ["shop"], read, npm, run, now: NOW, apply: true, log: (line) => said.push(line) }), 1);
      assert.deepEqual(state.writes, []);
      assert.match(said.join("\n"), /::error::shop: #1 .*mark/);
    }
  });
  it("opens nothing for an excused repository, closes its ticket with the reason, and still says what is late", async () => {
    const { state, run } = github({});
    const excused = { shop: "Retired: nothing is built on it any more." };
    const said = [];
    const pass = () => tendTickets({ repositories: ["shop"], excused, read: snapshot("4.3.0"), npm, run, now: NOW, apply: true, log: (line) => said.push(line) });
    assert.equal(await pass(), 0);
    assert.deepEqual([state.issues, state.writes], [[], []]);
    assert.deepEqual(said, ["shop: late, excused from a ticket: @krizaka/ui 4.3.0 → 5.12.0. Retired: nothing is built on it any more."]);
    state.issues.push({ number: 1, node: "I_1", state: "open", title: "t", body: markOf("shop") });
    await pass();
    assert.deepEqual([state.issues[0].state, state.issues[0].state_reason], ["closed", "not_planned"]);
    assert.match(state.said.join(), /Retired: nothing is built on it any more\./);
  });
  it("closes nothing under a mark whose name is no repository: a typo is an error", async () => {
    const { state, run } = github({});
    state.issues.push({ number: 1, node: "I_1", state: "open", title: "t", body: markOf("shopp") }, { number: 2, node: "I_2", state: "open", title: "t", body: markOf("shopp") });
    const said = [];
    assert.equal(await tendTickets({ repositories: [], known: ["shop"], read: snapshot("4.3.0"), npm, run, now: NOW, apply: true, log: (line) => said.push(line) }), 1);
    assert.deepEqual(state.writes, []);
    assert.match(said.join(), /::error::shopp: #1, #2 .*repos\.json/);
  });
  it("says to move the pin first where the repository's bump workflow catches nothing up", async () => {
    const texts = {};
    for (const [pin, called] of [["old", "run: bump"], ["new", "run: bump --with-latest"]]) {
      const { state, run } = github({});
      const read = async (name) => ({ ...(await snapshot("4.3.0")(name)), reusable: async (repo, file, ref) => (repo === ".github" && file === "bump-krizaka.yml" && ref === "abc" ? called : null) });
      await tendTickets({ repositories: ["shop"], read, npm, run, now: NOW, apply: true, log: quiet });
      texts[pin] = state.issues[0].body;
    }
    assert.match(texts.old, /Move its pin to the main of krizaka\/\.github first, then run it/);
    assert.doesNotMatch(texts.new, /pin/);
    assert.match(texts.new, /run its bump workflow with `\{\}`/);
  });
  it("closes a second ticket of a repository as a duplicate of the oldest, wherever its mark is", async () => {
    const { state, run } = github({ pulls: [stale], commits: { abc: [robotCommit] } });
    const by = (number, body) => ({ number, node: `I_${number}`, state: "open", title: "by hand", body });
    state.issues.push(by(3, `${markOf("shop")}\nold`), by(1, `## Problem\n\n${markOf("shop")}\n`), by(2, "krizaka-late: no mark"));
    const said = [];
    await tendTickets({ repositories: ["shop"], read: snapshot("4.3.0"), npm, run, now: NOW, apply: true, log: (line) => said.push(line) });
    assert.deepEqual(state.writes, ["duplicate I_3 of I_1", "PATCH repos/krizaka/krizaka-internal/issues/1"]);
    assert.deepEqual(state.issues.map((i) => [i.number, i.state]), [[3, "closed"], [1, "open"], [2, "open"]]);
    assert.equal(state.issues[0].state_reason, "DUPLICATE");
    assert.deepEqual(said, ["shop: close #3 as a duplicate of #1", "shop: update #1"]);
  });
  it("closes the ticket of a repository that left the list, with a line that says why", async () => {
    const { state, run } = github({});
    state.issues.push({ number: 1, node: "I_1", state: "open", title: "t", body: markOf("gone") });
    const read = async () => assert.fail("it is not read");
    assert.equal(await tendTickets({ repositories: [], known: ["gone"], read, npm, run, now: NOW, apply: true, log: quiet }), 0);
    assert.deepEqual([state.issues[0].state, state.issues[0].state_reason], ["closed", "not_planned"]);
    assert.match(state.said.join(), /`gone` left the list.*release-consumers\.json/);
  });
  it("closes nothing of a repository it could not read", async () => {
    const { state, run } = github({});
    state.issues.push({ number: 1, node: "I_1", state: "open", title: "t", body: markOf("shop") });
    const read = async (name) => ({ ...snapshotOf(name, "site", [], async () => null), error: "could not read the repository: its file tree is truncated" });
    assert.equal(await tendTickets({ repositories: ["shop"], read, npm, run, now: NOW, apply: true, log: quiet }), 1);
    assert.deepEqual(state.writes, []);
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
    assert.match(state.issues[0].body, /No pull request of the robot is open/);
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
  it("runs one at a time: two passes never open two tickets", () => {
    assert.match(job, /\n    concurrency:[^\n]*\n      group: krizaka-late-tickets\n      cancel-in-progress: false\n/);
  });
  it("reads the repositories with one token and writes the tickets with another, which reaches krizaka-internal only", () => {
    const [read, write] = job.split("- id: ").filter((step) => /^(read|write)\n/.test(step));
    assert.doesNotMatch(read, /: write/);
    assert.match(write, /repositories: krizaka-internal\n/);
    assert.match(write, /permission-issues: write/);
    assert.match(write, /permission-organization-projects: write/);
  });
});
