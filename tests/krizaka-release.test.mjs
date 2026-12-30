// A @krizaka release reaches its consumers: who is told, what is bumped, how (krizaka/.github#388).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { npmLatest } from "../scripts/krizaka-late.mjs";
import {
  applyPlan,
  bumpCheckout,
  bumpCommand,
  bumpPullRequests,
  bumpRange,
  closeLeg,
  consumersOf,
  levelOf,
  lockfileTargets,
  runPostbump,
  normalisePackages,
  planManifest,
  publishLeg,
  regenerateLockfiles,
  summarise,
  waitForPublished,
} from "../scripts/krizaka-release.mjs";

const consumers = JSON.parse(readFileSync(new URL("../orchestration/release-consumers.json", import.meta.url), "utf8"));
const registry = JSON.parse(readFileSync(new URL("../repos.json", import.meta.url), "utf8"));

describe("the packages a publisher announces", () => {
  it("reads both shapes and keeps only exact @krizaka versions", () => {
    const expected = { "@krizaka/ui": "3.74.0" };
    assert.deepEqual(normalisePackages({ "@krizaka/ui": "3.74.0", react: "19.0.0", "@krizaka/x": "next" }), expected);
    assert.deepEqual(normalisePackages([{ name: "@krizaka/ui", version: "3.74.0" }, { name: "lodash", version: "4.0.0" }]), expected);
    assert.deepEqual(normalisePackages(undefined), {});
  });
});

describe("who is told", () => {
  const map = { a: ["@krizaka/ui", "@krizaka/auth"], b: ["@krizaka/auth"], c: ["@krizaka/icons"] };
  it("is every repository that depends on a published package, once, in order", () => {
    assert.deepEqual(consumersOf(map, { "@krizaka/auth": "0.12.0", "@krizaka/ui": "3.74.0" }), ["a", "b"]);
    assert.deepEqual(consumersOf(map, { "@krizaka/icons": "1.0.1" }), ["c"]);
  });
  it("is nobody when nobody depends on it", () => {
    assert.deepEqual(consumersOf(map, { "@krizaka/query": "1.0.0" }), []);
  });
  it("is checked against the registry: every consumer is a repository of the organisation", () => {
    const names = new Set(registry.repositories.map((r) => r.name));
    for (const repo of Object.keys(consumers.repos)) assert.ok(names.has(repo), `${repo} is not in repos.json`);
  });
  it("lists only @krizaka/* packages, sorted", () => {
    for (const [repo, deps] of Object.entries(consumers.repos)) {
      assert.ok(deps.every((n) => n.startsWith("@krizaka/")), repo);
      assert.deepEqual(deps, [...deps].sort(), repo);
    }
  });
});

describe("the version-range logic", () => {
  it("keeps the style of the range", () => {
    assert.deepEqual(bumpRange("^3.73.0", "3.74.0"), { range: "^3.74.0", level: "minor", breaking: false });
    assert.deepEqual(bumpRange("~0.10.0", "0.10.2"), { range: "~0.10.2", level: "patch", breaking: false });
    assert.deepEqual(bumpRange("3.73.0", "3.73.1"), { range: "3.73.1", level: "patch", breaking: false });
  });
  it("calls a new major a major, and a 0.x minor breaking (krizaka-internal#3396)", () => {
    assert.equal(levelOf("3.73.0", "4.0.0"), "major");
    assert.equal(levelOf("0.10.0", "0.11.0"), "minor");
    assert.equal(levelOf("0.10.0", "1.0.0"), "major");
    assert.equal(bumpRange("^0.10.0", "0.11.0").breaking, true);
    assert.equal(bumpRange("^3.73.0", "4.0.0").breaking, true);
    assert.equal(bumpRange("^0.10.0", "0.10.5").breaking, false);
    assert.equal(bumpRange("^1.0.0", "1.1.0").breaking, false);
  });
  it("leaves alone what it does not understand or already has", () => {
    for (const range of ["workspace:^", "file:../x", ">=3.0.0", "^3 || ^4", "latest", "npm:@krizaka/ui@3.0.0", "^3.74.0", "^3.75.0"]) {
      assert.ok("skip" in bumpRange(range, "3.74.0"), range);
    }
  });
});

describe("what is bumped in a manifest", () => {
  const manifest = {
    name: "app",
    dependencies: { "@krizaka/ui": "^3.73.0", "@krizaka/own": "^0.1.0", react: "^19.0.0" },
    devDependencies: { "@krizaka/config": "~0.13.0" },
    peerDependencies: { "@krizaka/ui": "^3.0.0" },
  };
  const packages = { "@krizaka/ui": "3.74.0", "@krizaka/own": "0.2.0", "@krizaka/config": "0.13.4" };

  it("bumps dependencies and devDependencies, never a peer range nor a package of its own workspace", () => {
    const plan = planManifest(manifest, packages, new Set(["@krizaka/own"]));
    assert.deepEqual(plan.map((p) => `${p.field} ${p.name} ${p.from} -> ${p.to}`), [
      "dependencies @krizaka/ui ^3.73.0 -> ^3.74.0",
      "devDependencies @krizaka/config ~0.13.0 -> ~0.13.4",
    ]);
  });
  it("writes the manifest back with its own indentation and final newline", () => {
    const text = `${JSON.stringify(manifest, null, 4)}\n`;
    const next = applyPlan(text, planManifest(manifest, packages, new Set(["@krizaka/own"])));
    assert.match(next, /^ {4}"name"/m);
    assert.ok(next.endsWith("}\n"));
    assert.equal(JSON.parse(next).dependencies["@krizaka/ui"], "^3.74.0");
    assert.equal(JSON.parse(next).peerDependencies["@krizaka/ui"], "^3.0.0");
  });
});

describe("the pull request", () => {
  it("is titled by what moved, and flags a major (no auto-merge)", () => {
    const minor = summarise({}, [[{ name: "@krizaka/ui", from: "^3.73.0", to: "^3.74.0", level: "minor" }], [{ name: "@krizaka/auth", from: "^0.11.0", to: "^0.12.0", level: "minor" }]]);
    assert.deepEqual(minor, { title: "chore(deps): @krizaka/auth 0.12.0, @krizaka/ui 3.74.0", major: false, changed: true, details: "@krizaka/auth ^0.11.0 -> 0.12.0; @krizaka/ui ^3.73.0 -> 3.74.0" });
    assert.equal(summarise({}, [[{ name: "@krizaka/ui", to: "^4.0.0", level: "major" }]]).major, true);
  });
  it("names a family once with its version, and a package of no family as itself (krizaka-internal#8362)", () => {
    const families = { "@krizaka/ui": "krizaka-ui", "@krizaka/tokens": "krizaka-ui", "@krizaka/auth": "krizaka-ts", "@krizaka/org": "krizaka-ts", "@krizaka/ui-builder": "folioviv", "@krizaka/alone": null };
    const plan = Object.entries({ "@krizaka/ui": "6.0.0", "@krizaka/tokens": "6.0.0", "@krizaka/auth": "2.0.1", "@krizaka/org": "2.0.1", "@krizaka/ui-builder": "1.0.0", "@krizaka/alone": "3.0.0" }).map(([name, version]) => ({ name, from: "^0.1.0", to: `^${version}`, level: "major", breaking: true }));
    const { title, details } = summarise({}, [plan], "breaking", families);
    assert.equal(title, "chore(deps): breaking @krizaka/alone 3.0.0, krizaka-ts 2.0.1, krizaka-ui 6.0.0, @krizaka/ui-builder 1.0.0");
    for (const { name, to } of plan) assert.ok(details.includes(`${name} ^0.1.0 -> ${to.slice(1)}`), name);
  });
  it("says nothing changed when nothing is planned", () => {
    assert.equal(summarise({}, [[], []]).changed, false);
  });
});

