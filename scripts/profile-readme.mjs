#!/usr/bin/env node
// Writes the generated blocks of profile/README.md, the page of https://github.com/krizaka (krizaka-internal#8326): the products,
// one row each, and the libraries. Who is shown, its name, sentence, site and repository come from the family table (packages/org of
// krizaka-ts, read as published); profile/products.json holds the little that table does not. What changes by itself (a version, a
// health state, a quality gate) is a badge read from its source when the page is opened: no release and no deployment changes this
// file. profile.yml rewrites it when a sentence, a member or a mark changes.
//
//   node scripts/profile-readme.mjs            # rewrite the page
//   node scripts/profile-readme.mjs --print    # print it, write nothing
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { fetchDeclaration, fetchFamily } from "./product-readme.mjs";
import { declaredMarks, familySentence, markPicture, repoOf, statusLabel } from "./readme-variants.mjs";

export const PROFILE_PAGE = "profile/README.md";
const COMPANY = { id: "krizaka", name: "Krizaka", width: 72 };
/** Of the mark and of its cell: GitHub shrinks an image to a cell without a width, and the mark disappears on a phone. */
const PRODUCT_MARK_WIDTH = 40;
const SHIELDS = "https://img.shields.io";
const BLUE = "3e76a8";
const SONAR = "https://sonarcloud.io";

/** Where the published `com.krizaka` artifacts are read. One place to change when our own repository serves them (krizaka-internal#3345). */
const MAVEN_REGISTRY = "https://repo1.maven.org/maven2/com/krizaka";

/** A live badge of shields.io. It shows its own words when the source does not answer: « inaccessible », « not found ». */
const shield = (path, params) => `${SHIELDS}/${path}?${new URLSearchParams(params).toString().replaceAll("+", "%20")}`;
const badge = (alt, image, url) => `[![${alt}](${image})](${url})`;

/** The dev state and version, and the prod state, read from the health endpoint of each host. A member that is no product has neither. */
export function envBadges(data, member) {
  if (member.kind !== "product") return [];
  const badges = [];
  const devHost = data.products[member.id]?.dev.host;
  const devSite = member.urls.dev ?? (devHost && `https://${devHost}`);
  if (devSite) badges.push(badge("dev", shield("badge/dynamic/json", { url: `${devSite}${data.healthPath}`, query: "$['status','version']", label: "dev", color: BLUE }), devSite));
  // Before a product opens, its site answers and the product is closed, whether its server runs already or not (ADR-022).
  const { site } = member.urls;
  const prod = member.status === "development" ? { url: site, up_message: "not open yet", up_color: "lightgrey" } : { url: `${site}${data.healthPath}`, up_message: "up", up_color: BLUE };
  badges.push(badge("prod", shield("website", { ...prod, label: "prod" }), site));
  return badges;
}

/** The latest published version of a library's package. */
const REGISTRIES = {
  npm: (name) => badge(name, shield(`npm/v/${name}`, { label: name, color: BLUE }), `https://www.npmjs.com/package/${name}`),
  maven: (name) =>
    badge(name, shield("maven-metadata/v", { metadataUrl: `${MAVEN_REGISTRY}/${name}/maven-metadata.xml`, label: name, color: BLUE }), `${MAVEN_REGISTRY}/${name}/`),
  github: (name) => badge(name, shield(`github/v/release/krizaka/${name}`, { label: name, color: BLUE }), `https://github.com/krizaka/${name}/releases`),
};

/** The quality gate of a repository SonarCloud follows (the scope of the rule `sonar-ratchet`); for another one its badge would read « Project not found ». */
function gateBadges(data, rules, repo) {
  if (!rules.rules.find((rule) => rule.id === "sonar-ratchet").applies.onlyRepos.includes(repo)) return [];
  const project = `${data.organization}_${repo}`;
  return [badge("quality gate", `${SONAR}/api/project_badges/measure?project=${project}&metric=alert_status`, `${SONAR}/summary/new_code?id=${project}`)];
}

/** A member's lines: its name, its code when it is open, its status when it is a product, its sentence, its live badges. */
function memberLines(member, { data, rules }) {
  const repo = repoOf(member);
  const code = repo ? [`[Code](${member.urls.repo})`] : [];
  const status = member.kind === "product" ? [statusLabel(data, member)] : [];
  const published = data.packages[repo];
  const version = published ? [REGISTRIES[published.registry](published.name)] : [];
  const badges = [...version, ...envBadges(data, member), ...gateBadges(data, rules, repo)].join(" ");
  return [[`**[${member.name}](${member.urls.site})**`, ...code, ...status].join(" · "), sentenceIn(member), badges].filter(Boolean).join("<br>");
}

