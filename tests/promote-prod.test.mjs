import test from "node:test";
import assert from "node:assert/strict";
import {
  agreedCommit, apply, approvalIssue, approvalOf, client, dayOf, decide, deny, journeysProblem, parityProblems, prodStage, prodState, readApproval, releaseName, request,
} from "../scripts/promote-prod.mjs";

const SHA = "a".repeat(40);
const OLD = "b".repeat(40);
const CHECK = "dev-journeys / post-deploy journeys";
const green = { name: CHECK, app: { slug: "github-actions" }, conclusion: "success", started_at: "2026-12-31T10:00:00Z" };
const env = (key, value, scope = "RUN_TIME", type = "GENERAL") => ({ key, value, scope, type });
const commitEnv = env("APP_COMMIT", "${web.COMMIT_HASH}", "BUILD_TIME");
const from = (branch, more = {}) => ({ repo: "krizaka/p", branch, deploy_on_push: true, ...more });
const spec = (name, envs = [commitEnv], branch = "main", appEnvs = []) => ({ name, envs: appEnvs, services: [{ name: "web", github: from(branch), envs }] });
const BOT = { login: "github-actions[bot]" };
const waitingIssue = (number, sha, name) => ({ number, user: BOT, state: "open", html_url: `https://example.com/${number}`, ...approvalIssue({ sha, name, devApp: "p-dev", prodApp: "p-www", production: OLD, repository: "krizaka/p" }) });
const built = (sha, phase = "ACTIVE") => ({ phase, services: [{ name: "web", source_commit_hash: sha }] });

/** A product in memory: GitHub and the two DigitalOcean teams behind the calls the script makes. */
function world(over = {}) {
  const state = {
    production: OLD, mainFromSha: "ahead", shaFromProduction: "ahead", checks: [green], issues: [], tags: [], comments: {}, writes: [], said: [], outputs: {},
    devApp: { id: "d", spec: spec("p-dev"), active_deployment: built(SHA) },
    prodApp: { id: "p", spec: spec("p-www", [commitEnv], "production"), active_deployment: built(SHA) },
    latest: undefined, clock: Date.parse("2027-01-04T15:00:00Z"), ...over,
  };
  const github = async (method, path, body) => {
    const at = path.replace("/repos/krizaka/p", "").replace(/[?&]per_page.*$/, "");
    if (method !== "GET") {
      state.writes.push([method, at, body]);
      const [, number, what] = /^\/issues\/(\d+)(\/comments)?$/.exec(at) ?? [];
      if (what) (state.comments[number] ??= []).push({ user: BOT, body: body.body });
      const target = [state.issue, ...state.issues].find((i) => i && String(i.number) === number);
      if (number && !what && target) Object.assign(target, body);
      state.afterWrite?.(at, body);
      return method === "POST" && at === "/issues" ? { number: 9, html_url: "https://example.com/9", ...body } : {};
    }
    if (at === "/git/ref/heads/production") return state.production && { object: { sha: state.production } };
    if (at === `/compare/${SHA}...main`) return { status: state.mainFromSha };
    if (at.startsWith("/compare/")) return { status: state.shaFromProduction };
    if (at.endsWith("/check-runs")) return { check_runs: state.checks };
    if (at.startsWith("/issues?")) return state.issues.filter((i) => at.includes("state=all") || i.state !== "closed");
    if (at.endsWith("/comments")) return state.comments[at.split("/")[2]] ?? [];
    if (at.startsWith("/issues/")) return [state.issue, ...state.issues].find((i) => i && String(i.number) === at.split("/")[2]) ?? null;
    if (at === "/tags") return state.tags;
    if (at.startsWith("/git/ref/tags/")) return state.tags.find((t) => at.endsWith(t.name)) ?? null;
    if (at.startsWith("/commits/")) return state.tags.find((t) => decodeURIComponent(at).endsWith(`refs/tags/${t.name}`))?.commit ?? null;
    throw new Error(`unexpected call ${method} ${at}`);
  };
  const ocean = (app) => async (_method, path) => {
    if (path.includes("/deployments")) return { deployments: [state.latest] };
    return path.startsWith("/v2/apps?") ? { apps: app() ? [app()] : [] } : { app: app() };
  };
  return Object.assign(state, {
    github, writer: async (...call) => {
      state.writes.push(["token", ...call]);
      if (!state.lostWrite && !String(call[2].ref).startsWith("refs/tags/")) state.production = call[2].sha;
      return {};
    },
    dev: ocean(() => state.devApp), prod: ocean(() => state.prodApp),
    repo: "/repos/krizaka/p", repository: "krizaka/p", components: over.components ?? ["web"],
  });
}
const run = (command, w) => command({
  github: w.github, writer: w.writer, dev: w.dev, prod: w.prod, repo: w.repo, repository: w.repository, devApp: "p-dev", prodApp: "p-www",
  components: w.components, journeysCheck: CHECK, event: w.event, beforeCutover: w.beforeCutover ?? false, timeoutMs: 60_000, now: () => new Date(w.clock),
  sleep: async (ms) => { w.clock += ms; w.afterSleep?.(); }, log: (text) => w.said.push(text), output: (k, v) => { w.outputs[k] = v; },
});
/** The world in which the founder has just commented on the issue 9. */
const approved = (sha = SHA, name = "2027.01.04.1", comment = "approve") => {
  const issue = waitingIssue(9, sha, name);
  return { issue, event: { action: "created", issue: structuredClone(issue), comment: { body: comment } } };
};
/** What the release App wrote: the only writes that can change production. */
const byApp = (w) => w.writes.filter(([who]) => who === "token");

