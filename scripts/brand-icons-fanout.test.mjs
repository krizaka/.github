import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { branchFor, fanout, pullRequestOf, purgeUrls, readManifests, reasonOf, staleness, syncOne, syncScriptOf, SYNC_SCRIPTS, unpurged } from "./brand-icons-fanout.mjs";

test("each repository's own sync script is found, the first that exists", () => {
  assert.equal(syncScriptOf((p) => p === "scripts/sync-brand-icons.mjs"), "scripts/sync-brand-icons.mjs");
  assert.equal(syncScriptOf((p) => p === "site/scripts/sync-brand-icons.mjs"), "site/scripts/sync-brand-icons.mjs");
  assert.equal(syncScriptOf((p) => p === "apps/site/scripts/sync-brand-icons.mjs"), "apps/site/scripts/sync-brand-icons.mjs");
  assert.equal(syncScriptOf(() => false), null, "a repository without a brand-icons guard is skipped, not an error");
  assert.ok(SYNC_SCRIPTS.length >= 4);
});

test("one branch per day, so a second dispatch updates the same pull request", () => {
  assert.equal(branchFor(new Date("2026-10-29T23:59:00Z")), "chore/brand-icons-2026-10-29");
});

test("the pull request is the app's, bot-authored, with auto-merge and the model trailer", () => {
  const pr = pullRequestOf("krizaka-com", "chore/brand-icons-2026-10-29");
  assert.match(pr.title, /^chore\(brand\): icons follow the CDN brand manifest$/);
  assert.match(pr.body, /🤖 Generated with \[Claude Code\]\(https:\/\/claude\.com\/claude-code\)\s*$/);
  assert.deepEqual(pr.mergeArgs, ["pr", "merge", "--auto", "-R", "krizaka/krizaka-com", "chore/brand-icons-2026-10-29"]);
  assert.ok(!pr.mergeArgs.includes("--squash"), "a merge queue refuses a strategy");
  assert.deepEqual(pr.squashArgs, [...pr.mergeArgs, "--squash"], "a repository without a queue needs one");
});

test("the workflow listens for the brand event and the registry list, never a hand-kept one", () => {
  const yml = readFileSync(new URL("../.github/workflows/brand-icons-sync.yml", import.meta.url), "utf8");
  assert.match(yml, /repository_dispatch:\s*\n\s*types: \[brand-changed\]/);
  assert.match(yml, /workflow_dispatch:/);
  assert.match(yml, /node scripts\/brand-icons-fanout\.mjs/);
  assert.doesNotMatch(yml, /CONSUMERS/);
});

// The marks change in place on the CDN, one cached copy per encoding: purge, then compare (krizaka-internal#8160).
const CDN = "https://krizaka-assets.b-cdn.net";

test("the purge list: the manifest, and the icons the consumers' sync scripts fetch at stable addresses, nothing else", () => {
  const urls = purgeUrls();
  assert.ok(urls.includes(`${CDN}/brand/manifest.json`));
  for (const brand of ["krizaka", "folioviv", "verikora"]) assert.ok(urls.includes(`${CDN}/brand/${brand}/icon-512.png`), brand);
  assert.ok(urls.includes(`${CDN}/brand/verikora/logo-dark.svg`));
  assert.ok(!urls.includes(`${CDN}/brand/krizaka/logo-dark.svg`), "only verikora reads a logo");
  assert.ok(urls.includes(`${CDN}/brand/folioviv/mark-dark.svg`), "folioviv's mark (krizaka-internal#8076)");
  assert.equal(urls.length, 18);
});

test("a consumer that fetches a file outside the purge list is named", () => {
  assert.deepEqual(unpurged({ brand: "verikora", files: ["favicon.svg", "logo-dark.svg"] }), []);
  assert.deepEqual(unpurged({ brand: "kridoc", files: ["favicon.svg"] }), [`${CDN}/brand/kridoc/favicon.svg`]);
});

const workflow = () => readFileSync(new URL("../.github/workflows/brand-icons-sync.yml", import.meta.url), "utf8");

test("the workflow purges before it compares, whatever started it, and not with dry-run", () => {
  const yml = workflow();
  const purge = yml.indexOf("uses: ./actions/cdn-purge");
  const compare = yml.indexOf("Open one pull request per drifted repository");
  assert.ok(purge > 0 && purge < compare);
  const step = yml.slice(purge, compare);
  assert.match(step, /urls: \$\{\{ steps\.marks\.outputs\.urls \}\}/);
  assert.match(step, /account-key: \$\{\{ secrets\.MEDIA_ACCOUNT_API_KEY \}\}/);
  assert.match(step, /dry-run: \$\{\{ inputs\.dry-run && 'true' \|\| 'false' \}\}/);
  assert.equal(yml.split("MEDIA_ACCOUNT_API_KEY").length, 2, "the key reaches the purge step only, never the step that runs consumer scripts");
});

test("a failed purge ends the run before the comparison", () => {
  const yml = workflow();
  assert.doesNotMatch(yml, /continue-on-error|always\(\)|failure\(\)|cancelled\(\)/, "no step runs after a red one");
  const script = fileURLToPath(new URL("../actions/cdn-purge/cdn-purge.mjs", import.meta.url));
  const run = spawnSync(process.execPath, [script, `${CDN}/brand/manifest.json`], { env: {}, encoding: "utf8" });
  assert.notEqual(run.status, 0, "no key: nothing is purged and the step is red");
});

const copy = (encoding, version) => ({ encoding, version, body: `{"generatedFrom":"${version}"}`, modified: "d" });

