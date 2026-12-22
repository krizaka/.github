#!/usr/bin/env node
// The org's GitHub settings against the policy (krizaka-internal#6825, finding A-14): the allowed Actions and whether members may
// create public repositories are declared in policy.json (`org`) and checked, not remembered. READ-ONLY: three GET requests, no
// write; an org owner applies a setting, never this check.
//
//   node scripts/org-settings-drift.mjs   GH_TOKEN (org admin read) in the environment; prints « no drift » or each difference, exit 1 on any
//
// The rules are pure functions over the API answers; the HTTP port is injected, so the tests need no network. A live allow-list
// pattern is counted, never printed, and the token never reaches an output.
import { pathToFileURL } from "node:url";

import { loadPolicy } from "./policy.mjs";

const API = "https://api.github.com/orgs/krizaka";
const oneLine = (s) => String(s ?? "").replace(/[\r\n]+/g, " ");

/** The live answers (org, permissions, selected-actions) as the one shape the policy is compared with. */
export function liveSettings({ org, permissions, selected }) {
  return {
    allowedActions: permissions?.allowed_actions,
    githubOwnedAllowed: selected?.github_owned_allowed,
    verifiedAllowed: selected?.verified_allowed,
    patternCount: selected ? (selected.patterns_allowed ?? []).length : undefined,
    membersCanCreatePublicRepositories: org?.members_can_create_public_repositories,
  };
}

const differs = (key, want, got) => (got === want ? [] : [`org.${key}: live « ${oneLine(got)} », policy « ${want} »`]);

/** Every difference between the declared `org` section and the live settings, one readable line each. */
export function drift(declared, live) {
  const { actions } = declared;
  const out = differs("actions.allowedActions", actions.allowedActions, live.allowedActions);
  if (actions.allowedActions === "selected") {
    out.push(...differs("actions.githubOwnedAllowed", actions.githubOwnedAllowed, live.githubOwnedAllowed));
    out.push(...differs("actions.verifiedAllowed", actions.verifiedAllowed, live.verifiedAllowed));
    if (live.patternCount !== 0) out.push(`org.actions.patternsAllowed: live has ${live.patternCount} pattern(s), policy « ${actions.patternsAllowed} »`);
  }
  out.push(...differs("membersCanCreatePublicRepositories", declared.membersCanCreatePublicRepositories, live.membersCanCreatePublicRepositories));
  return out;
}

/** Reads the answers through the injected port `http(url, { headers }) -> parsed JSON`; selected-actions only when the mode is selected. */
export async function fetchState(http, { ghToken }) {
  const headers = { authorization: `Bearer ${ghToken}`, accept: "application/vnd.github+json" };
  const org = await http(API, { headers });
  const permissions = await http(`${API}/actions/permissions`, { headers });
  const selected = permissions.allowed_actions === "selected" ? await http(`${API}/actions/permissions/selected-actions`, { headers }) : null;
  return { org, permissions, selected };
}

const realHttp = async (url, { headers }) => {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`${new URL(url).host}${new URL(url).pathname}: ${res.status}`);
  return res.json();
};

export async function main(env = process.env, http = realHttp, log = console) {
  if (!env.GH_TOKEN) throw new Error("org-settings-drift: GH_TOKEN is required");
  const lines = drift(loadPolicy().org, liveSettings(await fetchState(http, { ghToken: env.GH_TOKEN })));
  if (!lines.length) {
    log.log("no drift");
    return 0;
  }
  for (const l of lines) log.log(`DRIFT ${l}`);
  return 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = await main();
  } catch (e) {
    console.error(oneLine(e.message));
    process.exitCode = 2;
  }
}