test("production only moves forward to a commit of main", async () => {
  const at = (mainFromSha, shaFromProduction) => decide({ sha: SHA, mainFromSha, shaFromProduction }).action;
  assert.equal(at("ahead", "ahead"), "forward");
  assert.equal(at("identical", "ahead"), "forward");
  assert.equal(at("ahead", "identical"), "noop");
  assert.match(decide({ sha: SHA, mainFromSha: "ahead", shaFromProduction: "behind" }).reason, /never moves backwards/);
  assert.match(decide({ sha: SHA, mainFromSha: "ahead", shaFromProduction: "diverged" }).reason, /never forced/);
  assert.match(decide({ sha: SHA, mainFromSha: "diverged", shaFromProduction: "ahead" }).reason, /not on main/);
  for (const over of [{ shaFromProduction: "behind" }, { shaFromProduction: "diverged" }, { mainFromSha: "behind" }, { mainFromSha: "unknown" }]) {
    for (const command of [request, apply]) {
      const w = world({ ...approved(), ...over });
      await assert.rejects(run(command, w));
      assert.deepEqual(byApp(w), [], "a refusal moves nothing");
      if (command === request) assert.deepEqual(w.writes, []);
    }
  }
  const w = world(approved());
  await run(apply, w);
  assert.deepEqual(byApp(w)[0], ["token", "PATCH", "/repos/krizaka/p/git/refs/heads/production", { sha: SHA, force: false }]);
});

test("a missing production branch is created at the promoted commit", async () => {
  assert.equal(decide({ sha: SHA, mainFromSha: "ahead", shaFromProduction: null }).action, "create");
  const w = world({ ...approved(), production: null });
  await run(apply, w);
  assert.deepEqual(byApp(w)[0], ["token", "POST", "/repos/krizaka/p/git/refs", { ref: "refs/heads/production", sha: SHA }]);
});

test("dev components that disagree are refused", async () => {
  const deployment = { services: [{ name: "web", source_commit_hash: SHA }], workers: [{ name: "mail", source_commit_hash: OLD }] };
  assert.match(agreedCommit(deployment, ["web", "mail"]).problem, new RegExp(`web ${SHA}, mail ${OLD}`));
  assert.match(agreedCommit(deployment, ["web", "absent"]).problem, /absent no commit/);
  assert.match(agreedCommit(deployment, []).problem, /nothing would be checked/);
  assert.deepEqual(agreedCommit(deployment, ["web"]), { sha: SHA });
  const w = world({ devApp: { spec: spec("p-dev"), active_deployment: deployment }, components: ["web", "mail"] });
  await assert.rejects(run(request, w), /do not run one commit/);
  await assert.rejects(run(request, world({ devApp: null })), /no dev app named p-dev/);
});

