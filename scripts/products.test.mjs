import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  check,
  schemaProblems,
  loadRegistry,
  loadSchema,
  readLive,
} from "./products.mjs";

const FSL = "Functional Source License, Version 1.1";
const policy = {
  allowed: ["MIT", "Apache-2.0"],
  forbidden: ["AGPL-3.0*"],
  allowedExceptions: [],
};

/** A small valid world: one commercial app (fair-source), one library (open-source), one private platform repo. */
const registry = () => ({
  products: [
    {
      id: "app",
      name: "App",
      audience: "commercial",
      kind: "app",
      repos: [{ name: "app", code: "fair-source" }],
    },
    {
      id: "lib",
      name: "Lib",
      audience: "internal",
      kind: "library",
      repos: [{ name: "lib", code: "open-source" }],
    },
    {
      id: "plat",
      name: "Plat",
      audience: "internal",
      kind: "platform",
      repos: [{ name: "infra", code: "private" }],
    },
  ],
});
const live = () =>
  new Map([
    [
      "app",
      {
        visibility: "public",
        archived: false,
        spdx: "NOASSERTION",
        licenceText: FSL,
      },
    ],
    [
      "lib",
      {
        visibility: "public",
        archived: false,
        spdx: "MIT",
        licenceText: "MIT",
      },
    ],
    [
      "infra",
      { visibility: "private", archived: false, spdx: null, licenceText: null },
    ],
  ]);
const run = (r = registry(), l = live()) => check(r, l, policy);

test("a true registry has no problem", () => assert.deepEqual(run(), []));

test("rule 1: a non-archived repo in no product is refused", () => {
  const l = live().set("orphan", {
    visibility: "public",
    archived: false,
    spdx: "MIT",
    licenceText: "",
  });
  assert.match(run(registry(), l).join("\n"), /orphan.*in no product/);
});
test("rule 1: an archived repo in no product is accepted", () => {
  const l = live().set("old", {
    visibility: "public",
    archived: true,
    spdx: "MIT",
    licenceText: "",
  });
  assert.deepEqual(run(registry(), l), []);
});
test("rule 1: a repo in two products is refused", () => {
  const r = registry();
  r.products[1].repos.push({ name: "app", code: "fair-source" });
  assert.match(run(r).join("\n"), /app.*in two products/);
});
test("rule 1: a repo the org does not have is refused", () => {
  const r = registry();
  r.products[2].repos.push({ name: "ghost", code: "private" });
  assert.match(run(r).join("\n"), /ghost.*does not have/);
});

test("rule 2: private while GitHub says public is refused", () => {
  const r = registry();
  r.products[2].repos[0].code = "private";
  const l = live().set("infra", {
    visibility: "public",
    archived: false,
    spdx: null,
    licenceText: null,
  });
  assert.match(run(r, l).join("\n"), /infra.*private.*public/);
});
test("rule 2: open-source or fair-source while GitHub says private is refused", () => {
  for (const code of ["open-source", "fair-source"]) {
    const r = registry();
    r.products[2].repos[0].code = code;
    assert.match(run(r).join("\n"), new RegExp(`infra.*${code}.*private`));
  }
});

test("rule 3: fair-source without the FSL text is refused", () => {
  const l = live().set("app", {
    visibility: "public",
    archived: false,
    spdx: "MIT",
    licenceText: "MIT License",
  });
  assert.match(run(registry(), l).join("\n"), /app.*Functional Source License/);
});
test("rule 3: open-source with no allowed licence is refused (none, unknown, forbidden)", () => {
  for (const spdx of ["NOASSERTION", null, "AGPL-3.0-only"]) {
    const l = live().set("lib", {
      visibility: "public",
      archived: false,
      spdx,
      licenceText: "",
    });
    assert.match(
      run(registry(), l).join("\n"),
      /lib.*open-source.*licence/,
      String(spdx),
    );
  }
});

test("rule 4: a commercial product whose repos are all open-source is refused", () => {
  const r = registry();
  r.products[0].repos[0].code = "open-source";
  assert.match(run(r).join("\n"), /app.*commercial.*open-source/);
});
test("rule 4: a commercial product with an open-source and a private repo is accepted", () => {
  const r = registry();
  r.products.push({
    id: "mix",
    name: "Mix",
    audience: "commercial",
    kind: "app",
    repos: [
      { name: "mix-site", code: "open-source" },
      { name: "mix-core", code: "private" },
    ],
  });
  const l = live()
    .set("mix-site", {
      visibility: "public",
      archived: false,
      spdx: "MIT",
      licenceText: "",
    })
    .set("mix-core", {
      visibility: "private",
      archived: false,
      spdx: null,
      licenceText: null,
    });
  assert.deepEqual(run(r, l), []);
});
test("rule 4: a library with a repo that is not open-source is refused", () => {
  const r = registry();
  r.products[1].kind = "library";
  r.products[1].repos.push({ name: "hidden", code: "private" });
  const l = live().set("hidden", {
    visibility: "private",
    archived: false,
    spdx: null,
    licenceText: null,
  });
  assert.match(run(r, l).join("\n"), /lib.*library.*hidden/);
});

test("the schema refuses a value outside its closed sets, and reads them from $defs", () => {
  const schema = loadSchema();
  const r = registry();
  r.products[0].audience = "secret";
  r.products[0].repos[0].code = "closed";
  r.products[1].kind = "widget";
  const text = schemaProblems(r, schema).join("\n");
  assert.match(text, /audience/);
  assert.match(text, /code/);
  assert.match(text, /kind/);
  assert.deepEqual(schemaProblems(registry(), schema), []);
});

test("products.json is valid against its schema and holds 12 products and 21 repositories", () => {
  const file = loadRegistry();
  assert.deepEqual(schemaProblems(file, loadSchema()), []);
  assert.equal(file.products.length, 12);
  assert.equal(file.products.flatMap((p) => p.repos).length, 21);
  assert.ok(
    !/"(visibility|spdx)"/.test(
      readFileSync(new URL("../products.json", import.meta.url), "utf8"),
    ),
  );
});

test("readLive reads each owner's repositories and the licence of the public ones only", async () => {
  const repos = {
    a: [
      { name: "x", private: false },
      { name: "y", private: true },
      { name: "z", private: false, archived: true },
    ],
  };
  const asked = [];
  const live = await readLive(
    ["a"],
    async (o) => repos[o],
    async (o, n) => (asked.push(n), { spdx: "MIT", licenceText: "t" }),
  );
  assert.deepEqual(asked, ["x"]);
  assert.equal(live.get("y").visibility, "private");
  assert.equal(live.get("z").archived, true);
  assert.equal(live.get("x").spdx, "MIT");
});

test("the agents site is a Krizaka site and the social publisher an internal platform tool", () => {
  const { products } = loadRegistry();
  const owner = (repo) => products.find((p) => p.repos.some((r) => r.name === repo));
  assert.equal(owner("krizaka-agents-site").id, "krizaka");
  assert.equal(owner("krizaka-agents-site").kind, "site");
  assert.equal(owner("krizaka-social").id, "platform");
  assert.deepEqual(products.find((p) => p.id === "agents").repos.map((r) => r.name), ["krizaka-agents"]);
});
