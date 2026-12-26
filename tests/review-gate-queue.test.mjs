// The review gate in a merge queue (krizaka-internal#8272): every pull request of the group holds a `review-gate` success of our app on its head,
// or the job is red; a group that cannot be read is red too, and says why.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { githubReader, pullNumberOf, queueProblems } from "../scripts/review-gate-queue.mjs";

const REPO = "krizaka/krizaka-ui";
const sha = (digit) => String(digit).repeat(40);
const GROUP = { head_ref: `refs/heads/gh-readonly-queue/main/pr-7-${sha("a")}`, base_sha: sha("a"), head_sha: sha("e") };
const OUR_BOT = { login: "krizaka-agents[bot]", id: 345578919, type: "Bot" };
const status = (state, { creator = OUR_BOT, context = "review-gate" } = {}) => ({ context, state, creator });

/** GitHub's answers for a group of the pull requests 5, 6 and 7, all passed; `over` replaces some of them by path. */
function answers(over = {}) {
  const commits = ["feat(a): first (#5)", "fix(b): second (#6)\n\nbody (#9)", "Version Packages (#7)"].map((message, i) => ({ sha: sha(i), commit: { message } }));
  const all = { [`compare/${GROUP.base_sha}...${GROUP.head_sha}`]: { total_commits: 3, commits } };
  for (const n of [5, 6, 7]) {
    all[`pulls/${n}`] = { head: { sha: sha(n) } };
    all[`commits/${sha(n)}/statuses?per_page=100`] = [status("success", { context: "other" }), status("success"), status("pending")];
  }
  return { ...all, ...over };
}

const reader = (all) => async (path) => all[path.replace(`repos/${REPO}/`, "")];
const problems = (over, group = GROUP) => queueProblems({ repo: REPO, group, read: reader(answers(over)) });
const STATUSES_OF_6 = `commits/${sha(6)}/statuses?per_page=100`;
const COMPARE = `compare/${GROUP.base_sha}...${GROUP.head_sha}`;

test("a group whose pull requests all hold our success on their head is let through", async () => {
  assert.deepEqual(await problems(), []);
});

const NO_PASS = {
  "no status": [],
  "a pending one": [status("pending")],
  "a refusal": [status("failure")],
  "a pass taken back": [status("pending"), status("success")],
  "another check's success": [status("success", { context: "ci / CI gate" })],
  "a success of the workflow's own token": [status("success", { creator: { login: "github-actions[bot]", id: 41898282, type: "Bot" } })],
  "a success of a person": [status("success", { creator: { ...OUR_BOT, type: "User" } })],
  "a success with no creator": [status("success", { creator: null })],
  "a status of another creator over ours": [status("success", { creator: { id: 1, type: "User" } }), status("success")],
};
for (const [what, statuses] of Object.entries(NO_PASS)) {
  test(`one pull request of the group with ${what} on its head is a red`, async () => {
    assert.deepEqual(await problems({ [STATUSES_OF_6]: statuses }), [`#6 has no \`review-gate\` success on its head ${sha(6).slice(0, 7)}`]);
  });
}

test("a commit that names no pull request is a red, and its text is not printed", async () => {
  const commits = [{ sha: sha(1), commit: { message: "::error::anything\n(#5)" } }, { sha: sha(2), commit: { message: "x (#7)" } }];
  assert.deepEqual(await problems({ [COMPARE]: { total_commits: 2, commits } }), [`commit ${sha(1).slice(0, 7)} of the group names no pull request (\`title (#<n>)\`)`]);
});

test("the pull request of the group's own branch is among its commits, or it is a red", async () => {
  const commits = [{ sha: sha(1), commit: { message: "x (#5)" } }];
  assert.deepEqual(await problems({ [COMPARE]: { total_commits: 1, commits } }), ["#7 gives the group its name and no commit of the group names it"]);
});

const UNREAD = {
  "no comparison": { [COMPARE]: undefined },
  "a comparison with no commit": { [COMPARE]: { total_commits: 0, commits: [] } },
  "a comparison that lists a part of the commits": { [COMPARE]: { total_commits: 4, commits: answers()[COMPARE].commits } },
  "a pull request with no head": { "pulls/6": {} },
  "no list of statuses": { [STATUSES_OF_6]: undefined },
};
for (const [what, over] of Object.entries(UNREAD)) {
  test(`${what}: the group could not be read, never a green`, async () => {
    await assert.rejects(problems(over), /could not be read/);
  });
}

test("an event that is not a merge group is refused", async () => {
  for (const group of [undefined, {}, { ...GROUP, head_ref: "refs/heads/main" }, { ...GROUP, base_sha: "" }]) await assert.rejects(problems({}, group ?? null), /not a merge group/);
});

test("the pull request a squash commit names is the last one of its first line", () => {
  const named = { "feat: x (#12)": 12, "revert (#3) (#12)": 12, "feat: x (#12)\n\nand (#4)": 12, "feat: x": undefined, "x (#12) more": undefined, "x\n(#12)": undefined, "x (#1a)": undefined, "": undefined };
  for (const [message, n] of Object.entries(named)) assert.equal(pullNumberOf(message), n, message);
});

