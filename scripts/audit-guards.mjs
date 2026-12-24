#!/usr/bin/env node
// Org guard audit (docs/standards/bug-means-missing-guard.md): five checks run by
// .github/workflows/audit-guards.yml every day.
//   1. `main` requires the `CI gate` and the Sonar checks (a repository without them lets a red PR merge).
//   2. a release workflow (release-please, changesets) opens its PR with a GitHub App token: a PR opened with
//      the workflow's own token never starts CI, so the release PR sits unchecked.
//   3. every public repository has a recognised licence (spdx_id !== NOASSERTION) — except FSL repos
//      (krizaka-internal#2917), which GitHub cannot yet classify but whose verbatim FSL-1.1-ALv2 text is correct.
//   4. no public repository names a self-hosted runner in a workflow (krizaka-internal#3633): a fork PR would run its code on
//      our private machine, and a runner that does not exist leaves the job queued for ever. Private repositories may.
//   5. no repository keeps a local copy of a tool @krizaka/config ships as a bin (krizaka-internal#3649): the copy drifts
//      from the package. The list of tools is the `bin` field of the published package, never a hand list.
// Pure rules are exported and tested (tests/audit-guards.test.mjs); the network part is `main()` only.
import { pathToFileURL } from "node:url";
import { loadRegistry } from "./products.mjs";

export const FOCUS_REPOS = [
  "krizaka-com", "krizaka-ui", "krizaka-ts", "krizaka-java", "verikora", "folioviv",
  "sovkora", ".github",
];
export const REQUIRED_CHECKS = [
  { label: "CI gate", re: /^(?:[\w-]+ \/ )?CI gate$/ },
  { label: "Sonar", re: /sonar/i },
];

/**
 * Repositories whose always-reporting aggregate check has another name than `CI gate` (read from their branch
 * protection and CI on 2026-11-06, krizaka-internal#2104). Exact names: anything else still fails.
 */
export const OWN_GATES = {
  "krizaka-ui": "Type-check, test, build",
  "krizaka-java": "maven / Verify (tests, javadoc, sources)",
  sovkora: "workspace",
};

/**
 * `CI gate` is reported by the shared workflows as `<caller job> / CI gate` (docs/standards/ci-and-deploy.md).
 * @param {string[]} contexts required check names of the branch. @param {string} [repo]. @returns {string[]} problems.
 */
export function missingRequiredChecks(contexts, repo) {
  const own = repo && OWN_GATES[repo];
  return REQUIRED_CHECKS.filter(({ label, re }) => !(label === "CI gate" && own ? contexts.includes(own) : contexts.some((c) => re.test(c)))).map(
    ({ label }) => `${label} is not a required check of main`,
  );
}

const RELEASE_ACTION = /uses:\s*(googleapis\/release-please-action|google-github-actions\/release-please-action|changesets\/action)/;
const APP_TOKEN_ACTION = /uses:\s*actions\/create-github-app-token/;
const WORKFLOW_TOKEN_VALUE = /^\$\{\{\s*(github\.token|secrets\.GITHUB_TOKEN)\s*\}\}$/;

/** A `token:` / `github-token:` line whose value is the workflow token alone (read line by line: no backtracking over the whole file). */
const hasBareWorkflowToken = (yaml) =>
  yaml.split("\n").some((line) => {
    const [key, ...value] = line.trim().split(":");
    return (key === "token" || key === "github-token") && WORKFLOW_TOKEN_VALUE.test(value.join(":").trim());
  });

/** @param {string} yaml text of a workflow. @returns {string[]} problems (empty when it is not a release workflow). */
export function releaseTokenProblems(yaml) {
  if (!RELEASE_ACTION.test(yaml)) return [];
  const problems = [];
  if (!APP_TOKEN_ACTION.test(yaml)) problems.push("a release workflow without a create-github-app-token step: its PR will not run CI");
  if (hasBareWorkflowToken(yaml)) problems.push("the release action is given the workflow token alone");
  return problems;
}

/**
 * Public repositories whose spdx_id is NOASSERTION by design: GitHub cannot yet classify FSL-1.1-ALv2
 * (not in the SPDX list), so the verbatim FSL text produces NOASSERTION (krizaka-internal#2917). They are the repositories
 * the product registry classes `fair-source` (products.json): no second list here.
 */
const FSL_REPOS = new Set(loadRegistry().products.flatMap((p) => p.repos).filter((r) => r.code === "fair-source").map((r) => r.name));

/**
 * A public repo must have a recognised licence (spdx_id !== NOASSERTION) unless it is an FSL repo.
 * @param {string} repo repository name. @param {string|null} spdxId GitHub spdx_id. @returns {string[]} problems.
 */
export function noassertionProblems(repo, spdxId) {
  if (spdxId !== "NOASSERTION") return [];
  if (FSL_REPOS.has(repo)) return [];
  return [`${repo}: public repo has NOASSERTION licence — add a verbatim SPDX LICENSE file (krizaka-internal#2917)`];
}

