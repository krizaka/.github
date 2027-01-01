// App Platform specs: the indexing assertion and the merge of a repository's spec with the live one.
// A spec is applied whole: a variable the file leaves without a value would be BLANKED in the app. The merge carries the
// live value over (DigitalOcean returns secrets encrypted, `EV[…]`, and accepts them back), renders `__NAME__` placeholders
// from the secret provider, and refuses what it cannot fill. Only keys are ever named in an error; never a value.
import { parse } from "yaml";
import { GuardError } from "./errors.mjs";

export const INDEXING_KEY = "APP_SEARCH_INDEXING";
/** The component lists of a spec, in the order its checks and reports walk them. */
export const COMPONENT_KINDS = ["services", "workers", "jobs", "static_sites", "functions"];
/** The components of a spec or a deployment, flat, static sites right after the services: the first one is what `watch` falls back to. */
const READ_ORDER = ["services", "static_sites", "workers", "jobs", "functions"];
export const componentsOf = (obj) => READ_ORDER.flatMap((kind) => obj?.[kind] ?? []);

export const parseSpec = (text) => parse(text);
/**
 * What is sent to doctl: JSON, never YAML. doctl's parser reads YAML 1.1, where an unquoted `off` / `on` / `no` is a boolean:
 * a YAML dump of APP_SEARCH_INDEXING=off is refused (« cannot unmarshal bool »), or worse, turned into `false`.
 */
export const dumpSpec = (spec) => `${JSON.stringify(spec, null, 2)}\n`;

/** Every environment variable of a spec as { where, env }, `where` being « <section>/<component> » or « app ». */
export function envEntries(spec) {
  const out = [];
  for (const env of spec?.envs ?? []) out.push({ where: "app", env });
  for (const section of COMPONENT_KINDS) {
    for (const component of spec?.[section] ?? []) {
      for (const env of component.envs ?? []) out.push({ where: `${section}/${component.name}`, env });
    }
  }
  return out;
}

/**
 * APP_SEARCH_INDEXING must say what this environment is: `on` for an indexed site, `off` for a noindex one.
 * - a component that declares the variable must hold exactly the expected value;
 * - with `variable: true` (default) at least one component must declare it (an app that silently defaults is how it flipped);
 * - with `variable: false` the app has no such switch (krizaka.com is always indexed): declaring the opposite is refused.
 * Returns the components that declare it.
 */
export function assertIndexing(spec, { expect, variable = true, label = "spec" }) {
  if (expect !== "on" && expect !== "off") {
    throw new GuardError("indexing", `the configuration must say indexing: "on" or "off" (got ${JSON.stringify(expect)})`);
  }
  const declared = envEntries(spec).filter(({ env }) => env.key === INDEXING_KEY);
  for (const { where, env } of declared) {
    if (String(env.value) !== expect) {
      throw new GuardError("indexing", `${label}: ${INDEXING_KEY} is '${env.value}' on ${where}, this environment expects '${expect}'`);
    }
  }
  if (variable && declared.length === 0) {
    throw new GuardError("indexing", `${label}: ${INDEXING_KEY} is not set; this environment expects '${expect}' explicitly`);
  }
  return declared.map((d) => d.where);
}

const PLACEHOLDER = /__([A-Z][A-Z0-9_]*)__/g;

/** Replaces `__NAME__` in every string of the spec; collects the names that have no value. */
async function render(node, secret, missing) {
  if (typeof node === "string") {
    const names = [...node.matchAll(PLACEHOLDER)].map((m) => m[1]);
    if (!names.length) return node;
    let out = node;
    for (const name of new Set(names)) {
      const value = await secret(name);
      if (value === undefined || value === "") missing.add(name);
      else out = out.split(`__${name}__`).join(value);
    }
    return out;
  }
  if (Array.isArray(node)) return Promise.all(node.map((n) => render(n, secret, missing)));
  if (node && typeof node === "object") {
    const out = {};
    for (const [k, v] of Object.entries(node)) out[k] = await render(v, secret, missing);
    return out;
  }
  return node;
}

/**
 * A secret's value in a spec file that means « managed live, I do not hold it »: `unset`, empty, `<…>`, `__KEY__`, `changeme`, `REPLACE_ME`,
 * `todo`, `xxx`, `***`. Applying such a value would overwrite the live encrypted secret (the krizaka-blog incident, krizaka/.github#167).
 */
export function isSecretPlaceholder(value) {
  if (value === undefined || value === null) return true;
  const v = String(value).trim();
  if (v === "") return true;
  return /^(unset|changeme|change-me|replace[_-]?me|todo|tbd|xxx+|\*+|none|null|secret)$/i.test(v) || /^<[^>]*>$/.test(v) || /^__[A-Z0-9_]+__$/.test(v);
}

