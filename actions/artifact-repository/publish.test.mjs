// The upload of a release to our artifact repository (krizaka-internal#3345, #8329): the order of the writes, and each refusal
// before the first of them. The store and the download are in memory; the signatures are made by gpg with a throwaway key.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { after, before } from "node:test";
import { fileURLToPath } from "node:url";
import { mergedMetadata, publishedVersions } from "./metadata.mjs";
import { awsStore, targetOf } from "./object-store.mjs";
import { anonymousDownload, publish } from "./publish.mjs";
import { signatureCheck } from "./signature.mjs";
import { pomVersion } from "./staged-release.mjs";

const VERSION = "0.20.0";
const BOM = "com/krizaka/krizaka-bom";
const PARENT = "com/krizaka/krizaka-parent";
const root = mkdtempSync(join(tmpdir(), "artifact-repository-"));
const signed = join(root, "signed");
let ourKey;
/** gpg of the runner, or of a Mac. */
const GPG = ["/usr/bin/gpg", "/opt/homebrew/bin/gpg", "/usr/local/bin/gpg"].find((path) => existsSync(path));

/** A throwaway key: `sign(file)` writes its detached signature beside it. */
function throwawayKey(name) {
  // Short on purpose: gpg-agent's socket sits in this folder, and a socket path holds about 100 characters.
  const home = mkdtempSync("/tmp/ar-");
  const gpg = (...args) => execFileSync(GPG, ["--homedir", home, "--batch", "--quiet", "--pinentry-mode", "loopback", "--passphrase", "", ...args], { stdio: ["ignore", "pipe", "ignore"] });
  gpg("--quick-generate-key", `${name} <test@example.invalid>`, "ed25519", "sign", "1d");
  const publicKey = join(root, `${name}.asc`);
  writeFileSync(publicKey, gpg("--armor", "--export"));
  return {
    publicKey,
    sign: (file) => gpg("--yes", "--armor", "--output", `${file}.asc`, "--detach-sign", file),
    close: () => {
      execFileSync(`${GPG}conf`, ["--homedir", home, "--kill", "all"]);
      rmSync(home, { recursive: true });
    },
  };
}

/** The staged POM of `module`; `written` is the version its text says, in its own element or its parent's. */
function stagePom(dir, module, version = VERSION, written = `<version>${version}</version>`) {
  const file = join(dir, module, version, `${module.split("/").at(-1)}-${version}.pom`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `<project><artifactId>${module.split("/").at(-1)}</artifactId>${written}</project>\n`);
  return file;
}

before(() => {
  ourKey = throwawayKey("ours");
  for (const module of [BOM, PARENT]) ourKey.sign(stagePom(signed, module));
  writeFileSync(join(signed, BOM, "maven-metadata.xml"), "<metadata>what Maven staged, never uploaded</metadata>");
});
after(() => {
  ourKey.close();
  rmSync(root, { recursive: true });
});

const staged = () => {
  const dir = mkdtempSync(join(root, "stage-"));
  cpSync(signed, dir, { recursive: true });
  return dir;
};

/** An object store in memory; `writes` is the order the keys arrived in. */
function memoryStore(objects = {}) {
  const kept = new Map(Object.entries(objects).map(([k, v]) => [k, Buffer.from(v)]));
  const writes = [];
  return {
    kept,
    writes,
    async list(module) {
      const under = [...kept.keys()].filter((key) => key.startsWith(`${module}/`)).map((key) => key.slice(module.length + 1).split("/"));
      return { versions: under.filter((p) => p.length > 1).map((p) => p[0]), files: under.filter((p) => p.length === 1).map((p) => p[0]) };
    },
    read: async (key) => kept.get(key).toString("utf8"),
    async upload(dir, keys) {
      for (const key of keys) {
        writes.push(key);
        kept.set(key, readFileSync(join(dir, key)));
      }
    },
  };
}

const release = (stage, store, more = {}) =>
  publish({ stage, version: VERSION, store, download: async (key) => store.kept.get(key) ?? null, verify: signatureCheck(ourKey.publicKey, GPG), now: () => new Date("2026-12-26T05:00:00Z"), log: () => {}, ...more });

