// Is a @krizaka package late, and since when (krizaka-internal#8172)? One function answers for the robot, the daily rule and the precheck.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { runCheck } from "../scripts/conformance-checks.mjs";
import { loadRules, snapshotOf, validateRules } from "../scripts/conformance-registry.mjs";
import { GRACE_DAYS } from "../scripts/conformance-versions.mjs";
import { askedTwice, behindLatest, checkout, dependenciesIn, exitCodeOf, lateDependencies, lockedPackages, npmDates, npmLatest, npmSource, onceByName, report } from "../scripts/krizaka-late.mjs";
import { bumpCommand } from "../scripts/krizaka-release.mjs";

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-25T12:00:00Z");
const daysAgo = (days) => new Date(NOW - days * DAY).toISOString();

/** A pnpm lockfile: `{ folder: { package: [range, version] } }`. */
const pnpmLock = (importers) =>
  `lockfileVersion: '9.0'\n\nsettings:\n  autoInstallPeers: true\n\nimporters:\n\n${Object.entries(importers)
    .map(([folder, deps]) => `  ${folder}:\n    dependencies:\n${Object.entries(deps).map(([name, [range, version]]) => `      '${name}':\n        specifier: ${range}\n        version: ${version}\n`).join("")}`)
    .join("\n")}\npackages:\n\n  '@krizaka/inside@1.0.0':\n    resolution: {integrity: sha512-x}\n    peerDependencies:\n      '@krizaka/peer':\n        specifier: ^1.0.0\n        version: 1.0.0\n`;

/** A npm lockfile (v3) of one package: `{ package: [range, version] }`. */
const npmLock = (deps, more = {}) =>
  JSON.stringify({
    lockfileVersion: 3,
    packages: {
      "": { dependencies: Object.fromEntries(Object.entries(deps).map(([name, [range]]) => [name, range])) },
      ...Object.fromEntries(Object.entries(deps).map(([name, [, version]]) => [`node_modules/${name}`, { version }])),
      ...more,
    },
  });

/** What npm answers: `{ package: { version: days since its publication } }`, the highest one is `latest`. */
const npmOf = (published) => ({
  latest: async (name) => Object.keys(published[name] ?? {}).at(-1) ?? null,
  dates: async (name) => (published[name] ? { created: daysAgo(900), ...Object.fromEntries(Object.entries(published[name]).map(([v, d]) => [v, daysAgo(d)])) } : null),
});
const reading = (files) => ({ paths: Object.keys(files), read: async (path) => files[path] ?? null });
const snapshot = (files, npm) => snapshotOf("app", "app", Object.keys(files), async (path) => files[path], { versions: { npm, java: async () => null }, now: NOW });