test("a build-time difference or a secret at build is refused", async () => {
  const names = ["web"];
  const differ = parityProblems(spec("d", [env("NEXT_PUBLIC_APP_ENV", "dev-value", "BUILD_TIME")]), spec("p", [env("NEXT_PUBLIC_APP_ENV", "prod-value", "BUILD_TIME")]), names);
  assert.deepEqual(differ, ["web/NEXT_PUBLIC_APP_ENV: read at build, and dev and prod differ"]);
  const secret = parityProblems(spec("d"), spec("p", [commitEnv, env("KEY", "EV[1:abc]", "RUN_AND_BUILD_TIME", "SECRET")]), names);
  assert.deepEqual(secret, ["web/KEY: a secret is read at build"]);
  const unscoped = { key: "FLAG", value: "x" };
  assert.equal(parityProblems(spec("d", [unscoped]), spec("p", []), names).length, 1, "no scope is read at build too");
  assert.equal(parityProblems(spec("d", [], "main", [env("A", "1", "BUILD_TIME")]), spec("p", [], "production", [env("A", "2", "BUILD_TIME")]), names).length, 1, "the app's own variables count");
  assert.deepEqual(parityProblems(spec("d"), spec("p", [commitEnv, env("KEY", "EV[1:abc]", "UNSET", "SECRET")]), names), ["web/KEY: a secret is read at build"], "UNSET is not RUN_TIME");
  assert.deepEqual(parityProblems(spec("d"), spec("p", []), names), ["web/APP_COMMIT: read at build, and dev and prod differ"], "the commit is read on both sides or on none");
  const other = spec("p"); other.services[0].build_command = "npm run other";
  assert.deepEqual(parityProblems(spec("d"), other, names), ["web/build_command: dev and prod differ"]);
  const root = spec("p"); root.services[0].source_dir = "/";
  assert.deepEqual(parityProblems(spec("d"), root, names), [], "« / » is the repository's root, like none");
  assert.deepEqual(parityProblems(spec("d", [commitEnv, env("SAME", "1", "BUILD_TIME"), env("URL", "a")]), spec("p", [commitEnv, env("SAME", "1", "BUILD_TIME"), env("URL", "b")]), names), []);
  const w = world({ prodApp: { id: "p", spec: spec("p-www", [env("FLAG", "secret-looking", "BUILD_TIME")], "production"), active_deployment: built(OLD) } });
  await assert.rejects(run(request, w), (error) => /web\/FLAG/.test(error.message) && !error.message.includes("secret-looking"));
  assert.deepEqual(w.writes, []);
});

test("without a prod app only the commit may be read at build", async () => {
  assert.deepEqual(parityProblems(spec("d"), null, ["web"]), []);
  assert.deepEqual(parityProblems(spec("d", [commitEnv, env("FLAG", "1", "BUILD_TIME")]), null, ["web"]), ["web/FLAG: read at build, where only the commit may be"]);
  // An app that still builds main (before its cutover) says nothing of the prod build: it counts as absent.
  for (const prodApp of [null, { id: "p", spec: spec("p-www", [env("OTHER", "1", "BUILD_TIME")], "main") }]) {
    const w = world({ prodApp, beforeCutover: true });
    await run(request, w);
    assert.equal(w.writes[0][1], "/issues");
    const silent = world({ prodApp });
    await assert.rejects(run(request, silent), /does not say before-cutover/);
    assert.deepEqual(silent.writes, []);
  }
});