describe("waiting for npm", () => {
  const sleep = async () => {};
  it("retries until the registry serves every version", async () => {
    let calls = 0;
    const fetchVersion = async () => ++calls > 2;
    assert.deepEqual(await waitForPublished({ "@krizaka/ui": "3.74.0" }, { fetchVersion, sleep }), []);
    assert.equal(calls, 3);
  });
  it("names what is still missing after the last attempt", async () => {
    const fetchVersion = async (name) => name === "@krizaka/ui";
    const missing = await waitForPublished({ "@krizaka/ui": "3.74.0", "@krizaka/auth": "0.12.0" }, { fetchVersion, sleep, attempts: 3 });
    assert.deepEqual(missing, ["@krizaka/auth@0.12.0"]);
  });
});

// main went red on every non-release push of krizaka-ts (2026-11-12): the publisher passes PACKAGES="" when nothing was
// published, and `JSON.parse("")` threw in `consumers`. Nothing published means nobody to tell, not a failure.
describe("consumers with nothing published", () => {
  for (const empty of ["", "  ", "{}"]) {
    it(`prints [] and exits 0 for ${JSON.stringify(empty)}`, () => {
      const out = execFileSync(process.execPath, [new URL("../scripts/krizaka-release.mjs", import.meta.url).pathname, "consumers", empty], {
        encoding: "utf8",
      });
      assert.deepEqual(JSON.parse(out), []);
    });
  }
});

// krizaka-internal#3396: the org wave opens PRs that land.
const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8" });
const repoWith = (files) => {
  const repo = mkdtempSync(join(tmpdir(), "wave-"));
  git(repo, "init", "-q");
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(repo, path, ".."), { recursive: true });
    writeFileSync(join(repo, path), typeof text === "string" ? text : `${JSON.stringify(text, null, 2)}\n`);
  }
  git(repo, "add", ".");
  return repo;
};
/** A npm lockfile where each `{ package: range }` is locked at the version of its range. */
const lockOf = (dependencies) => ({ packages: { "": { dependencies }, ...Object.fromEntries(Object.entries(dependencies).map(([name, range]) => [`node_modules/${name}`, { version: range.replace("^", "") }])) } });
const manifestOf = (repo, path) => JSON.parse(readFileSync(join(repo, path), "utf8"));

describe("the title of the pull request (conventional commits)", () => {
  it("starts with chore(deps): for the wave and for the breaking pull request", () => {
    const plans = [[{ name: "@krizaka/ui", to: "^4.0.0", level: "major", breaking: true }]];
    assert.match(summarise({}, plans, "wave").title, /^chore\(deps\): /);
    assert.match(summarise({}, plans, "breaking").title, /^chore\(deps\): breaking @krizaka\/ui 4\.0\.0$/);
  });
});

describe("a major in its own pull request", () => {
  const packages = { "@krizaka/ui": "4.0.0", "@krizaka/auth": "0.13.0", "@krizaka/icons": "1.0.1", "@krizaka/query": "1.2.0" };
  const files = () => ({
    "package.json": { name: "app", dependencies: { "@krizaka/ui": "^3.73.0", "@krizaka/auth": "^0.12.0", "@krizaka/icons": "^1.0.0", "@krizaka/query": "^1.1.0" } },
  });
  it("keeps patches and minors in the wave and leaves the major and the 0.x minor alone", () => {
    const repo = repoWith(files());
    const { plans } = bumpCheckout(repo, packages, false, "wave");
    assert.equal(summarise(packages, plans, "wave").major, false);
    assert.deepEqual(manifestOf(repo, "package.json").dependencies, { "@krizaka/ui": "^3.73.0", "@krizaka/auth": "^0.12.0", "@krizaka/icons": "^1.0.1", "@krizaka/query": "^1.2.0" });
  });
  it("moves only the major and the 0.x minor in the breaking pull request", () => {
    const repo = repoWith(files());
    const { plans } = bumpCheckout(repo, packages, false, "breaking");
    const summary = summarise(packages, plans, "breaking");
    assert.equal(summary.major, true);
    assert.equal(summary.title, "chore(deps): breaking @krizaka/auth 0.13.0, @krizaka/ui 4.0.0");
    assert.deepEqual(manifestOf(repo, "package.json").dependencies, { "@krizaka/ui": "^4.0.0", "@krizaka/auth": "^0.13.0", "@krizaka/icons": "^1.0.0", "@krizaka/query": "^1.1.0" });
  });
  it("opens no breaking pull request when nothing breaks", () => {
    const repo = repoWith(files());
    const { plans } = bumpCheckout(repo, { "@krizaka/icons": "1.0.1" }, false, "breaking");
    assert.equal(summarise({}, plans, "breaking").changed, false);
  });
});

describe("a repository whose main already has the target versions", () => {
  it("changes nothing and so opens no pull request", () => {
    const repo = repoWith({ "package.json": { name: "app", dependencies: { "@krizaka/ui": "^3.74.0" }, devDependencies: { "@krizaka/config": "0.13.4" } } });
    for (const scope of ["wave", "breaking"]) {
      const { plans, paths } = bumpCheckout(repo, { "@krizaka/ui": "3.74.0", "@krizaka/config": "0.13.4" }, false, scope);
      assert.equal(summarise({}, plans, scope).changed, false);
      assert.deepEqual(paths, []);
    }
    assert.equal(git(repo, "status", "--porcelain", "--untracked-files=no").includes("package.json\n M"), false);
  });
});

describe("every lockfile whose manifest the wave changes is regenerated", () => {
  const dep = { dependencies: { "@krizaka/ui": "^3.73.0" } };
  const repo = () =>
    repoWith({
      "package.json": { name: "root", ...dep },
      "pnpm-lock.yaml": "lockfileVersion: '9.0'\n",
      "site/package.json": { name: "site", ...dep },
      "site/package-lock.json": "{}\n",
      "apps/web/package.json": { name: "web", ...dep },
      "apps/web/pnpm-lock.yaml": "lockfileVersion: '9.0'\n",
      "packages/lib/package.json": { name: "lib", ...dep },
      "docs/package.json": { name: "docs", dependencies: { react: "^19.0.0" } },
    });
  it("finds the nearest lockfile of each changed manifest, with that folder's manager, once", () => {
    const root = repo();
    const { paths } = bumpCheckout(root, { "@krizaka/ui": "3.74.0" }, false, "wave");
    assert.deepEqual(lockfileTargets(root, paths), [
      { dir: ".", manager: "pnpm" },
      { dir: "apps/web", manager: "pnpm" },
      { dir: "site", manager: "npm" },
    ]);
  });
  it("runs the lockfile-only install in every one of them, in its own folder", () => {
    const root = repo();
    const calls = [];
    regenerateLockfiles(root, lockfileTargets(root, ["package.json", "site/package.json"]), (command, args, cwd) => calls.push([command, ...args, cwd]));
    assert.deepEqual(calls, [
      ["pnpm", "install", "--lockfile-only", "--no-frozen-lockfile", "--ignore-scripts", root],
      ["npm", "install", "--package-lock-only", "--ignore-scripts", join(root, "site")],
    ]);
  });
  it("adds no lockfile the repository does not have: pnpm writes an empty one at the root of a workspace with one lockfile per app (sovkora#914)", () => {
    const root = repoWith({
      "package.json": { name: "workspace" },
      "pnpm-workspace.yaml": "packages:\n  - apps/web\nsharedWorkspaceLockfile: false\n",
      "apps/web/package.json": { name: "web", ...dep },
      "apps/web/pnpm-lock.yaml": "old\n",
      ".gitignore": "node_modules/\n",
      "site/package.json": { name: "site", ...dep },
      "site/package-lock.json": "{}\n",
    });
    const pnpm = (command, _args, cwd) => {
      if (command !== "pnpm") return;
      writeFileSync(join(cwd, "pnpm-lock.yaml"), "new\n");
      for (const stray of ["pnpm-lock.yaml", "apps/web/package-lock.json", "notes.txt"]) writeFileSync(join(root, stray), "importers:\n\n  .: {}\n");
    };
    regenerateLockfiles(root, lockfileTargets(root, ["apps/web/package.json", "site/package.json"]), pnpm);
    assert.deepEqual(["pnpm-lock.yaml", "apps/web/package-lock.json", "notes.txt", "site/package-lock.json"].map((path) => existsSync(join(root, path))), [false, false, true, true]);
    assert.equal(readFileSync(join(root, "apps/web/pnpm-lock.yaml"), "utf8"), "new\n");
  });
  it("removes a stray lockfile above the folder it works in, never one in it", () => {
    const root = repoWith({ "site/package.json": { name: "site", ...dep }, "site/pnpm-lock.yaml": "old\n" });
    const site = join(root, "site");
    regenerateLockfiles(site, lockfileTargets(site, ["package.json"]), () => writeFileSync(join(root, "pnpm-lock.yaml"), "stray\n"));
    assert.deepEqual([existsSync(join(root, "pnpm-lock.yaml")), existsSync(join(site, "pnpm-lock.yaml"))], [false, true]);
  });
  it("regenerates nothing when no manifest changed", () => {
    assert.deepEqual(lockfileTargets(repo(), []), []);
  });
});

