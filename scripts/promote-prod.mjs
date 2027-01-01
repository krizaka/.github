#!/usr/bin/env node
/* The promotion of a product, dev's exact commit to prod (krizaka-internal#8036), the commands behind promote-prod.yml:

     request   reads the commit each named component of the dev app built, and refuses when they disagree, when the commit is not a step
               forward of `production` on main's line, when dev's journeys of that commit are not green, or when dev and prod would not
               build alike; else opens one issue « Promote <sha> to prod » (label prod-approval) and closes the one it supersedes
     apply     (after the founder's approve) takes the approval from the event itself, refuses when the issue was closed or edited since, asks
               every question that git and GitHub answer again, says on the issue that it starts, moves `production` forward, waits until
               every prod component runs the commit, sets the release's tag, reports on the issue and closes it
     deny      closes the issue, and says whether the promotion had already started

   env: GITHUB_REPOSITORY, GH_TOKEN, PRODUCTION_TOKEN (apply), DO_DEV_TOKEN, DO_PROD_TOKEN, DEV_APP, PROD_APP, COMPONENTS, JOURNEYS_CHECK, BEFORE_CUTOVER,
   GITHUB_EVENT_PATH (apply, deny).
   `production` is never forced and never moves backwards. A value of a variable is never printed, only its key.
   The decisions are pure and exported (tests/promote-prod.test.mjs); the two DigitalOcean tokens only read. */
import { appendFileSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const BRANCH = "production";
export const LABEL = "prod-approval";
const BOT = "github-actions[bot]";
const SHA = /^[0-9a-f]{40}$/;
const RELEASE_TAG = /^v?\d+\.\d+\.\d+(\.\d+)?$/;
const COMMIT_VALUE = /^\$\{[\w-]+\.COMMIT_HASH\}$/;
const COMPONENT_KINDS = ["services", "static_sites", "workers", "jobs", "functions"];
const STARTED = "Promotion started";
const BUILD_FIELDS = ["build_command", "dockerfile_path", "source_dir", "environment_slug"];
const FAILED_PHASES = ["ERROR", "CANCELED"];

class Refused extends Error {}
const refuse = (reason) => { throw new Refused(reason); };
const short = (sha) => sha.slice(0, 7);

/** The components of an app's spec or of a deployment, with their kind. */
const componentsOf = (holder) => COMPONENT_KINDS.flatMap((kind) => holder?.[kind] ?? []);

/** The commit the named components of a deployment built: { sha }, or { problem } naming them when they do not agree on one. */
export function agreedCommit(deployment, names) {
  const built = names.map((name) => [name, componentsOf(deployment).find((c) => c.name === name)?.source_commit_hash ?? "no commit"]);
  if (built.length === 0) return { problem: "no component named: nothing would be checked" };
  const [, sha] = built[0];
  if (built.every(([, commit]) => commit === sha) && SHA.test(sha)) return { sha };
  const commits = built.map(([name, commit]) => `${name} ${commit}`).join(", ");
  return { problem: `the components do not run one commit: ${commits}` };
}

/**
 * What to do with `production`, from GitHub's two comparisons.
 * @param {{ sha: string, mainFromSha: string, shaFromProduction: string | null }} f `mainFromSha`: where main stands seen from the commit;
 *   `shaFromProduction`: where the commit stands seen from `production` (ahead, behind, diverged, identical), null when the branch is absent
 * @returns {{ action: "create" | "forward" | "noop" | "refuse", reason: string }}
 */
export function decide({ sha, mainFromSha, shaFromProduction }) {
  const at = short(sha);
  if (!["ahead", "identical"].includes(mainFromSha)) return { action: "refuse", reason: `${at} is not on main` };
  if (shaFromProduction === null) return { action: "create", reason: `${BRANCH} does not exist yet: created at ${at}` };
  if (shaFromProduction === "identical") return { action: "noop", reason: `${BRANCH} is already at ${at}` };
  if (shaFromProduction === "ahead") return { action: "forward", reason: `${BRANCH} moves forward to ${at}` };
  if (shaFromProduction === "behind") return { action: "refuse", reason: `${BRANCH} is ahead of ${at}: it never moves backwards` };
  return { action: "refuse", reason: `${BRANCH} has diverged from ${at}: it is never forced, look at it` };
}

/** Where a component's code comes from: { repo, branch, deploy_on_push }, null for an image. */
const sourceOf = (component) => component?.github ?? component?.gitlab ?? component?.git ?? null;

/** The components an app builds from this repository that the caller did not name: nothing would check them. */
export const unnamed = (spec, names, repository) => componentsOf(spec).filter((c) => sourceOf(c)?.repo === repository && !names.includes(c.name)).map((c) => c.name);

/**
 * Where the prod app stands: { stage } "live" (every named component deploys `production` of this repository), "before" (its cutover is still to come, and
 * the caller says so), or { problem }: a wrong name, a half cutover, a deployment that is off. Never guessed: a mistake would look like « before ».
 */
export function prodStage(app, names, { repository, beforeCutover, prodApp }) {
  if (!app) return beforeCutover ? { stage: "before" } : { problem: `no prod app named ${prodApp}, and the caller does not say before-cutover` };
  const found = names.map((name) => [name, componentsOf(app.spec).find((c) => c.name === name)]);
  const absent = found.filter(([, c]) => !c).map(([name]) => name);
  if (absent.length > 0) return { problem: `${prodApp} has no component ${absent.join(", ")}` };
  const others = unnamed(app.spec, names, repository);
  if (others.length > 0) return { problem: `${prodApp} also builds ${others.join(", ")} from ${repository}: name it in components` };
  const on = found.filter(([, c]) => sourceOf(c)?.repo === repository && sourceOf(c)?.branch === BRANCH);
  if (on.length === 0) return beforeCutover ? { stage: "before" } : { problem: `${prodApp} does not build ${BRANCH}, and the caller does not say before-cutover` };
  if (on.length < found.length) return { problem: `only ${on.map(([name]) => name).join(", ")} of ${prodApp} builds ${BRANCH}` };
  const off = on.filter(([, c]) => sourceOf(c).deploy_on_push !== true).map(([name]) => name);
  return off.length > 0 ? { problem: `${prodApp} does not deploy ${BRANCH} by itself: deploy_on_push is off on ${off.join(", ")}` } : { stage: "live" };
}

/** The variables a component's build reads, { KEY: { value, type } }: its own over the app's; only RUN_TIME keeps a variable out of the build. */
function buildEnvs(spec, name) {
  const own = componentsOf(spec).find((c) => c.name === name)?.envs ?? [];
  const all = Object.fromEntries([...(spec?.envs ?? []), ...own].map((env) => [env.key, env]));
  return Object.fromEntries(Object.entries(all).filter(([, env]) => env.scope !== "RUN_TIME"));
}

/** A build setting as text; the source folder with no slash around it: « / » and none are the repository's root. */
const fieldOf = (component, field) => (field === "source_dir" ? (component?.[field] ?? "").split("/").filter(Boolean).join("/") : (component?.[field] ?? ""));

/** Why one variable read at build stops the promotion, null when it does not. */
function envProblem(left, right, hasProd) {
  const values = [left, right].filter(Boolean);
  if (values.some((env) => env.type === "SECRET")) return "a secret is read at build";
  const commitOnly = values.every((env) => COMMIT_VALUE.test(env.value ?? ""));
  if (!hasProd) return commitOnly ? null : "read at build, where only the commit may be";
  if (values.length === 2 && (commitOnly || left.value === right.value)) return null;
  return "read at build, and dev and prod differ";
}

/**
 * Why dev and prod would not build alike, by component and key, never a value.
 * @param {object} dev the dev app's spec
 * @param {object | null} prod the prod app's spec, null while no prod app builds `production`: then only the commit may be read at build
 */
export function parityProblems(dev, prod, names) {
  return names.flatMap((name) => {
    const [left, right] = [buildEnvs(dev, name), prod ? buildEnvs(prod, name) : {}];
    const keys = [...new Set([...Object.keys(left), ...Object.keys(right)])].sort((a, b) => a.localeCompare(b));
    const envs = keys.map((key) => [key, envProblem(left[key], right[key], Boolean(prod))]).filter(([, problem]) => problem);
    const [a, b] = [dev, prod].map((spec) => componentsOf(spec).find((c) => c.name === name));
    const fields = prod ? BUILD_FIELDS.filter((field) => fieldOf(a, field) !== fieldOf(b, field)).map((field) => [field, "dev and prod differ"]) : [];
    return [...envs, ...fields].map(([what, problem]) => `${name}/${what}: ${problem}`);
  });
}

/** Null when dev's journeys of the commit are green (the last run of the check, by GitHub Actions), else why not. */
export function journeysProblem(checkRuns, check) {
  const runs = checkRuns.filter((run) => run.name === check && run.app?.slug === "github-actions");
  const last = runs.sort((a, b) => Date.parse(b.started_at ?? 0) - Date.parse(a.started_at ?? 0))[0];
  if (!last) return `« ${check} » did not run on this commit`;
  return last.conclusion === "success" ? null : `« ${check} » is ${last.conclusion ?? last.status} on this commit`;
}

/**
 * The release's name: the release tag the commit already has (YYYY.MM.DD.N, vX.Y.Z), else the next prod-YYYY.MM.DD.N of the day.
 * @param {string[]} promised the names approval issues already carry: their tag may not be set yet
 */
export function releaseName(tags, sha, day, promised = []) {
  const own = tags.filter((tag) => tag.sha === sha).map((tag) => tag.name);
  const known = own.find((name) => RELEASE_TAG.test(name)) ?? own.find((name) => name.startsWith("prod-"));
  if (known) return known;
  const prefix = `prod-${day}.`;
  const taken = [...tags.map((tag) => tag.name), ...promised].filter((name) => name.startsWith(prefix));
  return `${prefix}${Math.max(0, ...taken.map((name) => Number(name.slice(prefix.length)) || 0)) + 1}`;
}

/** The day in Montréal, YYYY.MM.DD. */
export const dayOf = (date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" }).format(date).replaceAll("-", ".");

const titleOf = (sha, name) => `Promote ${short(sha)} to prod (${name})`;

export function approvalIssue({ sha, name, devApp, prodApp, production, repository }) {
  const from = production ? `https://github.com/${repository}/compare/${production}...${sha}` : `https://github.com/${repository}/commit/${sha}`;
  return {
    title: titleOf(sha, name),
    body: [
      `Comment \`approve\` to move \`${BRANCH}\` to the commit ${devApp} runs, or \`deny\` to close.`,
      "",
      `- What changes: ${from}`,
      `- Prod app: ${prodApp}`,
      "- Checked: one commit on dev, on main's line, dev's journeys green, dev and prod build alike.",
      "",
      `commit: ${sha}`,
      `release: ${name}`,
    ].join("\n"),
  };
}

/** The commit and the release's name an approval issue carries. */
export function readApproval(body) {
  const sha = /^commit: ([0-9a-f]{40})\r?$/m.exec(body ?? "")?.[1];
  const name = /^release: ([\w.-]{1,60})\r?$/m.exec(body ?? "")?.[1];
  return sha && name ? { sha, name } : null;
}

/**
 * What the founder approved, from the event of the comment; { problem } when the issue is no longer the one approved. A run can be started
 * again for thirty days with its first event, and an issue's text can be edited: the issue must still be open, with the very text of the event.
 */
export function approvalOf(event, issue) {
  if (event?.action !== "created" || event.comment?.body !== "approve") return { problem: "the comment is not exactly « approve »" };
  if (issue?.state !== "open") return { problem: "the issue is closed: ask for a new promotion" };
  if (issue.body !== event.issue.body || issue.title !== event.issue.title) return { problem: "the issue was edited after the approve" };
  const approval = readApproval(event.issue.body);
  if (!approval) return { problem: "the issue names no commit and release" };
  return event.issue.title === titleOf(approval.sha, approval.name) ? approval : { problem: "the issue's title and text do not name the same promotion" };
}

/** Where a prod deployment stands: { done }, { wait }, or { problem } naming the component on another commit once the wait is over. */
export function prodState(active, latest, names, sha, timeIsUp) {
  const commitOf = (name) => componentsOf(active).find((c) => c.name === name)?.source_commit_hash ?? "no commit";
  const late = names.filter((name) => commitOf(name) !== sha);
  if (late.length === 0) return { done: true };
  const failed = FAILED_PHASES.includes(latest?.phase) && componentsOf(latest).some((c) => c.source_commit_hash === sha);
  const where = late.map((name) => `${name} runs ${commitOf(name)}`).join(", ");
  if (failed) return { problem: `the prod deployment of ${short(sha)} ended ${latest.phase}: ${where}. Redeploy it on App Platform, then approve again` };
  return timeIsUp ? { problem: `prod does not run ${short(sha)} in time: ${where}` } : { wait: true };
}

/** A JSON client of one API: `null` when a read finds nothing (404), an error that names the call on any other failure. */
export const client = (base, token, fetcher = fetch) => async (method, path, body) => {
  const address = new URL(path, base);
  if (address.origin !== base) throw new Error(`${method} leaves ${base}`);
  const response = await fetcher(address.href, {
    method,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(30_000),
  });
  if (response.status === 404 && method === "GET") return null;
  if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}`);
  return response.status === 204 ? {} : response.json();
};

/** Every page of a GitHub list. */
async function pages(github, path, pick = (page) => page) {
  const out = [];
  for (let page = 1; ; page++) {
    const items = pick(await github("GET", `${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`)) ?? [];
    out.push(...items);
    if (items.length < 100) return out;
  }
}

/** The app of that name (its id and spec), null when the team has none. */
async function appNamed(ocean, name) {
  const found = await ocean("GET", "/v2/apps?per_page=200");
  return found?.apps?.find((app) => app.spec?.name === name) ?? null;
}

/** The questions git and GitHub answer about a commit; refused by an exception, else the decision and where `production` stands. */
async function checkCommit({ github, repo, journeysCheck }, sha) {
  const compare = async (base, head) => (await github("GET", `${repo}/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}`))?.status ?? "unknown";
  const production = (await github("GET", `${repo}/git/ref/heads/${BRANCH}`))?.object?.sha ?? null;
  if (production !== null && !SHA.test(production)) refuse(`GitHub gave no commit for ${BRANCH}`);
  const decision = decide({
    sha,
    mainFromSha: await compare(sha, "main"),
    shaFromProduction: production && (await compare(production, sha)),
  });
  if (decision.action === "refuse") refuse(decision.reason);
  const runs = await pages(github, `${repo}/commits/${sha}/check-runs`, (page) => page?.check_runs);
  const red = journeysProblem(runs, journeysCheck);
  if (red) refuse(red);
  return { decision, production };
}

/** The open approval issues of a promotion: ours, by the workflow's bot, never another workflow's `prod-approval`. */
const openPromotions = async ({ github, repo }) =>
  (await pages(github, `${repo}/issues?state=open&labels=${LABEL}`)).filter((i) => !i.pull_request && i.user?.login === BOT && i.title.startsWith("Promote "));

/** Whether a promotion said on its issue that it started: `production` may have moved. */
const hasStarted = async ({ github, repo }, number) =>
  (await pages(github, `${repo}/issues/${number}/comments`)).some((c) => c.user?.login === BOT && c.body?.startsWith(STARTED));

/** Close an approval issue, and say what is true: apply marks the issue before it reads its state, this closes it before it reads the mark. */
async function closeUndone(ctx, number, why) {
  const { github, repo } = ctx;
  await github("PATCH", `${repo}/issues/${number}`, { state: "closed", state_reason: "not_planned" });
  const what = (await hasStarted(ctx, number)) ? `the promotion had already started: see where \`${BRANCH}\` stands` : "nothing promoted";
  await github("POST", `${repo}/issues/${number}/comments`, { body: `${why}, ${what}.` });
  return what;
}

/** The prod app and its stage, refused by an exception when it is neither live nor before its cutover. */
async function prodOf({ prod, prodApp, components, repository, beforeCutover }) {
  const app = await appNamed(prod, prodApp);
  const { stage, problem } = prodStage(app, components, { repository, beforeCutover, prodApp });
  if (problem) refuse(problem);
  return { app, live: stage === "live" };
}

async function devOf({ dev, devApp }) {
  return (await appNamed(dev, devApp)) ?? refuse(`no dev app named ${devApp}`);
}

/** Refused when dev and prod would not build alike; before the cutover, there is no prod build to compare with. */
function checkParity({ components }, devSpec, prodSpec) {
  const differences = parityProblems(devSpec, prodSpec, components);
  if (differences.length > 0) refuse(`dev and prod would not build alike:\n- ${differences.join("\n- ")}`);
}

/** The names approval issues gave, closed ones too: a denied promotion that had started may still set its tag. */
const promisedNames = async ({ github, repo }) =>
  ((await github("GET", `${repo}/issues?state=all&labels=${LABEL}&sort=created&direction=desc&per_page=100`)) ?? []).map((i) => readApproval(i.body)?.name).filter(Boolean);

export async function request(ctx) {
  const { github, repo, repository, components, devApp, prodApp, now, log } = ctx;
  const app = await devOf(ctx);
  const { sha, problem } = agreedCommit(app.active_deployment, components);
  if (problem) refuse(`${devApp}: ${problem}`);

  const { decision, production } = await checkCommit(ctx, sha);
  const { app: prodNow, live } = await prodOf(ctx);
  const open = await openPromotions(ctx);
  const same = open.find((issue) => readApproval(issue.body)?.sha === sha);
  if (decision.action === "noop" && !same) {
    const state = live ? prodState(prodNow.active_deployment, undefined, components, sha, true) : { done: true };
    return state.problem ? refuse(`${decision.reason}, but ${state.problem}`) : log(`Nothing to promote: ${decision.reason}.`);
  }
  checkParity(ctx, app.spec, live ? prodNow.spec : null);
  if (same) return log(`Already asked: ${same.html_url}`);

  const tags = (await pages(github, `${repo}/tags`)).map((tag) => ({ name: tag.name, sha: tag.commit.sha }));
  const name = releaseName(tags, sha, dayOf(now()), await promisedNames(ctx));
  const opened = await github("POST", `${repo}/issues`, { ...approvalIssue({ sha, name, devApp, prodApp, production, repository }), labels: [LABEL] });
  // A promotion that started keeps its issue: its own run, or the next one that succeeds, closes it.
  for (const old of open) if (!(await hasStarted(ctx, old.number))) await closeUndone(ctx, old.number, `Superseded by #${opened.number}`);
  return log(`Waits for the founder's approve: ${opened.html_url}`);
}

export async function deny(ctx) {
  const { github, repo, event, log } = ctx;
  if (event?.action !== "created" || event.comment?.body !== "deny") refuse("the comment is not exactly « deny »");
  const { number } = event.issue;
  if ((await github("GET", `${repo}/issues/${number}`))?.state !== "open") refuse("the issue is already closed");
  return log(`Denied, ${await closeUndone(ctx, number, "Denied")}.`);
}

/** Wait until every named prod component runs the commit. */
async function waitForProd({ prod, components, sleep, now, timeoutMs }, id, sha) {
  const end = now().getTime() + timeoutMs;
  for (;;) {
    const app = (await prod("GET", `/v2/apps/${id}`))?.app;
    const latest = (await prod("GET", `/v2/apps/${id}/deployments?per_page=1`))?.deployments?.[0];
    const state = prodState(app?.active_deployment, latest, components, sha, now().getTime() >= end);
    if (state.problem) refuse(state.problem);
    if (state.done) return;
    await sleep(20_000);
  }
}

/** Whether the release's tag is already on the commit; refused when it is on another one: a tag is never moved. */
async function isTagged({ github, repo }, name, sha) {
  if (!(await github("GET", `${repo}/git/ref/tags/${name}`))) return false;
  const ref = encodeURIComponent(`refs/tags/${name}`);
  const commit = (await github("GET", `${repo}/commits/${ref}`))?.sha;
  return commit === sha || refuse(`the tag ${name} is already on another commit`);
}

/** Move `production` to the commit, never by force, and read it back. */
async function moveProduction({ github, writer, repo, sleep }, action, sha) {
  if (action === "create") await writer("POST", `${repo}/git/refs`, { ref: `refs/heads/${BRANCH}`, sha });
  if (action === "forward") await writer("PATCH", `${repo}/git/refs/heads/${BRANCH}`, { sha, force: false });
  for (let left = 5; left > 0; left--) {
    if ((await github("GET", `${repo}/git/ref/heads/${BRANCH}`))?.object?.sha === sha) return;
    await sleep(2_000);
  }
  refuse(`${BRANCH} is not at ${short(sha)} after the write`);
}

async function promote(ctx, number) {
  const { github, writer, repo, prodApp, event, log, output } = ctx;
  const issueNow = () => github("GET", `${repo}/issues/${number}`);
  const say = (body) => github("POST", `${repo}/issues/${number}/comments`, { body });
  const { sha, name, problem } = approvalOf(event, await issueNow());
  if (problem) refuse(problem);
  const { decision } = await checkCommit(ctx, sha);
  const { app, live } = await prodOf(ctx);
  // Either spec may have changed since the issue was opened.
  checkParity(ctx, (await devOf(ctx)).spec, live ? app.spec : null);
  const tagged = await isTagged(ctx, name, sha);

  // Said first, read second: a `deny` closes first and reads this second, so one of the two always sees the other.
  await say(`${STARTED}: \`${BRANCH}\` goes to ${sha}.`);
  const last = approvalOf(event, await issueNow());
  if (last.problem) refuse(last.problem);
  await moveProduction(ctx, decision.action, sha);
  log(`${decision.reason}.`);

  if (live) await waitForProd(ctx, app.id, sha);
  // Before the tag: whatever happens next, a commit that is live is probed.
  output("sha", sha);
  output("live", String(live));
  if (live && !tagged) await writer("POST", `${repo}/git/refs`, { ref: `refs/tags/${name}`, sha });
  const said = live
    ? `Prod runs ${sha}, release ${name}.`
    : `\`${BRANCH}\` is at ${sha}. ${prodApp} does not build \`${BRANCH}\` yet (before its cutover): no deployment, no tag.`;
  await say(said);
  await github("PATCH", `${repo}/issues/${number}`, { state: "closed", state_reason: "completed" });
  // Promotions run one at a time: another one that started has failed, and this one follows it.
  for (const old of await openPromotions(ctx)) if (old.number !== number && (await hasStarted(ctx, old.number))) await closeUndone(ctx, old.number, `Followed by #${number}`);
  return log(said);
}

export async function apply(ctx) {
  const { github, repo, event } = ctx;
  const number = event?.issue?.number;
  try {
    return await promote(ctx, number);
  } catch (error) {
    // A closed issue already says how it ended.
    const issue = await github("GET", `${repo}/issues/${number}`).catch(() => null);
    if (issue?.state !== "open") throw error;
    const at = (await github("GET", `${repo}/git/ref/heads/${BRANCH}`).catch(() => null))?.object?.sha ?? "unknown or absent";
    await github("POST", `${repo}/issues/${number}/comments`, { body: `Not finished: ${error.message}. \`${BRANCH}\`: ${at}.` }).catch(() => null);
    throw error;
  }
}

function contextFrom(env) {
  const line = (file, text) => file && appendFileSync(file, `${text}\n`);
  return {
    repository: env.GITHUB_REPOSITORY,
    repo: `/repos/${env.GITHUB_REPOSITORY}`,
    github: client("https://api.github.com", env.GH_TOKEN),
    writer: client("https://api.github.com", env.PRODUCTION_TOKEN),
    dev: client("https://api.digitalocean.com", env.DO_DEV_TOKEN),
    prod: client("https://api.digitalocean.com", env.DO_PROD_TOKEN),
    devApp: env.DEV_APP,
    prodApp: env.PROD_APP,
    components: (env.COMPONENTS ?? "").split(",").map((c) => c.trim()).filter(Boolean),
    journeysCheck: env.JOURNEYS_CHECK,
    beforeCutover: env.BEFORE_CUTOVER === "true",
    event: env.GITHUB_EVENT_PATH ? JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8")) : null,
    timeoutMs: 30 * 60_000,
    now: () => new Date(),
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
    log: (text) => { console.log(text); line(env.GITHUB_STEP_SUMMARY, text); },
    output: (key, value) => line(env.GITHUB_OUTPUT, `${key}=${value}`),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const run = { request, apply, deny }[process.argv[2]];
  if (!run) throw new Error("usage: promote-prod.mjs request|apply|deny");
  const ctx = contextFrom(process.env);
  try {
    await run(ctx);
  } catch (error) {
    ctx.log(`Refused: ${error.message}`);
    console.error(`::error title=promote-prod::${error.message.replaceAll("\n", "%0A")}`);
    process.exitCode = 1;
  }
}