const metadataOf = (...versions) => mergedMetadata({ groupId: "com.krizaka", artifactId: "krizaka-bom", versions: versions.slice(0, -1), version: versions.at(-1), now: new Date("2026-11-11T08:44:16Z") });

test("a signed release is uploaded with its checksums, and the version is announced last", async () => {
  const store = memoryStore();
  await release(staged(), store);
  const pom = `${BOM}/${VERSION}/krizaka-bom-${VERSION}.pom`;
  for (const [suffix, algorithm] of [["md5", "md5"], ["sha1", "sha1"], ["sha256", "sha256"], ["sha512", "sha512"]]) {
    assert.equal(store.kept.get(`${pom}.${suffix}`).toString(), createHash(algorithm).update(store.kept.get(pom)).digest("hex"));
  }
  assert.ok(store.kept.has(`${pom}.asc`));
  const firstMetadata = store.writes.findIndex((key) => key.includes("maven-metadata.xml"));
  assert.ok(store.writes.slice(0, firstMetadata).includes(`${PARENT}/${VERSION}/krizaka-parent-${VERSION}.pom.asc`));
  assert.ok(store.writes.slice(firstMetadata).every((key) => key.includes("maven-metadata.xml")));
  const metadata = store.kept.get(`${BOM}/maven-metadata.xml`).toString();
  assert.deepEqual(publishedVersions(metadata), [VERSION]);
  assert.equal(store.kept.get(`${BOM}/maven-metadata.xml.sha1`).toString(), createHash("sha1").update(metadata).digest("hex"));
});

test("the versions already announced stay in the metadata", async () => {
  const store = memoryStore({ [`${BOM}/0.19.9/krizaka-bom-0.19.9.pom`]: "old", [`${BOM}/maven-metadata.xml`]: metadataOf("0.19.8", "0.19.9") });
  await release(staged(), store);
  assert.deepEqual(publishedVersions(store.kept.get(`${BOM}/maven-metadata.xml`).toString()), ["0.19.8", "0.19.9", VERSION]);
});

test("an older version published late takes its place in the list, and the latest stays the highest", async () => {
  const store = memoryStore({ [`${BOM}/maven-metadata.xml`]: metadataOf("0.19.9", "0.20.10") });
  await release(staged(), store);
  const metadata = store.kept.get(`${BOM}/maven-metadata.xml`).toString();
  assert.deepEqual(publishedVersions(metadata), ["0.19.9", VERSION, "0.20.10"]);
  assert.match(metadata, /<latest>0\.20\.10<\/latest>\s*<release>0\.20\.10<\/release>/);
});

test("a version one module already has is never written over, and no module is uploaded", async () => {
  const taken = `${PARENT}/${VERSION}/krizaka-parent-${VERSION}.pom`;
  const store = memoryStore({ [taken]: "the first bytes" });
  await assert.rejects(release(staged(), store), /krizaka-parent already has 0\.20\.0.*a fix is a new version/);
  assert.deepEqual(store.writes, []);
  assert.equal(store.kept.get(taken).toString(), "the first bytes");
});

test("an unsigned file stops the release", async () => {
  const stage = staged();
  rmSync(join(stage, BOM, VERSION, `krizaka-bom-${VERSION}.pom.asc`));
  const store = memoryStore();
  await assert.rejects(release(stage, store), /not signed: com\/krizaka\/krizaka-bom\/0\.20\.0\/krizaka-bom-0\.20\.0\.pom/);
  assert.deepEqual(store.writes, []);
});

test("a file changed after its signature stops the release", async () => {
  const stage = staged();
  writeFileSync(join(stage, BOM, VERSION, `krizaka-bom-${VERSION}.pom`), "<project>changed</project>");
  const store = memoryStore();
  await assert.rejects(release(stage, store), /signature refused: .*krizaka-bom-0\.20\.0\.pom/);
  assert.deepEqual(store.writes, []);
});

