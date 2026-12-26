/**
 * Closed set of README variants by repository kind (krizaka-internal#4672).
 *
 * Adding a new repository kind is one edit to KIND_VARIANTS below; adding a
 * new variant is one entry in README_VARIANTS. Both scripts/product-readme.mjs
 * and scripts/conformance-checks.mjs read from here, and what the product and the
 * profile README both show. product-readme.yml checks this file out alone: it
 * imports nothing.
 */

export const FSL_LINE = "FSL-1.1-ALv2: source-available, each release becomes Apache-2.0 two years later";

/** Where the brand marks are served from. */
const MARKS_CDN = "https://krizaka-assets.b-cdn.net/brand";

/** The file of krizaka-ui that declares the ?v= of each mark: read there, never from what a CDN edge answers
 *  (krizaka-internal#4592: an edge served another brand's file, and a failed fetch kept a stale hash). */
export const MARKS_DECLARATION = Object.freeze({ repo: "krizaka-ui", path: "tools/brand-marks.json" });

/** The declaration as data; refuses an unread one, so that no address is written with a guessed version. */
export function parseMarksDeclaration(text) {
  if (!text) throw new Error(`${MARKS_DECLARATION.repo} ${MARKS_DECLARATION.path} cannot be read: the marks' ?v= is never guessed`);
  return JSON.parse(text);
}

/** The ?v= of a brand's two marks. */
export function declaredMarks(declaration, id) {
  const mark = declaration?.marks?.[id];
  if (!mark) throw new Error(`${id} has no declared marks in ${MARKS_DECLARATION.repo} ${MARKS_DECLARATION.path}`);
  if (!mark.light || !mark.dark) throw new Error(`${id}: the declaration needs a light and dark hash`);
  return { light: mark.light, dark: mark.dark };
}

function markUrl(id, theme, version) {
  const query = version ? `?v=${version}` : "";
  return `${MARKS_CDN}/${id}/mark-${theme}.svg${query}`;
}

/** The light and dark mark of a brand. The version is in the address, because GitHub's image proxy keeps its copy of an
 *  address that does not change (krizaka-internal#8219). */
export function markPicture(id, { alt, width, marks = {} }) {
  return [
    "<picture>",
    `  <source media="(prefers-color-scheme: dark)" srcset="${markUrl(id, "dark", marks.dark)}">`,
    `  <img src="${markUrl(id, "light", marks.light)}" alt="${alt}" width="${width}">`,
    "</picture>",
  ].join("\n");
}

const MARK_ADDRESS = /(\/brand\/([a-z-]+)\/mark-(light|dark)\.svg)(?:\?v=[0-9a-f]+)?/g;

/** The same text with the marks' versions left out: a new mark is not a drift of the README that shows it. */
export const withoutMarkVersions = (text) => text.replaceAll(MARK_ADDRESS, "$1");

/** The same text with the declared version in every mark's address, in a generated head or a hand-written one. */
export const withMarkVersions = (text, declaration) =>
  text.replaceAll(MARK_ADDRESS, (_, address, brand, theme) => `${address}?v=${declaredMarks(declaration, brand)[theme]}`);

export const README_VARIANTS = Object.freeze({
  product: Object.freeze({
    id: "product",
    label: "Product",
    schema: "required",
    mark: "product",
    defaultLicence: "fsl",
    familyText: "Part of the Krizaka family of products",
    keepWhenPrivate: false,
  }),
  library: Object.freeze({
    id: "library",
    label: "Library",
    schema: "none",
    mark: "krizaka",
    defaultLicence: "apache",
    familyText: "Part of the Krizaka open stack",
    keepWhenPrivate: false,
  }),
  site: Object.freeze({
    id: "site",
    label: "Site",
    schema: "none",
    mark: "krizaka",
    defaultLicence: "apache",
    familyText: "Part of the Krizaka organisation",
    keepWhenPrivate: false,
  }),
  infra: Object.freeze({
    id: "infra",
    label: "Infrastructure",
    schema: "none",
    mark: "krizaka",
    defaultLicence: "apache",
    familyText: "Part of the Krizaka organisation",
    keepWhenPrivate: true,
  }),
  internal: Object.freeze({
    id: "internal",
    label: "Internal",
    schema: "none",
    mark: "krizaka",
    defaultLicence: "private",
    familyText: null,
    keepWhenPrivate: false,
  }),
  empty: Object.freeze({
    id: "empty",
    label: "Repository",
    schema: "none",
    mark: "krizaka",
    defaultLicence: "private",
    familyText: "Part of the Krizaka organisation",
    keepWhenPrivate: true,
  }),
});

/** Closed mapping from repos.json `kind` to its default variant id. */
export const KIND_VARIANTS = Object.freeze({
  app: "product",
  maven: "library",
  npm: "library",
  rust: "library",
  python: "library",
  site: "site",
  iac: "infra",
  none: "empty",
});

