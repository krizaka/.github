#!/usr/bin/env node
// The conformance matrix of the org (krizaka/.github#393): every rule of docs/standards/rules.json against every active repository.
//
//   node scripts/conformance.mjs                      the matrix (markdown) on stdout
//   node scripts/conformance.mjs --json out.json      also the cells as JSON
//   node scripts/conformance.mjs --repos a,b --rules x,y   a slice
//   node scripts/conformance.mjs --validate           only the registry (every rule has its check); no network
//   node scripts/conformance.mjs --repo-list           the active repositories, comma separated (scopes the workflow's token)
//   node scripts/conformance.mjs --check-org <file>  the file lists the org's repository names, one per line: exit 1 naming each active
//                                                     repository (and krizaka-internal) that is not in it, before any scoped token is minted
//   node scripts/conformance.mjs --fail               exit 1 while a cell of a security rule fails (rules review of 2026-11-05:
//                                                     the same-day rollout holds only for the rules marked `"security": true`)
//
// Deterministic (founder 2026-11-06, « la matrice doit le prouver d'une façon déterministe »): each repository is read at one pinned
// commit (the default branch's SHA, recorded in the output), every file a check reads is recorded with the SHA-256 of what it judged,
// a live setting (rulesets, npm) with its URL and the SHA-256 of the answer. A cell is `pass`, `fail`, `unknown` (a fetch error or
// nothing readable: never pass, never fail), `manual` (no deterministic check exists: never shown as pass) or `n/a`.
//
// Active = repos.json minus archived, `Archive` and `Paused` repositories, which are listed out of scope (never « exceptions »).
// Exception: a rule marked `everyRepo` (main-protected, krizaka-internal#6814) also reaches the `Paused` ones, still in the org: a paused repository is a door.
// Split by job (ADR-026 phase D): conformance-basics (shared constants), -registry (rules, scope, snapshot), -checks (one handler per check
// type), -live (reading GitHub), -report (markdown and JSON); this file evaluates the matrix and runs it. Owner: krizaka/.github (lane platform).
// Reads GitHub with GH_TOKEN / GITHUB_TOKEN (the app token for the private ones).
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { byCodePoint } from "./conformance-basics.mjs";
import { runCheck, patternOf, lateOf, versionsReport } from "./conformance-checks.mjs";
import { liveSnapshot } from "./conformance-live.mjs";
import { renderVersions } from "./conformance-versions.mjs";
import { render, reportOf } from "./conformance-report.mjs";
import { appliesTo, doorsOf, failing, loadRules, missingFromOrg, missingMessage, readJson, scopeOf, validateRules } from "./conformance-registry.mjs";

export * from "./conformance-basics.mjs";
export * from "./conformance-checks.mjs";
export * from "./conformance-live.mjs";
export * from "./conformance-registry.mjs";
export * from "./conformance-report.mjs";

/** A check's answer as a cell state: true pass, false fail, null unknown (manual when the check is `manual`). */
export function statusOf({ ok, manual }) {
  if (manual) return "manual";
  if (ok === true) return "pass";
  if (ok === false) return "fail";
  return "unknown";
}

/** Evidence, sorted and without duplicates, so the same content gives the same text. */
function evidenceOf(result, reads) {
  const seen = new Map();
  // A check that names what proved it keeps only that (with its hash); otherwise every read is the evidence.
  const named = result.evidence?.length ? new Set(result.evidence.map((e) => e.path ?? e.url)) : null;
  for (const e of [...(result.evidence ?? []), ...reads.filter((r) => !named || named.has(r.path ?? r.url))]) {
    const key = e.path ?? e.url;
    seen.set(key, { ...seen.get(key), ...e });
  }
  return [...seen.values()].sort((a, b) => byCodePoint(String(a.path ?? a.url), String(b.path ?? b.url)));
}

/**
 * The matrix: `cells[repo][rule]` = { status: "pass" | "fail" | "unknown" | "manual" | "n/a", why, commit, check, evidence }.
 * A check that throws (a fetch error) is `unknown` with the reason, never pass nor fail.
 */
export async function evaluate(rules, snapshots, lists = {}) {
  const cells = {};
  const ruleIds = rules.map((r) => r.id);
  for (const snap of snapshots) {
    cells[snap.name] = {};
    snap.ruleIds = ruleIds;
    for (const rule of rules) {
      cells[snap.name][rule.id] = await cellOf(rule, snap, lists);
    }
  }
  return cells;
}