test("a signature made by another key stops the release", async () => {
  const other = throwawayKey("other");
  try {
    const stage = staged();
    other.sign(join(stage, BOM, VERSION, `krizaka-bom-${VERSION}.pom`));
    const store = memoryStore();
    await assert.rejects(release(stage, store), /signature refused: .*krizaka-bom-0\.20\.0\.pom/);
    assert.deepEqual(store.writes, []);
  } finally {
    other.close();
  }
});

test("a repository that cannot be read stops the release: an error is never an empty repository", async () => {
  const store = memoryStore();
  store.list = async () => { throw new Error("AccessDenied"); };
  await assert.rejects(release(staged(), store), /AccessDenied/);
  assert.deepEqual(store.writes, []);
});

test("a staged file of another version or another group stops the release, and so does an empty stage", async () => {
  for (const [module, version, expected] of [[BOM, "0.19.9", /another version than 0\.20\.0/], ["org/other/thing", VERSION, /outside com\.krizaka/]]) {
    const stage = staged();
    ourKey.sign(stagePom(stage, module, version));
    const store = memoryStore();
    await assert.rejects(release(stage, store), expected);
    assert.deepEqual(store.writes, []);
  }
  await assert.rejects(release(mkdtempSync(join(root, "empty-")), memoryStore()), /nothing is staged/);
});

test("a snapshot is refused: the repository holds releases only", async () => {
  const stage = mkdtempSync(join(root, "snapshot-"));
  ourKey.sign(stagePom(stage, BOM, "0.20.0-SNAPSHOT"));
  const store = memoryStore();
  await assert.rejects(release(stage, store, { version: "0.20.0-SNAPSHOT" }), /0\.20\.0-SNAPSHOT is a snapshot/);
  assert.deepEqual(store.writes, []);
});

test("the signed files of an older version are refused under a new number", async () => {
  for (const written of ["<version>0.19.9</version>", "<parent><version>0.19.9</version></parent>", ""]) {
    const stage = staged();
    ourKey.sign(stagePom(stage, BOM, VERSION, written));
    const store = memoryStore();
    await assert.rejects(release(stage, store), /its POM says (0\.19\.9|no version): .*krizaka-bom-0\.20\.0\.pom/);
    assert.deepEqual(store.writes, []);
  }
});

test("a module staged without its POM is refused", async () => {
  const stage = staged();
  const jar = join(stage, BOM, VERSION, `krizaka-bom-${VERSION}.jar`);
  cpSync(join(stage, BOM, VERSION, `krizaka-bom-${VERSION}.pom`), jar);
  ourKey.sign(jar);
  rmSync(join(stage, BOM, VERSION, `krizaka-bom-${VERSION}.pom`));
  const store = memoryStore();
  await assert.rejects(release(stage, store), /no POM: com\/krizaka\/krizaka-bom/);
  assert.deepEqual(store.writes, []);
});

test("the version of a POM is its own, else its parent's, never a dependency's", () => {
  const dependency = "<dependencies><dependency><version>9.9.9</version></dependency></dependencies>";
  assert.equal(pomVersion(`<?xml version="1.0"?><!-- <version>8.8.8</version> --><project xmlns="x">${dependency}<parent><version>1.0.0</version><relativePath/></parent><version> 2.0.0 </version></project>`), "2.0.0");
  assert.equal(pomVersion(`<project>${dependency}<parent><version>1.0.0</version></parent></project>`), "1.0.0");
  assert.equal(pomVersion(`<project>${dependency}</project>`), undefined);
});

test("the stage is read the same with a slash at its end", async () => {
  const store = memoryStore();
  await release(`${staged()}/`, store);
  assert.ok(store.kept.has(`${BOM}/${VERSION}/krizaka-bom-${VERSION}.pom`));
});