test("a commit whose dev journeys are not green is refused", async () => {
  assert.equal(journeysProblem([green], CHECK), null);
  assert.match(journeysProblem([], CHECK), /did not run/);
  assert.match(journeysProblem([{ ...green, name: "probe / journeys / post-deploy journeys" }], CHECK), /did not run/);
  assert.match(journeysProblem([{ ...green, app: { slug: "someone" } }], CHECK), /did not run/);
  assert.match(journeysProblem([green, { ...green, conclusion: "failure", started_at: "2026-12-31T11:00:00Z" }], CHECK), /failure/);
  assert.match(journeysProblem([{ ...green, conclusion: null, status: "in_progress" }], CHECK), /in_progress/);
  for (const command of [request, apply]) await assert.rejects(run(command, world({ ...approved(), checks: [] })), /did not run/);
});

test("a prod component on another commit fails the run", async () => {
  assert.deepEqual(prodState(built(SHA), undefined, ["web"], SHA, false), { done: true });
  assert.deepEqual(prodState(built(OLD), built(SHA, "BUILDING"), ["web"], SHA, false), { wait: true });
  assert.match(prodState(built(OLD), built(SHA, "ERROR"), ["web"], SHA, false).problem, /ended ERROR: web runs b{40}/);
  const late = world({ ...approved(), prodApp: { id: "p", spec: spec("p-www", [commitEnv], "production"), active_deployment: built(OLD) } });
  await assert.rejects(run(apply, late), /in time: web runs b{40}/);
  assert.equal(byApp(late).length, 1, "the branch, no tag");
  assert.match(late.comments[9].at(-1).body, /Not finished: prod does not run aaaaaaa in time.*`production`: a{40}/);
  const slow = world({ ...approved(), prodApp: { id: "p", spec: spec("p-www", [commitEnv], "production"), active_deployment: built(OLD) } });
  slow.afterSleep = () => { slow.prodApp.active_deployment = built(SHA); };
  await run(apply, slow);
  assert.deepEqual(slow.outputs, { sha: SHA, live: "true" });
});

test("before the cutover the apply moves the branch and stops", async () => {
  const w = world({ ...approved(), beforeCutover: true, prodApp: { id: "p", spec: spec("p-www", [], "main") } });
  await run(apply, w);
  assert.deepEqual(w.outputs, { sha: SHA, live: "false" });
  assert.equal(byApp(w).length, 1, "the branch, no tag");
  assert.match(w.said.at(-1), /before its cutover/);
});

test("the approval issue and the tag carry the release's name", async () => {
  const day = dayOf(new Date("2027-01-05T03:00:00Z"));
  assert.equal(day, "2027.01.04", "the day is Montréal's");
  assert.equal(releaseName([{ name: "cli-v1.0.0", sha: SHA }, { name: "2027.01.04.2", sha: SHA }], SHA, day), "2027.01.04.2");
  assert.equal(releaseName([{ name: "v0.19.0", sha: SHA }], SHA, day), "v0.19.0");
  assert.equal(releaseName([{ name: "prod-2027.01.04.1", sha: OLD }], SHA, day), "prod-2027.01.04.2");
  const w = world({ issues: [{ number: 4, title: "Promote bbbbbbb to prod (x)", body: "", user: { login: "github-actions[bot]" } }, { number: 5, title: "Approve the www spec", body: "", user: { login: "github-actions[bot]" } }] });
  await run(request, w);
  const issue = w.writes[0][2];
  assert.equal(issue.title, "Promote aaaaaaa to prod (prod-2027.01.04.1)");
  assert.deepEqual(issue.labels, ["prod-approval"]);
  assert.deepEqual(readApproval(issue.body), { sha: SHA, name: "prod-2027.01.04.1" });
  assert.deepEqual(w.writes.slice(1).map(([method, path]) => `${method} ${path}`), ["PATCH /issues/4", "POST /issues/4/comments"], "only the promotion it supersedes");
  const after = world(approved(SHA, "prod-2027.01.04.1"));
  await run(apply, after);
  assert.deepEqual(byApp(after)[1], ["token", "POST", "/repos/krizaka/p/git/refs", { ref: "refs/tags/prod-2027.01.04.1", sha: SHA }]);
  const taken = world({ ...approved(SHA, "v1.0.0"), tags: [{ name: "v1.0.0", commit: { sha: OLD } }] });
  await assert.rejects(run(apply, taken), /already on another commit/);
  assert.deepEqual(byApp(taken), [], "asked before the branch moves");
});

