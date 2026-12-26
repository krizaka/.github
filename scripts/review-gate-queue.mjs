#!/usr/bin/env node
// The review gate in a merge queue (krizaka-internal#8272), run by actions/review-gate in the job `review-gate` of a repository, on merge_group.
// On a pull request the check `review-gate` is the commit status the agents' app posts on the head it reviewed. A merge group is a new commit, which
// carries none: this reads the pull requests of the group and says red unless each holds that status, as success, on its head. What cannot be read is
// red too, with the reason. The rule is the one of krizaka-agents (its `review_gate.py queue-check`).
//
//   node scripts/review-gate-queue.mjs     (GITHUB_REPOSITORY, GITHUB_EVENT_PATH, GITHUB_API_URL of the runner; GH_TOKEN: contents, pull-requests, statuses: read)
import { readFileSync, realpathSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { pathToFileURL } from "node:url";

import { oneLine } from "./sonar-gate.mjs";

export const CONTEXT = "review-gate";
const REVIEWER = "krizaka-agents[bot]";
const { bots } = JSON.parse(readFileSync(new URL("commit-identities.json", import.meta.url), "utf8"));
const REVIEWER_ID = bots.find((bot) => bot.login === REVIEWER).id;
const GROUP_REF = /\/pr-(\d{1,7})-[0-9a-f]{40}$/;
const SQUASH_TITLE = /\(#(\d{1,7})\)$/;
const TRIES = 3;
const WAIT_MS = 2000;

const short = (sha) => String(sha).slice(0, 7);
const unread = (what, why) => new Error(`${what} could not be read: ${why}`);

/** The pull request a squash commit names at the end of its first line (`title (#<n>)`). */
export function pullNumberOf(message) {
  const named = SQUASH_TITLE.exec(String(message).split("\n", 1)[0].trimEnd());
  return named ? Number(named[1]) : undefined;
}

/** The newest `review-gate` status of a commit is a success our own app posted: GitHub stamps the creator, and lists the newest first. */
function passed(statuses) {
  const newest = statuses.find((status) => status.context === CONTEXT);
  return newest?.state === "success" && newest.creator?.type === "Bot" && newest.creator.id === REVIEWER_ID;
}

async function commitsOf({ repo, group, read }) {
  const path = `repos/${repo}/compare/${group.base_sha}...${group.head_sha}`;
  const { commits = [], total_commits: total } = (await read(path)) ?? {};
  if (commits.length === 0 || commits.length !== total) throw unread(path, `${commits.length} of ${total ?? "?"} commits listed`);
  return commits;
}

async function pullProblem({ repo, read }, number) {
  const sha = (await read(`repos/${repo}/pulls/${number}`))?.head?.sha;
  if (!sha) throw unread(`#${number}`, "no head");
  const statuses = await read(`repos/${repo}/commits/${sha}/statuses?per_page=100`);
  if (!Array.isArray(statuses)) throw unread(`the statuses of #${number}`, "no list");
  return passed(statuses) ? [] : [`#${number} has no \`${CONTEXT}\` success on its head ${short(sha)}`];
}

/** The pull requests of the group: { numbers, problems }, a problem for a commit that names none and for a group whose own pull request is not in it. */
function pullsOf(group, commits) {
  const own = Number(GROUP_REF.exec(group.head_ref)[1]);
  const named = commits.map((commit) => ({ sha: commit.sha, number: pullNumberOf(commit.commit?.message) }));
  const numbers = [...new Set(named.map((commit) => commit.number).filter(Boolean))];
  const problems = named.filter((commit) => !commit.number).map((commit) => `commit ${short(commit.sha)} of the group names no pull request (\`title (#<n>)\`)`);
  if (problems.length === 0 && !numbers.includes(own)) problems.push(`#${own} gives the group its name and no commit of the group names it`);
  return { numbers, problems };
}

/** What each pull request of a merge group (`merge_group` of the event) owes; [] when every head passed. Throws on what it cannot read. */
export async function groupVerdict({ repo, group, read }) {
  if (!GROUP_REF.test(group?.head_ref) || !group.base_sha || !group.head_sha) throw new Error("this run is not a merge group: the job runs on `merge_group` alone");
  const { numbers, problems } = pullsOf(group, await commitsOf({ repo, group, read }));
  for (const number of numbers) problems.push(...(await pullProblem({ repo, read }, number)));
  return { numbers, problems };
}

export const queueProblems = async (ports) => (await groupVerdict(ports)).problems;

/** Reads GitHub's REST API: a network failure, a 5xx or a 429 is tried again, any other refusal is not. */
export function githubReader({ url, token, fetchImpl = fetch, sleep = wait }) {
  const once = async (path) => {
    const res = await fetchImpl(`${url}/${path}`, { headers: { accept: "application/vnd.github+json", authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000) });
    return res.ok ? { body: await res.json() } : { why: `HTTP ${res.status}`, again: res.status >= 500 || res.status === 429 };
  };
  return async (path) => {
    for (let tried = 1; ; tried++) {
      const answer = await once(path).catch((err) => ({ why: err.message, again: true }));
      if ("body" in answer) return answer.body;
      if (!answer.again || tried === TRIES) throw unread(path, answer.why);
      await sleep(tried * WAIT_MS);
    }
  };
}

async function main(env) {
  const { merge_group: group } = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8"));
  const read = githubReader({ url: env.GITHUB_API_URL, token: env.GH_TOKEN });
  const { numbers, problems } = await groupVerdict({ repo: env.GITHUB_REPOSITORY, group, read });
  if (problems.length > 0) throw new Error(problems.join("; "));
  const pulls = numbers.map((number) => `#${number}`).join(", ");
  console.log(`${CONTEXT}: ${oneLine(pulls)} passed the review on their heads`);
}

// The real path: a script reached through a link has to start, or its silence would read as a green.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    await main(process.env);
  } catch (err) {
    console.log(`::error title=${CONTEXT}::${oneLine(err.message)}`);
    process.exitCode = 1;
  }
}