test("after a release that stopped halfway, the next patch version is published; the stopped one is refused and stays unannounced", async () => {
  const store = memoryStore();
  await assert.rejects(release(staged(), store, { download: async () => null }), /0\.20\.0 is used up: release the next patch version/);
  await assert.rejects(release(staged(), store), /already has 0\.20\.0/);
  const next = mkdtempSync(join(root, "next-"));
  for (const module of [BOM, PARENT]) ourKey.sign(stagePom(next, module, "0.20.1"));
  await release(next, store, { version: "0.20.1" });
  assert.deepEqual(publishedVersions(store.kept.get(`${BOM}/maven-metadata.xml`).toString()), ["0.20.1"]);
});

test("a release whose very first upload is refused has written nothing: it says to run it again, not that the version is used up", async () => {
  const store = memoryStore();
  const upload = store.upload;
  store.upload = async () => { throw new Error("AccessDenied"); };
  await assert.rejects(release(staged(), store), (error) => {
    assert.match(error.message, /AccessDenied\nnothing was uploaded: fix the cause, then run 0\.20\.0 again/);
    assert.doesNotMatch(error.message, /used up/);
    return true;
  });
  store.upload = upload;
  await release(staged(), store);
});

test("a release with one file up when another is refused is used up", async () => {
  const store = memoryStore();
  const upload = store.upload;
  store.upload = async (dir, files) => {
    if (files[0].endsWith(".pom")) throw new Error("AccessDenied");
    await new Promise((done) => { setImmediate(done); });
    return upload(dir, files);
  };
  await assert.rejects(release(staged(), store), /AccessDenied\n0\.20\.0 is used up/);
});

test("after an announcement that failed for one module, the next patch version is announced for every module", async () => {
  const store = memoryStore();
  const upload = store.upload;
  store.upload = async (dir, files) => {
    if (files[0] === `${PARENT}/maven-metadata.xml`) throw new Error("the announcement failed");
    return upload(dir, files);
  };
  await assert.rejects(release(staged(), store), /the announcement failed\n0\.20\.0 is used up/);
  store.upload = upload;
  const next = mkdtempSync(join(root, "next-"));
  for (const module of [BOM, PARENT]) ourKey.sign(stagePom(next, module, "0.20.1"));
  await release(next, store, { version: "0.20.1" });
  for (const module of [BOM, PARENT]) assert.equal(publishedVersions(store.kept.get(`${module}/maven-metadata.xml`).toString()).at(-1), "0.20.1");
});

/** A server that gives `answers` in turn: a status, or an error thrown by the network. */
function answering(...answers) {
  const pauses = [];
  let asked = 0;
  const get = async () => {
    const answer = answers[Math.min(asked, answers.length - 1)];
    asked += 1;
    if (answer instanceof Error) throw answer;
    return new Response(answer === 200 ? "the bytes" : "", { status: answer });
  };
  return { get, pause: async (ms) => { pauses.push(ms); }, pauses, asked: () => asked };
}

test("the anonymous download tries again after a network error, a 429 and a 5xx", async () => {
  const server = answering(new TypeError("fetch failed"), 429, 503, 200);
  assert.equal((await anonymousDownload("https://example.invalid/a", server)).toString(), "the bytes");
  assert.equal(server.asked(), 4);
  assert.ok(server.pauses.every((ms, at) => at === 0 || ms > server.pauses[at - 1]));
});

test("the anonymous download stops at once on a refusal, and gives up on a server that stays down", async () => {
  for (const status of [403, 404]) {
    const refused = answering(status);
    assert.equal(await anonymousDownload("https://example.invalid/a", refused), null);
    assert.equal(refused.asked(), 1);
  }
  const down = answering(503);
  await assert.rejects(anonymousDownload("https://example.invalid/a", down), /https:\/\/example\.invalid\/a: 503, after 4 tries/);
  assert.equal(down.asked(), 4);
});

test("a file that anonymous readers do not get as it was built keeps the version out of the metadata", async () => {
  for (const [answer, expected] of [[null, /not readable without a key/], [Buffer.from("other bytes"), /differs from what was built/]]) {
    const store = memoryStore();
    const download = async (key) => (key.endsWith(".pom") ? answer : store.kept.get(key));
    await assert.rejects(release(staged(), store, { download }), expected);
    assert.ok(store.writes.every((key) => !key.includes("maven-metadata.xml")));
  }
});

