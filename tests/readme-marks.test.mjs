// The mark changed on the CDN and the READMEs kept the old one: GitHub's image proxy keeps its copy of an address that does not
// change, and the profile pages showed committed copies of the retired mark (krizaka-internal#8219).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { main, problemsOf, renderRepoBlocks, run } from "../scripts/product-readme.mjs";
import { PROFILE_PAGES, profilePages, renderProduct } from "../scripts/profile-readme.mjs";
import { findRepository } from "../scripts/readme-variants.mjs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const data = JSON.parse(read("profile/products.json"));
const reposData = JSON.parse(read("repos.json"));
const SCHEMA = "flowchart LR\n  user --> web";
const DECLARATION = { marks: { krizaka: { light: "1111111111", dark: "2222222222" }, verikora: { light: "3333333333", dark: "4444444444" } } };

const blocksOf = (name, declaration) => renderRepoBlocks(findRepository(reposData, name), data, { schema: SCHEMA, declaration });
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
    const product = { id: "verikora", ...data.products.verikora, dev: { host: "d" }, prod: { host: "p" }, components: [] };
    assert.match(renderProduct(data, product, { marks: DECLARATION.marks.verikora }), /brand\/verikora\/mark-light\.svg\?v=3333333333"/);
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
    assert.equal(await run(["--repo", "verikora"], { ...repo.io, readDeclaration: async () => DECLARATION }), 0, repo.said.err);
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

describe("the profile pages", () => {
  const model = { products: [], stack: [], marks: DECLARATION.marks };

  it("both heads get the declared Krizaka mark, each at its own width", () => {
    const pages = profilePages(data, model, read);
    assert.deepEqual(pages.map((page) => page.file), ["profile/README.md", "profile/MEMBER_README.md"]);
    for (const [i, { file, next }] of pages.entries()) {
      assert.match(next, /brand\/krizaka\/mark-dark\.svg\?v=2222222222"/, file);
      assert.ok(next.includes(`brand/krizaka/mark-light.svg?v=1111111111" alt="Krizaka" width="${PROFILE_PAGES[i].width}"`), file);
    }
    const versionless = (text) => text.replaceAll(/\?v=[0-9a-f]{10}/g, "");
    assert.equal(versionless(pages[1].next), versionless(pages[1].current), "nothing else of the member page moves");
    assert.throws(() => profilePages(data, model, () => "no markers"), /profile\/README\.md has no .* markers/);
  });
  it("as committed, show the CDN mark with a version and no committed file", () => {
    for (const { file } of PROFILE_PAGES) {
      assert.doesNotMatch(read(file), /(?:src|srcset)="assets\//, file);
      for (const theme of ["dark", "light"]) assert.match(read(file), new RegExp(String.raw`/brand/krizaka/mark-${theme}\.svg\?v=[0-9a-f]{10}"`), file);
    }
  });
  it("the workflow regenerates and commits both pages and this repository's README", () => {
    const workflow = read(".github/workflows/profile.yml");
    assert.match(workflow, /^ +node scripts\/profile-readme\.mjs$/m);
    assert.match(workflow, /^ +node scripts\/product-readme\.mjs --repo \.github$/m);
    const pages = /^ *pages=\((.*)\)$/m.exec(workflow)?.[1].split(" ");
    assert.deepEqual(pages, [...PROFILE_PAGES.map((page) => page.file), "README.md"]);
  });
  it("profile/assets holds only the two files other repositories read, and not the retired mark", () => {
    const files = readdirSync(new URL("../profile/assets/", import.meta.url)).sort((a, b) => a.localeCompare(b));
    assert.deepEqual(files, ["krizaka-dark.svg", "krizaka-light.svg"]);
    for (const file of files) assert.doesNotMatch(read(`profile/assets/${file}`), /linearGradient|viewBox="72\.32/, file);
  });
});
