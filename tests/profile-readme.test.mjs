import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { movingSentence } from "../scripts/brand-icons-fanout.mjs";
import { problemsOf, renderRepoBlocks, withSentence } from "../scripts/product-readme.mjs";
import { PROFILE_PAGE, envBadges, renderLibraries, renderPage, typedFact } from "../scripts/profile-readme.mjs";
import { findRepository, parseFamily, statusLabel } from "../scripts/readme-variants.mjs";
import { commandFor, descriptionDrift } from "../scripts/repo-descriptions.mjs";
import { FAMILY, saying } from "./family-fixture.mjs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const data = JSON.parse(read("profile/products.json"));
const reposData = JSON.parse(read("repos.json"));
const rules = JSON.parse(read("docs/standards/rules.json"));
const page = read(PROFILE_PAGE);
const PRODUCTS = FAMILY.filter((m) => m.kind === "product");
const sourcesOf = (family = FAMILY) => ({ data, rules, family, declaration: { marks: Object.fromEntries(family.map((m) => [m.id, { light: "1111111111", dark: "2222222222" }])) } });
const render = (family = FAMILY, text = page) => renderPage(text, sourcesOf(family));
const rowsOf = (text) => [...text.matchAll(/<tr>[\s\S]*?<\/tr>/g)].map((m) => m[0]);
const badgesOf = (text) => [...text.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)].map((m) => decodeURIComponent(m[1]));

test("each product is one row: mark, name, one sentence, status, live dev and prod state, links to its site and repository", () => {
  const rows = rowsOf(render());
  assert.equal(rows.length, PRODUCTS.length + 1, "the products, and the method beside them");
  for (const [i, { id, name, urls }] of PRODUCTS.entries()) {
    const row = rows[i];
    assert.match(row, new RegExp(String.raw`/brand/${id}/mark-dark\.svg\?v=2222222222"[\s\S]*/brand/${id}/mark-light\.svg\?v=1111111111"`));
    assert.match(row, /<td valign="top" width="40">/, "a mark keeps its size on a phone");
    assert.ok(row.includes(`**[${name}](${urls.site})** · [Code](${urls.repo}) · In development<br>Said by the family of ${id}.<br>`), row);
    assert.ok(row.includes(`](https://${data.products[id].dev.host})`) && row.includes("![dev](") && row.includes("![prod]("), id);
  }
  assert.ok(rows.at(-1).includes("**[Krizaka Agents](https://agents.krizaka.com)**<br>Said by the family of agents."), "a method has no repository, status or state to show");
  assert.deepEqual(badgesOf(rows.at(-1)), []);
});