async function cellOf(rule, snap, lists) {
  const base = { commit: snap.commit ?? null, check: rule.check.type, evidence: [] };
  if (snap.error) return { status: "unknown", why: snap.error, ...base };
  if (!(await appliesTo(rule, snap, lists))) return { status: "n/a", why: "", ...base };
  const reason = rule.exempt?.[snap.name];
  if (reason) return { status: "n/a", why: `exempt: ${reason}`, ...base };
  const reads = snap.evidence ?? [];
  reads.length = 0;
  let result;
  try {
    result = await runCheck(rule.check, snap);
  } catch (error) {
    result = { ok: null, why: `could not read: ${String(error?.message ?? error).replace(/\s+/g, " ")}` };
  }
  return { status: statusOf(result), why: result.why ?? "", ...base, evidence: evidenceOf(result, reads) };
}

/** Counts per rule: pass, fail, unknown, manual. */
export function summarise(rules, cells) {
  return rules.map((rule) => {
    const states = Object.values(cells).map((row) => row[rule.id]?.status);
    const count = (st) => states.filter((s) => s === st).length;
    return { id: rule.id, pass: count("pass"), fail: count("fail"), unknown: count("unknown"), manual: count("manual") };
  });
}

/** The repositories that learn of a release (krizaka/.github#388); none while that list is not merged. */
function consumersList() {
  try {
    return Object.keys(readJson("orchestration/release-consumers.json").repos);
  } catch {
    return [];
  }
}

/** The site repositories (krizaka-internal#3783), generated by scripts/gen-sites.mjs. */
function sitesList() {
  try {
    return readJson("orchestration/sites.json").repos;
  } catch {
    return [];
  }
}

export async function main(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      validate: { type: "boolean", default: false },
      "check-org": { type: "string" },
      "repo-list": { type: "boolean", default: false },
      repos: { type: "string" },
      rules: { type: "string" },
      json: { type: "string" },
      fail: { type: "boolean", default: false },
    },
  });
  const rules = loadRules();
  const problems = validateRules(rules);
  if (problems.length) {
    console.error(problems.join("\n"));
    return 1;
  }
  if (values.validate) {
    console.log(`${rules.length} rules, each with its check and its fix`);
    return 0;
  }
  const { active, paused } = scopeOf(readJson("repos.json").repositories);
  const doors = doorsOf(readJson("repos.json").repositories); // paused but still a door: only the rules marked everyRepo reach them
  const reached = [...active, ...doors];
  if (values["check-org"]) {
    const orgNames = readFileSync(values["check-org"], "utf8").split(/\s+/).filter(Boolean);
    const message = missingMessage(missingFromOrg([...reached.map((r) => r.name), "krizaka-internal"], orgNames));
    if (message) console.error(message);
    return message ? 1 : 0;
  }
  if (values["repo-list"]) {
    console.log(reached.map((r) => r.name).join(","));
    return 0;
  }
  const only = values.repos?.split(",");
  const onlyRules = values.rules?.split(",");
  const picked = onlyRules ? rules.filter((r) => onlyRules.includes(r.id)) : rules;
  const targets = reached.filter((r) => !only || only.includes(r.name));
  const snapshots = [];
  for (const r of targets) snapshots.push({ ...(await liveSnapshot(r)), paused: doors.includes(r) }); // one at a time: dozens of parallel lookups exhaust the resolver
  const lists = { "orchestration/release-consumers.json": consumersList(), "orchestration/sites.json": sitesList() };
  const cells = await evaluate(picked, snapshots, lists);
  const summary = summarise(picked, cells);
  const versions = await versionsReport(snapshots);
  console.log(`${render(picked, cells, summary, paused)}\n\n### Family versions\n\n${renderVersions(versions)}`);
  const jsonOut = values.json;
  if (jsonOut) {
    const report = reportOf({ rules: picked, cells, summary, versions, paused, generatedAt: new Date().toISOString(), runUrl: process.env.RUN_URL || null, rulesCommit: process.env.GITHUB_SHA || null });
    writeFileSync(jsonOut, `${JSON.stringify(report, null, 2)}\n`);
  }
  return values.fail && failing(picked, summary).length > 0 ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(await main(process.argv.slice(2)));
