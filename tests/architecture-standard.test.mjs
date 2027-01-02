import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

const STANDARDS = "docs/standards";
const HEADING = "## The layers inside a repository";
const HEADER = "| Layer | May import | May never import |";
const LAYERS = ["domain", "application (services)", "ports", "adapters (persistence, clients, messaging)", "entry (route, controller, page, job)"];
const QUESTIONS = [
  "Where are the layers declared?",
  "One call or two?",
  "What about today's breaches?",
  "What if a place matches no file?",
  "What is refused, exactly?",
];
const EXAMPLES = { TypeScript: "ts", Java: "java", Python: "python", Rust: "toml" };

/** The level of a Markdown heading, 0 for any other line. */
const levelOf = (line) => /^(#+) /.exec(line)?.[1].length ?? 0;

/** The text from a heading to the next one of the same level or above, code blocks read as text; empty without the heading. */
const sectionOf = (text, heading) => {
  const lines = text.split("\n");
  const start = lines.indexOf(heading);
  if (start < 0) return "";
  let fenced = false;
  const end = lines.findIndex((line, index) => {
    if (line.startsWith("```")) fenced = !fenced;
    return !fenced && index > start && levelOf(line) > 0 && levelOf(line) <= levelOf(heading);
  });
  return lines.slice(start, end < 0 ? undefined : end).join("\n");
};

const layers = sectionOf(readFileSync(`${STANDARDS}/architecture.md`, "utf8"), HEADING);

describe("the layers inside a repository", () => {
  it("the layer standard is written once", () => {
    const holders = readdirSync(STANDARDS).filter(
      (name) => name.endsWith(".md") && readFileSync(`${STANDARDS}/${name}`, "utf8").includes(HEADER),
    );
    assert.deepEqual(holders, ["architecture.md"]);
    assert.ok(layers.includes(HEADER), "the table is in the section on layers");
  });

  it("the table has one full row per layer", () => {
    const rows = layers
      .split("\n")
      .filter((line) => line.startsWith("| "))
      .map((line) => line.split("|").slice(1, -1).map((cell) => cell.trim()));
    for (const layer of LAYERS) {
      const found = rows.filter(([name]) => name === layer);
      assert.equal(found.length, 1, `one row for ${layer}`);
      assert.ok(found[0].length === 3 && found[0].every(Boolean), `no empty cell for ${layer}`);
    }
  });

  it("the five questions have their answer", () => {
    for (const question of QUESTIONS) {
      assert.match(layers, new RegExp(`\\*\\*${question.replace("?", "\\?")}\\*\\* \\S`), question);
    }
  });

  it("each language has one example", () => {
    for (const [language, fence] of Object.entries(EXAMPLES)) {
      const example = sectionOf(layers, `### Example: ${language}`);
      assert.equal(example.split(`\`\`\`${fence}\n`).length - 1, 1, `one ${fence} block for ${language}`);
      assert.match(example, /refused/, `${language} shows what is refused`);
    }
  });
});