/**
 * The spec to apply: the repository's file, completed from the live app.
 *  - `__NAME__` placeholders come from `secret(NAME)`;
 *  - a variable without a value — or whose value is its own placeholder, `KEY: __KEY__` — takes the live one (same component,
 *    same key), else `secret(KEY)`, else it is a problem;
 *  - a SECRET (typed so in the file, or live) whose value in the file is unset / empty / a placeholder KEEPS THE LIVE ENCRYPTED VALUE; the
 *    vault never replaces a live secret by itself — only `setSecret` (--set-secret KEY) does, with the vault's value (a problem when it has none, or when
 *    the name matches no variable: after a leak, a misspelt name must not end in a green run with the old key still live);
 *  - `shareSecret` (--share-secret KEY): a SECRET of a component that has no live value takes the live encrypted value of the same key
 *    held by another component of the app (a job that needs the web's database URL); the vault is not asked, no value is read;
 *  - a live variable the file does not mention would be DELETED by the apply: a problem, unless listed in `allowDrop`;
 *  - a plain (non-secret) variable whose value differs from the live one would be CHANGED: a problem, unless listed in
 *    `allowChange` — the live app is often ahead of the file (a limit lowered by hand), and an apply must not silently revert it.
 * Returns { spec, carried, resolved, problems } — keys only, never a value (the CI log of an apply is public).
 */
export async function mergeWithLive(fileSpec, liveSpec, options = {}) {
  const { secret = async () => undefined } = options;
  const missing = new Set();
  const draft = structuredClone(fileSpec);
  // `KEY: __KEY__` is a value-less variable written the Sovkora way: the live value wins, the vault is the fallback.
  for (const { env } of envEntries(draft)) if (env.value === `__${env.key}__`) delete env.value;
  const spec = await render(draft, secret, missing);
  const state = { carried: [], resolved: [], problems: [] };
  for (const name of missing) state.problems.push(`placeholder __${name}__ has no value (KRIZAKA_SECRET_${name} or the vault)`);

  const liveByWhere = liveVariables(liveSpec);
  const withShared = { ...options, shared: sharedSecrets(liveByWhere) };
  for (const { where, envs } of containersOf(spec)) {
    const live = liveByWhere.get(where) ?? new Map();
    for (const env of envs ?? []) await resolveVariable(state, withShared, where, env, live.get(env.key));
    reportDropped(state, options, where, live, new Set((envs ?? []).map((env) => env.key)));
  }
  reportUnmatched(state, options, spec);
  return { spec, ...state };
}

/** The live variables of each container: where -> key -> variable. */
function liveVariables(liveSpec) {
  const byWhere = new Map();
  for (const { where, env } of envEntries(liveSpec)) {
    if (!byWhere.has(where)) byWhere.set(where, new Map());
    byWhere.get(where).set(env.key, env);
  }
  return byWhere;
}

/** The live encrypted secrets by key, from any component (App Platform seals them under the app's key): what `shareSecret` hands to a component. */
function sharedSecrets(liveByWhere) {
  const byKey = new Map();
  for (const live of liveByWhere.values()) {
    for (const [key, env] of live) if (isSecret(env) && hasLiveValue(env) && !byKey.has(key)) byKey.set(key, env);
  }
  return byKey;
}

/** The app and every component of a spec, with their variables. */
function containersOf(spec) {
  const containers = [{ where: "app", envs: spec.envs }];
  for (const section of COMPONENT_KINDS) for (const c of spec[section] ?? []) containers.push({ where: `${section}/${c.name}`, envs: c.envs });
  return containers;
}

const isListed = (list = [], where, key) => list.includes(key) || list.includes(`${where}:${key}`);
/** A variable App Platform holds as a secret: typed SECRET, or returned encrypted (`EV[…]`). */
export const isSecret = (env) => env?.type === "SECRET" || String(env?.value).startsWith("EV[");
const hasLiveValue = (live) => live?.value !== undefined && live.value !== "";
const hasValue = (value) => value !== undefined && value !== null && value !== "";

/** A variable the file gives a value for: a plain one that differs from the live one would be CHANGED by the apply. */
function checkPlainChange(state, { allowChange }, where, env, fromLive) {
  const plain = env.type !== "SECRET" && !isSecret(fromLive);
  if (plain && fromLive?.value !== undefined && String(fromLive.value) !== String(env.value) && !isListed(allowChange, where, env.key)) {
    state.problems.push(`${where}: ${env.key} differs from the live app — applying would change it (fix the file, or --allow-change ${env.key})`);
  }
}

/** Takes the vault's value for a variable, or says there is none. */
async function takeFromVault(state, secret, where, env, noValueProblem) {
  const fromVault = await secret(env.key);
  if (!fromVault) {
    state.problems.push(noValueProblem);
    return;
  }
  env.value = fromVault;
  state.resolved.push(`${where}:${env.key}`);
}