test("a commit already in prod or already asked opens no second issue", async () => {
  const there = world({ shaFromProduction: "identical" });
  await run(request, there);
  const asked = world({ issues: [waitingIssue(9, SHA, "x")] });
  await run(request, asked);
  assert.deepEqual([...there.writes, ...asked.writes], []);
  const stuck = world({ shaFromProduction: "identical", prodApp: { id: "p", spec: spec("p-www", [commitEnv], "production"), active_deployment: built(OLD) } });
  await assert.rejects(run(request, stuck), /already at aaaaaaa, but prod does not run/);
});

test("the client says which call failed and never its token", async () => {
  const answer = (status) => client("https://x", "token-value", async () => new Response("{}", { status }));
  assert.equal(await answer(404)("GET", "/a"), null);
  await assert.rejects(answer(404)("PATCH", "/a"), /PATCH \/a answered 404/, "a write that finds nothing is a failure");
  await assert.rejects(answer(422)("PATCH", "/a"), (error) => error.message === "PATCH /a answered 422");
  assert.deepEqual(await answer(200)("GET", "/a"), {});
  await assert.rejects(answer(200)("GET", "//elsewhere.example/a"), /GET leaves https:\/\/x/, "the token never goes to another host");
});

test("the approval is the one the founder gave: an open issue, unchanged since the comment", async () => {
  const { issue, event } = approved();
  assert.deepEqual(approvalOf(event, issue), { sha: SHA, name: "2027.01.04.1" });
  const other = waitingIssue(9, OLD, "2027.01.04.1");
  const refused = [
    [event, { ...issue, state: "closed" }, /closed/], [event, null, /closed/],
    [event, { ...issue, body: other.body }, /edited/], [event, { ...issue, title: other.title }, /edited/],
    [{ ...event, issue: { ...event.issue, body: other.body } }, { ...issue, body: other.body }, /do not name the same/],
    [{ ...event, action: "edited" }, issue, /not exactly/], [{ ...event, comment: { body: "Approve" } }, issue, /not exactly/], [null, issue, /not exactly/],
    [{ ...event, issue: { ...event.issue, body: "commit: main" } }, { ...issue, body: "commit: main" }, /names no commit/],
  ];
  for (const [given, live, reason] of refused) assert.match(approvalOf(given, live).problem, reason);
  // A run started again after the promotion, its issue rewritten to another commit.
  const again = world({ issue: { ...issue, state: "closed", body: other.body }, event });
  await assert.rejects(run(apply, again), /closed/);
  assert.deepEqual(byApp(again), []);
});

test("a deny before the branch moves stops an approved promotion", async () => {
  const w = world(approved());
  w.afterWrite = (_at, body) => { if (body?.body?.startsWith("Promotion started")) w.issue.state = "closed"; };
  await assert.rejects(run(apply, w), /closed/);
  assert.deepEqual(byApp(w), []);

  const early = world(approved(SHA, "x", "deny"));
  await run(deny, early);
  assert.equal(early.issue.state, "closed");
  assert.match(early.comments[9].at(-1).body, /^Denied, nothing promoted/);
  const late = world({ ...approved(SHA, "x", "deny"), comments: { 9: [{ user: BOT, body: "Promotion started: x" }] } });
  await run(deny, late);
  assert.match(late.comments[9].at(-1).body, /had already started/);
  await assert.rejects(run(deny, world(approved())), /not exactly « deny »/);
  await assert.rejects(run(deny, late), /already closed/);
});

