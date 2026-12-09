#!/usr/bin/env node
// The one product registry (krizaka-internal#6087, S1): products.json holds every product, its audience and kind, and the code class of each
// of its repositories. The three closed sets live in docs/standards/products.schema.json and nowhere else. The file stores no visibility and
// no SPDX id: `--check` reads GitHub and refuses what the file says wrongly.
//   node scripts/products.mjs --check     (env: GH_TOKEN or GITHUB_TOKEN; a token that reads the org's private repositories)
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { classifyId } from "../actions/licence-check/licence-gate.mjs";

const ROOT = new URL("../", import.meta.url);
const readJson = (path) =>
  JSON.parse(readFileSync(new URL(path, ROOT), "utf8"));
export const loadRegistry = () => readJson("products.json");
export const loadSchema = () => readJson("docs/standards/products.schema.json");
const loadPolicy = () => readJson("actions/licence-check/policy.json");
const ORG = "krizaka";
const FSL_TEXT = "Functional Source License";

/** Why the registry does not match its schema: the closed sets are read from `$defs`, never retyped here. */
export function schemaProblems(registry, schema) {
  const sets = {
    audience: schema.$defs.audience.enum,
    kind: schema.$defs.productKind.enum,
    code: schema.$defs.code.enum,
  };
  const bad = (what, value, set) =>
    set.includes(value)
      ? []
      : [`${what} « ${value} » is not one of ${set.join(", ")}`];
  if (!Array.isArray(registry.products) || registry.products.length === 0)
    return ["products is not a non-empty list"];
  return registry.products.flatMap((p) => [
    ...bad(`${p.id}: audience`, p.audience, sets.audience),
    ...bad(`${p.id}: kind`, p.kind, sets.kind),
    ...(p.repos?.length ? [] : [`${p.id}: no repository`]),
    ...(p.repos ?? []).flatMap((r) =>
      bad(`${p.id}/${r.name}: code`, r.code, sets.code),
    ),
  ]);
}

/** Rule 1: each live non-archived repository is in exactly one product, each listed repository exists. */
function membershipProblems(registry, live) {
  const owners = new Map();
  for (const p of registry.products)
    for (const r of p.repos)
      owners.set(r.name, [...(owners.get(r.name) ?? []), p.id]);
  const problems = [];
  for (const [name, ids] of owners) {
    if (ids.length > 1)
      problems.push(
        `${name} is in two products (${ids.join(", ")}): a repository belongs to one`,
      );
    if (!live.has(name))
      problems.push(
        `${name} (${ids[0]}) is listed but the org does not have it`,
      );
  }
  for (const [name, info] of live) {
    if (!info.archived && !owners.has(name))
      problems.push(
        `${name} is in no product: add it to a product of products.json`,
      );
  }
  return problems;
}

/** Rules 2 and 3 for one repository: its visibility and its licence against its code class. */
function codeProblems(name, code, info, policy) {
  if (code === "private")
    return info.visibility === "private"
      ? []
      : [`${name} is « private » but GitHub says ${info.visibility}`];
  if (info.visibility === "private")
    return [`${name} is « ${code} » but GitHub says private`];
  if (code === "fair-source") {
    return (info.licenceText ?? "").includes(FSL_TEXT)
      ? []
      : [`${name} is fair-source but its LICENSE has no « ${FSL_TEXT} » text`];
  }
  const allowed = info.spdx && classifyId(info.spdx, policy) === "allowed";
  return allowed
    ? []
    : [
        `${name} is open-source but its licence is « ${info.spdx ?? "none detected"} », not an allowed one (actions/licence-check/policy.json)`,
      ];
}

/** Rule 4: the product's audience and kind against the code classes of its repositories. */
function productProblems(p) {
  const codes = p.repos.map((r) => r.code);
  const problems = [];
  if (p.audience === "commercial" && codes.every((c) => c === "open-source")) {
    problems.push(
      `${p.id} is commercial but all its repositories are open-source: nothing is sold`,
    );
  }
  for (const r of p.kind === "library"
    ? p.repos.filter((x) => x.code !== "open-source")
    : []) {
    problems.push(
      `${p.id} is a library but ${r.name} is ${r.code}: a library is open-source`,
    );
  }
  return problems;
}

/**
 * Every refusal of the registry against what GitHub says. `live`: Map name → { visibility, archived, spdx, licenceText }.
 * @returns {string[]} empty when true
 */
export function check(registry, live, policy) {
  return [
    ...membershipProblems(registry, live),
    ...registry.products.flatMap((p) =>
      p.repos
        .filter((r) => live.has(r.name))
        .flatMap((r) => codeProblems(r.name, r.code, live.get(r.name), policy)),
    ),
    ...registry.products.flatMap(productProblems),
  ];
}

async function api(path, { allow404 = false } = {}) {
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  const res = await fetch(`https://api.github.com/${path}`, {
    headers: {
      accept: "application/vnd.github+json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    signal: AbortSignal.timeout(20000),
  });
  if (res.status === 404 && allow404) return null;
  if (!res.ok) throw new Error(`GET ${path}: ${res.status}`);
  return res.json();
}

async function listRepos(owner) {
  const out = [];
  for (let page = 1; ; page++) {
    const rows = await api(
      `orgs/${owner}/repos?type=all&per_page=100&page=${page}`,
    );
    out.push(...rows);
    if (rows.length < 100) return out;
  }
}

/** The licence of a repository, or none: GitHub's SPDX id and the LICENSE text. */
async function licenceOf(owner, name) {
  const body = await api(`repos/${owner}/${name}/license`, { allow404: true });
  const text = body?.content
    ? Buffer.from(body.content, "base64").toString("utf8")
    : null;
  return { spdx: body?.license?.spdx_id ?? null, licenceText: text };
}

/** The live org: every repository of the owners (the `owner` of repos.json is a team label, not a GitHub owner). */
export async function readLive(
  owners,
  fetchRepos = listRepos,
  fetchLicence = licenceOf,
) {
  const live = new Map();
  for (const owner of owners) {
    for (const r of await fetchRepos(owner)) {
      const info = {
        visibility: r.private ? "private" : "public",
        archived: Boolean(r.archived),
        spdx: null,
        licenceText: null,
      };
      if (!info.archived && !r.private)
        Object.assign(info, await fetchLicence(owner, r.name));
      live.set(r.name, info);
    }
  }
  return live;
}

async function main() {
  const registry = loadRegistry();
  const problems = schemaProblems(registry, loadSchema());
  if (problems.length === 0)
    problems.push(...check(registry, await readLive([ORG]), loadPolicy()));
  for (const p of problems) console.log(`products.json: ${p}`);
  if (problems.length > 0) {
    console.log(
      "Fix products.json (or the repository's visibility or LICENSE); a change of `code` is the founder's (CODEOWNERS).",
    );
    process.exitCode = 1;
  } else console.log("products.json: true against GitHub");
}

if (
  import.meta.url === pathToFileURL(process.argv[1] ?? "").href &&
  process.argv.includes("--check")
)
  await main();