/** One variable of a container: its value from the file, the live app or the vault — or a problem. */
async function resolveVariable(state, options, where, env, fromLive) {
  const { secret = async () => undefined, setSecret = [] } = options;
  if (isListed(setSecret, where, env.key)) {
    await takeFromVault(state, secret, where, env, `${where}: ${env.key} --set-secret was given but the vault has no value for it (KRIZAKA_SECRET_${env.key} or secret.sh)`);
    return;
  }
  // « unset » for a secret means managed live: never overwrite the live encrypted value with a placeholder.
  if ((env.type === "SECRET" || isSecret(fromLive)) && hasLiveValue(fromLive) && isSecretPlaceholder(env.value)) {
    env.value = fromLive.value;
    state.carried.push(`${where}:${env.key}`);
    return;
  }
  if (hasValue(env.value)) {
    checkPlainChange(state, options, where, env, fromLive);
    return;
  }
  if (hasLiveValue(fromLive)) {
    env.value = fromLive.value;
    state.carried.push(`${where}:${env.key}`);
    return;
  }
  const shared = isListed(options.shareSecret, where, env.key) ? options.shared?.get(env.key) : undefined;
  if (shared) {
    env.value = shared.value;
    state.carried.push(`${where}:${env.key}`);
    return;
  }
  await takeFromVault(state, secret, where, env, `${where}: ${env.key} has no value in the file, none in the live app, none in the vault — applying would blank it`);
}

/** A name given to --set-secret that is no variable of the spec would replace nothing, silently. */
function reportUnmatched(state, { setSecret = [] }, spec) {
  const entries = [...envEntries(spec)];
  for (const name of setSecret) {
    if (!entries.some(({ where, env }) => isListed([name], where, env.key))) {
      state.problems.push(`${name}: --set-secret was given but no variable of the spec has that name — nothing would be replaced`);
    }
  }
}

/** A live variable the file does not mention would be DELETED by the apply. */
function reportDropped(state, { allowDrop }, where, live, seen) {
  for (const key of live.keys()) {
    if (!seen.has(key) && !isListed(allowDrop, where, key)) {
      state.problems.push(`${where}: ${key} is set in the live app but not in the file — applying would delete it (add it to the file, or --allow-drop ${key})`);
    }
  }
}

/**
 * Ingress routes: never listed one by one. App Platform's `rules[].match` takes `path`/`authority` with `prefix` or `exact` ONLY — no regex
 * (checked 2026-10-21: the docs list none, and `doctl apps spec validate` answers « unknown field "regex" »). So a spec keeps one broad prefix
 * per component (`/`, and one sibling-service prefix such as `/api`) and the fine routing — which page, locale, a host's allowed paths — is
 * regex or matchers in the app (Next.js `proxy.ts` / `next.config` `redirects`, Spring path patterns), as tested code.
 * - Routing rules (those with a `component`): at most MAX_PATH_RULES path rules per component.
 * - Redirects of RETIRED URLs (a `redirect` with a path match: the old address keeps its real 308, which a page cannot give): allowed,
 *   at most MAX_REDIRECT_RULES per app, all in the spec (the one place that lists them).
 * - Authority-only rules (the apex → www 308) are free.
 * Returns the count per target (« redirects » for the retired URLs).
 */
// @fixed: `/`, one service prefix, one extra — beyond that it is a list of routes, and the app must route.
export const MAX_PATH_RULES = 3;
// @fixed: a handful of renamed pages; a long list of old URLs belongs in the app (a redirects map with a test), not in the spec.
export const MAX_REDIRECT_RULES = 10;
export function assertIngressRoutes(spec, { label = "spec" } = {}) {
  const counts = {};
  for (const rule of spec?.ingress?.rules ?? []) {
    if (!rule?.match?.path) continue;
    const target = rule.component?.name ?? (rule.redirect ? "redirects" : "other");
    counts[target] = (counts[target] ?? 0) + 1;
  }
  for (const [target, n] of Object.entries(counts)) {
    if (target === "redirects") {
      if (n > MAX_REDIRECT_RULES) throw new GuardError("routes", `${label}: ${n} redirect rules for retired URLs (max ${MAX_REDIRECT_RULES}); move the list into the app (a redirects map with a test)`);
    } else if (n > MAX_PATH_RULES) {
      const who = target === "other" ? target : `component '${target}'`;
      throw new GuardError("routes", `${label}: ${who} has ${n} path rules (max ${MAX_PATH_RULES}); App Platform has no regex, so keep one broad prefix per component and route finely in the app (see addendum 2026-10-21)`);
    }
  }
  return counts;
}
