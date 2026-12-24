// The GitHub reads of krizaka-deploy: the headers of a request, and the head commit of a branch.
import { GuardError } from "./errors.mjs";

/** The headers of a GitHub read; the token of GITHUB_TOKEN / GH_TOKEN is sent when the run has one (a private repository answers 404 without it). */
export function githubHeaders(env, accept) {
  const token = env.GITHUB_TOKEN || env.GH_TOKEN;
  return { ...(accept ? { accept } : {}), "user-agent": "krizaka-deploy", ...(token ? { authorization: `Bearer ${token}` } : {}) };
}

/**
 * GitHub's answer for the head commit of `branch` of `repo`, in the media type asked: `application/vnd.github.sha` is the sha as
 * text, `application/vnd.github+json` the commit with its date.
 * @throws GuardError("commit") when GitHub cannot be reached or does not answer 200
 */
export async function readHead(repo, branch, { fetch, env, accept }) {
  let res;
  try {
    res = await fetch(`https://api.github.com/repos/${repo}/commits/${encodeURIComponent(branch)}`, { headers: githubHeaders(env, accept), signal: AbortSignal.timeout(15_000) });
  } catch (error) {
    throw new GuardError("commit", `cannot read the head of ${repo}@${branch}: ${error.message}`);
  }
  if (res.status !== 200) throw new GuardError("commit", `cannot read the head of ${repo}@${branch} (GitHub answered ${res.status})`);
  return res;
}
