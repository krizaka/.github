// WHY  The registry of rules (docs/standards/rules.json), the scope (which repositories are active), the snapshot a check reads and which rules concern which repository are about WHAT is judged, not how.
// WHAT `loadRules`, `validateRules`, `failing`, `exemptionProblems`, `scopeOf`, `snapshotOf`, `appliesTo`.
// HOW  Imported by scripts/conformance.mjs (which re-exports it); `node scripts/conformance.mjs --validate` runs the registry check. Tests: tests/conformance.test.mjs.
// OWNER krizaka/.github (lane platform), ADR-026 phase D. Entry point: scripts/conformance.mjs.

import { readFileSync } from "node:fs";
import { callsOf, patternOf } from "./conformance-checks.mjs";
import { byCodePoint, CHECK_TYPES, FIX_TYPES, sha256, WORKFLOW_PATH } from "./conformance-basics.mjs";

export const HERE = new URL("../", import.meta.url);
export const readJson = (path) => JSON.parse(readFileSync(new URL(path, HERE), "utf8"));
export const loadRules = () => readJson("docs/standards/rules.json").rules;

/** Problems of the registry itself: a rule must name an issue and carry a known check and fix. */
export function validateRules(rules) {
  const ids = new Set();
  return rules.flatMap((rule) => {
    const duplicate = !rule.id || ids.has(rule.id);
    ids.add(rule.id);
    return [...identityProblems(rule, duplicate), ...flagProblems(rule), ...checkShape(rule), ...exemptionProblems(rule)];
  });
}

