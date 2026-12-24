#!/usr/bin/env node
// Refuses a release when the repository's pin of the org maven.yml predates the permissions fix (be08be83): its
// top-level `permissions: contents: read` capped the release job, so every first deploy died with a 403 AFTER the tag
// (a protected, dead tag). Run BEFORE release-please can tag (actions/maven-pin-guard, first step of release-please.yml).
//
//   GH_TOKEN=... node scripts/check-maven-pin.mjs <repo> [--ref main]     reads .github/workflows/*.yml of <repo> through the REST API

import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

/** The first org commit whose maven.yml has no workflow-level `permissions:` (reusable workflow; callers set the grant). */
export const MIN_MAVEN_PIN = "be08be836bcce567d84a679d3f40aefab79ca4cc";
const PIN = /krizaka\/\.github\/\.github\/workflows\/maven\.yml@([0-9a-f]{40})/g;

/** The shas of maven.yml that a workflow text pins. */
export const mavenPins = (text) => [...text.matchAll(PIN)].map((m) => m[1]);

/** Whether `status` (GitHub's compare of MIN...pin) says the pin is the minimum or after it. */
export const pinIsCurrent = (pin, status) => pin === MIN_MAVEN_PIN || status === "ahead" || status === "identical";

/** The problems of one workflow: a pin that is behind the minimum. `statusOf(pin)` returns the compare status. */
export function problems(file, text, statusOf) {
  return mavenPins(text)
    .filter((pin) => !pinIsCurrent(pin, statusOf(pin)))
    .map((pin) => `${file}: maven.yml@${pin.slice(0, 8)} predates ${MIN_MAVEN_PIN.slice(0, 8)} (no write permission for the release deploy): move the pin to the current krizaka/.github main before releasing`);
}

async function gh(path) {
  const res = await fetch(`https://api.github.com/${path}`, { headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${process.env.GH_TOKEN ?? ""}` } });
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
}

export async function main(argv) {
  const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: { ref: { type: "string", default: "main" } } });
  const [repo] = positionals;
  const ref = values.ref;
  if (!repo) {
    console.error("usage: check-maven-pin.mjs <repo> [--ref main]");
    return 2;
  }
  const files = (await gh(`repos/krizaka/${repo}/contents/.github/workflows?ref=${ref}`)).filter((f) => /\.ya?ml$/.test(f.name));
  const found = [];
  for (const f of files) {
    const text = Buffer.from((await gh(`repos/krizaka/${repo}/contents/${f.path}?ref=${ref}`)).content, "base64").toString("utf8");
    const statuses = {};
    for (const pin of mavenPins(text)) {
      statuses[pin] = await gh(`repos/krizaka/.github/compare/${MIN_MAVEN_PIN}...${pin}`).then((r) => r.status, () => "unknown");
    }
    found.push(...problems(f.path, text, (pin) => statuses[pin]));
  }
  for (const line of found) console.error(`::error::${line}`);
  return found.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(await main(process.argv.slice(2)));