describe("the repository's own krizaka:postbump runs after the bump (krizaka-internal#3721)", () => {
  const withScript = () =>
    repoWith({
      "package.json": { name: "root", scripts: { "krizaka:postbump": "pnpm run gen" }, dependencies: { "@krizaka/ui": "^3.73.0" } },
      "pnpm-lock.yaml": "lockfileVersion: '9.0'\n",
    });
  it("installs the bumped lockfile then runs the script, in the root", () => {
    const root = withScript();
    const calls = [];
    assert.equal(runPostbump(root, (command, args, cwd) => calls.push([command, ...args, cwd])), true);
    assert.deepEqual(calls, [
      ["pnpm", "install", "--frozen-lockfile", "--ignore-scripts", root],
      ["pnpm", "run", "krizaka:postbump", root],
    ]);
  });
  it("does nothing when the repository declares no krizaka:postbump", () => {
    const root = repoWith({ "package.json": { name: "root", scripts: { test: "x" } }, "pnpm-lock.yaml": "lockfileVersion: '9.0'\n" });
    const calls = [];
    assert.equal(runPostbump(root, (...call) => calls.push(call)), false);
    assert.deepEqual(calls, []);
  });
  it("lets a failing script fail the job", () => {
    const root = withScript();
    assert.throws(() => runPostbump(root, (command, args) => { if (args[0] === "run") throw new Error("gen failed"); }), /gen failed/);
  });
});

