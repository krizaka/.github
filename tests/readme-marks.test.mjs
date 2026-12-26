// The mark changed on the CDN and the READMEs kept the old one: GitHub's image proxy keeps its copy of an address that does not
// change, and the profile page showed committed copies of the retired mark (krizaka-internal#8219).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { main, problemsOf, renderRepoBlocks, run } from "../scripts/product-readme.mjs";
import { PROFILE_PAGE, renderPage } from "../scripts/profile-readme.mjs";
import { findRepository } from "../scripts/readme-variants.mjs";
import { FAMILY } from "./family-fixture.mjs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const data = JSON.parse(read("profile/products.json"));
const reposData = JSON.parse(read("repos.json"));
const rules = JSON.parse(read("docs/standards/rules.json"));
const SCHEMA = "flowchart LR\n  user --> web";
const DECLARATION = { marks: { krizaka: { light: "1111111111", dark: "2222222222" }, verikora: { light: "3333333333", dark: "4444444444" } } };

const blocksOf = (name, declaration) => renderRepoBlocks(findRepository(reposData, name), data, { schema: SCHEMA, declaration, family: FAMILY });
const versioned = blocksOf("verikora", DECLARATION);
const unversioned = blocksOf("verikora");
const readmeOf = (b) => `${b.head}\n\n## Quick start\n\nrun it\n\n${b.badges}\n\n## Details\n\nMore.\n\n${b.footer}\n`;

/** A verikora repository with this README, and what the command line said there. */
function repoWith(readme) {
  const cwd = mkdtempSync(join(tmpdir(), "marks-"));
  mkdirSync(join(cwd, "docs/architecture"), { recursive: true });
  writeFileSync(join(cwd, "docs/architecture/c1.mmd"), SCHEMA);
  writeFileSync(join(cwd, "README.md"), readme);
  const said = { err: "" };
  const io = { cwd, stdout: () => {}, stderr: (text) => (said.err = `${said.err}${text}`) };
  return { io, said, readme: () => readFileSync(join(cwd, "README.md"), "utf8") };
}

const unreachable = async () => {
  throw new Error("no network");
};

describe("the address of a mark", () => {
  it("carries the declared version of its brand in both generators", () => {
    assert.match(versioned.head, /brand\/verikora\/mark-dark\.svg\?v=4444444444"/);
    assert.match(versioned.head, /brand\/verikora\/mark-light\.svg\?v=3333333333"/);
    assert.match(blocksOf("krizaka-ui", DECLARATION).head, /brand\/krizaka\/mark-light\.svg\?v=1111111111"/);
  });
  it("is written by one helper: no generator types the path of a mark", () => {
    for (const script of ["scripts/product-readme.mjs", "scripts/profile-readme.mjs"]) assert.doesNotMatch(read(script), /\/mark-|MARKS_CDN/, script);
  });
});

describe("product-readme --check and the version of a mark", () => {
  it("passes on another version or none, without the network", async () => {
    const older = readmeOf(versioned).replaceAll("?v=3333333333", "?v=9999999999");
    for (const text of [readmeOf(unversioned), readmeOf(versioned), older]) {
      const { io, said } = repoWith(text);
      assert.equal(await run(["--repo", "verikora", "--check"], { ...io, readDeclaration: unreachable }), 0, said.err);
    }
  });
  it("still fails on another host, brand, theme or width", () => {
    const changes = [["krizaka-assets.b-cdn.net", "example.com"], ["verikora/mark-light", "krizaka/mark-light"], ["mark-dark", "mark-light"], ['width="48"', 'width="49"']];
    for (const [from, to] of changes) assert.match(problemsOf(readmeOf(versioned).replace(from, to), unversioned).join("\n"), /head block is stale/, to);
  });
});

describe("the rewrite", () => {
  it("puts the declared version in place of the old address", async () => {
    const repo = repoWith(readmeOf(unversioned));
    assert.equal(await run(["--repo", "verikora"], { ...repo.io, readDeclaration: async () => DECLARATION, readFamily: async () => FAMILY }), 0, repo.said.err);
    assert.equal(repo.readme(), readmeOf(versioned));
  });
  it("fails with the reason and leaves the README when the declaration cannot be read", async () => {
    const before = readmeOf(versioned).replace("# Verikora", "# Old");
    for (const flags of [[], ["--init"]]) {
      const repo = repoWith(before);
      assert.equal(await run(["--repo", "verikora", ...flags], { ...repo.io, readDeclaration: unreachable }), 1);
      assert.match(repo.said.err, /no network/);
      assert.equal(repo.readme(), before);
    }
  });
  it("never writes a head without its version", () => {
    const repo = repoWith(readmeOf(versioned));
    assert.equal(main(["--repo", "verikora"], repo.io), 1);
    assert.match(repo.said.err, /brand-marks\.json/);
    assert.equal(repo.readme(), readmeOf(versioned));
  });
});

describe("the profile page", () => {
  it("gets the declared mark of every brand it shows", () => {
    const marks = Object.fromEntries(FAMILY.map(({ id }) => [id, { light: "1111111111", dark: "2222222222" }]));
    const page = renderPage(read(PROFILE_PAGE), { data, rules, family: FAMILY, declaration: { marks } });
    for (const id of ["krizaka", "sovkora", "verikora", "folioviv", "kridoc", "agents"]) {
      assert.match(page, new RegExp(String.raw`/brand/${id}/mark-dark\.svg\?v=2222222222"`), id);
      assert.match(page, new RegExp(String.raw`/brand/${id}/mark-light\.svg\?v=1111111111"`), id);
    }
  });
  it("as committed, shows the CDN mark with a version and no committed file", () => {
    assert.doesNotMatch(read(PROFILE_PAGE), /(?:src|srcset)="assets\//);
    for (const theme of ["dark", "light"]) assert.match(read(PROFILE_PAGE), new RegExp(String.raw`/brand/krizaka/mark-${theme}\.svg\?v=[0-9a-f]{10}"`));
  });
  it("is regenerated and committed by the workflow, with this repository's README, on a brand change", () => {
    const workflow = read(".github/workflows/profile.yml");
    assert.match(workflow, /types: \[brand-changed\]/);
    assert.match(workflow, /^ +node scripts\/profile-readme\.mjs$/m);
    assert.match(workflow, /^ +node scripts\/product-readme\.mjs --repo \.github$/m);
    assert.deepEqual(/^ *pages=\((.*)\)$/m.exec(workflow)?.[1].split(" "), [PROFILE_PAGE, "README.md"]);
  });
  it("krizaka/.github keeps no copy of a mark", () => assert.equal(existsSync(new URL("../profile/assets", import.meta.url)), false));
});