test("the public address names the bucket, the endpoint and the folder", () => {
  assert.deepEqual(targetOf("https://a-bucket.region.example.com/maven/"), { bucket: "a-bucket", endpoint: "https://region.example.com", prefix: "maven/" });
  assert.throws(() => targetOf("http://a-bucket.region.example.com/maven/"), /https/);
  assert.throws(() => targetOf("https://a-bucket.region.example.com/"), /folder/);
});

/** The aws command line, recorded: what it was asked, with which keys, and an answer per call. */
function recorded(answers = {}) {
  const calls = [];
  const run = async (args, env) => {
    calls.push({ args, env });
    return answers[args.slice(0, 2).join(" ")] ?? "";
  };
  return { calls, run };
}
const target = targetOf("https://a-bucket.region.example.com/maven/");
const keys = { accessKeyId: "id-of-the-test", secretAccessKey: "secret-of-the-test" };

test("the store lists one module by its folder, and reads an empty answer as an empty folder", async () => {
  const listing = JSON.stringify({ CommonPrefixes: [{ Prefix: `maven/${BOM}/0.19.9/` }], Contents: [{ Key: `maven/${BOM}/maven-metadata.xml` }] });
  const { calls, run } = recorded({ "s3api list-objects-v2": listing });
  assert.deepEqual(await awsStore(target, keys, run).list(BOM), { versions: ["0.19.9"], files: ["maven-metadata.xml"] });
  assert.ok(calls[0].args.includes(`maven/${BOM}/`));
  assert.deepEqual(await awsStore(target, keys, recorded().run).list(BOM), { versions: [], files: [] });
});

test("the store uploads with public read, and a key is never an argument", async () => {
  const { calls, run } = recorded();
  await awsStore(target, keys, run).upload("/stage", [`${BOM}/maven-metadata.xml`]);
  const { args, env } = calls[0];
  assert.deepEqual(args.slice(0, 4), ["s3", "cp", `/stage/${BOM}/maven-metadata.xml`, `s3://a-bucket/maven/${BOM}/maven-metadata.xml`]);
  assert.equal(args[args.indexOf("--acl") + 1], "public-read");
  assert.equal(args[args.indexOf("--endpoint-url") + 1], "https://region.example.com");
  assert.equal(env.AWS_ACCESS_KEY_ID, "id-of-the-test");
  assert.ok(!args.some((arg) => arg.includes("of-the-test")));
});

test("a missing publish key says where it lives and what to do next (krizaka-internal#8429)", () => {
  const run = (env) => spawnSync(process.execPath, [fileURLToPath(new URL("./publish.mjs", import.meta.url))], { env: { PATH: process.env.PATH, ...env }, encoding: "utf8" });
  const set = { ARTIFACT_REPOSITORY_URL: "https://example.test/maven/", RELEASE_STAGE: "stage", RELEASE_VERSION: "1.2.3" };
  const noKey = run(set);
  assert.equal(noKey.status, 1);
  assert.match(noKey.stderr, /not set: ARTIFACT_REPOSITORY_ACCESS_KEY_ID, ARTIFACT_REPOSITORY_SECRET_ACCESS_KEY\./);
  assert.match(noKey.stderr, /environment « release » of the repository that publishes.*maven-key-to-java\.yml of krizaka-infra.*« Re-run failed jobs »/);
  const noStage = run({ ...set, RELEASE_STAGE: "", ARTIFACT_REPOSITORY_ACCESS_KEY_ID: "x", ARTIFACT_REPOSITORY_SECRET_ACCESS_KEY: "x" });
  assert.match(noStage.stderr, /not set: RELEASE_STAGE$/m);
});

test("the release key of the action is the one that signed our releases on Maven Central", () => {
  const listed = execFileSync(GPG, ["--show-keys", "--with-colons", new URL("./release-signing-key.asc", import.meta.url).pathname], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  assert.match(listed, /^fpr:+B523D2E9DE35AE17882361BE25DF268F9213EB5D:/m);
});
