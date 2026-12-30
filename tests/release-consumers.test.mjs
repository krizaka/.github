// Who depends on which @krizaka package (krizaka-internal#8172): the list comes from the lockfiles, and its check fails when it is stale.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { liveSnapshot } from "../scripts/conformance-live.mjs";
import { FAMILY_SITES, MIN_REASON, readJson, siteRepositories } from "../scripts/conformance-registry.mjs";
import { consumersIn, driftOf, listOf, repositoriesToRead } from "../scripts/gen-release-consumers.mjs";

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const npmLock = (dependencies) => JSON.stringify({ lockfileVersion: 3, packages: { "": { dependencies }, ...Object.fromEntries(Object.keys(dependencies).map((name) => [`node_modules/${name}`, { version: "1.0.0" }])) } });
const snapshot = (name, files) => ({ name, paths: Object.keys(files), read: async (path) => files[path] ?? null });

const org = [
  snapshot("site", { "package-lock.json": npmLock({ "@krizaka/visits": "^0.1.0", "@krizaka/ui": "^5.0.0", react: "1.0.0" }) }),
  snapshot("infra", { "scripts/migration/package-lock.json": npmLock({ "@krizaka/db": "0.3.1" }) }),
  snapshot("rust", { "Cargo.toml": "" }),
];

describe("the list of consumers", () => {
  it("names every repository whose lockfile, root or nested, holds a @krizaka package, with its packages", async () => {
    assert.deepEqual(await consumersIn(org), { infra: ["@krizaka/db"], site: ["@krizaka/ui", "@krizaka/visits"] });
  });
  it("fails its check when a repository, or one of its packages, is not named, and names it", async () => {
    const real = await consumersIn(org);
    assert.deepEqual(driftOf(real, real), []);
    assert.deepEqual(driftOf({ site: ["@krizaka/ui"] }, real), ["infra: +@krizaka/db", "site: +@krizaka/visits"]);
    assert.deepEqual(driftOf({ ...real, gone: ["@krizaka/ui"], site: ["@krizaka/old", ...real.site] }, real), ["gone: -@krizaka/ui", "site: -@krizaka/old"]);
  });
  it("fails on a repository it cannot read, never drops it", async () => {
    await assert.rejects(consumersIn([...org, { name: "shop", paths: [], read: async () => null, error: "could not read the repository: 502" }]), /shop: could not read the repository: 502/);
  });
  it("counts a repository whose file tree is empty or truncated as unread", async (t) => {
    const answers = (tree) => async (url) => new Response(JSON.stringify(String(url).includes("/git/trees/") ? tree : { sha: "a".repeat(40) }), { status: 200 });
    const file = { type: "blob", path: "README.md" };
    for (const [tree, why] of [[{ tree: [file], truncated: true }, /truncated/], [{ tree: [], truncated: false }, /empty/]]) {
      t.mock.method(globalThis, "fetch", answers(tree));
      const snap = await liveSnapshot({ name: "shop" });
      assert.match(snap.error, why);
      await assert.rejects(consumersIn([snap]), /shop: could not read the repository/);
    }
    t.mock.method(globalThis, "fetch", answers({ tree: [file], truncated: false }));
    assert.equal((await liveSnapshot({ name: "shop" })).error, undefined);
  });
  it("keeps the reason of a repository without a receiver or without a ticket, a sentence, and drops it when the repository leaves the list", () => {
    const committed = json("../orchestration/release-consumers.json");
    assert.deepEqual(Object.keys(committed.withoutTicket), ["krizaka-infra"]);
    for (const [repo, reason] of [committed.withoutReceiver, committed.withoutTicket].flatMap(Object.entries)) {
      assert.ok(repo in committed.repos, `${repo} is not on the list`);
      assert.ok(reason.length >= MIN_REASON, `${repo}: a sentence a reviewer can judge`);
    }
    const written = JSON.parse(listOf({ a: ["@krizaka/ui"] }, { withoutReceiver: { a: "a person moves it", gone: "retired" }, withoutTicket: { a: "with the migration", gone: "retired" } }));
    assert.deepEqual([written.withoutReceiver, written.withoutTicket], [{ a: "a person moves it" }, { a: "with the migration" }]);
  });
  it("the sites that a merge puts online wait for a person, each with its reason", () => {
    const { withoutAutoMerge, repos } = json("../orchestration/release-consumers.json");
    assert.deepEqual(Object.keys(withoutAutoMerge), ["folioviv", "krizaka-blog", "krizaka-java", "krizaka-lab", "krizaka-ts", "krizaka-ui", "sovkora", "verikora"]);
    for (const [repo, reason] of Object.entries(withoutAutoMerge)) {
      assert.ok(repo in repos, `${repo} is not on the list`);
      assert.ok(reason.length >= MIN_REASON, `${repo}: a sentence a reviewer can judge`);
    }
    const written = JSON.parse(listOf({ a: ["@krizaka/ui"] }, { withoutAutoMerge: { a: "a merge publishes the site", gone: "retired" } }));
    assert.deepEqual(written.withoutAutoMerge, { a: "a merge publishes the site" });
  });
  it("reads every repository of the organisation, the paused ones too, but not an archived one", () => {
    const repositories = [
      { name: "a", status: "Complies", archived: false },
      { name: "b", status: "Paused (retired)", archived: false },
      { name: "c", status: "Complies", archived: true },
      { name: "d", status: "Archive (left the org)", archived: null },
    ];
    assert.deepEqual(repositoriesToRead(repositories).map((r) => r.name), ["a", "b"]);
  });
  it("is written in one shape, and the committed one is in it", () => {
    const committed = readFileSync(new URL("../orchestration/release-consumers.json", import.meta.url), "utf8");
    const { repos, ...reasons } = JSON.parse(committed);
    assert.equal(committed, listOf(repos, reasons));
    assert.doesNotMatch(committed, /paused/i);
  });
  it("has every site of the organisation", () => {
    const { repos } = json("../orchestration/release-consumers.json");
    for (const site of siteRepositories(readJson(FAMILY_SITES))) assert.ok(site in repos, site);
  });
});