// krizaka-internal#7905: one pass moves every late package, whoever published it.
describe("bump --with-latest", () => {
  const served = (latest) => async (name) => {
    if (!(name in latest)) throw new Error(`npm does not answer for ${name}`);
    return latest[name];
  };
  /** Runs the `bump` command on a checkout; returns its dependencies after it and what it wrote to GITHUB_OUTPUT. */
  const bump = async ({ dependencies, packages, flags, ...readers }) => {
    const root = repoWith({ "package.json": { name: "app", dependencies }, "package-lock.json": lockOf(dependencies) });
    const output = join(mkdtempSync(join(tmpdir(), "bump-")), "output");
    writeFileSync(output, "");
    const code = await bumpCommand(packages, flags, { root, output, changedFile: `${output}.json`, fetchVersion: async () => true, readDates: async () => ({}), readFamily: async () => ({ family: null }), ...readers });
    assert.equal(code, 0);
    const lines = readFileSync(output, "utf8").trim().split("\n");
    const outputs = Object.fromEntries(lines.map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]));
    return { after: manifestOf(root, "package.json").dependencies, outputs };
  };

  it("with latest, the wave moves every dependency to the highest of the payload and npm's latest", async () => {
    const { after, outputs } = await bump({
      dependencies: { "@krizaka/ui": "^5.10.0", "@krizaka/query": "^1.1.0" },
      packages: { "@krizaka/query": "1.2.0" },
      flags: ["--with-latest", "--scope=wave"],
      readLatest: served({ "@krizaka/ui": "5.11.1", "@krizaka/query": "1.1.9" }),
    });
    assert.deepEqual(after, { "@krizaka/ui": "^5.11.1", "@krizaka/query": "^1.2.0" });
    assert.equal(outputs.title, "chore(deps): @krizaka/query 1.2.0, @krizaka/ui 5.11.1");
  });

  it("with latest, a major or 0.x minor found on npm goes to the breaking leg only", async () => {
    const input = { dependencies: { "@krizaka/icons": "^0.11.0", "@krizaka/ui": "^5.10.0" }, packages: {}, readLatest: served({ "@krizaka/icons": "0.12.0", "@krizaka/ui": "5.11.1" }) };
    const wave = await bump({ ...input, flags: ["--with-latest", "--scope=wave"] });
    assert.deepEqual(wave.after, { "@krizaka/icons": "^0.11.0", "@krizaka/ui": "^5.11.1" });
    const breaking = await bump({ ...input, flags: ["--with-latest", "--scope=breaking"] });
    assert.deepEqual(breaking.after, { "@krizaka/icons": "^0.12.0", "@krizaka/ui": "^5.10.0" });
    assert.equal(breaking.outputs.major, "true");
  });

  describe("behind on a minor of the major in use and on a new major (krizaka-internal#8421)", () => {
    const listed = { "5.13.0": "2026-12-01", "5.15.0": "2026-12-20", "6.0.0": "2026-12-22" };
    const input = {
      dependencies: { "@krizaka/ui": "^5.13.0", "@krizaka/tokens": "^5.13.0" },
      packages: {},
      readLatest: async () => "6.0.0",
      readDates: async () => listed,
      readFamily: async () => ({ family: "krizaka-ui" }),
    };
    const legs = async (more = {}) => {
      const leg = (scope) => bump({ ...input, ...more, flags: ["--with-latest", `--scope=${scope}`] });
      return { wave: (await leg("wave")).outputs, breaking: (await leg("breaking")).outputs };
    };

    it("both pull requests exist at once: the ordinary one to the last version of the major in use, the breaking one to the new major", async () => {
      const { wave, breaking } = await legs();
      assert.deepEqual([wave.title, wave.major], ["chore(deps): krizaka-ui 5.15.0", "false"]);
      assert.equal(wave.details, "@krizaka/tokens ^5.13.0 -> 5.15.0; @krizaka/ui ^5.13.0 -> 5.15.0");
      assert.deepEqual([breaking.title, breaking.major], ["chore(deps): breaking krizaka-ui 6.0.0", "true"]);
      const github = fakeRepository([openPr(7, "deps/krizaka-breaking", [{ ...bumpCommit, message: "chore(deps): breaking @krizaka/tokens 6.0.0, @krizaka/ui 6.0.0" }])]);
      publish(github, { title: wave.title, details: wave.details });
      assert.deepEqual([github.said("gh pr create").length, github.closed()], [1, []]);
    });
    it("when the major lands, the ordinary pull request of that library closes", async () => {
      const wave = async (dependencies, latest) => (await legs({ dependencies, readLatest: async (name) => latest[name] ?? "6.0.0" })).wave;
      const landed = { "@krizaka/ui": "^6.0.0", "@krizaka/tokens": "^6.0.0" };
      const { changed, complete } = await wave(landed, {});
      assert.deepEqual([changed, complete], ["false", "true"], "the workflow then runs `close`");
      const standing = openPr(4, "deps/krizaka", [{ ...bumpCommit, message: "chore(deps): krizaka-ui 5.15.0\n\n@krizaka/tokens ^5.13.0 -> 5.15.0\n@krizaka/ui ^5.13.0 -> 5.15.0" }]);
      const alone = fakeRepository([standing]);
      close(alone);
      assert.deepEqual(alone.closed(), [4]);
      const other = await wave({ ...landed, "@krizaka/fonts": "^1.0.0" }, { "@krizaka/fonts": "1.0.1" });
      const shared = fakeRepository([standing]);
      publish(shared, { title: other.title, details: other.details, complete: other.complete === "true" });
      assert.equal(shared.pushed().length, 1);
      assert.equal(other.details, "@krizaka/fonts ^1.0.0 -> 1.0.1", "with another library in it, it stays without this one");
    });
    it("neither pull request moves a family when npm does not give the versions of one of its packages", async () => {
      const readDates = async (name) => (name === "@krizaka/tokens" ? null : listed);
      for (const packages of [{}, { "@krizaka/tokens": "6.0.0", "@krizaka/ui": "6.0.0" }]) {
        const { wave, breaking } = await legs({ readDates, packages });
        assert.deepEqual([wave.changed, breaking.changed, wave.complete, breaking.complete], ["false", "false", "false", "false"]);
      }
      const { breaking } = await legs({ readDates, readFamily: async () => ({ family: null }) });
      assert.equal(breaking.details, "@krizaka/ui ^5.13.0 -> 6.0.0", "a package of no family of ours holds itself, and only itself");
    });
    it("a fix published on the older major goes to the ordinary one, also before npm lists it", async () => {
      const { wave, breaking } = await legs({ packages: { "@krizaka/ui": "5.15.1", "@krizaka/tokens": "5.15.1" } });
      assert.deepEqual([wave.title, breaking.title], ["chore(deps): krizaka-ui 5.15.1", "chore(deps): breaking krizaka-ui 6.0.0"]);
    });
    it("asks npm for the list of versions only of a package that a new major awaits", async () => {
      const asked = [];
      const readDates = async (name) => asked.push(name) && listed;
      await legs({ readDates, readLatest: async (name) => (name === "@krizaka/ui" ? "6.0.0" : "5.15.0") });
      assert.deepEqual(asked, ["@krizaka/ui", "@krizaka/ui"], "once in each leg");
    });
  });

  it("without a newer version of the major in use, the breaking leg carries the packages, the wave has nothing left (krizaka-internal#8356)", async () => {
    const input = { dependencies: { "@krizaka/config": "^0.30.0", "@krizaka/org": "^1.14.0" }, packages: {}, readLatest: async () => "2.0.0", readFamily: async () => ({ family: "krizaka-ts" }) };
    const wave = await bump({ ...input, flags: ["--with-latest", "--scope=wave"] });
    assert.deepEqual([wave.outputs.changed, wave.outputs.complete], ["false", "true"], "the workflow then closes the wave's pull request");
    const breaking = await bump({ ...input, flags: ["--with-latest", "--scope=breaking"] });
    assert.equal(breaking.outputs.title, "chore(deps): breaking krizaka-ts 2.0.0");
    assert.equal(breaking.outputs.details, "@krizaka/config ^0.30.0 -> 2.0.0; @krizaka/org ^1.14.0 -> 2.0.0");
  });

  it("with latest, an unreadable latest keeps the payload's version and marks the run incomplete", async () => {
    const input = {
      dependencies: { "@krizaka/ui": "^5.10.0", "@krizaka/query": "^1.1.0", "@krizaka/auth": "^0.15.0" },
      packages: { "@krizaka/query": "1.2.0" },
      flags: ["--with-latest", "--scope=wave"],
    };
    const down = await bump({ ...input, readLatest: served({ "@krizaka/ui": "5.11.1" }) });
    assert.deepEqual(down.after, { "@krizaka/ui": "^5.11.1", "@krizaka/query": "^1.2.0", "@krizaka/auth": "^0.15.0" });
    assert.equal(down.outputs.complete, "false");
    const notServed = await bump({ ...input, readLatest: async (name) => (name === "@krizaka/auth" ? null : "1.0.0") });
    assert.equal(notServed.outputs.complete, "false");
    const whole = await bump({ ...input, readLatest: served({ "@krizaka/ui": "5.11.1", "@krizaka/query": "1.2.0", "@krizaka/auth": "0.15.0" }) });
    assert.equal(whole.outputs.complete, "true");
  });

  describe("a silence of npm holds a whole family (krizaka-internal#8362)", () => {
    const from = { "@krizaka/ui": "krizaka-ui", "@krizaka/tokens": "krizaka-ui", "@krizaka/auth": "krizaka-ts", "@krizaka/alone": null };
    const input = {
      dependencies: { "@krizaka/ui": "^5.13.0", "@krizaka/tokens": "^5.13.0", "@krizaka/auth": "^1.0.0", "@krizaka/alone": "^1.0.0" },
      packages: {},
      flags: ["--with-latest", "--scope=breaking"],
      readFamily: async (name) => ({ family: from[name] }),
    };
    const latest = { "@krizaka/ui": "6.0.0", "@krizaka/auth": "2.0.1", "@krizaka/alone": "2.0.0" };

    it("moves every package of it, under its name", async () => {
      const { after, outputs } = await bump({ ...input, readLatest: served({ ...latest, "@krizaka/tokens": "6.0.0" }) });
      assert.deepEqual(after, { "@krizaka/ui": "^6.0.0", "@krizaka/tokens": "^6.0.0", "@krizaka/auth": "^2.0.1", "@krizaka/alone": "^2.0.0" });
      assert.equal(outputs.title, "chore(deps): breaking @krizaka/alone 2.0.0, @krizaka/auth 2.0.1, krizaka-ui 6.0.0");
    });
    it("moves none of it when npm does not answer for one, the other families go on", async () => {
      const asked = [];
      const readFamily = async (name, version) => asked.push(`${name} ${version}`) && { family: from[name] };
      const { after, outputs } = await bump({ ...input, readLatest: served(latest), readFamily });
      assert.deepEqual(after, { ...input.dependencies, "@krizaka/auth": "^2.0.1", "@krizaka/alone": "^2.0.0" });
      assert.equal(outputs.complete, "false");
      assert.ok(asked.includes("@krizaka/tokens 5.13.0"), "its family is read from the version in use");
    });
    it("moves no family at all when npm does not say either whose package it is", async () => {
      const readFamily = async (name) => (name === "@krizaka/tokens" ? null : { family: from[name] });
      const { after } = await bump({ ...input, readLatest: served(latest), readFamily });
      assert.deepEqual(after, { ...input.dependencies, "@krizaka/alone": "^2.0.0" });
    });
    it("moves it when the release itself gives the version npm did not", async () => {
      const { after } = await bump({ ...input, packages: { "@krizaka/tokens": "6.0.0" }, readLatest: served(latest) });
      assert.deepEqual([after["@krizaka/ui"], after["@krizaka/tokens"]], ["^6.0.0", "^6.0.0"]);
    });
  });

  it("one timeout of npm holds nothing back", async (t) => {
    const silent = new Set();
    t.mock.method(globalThis, "fetch", async (url) => {
      if (!silent.delete(url) && silent.add(url)) throw new DOMException("timed out", "TimeoutError"); // each question once, then the answer
      return new Response(JSON.stringify({ version: "6.0.0", versions: { "6.0.0": {} }, time: { "6.0.0": "2026-12-22" }, repository: { url: "git+https://github.com/krizaka/krizaka-ui.git" } }));
    });
    const dependencies = { "@krizaka/tokens": "^5.13.0", "@krizaka/ui": "^5.13.0" };
    const { after, outputs } = await bump({ dependencies, packages: {}, flags: ["--with-latest", "--scope=breaking"], readFamily: undefined });
    assert.deepEqual([after, outputs.complete], [{ "@krizaka/tokens": "^6.0.0", "@krizaka/ui": "^6.0.0" }, "true"]);
    assert.equal(outputs.title, "chore(deps): breaking krizaka-ui 6.0.0", "the question of the family is asked twice too");
    const standing = openPr(7, "deps/krizaka-breaking", [{ ...bumpCommit, message: "chore(deps): breaking @krizaka/tokens 5.14.0, @krizaka/ui 5.14.0" }]);
    const github = fakeRepository([standing]);
    publish(github, { scope: "breaking", title: outputs.title, details: outputs.details, complete: outputs.complete === "true" });
    assert.equal(github.pushed().length, 1);
  });

  it("without the flag, bump moves only what the payload names", async () => {
    const asked = [];
    const { after, outputs } = await bump({
      dependencies: { "@krizaka/ui": "^5.10.0", "@krizaka/query": "^1.1.0" },
      packages: { "@krizaka/query": "1.2.0" },
      flags: ["--scope=wave"],
      readLatest: async (name) => asked.push(name),
    });
    assert.deepEqual(after, { "@krizaka/ui": "^5.10.0", "@krizaka/query": "^1.2.0" });
    assert.deepEqual(asked, []);
    assert.deepEqual(Object.keys(outputs), ["changed", "major", "title", "details"], "the outputs the older workflow files read, nothing more");
  });

  it("reads npm's latest dist-tag, and nothing when npm answers anything but 200", async () => {
    const urls = [];
    const answer = (status) => async (url) => {
      urls.push(url);
      return { ok: status === 200, status, json: async () => ({ version: "5.12.0" }) };
    };
    assert.equal(await npmLatest("@krizaka/ui", answer(200)), "5.12.0");
    assert.equal(await npmLatest("@krizaka/ui", answer(503)), null);
    assert.equal(urls[0], "https://registry.npmjs.org/@krizaka%2Fui/latest");
  });
});