/** A git checkout with these files. */
function repositoryWith(files) {
  const root = mkdtempSync(join(tmpdir(), "krizaka-late-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, dirname(path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  execFileSync("git", ["init", "-q"], { cwd: root });
  execFileSync("git", ["add", "-A"], { cwd: root });
  return root;
}

describe("what a lockfile holds", () => {
  it("reads every folder of a pnpm lockfile, without the workspace's own packages", () => {
    const text = pnpmLock({
      ".": { "@krizaka/config": ["^0.29.3", "0.29.3(eslint@9.39.5(jiti@2.7.0))"], react: ["19.3.1", "19.3.1"] },
      "apps/web": { "@krizaka/ui": ["^5.3.0", "5.12.0"], "@krizaka/own": ["workspace:^", "link:../../packages/own"] },
    });
    assert.deepEqual(lockedPackages("tools/pnpm-lock.yaml", text), [
      { folder: "tools", package: "@krizaka/config", range: "^0.29.3", have: "0.29.3" },
      { folder: "tools/apps/web", package: "@krizaka/ui", range: "^5.3.0", have: "5.12.0" },
    ]);
  });
  it("reads both documents of a pnpm 12 lockfile: the package manager's own, then the project's", async () => {
    const own = "---\nlockfileVersion: '9.0'\n\nimporters:\n\n  .:\n    configDependencies:\n      '@krizaka/settings-only':\n        specifier: 1.0.0\n        version: 1.0.0\n    packageManagerDependencies:\n      pnpm:\n        specifier: 12.10.1\n        version: 12.10.1\n\npackages:\n\n  'pnpm@12.10.1':\n    engines: {node: '>=18'}\n\n---\n";
    const text = own + pnpmLock({ ".": { "@krizaka/ui": ["^5.3.0", "5.3.0"], "@krizaka/intl": ["^0.3.0", "0.3.0"] } });
    assert.deepEqual(lockedPackages("targets/mobile/pnpm-lock.yaml", text).map((d) => [d.folder, d.package, d.have]), [["targets/mobile", "@krizaka/ui", "5.3.0"], ["targets/mobile", "@krizaka/intl", "0.3.0"]]);
  });
  it("fails on a lockfile that names a @krizaka package and gives no dependency it can read, never « up to date »", () => {
    const inside = "packages:\n\n  '@krizaka/ui@5.3.0':\n    resolution: {integrity: sha512-x}\n";
    const unknown = [`importers:\n\n  .: {}\n\n${inside}`, `importers:\n    .:\n        dependencies:\n            '@krizaka/ui':\n                specifier: ^5.3.0\n                version: 5.3.0\n\n${inside}`, `---\nimporters:\n\n  .:\n    packageManagerDependencies:\n      pnpm:\n        specifier: 12.10.1\n        version: 12.10.1\n\n---\nprojects:\n\n  .:\n    dependencies:\n      '@krizaka/ui': 5.3.0\n`];
    for (const text of unknown) assert.throws(() => lockedPackages("pnpm-lock.yaml", text), /^Error: pnpm-lock\.yaml: .*no dependency/);
    assert.throws(() => lockedPackages("package-lock.json", '{"packages":{"node_modules/@krizaka/ui":{"version":"5.3.0"}}}'), /package-lock\.json: .*no dependency/);
  });
  it("finds nothing, without failing, where a @krizaka package comes only through another one", () => {
    assert.deepEqual(lockedPackages("pnpm-lock.yaml", pnpmLock({ ".": { react: ["19.3.1", "19.3.1"] } })), []);
    assert.deepEqual(lockedPackages("package-lock.json", npmLock({ left: ["1.0.0", "1.0.0"] }, { "node_modules/@krizaka/org": { version: "1.0.0" } })), []);
  });
  it("reads every folder of a npm lockfile, each with the version it resolves", () => {
    const text = npmLock(
      { "@krizaka/ui": ["^5.0.0", "5.12.0"], left: ["1.0.0", "1.0.0"] },
      {
        "apps/a": { devDependencies: { "@krizaka/ui": "^4.0.0", "@krizaka/own": "*" }, optionalDependencies: { "@krizaka/org": "^1.0.0" }, peerDependencies: { "@krizaka/db": "^0.1.0" } },
        "apps/a/node_modules/@krizaka/ui": { version: "4.3.0" },
        "node_modules/@krizaka/own": { link: true, resolved: "packages/own" },
        "node_modules/@krizaka/org": { version: "1.14.1" },
        "node_modules/@krizaka/db": { version: "0.1.0" },
      },
    );
    assert.deepEqual(lockedPackages("package-lock.json", text), [
      { folder: ".", package: "@krizaka/ui", range: "^5.0.0", have: "5.12.0" },
      { folder: "apps/a", package: "@krizaka/ui", range: "^4.0.0", have: "4.3.0" },
      { folder: "apps/a", package: "@krizaka/org", range: "^1.0.0", have: "1.14.1" },
    ]);
  });
  it("fails on a lockfile that names a package in a shape it does not know, and finds nothing in one without any", () => {
    assert.throws(() => lockedPackages("a/pnpm-lock.yaml", "dependencies:\n  '@krizaka/ui': 5.0.0\n"), /a\/pnpm-lock\.yaml/);
    assert.throws(() => lockedPackages("package-lock.json", '{"dependencies":{"@krizaka/ui":{}}}'), /package-lock\.json/);
    assert.deepEqual(lockedPackages("package-lock.json", '{"dependencies":{}}'), []);
  });
  it("leaves out what the manifest only has as a peer, which pnpm locks like the rest", async () => {
    const files = {
      "pnpm-lock.yaml": pnpmLock({ "packages/a": { "@krizaka/db": ["^0.1.0", "0.1.0"], "@krizaka/org": ["^1.0.0", "1.0.0"] } }),
      "packages/a/package.json": JSON.stringify({ peerDependencies: { "@krizaka/db": "^0.1.0", "@krizaka/org": "^1.0.0" }, devDependencies: { "@krizaka/org": "^1.0.0" } }),
    };
    assert.deepEqual((await dependenciesIn(reading(files))).map((d) => d.package), ["@krizaka/org"]);
  });
  it("fails when a listed lockfile cannot be read, never « nothing late »", async () => {
    await assert.rejects(dependenciesIn({ paths: ["site/package-lock.json"], read: async () => null }), /site\/package-lock\.json/);
  });
});

describe("late, by which versions and since when", () => {
  const files = { "package-lock.json": npmLock({ "@krizaka/ui": ["^5.3.0", "5.3.0"], "@krizaka/icons": ["0.12.0", "0.12.0"] }) };
  const judged = async (npm) => lateDependencies(await dependenciesIn(reading(files)), { npm, now: NOW });

  it("counts from the first version after the one in use, and has the grace of three days", async () => {
    assert.equal(GRACE_DAYS, 3);
    const late = async (age) => (await judged(npmOf({ "@krizaka/ui": { "5.3.0": 30, "5.4.0": age, "5.12.0": 0 }, "@krizaka/icons": { "0.12.0": 9 } }))).late;
    const row = { folder: ".", package: "@krizaka/ui", range: "^5.3.0", have: "5.3.0", scope: "wave", latest: "5.12.0", family: null };
    assert.deepEqual(await late(3), [{ ...row, since: daysAgo(3), days: 3, grace: 3, overdue: true }]);
    assert.deepEqual(await late(2.9), [{ ...row, since: daysAgo(2.9), days: 2, grace: 3, overdue: false }]);
  });
  it("reads the dates only of a package that is behind", async () => {
    const npm = npmOf({ "@krizaka/ui": { "5.3.0": 30, "5.4.0": 9 }, "@krizaka/icons": { "0.12.0": 9 } });
    const dated = [];
    await judged({ ...npm, dates: (name) => dated.push(name) && npm.dates(name) });
    assert.deepEqual(dated, ["@krizaka/ui"]);
  });
  it("says what npm did not answer, and never calls it late nor up to date", async () => {
    const down = async () => {
      throw new Error("npm is down");
    };
    assert.deepEqual(await judged({ latest: down, dates: down }), { late: [], unread: ["@krizaka/icons", "@krizaka/ui"], skipped: [] });
    const undated = await judged({ latest: async () => "6.0.0", dates: async (name) => (name === "@krizaka/ui" ? null : down()) });
    assert.deepEqual(undated.late.map((l) => [l.package, l.since, l.days, l.overdue]), [["@krizaka/ui", null, 0, false], ["@krizaka/icons", null, 0, false]]);
    assert.deepEqual(undated.unread, ["@krizaka/icons", "@krizaka/ui"]);
  });
  it("sets aside a range nothing moves by itself, and names it", async () => {
    const open = [{ folder: ".", package: "@krizaka/ui", range: ">=5.0.0", have: "5.3.0" }, { folder: ".", package: "@krizaka/ui", range: "^6.0.0-beta.1", have: "6.0.0-beta.1" }];
    assert.deepEqual(await lateDependencies(open, { npm: npmOf({ "@krizaka/ui": { "5.12.0": 9 } }), now: NOW }), { late: [], unread: [], skipped: open });
  });
  it("asks npm for /latest, and for the full document only for the dates", async () => {
    const asked = [];
    const get = async (url) => asked.push(url) && { ok: true, json: async () => ({ version: "5.12.0", versions: { "5.12.0": {} }, time: { created: daysAgo(9), "5.11.0": daysAgo(2), "5.12.0": daysAgo(1) } }) };
    assert.equal(await npmLatest("@krizaka/ui", get), "5.12.0");
    assert.deepEqual(await npmDates("@krizaka/ui", get), { "5.12.0": daysAgo(1) }, "5.11.0 was withdrawn: npm keeps its date and serves it no more");
    assert.deepEqual(asked, ["https://registry.npmjs.org/@krizaka%2Fui/latest", "https://registry.npmjs.org/@krizaka%2Fui"]);
    assert.equal(await npmDates("@krizaka/ui", async () => ({ ok: false })), null);
  });
  it("asks npm a second time after a pause, then gives up", async () => {
    const down = new Error("npm is down");
    const ask = async (...answers) => {
      const said = [];
      const read = askedTwice(async (name, version) => {
        said.push(`${name} ${version}`);
        const answer = answers.shift();
        if (answer === down) throw down;
        return answer;
      }, async () => said.push("pause"));
      return { answer: await read("@krizaka/org", "latest").catch((error) => error), said };
    };
    const once = "@krizaka/org latest";
    assert.deepEqual(await ask("1.15.0"), { answer: "1.15.0", said: [once] });
    for (const silence of [down, null]) {
      assert.deepEqual(await ask(silence, "1.15.0"), { answer: "1.15.0", said: [once, "pause", once] });
      assert.deepEqual(await ask(silence, silence), { answer: silence, said: [once, "pause", once] });
    }
  });
  it("a rule that reads npm itself asks twice too, for the version and for the dates", async (t) => {
    const silent = new Set();
    t.mock.method(globalThis, "fetch", async (url) => {
      if (!silent.delete(url) && silent.add(url)) return new Response("", { status: 503 });
      return Response.json({ version: "5.12.0", versions: { "5.3.0": {}, "5.12.0": {} }, time: { "5.3.0": daysAgo(9), "5.12.0": daysAgo(1) } });
    });
    const { late, unread } = await lateDependencies(await dependenciesIn(reading({ "package-lock.json": npmLock({ "@krizaka/ui": ["^5.3.0", "5.3.0"] }) })), { now: NOW });
    assert.deepEqual([late.map((l) => [l.latest, l.days]), unread], [[["5.12.0", 1]], []]);
  });
  it("reads each package once in a run over many repositories", async () => {
    const asked = [];
    const read = onceByName(async (name) => asked.push(name));
    await Promise.all([read("a"), read("a"), read("b")]);
    assert.deepEqual(asked, ["a", "b"]);
  });
});

describe("late only for a change it misses (krizaka-internal#8367)", () => {
  const files = { "package-lock.json": npmLock({ "@krizaka/org": ["^2.0.0", "2.0.0"] }) };
  const SAME = "No changes in this release.";
  const CHANGE = "### Minor Changes\n\n- 186af4c: A new word.\n\n  ## Not a version\n\n  No changes in this release.";
  const changelog = (entries) => `# @krizaka/org\n\n${Object.entries(entries).map(([version, text]) => `## ${version}\n\n${text}\n`).join("\n")}`;
  const published = { "2.0.0": 30, "2.1.0": 20, "2.2.0": 10, "2.3.0": 5 };
  const judged = async (text, ages = published) => {
    const source = async () => ({ family: "krizaka-ts", changelog: text });
    return (await lateDependencies(await dependenciesIn(reading(files)), { npm: { ...npmOf({ "@krizaka/org": ages }), source }, now: NOW })).late;
  };

  it("is not late when none of the versions it misses changed it", async () => {
    assert.deepEqual(await judged(changelog({ "2.3.0": SAME, "2.2.0": SAME, "2.1.0": SAME, "2.0.0": CHANGE })), []);
  });
  it("is late since the first missed version that changed it, not since the first one published", async () => {
    const [late] = await judged(changelog({ "2.3.0": SAME, "2.2.0": CHANGE, "2.1.0": SAME, "2.0.0": CHANGE }));
    assert.deepEqual([late.since, late.days, late.latest, late.overdue], [daysAgo(10), 10, "2.3.0", true]);
  });
  it("is late when its changelog cannot be read, or does not name a version it misses", async () => {
    const said = async (text) => (await judged(text)).map(({ since, overdue }) => [since, overdue]);
    assert.deepEqual(await said(null), [[daysAgo(20), true]]);
    assert.deepEqual(await said(changelog({ "2.3.0": SAME, "2.1.0": SAME })), [[daysAgo(10), true]]);
    const down = async () => {
      throw new Error("GitHub is down");
    };
    const npm = { ...npmOf({ "@krizaka/org": published }), source: down };
    const { late, unread } = await lateDependencies(await dependenciesIn(reading(files)), { npm, now: NOW });
    assert.deepEqual([late.length, late[0].overdue, unread], [1, true, []]);
  });
  it("is late when npm does not give the versions it misses: a changelog alone proves nothing", async () => {
    const npm = { latest: async () => "2.3.0", dates: async () => null, source: async () => ({ family: "krizaka-ts", changelog: changelog({ "2.3.0": SAME }) }) };
    assert.equal((await lateDependencies(await dependenciesIn(reading(files)), { npm, now: NOW })).late.length, 1);
  });
  it("asks where a package comes from only when it is behind", async () => {
    const asked = [];
    const source = async (name) => asked.push(name) && null;
    const ask = async (ages) => lateDependencies(await dependenciesIn(reading(files)), { npm: { ...npmOf({ "@krizaka/org": ages }), source }, now: NOW });
    await ask({ "2.0.0": 30 });
    assert.deepEqual(asked, []);
    await ask(published);
    assert.deepEqual(asked, ["@krizaka/org"]);
  });
  it("reads the changelog of the package in the repository its npm manifest names, one of ours only", async () => {
    const asked = [];
    const get = (repository, file) => async (url) => {
      asked.push(url);
      return url.startsWith("https://registry.npmjs.org/") ? { ok: true, json: async () => ({ version: "2.3.0", repository }) } : file;
    };
    const ours = { type: "git", url: "git+https://github.com/krizaka/krizaka-ts.git", directory: "packages/org" };
    assert.deepEqual(await npmSource("@krizaka/org", get(ours, { ok: true, text: async () => "# log" })), { family: "krizaka-ts", changelog: "# log" });
    assert.deepEqual(asked, ["https://registry.npmjs.org/@krizaka%2Forg/latest", "https://raw.githubusercontent.com/krizaka/krizaka-ts/main/packages/org/CHANGELOG.md"]);
    assert.deepEqual(await npmSource("@krizaka/org", get(ours, { ok: false })), { family: "krizaka-ts", changelog: null });
    asked.length = 0;
    for (const repository of [undefined, { url: "git+https://github.com/someone/krizaka-ts.git" }, { url: "https://example.com/github.com/krizaka/x" }]) assert.equal(await npmSource("@krizaka/org", get(repository, null)), null);
    assert.ok(asked.every((url) => url.startsWith("https://registry.npmjs.org/")));
  });
});

describe("a major has fourteen days, what it is missed for inside its own major three (krizaka-internal#8367)", () => {
  const judged = async (ages) => {
    const files = { "package-lock.json": npmLock({ "@krizaka/ui": ["^5.3.0", "5.3.0"] }) };
    const { late } = await lateDependencies(await dependenciesIn(reading(files)), { npm: npmOf({ "@krizaka/ui": ages }), now: NOW });
    return late.map((d) => [d.scope, d.latest, d.since, d.grace, d.overdue]);
  };
  it("is overdue on the fourteenth day of the new major, not on the third", async () => {
    assert.deepEqual(await judged({ "5.3.0": 40, "6.0.0": 13.9 }), [["breaking", "6.0.0", daysAgo(13.9), 14, false]]);
    assert.deepEqual(await judged({ "5.3.0": 40, "6.0.0": 14, "6.1.0": 1 }), [["breaking", "6.1.0", daysAgo(14), 14, true]]);
  });
  it("gives a minor of its major three days and the new major fourteen, one entry each (krizaka-internal#8421)", async () => {
    const ages = { "5.3.0": 40, "5.4.0": 3, "5.5.0": 1, "6.0.0": 2 };
    assert.deepEqual(await judged(ages), [["wave", "5.5.0", daysAgo(3), 3, true], ["breaking", "6.0.0", daysAgo(2), 14, false]]);
    assert.deepEqual(await judged({ "5.3.0": 40, "6.0.0": 14, "5.4.0": 2, "6.0.1": 1 }), [["wave", "5.4.0", daysAgo(2), 3, false], ["breaking", "6.0.1", daysAgo(14), 14, true]], "a minor published after the major");
  });
  it("keeps the delay of each when the package follows its family in one of them only", async () => {
    const files = { "package-lock.json": npmLock({ "@krizaka/org": ["^1.0.0", "1.0.0"] }) };
    const scopes = async (unchanged) => {
      const source = async () => ({ family: "krizaka-ts", changelog: `## ${unchanged}\n\nNo changes in this release.\n` });
      const npm = { ...npmOf({ "@krizaka/org": { "1.0.0": 40, "1.1.0": 9, "2.0.0": 5 } }), source };
      return (await lateDependencies(await dependenciesIn(reading(files)), { npm, now: NOW })).late.map((d) => d.scope);
    };
    assert.deepEqual([await scopes("1.1.0"), await scopes("2.0.0")], [["breaking"], ["wave"]]);
  });
});

describe("the robot, the daily rule and the precheck give the same answer", () => {
  const files = {
    "package.json": JSON.stringify({ dependencies: { "@krizaka/ui": "^5.9.0", "@krizaka/open": ">=1.0.0" }, peerDependencies: { "@krizaka/db": "^0.1.0" } }),
    "pnpm-lock.yaml": pnpmLock({ ".": { "@krizaka/ui": ["^5.9.0", "5.12.0"], "@krizaka/open": ["'>=1.0.0'", "1.0.0"], "@krizaka/db": ["^0.1.0", "0.1.0"] } }),
    "site/package.json": JSON.stringify({ name: "@krizaka/site", dependencies: { "@krizaka/ui": "^5.3.0", "@krizaka/own": "^0.4.0", "@krizaka/org": "^1.14.0" } }),
    "site/package-lock.json": npmLock({ "@krizaka/ui": ["^5.3.0", "5.3.0"], "@krizaka/own": ["^0.4.0", "0.4.0"], "@krizaka/org": ["^1.14.0", "1.14.1"] }),
    "packages/own/package.json": JSON.stringify({ name: "@krizaka/own" }),
  };
  const npm = npmOf({ "@krizaka/ui": { "5.3.0": 30, "5.12.0": 9 }, "@krizaka/open": { "1.0.0": 30, "1.1.0": 9 }, "@krizaka/db": { "0.1.0": 30, "0.2.0": 9 }, "@krizaka/own": { "0.4.0": 30, "0.5.0": 9 }, "@krizaka/org": { "1.14.0": 30, "1.14.1": 9 } });
  const expected = ["site @krizaka/own 0.4.0 -> 0.5.0", "site @krizaka/ui 5.3.0 -> 5.12.0"];

  const noFamily = async () => ({ family: null });
  const precheck = async (root) => (await report(root, { npm, now: NOW })).late.map((l) => `${l.folder} ${l.package} ${l.have} -> ${l.latest}`).sort();
  const robot = async (root) => {
    const before = (path) => JSON.parse(files[path]).dependencies;
    const options = { root, output: undefined, changedFile: join(root, "changed.json"), fetchVersion: async () => true, readLatest: npm.latest, readDates: npm.dates, readFamily: noFamily };
    assert.equal(await bumpCommand({}, ["--with-latest", "--scope=all"], options), 0);
    const moved = (path) => Object.entries(JSON.parse(readFileSync(join(root, path), "utf8")).dependencies).filter(([name, range]) => range !== before(path)[name]);
    return ["package.json", "site/package.json"].flatMap((path) => moved(path).map(([name, range]) => `${dirname(path)} ${name} ${before(path)[name].slice(1)} -> ${range.slice(1)}`)).sort();
  };
  const rule = async () => {
    const { ok, why } = await runCheck({ type: "versions-current", ecosystems: ["npm"] }, snapshot(files, npm));
    assert.equal(ok, false);
    return [...why.matchAll(/(@krizaka\/\S+) (\S+) < (\S+) in (\S+) \(/g)].map(([, name, have, latest, folder]) => `${folder} ${name} ${have} -> ${latest}`).sort();
  };

  it("on one repository: the same folders, packages and versions", async () => {
    const root = repositoryWith(files);
    assert.deepEqual(await precheck(root), expected);
    assert.deepEqual(await rule(), expected);
    assert.deepEqual(await robot(root), expected);
  });
  it("is green for the rule and moves nothing for the robot on an up-to-date repository", async () => {
    const current = { "package.json": JSON.stringify({ dependencies: { "@krizaka/org": "^1.14.0" } }), "package-lock.json": npmLock({ "@krizaka/org": ["^1.14.0", "1.14.1"] }) };
    const root = repositoryWith(current);
    assert.deepEqual((await report(root, { npm, now: NOW })).late, []);
    assert.equal((await runCheck({ type: "versions-current", ecosystems: ["npm"] }, snapshot(current, npm))).ok, true);
    await bumpCommand({}, ["--with-latest", "--scope=all"], { root, output: undefined, changedFile: join(root, "changed.json"), fetchVersion: async () => true, readLatest: npm.latest, readDates: npm.dates, readFamily: noFamily });
    assert.equal(readFileSync(join(root, "package.json"), "utf8"), current["package.json"]);
  });
  it("goes further than npm's latest only for what the release names", async () => {
    const { behind } = await behindLatest([{ folder: ".", package: "@krizaka/ui", range: "^5.12.0", have: "5.12.0" }], { "@krizaka/ui": "5.13.0", "@krizaka/other": "2.0.0" }, npm);
    assert.deepEqual(behind.map((b) => b.latest), ["5.13.0"]);
  });
});

describe("release-propagation", () => {
  const nested = { ".github/workflows/bump-krizaka.yml": "uses: krizaka/.github/.github/workflows/bump-krizaka.yml@abc # main", "apps/desktop/pnpm-lock.yaml": pnpmLock({ ".": { "@krizaka/ui": ["^5.3.0", "5.3.0"] } }) };
  const rule = loadRules().find((r) => r.id === "release-propagation");
  const aged = (days) => npmOf({ "@krizaka/ui": { "5.3.0": 40, "5.12.0": days } });

  it("is red when a nested lockfile is behind a version out for more than three days: the folder, the package and both versions", async () => {
    const red = await runCheck(rule.check, snapshot(nested, aged(4)));
    assert.equal(red.ok, false);
    assert.match(red.why, /@krizaka\/ui 5\.3\.0 < 5\.12\.0 in apps\/desktop \(published 4 days ago\)/);
  });
  it("names the late packages too where the workflow is missing, and says both", async () => {
    const { ".github/workflows/bump-krizaka.yml": _receiver, ...without } = nested;
    const { ok, why } = await runCheck(rule.check, snapshot(without, aged(4)));
    assert.equal(ok, false);
    assert.match(why, /calls none of bump-krizaka\.yml/);
    assert.match(why, /@krizaka\/ui 5\.3\.0 < 5\.12\.0 in apps\/desktop/);
  });
  it("asks no workflow of a repository whose reason is in the list, and still judges its versions", async () => {
    const { ".github/workflows/bump-krizaka.yml": _receiver, ...without } = nested;
    const [stated] = Object.keys(JSON.parse(readFileSync(new URL("../orchestration/release-consumers.json", import.meta.url), "utf8")).withoutReceiver);
    const named = (days) => ({ ...snapshot(without, aged(days)), name: stated });
    assert.equal((await runCheck(rule.check, named(2))).ok, true);
    const { ok, why } = await runCheck(rule.check, named(4));
    assert.equal(ok, false);
    assert.doesNotMatch(why, /calls none of/);
  });
  it("is green during the grace, and unknown when npm does not answer", async () => {
    assert.equal((await runCheck(rule.check, snapshot(nested, aged(2)))).ok, true);
    const silent = await runCheck(rule.check, snapshot(nested, npmOf({})));
    assert.equal(silent.ok, null);
    assert.match(silent.why, /@krizaka\/ui/);
  });
  it("reaches a paused repository too: none is left out", () => {
    assert.equal(rule.everyRepo, true);
  });
});

describe("the command another tool runs", () => {
  it("prints the answer as JSON and exits 0 when nothing is overdue", () => {
    const root = repositoryWith({ "package.json": "{}" });
    const out = execFileSync(process.execPath, [new URL("../scripts/krizaka-late.mjs", import.meta.url).pathname, root], { encoding: "utf8" });
    assert.deepEqual(JSON.parse(out), { graceDays: 3, late: [], unread: [], skipped: [] });
  });
  it("exits 10 when something is overdue, a code no crash gives, not for what is in its grace nor for what npm did not answer", () => {
    assert.equal(exitCodeOf({ late: [{ overdue: false }, { overdue: true }], unread: [] }), 10);
    assert.equal(exitCodeOf({ late: [{ overdue: false }], unread: ["@krizaka/ui"] }), 0);
  });
  it("never answers 1, what node gives for a crash: a caller cannot take one for « overdue »", () => {
    const copy = mkdtempSync(join(tmpdir(), "krizaka-alone-"));
    writeFileSync(join(copy, "krizaka-late.mjs"), readFileSync(new URL("../scripts/krizaka-late.mjs", import.meta.url), "utf8"));
    assert.throws(() => execFileSync(process.execPath, [join(copy, "krizaka-late.mjs"), copy], { stdio: "pipe" }), (error) => error.status === 1);
    const lock = pnpmLock({ ".": { react: ["1.0.0", "1.0.0"] } }).replace("importers:", "projects:");
    const broken = repositoryWith({ "pnpm-lock.yaml": lock });
    assert.throws(() => execFileSync(process.execPath, [new URL("../scripts/krizaka-late.mjs", import.meta.url).pathname, broken], { stdio: "pipe" }), (error) => error.status === 2 && error.stdout.length === 0);
  });
  it("exits 2 with the reason when the folder is not a checkout", () => {
    const nowhere = mkdtempSync(join(tmpdir(), "krizaka-nowhere-"));
    assert.throws(() => execFileSync(process.execPath, [new URL("../scripts/krizaka-late.mjs", import.meta.url).pathname, nowhere], { stdio: "pipe" }), (error) => error.status === 2);
  });
  it("reads the lockfiles git tracks, in any folder", () => {
    const root = repositoryWith({ "package-lock.json": "{}", "a/b/pnpm-lock.yaml": "", "a/package.json": "{}" });
    assert.deepEqual(checkout(root).paths.sort(), ["a/b/pnpm-lock.yaml", "package-lock.json"]);
  });
});

describe("one source", () => {
  const scripts = new URL("../scripts/", import.meta.url);
  const sources = readdirSync(scripts).filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs")).map((f) => [f, readFileSync(new URL(f, scripts), "utf8")]);
  const definers = (pattern) => sources.filter(([, text]) => pattern.test(text)).map(([file]) => file);

  it("one delay, one comparison, one list of consumers in this repository", () => {
    assert.deepEqual(definers(/\bGRACE_DAYS = /), ["conformance-versions.mjs"]);
    assert.deepEqual(definers(/\bgraceDays\s*=[^=]|graceDays: \d/), []);
    assert.deepEqual(definers(/function compareVersions|compareVersions = /), ["conformance-versions.mjs"]);
    const { repos } = JSON.parse(readFileSync(new URL("../orchestration/release-consumers.json", import.meta.url), "utf8"));
    const ours = sources.filter(([file]) => /^(krizaka-late|krizaka-release|gen-release-consumers)/.test(file));
    for (const [file, text] of ours) for (const repo of Object.keys(repos)) assert.ok(!text.includes(`"${repo}"`), `${file} names ${repo} by hand`);
    assert.doesNotMatch(readFileSync(new URL("../docs/standards/rules.json", import.meta.url), "utf8"), /graceDays/);
  });
  it("a rule cannot bring its own delay", () => {
    const rule = structuredClone(loadRules().find((r) => r.id === "maven-family-current"));
    assert.deepEqual(validateRules([rule]), []);
    rule.check.graceDays = 7;
    assert.match(validateRules([rule]).join(), /versions-current/);
  });
});
