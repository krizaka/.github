// The published family table as the generators read it (`members` of org.json), with sentences no source holds.
const member = (id, name, kind, group, order, { site = `https://www.${id}.com`, repo = id, ...urls } = {}) => ({
  id, name, kind, group, order, status: "development", visibility: "public",
  urls: { site, siteLive: true, repo: repo && `https://github.com/krizaka/${repo}`, ...urls },
  words: { line: { en: `${name}: said by the family of ${id}.`, fr: `${name} : dit par la famille.` } },
});
const library = (id, name, order) => member(id, name, "library", "open-source", order, { site: `https://${id}.krizaka.com`, repo: `krizaka-${id}` });

export const FAMILY = [
  member("krizaka", "Krizaka", "company", "krizaka", 1, { repo: "krizaka-com" }),
  member("sovkora", "Sovkora", "product", "products", 1, { dev: "https://dev.sovkora.com" }),
  member("verikora", "Verikora", "product", "products", 2, { dev: "https://dev.verikora.com" }),
  member("folioviv", "Folioviv", "product", "products", 3, { dev: "https://dev.folioviv.com" }),
  member("kridoc", "Kridoc", "product", "products", 4),
  member("agents", "Krizaka Agents", "method", "products", 5, { site: "https://agents.krizaka.com", repo: null }),
  library("ui", "Krizaka UI", 1),
  library("java", "Krizaka Java", 2),
  library("ts", "Krizaka TypeScript", 3),
  library("rust", "Krizaka Rust", 4),
];

/** The same family with another English line for one member. */
export const saying = (id, line) => FAMILY.map((m) => (m.id === id ? { ...m, words: { line: { ...m.words.line, en: line } } } : m));