test("a blip of GitHub is read again, a refusal is not", async () => {
  const answered = (codes, waits = []) => {
    const left = [...codes];
    const fetchImpl = async () => {
      const code = left.shift();
      if (code === "down") throw new TypeError("fetch failed");
      return new Response(JSON.stringify({ ok: true }), { status: code });
    };
    return { read: githubReader({ url: "https://api.example", token: "t", fetchImpl, sleep: async (ms) => waits.push(ms) }), waits, left };
  };
  const blip = answered([502, "down", 200]);
  assert.deepEqual(await blip.read("pulls/1"), { ok: true });
  assert.equal(blip.waits.length, 2);
  await assert.rejects(answered([502, 502, 502]).read("pulls/1"), /pulls\/1 could not be read: HTTP 502/);
  const refused = answered([403, 200]);
  await assert.rejects(refused.read("pulls/1"), /pulls\/1 could not be read: HTTP 403/);
  assert.equal(refused.left.length, 1);
});

// ---------- the job itself: the command of actions/review-gate, against a GitHub of the test
const action = readFileSync("actions/review-gate/action.yml", "utf8");

/** The step of the action run on `event`: { code, out }. */
async function job(event, all, actionPath = join(process.cwd(), "actions/review-gate")) {
  const server = createServer((req, res) => {
    const body = req.headers.authorization === "Bearer the-token" ? all[req.url.replace(`/repos/${REPO}/`, "")] : undefined;
    res.writeHead(body === undefined ? 404 : 200, { "content-type": "application/json" }).end(JSON.stringify(body ?? {}));
  });
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
  const path = join(mkdtempSync(join(tmpdir(), "review-gate-")), "event.json");
  writeFileSync(path, JSON.stringify(event));
  const command = action.match(/^ {6}run: (.+)$/m)[1];
  const env = { PATH: process.env.PATH, GITHUB_ACTION_PATH: actionPath, GITHUB_API_URL: `http://127.0.0.1:${server.address().port}`, GITHUB_REPOSITORY: REPO, GITHUB_EVENT_PATH: path, GH_TOKEN: "the-token" };
  const child = spawn("bash", ["-c", command], { env });
  let out = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (part) => (out += part));
  const code = await new Promise((ended) => child.on("close", ended));
  server.close();
  return { code, out };
}

test("the job is green on a group whose heads passed, and names them", async () => {
  const { code, out } = await job({ merge_group: GROUP }, answers());
  assert.equal(code, 0, out);
  assert.match(out, /#5, #6, #7/);
});

test("the job is red when a pull request of the group has no pass, and names it", async () => {
  const { code, out } = await job({ merge_group: GROUP }, answers({ [STATUSES_OF_6]: [] }));
  assert.equal(code, 1, out);
  assert.match(out, /::error title=review-gate::#6 has no/);
});

test("the job is red and says why when the group cannot be read, and on any other event", async () => {
  const unread = await job({ merge_group: GROUP }, {});
  assert.equal(unread.code, 1);
  assert.match(unread.out, /::error title=review-gate::.*compare.* could not be read: HTTP 404/);
  const other = await job({ pull_request: { number: 7 } }, answers());
  assert.equal(other.code, 1);
  assert.match(other.out, /::error title=review-gate::.*not a merge group/);
});

test("what GitHub answered never starts a line of the log, where it would be a command of the runner", async () => {
  const commits = [{ sha: "\n::debug", commit: { message: "no number" } }];
  const { code, out } = await job({ merge_group: GROUP }, answers({ [COMPARE]: { total_commits: 1, commits } }));
  assert.equal(code, 1);
  assert.equal(out.trimEnd().split("\n").length, 1, out);
});

test("the job reads the group from a folder that is a link too: a script that does not start is no green", async () => {
  const link = join(mkdtempSync(join(tmpdir(), "review-gate-")), "actions");
  symlinkSync(process.cwd(), link);
  assert.equal((await job({ merge_group: GROUP }, {}, join(link, "actions/review-gate"))).code, 1);
});

// ---------- the caller a repository copies
test("the documented caller reports under the exact name `review-gate`, on merge_group alone, with read rights", () => {
  const doc = readFileSync("docs/standards/ci-and-deploy.md", "utf8");
  const caller = doc.split("```yaml\n").find((block) => block.includes("actions/review-gate@"))?.split("```")[0] ?? "";
  assert.match(caller, /\non:\n {2}merge_group:\n\n/);
  const job = caller.split("\njobs:\n")[1] ?? "";
  assert.match(job, /^ {2}review-gate:\n/, "the job's key is the name of the check");
  assert.doesNotMatch(job, /^ {4}(name|uses|if|strategy):/m, "another name, a called workflow, a skipped job or a matrix reports under another name, or not at all");
  assert.deepEqual([...job.matchAll(/^ {6}([\w-]+: \w+)/gm)].map((m) => m[1]), ["contents: read", "pull-requests: read", "statuses: read"]);
  assert.match(job, /^ {4}timeout-minutes: \d+$/m);
});
