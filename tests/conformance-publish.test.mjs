// The data branch `conformance-matrix` is written by three publishers (the matrix, the architecture, the automation catalogue):
// « create it from main when it is missing » is one function, not three copies (krizaka-internal#7945, STD-13).
import test from "node:test";
import assert from "node:assert/strict";
import { BRANCH, ensureBranch, REPO } from "../scripts/conformance-publish.mjs";

/** GitHub as a stub: `answers` maps « METHOD path » to [status, body]; every call is recorded. */
function github(t, answers) {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    const key = `${init.method ?? "GET"} ${url.replace("https://api.github.com", "")}`;
    calls.push({ key, body: init.body ? JSON.parse(init.body) : undefined });
    const [status, body] = answers[key] ?? [500, {}];
    return new Response(JSON.stringify(body), { status });
  });
  return calls;
}

test("ensureBranch: the data branch that exists is left alone (one read, no write)", async (t) => {
  const calls = github(t, { [`GET /repos/${REPO}/branches/${BRANCH}`]: [200, { name: BRANCH }] });
  await ensureBranch();
  assert.deepEqual(calls.map((c) => c.key), [`GET /repos/${REPO}/branches/${BRANCH}`]);
});

test("ensureBranch: a missing data branch is created from the head of main", async (t) => {
  const calls = github(t, {
    [`GET /repos/${REPO}/branches/${BRANCH}`]: [404, {}],
    [`GET /repos/${REPO}/git/ref/heads/main`]: [200, { object: { sha: "a".repeat(40) } }],
    [`POST /repos/${REPO}/git/refs`]: [201, {}],
  });
  await ensureBranch();
  assert.deepEqual(calls.at(-1), { key: `POST /repos/${REPO}/git/refs`, body: { ref: `refs/heads/${BRANCH}`, sha: "a".repeat(40) } });
  assert.equal(calls.length, 3);
});

test("the architecture and the automation catalogue create a missing data branch the same way, then write their files", async (t) => {
  const { publish: publishArchitecture, FILES: ARCHITECTURE } = await import("../tools/architecture/lib/publish.mjs");
  const { publish: publishCatalogue, FILES: CATALOGUE } = await import("../tools/automation-catalogue/lib/publish.mjs");
  const generatedAt = "2026-12-23T12:00:00Z";
  const runs = [
    [() => publishArchitecture({ arch: { generatedAt }, markdown: "# a\n" }), Object.values(ARCHITECTURE)],
    [() => publishCatalogue({ catalogue: { generatedAt }, markdown: "# c\n", history: [] }), Object.values(CATALOGUE)],
  ];
  for (const [publish, files] of runs) {
    const answers = {
      [`GET /repos/${REPO}/branches/${BRANCH}`]: [404, {}],
      [`GET /repos/${REPO}/git/ref/heads/main`]: [200, { object: { sha: "b".repeat(40) } }],
      [`POST /repos/${REPO}/git/refs`]: [201, {}],
    };
    for (const file of files) {
      answers[`GET /repos/${REPO}/contents/${file}?ref=${BRANCH}`] = [404, {}];
      answers[`PUT /repos/${REPO}/contents/${file}`] = [201, {}];
    }
    const calls = github(t, answers);
    await publish();
    assert.deepEqual(calls[2], { key: `POST /repos/${REPO}/git/refs`, body: { ref: `refs/heads/${BRANCH}`, sha: "b".repeat(40) } });
    assert.deepEqual(calls.filter((c) => c.key.startsWith("PUT ")).map((c) => c.key).toSorted(), files.map((file) => `PUT /repos/${REPO}/contents/${file}`).toSorted());
    t.mock.restoreAll();
  }
});
