#!/usr/bin/env node
// The GitHub description of a product's or a library's repository is its sentence in the family table (krizaka-internal#8326): the
// same one as on the org profile and at the head of its README. This script compares and prints the command that writes each one that differs.
// It changes nothing: a description is a setting of the organisation, written by whoever decides to run the command.
//
//   node scripts/repo-descriptions.mjs    # GH_TOKEN is optional: the repositories are public
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { fetchFamily } from "./product-readme.mjs";
import { familySentence, repoOf } from "./readme-variants.mjs";

const TIMEOUT_MS = 15000;

const GROUPS = new Set(["products", "open-source"]);

/** The members the org profile shows that have an open repository. */
const describedMembers = (family) => family.filter((m) => m.visibility === "public" && GROUPS.has(m.group) && repoOf(m));

/** The repositories whose description is not their sentence: `live` is { repository: description }. */
export function descriptionDrift(family, live) {
  return describedMembers(family)
    .map((member) => ({ repo: repoOf(member), live: live[repoOf(member)] ?? "", wanted: familySentence(member) }))
    .filter((d) => d.live !== d.wanted);
}

const QUOTE_IN_SHELL = String.raw`'\''`;
const shellQuoted = (text) => `'${text.replaceAll("'", QUOTE_IN_SHELL)}'`;

export const commandFor = (organization, { repo, wanted }) => `gh api -X PATCH repos/${organization}/${repo} --silent -f description=${shellQuoted(wanted)}`;

async function liveDescription(organization, repo, token) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const response = await fetch(`https://api.github.com/repos/${organization}/${repo}`, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`${repo}: HTTP ${response.status}`);
  return (await response.json()).description;
}

async function main() {
  const { organization } = JSON.parse(readFileSync(new URL("../profile/products.json", import.meta.url), "utf8"));
  const family = await fetchFamily();
  const live = {};
  for (const repo of describedMembers(family).map(repoOf)) live[repo] = await liveDescription(organization, repo, process.env.GH_TOKEN);
  const drift = descriptionDrift(family, live);
  for (const d of drift) console.log(`# ${d.repo}: « ${d.live} »\n${commandFor(organization, d)}`);
  if (!drift.length) console.log("every description is the sentence of its repository");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