const RUNS_ON_KEY = /^(\s*)(?:-\s+)?(runs-on|runs_on)\s*:(.*)$/;
const SELF_HOSTED = /self-hosted/i;
const withoutComment = (line) => line.replace(/(^|\s)#.*$/, "");
const indentOf = (line) => line.length - line.trimStart().length;

/**
 * Public repositories whose workflow file may still name a self-hosted runner, each with the ticket that removes it
 * (a tracked exception, never a silent skip). Key: `<repo>/<path>`.
 */
export const SELF_HOSTED_EXCEPTIONS = {
  // `[self-hosted, golden]`: no such runner exists; the job moves to a hosted runner (krizaka-internal#3635).
  "sovkora/.github/workflows/packs-golden.yml": "krizaka-internal#3635",
};

/**
 * The lines of a workflow that name `self-hosted` in a `runs-on` (a job, or an input passed to a shared workflow):
 * inline (`runs-on: self-hosted`, `[self-hosted, x]`, an expression) or as a block (list or `labels:` mapping) under the key.
 * @param {string} yaml text of a workflow. @returns {number[]} 1-based line numbers.
 */
export function selfHostedLines(yaml) {
  const lines = yaml.split("\n");
  const found = [];
  lines.forEach((raw, i) => {
    const key = RUNS_ON_KEY.exec(withoutComment(raw));
    if (!key) return;
    if (key[3].trim() !== "") {
      if (SELF_HOSTED.test(key[3])) found.push(i + 1);
      return;
    }
    const base = indentOf(raw);
    for (let j = i + 1; j < lines.length; j++) {
      const next = withoutComment(lines[j]);
      if (next.trim() === "") continue;
      if (indentOf(next) <= base && !next.trimStart().startsWith("- ")) break;
      if (indentOf(next) < base) break;
      // an input declaration (`workflow_call.inputs.runs-on`) documents itself in a description: prose is not a runner
      if (!/^\s*description\s*:/.test(next) && SELF_HOSTED.test(next)) found.push(j + 1);
    }
  });
  return [...new Set(found)].sort((a, b) => a - b);
}

/**
 * A public repository must not send a job to a self-hosted runner. @param {string} repo. @param {string} path workflow path.
 * @param {string} yaml text. @param {boolean} isPublic. @returns {string[]} problems, `repo/path:line` each.
 */
export function selfHostedProblems(repo, path, yaml, isPublic) {
  if (!isPublic || SELF_HOSTED_EXCEPTIONS[`${repo}/${path}`]) return [];
  return selfHostedLines(yaml).map(
    (line) => `${repo}/${path}:${line}: a public repository names a self-hosted runner (a fork PR would run on our machine; krizaka-internal#3633)`,
  );
}

/** Where @krizaka/config is developed: its own tool sources are not copies of themselves. */
export const CONFIG_HOME = { repo: "krizaka-ts", prefix: "packages/config/" };

/**
 * Files that still copy a tool of @krizaka/config, each with the ticket that removes the copy (a tracked exception, never
 * a silent skip). Key: `<repo>/<path>`.
 */
export const LOCAL_COPY_EXCEPTIONS = {
  // copies of `check-seo-family.mjs`, each repository moves to `krizaka-seo-family` (krizaka-com after its release #709, sovkora: the Sovkora team).
  "krizaka-com/scripts/check-seo-family.mjs": "krizaka-internal#3649",
  "sovkora/apps/web/scripts/check-seo-family.mjs": "krizaka-internal#3649",
  "krizaka-ui/apps/site/scripts/check-seo-family.mjs": "krizaka-internal#3649",
  "krizaka-java/site/scripts/check-seo-family.mjs": "krizaka-internal#3649",
  "krizaka-blog/scripts/check-seo-family.mjs": "krizaka-internal#3649",
};

const TOOL_DIRS = new Set(["scripts", "bin", "tools"]);
const SCRIPT_FILE = /^(.+)\.(?:mjs|cjs|js|ts|sh)$/;

/** The tool names of @krizaka/config: its `bin` keys without the `krizaka-` prefix (`krizaka-seo-family` -> `seo-family`). */
export const configToolStems = (bin) => Object.keys(bin ?? {}).map((name) => name.replace(/^krizaka-/, ""));

/**
 * Files of a repository that copy a shipped tool: a script under `scripts/`, `bin/` or `tools/` named `<stem>`, `check-<stem>` or `krizaka-<stem>`.
 * @param {string} repo. @param {string[]} paths every file path of the repository. @param {string[]} stems from configToolStems.
 * @returns {string[]} problems, `repo/path` each.
 */
export function localCopyProblems(repo, paths, stems) {
  const out = [];
  for (const path of paths) {
    const parts = path.split("/");
    const name = SCRIPT_FILE.exec(parts.at(-1))?.[1];
    if (!name || parts.includes("node_modules") || !parts.slice(0, -1).some((d) => TOOL_DIRS.has(d))) continue;
    if (repo === CONFIG_HOME.repo && path.startsWith(CONFIG_HOME.prefix)) continue;
    const stem = stems.find((s) => [s, `check-${s}`, `krizaka-${s}`].includes(name));
    if (!stem || LOCAL_COPY_EXCEPTIONS[`${repo}/${path}`]) continue;
    out.push(`${repo}/${path}: a local copy of @krizaka/config's \`krizaka-${stem}\` (run the bin instead; krizaka-internal#3649)`);
  }
  return out;
}

async function api(path, token) {
  const res = await fetch(`https://api.github.com/${path}`, {
    headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json" },
  });
  return { status: res.status, body: res.status === 200 ? await res.json() : null };
}

/** The gaps of one repository: the required checks of main, and the release workflows' tokens. */
async function repositoryGaps(repo, token) {
  const failures = [];
  const prot = await api(`repos/krizaka/${repo}/branches/main/protection/required_status_checks`, token);
  if (prot.status !== 200) {
    failures.push(`${repo}: required checks unreadable or absent (HTTP ${prot.status}): main is unprotected or the token cannot read it`);
  } else {
    const contexts = [...(prot.body.contexts ?? []), ...(prot.body.checks ?? []).map((c) => c.context)];
    failures.push(...missingRequiredChecks(contexts, repo).map((p) => `${repo}: ${p}`));
  }
  const list = await api(`repos/krizaka/${repo}/contents/.github/workflows`, token);
  for (const f of (list.body ?? []).filter((x) => /\.ya?ml$/.test(x.name))) {
    const file = await api(`repos/krizaka/${repo}/contents/${f.path}`, token);
    if (!file.body) continue;
    const text = Buffer.from(file.body.content, "base64").toString("utf8");
    failures.push(...releaseTokenProblems(text).map((p) => `${repo}/${f.path}: ${p}`));
  }
  return failures;
}

/** The workflow files of a public repository that name a self-hosted runner (krizaka-internal#3633). */
async function publicRunnerGaps(repo, token) {
  const failures = [];
  const list = await api(`repos/krizaka/${repo}/contents/.github/workflows`, token);
  for (const f of (list.body ?? []).filter((x) => /\.ya?ml$/.test(x.name))) {
    const file = await api(`repos/krizaka/${repo}/contents/${f.path}`, token);
    if (!file.body) continue;
    failures.push(...selfHostedProblems(repo, f.path, Buffer.from(file.body.content, "base64").toString("utf8"), true));
  }
  return failures;
}

/** Every file path of a repository's default branch (one tree call). */
async function repositoryPaths(repo, token) {
  const tree = await api(`repos/krizaka/${repo}/git/trees/HEAD?recursive=1`, token);
  return (tree.body?.tree ?? []).filter((n) => n.type === "blob").map((n) => n.path);
}

/** The bin field of the published @krizaka/config: the one source of the shipped tools. */
async function publishedConfigBin() {
  const res = await fetch("https://registry.npmjs.org/@krizaka%2fconfig/latest");
  if (!res.ok) throw new Error(`cannot read the published @krizaka/config (HTTP ${res.status})`);
  return (await res.json()).bin;
}

export async function main(env = process.env) {
  const token = env.GH_TOKEN;
  if (!token) throw new Error("GH_TOKEN (a token that can read branch protection) is required");
  const failures = [];
  for (const repo of FOCUS_REPOS) failures.push(...(await repositoryGaps(repo, token)));
  // Check every public repo for a recognised licence (krizaka-internal#2917).
  const reposRes = await api("orgs/krizaka/repos?type=public&per_page=100", token);
  if (reposRes.status !== 200) {
    failures.push(`cannot list public repos for licence check (HTTP ${reposRes.status})`);
  } else {
    for (const r of reposRes.body) {
      failures.push(...noassertionProblems(r.name, r.license?.spdx_id ?? null));
      if (!r.archived) failures.push(...(await publicRunnerGaps(r.name, token)));
    }
  }
  // Every repository of the organisation, private ones included (krizaka-internal#3649).
  const stems = configToolStems(await publishedConfigBin());
  const all = await api("orgs/krizaka/repos?per_page=100", token);
  if (all.status !== 200) {
    failures.push(`cannot list the organisation's repositories for the local-copy check (HTTP ${all.status})`);
  } else {
    for (const r of all.body.filter((x) => !x.archived)) failures.push(...localCopyProblems(r.name, await repositoryPaths(r.name, token), stems));
  }
  if (failures.length) {
    console.error(`${failures.length} guard gap(s):\n- ${failures.join("\n- ")}`);
    return 1;
  }
  console.log(`guards ok on ${FOCUS_REPOS.length} repositories; licence check ok`);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exit(await main());