test("the committed page has its blocks, a versioned mark, and fits about one screen", () => {
  assert.doesNotThrow(() => render());
  assert.match(page, /\/brand\/krizaka\/mark-light\.svg\?v=[0-9a-f]{10}"/);
  for (const { name } of FAMILY.filter((m) => m.group !== "krizaka")) assert.ok(page.includes(`**[${name}](`), name);
  assert.ok(page.length < 9000, `${page.length} characters`);
  assert.ok(!page.includes("<details"), "a detail is on the page that owns it");
});

test("versions and health states are badges read live from their source, never written in the page", () => {
  const badges = badgesOf(render());
  assert.ok(badges.length > 0);
  for (const url of badges) assert.doesNotMatch(url, /img\.shields\.io\/badge\/(?!dynamic\/)/, "a static badge states a fact that changes");
  for (const { id, urls } of PRODUCTS) {
    assert.ok(badges.some((url) => url.includes(`dynamic/json?url=https://${data.products[id].dev.host}/api/healthz&query=$['status','version']`)), id);
    assert.ok(badges.some((url) => url.includes(`/website?url=${urls.site}&up_message=not open yet`)), id);
  }
  const libraries = badgesOf(renderLibraries(sourcesOf())).join("\n");
  assert.match(libraries, /img\.shields\.io\/npm\/v\/@krizaka\/ui\?/);
  assert.ok(libraries.includes("maven-metadata/v?metadataUrl=https://repo1.maven.org/maven2/com/krizaka/krizaka-bom/maven-metadata.xml"));
});

test("every product in development says the same of its prod, « not open yet », whether its server runs or not; an opened one shows its health", () => {
  const prodOf = (member) => badgesOf(envBadges(data, member).at(-1))[0];
  for (const product of PRODUCTS) assert.ok(prodOf(product).includes(`url=${product.urls.site}&up_message=not open yet&up_color=lightgrey`), product.id);
  const opened = prodOf({ ...PRODUCTS[0], status: "released" });
  assert.ok(opened.includes(`url=${PRODUCTS[0].urls.site}/api/healthz&up_message=up`));
});

test("the quality gate badge is shown for the repositories SonarCloud follows, and only for them", () => {
  const covered = rules.rules.find((r) => r.id === "sonar-ratchet").applies.onlyRepos;
  const gated = [...render().matchAll(/project_badges\/measure\?project=krizaka_([\w-]+)&metric=alert_status/g)].map((m) => m[1]);
  assert.deepEqual(gated, ["sovkora", "verikora", "folioviv", "krizaka-ui", "krizaka-java", "krizaka-ts"]);
  assert.ok(gated.every((repo) => covered.includes(repo)));
});

test("a sentence is changed in one place, the family: the profile, the repository's README and the GitHub description come from it", () => {
  const said = "It says $& new things.";
  for (const [id, repo] of [["folioviv", "folioviv"], ["ts", "krizaka-ts"]]) {
    const family = saying(id, said);
    assert.equal(render(family).split(said).length, 2, `${id}: once on the profile`);
    const blocks = (table) => renderRepoBlocks(findRepository(reposData, repo), data, { schema: "flowchart LR\n  a --> b", family: table });
    assert.ok(blocks(family).head.includes(`\n> ${said}\n`), repo);
    assert.equal(withSentence(blocks(FAMILY).head, movingSentence(repo, data, family)), blocks(family).head, "the daily fan-out refreshes the README");
    const readme = `${blocks(FAMILY).head}\n\n## Quick start\n\n${blocks().badges}\n\n## Details\n\n${blocks().footer}\n`;
    assert.deepEqual(problemsOf(readme, blocks()), [], "a new sentence turns no repository red");
    const drift = (live) => descriptionDrift(family, { [repo]: live }).filter((d) => d.repo === repo);
    assert.deepEqual([drift("Old."), drift(said)], [[{ repo, live: "Old.", wanted: said }], []]);
  }
  assert.equal(withSentence("# Kridoc\n\n> Typed.\n", said), "# Kridoc\n\n> Typed.\n", "a README without the generated head is left (krizaka-internal#8479)");
  assert.doesNotMatch(read("profile/products.json"), /"(proof|about)"/, "no second copy");
  assert.equal(movingSentence("krizaka-infra", data, FAMILY), null, "another repository says its role");
});

test("the page links no board of the organisation: they are private, a visitor reads 404", () => {
  assert.doesNotMatch(page, /github\.com\/orgs\/krizaka\/projects/);
});

test("a family that cannot be read stops the generators: no sentence is written from memory", () => {
  assert.throws(() => parseFamily(null), /org\.json cannot be read/);
  assert.throws(() => movingSentence("kridoc", data, FAMILY.filter((m) => m.id !== "kridoc")), /kridoc .* no public member/);
});

test("the command that writes a description quotes its text for the shell", () => {
  assert.equal(commandFor("krizaka", { repo: "kridoc", wanted: "Québec's $HOME" }), String.raw`gh api -X PATCH repos/krizaka/kridoc --silent -f description='Québec'\''s $HOME'`);
});

test("a text that states a version, a count or a registry by hand is refused", () => {
  const typed = { "a version": ["Runs on 5.13.0", "The v2 engine"], "a count": ["Built with 16 components", "Three things we do"], "a registry": ["TypeScript blocks on npm", "On Maven Central", "In GitHub Packages"] };
  for (const [fact, texts] of Object.entries(typed)) {
    for (const text of texts) {
      assert.equal(typedFact(text), fact, text);
      assert.throws(() => render(FAMILY, page.replace("## Products", `## Products\n\n${text}`)), new RegExp(String.raw`profile/README\.md states ${fact} by hand`), text);
      if (fact !== "a registry") assert.throws(() => render(saying("kridoc", text)), new RegExp(`sentence of Kridoc states ${fact} by hand`), text);
    }
  }
  for (const text of ["Built around Québec's Law 25.", "One pipeline", "GST and QST to the cent"]) assert.equal(typedFact(text), null, text);
});

test("a product added to the registry has its row with no other edit, and a private one has none", () => {
  const added = { ...PRODUCTS[0], id: "newbird", name: "Newbird", order: 9, urls: { site: "https://www.newbird.test", repo: "https://github.com/krizaka/newbird" }, words: { line: { en: "Newbird: it sings." } } };
  const rows = rowsOf(render([...FAMILY, added]));
  assert.equal(rows.length, rowsOf(render()).length + 1);
  assert.match(rows.at(-1), /brand\/newbird\/mark-light[\s\S]*Newbird[\s\S]*It sings\./);
  assert.ok(!render([...FAMILY, { ...added, visibility: "private" }]).includes("Newbird"));
});

test("the data file: every product is in development, under its commercial name, with no host in the script", () => {
  assert.deepEqual(Object.values(data.products).map((p) => p.name), ["Sovkora", "Verikora", "Folioviv", "Kridoc"]);
  for (const p of Object.values(data.products)) assert.equal(p.status, "development");
  assert.deepEqual(Object.values(data.statuses), ["In development"]);
  assert.ok(!/\b(sovkora|verikora|folioviv|kridoc)\.com/.test(read("scripts/profile-readme.mjs")), "hosts live in the family and in profile/products.json");
});

test("an opened status needs a decision: an unknown status is refused, never shown as Available", () => {
  assert.throws(() => statusLabel(data, { name: "X", status: "released" }), /not in profile\/products\.json/);
});

test("the page claims no licence, no price and no availability", () => {
  for (const text of [render(), page]) assert.doesNotMatch(text, /Available|licen[cs]e|Apache|\bMIT\b|\$\d|maven central/i);
  assert.match(page, /sign-up is closed/i);
});

test("a page without its markers is refused, and a mark is never written with a guessed version", () => {
  assert.throws(() => render(FAMILY, "no markers"), /markers/);
  assert.throws(() => renderPage(page, { ...sourcesOf(), declaration: { marks: { krizaka: { light: "1111111111", dark: "2222222222" } } } }), /sovkora has no declared marks/);
});
