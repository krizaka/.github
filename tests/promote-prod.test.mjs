import test from "node:test";
import assert from "node:assert/strict";
import {
  agreedCommit, apply, approvalIssue, buildsProduction, client, dayOf, decide, journeysProblem, parityProblems, prodState, readApproval, releaseName, request,
} from "../scripts/promote-prod.mjs";

const SHA = "a".repeat(40);
const OLD = "b".repeat(40);
const CHECK = "dev-journeys / post-deploy journeys";
const green = { name: CHECK, app: { slug: "github-actions" }, conclusion: "success", started_at: "2026-12-31T10:00:00Z" };
const env = (key, value, scope = "RUN_TIME", type = "GENERAL") => ({ key, value, scope, type });
const commitEnv = env("APP_COMMIT", "${web.COMMIT_HASH}", "BUILD_TIME");
const spec = (name, envs = [commitEnv], branch = "main", appEnvs = []) => ({ name, envs: appEnvs, services: [{ name: "web", github: { branch }, envs }] });
const built = (sha, phase = "ACTIVE") => ({ phase, services: [{ name: "web", source_commit_hash: sha }] });

/** A product in memory: GitHub and the two DigitalOcean teams behind the calls the script makes. */
function world(over = {}) {
  const state = {
    production: OLD, mainFromSha: "ahead", shaFromProduction: "ahead", checks: [green], issues: [], tags: [], writes: [], said: [], outputs: {},
    devApp: { id: "d", spec: spec("p-dev"), active_deployment: built(SHA) },
    prodApp: { id: "p", spec: spec("p-www", [commitEnv], "production"), active_deployment: built(SHA) },
    latest: undefined, clock: Date.parse("2027-01-04T15:00:00Z"), ...over,
  };
  const github = async (method, path, body) => {
    const at = path.replace("/repos/krizaka/p", "").replace(/[?&]per_page.*$/, "");
    if (method !== "GET") {
      state.writes.push([method, at, body]);
      return method === "POST" && at === "/issues" ? { number: 9, html_url: "https://example.com/9", ...body } : {};
    }
    if (at === "/git/ref/heads/production") return state.production && { object: { sha: state.production } };
    if (at === `/compare/${SHA}...main`) return { status: state.mainFromSha };
    if (at.startsWith("/compare/")) return { status: state.shaFromProduction };
    if (at.endsWith("/check-runs")) return { check_runs: state.checks };
    if (at.startsWith("/issues?")) return state.issues;
    if (at.startsWith("/issues/")) return state.issue ?? state.issues[0];
    if (at === "/tags") return state.tags;
    if (at.startsWith("/git/ref/tags/")) return state.tags.find((t) => at.endsWith(t.name)) ?? null;
    if (at.startsWith("/commits/")) return state.tags.find((t) => at.endsWith(t.name))?.commit ?? null;
    throw new Error(`unexpected call ${method} ${at}`);
  };
  const ocean = (app) => async (_method, path) => {
    if (path.includes("/deployments")) return { deployments: [state.latest] };
    return path.startsWith("/v2/apps?") ? { apps: app() ? [app()] : [] } : { app: app() };
  };
  return Object.assign(state, {
    github, writer: async (...call) => { state.writes.push(["token", ...call]); return {}; },
    dev: ocean(() => state.devApp), prod: ocean(() => state.prodApp),
    repo: "/repos/krizaka/p", repository: "krizaka/p", components: over.components ?? ["web"],
  });
}
const run = (command, w) => command({
  github: w.github, writer: w.writer, dev: w.dev, prod: w.prod, repo: w.repo, repository: w.repository, devApp: "p-dev", prodApp: "p-www",
  components: w.components, journeysCheck: CHECK, issue: 9, timeoutMs: 60_000, now: () => new Date(w.clock),
  sleep: async (ms) => { w.clock += ms; w.afterSleep?.(); }, log: (text) => w.said.push(text), output: (k, v) => { w.outputs[k] = v; },
});
const approved = (sha = SHA, name = "2027.01.04.1") => ({ issue: { number: 9, body: approvalIssue({ sha, name, devApp: "p-dev", prodApp: "p-www", production: OLD, repository: "krizaka/p" }).body } });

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
      assert.deepEqual(w.writes, [], "a refusal writes nothing");
    }
  }
  const w = world(approved());
  await run(apply, w);
  assert.deepEqual(w.writes[0], ["token", "PATCH", "/repos/krizaka/p/git/refs/heads/production", { sha: SHA, force: false }]);
});