test("every encoding is read, and one older manifest is said", async () => {
  const asked = [];
  const fetchImpl = async (url, { headers }) => {
    asked.push(headers["accept-encoding"]);
    return new Response(`{"generatedFrom":"@krizaka/ui@${headers["accept-encoding"] === "br" ? "5.10.0" : "5.12.0"}"}`);
  };
  const said = staleness(await readManifests(fetchImpl));
  assert.deepEqual(asked, ["br", "gzip", "identity"]);
  assert.match(said, /br: @krizaka\/ui@5\.10\.0/);
  assert.match(said, /gzip: @krizaka\/ui@5\.12\.0/);
  assert.equal(staleness([copy("br", "v2"), copy("gzip", "v2")]), null);
  await assert.rejects(readManifests(async () => new Response("", { status: 503 })), /HTTP 503/);
});

function fan({ copies, dry = false, sync = (repo) => `${repo}: in sync` }) {
  const synced = [];
  const lines = [];
  const code = fanout({ repos: ["a", "b"], copies, dry, sync: (repo) => (synced.push(repo), sync(repo)), log: (l) => lines.push(l), fail: (l) => lines.push(l) });
  return { code, synced, log: lines.join("\n") };
}
const STALE = [copy("br", "v1"), copy("gzip", "v2")];

test("a stale manifest ends a real run red before any comparison; --dry-run says so and still reports", () => {
  const real = fan({ copies: STALE });
  assert.deepEqual([real.code, real.synced], [1, []]);
  assert.match(real.log, /br: v1/);
  const dry = fan({ copies: STALE, dry: true });
  assert.deepEqual([dry.code, dry.synced], [1, ["a", "b"]]);
  assert.equal(fan({ copies: [copy("br", "v2")] }).code, 0);
});

test("one repository in error does not stop the others, and the run ends red", () => {
  const r = fan({ copies: [copy("br", "v2")], sync: (repo) => { if (repo === "a") throw new Error("boom"); return "b: in sync"; } });
  assert.deepEqual([r.code, r.synced], [1, ["a", "b"]]);
  assert.match(r.log, /a: ERROR boom/);
});

test("the reason of a failed sync script is its error line, not the line of its source (run 51739613948)", () => {
  const stderr = "file:///tmp/v/scripts/sync-brand-icons.mjs:75\n    throw new Error();\n          ^\n\nError: brand/verikora/favicon.svg: downloaded bytes do not match the manifest\n    at main";
  assert.equal(reasonOf({ stderr }), "Error: brand/verikora/favicon.svg: downloaded bytes do not match the manifest");
  assert.equal(reasonOf(new Error("plain")), "plain");
});

test("a drifted repository is pushed with the token through gh's credential helper (run 51739613948: could not read Username)", () => {
  const work = mkdtempSync(join(tmpdir(), "brand-test-"));
  const calls = [];
  const run = (cmd, args) => {
    calls.push([cmd, ...args].join(" "));
    if (cmd === "gh" && args[0] === "repo") {
      mkdirSync(join(args[3], "scripts"), { recursive: true });
      writeFileSync(join(args[3], "scripts/sync-brand-icons.mjs"), "");
    }
    if (cmd === "node" && args.includes("-e")) return JSON.stringify({ brand: "krizaka", files: ["favicon.svg"] });
    if (args.includes("status")) return " M public/favicon.svg";
    return args[1] === "create" ? "https://github.com/krizaka/r/pull/1" : "";
  };
  assert.equal(syncOne("r", work, false, run), "r: https://github.com/krizaka/r/pull/1");
  assert.ok(calls.some((c) => c.includes("credential.helper=!gh auth git-credential push -q -f origin chore/brand-icons-")), calls.join("\n"));
});

/** syncOne on a drifted repository; `open` is the address of the pull request already open on today's branch, if any. */
function syncDrifted({ open = "", mergeRefused = false } = {}) {
  const work = mkdtempSync(join(tmpdir(), "brand-test-"));
  const calls = [];
  const run = (cmd, args) => {
    calls.push([cmd, ...args].join(" "));
    if (cmd === "gh" && args[0] === "repo") {
      mkdirSync(join(args[3], "scripts"), { recursive: true });
      writeFileSync(join(args[3], "scripts/sync-brand-icons.mjs"), "");
    }
    if (args.includes("-e")) return JSON.stringify({ brand: "krizaka", files: [] });
    if (args.includes("status")) return " M public/favicon.svg";
    if (args[1] === "list") return open;
    if (args[1] === "create") {
      if (open) throw new Error("a pull request for this branch already exists");
      return "https://github.com/krizaka/r/pull/1";
    }
    if (args[1] === "merge" && mergeRefused) throw new Error("Pull request is already queued to merge");
    return "";
  };
  return { said: syncOne("r", work, false, run), calls };
}

test("a second run of the day keeps the open sync pull request: pushed, not created again, its address printed", () => {
  const url = "https://github.com/krizaka/r/pull/7";
  for (const mergeRefused of [false, true]) {
    const { said, calls } = syncDrifted({ open: url, mergeRefused });
    assert.equal(said, `r: ${url}`);
    assert.ok(calls.some((c) => c.includes(" push -q -f origin chore/brand-icons-")));
    assert.ok(!calls.some((c) => c.startsWith("gh pr create")));
    assert.ok(calls.some((c) => c.startsWith("gh pr merge --auto")), "a push can drop it from the queue: auto-merge is asked again");
  }
});

test("a new pull request whose auto-merge is refused is still an error", () => {
  assert.throws(() => syncDrifted({ mergeRefused: true }), /queued/);
});