test("a promotion that started keeps its name and its issue until one succeeds", async () => {
  const started = { comments: { 4: [{ user: BOT, body: "Promotion started: x" }] } };
  const asked = world({ issues: [waitingIssue(4, OLD, "prod-2027.01.04.1")], ...started });
  await run(request, asked);
  assert.match(asked.writes[0][2].title, /prod-2027\.01\.04\.2/, "the tag of the first may not be set yet");
  assert.equal(asked.issues[0].state, "open");
  const next = world({ ...approved(), issues: [waitingIssue(4, OLD, "prod-2027.01.04.1")], ...started });
  await run(apply, next);
  assert.equal(next.issues[0].state, "closed");
  assert.match(next.comments[4].at(-1).body, /Followed by #9/);
});

test("a prod app that is misnamed, half cut over or not deploying is refused", async () => {
  const asked = { repository: "krizaka/p", beforeCutover: true, prodApp: "p-www" };
  const two = (web, worker) => ({ spec: { name: "p-www", services: [{ name: "web", github: web }], workers: [{ name: "mail", github: worker }] } });
  const prod = from("production");
  assert.equal(prodStage(two(prod, prod), ["web", "mail"], asked).stage, "live");
  assert.equal(prodStage(two(from("main"), from("main")), ["web", "mail"], asked).stage, "before");
  assert.equal(prodStage(null, ["web"], asked).stage, "before");
  assert.match(prodStage(two(prod, from("main")), ["web", "mail"], asked).problem, /only web of p-www builds production/);
  assert.match(prodStage(two(prod, prod), ["web", "mial"], asked).problem, /no component mial/);
  assert.match(prodStage(two(prod, prod), ["web"], asked).problem, /also builds mail/);
  assert.match(prodStage(two(prod, from("production", { deploy_on_push: false })), ["web", "mail"], asked).problem, /deploy_on_push is off on mail/);
  assert.match(prodStage(two(from("production", { repo: "krizaka/other" })), ["web"], { ...asked, beforeCutover: false }).problem, /does not build production/);
  const half = world({ ...approved(), components: ["web", "mail"], prodApp: { id: "p", ...two(prod, from("main")) } });
  await assert.rejects(run(apply, half), /only web/);
  assert.deepEqual(byApp(half), []);
});

test("dev may build more than the closed prod runs", async () => {
  const more = spec("p-dev");
  more.jobs = [{ name: "migrate", github: from("main") }];
  more.services.push({ name: "core", github: from("main", { deploy_on_push: false }) });
  const w = world({ devApp: { id: "d", spec: more, active_deployment: built(SHA) } });
  await run(request, w);
  assert.equal(w.writes[0][1], "/issues");
});

test("a spec that changed after the issue opened is refused before the branch moves", async () => {
  const w = world({ ...approved(), prodApp: { id: "p", spec: spec("p-www", [commitEnv, env("FLAG", "1", "BUILD_TIME")], "production"), active_deployment: built(OLD) } });
  await assert.rejects(run(apply, w), /web\/FLAG/);
  assert.deepEqual(byApp(w), []);
  const asked = world({ prodApp: w.prodApp, issues: [waitingIssue(9, SHA, "x")] });
  await assert.rejects(run(request, asked), /web\/FLAG/, "an issue already open does not hide it");
});

test("a closed approval issue keeps its name, and a late approve adds nothing to it", async () => {
  const denied = { ...waitingIssue(4, OLD, "prod-2027.01.04.1"), state: "closed" };
  const w = world({ issues: [denied] });
  await run(request, w);
  assert.match(w.writes[0][2].title, /prod-2027\.01\.04\.2/);
  const again = approved();
  again.issue.state = "closed";
  const twice = world(again);
  await assert.rejects(run(apply, twice), /closed/);
  assert.deepEqual(twice.writes, []);
});

test("a write GitHub did not keep is never announced", async () => {
  const w = world({ ...approved(), lostWrite: true });
  await assert.rejects(run(apply, w), /production is not at aaaaaaa after the write/);
  assert.deepEqual(w.outputs, {});
});
