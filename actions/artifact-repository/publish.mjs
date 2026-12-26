#!/usr/bin/env node
// Publishes the release Maven staged in a local folder to our artifact repository (krizaka-internal#3345, ADR JAVA-002).
// Called by action.yml. In this order, each step stopping the next:
//   1. every staged file is of com.krizaka, of this version, and signed by the release key;
//   2. no module has this version in the repository: a version is never written over, a fix is a new version;
//   3. the files go up, with their checksums, readable by anyone;
//   4. each is downloaded without a key and compared with what was built;
//   5. maven-metadata.xml announces the version. Before that, no Maven client sees it.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { mergedMetadata, publishedVersions } from "./metadata.mjs";
import { awsStore, targetOf } from "./object-store.mjs";
import { signatureCheck } from "./signature.mjs";
import { coordinatesOf, metadataFile, readRelease, sha256, writeChecksums } from "./staged-release.mjs";

const AT_ONCE = 8;
const DOWNLOAD_TIMEOUT_MS = 60_000;

/** `work` on every item, AT_ONCE at a time; the answers in the items' order. */
async function forEachAtOnce(items, work) {
  const answers = [];
  for (let at = 0; at < items.length; at += AT_ONCE) answers.push(...(await Promise.all(items.slice(at, at + AT_ONCE).map(work))));
  return answers;
}

/** The versions each module announces today; throws when one already has `version`. */
async function announcedVersions(store, modules, version) {
  const taken = [];
  const announced = await forEachAtOnce(modules, async (module) => {
    const { versions, files } = await store.list(module);
    if (versions.includes(version)) taken.push(module);
    if (!files.includes("maven-metadata.xml")) return { module, versions: [] };
    const known = publishedVersions(await store.read(metadataFile(module)));
    if (known.length === 0) throw new Error(`${metadataFile(module)} announces no version: it is not a file we wrote`);
    return { module, versions: known };
  });
  if (taken.length > 0) throw new Error(`${taken.join(", ")} already has ${version}: a version is never written over, a fix is a new version`);
  return announced;
}

/** Throws unless anyone can download each file, as it was built. */
async function compareDownloads(stage, files, download) {
  const problems = await forEachAtOnce(files, async (file) => {
    const bytes = await download(file);
    if (bytes === null) return `not readable without a key: ${file}`;
    return sha256(bytes) === sha256(readFileSync(join(stage, file))) ? null : `differs from what was built: ${file}`;
  });
  const found = problems.filter(Boolean);
  if (found.length > 0) throw new Error(`the version is not announced:\n${found.join("\n")}`);
}

function writeMetadata(stage, { module, versions }, version, now) {
  const file = metadataFile(module);
  writeFileSync(join(stage, file), mergedMetadata({ ...coordinatesOf(module), versions, version, now }));
  return [file, ...writeChecksums(stage, file)];
}

export async function publish({ stage, version, store, download, verify, now = () => new Date(), log = console.log }) {
  const { files, modules } = readRelease({ stage, version, verify });
  const announced = await announcedVersions(store, modules, version);
  log(`${version}: ${modules.length} modules, ${files.length} signed files, none of them published yet`);

  const uploads = files.flatMap((file) => [file, `${file}.asc`, ...writeChecksums(stage, file)]);
  await forEachAtOnce(uploads, (file) => store.upload(stage, [file]));
  await compareDownloads(stage, uploads, download);
  log(`${uploads.length} files uploaded, each the same when downloaded without a key`);

  const metadata = announced.map((module) => writeMetadata(stage, module, version, now()));
  await forEachAtOnce(metadata, (ofOneModule) => store.upload(stage, ofOneModule));
  await compareDownloads(stage, metadata.flat(), download);
  log(`${version} is published`);
}

/** The bytes at `url`, or null when an anonymous reader is refused. */
export async function anonymousDownload(url) {
  const answer = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
  return answer.ok ? Buffer.from(await answer.arrayBuffer()) : null;
}

async function main(env) {
  const names = ["ARTIFACT_REPOSITORY_URL", "ARTIFACT_REPOSITORY_ACCESS_KEY_ID", "ARTIFACT_REPOSITORY_SECRET_ACCESS_KEY", "RELEASE_STAGE", "RELEASE_VERSION"];
  const missing = names.filter((name) => !env[name]);
  if (missing.length > 0) throw new Error(`not set: ${missing.join(", ")}`);
  const base = env.ARTIFACT_REPOSITORY_URL.replace(/\/?$/, "/");
  await publish({
    stage: env.RELEASE_STAGE,
    version: env.RELEASE_VERSION,
    store: awsStore(targetOf(base), { accessKeyId: env.ARTIFACT_REPOSITORY_ACCESS_KEY_ID, secretAccessKey: env.ARTIFACT_REPOSITORY_SECRET_ACCESS_KEY }),
    download: (key) => anonymousDownload(`${base}${key}`),
    verify: signatureCheck(fileURLToPath(new URL("./release-signing-key.asc", import.meta.url))),
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await main(process.env);
  } catch (error) {
    console.error(`::error::${error.message.replaceAll("\n", "%0A")}`);
    process.exitCode = 1;
  }
}
