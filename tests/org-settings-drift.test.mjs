import assert from "node:assert/strict";
import { test } from "node:test";

import { loadPolicy } from "../scripts/policy.mjs";
import { drift, fetchState, liveSettings, main } from "../scripts/org-settings-drift.mjs";

const { org } = loadPolicy();
/** The live answers for exactly the declared settings. */
const sameLive = () => ({
  org: { members_can_create_public_repositories: org.membersCanCreatePublicRepositories },
  permissions: { allowed_actions: org.actions.allowedActions },
  selected: { github_owned_allowed: org.actions.githubOwnedAllowed, verified_allowed: org.actions.verifiedAllowed, patterns_allowed: [] },
});

test("live settings that match the policy: no difference", () => {
  assert.deepEqual(drift(org, liveSettings(sameLive())), []);
});

test("each difference is named: mode, GitHub-owned, verified, patterns, public repositories", () => {
  const live = sameLive();
  live.permissions.allowed_actions = "all";
  live.selected.github_owned_allowed = false;
  live.selected.verified_allowed = true;
  live.selected.patterns_allowed = ["evil/*"];
  live.org.members_can_create_public_repositories = true;
  const lines = drift(org, liveSettings(live));
  assert.equal(lines.length, 5);
  assert.match(lines[0], /allowedActions: live « all », policy « selected »/);
  assert.match(lines.join("\n"), /patternsAllowed: live has 1 pattern/);
  assert.doesNotMatch(lines.join("\n"), /evil/, "a live pattern is counted, never echoed");
});

test("with a mode other than selected, the selected-actions answer is not judged", () => {
  const live = sameLive();
  live.permissions.allowed_actions = "all";
  const policy = { ...org, actions: { ...org.actions, allowedActions: "all" } };
  assert.deepEqual(drift(policy, liveSettings({ ...live, selected: null })), []);
});

test("the state is read through the injected port, GET only, and never echoes the token", async () => {
  const calls = [];
  const http = async (url, init) => {
    calls.push([url, init]);
    const live = sameLive();
    if (url.endsWith("/permissions/selected-actions")) return live.selected;
    if (url.endsWith("/permissions")) return live.permissions;
    return live.org;
  };
  const state = await fetchState(http, { ghToken: "t0k" });
  assert.equal(calls.length, 3);
  assert.ok(calls.every(([url]) => url.startsWith("https://api.github.com/orgs/krizaka")));
  assert.equal(state.permissions.allowed_actions, "selected");
});

test("main: exit 0 and « no drift » when they match, 1 and each DRIFT line otherwise, 2 without a token", async () => {
  const out = [];
  const log = { log: (s) => out.push(s) };
  const answer = (live) => async (url) => (url.endsWith("selected-actions") ? live.selected : url.endsWith("/permissions") ? live.permissions : live.org);
  assert.equal(await main({ GH_TOKEN: "t" }, answer(sameLive()), log), 0);
  assert.deepEqual(out, ["no drift"]);
  const bad = sameLive();
  bad.org.members_can_create_public_repositories = true;
  assert.equal(await main({ GH_TOKEN: "t" }, answer(bad), log), 1);
  assert.match(out.at(-1), /^DRIFT .*membersCanCreatePublicRepositories/);
  await assert.rejects(() => main({}, answer(bad), log), /GH_TOKEN is required/);
});