/** The members of a group of the family, in its order. */
const membersOf = (family, group) => family.filter((m) => m.group === group && m.visibility === "public").sort((a, b) => a.order - b.order);

export function renderProducts(sources) {
  const rows = membersOf(sources.family, "products").map((member) => {
    const mark = markPicture(member.id, { alt: member.name, width: PRODUCT_MARK_WIDTH, marks: declaredMarks(sources.declaration, member.id) }).replaceAll(/\n */g, "");
    return `<tr><td valign="top" width="${PRODUCT_MARK_WIDTH}">${mark}</td><td>\n\n${memberLines(member, sources)}\n\n</td></tr>`;
  });
  return `<table>\n${rows.join("\n")}\n</table>`;
}

export const renderLibraries = (sources) =>
  membersOf(sources.family, "open-source")
    .map((member) => `- ${memberLines(member, sources)}`)
    .join("\n");

// ------------------------------------------------------------------------------------------------ what is never typed

const NAMES_WITH_A_NUMBER = ["Law 25"];
const MOVING_FACTS = {
  "a version": /\bv?\d+\.\d+|\bv\d+\b/i,
  "a count": /\b(?:\d+|two|three|four|five|six|seven|eight|nine|ten|dozens?|hundreds?)\s+[a-z]/i,
  "a registry": /\b(?:npm|npmjs|maven|pypi|crates\.io|github packages)\b/i,
};

/** What a text states by hand though it changes by itself, among `facts`, or null. */
export function typedFact(text, facts = Object.keys(MOVING_FACTS)) {
  const plain = NAMES_WITH_A_NUMBER.reduce((rest, name) => rest.replaceAll(name, ""), text);
  return facts.find((fact) => MOVING_FACTS[fact].test(plain)) ?? null;
}

function refuseTyped(where, text, facts) {
  const fact = typedFact(text, facts);
  if (fact) throw new Error(`${where} states ${fact} by hand (« ${text.trim()} »): it changes by itself, so it is a badge read live or a link`);
}

/** The family's sentence. Its registry is the family's own to say, and its test holds it true (krizaka-internal#8166). */
function sentenceIn(member) {
  const sentence = familySentence(member);
  refuseTyped(`The family's sentence of ${member.name}`, sentence, ["a version", "a count"]);
  return sentence;
}

// ------------------------------------------------------------------------------------------------ the page

const BLOCKS = ["mark", "products", "libraries"];

/** Where a generated block is, its markers left out. */
function blockSpan(page, name) {
  const start = `<!-- ${name}:start — scripts/profile-readme.mjs writes this block; do not edit -->`;
  const from = page.indexOf(start);
  const to = page.indexOf(`<!-- ${name}:end -->`);
  if (from < 0 || to < from) throw new Error(`${PROFILE_PAGE} has no ${name}:start / ${name}:end markers`);
  return { from: from + start.length, to };
}

function replaceBlock(page, name, body) {
  const { from, to } = blockSpan(page, name);
  return `${page.slice(0, from)}\n\n${body}\n\n${page.slice(to)}`;
}

/** The text a person wrote around the blocks, without its link addresses. */
const handWritten = (page) => BLOCKS.reduce((text, name) => replaceBlock(text, name, ""), page).replaceAll(/\]\([^()]*\)|<[^<>]*>/g, " ");

/** The page as it should be, from the page as it is: its hand-written part is kept, and checked. */
export function renderPage(page, sources) {
  const { declaration } = sources;
  const blocks = {
    mark: markPicture(COMPANY.id, { alt: COMPANY.name, width: COMPANY.width, marks: declaredMarks(declaration, COMPANY.id) }),
    products: renderProducts(sources),
    libraries: renderLibraries(sources),
  };
  for (const line of handWritten(page).split("\n")) refuseTyped(PROFILE_PAGE, line);
  return BLOCKS.reduce((text, name) => replaceBlock(text, name, blocks[name]), page);
}

async function main(argv) {
  const at = (path) => new URL(`../${path}`, import.meta.url);
  const json = (path) => JSON.parse(readFileSync(at(path), "utf8"));
  const sources = { data: json("profile/products.json"), rules: json("docs/standards/rules.json"), declaration: await fetchDeclaration(), family: await fetchFamily() };
  const next = renderPage(readFileSync(at(PROFILE_PAGE), "utf8"), sources);
  if (argv.includes("--print")) return console.log(next);
  writeFileSync(fileURLToPath(at(PROFILE_PAGE)), next);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
