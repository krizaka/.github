#!/usr/bin/env node
/* The promotion of a product, dev's exact commit to prod (krizaka-internal#8036), the commands behind promote-prod.yml:

     request   reads the commit each named component of the dev app built, and refuses when they disagree, when the commit is not a step
               forward of `production` on main's line, when dev's journeys of that commit are not green, or when dev and prod would not
               build alike; else opens one issue « Promote <sha> to prod » (label prod-approval) and closes the one it supersedes
     apply     (after the founder's approve) asks every question that git and GitHub answer again, moves `production` forward, waits until
               every prod component runs the commit, sets the release's tag, reports on the issue and closes it

   env: GITHUB_REPOSITORY, GH_TOKEN, PRODUCTION_TOKEN (apply), DO_DEV_TOKEN, DO_PROD_TOKEN, DEV_APP, PROD_APP, COMPONENTS, JOURNEYS_CHECK, ISSUE.
   `production` is never forced and never moves backwards. A value of a variable is never printed, only its key.
   The decisions are pure and exported (tests/promote-prod.test.mjs); the two DigitalOcean tokens only read. */
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const BRANCH = "production";
export const LABEL = "prod-approval";
const BOT = "github-actions[bot]";
const SHA = /^[0-9a-f]{40}$/;
const RELEASE_TAG = /^v?\d+\.\d+\.\d+(\.\d+)?$/;
const COMMIT_VALUE = /^\$\{[\w-]+\.COMMIT_HASH\}$/;
const COMPONENT_KINDS = ["services", "static_sites", "workers", "jobs", "functions"];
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
  return { problem: `the components do not run one commit: ${built.map(([name, commit]) => `${name} ${commit}`).join(", ")}` };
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

/** Whether every named component of the prod app is built from `production` (false before the product's cutover, and without an app). */
export const buildsProduction = (spec, names) =>
  Boolean(spec) && names.every((name) => componentsOf(spec).some((c) => c.name === name && (c.github ?? c.git ?? c.gitlab)?.branch === BRANCH));

/** The variables a component's build reads, { KEY: { value, type } }: its own over the app's; a variable with no scope is read at both. */
function buildEnvs(spec, name) {
  const own = componentsOf(spec).find((c) => c.name === name)?.envs ?? [];
  const all = Object.fromEntries([...(spec?.envs ?? []), ...own].map((env) => [env.key, env]));
  return Object.fromEntries(Object.entries(all).filter(([, env]) => (env.scope ?? "RUN_AND_BUILD_TIME") !== "RUN_TIME" && env.scope !== "UNSET"));
}

/**
 * Why dev and prod would not build alike, by component and key, never a value.
 * @param {object} dev the dev app's spec
 * @param {object | null} prod the prod app's spec, null while no prod app builds `production`: then only the commit may be read at build
 */
export function parityProblems(dev, prod, names) {
  return names.flatMap((name) => {
    const [left, right] = [buildEnvs(dev, name), prod ? buildEnvs(prod, name) : {}];
    return [...new Set([...Object.keys(left), ...Object.keys(right)])].sort().flatMap((key) => {
      const values = [left[key], right[key]].filter(Boolean);
      if (values.some((env) => env.type === "SECRET")) return [`${name}/${key}: a secret is read at build`];
      if (values.every((env) => COMMIT_VALUE.test(env.value ?? ""))) return [];
      if (!prod) return [`${name}/${key}: read at build, where only the commit may be`];
      return left[key]?.value === right[key]?.value ? [] : [`${name}/${key}: read at build, and dev and prod differ`];
    });
  });
}

/** Null when dev's journeys of the commit are green (the last run of the check, by GitHub Actions), else why not. */
export function journeysProblem(checkRuns, check) {
  const runs = checkRuns.filter((run) => run.name === check && run.app?.slug === "github-actions");
  const last = runs.sort((a, b) => Date.parse(b.started_at ?? 0) - Date.parse(a.started_at ?? 0))[0];
  if (!last) return `« ${check} » did not run on this commit`;
  return last.conclusion === "success" ? null : `« ${check} » is ${last.conclusion ?? last.status} on this commit`;
}

/** The release's name: the release tag the commit already has (YYYY.MM.DD.N, vX.Y.Z), else the next prod-YYYY.MM.DD.N of the day. */
export function releaseName(tags, sha, day) {
  const own = tags.filter((tag) => tag.sha === sha).map((tag) => tag.name);
  const known = own.find((name) => RELEASE_TAG.test(name)) ?? own.find((name) => name.startsWith("prod-"));
  if (known) return known;
  const prefix = `prod-${day}.`;
  const last = Math.max(0, ...tags.filter((tag) => tag.name.startsWith(prefix)).map((tag) => Number(tag.name.slice(prefix.length)) || 0));
  return `${prefix}${last + 1}`;
}