test("a missing production branch is created at the promoted commit", async () => {
  assert.equal(decide({ sha: SHA, mainFromSha: "ahead", shaFromProduction: null }).action, "create");
  const w = world({ ...approved(), production: null });
  await run(apply, w);
  assert.deepEqual(w.writes[0], ["token", "POST", "/repos/krizaka/p/git/refs", { ref: "refs/heads/production", sha: SHA }]);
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
    const w = world({ prodApp });
    await run(request, w);
    assert.equal(w.writes[0][1], "/issues");
  }
  assert.equal(buildsProduction(null, ["web"]), false);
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
  const late = world({ ...approved(), prodApp: { id: "p", spec: spec("p-www", [], "production"), active_deployment: built(OLD) } });
  await assert.rejects(run(apply, late), /in time: web runs b{40}/);
  assert.ok(!late.writes.some(([, , path]) => String(path).endsWith("/git/refs")), "no tag");
  const slow = world({ ...approved(), prodApp: { id: "p", spec: spec("p-www", [], "production"), active_deployment: built(OLD) } });
  slow.afterSleep = () => { slow.prodApp.active_deployment = built(SHA); };
  await run(apply, slow);
  assert.deepEqual(slow.outputs, { sha: SHA, live: "true" });
});

test("before the cutover the apply moves the branch and stops", async () => {
  const w = world({ ...approved(), prodApp: { id: "p", spec: spec("p-www", [], "main") } });
  await run(apply, w);
  assert.deepEqual(w.outputs, { sha: SHA, live: "false" });
  assert.equal(w.writes.filter(([who]) => who === "token").length, 1, "the branch, no tag");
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
  assert.deepEqual(w.writes.slice(1).map(([method, path]) => `${method} ${path}`), ["POST /issues/4/comments", "PATCH /issues/4"], "only the promotion it supersedes");
  const after = world(approved(SHA, "prod-2027.01.04.1"));
  await run(apply, after);
  assert.deepEqual(after.writes[1], ["token", "POST", "/repos/krizaka/p/git/refs", { ref: "refs/tags/prod-2027.01.04.1", sha: SHA }]);
  const taken = world({ ...approved(SHA, "v1.0.0"), tags: [{ name: "v1.0.0", commit: { sha: OLD } }] });
  await assert.rejects(run(apply, taken), /already on another commit/);
});

test("a commit already in prod or already asked opens no second issue", async () => {
  const there = world({ shaFromProduction: "identical" });
  await run(request, there);
  const asked = world({ issues: [{ number: 9, title: "Promote aaaaaaa to prod (x)", body: approved().issue.body, user: { login: "github-actions[bot]" } }] });
  await run(request, asked);
  assert.deepEqual([...there.writes, ...asked.writes], []);
  await assert.rejects(run(apply, world({ issue: { body: "commit: main\nrelease: x" } })), /names no commit/);
});

test("the client says which call failed and never its token", async () => {
  const answer = (status) => client("https://x", "token-value", async () => new Response("{}", { status }));
  assert.equal(await answer(404)("GET", "/a"), null);
  await assert.rejects(answer(422)("PATCH", "/a"), (error) => error.message === "PATCH /a answered 422");
  assert.deepEqual(await answer(200)("GET", "/a"), {});
});
