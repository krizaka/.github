import assert from "node:assert/strict";
import { symlinkSync, mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { PathOutsideRootError, confinePath, FSL_LINE, SECTIONS, applyBlocks, main, problemsOf, renderBlocks, renderRepoBlocks, renderSchema, scaffoldReadme } from "../scripts/product-readme.mjs";
import { KIND_VARIANTS, README_VARIANTS, activeRepositories, findRepository, resolveVariant } from "../scripts/readme-variants.mjs";
import { KINDS } from "../scripts/gen-repos.mjs";
import { FAMILY } from "./family-fixture.mjs";

const data = JSON.parse(readFileSync(new URL("../profile/products.json", import.meta.url), "utf8"));
const reposData = JSON.parse(readFileSync(new URL("../repos.json", import.meta.url), "utf8"));
const SCHEMA = "flowchart LR\n  user --> web";
const DECLARATION = { marks: { krizaka: { light: "1111111111", dark: "2222222222" }, verikora: { light: "3333333333", dark: "4444444444" } } };
const blocks = renderBlocks(data, "verikora", { schema: SCHEMA, family: FAMILY });
const handWritten = "## Quick start\n\n```bash\nnpm i\nnpm run dev\nopen http://localhost:3000\n```\n\n## Details\n\nMore.\n";
const readmeOf = (b) => `${b.head}\n\n## Quick start\n\n\`\`\`bash\nnpm i\nnpm run dev\nopen http://localhost:3000\n\`\`\`\n\n${b.badges}\n\n## Details\n\nMore.\n\n${b.footer}\n`;

describe("renderBlocks", () => {
  it("renders the head: mark, name, promise, status once, schema", () => {
    assert.match(blocks.head, /krizaka-assets\.b-cdn\.net\/brand\/verikora\/mark-light\.svg/);
    assert.match(blocks.head, /mark-dark\.svg/);
    assert.match(blocks.head, /# Verikora/);
    assert.ok(blocks.head.includes("\n> Said by the family of verikora.\n"));
    assert.equal(blocks.head.split(data.statuses.development).length - 1, 1);
    assert.match(blocks.head, /```mermaid\nflowchart LR/);
  });
  it("uses the product colour, and a default when it has none", () => {
    const own = renderBlocks({ ...data, products: { verikora: { ...data.products.verikora, colour: "a1b2c3" } } }, "verikora", { schema: SCHEMA });
    assert.match(own.head, /a1b2c3/);
    assert.match(blocks.head, /3e76a8/);
  });
  it("renders only CI, licence and security badges", () => {
    const images = blocks.badges.match(/!\[[^\]]*\]\(/g) ?? [];
    assert.equal(images.length, 3);
    assert.match(blocks.badges, /krizaka\/verikora\/actions\/workflows\/ci\.yml/);
    assert.match(blocks.badges, /security\.yml/);
    assert.match(blocks.badges, /[Ll]icen[cs]e/);
  });
  it("renders the FSL line and the family footer", () => {
    assert.equal(FSL_LINE, "FSL-1.1-ALv2: source-available, each release becomes Apache-2.0 two years later");
    assert.ok(blocks.footer.includes(FSL_LINE));
    assert.match(blocks.footer, /github\.com\/krizaka/);
  });
  it("refuses an unknown product", () => assert.throws(() => renderBlocks(data, "nope", { schema: SCHEMA }), /nope/));
  it("refuses an empty schema", () => assert.throws(() => renderBlocks(data, "verikora", { schema: "" }), /schema/));
});

describe("renderSchema", () => {
  it("embeds Mermaid text as a fence and an image path as an image", () => {
    assert.match(renderSchema("docs/architecture/c1.mmd", "a --> b"), /^```mermaid\na --> b\n```$/);
    assert.equal(renderSchema("docs/architecture/c1.svg", undefined), "![Architecture (C1)](docs/architecture/c1.svg)");
  });
});

describe("problemsOf", () => {
  it("is empty for a README built from the template", () => assert.deepEqual(problemsOf(readmeOf(blocks), blocks), []));
  it("reports a stale block", () => {
    const stale = readmeOf(blocks).replace("Said by the family of verikora.", "an old promise");
    assert.match(problemsOf(stale, blocks).join("\n"), /head.*stale/i);
  });
  it("reports a missing block", () => {
    const missing = readmeOf(blocks).replace(blocks.footer, "");
    assert.match(problemsOf(missing, blocks).join("\n"), /footer/);
  });
  it("reports a missing hand-written section", () => {
    const text = readmeOf(blocks).replace("## Quick start", "## Start");
    assert.match(problemsOf(text, blocks).join("\n"), /Quick start/);
  });
  it("reports badges placed before the quick start", () => {
    const text = `${blocks.head}\n\n${blocks.badges}\n\n${handWritten}\n${blocks.footer}\n`;
    assert.match(problemsOf(text, blocks).join("\n"), /after the quick start/);
  });
  it("reports text before the head and after the footer", () => {
    const text = `intro\n${readmeOf(blocks)}\ntrailing\n`;
    assert.match(problemsOf(text, blocks).join("\n"), /head block must be first/);
    assert.match(problemsOf(text, blocks).join("\n"), /footer block must be last/);
  });
  it("names the template sections", () => assert.deepEqual(SECTIONS, ["Quick start", "Details"]));
});

describe("applyBlocks", () => {
  it("rewrites stale blocks and keeps the hand-written text", () => {
    const stale = readmeOf(blocks).replace("Said by the family of verikora.", "old");
    const fixed = applyBlocks(stale, blocks);
    assert.deepEqual(problemsOf(fixed, blocks), []);
    assert.ok(fixed.includes("npm run dev"));
  });
});

describe("applyBlocks, partial", () => {
  it("leaves a README with no markers, and a missing block, untouched", () => {
    assert.equal(applyBlocks("# Hi\n", blocks), "# Hi\n");
    assert.equal(applyBlocks("# Hi\n", { head: blocks.head }), "# Hi\n");
  });
});

describe("the command line", () => {
  const run = (args, cwd) => {
    const out = { stdout: "", stderr: "" };
    const status = main(args, { cwd, declaration: DECLARATION, family: FAMILY, stdout: (x) => (out.stdout += x), stderr: (x) => (out.stderr += x) });
    return { status, ...out };
  };
  const repo = () => {
    const dir = mkdtempSync(join(tmpdir(), "pr-"));
    mkdirSync(join(dir, "docs/architecture"), { recursive: true });
    writeFileSync(join(dir, "docs/architecture/c1.mmd"), SCHEMA);
    writeFileSync(join(dir, "README.md"), readmeOf(blocks));
    return dir;
  };
  it("--check exits 0 on a fresh README", () => assert.equal(run(["--product", "verikora", "--check"], repo()).status, 0));
  it("--check exits 1 on a stale README, and the default run rewrites it", () => {
    const dir = repo();
    writeFileSync(join(dir, "README.md"), readmeOf(blocks).replace("# Verikora", "# Old"));
    const checked = run(["--product", "verikora", "--check"], dir);
    assert.equal(checked.status, 1);
    assert.match(checked.stderr, /stale/);
    assert.equal(run(["--product", "verikora"], dir).status, 0);
    assert.equal(run(["--product", "verikora", "--check"], dir).status, 0);
  });
  it("--check exits 1 when the schema file is empty or missing", () => {
    const dir = repo();
    writeFileSync(join(dir, "docs/architecture/c1.mmd"), "");
    assert.match(run(["--product", "verikora", "--check"], dir).stderr, /empty/);
    assert.match(run(["--product", "verikora", "--check", "--schema", "nope.mmd"], dir).stderr, /missing/);
  });
  it("an image schema is embedded as an image", () => {
    const dir = repo();
    writeFileSync(join(dir, "docs/architecture/c1.svg"), "<svg/>");
    assert.match(run(["--product", "verikora", "--print", "--schema", "docs/architecture/c1.svg"], dir).stdout, /!\[Architecture \(C1\)\]/);
  });
  it("--check exits 1 when the README is missing or has no markers; a rewrite refuses both", () => {
    const dir = repo();
    assert.equal(run(["--product", "verikora", "--check", "--readme", "none.md"], dir).status, 1);
    assert.equal(run(["--product", "verikora", "--readme", "none.md"], dir).status, 1);
    writeFileSync(join(dir, "plain.md"), "# Hi\n");
    assert.match(run(["--product", "verikora", "--readme", "plain.md"], dir).stderr, /missing block/);
    assert.equal(run(["--product", "verikora", "--check", "--readme", "plain.md"], dir).status, 1);
  });
  it("refuses a missing --product and an unknown one", () => {
    assert.equal(run([], repo()).status, 1);
    assert.match(run(["--product", "nope", "--check"], repo()).stderr, /nope/);
  });
  it("--print writes nothing and prints the three blocks", () => {
    const out = run(["--product", "verikora", "--print"], repo());
    assert.equal(out.status, 0);
    assert.match(out.stdout, /product-readme:footer:end/);
  });
});

describe("path options stay inside the repository", () => {
  const root = mkdtempSync(join(tmpdir(), "pr-root-"));
  const outside = mkdtempSync(join(tmpdir(), "pr-out-"));
  const run = (args) => {
    const err = [];
    const code = main(["--product", "verikora", ...args], { cwd: root, stdout: () => {}, stderr: (t) => err.push(t) });
    return { code, err: err.join("") };
  };
  for (const option of ["readme", "schema", "registry"]) {
    it(`refuses --${option} outside the root`, () => {
      const { code, err } = run([`--${option}`, join(outside, "x")]);
      assert.equal(code, 1);
      assert.match(err, new RegExp(`--${option} must stay inside`));
    });
  }
  it("refuses a relative escape and a symlink out", () => {
    assert.throws(() => confinePath("readme", "../etc/passwd", root), PathOutsideRootError);
    symlinkSync(outside, join(root, "link"));
    assert.throws(() => confinePath("readme", "link/README.md", root), PathOutsideRootError);
  });
  it("accepts a missing file under the root", () => {
    assert.ok(confinePath("readme", "README.md", root).endsWith("README.md"));
  });
});

describe("variants and repos.json registry", () => {
  it("declares a closed variant mapping covering every kind in gen-repos.mjs", () => {
    for (const kind of KINDS) {
      assert.ok(Object.hasOwn(KIND_VARIANTS, kind), `missing kind ${kind} in KIND_VARIANTS`);
      assert.ok(Object.hasOwn(README_VARIANTS, KIND_VARIANTS[kind]), `unknown variant for ${kind}`);
    }
  });

  it("reads the non-archived repository set from repos.json only and resolves every entry", () => {
    const active = activeRepositories(reposData);
    assert.ok(active.length > 0);
    for (const entry of active) {
      const variant = resolveVariant(entry, data);
      assert.ok(Object.hasOwn(README_VARIANTS, variant.id), `${entry.name}: ${variant.id}`);
    }
  });

  it("a kind added to KIND_VARIANTS alone is enough: private infra and empty repositories keep their variant, others turn internal", () => {
    const priv = (kind) => ({ name: "x", kind, visibility: "private", role: "x" });
    assert.equal(resolveVariant(priv("iac"), data).id, "infra");
    assert.equal(resolveVariant(priv("none"), data).id, "empty");
    assert.equal(resolveVariant(priv("npm"), data).id, "internal");
    assert.equal(README_VARIANTS.infra.keepWhenPrivate, true);
    assert.equal(README_VARIANTS.library.keepWhenPrivate, false);
  });

  it("refuses an unknown repository kind", () => {
    assert.throws(
      () => resolveVariant({ name: "mystery", kind: "cobol", visibility: "public", role: "x" }, data),
      /Unknown repository kind "cobol"/,
    );
  });

  it("refuses an archived or unknown repository in repos.json", () => {
    assert.throws(() => findRepository(reposData, "does-not-exist"), /repos\.json/);
    assert.throws(
      () => findRepository({ repositories: [{ name: "old", kind: "npm", archived: true }] }, "old"),
      /repos\.json/,
    );
  });

  it("omits the public family link for private repositories", () => {
    const priv = findRepository(reposData, "krizaka-infra");
    const privBlocks = renderRepoBlocks(priv, data, {
      repoInfo: { hasCi: true, hasSecurity: true, licence: { id: "apache", file: "LICENSE", hasApachePrior: false } },
    });
    assert.doesNotMatch(privBlocks.footer, /github\.com\/krizaka/);
    assert.match(privBlocks.head, /# krizaka-infra/);
    assert.doesNotMatch(privBlocks.head, /```mermaid/);
  });

  it("keeps the public family link for public non-product repositories", () => {
    const lib = findRepository(reposData, "krizaka-ui");
    const libBlocks = renderRepoBlocks(lib, data, {
      repoInfo: { hasCi: true, hasSecurity: true, licence: { id: "apache", file: "LICENSE", hasApachePrior: false } },
    });
    assert.match(libBlocks.footer, /github\.com\/krizaka/);
    assert.match(libBlocks.badges, /Apache--2\.0/);
  });

  it("renders Folioviv's FSL + prior Apache-2.0 licence line in one line", () => {
    const folioviv = findRepository(reposData, "folioviv");
    const fBlocks = renderRepoBlocks(folioviv, data, {
      schema: SCHEMA,
      repoInfo: { hasCi: true, hasSecurity: true, licence: { id: "fsl", file: "LICENSE.md", hasApachePrior: true } },
    });
    assert.match(fBlocks.badges, /\]\(LICENSE\.md\)/);
    const footerLines = fBlocks.footer.split("\n").filter((l) => l.includes(FSL_LINE));
    assert.equal(footerLines.length, 1);
    assert.match(footerLines[0], /4318e84 \(2026-10-26\)/);
    assert.match(footerLines[0], /LICENSE-APACHE/);
    assert.match(footerLines[0], /LICENSE\.md/);
  });

  it("detects a hand-drifted README via CLI --repo --check", () => {
    const dir = mkdtempSync(join(tmpdir(), "pr-lib-"));
    writeFileSync(join(dir, "LICENSE"), "Apache License\nVersion 2.0\n");
    mkdirSync(join(dir, ".github/workflows"), { recursive: true });
    writeFileSync(join(dir, ".github/workflows/ci.yml"), "name: CI\n");
    writeFileSync(join(dir, ".github/workflows/security.yml"), "name: Security\n");
    const lib = findRepository(reposData, "krizaka-ui");
    const libBlocks = renderRepoBlocks(lib, data, {
      repoInfo: { hasCi: true, hasSecurity: true, licence: { id: "apache", file: "LICENSE", hasApachePrior: false } },
    });
    const good = readmeOf(libBlocks);
    writeFileSync(join(dir, "README.md"), good);
    let stderr = "";
    assert.equal(main(["--repo", "krizaka-ui", "--check"], { cwd: dir, stdout: () => {}, stderr: (t) => (stderr += t) }), 0, stderr);
    writeFileSync(join(dir, "README.md"), good.replace("**Library**", "**Hand edited**"));
    stderr = "";
    assert.equal(main(["--repo", "krizaka-ui", "--check"], { cwd: dir, stdout: () => {}, stderr: (t) => (stderr += t) }), 1);
    assert.match(stderr, /head block is stale/);
  });
});

describe("scaffoldReadme (--init)", () => {
  const old = "# Old name\n\n[![CI](a)](b)\n![x](y)\n\nWhat it does.\n\n## Quick start\n\nrun it\n\n## Layout\n\nfolders\n";
  const scaffolded = scaffoldReadme(old, blocks, { quickStart: "```bash\nnpm test\n```" });
  it("puts the generated blocks and both sections in the standard order", () => {
    assert.deepEqual(problemsOf(scaffolded, blocks), []);
  });
  it("drops the old title and badges, keeps the prose and sections under Details, demoting a second Quick start", () => {
    assert.doesNotMatch(scaffolded, /# Old name/);
    assert.doesNotMatch(scaffolded, /\[!\[CI\]\(a\)\]/);
    assert.match(scaffolded, /## Details\n\nWhat it does\./);
    assert.match(scaffolded, /### Quick start\n\nrun it/);
    assert.match(scaffolded, /## Layout/);
    assert.match(scaffolded, /## Quick start\n\n```bash\nnpm test/);
  });
  it("drops badge lines further down, the generated badges replace them", () => {
    const out = scaffoldReadme("# T\n\nBody\n\n[![CI](a)](b)\n[![Q](c)](d)\n\n| a | [![npm](x)](y) |\n", blocks);
    assert.doesNotMatch(out, /\[!\[CI\]\(a\)|\[!\[Q\]\(c\)/);
    assert.match(out, /\| a \| \[!\[npm\]/);
  });
  it("drops the old licence section: the footer says it", () => {
    const out = scaffoldReadme("# T\n\nBody\n\n## License\n\nMIT\n\n## After\n\nkept\n", blocks);
    assert.doesNotMatch(out, /## License|MIT/);
    assert.match(out, /## After\n\nkept/);
  });
  it("is stable: scaffolding a scaffolded README changes nothing", () => {
    assert.equal(scaffoldReadme(scaffolded, blocks, { quickStart: "x" }), scaffolded);
  });
  it("falls back to a pointer when there is no quick start", () => {
    assert.match(scaffoldReadme("# T\n\nBody\n", blocks), /## Quick start\n\nSee \[Details\]\(#details\)\./);
  });
  it("--init writes the skeleton from the command line, then --check passes", () => {
    const dir = mkdtempSync(join(tmpdir(), "pr-init-"));
    writeFileSync(join(dir, "README.md"), "# Old\n\nBody\n");
    const lib = findRepository(reposData, "krizaka-ui");
    assert.equal(main(["--repo", "krizaka-ui", "--init"], { cwd: dir, declaration: DECLARATION, family: FAMILY, stdout: () => {}, stderr: () => {} }), 0);
    let stderr = "";
    assert.equal(main(["--repo", "krizaka-ui", "--check"], { cwd: dir, stdout: () => {}, stderr: (t) => (stderr += t) }), 0, stderr);
    assert.ok(lib);
  });
});

describe("blocks are stable under prettier", () => {
  it("leaves a blank line after each start marker, as prettier writes it", () => {
    for (const name of ["head", "badges", "footer"]) assert.match(blocks[name], /^<!-- product-readme:\w+:start [^\n]*-->\n\n/);
  });
});