// krizaka-internal#5050: one standing pull request per leg, rebuilt from main; the older ones are closed.
const OWN = "krizaka/app";
const WAVE_TITLE = "chore(deps): @krizaka/ui 5.12.0";
const BREAKING_TITLE = "chore(deps): breaking @krizaka/icons 0.12.0";
const written = { authored: "2026-12-25T10:00:00Z", committed: "2026-12-25T10:00:00Z", by: "krizaka-agents[bot]", verified: false };
const bumpCommit = { ...written, parents: 1, message: "chore(deps): @krizaka/ui 5.11.0" };
const mergeOfMain = { ...written, parents: 2, message: "Merge branch 'main' into deps/krizaka", by: "web-flow", verified: true };
const teamCommit = { ...written, parents: 1, message: "chore(perf): footer of @krizaka/ui 5.1.0 +222 B recorded" };
const openPr = (number, head, commits = [bumpCommit], more = {}) => ({ number, head, sha: `sha${number}`, url: `https://github.com/${OWN}/pull/${number}`, from: OWN, title: `chore(deps): @krizaka/ui 5.${number}.0`, commits, ...more });

/**
 * A repository on GitHub, faked: its open pull requests, and the branches (`orphans`) that no open pull request uses. The job's commit is the tree
 * `new tree` over the commit `main`; a branch whose head is the same says so with `built`.
 */
function fakeRepository(open, orphans = {}) {
  const calls = [];
  const orphaned = Object.entries(orphans);
  const commits = Object.fromEntries([...open.map((pr) => [pr.sha, pr.commits]), ...orphaned.map(([, b]) => [b.sha, b.commits])]);
  const tips = [...open.filter((pr) => pr.from === OWN).map((pr) => [pr.sha, pr.head]), ...orphaned.map(([head, b]) => [b.sha, head])];
  const run = (command, args) => {
    const line = [command, ...args].join(" ");
    calls.push(line);
    // GitHub answers 100 rows; the next pages come only with --paginate.
    const pages = (rows) => (args.includes("--paginate") ? rows : rows.slice(0, 100));
    if (line.includes("/pulls?state=open")) {
      const rows = pages(open.map(({ commits: _, ...pr }) => pr));
      return [rows.slice(0, 100), rows.slice(100)].filter((page, i) => i === 0 || page.length > 0).map((page) => JSON.stringify(page)).join("\n");
    }
    if (line.startsWith("gh pr view")) return String(open.some(({ url, armed }) => armed && line.includes(url)));
    if (line.startsWith("git rev-parse")) return "new tree\nmain";
    const read = /\/commits\/(\w+) /.exec(line)?.[1];
    if (read) return [...open, ...Object.values(orphans)].find(({ sha }) => sha === read)?.built ?? "old tree\nmain";
    if (line.startsWith("git ls-remote")) return tips.map(([sha, head]) => `${sha}\trefs/heads/${head}`).join("\n");
    const compared = line.split("/compare/main...")[1]?.split(/[? ]/)[0];
    if (compared) return pages(commits[compared]).map((c) => JSON.stringify(c)).join("\n");
    return line.startsWith("gh pr create") ? `https://github.com/${OWN}/pull/99` : "";
  };
  const said = (text) => calls.filter((line) => line.includes(text));
  return {
    run,
    calls,
    said,
    pushed: () => said("git push").filter((line) => !line.includes(" origin :")),
    closed: () => said("state=closed").map((line) => Number(/pulls\/(\d+)/.exec(line)[1])),
    deleted: () => said(" origin :").map((line) => line.split(" origin :")[1]),
  };
}
const publish = (github, more = {}) => {
  const logs = [];
  publishLeg({ repo: "app", scope: "wave", title: WAVE_TITLE, details: "@krizaka/ui ^5.11.0 -> 5.12.0", base: "main", complete: true, run: github.run, log: (line) => logs.push(line), ...more });
  return logs.join("\n");
};
const close = (github, more = {}) => {
  const logs = [];
  closeLeg({ repo: "app", scope: "wave", base: "main", complete: true, run: github.run, log: (line) => logs.push(line), ...more });
  return logs.join("\n");
};

/** The one push of a leg: it replaces the branch only while it still is at the commit that was read. */
const leasedPush = (branch, expected) => `git push --force-with-lease=${branch}:${expected} origin ${branch}`;

/**
 * A real git remote with its main, a `team` clone that commits and the `job` clone of the workflow. `github({ prs, meanwhile })` fakes
 * the API over it: `meanwhile` runs while the job reads the commits of a branch.
 */
function realRemote() {
  const root = mkdtempSync(join(tmpdir(), "standing-"));
  const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid", GIT_CONFIG_GLOBAL: "/dev/null" };
  let clock = 1_800_000_000;
  const at = (dir, ...args) => execFileSync("git", ["-C", join(root, dir), ...args], { encoding: "utf8", env, stdio: "pipe" }).trim();
  const edit = (dir, text) => writeFileSync(join(root, dir, "package.json"), text);
  const teamCommits = (branch, message, from = "HEAD") => {
    at("team", "fetch", "-q", "origin");
    at("team", "switch", "-q", "-C", branch, from);
    edit("team", message);
    at("team", "add", "-A");
    at("team", "commit", "-q", "-m", message);
    at("team", "push", "-q", "origin", branch);
    return at("team", "rev-parse", "HEAD");
  };
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", join(root, "remote.git")], { env });
  for (const dir of ["team", "job"]) execFileSync("git", ["clone", "-q", join(root, "remote.git"), join(root, dir)], { env, stdio: "pipe" });
  at("team", "commit", "-q", "--allow-empty", "-m", "feat: start");
  at("team", "push", "-q", "origin", "HEAD:main");
  at("job", "fetch", "-q", "origin", "main");
  const github = ({ prs, meanwhile = () => {}, text = `bumped over ${prs.map((pr) => pr.sha).join(" ")}` }) => {
    env.GIT_COMMITTER_DATE = `${(clock += 60)} +0000`; // two runs never commit at the same second: the same content is another commit
    at("job", "switch", "-q", "-C", "main", "origin/main");
    edit("job", text);
    const faked = fakeRepository(prs);
    const run = (command, args) => {
      if (args.join(" ").includes("/compare/")) meanwhile();
      const read = /\/commits\/(\w+)$/.exec(args[1])?.[1];
      if (read) return at("remote.git", "log", "-1", "--format=%T%n%P", read);
      return command === "git" ? at("job", ...args) : faked.run(command, args);
    };
    return { run, closed: faked.closed };
  };
  const tipOf = (branch) => at("remote.git", "for-each-ref", "--format=%(objectname)", `refs/heads/${branch}`);
  return { at, teamCommits, github, tipOf };
}

