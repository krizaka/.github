import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

// 2026-11-06: the founder deleted the first three repositories. krizaka-users and krizaka-platform-kit are folders of krizaka-build
// since ADR-021; krizaka-accounts comes back when a shared accounts site is needed. 2026-12-30: he deleted krizaka-coming-soon, whose three
// pages are built from their product repositories (krizaka-internal#7954). He decided on 2026-12-31 to delete krizaka-lab, with
// no copy (krizaka-internal#8363). No live file names them as a repository.
const GONE = ["krizaka-accounts", "krizaka-users", "krizaka-platform-kit", "krizaka-coming-soon", "krizaka-lab"];
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const json = (path) => JSON.parse(read(path));

test("the registry, the CI profiles and the rules target none of them", () => {
  const names = json("repos.json").repositories.map((r) => r.name);
  const profiles = Object.keys(json("docs/standards/ci-profiles.json").repos ?? json("docs/standards/ci-profiles.json"));
  const rules = JSON.stringify(json("docs/standards/rules.json"));
  for (const gone of GONE) {
    assert.ok(!names.includes(gone), `repos.json lists ${gone}`);
    assert.ok(!profiles.includes(gone), `ci-profiles.json lists ${gone}`);
    assert.ok(!rules.includes(`"${gone}"`), `rules.json targets ${gone}`);
  }
});

// A list of three names cannot see the next deleted or renamed repository: krizaka-billing, krizaka-notifications and krizaka-motion
// (then krizaka-lab) stayed in two rule scopes, where they scoped nothing (krizaka-internal#7945, STD-07).
test("every repository a rule scope names is in the registry", () => {
  const names = new Set(json("repos.json").repositories.map((r) => r.name));
  const named = [];
  const walk = (value, at) => {
    if (value === null || typeof value !== "object") return;
    for (const [key, inner] of Object.entries(value)) {
      if (/Repos$/.test(key)) named.push(...inner.map((name) => [name, `${at} ${key}`]));
      else if (key === "exempt") named.push(...Object.keys(inner).map((name) => [name, `${at} exempt`]));
      else walk(inner, at);
    }
  };
  for (const rule of json("docs/standards/rules.json").rules) walk(rule, rule.id);
  assert.ok(named.length > 20, "the scopes are read");
  assert.deepEqual(named.filter(([name]) => !names.has(name)).map(([name, at]) => `${at}: ${name}`), []);
});

// It was typed by hand and shown nowhere: a member page needs a `.github-private` repository (krizaka-internal#8326).
test("the member page is gone and nothing refers to it", () => {
  const page = ["MEMBER", "README"].join("_");
  const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: new URL("..", import.meta.url), encoding: "utf8" }).trim().split("\n");
  const present = files.filter((file) => existsSync(new URL(`../${file}`, import.meta.url)));
  assert.ok(present.includes("profile/README.md"), "the files are listed");
  assert.deepEqual(present.filter((file) => file.includes(page) || readFileSync(new URL(`../${file}`, import.meta.url)).includes(page)), []);
});

test("the org profile lists none of them", () => {
  const { products, packages } = json("profile/products.json");
  for (const repo of [...Object.values(products).map((p) => p.repo), ...Object.keys(packages)]) assert.ok(!GONE.includes(repo), `profile/products.json lists ${repo}`);
});

test("no live file links the deleted repositories", () => {
  for (const file of [
    "SUPPORT.md",
    "CONTRIBUTING.md",
    ".github/ISSUE_TEMPLATE/config.yml",
    ".github/workflows/maven.yml",
    "docs/standards/repositories.md",
    "docs/standards/ci-and-deploy.md",
    "scripts/repository-names.mjs",
  ]) {
    const text = read(file);
    for (const gone of GONE) {
      assert.doesNotMatch(text, new RegExp(`github\\.com/krizaka/${gone}(?![-\\w])`), `${file} links ${gone}`);
      if (file !== "scripts/repository-names.mjs") continue;
      assert.ok(!text.includes(`"${gone}"`), `${file} allows ${gone}`);
    }
  }
  for (const file of ["docs/standards/repositories.md", "docs/standards/ci-and-deploy.md", ".github/workflows/maven.yml"]) {
    for (const gone of GONE) assert.doesNotMatch(read(file), new RegExp(`\`${gone}\`|repositories:.*${gone}(?![-\\w])`), `${file} still lists ${gone}`);
  }
});