/** The day in Montréal, YYYY.MM.DD. */
export const dayOf = (date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" }).format(date).replaceAll("-", ".");

export function approvalIssue({ sha, name, devApp, prodApp, production, repository }) {
  const from = production ? `https://github.com/${repository}/compare/${production}...${sha}` : `https://github.com/${repository}/commit/${sha}`;
  return {
    title: `Promote ${short(sha)} to prod (${name})`,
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

/** Where a prod deployment stands: { done }, { wait }, or { problem } naming the component on another commit once the wait is over. */
export function prodState(active, latest, names, sha, timeIsUp) {
  const commitOf = (name) => componentsOf(active).find((c) => c.name === name)?.source_commit_hash ?? "no commit";
  const late = names.filter((name) => commitOf(name) !== sha);
  if (late.length === 0) return { done: true };
  const failed = FAILED_PHASES.includes(latest?.phase) && componentsOf(latest).some((c) => c.source_commit_hash === sha);
  const where = late.map((name) => `${name} runs ${commitOf(name)}`).join(", ");
  if (failed) return { problem: `the prod deployment of ${short(sha)} ended ${latest.phase}: ${where}` };
  return timeIsUp ? { problem: `prod does not run ${short(sha)} in time: ${where}` } : { wait: true };
}

/** A JSON client of one API: `null` on a 404, an error that names the call on any other failure. */
export const client = (base, token, fetcher = fetch) => async (method, path, body) => {
  const response = await fetcher(base + path, {
    method,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(30_000),
  });
  if (response.status === 404) return null;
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
  const compare = async (base, head) => (await github("GET", `${repo}/compare/${base}...${head}`))?.status ?? "unknown";
  const production = (await github("GET", `${repo}/git/ref/heads/${BRANCH}`))?.object?.sha ?? null;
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

export async function request(ctx) {
  const { github, dev, prod, repo, repository, components, devApp, prodApp, now, log } = ctx;
  const app = await appNamed(dev, devApp);
  if (!app) refuse(`no dev app named ${devApp}`);
  const { sha, problem } = agreedCommit(app.active_deployment, components);
  if (problem) refuse(`${devApp}: ${problem}`);

  const { decision, production } = await checkCommit(ctx, sha);
  if (decision.action === "noop") return log(`Nothing to promote: ${decision.reason}.`);

  const live = await appNamed(prod, prodApp);
  const spec = buildsProduction(live?.spec, components) ? live.spec : null;
  const differences = parityProblems(app.spec, spec, components);
  if (differences.length > 0) refuse(`dev and prod would not build alike:\n- ${differences.join("\n- ")}`);

  const waiting = await openPromotions(ctx);
  const same = waiting.find((issue) => readApproval(issue.body)?.sha === sha);
  if (same) return log(`Already asked: ${same.html_url}`);
  const tags = (await pages(github, `${repo}/tags`)).map((tag) => ({ name: tag.name, sha: tag.commit.sha }));
  const name = releaseName(tags, sha, dayOf(now()));
  const opened = await github("POST", `${repo}/issues`, { ...approvalIssue({ sha, name, devApp, prodApp, production, repository }), labels: [LABEL] });
  for (const old of waiting) {
    await github("POST", `${repo}/issues/${old.number}/comments`, { body: `Superseded by #${opened.number}, nothing promoted.` });
    await github("PATCH", `${repo}/issues/${old.number}`, { state: "closed", state_reason: "not_planned" });
  }
  return log(`Waits for the founder's approve: ${opened.html_url}`);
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

/** Set the release's name on the commit; a tag of that name on another commit is refused, never moved. */
async function tagRelease({ github, writer, repo }, name, sha) {
  const path = `${repo}/git/ref/tags/${name}`;
  const there = await github("GET", path);
  if (!there) return writer("POST", `${repo}/git/refs`, { ref: `refs/tags/${name}`, sha });
  const commit = (await github("GET", `${repo}/commits/${name}`))?.sha;
  return commit === sha ? there : refuse(`the tag ${name} is already on another commit`);
}

export async function apply(ctx) {
  const { github, writer, prod, repo, components, prodApp, issue, log, output } = ctx;
  const approval = readApproval((await github("GET", `${repo}/issues/${issue}`))?.body);
  if (!approval) refuse("the issue names no commit and release");
  const { sha, name } = approval;
  // The issue's text can be edited: what it names passes the same checks again before the branch moves.
  const { decision } = await checkCommit(ctx, sha);
  if (decision.action === "create") await writer("POST", `${repo}/git/refs`, { ref: `refs/heads/${BRANCH}`, sha });
  if (decision.action === "forward") await writer("PATCH", `${repo}/git/refs/heads/${BRANCH}`, { sha, force: false });
  log(`${decision.reason}.`);

  const app = await appNamed(prod, prodApp);
  const live = buildsProduction(app?.spec, components);
  if (live) {
    await waitForProd(ctx, app.id, sha);
    await tagRelease(ctx, name, sha);
  }
  output("sha", sha);
  output("live", String(live));
  const said = live
    ? `Prod runs ${sha}, release ${name}.`
    : `\`${BRANCH}\` is at ${sha}. ${prodApp} does not build \`${BRANCH}\` yet (before its cutover): no deployment, no tag.`;
  await github("POST", `${repo}/issues/${issue}/comments`, { body: said });
  await github("PATCH", `${repo}/issues/${issue}`, { state: "closed", state_reason: "completed" });
  return log(said);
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
    issue: Number(env.ISSUE),
    timeoutMs: 30 * 60_000,
    now: () => new Date(),
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
    log: (text) => { console.log(text); line(env.GITHUB_STEP_SUMMARY, text); },
    output: (key, value) => line(env.GITHUB_OUTPUT, `${key}=${value}`),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const run = { request, apply }[process.argv[2]];
  if (!run) throw new Error("usage: promote-prod.mjs request|apply");
  const ctx = contextFrom(process.env);
  try {
    await run(ctx);
  } catch (error) {
    ctx.log(`Refused: ${error.message}`);
    console.error(`::error title=promote-prod::${error.message.replaceAll("\n", "%0A")}`);
    process.exitCode = 1;
  }
}