describe("one standing pull request per leg", () => {
  it("each leg has one standing branch, whatever the versions published", () => {
    for (const [scope, branch, titles] of [
      ["wave", "deps/krizaka", [WAVE_TITLE, "chore(deps): @krizaka/query 1.2.0"]],
      ["breaking", "deps/krizaka-breaking", [BREAKING_TITLE, "chore(deps): breaking @krizaka/ui 6.0.0"]],
    ]) {
      for (const title of titles) {
        const github = fakeRepository([]);
        publish(github, { scope, title });
        assert.deepEqual(github.said("git switch"), [`git switch -C ${branch}`]);
        assert.deepEqual(github.pushed(), [leasedPush(branch, "")], "no branch is expected there yet");
        assert.ok(github.said("gh pr create")[0].includes(`--head ${branch} `));
      }
    }
  });

  it("a newer release updates the standing pull request in place", () => {
    const github = fakeRepository([openPr(4, "deps/krizaka", [bumpCommit, mergeOfMain])]);
    publish(github);
    assert.deepEqual(github.pushed(), [leasedPush("deps/krizaka", "sha4")], "a commit that arrived since the read is refused, never overwritten");
    assert.equal(github.said("-X PATCH repos/krizaka/app/pulls/4").length, 1);
    assert.ok(github.said("-X PATCH")[0].includes(`title=${WAVE_TITLE}`));
    assert.deepEqual(github.said("gh pr create"), []);
    assert.deepEqual(github.closed(), []);
    assert.deepEqual(github.said("gh pr merge"), [`gh pr merge https://github.com/${OWN}/pull/4 --auto --squash`]);
  });

  it("a catch-up of many packages keeps its title under GitHub's limit, its commit and its description name every move", () => {
    const moves = Array.from({ length: 20 }, (_, i) => `@krizaka/package-${i} 1.${i}.0`);
    const github = fakeRepository([openPr(4, "deps/krizaka")]);
    publish(github, { title: `chore(deps): ${moves.join(", ")}`, details: moves.map((move) => move.replace(" ", " ^1.0.0 -> ")).join("; ") });
    const [, title, body] = /-f title=(.*) -f body=(.*)$/s.exec(github.said("-X PATCH")[0]);
    assert.ok(title.length <= 256 && title.length > 200, `${title.length} characters`);
    assert.match(title, /^chore\(deps\): @krizaka\/package-0 1\.0\.0, .*, and \d+ more$/);
    assert.equal(title.split(", ").length - 1 + Number(/and (\d+) more/.exec(title)[1]), moves.length);
    for (const move of moves) {
      assert.ok(github.said("git commit")[0].includes(move), move);
      assert.ok(body.includes(move.replace(" ", " ^1.0.0 -> ")), move);
    }
  });

  it("the robot reads back every package its own commit moves, written with families or as before (krizaka-internal#8362)", () => {
    const title = "chore(deps): breaking krizaka-ui 6.0.0, @krizaka/icons 0.12.0";
    const details = "@krizaka/icons ^0.11.0 -> 0.12.0; @krizaka/tokens ^5.13.0 -> 6.0.0; @krizaka/ui ^5.13.0 -> 6.0.0";
    const github = fakeRepository([]);
    publish(github, { scope: "breaking", title, details });
    const [, message, body] = /^git commit -m (.*) -m (.*)$/s.exec(github.said("git commit")[0]);
    const pulls = (text) => bumpPullRequests({ repo: "app", base: "main", run: fakeRepository([openPr(7, "deps/krizaka-breaking", [{ ...bumpCommit, message: text }])]).run })[0];
    const moves = { "@krizaka/icons": "0.12.0", "@krizaka/tokens": "6.0.0", "@krizaka/ui": "6.0.0" };
    assert.deepEqual([pulls(`${message}\n\n${body}`).moves, pulls(`${message}\n\n${body}`).work], [moves, false]);
    const before = pulls("chore(deps): breaking @krizaka/icons 0.12.0, @krizaka/tokens 6.0.0, @krizaka/ui 6.0.0");
    assert.deepEqual([before.moves, before.work], [moves, false]);
    for (const text of [title, `${message}\n${body}`, `${message}\n\n${body}\nand the header`, `feat: krizaka-ui 6.0.0\n\n${body}`]) assert.equal(pulls(text).work, true, text);
  });

  describe("a release that changes nothing in it (krizaka-internal#8472)", () => {
    it("pushes nothing: the same tree on the same parent keeps its commit, its checks and its review", () => {
      const there = { built: "new tree\nmain", title: WAVE_TITLE };
      const github = fakeRepository([openPr(4, "deps/krizaka", [bumpCommit], there)]);
      assert.match(publish(github), /::notice::#4 \(deps\/krizaka\) keeps its commit/);
      assert.deepEqual([github.pushed(), github.said("-X PATCH"), github.said("gh pr create")], [[], [], []]);
      assert.equal(github.said("gh pr merge").length, 1, "a run that stopped before it armed the merge is finished by the next one");
      const stopped = fakeRepository([openPr(4, "deps/krizaka", [bumpCommit], { ...there, title: "chore(deps): @krizaka/ui 5.11.0" })]);
      publish(stopped);
      assert.deepEqual([stopped.pushed(), stopped.said(`title=${WAVE_TITLE}`).length], [[], 1], "so is one that stopped before it changed the title");
    });
    it("on a real remote, the second run leaves the commit of the first, and a move of main rebuilds it", () => {
      const { at, github, tipOf } = realRemote();
      const standing = () => [openPr(4, "deps/krizaka", [bumpCommit], { sha: tipOf("deps/krizaka") })];
      publish(github({ prs: [], text: "bumped" }));
      const first = tipOf("deps/krizaka");
      publish(github({ prs: standing(), text: "bumped" }));
      assert.equal(tipOf("deps/krizaka"), first);
      at("team", "commit", "-q", "--allow-empty", "-m", "feat: main moves");
      at("team", "push", "-q", "origin", "HEAD:main");
      at("job", "fetch", "-q", "origin", "main");
      publish(github({ prs: standing(), text: "bumped" }));
      const rebuilt = tipOf("deps/krizaka");
      assert.notEqual(rebuilt, first, "main moved");
      publish(github({ prs: standing(), text: "bumped higher" }));
      assert.notEqual(tipOf("deps/krizaka"), rebuilt, "a version changed");
    });
    it("a branch left without a pull request is not pushed again either, and gets its pull request", () => {
      const github = fakeRepository([], { "deps/krizaka": { sha: "abc", commits: [bumpCommit], built: "new tree\nmain" } });
      publish(github);
      assert.deepEqual([github.pushed(), github.said("gh pr create").length], [[], 1]);
    });
  });

  it("a pull request in the merge queue is left to land, with a notice; any other refused push is an error", () => {
    const refused = (queued) => {
      const github = fakeRepository([openPr(4, "deps/krizaka")]);
      const run = (command, args) => {
        if (args[0] === "push") throw new Error("protected branch hook declined");
        return args[1] === "graphql" ? String(queued) : github.run(command, args);
      };
      return { ...github, run };
    };
    const landing = refused(true);
    assert.match(publish(landing), /::notice::#4 \(deps\/krizaka\) is in the merge queue/);
    assert.deepEqual(landing.said("-X PATCH"), [], "its title says what lands");
    assert.throws(() => publish(refused(false)), /protected branch hook declined/);
  });

  it("a wave of any other repository arms auto-merge", () => {
    const github = fakeRepository([]);
    publish(github);
    assert.deepEqual(github.said("gh pr merge"), [`gh pr merge https://github.com/${OWN}/pull/99 --auto --squash`]);
    assert.match(github.said("gh pr create")[0], /CI decides/);
  });

  it("a wave of a repository without auto-merge is opened, disarmed and left to a person", () => {
    const opened = fakeRepository([]);
    publish(opened, { byPerson: true });
    assert.deepEqual(opened.said("gh pr merge"), []);
    assert.match(opened.said("gh pr create")[0], /A person merges it/);
    for (const built of ["old tree\nmain", "new tree\nmain"]) {
      const armed = fakeRepository([openPr(4, "deps/krizaka", [bumpCommit], { title: WAVE_TITLE, built, armed: true })]);
      publish(armed, { byPerson: true });
      assert.deepEqual(armed.said("gh pr merge"), [`gh pr merge https://github.com/${OWN}/pull/4 --disable-auto`]);
    }
  });

  it("the breaking leg is labelled, never auto-merged", () => {
    const github = fakeRepository([]);
    publish(github, { scope: "breaking", title: BREAKING_TITLE });
    assert.equal(github.said("--add-label breaking").length, 1);
    assert.deepEqual(github.said("gh pr merge"), []);
  });

  it("the older hash-named pull requests of the same leg are closed as superseded, never the other leg's nor a look-alike title", () => {
    const github = fakeRepository([
      openPr(4, "deps/krizaka"),
      openPr(5, "deps/krizaka-dd9c4f61"),
      openPr(6, "deps/krizaka-82dd3804"),
      openPr(7, "deps/krizaka-breaking"),
      openPr(8, "deps/krizaka-breaking-dd9c4f61"),
      openPr(9, "feat/by-hand", [teamCommit], { title: `${WAVE_TITLE} by hand` }),
    ]);
    publish(github);
    assert.deepEqual(github.closed(), [5, 6]);
    assert.deepEqual(github.deleted(), ["deps/krizaka-dd9c4f61", "deps/krizaka-82dd3804"]);
    assert.equal(github.said("body=Superseded by #4").length, 2);
    const breaking = fakeRepository([openPr(5, "deps/krizaka-dd9c4f61"), openPr(7, "deps/krizaka-breaking"), openPr(8, "deps/krizaka-breaking-dd9c4f61")]);
    publish(breaking, { scope: "breaking", title: BREAKING_TITLE });
    assert.deepEqual(breaking.closed(), [8]);
  });

  it("work a team pushed on a bump branch is never force-pushed away nor deleted", () => {
    const byHand = [
      teamCommit,
      { ...bumpCommit, message: "chore(deps): regenerate the lockfile" },
      { ...bumpCommit, message: `${WAVE_TITLE}\n\nand the new prop of the header` },
      { ...bumpCommit, committed: "2026-12-25T11:00:00Z" },
      { ...mergeOfMain, by: "krizaka-agents[bot]" },
      { ...mergeOfMain, verified: false },
      { ...mergeOfMain, by: null, verified: false },
    ];
    for (const work of byHand) {
      const github = fakeRepository([openPr(4, "deps/krizaka", [bumpCommit, work])]);
      const log = publish(github);
      assert.deepEqual(github.pushed(), [], work.message);
      assert.deepEqual(github.said("-X "), []);
      assert.deepEqual(github.said("gh pr "), []);
      assert.match(log, /^::notice::.*#4.*@krizaka\/ui \^5\.11\.0 -> 5\.12\.0/);
      const caughtUp = fakeRepository([openPr(4, "deps/krizaka", [bumpCommit, work])]);
      close(caughtUp);
      assert.deepEqual(caughtUp.closed(), [4]);
      assert.deepEqual(caughtUp.deleted(), []);
    }
    const older = fakeRepository([openPr(4, "deps/krizaka"), openPr(5, "deps/krizaka-dd9c4f61", [bumpCommit, teamCommit])]);
    publish(older);
    assert.deepEqual([older.closed(), older.deleted()], [[5], []]);
  });

  it("the work of a branch whose pull request was closed is set aside before the branch is used again", () => {
    const tip = { sha: "1a2b3c4d5e6f", commits: [bumpCommit, teamCommit] };
    const github = fakeRepository([], { "deps/krizaka": tip });
    const log = publish(github);
    const kept = github.calls.indexOf("gh api -X POST repos/krizaka/app/git/refs -f ref=refs/heads/deps/krizaka-kept-1a2b3c4d -f sha=1a2b3c4d5e6f");
    const push = github.calls.indexOf(leasedPush("deps/krizaka", tip.sha));
    assert.ok(kept >= 0 && push > kept, github.calls.join("\n"));
    assert.match(log, /::notice::.*deps\/krizaka-kept-1a2b3c4d/);
    const again = fakeRepository([], { "deps/krizaka": tip, "deps/krizaka-kept-1a2b3c4d": tip });
    publish(again);
    assert.deepEqual(again.said("/git/refs -f"), [], "already set aside by a run that failed later");
    assert.equal(again.pushed().length, 1);
  });

  it("on a real remote, the branch is replaced from main, and a commit that arrives after the read is refused, not overwritten", () => {
    const { at, teamCommits, github, tipOf } = realRemote();
    const first = teamCommits("deps/krizaka", "chore(deps): @krizaka/ui 5.11.0");
    const standing = (sha) => [openPr(4, "deps/krizaka", [bumpCommit], { sha })];
    publish(github({ prs: standing(first) }));
    const rebuilt = tipOf("deps/krizaka");
    assert.notEqual(rebuilt, first);
    assert.equal(at("remote.git", "log", "--format=%s", "main..deps/krizaka"), WAVE_TITLE, "one commit over main");
    let byTeam;
    const meanwhile = () => (byTeam = teamCommits("deps/krizaka", "fix: adapt the header", "origin/deps/krizaka"));
    assert.throws(() => publish(github({ prs: standing(rebuilt), meanwhile })), /stale info/);
    assert.equal(tipOf("deps/krizaka"), byTeam);
  });

  for (const [through, act] of [["publish", publish], ["close", close]]) {
    it(`on a real remote, a closed branch is deleted by ${through}, but kept with a notice when a commit arrived after the read`, () => {
      const { teamCommits, github, tipOf } = realRemote();
      const branch = "deps/krizaka-dd9c4f61";
      const older = () => [openPr(5, branch, [bumpCommit], { sha: teamCommits(branch, "chore(deps): @krizaka/ui 5.11.0", "origin/main") })];
      let byTeam;
      const meanwhile = () => (byTeam ??= teamCommits(branch, "fix: adapt the header", `origin/${branch}`));
      const raced = github({ prs: older(), meanwhile });
      assert.match(act(raced), /::notice::deps\/krizaka-dd9c4f61 is kept/);
      assert.deepEqual(raced.closed(), [5]);
      assert.equal(tipOf(branch), byTeam, "the team's commit is still there");
      const { teamCommits: again, github: quiet, tipOf: tipThen } = realRemote();
      const sha = again(branch, "chore(deps): @krizaka/ui 5.11.0", "origin/main");
      assert.doesNotMatch(act(quiet({ prs: [openPr(5, branch, [bumpCommit], { sha })] })), /is kept/);
      assert.equal(tipThen(branch), "", "nothing arrived: deleted");
    });
  }

  it("a deletion that fails for another reason fails the job, a branch already gone does not", () => {
    const refusing = (open) => {
      const github = fakeRepository(open);
      const run = (command, args) => {
        if (args.at(-1).startsWith(":deps/")) throw new Error("remote unreachable");
        return github.run(command, args);
      };
      return { ...github, run };
    };
    assert.throws(() => close(refusing([openPr(5, "deps/krizaka-dd9c4f61")])), /remote unreachable/);
    const gone = refusing([openPr(5, "deps/krizaka-dd9c4f61")]);
    const run = (command, args) => (args[0] === "ls-remote" ? "" : gone.run(command, args));
    assert.doesNotMatch(close({ ...gone, run }), /is kept/);
  });

  it("every page is read: a standing pull request after the first 100, and a commit made by hand after the first 100", () => {
    const others = Array.from({ length: 100 }, (_, i) => openPr(100 + i, `feat/${i}`));
    const far = fakeRepository([...others, openPr(4, "deps/krizaka", [bumpCommit, teamCommit])]);
    assert.match(publish(far), /::notice::#4 /);
    assert.deepEqual(far.pushed(), []);
    const long = fakeRepository([openPr(4, "deps/krizaka", [bumpCommit, ...Array(100).fill(mergeOfMain), teamCommit])]);
    assert.match(publish(long), /::notice::#4 /);
    assert.deepEqual(long.pushed(), []);
  });

  it("the standing pull request is never rebuilt lower than the versions it carries", () => {
    const standing = openPr(4, "deps/krizaka", [{ ...bumpCommit, message: "chore(deps): @krizaka/ui 5.11.1" }]);
    for (const complete of [false, true]) {
      const github = fakeRepository([standing]);
      assert.match(publish(github, { complete, title: "chore(deps): @krizaka/ui 5.11.0", details: "@krizaka/ui ^5.10.0 -> 5.11.0" }), /::notice::#4 .*@krizaka\/ui 5\.11\.1/);
      assert.deepEqual(github.pushed(), []);
      const same = fakeRepository([standing]);
      publish(same, { complete, title: "chore(deps): @krizaka/ui 5.11.1", details: "@krizaka/ui ^5.10.0 -> 5.11.1" });
      assert.equal(same.pushed().length, 1);
    }
  });

  it("a family is never rebuilt lower than the version its body carries", () => {
    const moves = (version) => [`@krizaka/tokens ^5.13.0 -> ${version}`, `@krizaka/ui ^5.13.0 -> ${version}`];
    const standing = openPr(7, "deps/krizaka-breaking", [{ ...bumpCommit, message: `chore(deps): breaking krizaka-ui 6.0.1\n\n${moves("6.0.1").join("\n")}` }]);
    const at = (version) => {
      const github = fakeRepository([standing]);
      return { said: publish(github, { scope: "breaking", title: `chore(deps): breaking krizaka-ui ${version}`, details: moves(version).join("; ") }), pushed: github.pushed().length };
    };
    assert.match(at("6.0.0").said, /::notice::#7 .*would lose @krizaka\/tokens 6\.0\.1, @krizaka\/ui 6\.0\.1/);
    assert.deepEqual([at("6.0.0").pushed, at("6.0.1").pushed], [0, 1]);
  });

  it("a branch left by a closed bump that holds no work is used again", () => {
    const github = fakeRepository([], { "deps/krizaka": { sha: "abc", commits: [bumpCommit] } });
    publish(github);
    assert.deepEqual(github.said("/git/refs"), []);
    assert.deepEqual(github.pushed(), [leasedPush("deps/krizaka", "abc")]);
  });

  it("a pull request of a fork is never taken for the robot's own", () => {
    const github = fakeRepository([openPr(4, "deps/krizaka", [bumpCommit], { from: "stranger/app" }), openPr(5, "deps/krizaka-dd9c4f61", [bumpCommit], { from: null })]);
    publish(github);
    assert.equal(github.said("gh pr create").length, 1);
    assert.deepEqual(github.said("/pulls/4"), []);
    close(github);
    assert.deepEqual(github.closed(), []);
  });

  it("an incomplete read never rebuilds the standing pull request without a move it already carries", () => {
    const standing = openPr(4, "deps/krizaka", [{ ...bumpCommit, message: "chore(deps): @krizaka/query 1.2.0, @krizaka/ui 5.11.0" }, mergeOfMain]);
    const github = fakeRepository([standing]);
    assert.match(publish(github, { complete: false }), /::notice::.*#4.*@krizaka\/query/);
    assert.deepEqual(github.pushed(), []);
    const keepsAll = fakeRepository([openPr(4, "deps/krizaka")]);
    publish(keepsAll, { complete: false });
    assert.equal(keepsAll.pushed().length, 1, "every move it carries is in the new one");
    const readWhole = fakeRepository([standing]);
    publish(readWhole);
    assert.equal(readWhole.pushed().length, 1, "main already has the missing move");
  });

  it("an incomplete read closes no older pull request: the new one may lack its moves", () => {
    const github = fakeRepository([openPr(5, "deps/krizaka-dd9c4f61")]);
    publish(github, { complete: false });
    assert.equal(github.said("gh pr create").length, 1);
    assert.deepEqual(github.closed(), []);
  });

  it("a leg with nothing left closes its pull requests and says why, never on an incomplete read", () => {
    const open = [openPr(4, "deps/krizaka"), openPr(5, "deps/krizaka-dd9c4f61"), openPr(7, "deps/krizaka-breaking"), openPr(9, "feat/x")];
    const github = fakeRepository(open);
    close(github);
    assert.deepEqual(github.closed(), [4, 5]);
    assert.deepEqual(github.deleted(), ["deps/krizaka", "deps/krizaka-dd9c4f61"]);
    assert.match(github.said("Nothing left")[0], /main has these versions, or a newer major/);
    const down = fakeRepository(open);
    close(down, { complete: false });
    assert.deepEqual(down.calls, []);
  });

  it("the commands read their leg from the workflow's environment, and close nothing without « complete »", () => {
    const script = new URL("../scripts/krizaka-release.mjs", import.meta.url).pathname;
    const env = { PATH: process.env.PATH, GITHUB_REPOSITORY: OWN, BASE: "main" };
    const out = execFileSync(process.execPath, [script, "close", "--scope=breaking"], { encoding: "utf8", env });
    assert.match(out, /nothing closed/);
    assert.throws(() => execFileSync(process.execPath, [script, "publish", "--scope=other"], { env, stdio: "pipe" }), /unknown leg other/);
  });
});

describe("the workflow that calls the script", () => {
  const yml = readFileSync(new URL("../.github/workflows/bump-krizaka.yml", import.meta.url), "utf8");
  const code = yml.split("\n").filter((line) => !line.trimStart().startsWith("#")).join("\n");
  /** Runs the script of « Detect pnpm lockfiles » in a checkout with these files; returns its outputs. */
  const detected = (files) => {
    const root = repoWith(files);
    const [, script] = /\n +run: \|\n([\s\S]*)\n +working-directory:/.exec(step("Detect pnpm lockfiles"));
    execFileSync("bash", ["-e", "-c", script], { cwd: root, env: { ...process.env, GITHUB_WORKSPACE: root, GITHUB_OUTPUT: join(root, "outputs") } });
    return existsSync(join(root, "outputs")) ? readFileSync(join(root, "outputs"), "utf8").trim().split("\n") : [];
  };
  it("installs the pnpm the repository names, in its root manifest or, without one there, in the first that does (sovkora)", () => {
    const pnpm = { packageManager: "pnpm@12.10.1" };
    assert.deepEqual(detected({ "package.json": pnpm, "apps/a/package.json": pnpm, "pnpm-lock.yaml": "" }), ["pnpm=true", "manifest=package.json"]);
    assert.deepEqual(detected({ "package.json": {}, "apps/a/package.json": {}, "apps/b/package.json": pnpm, "apps/b/pnpm-lock.yaml": "" }), ["pnpm=true", "manifest=apps/b/package.json"]);
    assert.deepEqual(detected({ "package.json": {}, "package-lock.json": "{}" }), []);
    assert.ok(code.includes("package_json_file: ${{ steps.pm.outputs.manifest }}"));
  });
  const step = (name) => code.split("\n      - ").find((text) => text.startsWith(`name: ${name}\n`)) ?? "";
  it("the workflow runs one bump per leg at a time, with every latest, on a branch that carries no hash", () => {
    assert.ok(step("Bump the ranges").includes('krizaka-release.mjs" bump "$PACKAGES" "--scope=$SCOPE" --with-latest'));
    const closing = step("Close the pull requests main has already caught up with");
    assert.ok(closing.includes("if: steps.bump.outputs.changed != 'true' && steps.bump.outputs.complete == 'true' && !inputs.dry-run\n"));
    assert.ok(closing.includes('krizaka-release.mjs" close "--scope=$SCOPE"'));
    const opening = step("Open or update the standing pull request");
    assert.ok(opening.includes("if: steps.bump.outputs.changed == 'true' && !inputs.dry-run\n"));
    assert.ok(opening.includes('krizaka-release.mjs" publish "--scope=$SCOPE"'));
    for (const text of [opening, closing]) {
      assert.ok(text.includes("COMPLETE: ${{ steps.bump.outputs.complete }}"));
      assert.ok(text.includes("BASE: ${{ github.event.repository.default_branch }}"), "the commits of a branch are read over the default branch");
    }
    const job = code.slice(code.indexOf("\njobs:"), code.indexOf("\n    steps:"));
    assert.match(job, /\n {4}concurrency:\n {6}group: bump-krizaka-\$\{\{ matrix\.scope \}\}.*\n {6}cancel-in-progress: false/);
    assert.ok(job.includes("inputs.dry-run && '-dry-run'"), "a dry run never takes the place of a real run that waits");
    assert.ok(!code.includes("sha256sum"));
  });
});