/** The id, title, issue, check and fix a rule must carry. */
function identityProblems(rule, duplicate) {
  const at = rule.id ?? "(no id)";
  const missing = [
    [duplicate, "missing or duplicate id"],
    [!rule.title, "no title"],
    [!/^krizaka\/[\w.-]+#\d+$/.test(rule.issue ?? ""), "no issue (krizaka/<repo>#<n>)"],
    [!CHECK_TYPES.includes(rule.check?.type), "no check (a rule without its check is refused)"],
    [!FIX_TYPES.includes(rule.fix?.type), "no fix (use manual with a note)"],
  ];
  return missing.filter(([bad]) => bad).map(([, why]) => `${at}: ${why}`);
}

/** `everyRepo` and `security` are `true` or absent. */
function flagProblems(rule) {
  const at = rule.id ?? "(no id)";
  return ["everyRepo", "security"].filter((flag) => rule[flag] !== undefined && rule[flag] !== true).map((flag) => `${at}: ${flag} is true or absent`);
}

/** A security rule is rolled out to every repository the same day (rules review of 2026-11-05); the others are reported only. */
export const isSecurity = (rule) => rule?.security === true;

/** The security rules with a red cell: what fails the daily run. */
export function failing(rules, summary) {
  const security = new Set(rules.filter(isSecurity).map((r) => r.id));
  return summary.filter((s) => s.fail > 0 && security.has(s.id)).map((s) => s.id);
}

/** A repository that truly cannot follow a rule is declared in `exempt` with its reason (at least 30 characters: a sentence a reviewer can judge). */
export const MIN_REASON = 30;
export function exemptionProblems({ id, exempt = {} }) {
  return Object.entries(exempt)
    .filter(([, reason]) => typeof reason !== "string" || reason.trim().length < MIN_REASON)
    .map(([repo]) => `${id}: the exemption of ${repo} needs a reason of at least ${MIN_REASON} characters`);
}

/** A composite check lists real sub-checks (themselves complete, composite or not). */
const composite = (check) =>
  Array.isArray(check.checks) &&
  check.checks.length > 0 &&
  check.checks.every((c) => CHECK_TYPES.includes(c.type) && (!["all-of", "any-of"].includes(c.type) || composite(c)));

function checkShape({ id, check = {} }) {
  const needs = {
    "workflow-calls": () => Boolean(check.workflows?.length || check.byKind),
    "caller-permissions": () => true,
    "path-matches": () => Boolean(check.pattern),
    "path-forbids": () => Boolean(check.pattern),
    "lists-rule-ids": () => Boolean(check.path),
    manual: () => Boolean(check.note),
    "workflow-matches": () => Boolean(check.pattern),
    "workflow-forbids": () => Boolean(check.pattern),
    "scheduled-probe-only": () => true,
    "workflow-runs-no-tests": () => true,
    "workflow-commit-identity": () => true,
    "token-permissions": () => true,
    "file-exists": () => Boolean(check.paths?.length),
    "file-matches": () => Boolean(check.path && check.pattern),
    "manifests-forbid": () => Boolean(check.pattern),
    "no-mention": () => Boolean(patternOf(check)),
    "published-no-mention": () => Boolean(patternOf(check)),
    "no-public-email": () => ["domains", "extensions", "publicSegments", "skipSegments", "skipPaths", "publicFiles", "privacyPaths", "customerData"].every((k) => Array.isArray(check[k])) && check.domains.length > 0,
    "all-of": () => composite(check),
    "any-of": () => composite(check),
    "required-check": () => Boolean(check.context),
    "merged-result": () => true,
    "main-protected": () => true,
    "queue-reports": () => true,
    "time-limits": () => true,
    "format-declared": () => true,
    "product-readme": () => true,
    "versions-current": () => !check.ecosystems || check.ecosystems.every((e) => ["npm", "maven"].includes(e)),
    "kit-lag": () => Array.isArray(check.packages) && check.packages.length > 0,
    "playwright-locked": () => /^\d+\.\d+$/.test(check.minimum ?? ""),
    "raw-colour": () => true,
    "bird-literal": () => true,
    "required-profile": () => Boolean(check.byKind && Object.values(check.byKind).every((gs) => Array.isArray(gs) && gs.every((g) => g.name && g.pattern))),
  };
  return needs[check.type]?.() === false ? [`${id}: the ${check.type} check is incomplete`] : [];
}

/** Active repositories and the ones out of scope, from repos.json. */
export function scopeOf(repositories) {
  const outOfScope = (r) => r.archived === true || /^(Archive|Paused)\b/.test(r.status ?? "");
  return {
    active: repositories.filter((r) => !outOfScope(r)),
    paused: repositories.filter((r) => outOfScope(r)),
  };
}

/**
 * The paused repositories still in the org: a door too (krizaka-restricted holds the sensitive issues). Only a rule marked
 * `"everyRepo": true` (main-protected) reaches them; the other rules keep them out of scope.
 */
export function doorsOf(repositories) {
  return repositories.filter((r) => r.archived !== true && /^(\*\*)?Paused\b/.test(r.status ?? ""));
}

/** The listed repositories (plus the extra names the token needs) that the org does not have: what makes the token request answer 422. */
export function missingFromOrg(listed, orgNames) {
  const known = new Set(orgNames);
  return [...new Set(listed)].filter((name) => name && !known.has(name)).sort(byCodePoint);
}

/** The line that names each missing repository, or null when all exist. */
export function missingMessage(missing) {
  return missing.length
    ? `Not in the org krizaka (or not visible to the app): ${missing.join(", ")}. Mark them Archive in repos.json (or fix the name) before the token is minted.`
    : null;
}

/** A repository as the checks see it: its tracked paths and a reader of one file (null when absent). */
export function snapshotOf(name, kind, paths, readFile, { commit = null, scan = null, published = null, requiredChecks = null, mergeGuard = null, latest = null, reusable = null, orgSecrets = null, now = Date.now() } = {}) {
  const cache = new Map();
  const evidence = [];
  const read = async (path) => {
    if (!paths.includes(path)) return null;
    if (!cache.has(path)) cache.set(path, await readFile(path));
    const body = cache.get(path);
    evidence.push({ path, sha256: body === null ? null : sha256(body) });
    return body;
  };
  const workflows = async () => {
    const texts = await Promise.all(paths.filter((p) => WORKFLOW_PATH.test(p)).map(read));
    return texts.filter(Boolean).join("\n");
  };
  return { name, kind, commit, paths, read, workflows, scan, published, requiredChecks, mergeGuard, latest, reusable, orgSecrets, now, evidence };
}

/** Does the rule concern this repository? */
export async function appliesTo(rule, snap, lists = {}) {
  const { kinds, notRepos = [], onlyRepos, when = [] } = rule.applies ?? {};
  if (snap.paused && rule.everyRepo !== true) return false;
  if (kinds && !kinds.includes(snap.kind)) return false;
  if (onlyRepos && !onlyRepos.includes(snap.name)) return false;
  if (notRepos.includes(snap.name)) return false;
  for (const w of when) {
    if (!(await holds(w, snap, lists))) return false;
  }
  return true;
}

async function holds(w, snap, lists) {
  if (w.pathMatches) return snap.paths.some((p) => new RegExp(w.pathMatches).test(p));
  if (w.pathEndsWith) return snap.paths.some((p) => p === w.pathEndsWith || p.endsWith(`/${w.pathEndsWith}`));
  if (w.fileExists) return snap.paths.includes(w.fileExists);
  if (w.fileMatches) return new RegExp(w.fileMatches.pattern).test((await snap.read(w.fileMatches.path)) ?? "");
  if (w.workflowCalls) return callsOf(await snap.workflows()).has(w.workflowCalls);
  if (w.inList) return (lists[w.inList] ?? []).includes(snap.name);
  return false;
}