/** Closed set of licences rendered in badges and footers. */
export const LICENCE_SPECS = Object.freeze({
  fsl: Object.freeze({ id: "fsl", badgeLabel: "FSL-1.1-ALv2", badgeSlug: "FSL--1.1--ALv2", colour: "blue", line: FSL_LINE }),
  apache: Object.freeze({ id: "apache", badgeLabel: "Apache-2.0", badgeSlug: "Apache--2.0", colour: "blue", line: "Apache-2.0" }),
  mit: Object.freeze({ id: "mit", badgeLabel: "MIT", badgeSlug: "MIT", colour: "blue", line: "MIT" }),
  private: Object.freeze({
    id: "private",
    badgeLabel: "private",
    badgeSlug: "private",
    colour: "lightgrey",
    line: "Private repository of Technologies Krizaka Inc. — all rights reserved.",
  }),
});

/** Non-archived entries of repos.json, the single source of the repository set. */
export function activeRepositories(reposData) {
  return (reposData?.repositories ?? []).filter((entry) => entry.archived === false);
}

/** Finds a non-archived repository entry in repos.json, or throws. */
export function findRepository(reposData, name) {
  const entry = activeRepositories(reposData).find((r) => r.name === name);
  if (!entry) {
    throw new Error(`Unknown or archived repository "${name}" in repos.json`);
  }
  return entry;
}

/** Resolves the README variant for a repos.json entry; refuses unknown kinds. */
export function resolveVariant(entry, productsData) {
  if (!Object.hasOwn(KIND_VARIANTS, entry.kind)) {
    throw new Error(`Unknown repository kind "${entry.kind}" for "${entry.name}"`);
  }
  if (productsData?.products && Object.hasOwn(productsData.products, entry.name)) {
    return README_VARIANTS.product;
  }
  const byKind = README_VARIANTS[KIND_VARIANTS[entry.kind]];
  return entry.visibility === "private" && !byKind.keepWhenPrivate ? README_VARIANTS.internal : byKind;
}

/** Detects the licence id from licence file text. */
export function licenceIdFromText(text, fallback) {
  if (/Functional Source License|FSL-1\.1-ALv2/i.test(text)) return "fsl";
  if (/MIT License/i.test(text)) return "mit";
  if (/Apache License/i.test(text)) return "apache";
  return fallback;
}

/** Detects CI, security workflow, and licence metadata from repository paths and reader. */
export function detectRepoInfo(hasFile, readText, defaultLicence) {
  const hasCi = hasFile(".github/workflows/ci.yml");
  const hasSecurity = hasFile(".github/workflows/security.yml");
  const licenceFile = ["LICENSE.md", "LICENSE"].find((f) => hasFile(f)) ?? null;
  if (!licenceFile) {
    return { hasCi, hasSecurity, licence: { id: "private", file: null, hasApachePrior: false } };
  }
  const text = readText(licenceFile) ?? "";
  const id = licenceIdFromText(text, defaultLicence);
  return { hasCi, hasSecurity, licence: { id, file: licenceFile, hasApachePrior: hasFile("LICENSE-APACHE") } };
}

/** The words a README shows for a product's status. */
export function statusLabel(data, product) {
  const label = data.statuses[product.status];
  if (!label) throw new Error(`${product.name}: status « ${product.status} » is not in profile/products.json statuses (an opened product is a decision, not a default)`);
  return label;
}

/** The published family table (packages/org of krizaka-ts): the one place of a product's or a library's sentence. */
export const FAMILY_URL = "https://krizaka-assets.b-cdn.net/org/v1/org.json";

/** The members as data; refuses an unread table, so that no sentence is written from memory. */
export function parseFamily(text) {
  const members = text ? JSON.parse(text).members : null;
  if (!members?.length) throw new Error(`${FAMILY_URL} cannot be read: a sentence is never typed here`);
  return members;
}

/** The repository of a member, by its name; null when it has none in the open. */
export const repoOf = (member) => member.urls.repo?.split("/").at(-1) ?? null;

/** A member's line without its own name in front, for a place that already shows the name. */
export function familySentence(member) {
  const line = member.words.line.en;
  const said = line.startsWith(`${member.name}: `) ? line.slice(member.name.length + 2) : line;
  return `${said[0].toUpperCase()}${said.slice(1)}`;
}

/** What stands for a family sentence where the table is not read (`--check` reads no network). */
export const UNREAD_SENTENCE = "(the family's sentence)";

/** The one sentence of a repository: the family's for a product or a library, else its role in the standard (repos.json).
 *  The org profile and a generated README head say this one, and `repo-descriptions.mjs` prints it for the GitHub description (krizaka-internal#8326). */
export function sentenceOf(entry, productsData, family) {
  const inFamily = [productsData?.products, productsData?.packages].some((rows) => rows && Object.hasOwn(rows, entry.name));
  if (!inFamily) return (entry.role ?? "").trim() || `${entry.name} repository`;
  if (!family) return UNREAD_SENTENCE;
  const member = family.find((m) => repoOf(m) === entry.name);
  if (!member) throw new Error(`${entry.name} is in profile/products.json but no public member of ${FAMILY_URL} has this repository`);
  return familySentence(member);
}
