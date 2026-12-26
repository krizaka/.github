#!/usr/bin/env node
// Publishes the release Maven staged in a local folder to our artifact repository (krizaka-internal#3345, ADR JAVA-004).
// Called by action.yml. In this order, each step stopping the next:
//   1. every staged file is of com.krizaka, of this version (its POM says it too), and signed by the release key;
//   2. no module has this version in the repository: a version is never written over, a fix is a new version;
//   3. the files go up, with their checksums, readable by anyone;
//   4. each is downloaded without a key and compared with what was built;
//   5. maven-metadata.xml announces the version. Before that it is not announced, but a client that names the exact version
//      can already read the files that are up.
// A release that stops once a file is up uses its version up, announced or not: the way forward is always the next patch
// version, which starts again from step 1 and rewrites every maven-metadata.xml. Nothing is repaired or deleted by hand.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { mergedMetadata, publishedVersions } from "./metadata.mjs";
import { awsStore, targetOf } from "./object-store.mjs";
import { signatureCheck } from "./signature.mjs";
import { coordinatesOf, metadataFile, readRelease, sha256, writeChecksums } from "./staged-release.mjs";

const AT_ONCE = 8;
const DOWNLOAD_TIMEOUT_MS = 60_000;
const PAUSES_MS = [1_000, 5_000, 20_000];

/** `work` on every item, AT_ONCE at a time; the answers in the items' order. An error waits for the items begun with it. */
async function forEachAtOnce(items, work) {
  const answers = [];
  for (let at = 0; at < items.length; at += AT_ONCE) {
    const settled = await Promise.allSettled(items.slice(at, at + AT_ONCE).map(work));
    const failed = settled.find(({ status }) => status === "rejected");
    if (failed) throw failed.reason;
    answers.push(...settled.map(({ value }) => value));
  }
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
  if (found.length > 0) throw new Error(`the anonymous download is not what was built:\n${found.join("\n")}`);
}

function writeMetadata(stage, { module, versions }, version, now) {
  const file = metadataFile(module);
  writeFileSync(join(stage, file), mergedMetadata({ ...coordinatesOf(module), versions, version, now }));
  return [file, ...writeChecksums(stage, file)];
}

/** Uploads the release, compares it with what an anonymous reader gets, then announces it. */
async function uploadAndAnnounce({ stage, version, files, announced, store, download, now, log }) {
  const uploads = files.flatMap((file) => [file, `${file}.asc`, ...writeChecksums(stage, file)]);
  await forEachAtOnce(uploads, (file) => store.upload(stage, [file]));
  await compareDownloads(stage, uploads, download);
  log(`${uploads.length} files uploaded, each the same when downloaded without a key`);

  const metadata = announced.map((module) => writeMetadata(stage, module, version, now()));
  await forEachAtOnce(metadata, (ofOneModule) => store.upload(stage, ofOneModule));
  await compareDownloads(stage, metadata.flat(), download);
}

export async function publish({ stage, version, store, download, verify, now = () => new Date(), log = console.log }) {
  const { files, modules } = readRelease({ stage, version, verify });
  const announced = await announcedVersions(store, modules, version);
  log(`${version}: ${modules.length} modules, ${files.length} signed files, none of them published yet`);
  let written = false;
  const upload = async (folder, keys) => {
    await store.upload(folder, keys);
    written = true;
  };
  try {
    await uploadAndAnnounce({ stage, version, files, announced, store: { upload }, download, now, log });
  } catch (error) {
    const next = written ? `${version} is used up: release the next patch version` : `nothing was uploaded: fix the cause, then run ${version} again`;
    throw new Error(`${error.message}\n${next}`, { cause: error });
  }
  log(`${version} is published`);
}

/** One try: { bytes }, null inside when an anonymous reader is refused; or { failure }, which another try may not meet. */
async function tryDownload(url, get) {
  try {
    const answer = await get(url, { cache: "no-store", signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
    if (answer.status === 429 || answer.status >= 500) return { failure: answer.status };
    return { bytes: answer.ok ? Buffer.from(await answer.arrayBuffer()) : null };
  } catch (error) {
    return { failure: error.message };
  }
}

/** The bytes at `url`, or null when an anonymous reader is refused. A network error, a 429 or a 5xx is tried again. */
export async function anonymousDownload(url, { get = fetch, pause = sleep } = {}) {
  for (const wait of [...PAUSES_MS, null]) {
    const { bytes, failure } = await tryDownload(url, get);
    if (failure === undefined) return bytes;
    if (wait === null) throw new Error(`${url}: ${failure}, after ${PAUSES_MS.length + 1} tries`);
    await pause(wait);
  }
}

const KEY_HELP =
  "The publish key lives in the environment « release » of the repository that publishes: run maven-key-to-java.yml of krizaka-infra, then « Re-run failed jobs ».";

async function main(env) {
  const names = ["ARTIFACT_REPOSITORY_URL", "ARTIFACT_REPOSITORY_ACCESS_KEY_ID", "ARTIFACT_REPOSITORY_SECRET_ACCESS_KEY", "RELEASE_STAGE", "RELEASE_VERSION"];
  const missing = names.filter((name) => !env[name]);
  if (missing.some((name) => name.includes("_KEY"))) throw new Error(`not set: ${missing.join(", ")}. ${KEY_HELP}`);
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
