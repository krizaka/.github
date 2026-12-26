// The shared CI (node-ci.yml, maven.yml and the others): structure the pilots rely on, and the gate's verdict run for real.
// No YAML dependency: the workflows are read as text; the gate's script is cut out of the file and run under bash.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { jobsWithoutTimeout } from "../scripts/check-timeouts.mjs";
import { unpinnedUses } from "../scripts/pin-supply-chain.mjs";

const WORKFLOWS = ["node-ci", "expo-ci", "python-ci", "krizaka-ci", "mobile-e2e"];
const read = (name) => readFileSync(new URL(`../.github/workflows/${name}.yml`, import.meta.url), "utf8");

/** The jobs of a workflow, as { id, text } (top-level `jobs:` entries, two-space indented). */
function jobs(src) {
  const body = src.slice(src.indexOf("\njobs:\n") + 6);
  const out = [];
  let current = null;
  for (const line of body.split("\n")) {
    const m = line.match(/^ {2}([a-z][\w-]*):\s*$/);
    if (m) {
      current = { id: m[1], text: "" };
      out.push(current);
    } else if (current) current.text += `${line}\n`;
  }
  return out;
}

for (const name of WORKFLOWS) {
  const src = read(name);

  test(`${name}: least privilege — a read-only token at the top, no write scope anywhere`, () => {
    assert.match(src, /\npermissions:\n {2}contents: read\n/);
    assert.doesNotMatch(src, /:\s*write\b/);
  });

  test(`${name}: every job has a timeout (calls to reusable workflows excepted)`, () => {
    assert.deepEqual(jobsWithoutTimeout(src), []);
  });

  test(`${name}: every action is pinned by a full commit SHA`, () => {
    assert.match(src, /^\s*(?:-\s+)?uses:\s*\S+@/m, "the workflow calls an action");
    assert.deepEqual(unpinnedUses(src), []);
  });

  test(`${name}: the changes gate is the shared one and the gate job always reports`, () => {
    assert.match(src, /uses: krizaka\/\.github\/\.github\/workflows\/changes\.yml@[0-9a-f]{40}/);
    const gate = jobs(src).find((j) => j.id === "gate");
    assert.ok(gate, "a gate job exists");
    assert.match(gate.text, /^ {4}if: \$\{\{ always\(\) \}\}$/m);
    const needs = gate.text.match(/^ {4}needs: \[(.*)\]$/m)[1].split(",").map((s) => s.trim());
    // The optional `ios` job of mobile-e2e is not in the gate until it has been green on main for a while (krizaka-internal#7403).
    const ids = jobs(src).map((j) => j.id).filter((id) => id !== "gate" && id !== "ios");
    assert.deepEqual(needs.sort(), ids.sort(), "the gate waits for every other job");
  });

  test(`${name}: the heavy jobs run unless the gate answered exactly 'false' (fail-open)`, () => {
    for (const job of jobs(src).filter((j) => ["verify", "container"].includes(j.id))) {
      assert.match(job.text, /!cancelled\(\) && \(?needs\.changes\.outputs\.code != 'false'/, `${name}/${job.id}`);
    }
  });
}

/** The gate step's script of a workflow, de-indented. */
function gateScript(name) {
  const lines = read(name).split("\n");
  const start = lines.findIndex((l) => l === "      - id: verdict");
  assert.ok(start > 0, "verdict step found");
  const run = lines.findIndex((l, i) => i > start && l === "        run: |");
  const body = [];
  for (const line of lines.slice(run + 1)) {
    if (line.trim() && !line.startsWith("          ")) break;
    body.push(line.slice(10));
  }
  return body.join("\n");
}

/** Runs the gate script with the given job results; returns { status, result }. */
function runGate(name, vars) {
  const dir = mkdtempSync(join(tmpdir(), "gate-"));
  const out = join(dir, "output");
  const summary = join(dir, "summary");
  writeFileSync(out, "");
  writeFileSync(summary, "");
  let status = 0;
  try {
    execFileSync("bash", ["-c", gateScript(name)], {
      env: { PATH: process.env.PATH, GITHUB_OUTPUT: out, GITHUB_STEP_SUMMARY: summary, ...vars },
      stdio: "pipe",
    });
  } catch (error) {
    status = error.status;
  }
  return { status, result: /result=(\w+)/.exec(readFileSync(out, "utf8"))?.[1] };
}

const NODE = (o) => ({ CODE: "true", CHANGES: "success", VERIFY: "success", CONTAINER: "skipped", CONTAINER_WANTED: "false", ...o });

test("node gate: green when everything that had to run succeeded", () => {
  assert.deepEqual(runGate("node-ci", NODE({})), { status: 0, result: "success" });
});

test("node gate: green on a docs-only change (the gate said false, the heavy jobs were skipped)", () => {
  const vars = NODE({ CODE: "false", VERIFY: "skipped", CONTAINER: "skipped", CONTAINER_WANTED: "true", DOCKER_CODE: "false" });
  assert.deepEqual(runGate("node-ci", vars), { status: 0, result: "success" });
});

test("node gate: red when verify fails or is cancelled", () => {
  assert.deepEqual(runGate("node-ci", NODE({ VERIFY: "failure" })), { status: 1, result: "failure" });
  assert.equal(runGate("node-ci", NODE({ VERIFY: "cancelled" })).status, 1);
});

test("node gate: red when the container job fails", () => {
  const vars = NODE({ CONTAINER: "failure", CONTAINER_WANTED: "true" });
  assert.deepEqual(runGate("node-ci", vars), { status: 1, result: "failure" });
});

test("node gate: red when verify was skipped although the gate did not say false", () => {
  assert.equal(runGate("node-ci", NODE({ VERIFY: "skipped" })).status, 1);
  assert.equal(runGate("node-ci", NODE({ CODE: "", VERIFY: "skipped" })).status, 1);
  assert.equal(runGate("krizaka-ci", PACK({ DETECT: "failure", CODE: "false", VERIFY: "skipped" })).status, 1);
});

test("node gate: red when the container job was wanted and skipped without the gate's answer", () => {
  assert.equal(runGate("node-ci", NODE({ CONTAINER: "skipped", CONTAINER_WANTED: "true" })).status, 1);
});

test("node gate: a broken changes gate does not fail a run whose jobs all passed (fail-open)", () => {
  assert.deepEqual(runGate("node-ci", NODE({ CHANGES: "failure", CODE: "" })), { status: 0, result: "success" });
});

test("node gate: e2e wanted must run unless the UI gate said false", () => {
  const wanted = { E2E_WANTED: "true", UI_CODE: "true" };
  assert.deepEqual(runGate("node-ci", NODE({ ...wanted, E2E: "success" })), { status: 0, result: "success" });
  assert.equal(runGate("node-ci", NODE({ ...wanted, E2E: "skipped" })).status, 1);
  assert.equal(runGate("node-ci", NODE({ ...wanted, E2E: "failure" })).status, 1);
  // no UI file changed: the e2e is legitimately skipped, the gate stays green
  assert.equal(runGate("node-ci", NODE({ ...wanted, UI_CODE: "false", E2E: "skipped" })).status, 0);
  // docs-only: nothing ran
  assert.equal(runGate("node-ci", NODE({ ...wanted, CODE: "false", VERIFY: "skipped", E2E: "skipped" })).status, 0);
  // a broken plan fails the gate
  assert.equal(runGate("node-ci", NODE({ PLAN: "failure" })).status, 1);
});

test("node-ci: parallel plan — a leg per task, e2e shards 1..n", () => {
  const src = read("node-ci");
  const lines = src.slice(src.indexOf("      - id: plan"), src.indexOf("  verify:")).split("\n");
  const run = lines.slice(lines.findIndex((l) => l === "        run: |") + 1).map((l) => l.slice(10)).join("\n");
  const out = (vars) => {
    const dir = mkdtempSync(join(tmpdir(), "plan-"));
    const file = join(dir, "output");
    writeFileSync(file, "");
    execFileSync("bash", ["-c", run], { env: { PATH: process.env.PATH, GITHUB_OUTPUT: file, ...vars }, stdio: "pipe" });
    return readFileSync(file, "utf8");
  };
  const base = { PARALLEL: "true", LINT: "lint", TYPECHECK: "", QUALITY: "", TEST: "test", BUILD: "build", AFTER: "", SHARDS: "3" };
  assert.match(out(base), /tasks=\["lint","test","build"\]/);
  assert.match(out(base), /shards=\[1,2,3\]/);
  assert.match(out({ ...base, QUALITY: "depcruise" }), /tasks=\["lint","quality","test","build"\]/);
  assert.match(out({ ...base, PARALLEL: "false" }), /tasks=\["all"\]/);
  assert.match(out({ ...base, BUILD: "", AFTER: "scripts/x.sh" }), /"build"/, "an after-build script alone still needs the build leg");
  assert.throws(() => out({ ...base, SHARDS: "9" }));
});

test("node gate: the duplication check must run unless the gate said false, and a failure is red", () => {
  const wanted = { DUP_WANTED: "true" };
  assert.equal(runGate("node-ci", NODE({ ...wanted, DUP: "success" })).status, 0);
  assert.equal(runGate("node-ci", NODE({ ...wanted, DUP: "failure" })).status, 1);
  assert.equal(runGate("node-ci", NODE({ ...wanted, DUP: "skipped" })).status, 1);
  assert.equal(runGate("node-ci", NODE({ ...wanted, CODE: "false", VERIFY: "skipped", DUP: "skipped" })).status, 0);
});

test("node gate: the image is built whenever a Dockerfile, manifest or lockfile changed, even when the main gate said false", () => {
  const base = { CODE: "false", VERIFY: "skipped", CONTAINER_WANTED: "true" };
  assert.equal(runGate("node-ci", NODE({ ...base, DOCKER_CODE: "true", CONTAINER: "success" })).status, 0);
  assert.equal(runGate("node-ci", NODE({ ...base, DOCKER_CODE: "true", CONTAINER: "skipped" })).status, 1, "skipped although a Docker file changed");
  assert.equal(runGate("node-ci", NODE({ ...base, DOCKER_CODE: "true", CONTAINER: "failure" })).status, 1);
  assert.equal(runGate("node-ci", NODE({ ...base, DOCKER_CODE: "false", CONTAINER: "skipped" })).status, 0);
  // a broken Docker gate (no answer) runs the build
  assert.equal(runGate("node-ci", NODE({ ...base, DOCKER_CODE: "", CONTAINER: "skipped" })).status, 1);
});

// maven.yml is the Java workflow of the org: its gate is the one run here.
const JAVA = (o) => ({ CODE: "true", CHANGES: "success", VERIFY: "success", ...o });

test("java gate: green when verify succeeded, and on a docs-only change", () => {
  assert.equal(runGate("maven", JAVA({})).status, 0);
  assert.equal(runGate("maven", JAVA({ CODE: "false", VERIFY: "skipped" })).status, 0);
});

test("java gate: red on failure, cancellation, or an unasked skip; open when the changes gate broke", () => {
  assert.equal(runGate("maven", JAVA({ VERIFY: "failure" })).status, 1);
  assert.equal(runGate("maven", JAVA({ VERIFY: "cancelled" })).status, 1);
  assert.equal(runGate("maven", JAVA({ VERIFY: "skipped" })).status, 1);
  assert.equal(runGate("maven", JAVA({ CHANGES: "failure", CODE: "" })).status, 0);
});

// The daily SEO check (epic #119): the products' public addresses are www.<product>.com (indexed),
// every live dev.<product>.com is checked as a development host that sends its pages to www.
// dev.sovkora.com retired 2026-11-05 (#2600): sovkora keeps its www row, its dev host is gone and must not come back.
test("the daily SEO check covers the www addresses, and the dev hosts of profile/products.json as dev hosts that serve pages, never indexed (krizaka-internal#2659, #3899)", () => {
  const yml = readFileSync(new URL("../.github/workflows/seo-family.yml", import.meta.url), "utf8");
  for (const p of ["sovkora", "verikora", "folioviv"]) assert.match(yml, new RegExp(`host: "www\\.${p}\\.com"`), `www.${p}.com`);
  assert.match(yml, /products\[\] \| select\(\.dev\.host\)/, "the dev hosts come from the registry");
  assert.match(yml, /args: "--index off --dev-host"/, "a dev host is checked with the dev contract");
  assert.doesNotMatch(yml, /host: "?dev\./, "no dev host is typed in the workflow");
});

const SIMPLE = (o) => ({ CODE: "true", CHANGES: "success", VERIFY: "success", EAS: "skipped", ...o });

test("expo and python gates: green on success and docs-only, red on failure or an unasked skip, open on a broken changes gate", () => {
  for (const name of ["expo-ci", "python-ci"]) {
    assert.equal(runGate(name, SIMPLE({})).status, 0, name);
    assert.equal(runGate(name, SIMPLE({ CODE: "false", VERIFY: "skipped" })).status, 0, name);
    assert.equal(runGate(name, SIMPLE({ VERIFY: "failure" })).status, 1, name);
    assert.equal(runGate(name, SIMPLE({ VERIFY: "skipped" })).status, 1, name);
    assert.equal(runGate(name, SIMPLE({ CHANGES: "failure", CODE: "" })).status, 0, name);
  }
});

test("expo-ci: the EAS job only exists on a v* tag and needs the checks to succeed", () => {
  const eas = jobs(read("expo-ci")).find((j) => j.id === "eas");
  assert.match(eas.text, /startsWith\(github\.ref, 'refs\/tags\/v'\)/);
  assert.match(eas.text, /needs\.checks\.result == 'success'/);
  assert.equal(runGate("expo-ci", SIMPLE({ EAS: "failure" })).status, 1);
});

const PACK = (o) => ({ DETECT: "success", STACK: "node", CODE: "true", CHANGES: "success", VERIFY: "success", ...o });

test("krizaka-ci gate: green on success and docs-only; red on failure, an unasked skip, or no stack; open on a broken changes gate", () => {
  assert.deepEqual(runGate("krizaka-ci", PACK({})), { status: 0, result: "success" });
  assert.equal(runGate("krizaka-ci", PACK({ CODE: "false", VERIFY: "skipped" })).status, 0);
  assert.equal(runGate("krizaka-ci", PACK({ VERIFY: "failure" })).status, 1);
  assert.equal(runGate("krizaka-ci", PACK({ VERIFY: "cancelled" })).status, 1);
  assert.equal(runGate("krizaka-ci", PACK({ VERIFY: "skipped" })).status, 1);
  assert.equal(runGate("krizaka-ci", PACK({ CHANGES: "failure", CODE: "" })).status, 0);
  // A repository the pack cannot read (no stack, a bad .krizaka/ci.json) is red, even though nothing else ran.
  assert.equal(runGate("krizaka-ci", PACK({ DETECT: "failure", STACK: "", CHANGES: "skipped", CODE: "", VERIFY: "skipped" })).status, 1);
  assert.equal(runGate("krizaka-ci", PACK({ DETECT: "failure", CODE: "false", VERIFY: "skipped" })).status, 1);
});

test("krizaka-ci: one line for the caller (no required input), and nothing that publishes, deploys or applies", () => {
  const src = read("krizaka-ci");
  assert.doesNotMatch(src, /required: true/);
  assert.doesNotMatch(src, /\b(tofu|terraform) (apply|plan)\b|doctl|krizaka-deploy|npm publish|workspace\.mjs publish|deploy\b.*@/);
  const verify = jobs(src).find((j) => j.id === "verify");
  assert.match(verify.text, /needs\.detect\.result == 'success'/);
});

/** The `inputs:` of one of this repository's composite actions. */
function actionInputs(name) {
  const src = readFileSync(new URL(`../actions/${name}/action.yml`, import.meta.url), "utf8");
  const block = src.slice(src.indexOf("\ninputs:\n") + 9, src.search(/\n(outputs|runs):\n/));
  return new Set([...block.matchAll(/^ {2}([\w-]+):\s*$/gm)].map((m) => m[1]));
}

test("every call of a build-pack action passes only inputs the action declares", () => {
  const files = [...WORKFLOWS.map((n) => `.github/workflows/${n}.yml`)];
  let calls = 0;
  for (const file of files) {
    const lines = readFileSync(new URL(`../${file}`, import.meta.url), "utf8").split("\n");
    lines.forEach((line, i) => {
      const m = line.match(/^(\s*)(?:-\s+)?uses: krizaka\/\.github\/actions\/([\w-]+)@/);
      if (!m) return;
      calls++;
      const declared = actionInputs(m[2]);
      const indent = m[1].length + 2;
      let j = i + 1;
      while (j < lines.length && (lines[j].trim() === "" || lines[j].search(/\S/) >= indent) && !/^\s*-\s/.test(lines[j])) {
        if (/^\s*with:\s*$/.test(lines[j])) {
          const keyIndent = lines[j].search(/\S/) + 2;
          for (let k = j + 1; k < lines.length && (lines[k].trim() === "" || lines[k].search(/\S/) >= keyIndent); k++) {
            const key = lines[k].match(/^\s*([\w-]+):/);
            if (key && lines[k].search(/\S/) === keyIndent) assert.ok(declared.has(key[1]), `${file}:${k + 1} ${m[2]} has no input "${key[1]}"`);
          }
        }
        j++;
      }
    });
  }
  assert.ok(calls >= 15, `found ${calls} calls`);
});

test("setup action resolves pnpm from the shared detector before pnpm/action-setup", () => {
  const src = readFileSync(new URL("../actions/setup/action.yml", import.meta.url), "utf8");
  assert.match(src, /--pnpm-version/);
  assert.match(src, /version: \$\{\{ steps\.pnpm-version\.outputs\.version \}\}/);
});

// --- mobile-e2e.yml (krizaka/.github#241): Maestro flows on an emulator, the check required on a mobile repository's main.
const E2E = (o) => ({ CODE: "true", CHANGES: "success", E2E: "success", ...o });

test("mobile-e2e: the gate is green on success and docs-only, red on a failed, cancelled or unasked-skipped run, open on a broken changes gate", () => {
  assert.equal(runGate("mobile-e2e", E2E({})).status, 0);
  assert.equal(runGate("mobile-e2e", E2E({ CODE: "false", E2E: "skipped" })).status, 0);
  assert.equal(runGate("mobile-e2e", E2E({ E2E: "failure" })).status, 1);
  assert.equal(runGate("mobile-e2e", E2E({ E2E: "cancelled" })).status, 1);
  assert.equal(runGate("mobile-e2e", E2E({ E2E: "skipped" })).status, 1);
  assert.equal(runGate("mobile-e2e", E2E({ CHANGES: "failure", CODE: "" })).status, 0);
});

test("mobile-e2e: the required check is `gate`, a reusable workflow, and the heavy job reports artifacts even on failure", () => {
  const src = read("mobile-e2e");
  assert.match(src, /\non:\n {2}workflow_call:/);
  const e2e = jobs(src).find((j) => j.id === "e2e");
  assert.match(e2e.text, /needs\.changes\.outputs\.code != 'false'/);
  assert.match(e2e.text, /uses: actions\/upload-artifact@[0-9a-f]{40}[^\n]*\n\s+if: \$\{\{ always\(\) \}\}/);
  assert.match(jobs(src).find((j) => j.id === "gate").text, /^ {4}name: gate$/m);
});

test("mobile-e2e: Maestro is pinned by version and sha256, the emulator action by SHA, KVM is enabled", () => {
  const src = read("mobile-e2e");
  assert.match(src, /sha256sum -c/);
  // One version and one digest for both jobs, in the workflow's env; no input lets a caller ask for a version with no digest.
  assert.match(src, /^env:\n(?: {2}.*\n)*? {2}MAESTRO_VERSION: "\d+\.\d+\.\d+"\n {2}MAESTRO_SHA256: [0-9a-f]{64}\n/m);
  assert.equal(src.match(/"\$MAESTRO_SHA256 {2}\$RUNNER_TEMP\/maestro\.zip" \| (?:sha256sum|shasum -a 256) -c -/g).length, 2, "both jobs check the digest");
  assert.doesNotMatch(src, /inputs\.maestro/i, "no input names a Maestro release");
  assert.match(src, /uses: reactivecircus\/android-emulator-runner@[0-9a-f]{40}/);
  assert.match(src, /99-kvm4all\.rules/);
});

test("mobile-e2e: the demo account is masked, scrubbed from the reports, and only ever the caller's or a random one", () => {
  const src = read("mobile-e2e");
  assert.match(src, /::add-mask::\$password/);
  assert.match(src, /::add-mask::\$email/);
  assert.match(src, /openssl rand/);
  assert.match(src, /Scrub the demo account from the reports/);
  // The only secrets the workflow declares are the demo account's.
  const secrets = src.slice(src.indexOf("    secrets:\n"), src.indexOf("    outputs:\n"));
  assert.deepEqual([...secrets.matchAll(/^ {6}([A-Z_]+):$/gm)].map((m) => m[1]).sort(), ["DEMO_ACCOUNT_EMAIL", "DEMO_ACCOUNT_PASSWORD"]);
});

// --- SonarCloud after the tests, the image after verify and scanned (krizaka/.github#237).
test("node gate: SonarCloud wanted must succeed after a green verify; a skip or failure is red; docs-only stays green", () => {
  const wanted = { SONAR_WANTED: "true" };
  assert.equal(runGate("node-ci", NODE({ ...wanted, SONAR: "success" })).status, 0);
  assert.equal(runGate("node-ci", NODE({ ...wanted, SONAR: "failure" })).status, 1);
  assert.equal(runGate("node-ci", NODE({ ...wanted, SONAR: "skipped" })).status, 1);
  assert.equal(runGate("node-ci", NODE({ ...wanted, CODE: "false", VERIFY: "skipped", SONAR: "skipped", SONAR_LIGHT: "success" })).status, 0);
  // verify failed: sonar is rightly skipped, the gate is red once (by verify)
  assert.equal(runGate("node-ci", NODE({ ...wanted, VERIFY: "failure", SONAR: "skipped" })).status, 1);
  // not wanted: no effect
  assert.equal(runGate("node-ci", NODE({ SONAR: "skipped" })).status, 0);
});

test("node gate: the image is not built when verify failed — verify alone makes the gate red", () => {
  const vars = NODE({ VERIFY: "failure", CONTAINER_WANTED: "true", CONTAINER: "skipped" });
  assert.deepEqual(runGate("node-ci", vars), { status: 1, result: "failure" });
});

test("java and python gates: SonarCloud wanted must succeed; not wanted changes nothing", () => {
  assert.equal(runGate("maven", JAVA({ SONAR_WANTED: "true", SONAR: "success" })).status, 0);
  assert.equal(runGate("maven", JAVA({ SONAR_WANTED: "true", SONAR: "skipped" })).status, 1);
  assert.equal(runGate("maven", JAVA({ SONAR_WANTED: "true", SONAR: "failure" })).status, 1);
  assert.equal(runGate("maven", JAVA({ SONAR: "skipped" })).status, 0);
  assert.equal(runGate("python-ci", SIMPLE({ SONAR_WANTED: "true", SONAR: "success" })).status, 0);
  assert.equal(runGate("python-ci", SIMPLE({ SONAR_WANTED: "true", SONAR: "skipped" })).status, 1);
  assert.equal(runGate("python-ci", SIMPLE({ SONAR_WANTED: "true", SONAR: "failure" })).status, 1);
});

for (const name of ["node-ci", "maven", "python-ci"]) {
  test(`${name}: the sonar job waits for the tests, uses the org secret, awaits the quality gate and is part of the CI gate`, () => {
    const src = read(name);
    const sonar = jobs(src).find((j) => j.id === "sonar");
    assert.ok(sonar, "a sonar job exists");
    assert.match(sonar.text, /^ {4}needs: \[changes, (verify|checks)\]$/m);
    assert.match(sonar.text, /needs\.(verify|checks)\.result == 'success'/);
    assert.match(sonar.text, /SONAR_TOKEN: \$\{\{ secrets\.SONAR_TOKEN \}\}/);
    assert.match(sonar.text, /uses: SonarSource\/sonarqube-scan-action@[0-9a-f]{40}/);
    assert.match(sonar.text, /-Dsonar\.qualitygate\.wait=true/);
    assert.doesNotMatch(sonar.text, /echo[^\n]*\$SONAR_TOKEN|\$\{\{ *secrets\.SONAR_TOKEN *\}\}[^\n]*\n[^\n]*run:/);
    assert.match(src, /secrets:\n {6}SONAR_TOKEN:\n[^\n]*\n {8}required: false/);
    assert.match(jobs(src).find((j) => j.id === "gate").text, /needs: \[[^\]]*\bsonar\b/);
  });
}

test("node-ci: the image waits for verify, is scanned (fixable HIGH and CRITICAL fail, written allowlist) with an SBOM, and is never pushed", () => {
  const src = read("node-ci");
  const container = jobs(src).find((j) => j.id === "container");
  assert.match(container.text, /^ {4}needs: \[changes, docker-changes, verify\]$/m);
  assert.match(container.text, /needs\.verify\.result == 'success' \|\| needs\.verify\.result == 'skipped'/);
  assert.match(container.text, /uses: aquasecurity\/trivy-action@[0-9a-f]{40}/);
  assert.match(container.text, /severity: HIGH,CRITICAL/);
  assert.match(container.text, /ignore-unfixed: true/);
  assert.match(container.text, /exit-code: "1"/);
  assert.match(container.text, /trivyignores: \$\{\{ steps\.allow\.outputs\.file \}\}/);
  assert.match(container.text, /format: cyclonedx/);
  assert.match(container.text, /name: sbom-cyclonedx/);
  // scan before the smoke script
  assert.ok(container.text.indexOf("Scan the image") < container.text.indexOf("script: ${{ inputs.container-smoke }}"));
  assert.doesNotMatch(src, /push: true|docker push/);
  assert.match(readFileSync(new URL("../actions/build/action.yml", import.meta.url), "utf8"), /push: false/);
});

test("node-ci: a monorepo package's lcov is rebased to the project root before the analysis", () => {
  const verify = jobs(read("node-ci")).find((j) => j.id === "verify");
  assert.match(verify.text, /awk -v p="\$pkg" '\/\^SF:\/ && substr\(\$0,4,1\) != "\/"/);
  assert.match(verify.text, /\[ "\$pkg" = "\." \] && continue/);
});

// krizaka-internal#3553: a report already written root-relative (SF:packages/core/x.ts) was prefixed a second time and
// SonarCloud resolved none of its files (krizaka-ui-builder#50: « Could not resolve 263 file paths », coverage 0.0 %).
test("node-ci: the lcov rebase prefixes package-relative paths once, never twice", () => {
  const verify = jobs(read("node-ci")).find((j) => j.id === "verify");
  const program = verify.text.match(/awk -v p="\$pkg" '([^']+)'/)[1];
  const input = ["SF:src/a.ts", "SF:packages/core/b.ts", "SF:/abs/c.ts", "DA:1,1", "SF:packages/core-extra/d.ts"].join("\n") + "\n";
  const out = execFileSync("awk", ["-v", "p=packages/core", program], { input, encoding: "utf8" }).split("\n");
  assert.deepEqual(out.slice(0, 5), [
    "SF:packages/core/src/a.ts",
    "SF:packages/core/b.ts",
    "SF:/abs/c.ts",
    "DA:1,1",
    "SF:packages/core/packages/core-extra/d.ts",
  ]);
});

// --- Light Sonar scan on docs-only changes (.github#330) and fix-needs-guard (.github#323).
test("gates: docs-only with Sonar wanted needs the light scan to succeed; a failed light scan or guard is red", () => {
  for (const [name, base] of [["node-ci", NODE], ["maven", JAVA]]) {
    const docs = { SONAR_WANTED: "true", CODE: "false", VERIFY: "skipped", SONAR: "skipped" };
    assert.equal(runGate(name, base({ ...docs, SONAR_LIGHT: "success" })).status, 0, name);
    assert.equal(runGate(name, base({ ...docs, SONAR_LIGHT: "skipped" })).status, 1, name);
    assert.equal(runGate(name, base({ ...docs, SONAR_LIGHT: "failure" })).status, 1, name);
  }
  // The guard job is node-ci's alone: maven.yml has none.
  assert.equal(runGate("node-ci", NODE({ GUARD: "failure" })).status, 1);
  assert.equal(runGate("node-ci", NODE({ GUARD: "success" })).status, 0);
  assert.equal(runGate("node-ci", NODE({ GUARD: "skipped" })).status, 0);
});

for (const name of ["node-ci", "maven"]) {
  test(`${name}: sonar-light has no build or coverage step, uses the org secret and awaits the quality gate; guard reads the central config`, () => {
    const src = read(name);
    const light = jobs(src).find((j) => j.id === "sonar-light");
    assert.ok(light, "a sonar-light job exists");
    assert.match(light.text, /^ {4}needs: changes$/m);
    assert.match(light.text, /needs\.changes\.outputs\.code == 'false'/);
    assert.match(light.text, /SONAR_TOKEN: \$\{\{ secrets\.SONAR_TOKEN \}\}/);
    assert.match(light.text, /-Dsonar\.qualitygate\.wait=true/);
    assert.doesNotMatch(light.text, /download-artifact|setup-node|setup-java|npm |pnpm |mvnw/);
    if (name !== "node-ci") return; // the guard job is node-ci's alone
    const guard = jobs(src).find((j) => j.id === "guard");
    assert.ok(guard, "a guard job exists");
    assert.match(guard.text, /scripts\/fix-needs-guard\.mjs/);
    assert.match(guard.text, /docs\/standards\/guard-paths\.json/);
    assert.match(guard.text, /PR: \$\{\{ github\.event\.pull_request\.number \}\}/);
    const gate = jobs(src).find((j) => j.id === "gate").text;
    assert.match(gate, /needs: \[[^\]]*\bsonar-light\b[^\]]*\bguard\b/);
  });
}

// maven.yml (the Central-published JVM repositories) carries the same Sonar legs and an always-reporting gate as node-ci.yml.
test("maven.yml: sonar, sonar-light and an always-reporting gate, the release jobs are release-central, sign-release and publish-release (ADR-021)", () => {
  const src = read("maven");
  const ids = jobs(src).map((j) => j.id);
  for (const id of ["changes", "verify", "sonar", "sonar-light", "gate", "registry", "release-central", "sign-release", "publish-release"]) assert.ok(ids.includes(id), `job ${id}`);
  assert.ok(!ids.includes("release-github"), "release-github removed (krizaka-internal#2701)");
  const gate = jobs(src).find((j) => j.id === "gate");
  assert.match(gate.text, /if: \$\{\{ always\(\) \}\}/);
  assert.match(gate.text, /needs: \[changes, verify, sonar, sonar-light\]/);
  assert.match(src, /sonar:\n\s+description:[^\n]*\n\s+required: false\n\s+default: false/);
  assert.match(src, /startsWith\(github\.ref, 'refs\/tags\/v'\)/);
});

// The reusable workflows all run the repo-layout action; that they run the SAME commit of it is tests/repo-layout-pin.test.mjs
// (every workflow and action, a stale pin once refused `.claude/` in every consumer).
test("every reusable workflow pins actions/repo-layout to one and the same commit", () => {
  for (const name of [...WORKFLOWS.filter((w) => w !== "mobile-e2e"), "maven"]) assert.match(read(name), /actions\/repo-layout@[0-9a-f]{40} # main/, `${name} runs repo-layout`);
});

// The build-pack actions the reusable workflows call by pin move together: a stale pin kept `npx playwright-core` (not found under pnpm) in every consumer.
test("the build-pack actions are pinned to one commit across the reusable workflows", () => {
  const pins = new Set();
  for (const name of [...WORKFLOWS.filter((w) => w !== "mobile-e2e"), "maven"]) {
    for (const m of read(name).matchAll(/krizaka\/\.github\/actions\/(?:setup|build|after-build|test|quality|detect)@([0-9a-f]{40}) # main/g)) pins.add(m[1]);
  }
  assert.ok(pins.size >= 1);
  assert.equal(pins.size, 1, `one pin for the build pack, got ${[...pins].join(", ")}`);
});

test("node-ci runs the repository's format:check with the lint step, opt-in by `format-script` (krizaka/.github#427)", () => {
  const src = read("node-ci");
  assert.match(src, /\n {6}format-script:\n(?: {8}.*\n)*? {8}default: ""\n/);
  const step = src.slice(src.indexOf("- name: Format (prettier --check)"));
  assert.match(step, /if: \$\{\{ inputs\.format-script != '' && \(matrix\.task == 'all' \|\| matrix\.task == 'lint'\) \}\}/);
  assert.match(step, /run: '"\$PM" run "\$SCRIPT"'/);
  // The parallel plan still makes a lint leg when only the format script is set.
  assert.match(src, /\{ \[ -n "\$LINT" \] \|\| \[ -n "\$FORMAT" \]; \} && tasks\+=\(lint\)/);
});

test("org CI throughput: the shared visual regression is gated by changes.yml and skips the merge queue; the security scan cancels superseded PR runs and skips the queue", () => {
  const visual = read("visual-regression");
  assert.match(visual, /\n {6}relevant:\n(?: {8}.*\n)*? {8}default: "\."\n/);
  assert.match(visual, /\n {6}ignore:\n(?: {8}.*\n)*? {8}default: ""\n/);
  assert.match(visual, /\n {6}on-merge-group:\n(?: {8}.*\n)*? {8}default: false\n/);
  assert.match(visual, /uses: krizaka\/\.github\/\.github\/workflows\/changes\.yml@[0-9a-f]{40}/);
  const job = jobs(visual).find((j) => j.id === "visual").text;
  assert.match(job, /needs: changes/);
  assert.match(job, /if: \$\{\{ !cancelled\(\) && \(inputs\.update \|\| \(needs\.changes\.outputs\.code != 'false' && \(github\.event_name != 'merge_group' \|\| inputs\.on-merge-group\)\)\) \}\}/);

  const scan = read("security-scan");
  assert.match(scan, /group: security-scan-\$\{\{ github\.repository \}\}-\$\{\{ github\.event\.pull_request\.number \|\| github\.ref \}\}\n {2}cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}/);
  // The trailers job is the one that runs in the queue on purpose: it checks the squash commit itself.
  for (const j of jobs(scan).filter((x) => x.id !== "trailers")) assert.match(j.text, /if: \$\{\{ github\.event_name != 'merge_group' \}\}/, `${j.id} skipped in the merge queue`);
  assert.match(jobs(scan).find((j) => j.id === "trailers").text, /github\.event_name == 'merge_group'/, "trailers also checked in the merge queue");
});

// The action's default is « latest », which resolved on the runner to a release whose spec parser refuses `schedule`
// (krizaka-internal#3899): each workflow that installs doctl names the release the operators run, the same one.
test("every workflow that installs doctl pins one version", () => {
  const versions = [];
  for (const file of readdirSync(new URL("../.github/workflows/", import.meta.url)).filter((f) => f.endsWith(".yml"))) {
    for (const step of read(file.slice(0, -4)).split(/\n {6}- /).filter((s) => /uses: digitalocean\/action-doctl@/.test(s))) {
      versions.push(`${file} ${/^ {10}version: "(\d+\.\d+\.\d+)"(?: #.*)?$/m.exec(step)?.[1] ?? "latest"}`);
    }
  }
  assert.ok(versions.length >= 3, "the workflows that install doctl are read");
  assert.deepEqual([...new Set(versions.map((v) => v.split(" ")[1]))].length, 1, `one doctl release, got: ${versions.join(", ")}`);
  assert.ok(!versions.some((v) => v.endsWith(" latest")), `no workflow takes « latest »: ${versions.join(", ")}`);
});

test("visual regression warns on a pull request and blocks only the release to production (rules review 2026-11-05)", () => {
  const visual = read("visual-regression");
  // An input the release workflow sets; the default never blocks a pull request.
  assert.match(visual, /\n {6}blocking:\n(?: {8}.*\n)*? {8}type: boolean\n(?: {8}.*\n)*? {8}default: false\n/);
  const job = jobs(visual).find((j) => j.id === "visual").text;
  // Blocking: the input, a release, a tag or the production branch; never pull_request or merge_group.
  assert.match(job, /BLOCKING: \$\{\{ inputs\.blocking \|\| github\.event_name == 'release' \|\| startsWith\(github\.ref, 'refs\/tags\/'\) \|\| github\.ref == 'refs\/heads\/production' \}\}/);
  const compare = job.slice(job.indexOf("- id: compare"), job.indexOf("- name: How to read"));
  assert.match(compare, /::warning/, "a difference on a pull request is a warning");
  assert.match(compare, /differs=true/, "the difference is recorded so the diffs are published");
  assert.match(compare, /\[ "\$BLOCKING" = "true" \] && \{ echo "::error title=Visual regression::\$summary"; exit 1; \}/, "a blocking run still fails on an image diff");
  assert.match(compare, /\[ "\$errors" -gt 0 \]/, "an error that is not an image diff fails the check on a pull request too");
  // The diffs are published whether the run failed (blocking) or warned.
  const upload = job.slice(job.indexOf("actions/upload-artifact@"));
  assert.match(upload, /if: \$\{\{ !inputs\.update && \(failure\(\) \|\| steps\.compare\.outputs\.differs == 'true'\) \}\}/);
});

// python-ci runs the formatter the pre-push hook runs, with the hook's config discovery (krizaka-internal#2813).
test("python-ci: `ruff format --check` runs when a ruff configuration exists, and only then", () => {
  const src = read("python-ci");
  const step = src.slice(src.indexOf("- name: Format (ruff)"));
  const script = step.slice(step.indexOf("run: |\n") + 7).split(/\n\n/)[0].replace(/^ {10}/gm, "");
  const run = (files, ruffExit) => {
    const dir = mkdtempSync(join(tmpdir(), "py-fmt-"));
    const bin = join(dir, "bin");
    mkdirSync(bin);
    writeFileSync(join(bin, "ruff"), `#!/bin/sh\necho "ruff $*" >> "${dir}/calls"\nexit ${ruffExit}\n`, { mode: 0o755 });
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
    let status = 0;
    try {
      execFileSync("bash", ["-c", script], { cwd: dir, env: { PATH: `${bin}:${process.env.PATH}`, PM: "pip" }, stdio: "pipe" });
    } catch (error) {
      status = error.status;
    }
    return { status, calls: existsSync(join(dir, "calls")) ? readFileSync(join(dir, "calls"), "utf8") : "" };
  };
  assert.deepEqual(run({ "ruff.toml": "line-length = 100\n" }, 1), { status: 1, calls: "ruff format --check .\n" });
  assert.equal(run({ "pyproject.toml": "[tool.ruff]\nline-length = 100\n" }, 0).status, 0);
  assert.deepEqual(run({ "pyproject.toml": "[project]\nname='x'\n" }, 1), { status: 0, calls: "" });
});

// krizaka-internal#3553: with `sonar` on, a missing coverage report is red, unless the caller says in
// `sonar-no-coverage-reason` that it has nothing to cover. The collect step's script is cut out and run for real.
function collectScript(name) {
  const src = read(name);
  const start = src.indexOf("- name: Collect the coverage for SonarCloud");
  const run = src.indexOf("        run: |\n", start);
  const end = src.indexOf("\n      - ", run);
  return src
    .slice(run + "        run: |\n".length, end)
    .split("\n")
    .map((l) => l.slice(10))
    .join("\n");
}

function runCollect(name, { files = {}, reason = "" }) {
  const dir = mkdtempSync(join(tmpdir(), "collect-"));
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), body);
  }
  const summary = join(dir, "summary.md");
  const paths = { "node-ci": "coverage/lcov.info", "python-ci": "coverage.xml" }[name] ?? "target/site/jacoco/jacoco.xml";
  let status = 0;
  let output = "";
  try {
    output = execFileSync("bash", ["-c", collectScript(name)], {
      cwd: dir,
      encoding: "utf8",
      stdio: "pipe",
      env: { ...process.env, PATHS: paths, OUT: join(dir, "out.tar"), NO_COVERAGE_REASON: reason, GITHUB_STEP_SUMMARY: summary },
    });
  } catch (e) {
    status = e.status;
    output = `${e.stdout}${e.stderr}`;
  }
  return { status, output, summary: existsSync(summary) ? readFileSync(summary, "utf8") : "", tar: existsSync(join(dir, "out.tar")) };
}

for (const name of ["node-ci", "maven", "python-ci"]) {
  const report = { "node-ci": "coverage/lcov.info", "python-ci": "coverage.xml" }[name] ?? "target/site/jacoco/jacoco.xml";
  const body = name === "node-ci" ? "SF:src/a.ts\nDA:1,1\n" : "<report/>\n";

  test(`${name}: coverage report present → the collect step passes`, () => {
    const r = runCollect(name, { files: { [report]: body } });
    assert.equal(r.status, 0, r.output);
    assert.ok(r.tar);
  });

  test(`${name}: no coverage report → the collect step fails and names the expected paths`, () => {
    const r = runCollect(name, {});
    assert.equal(r.status, 1, r.output);
    assert.match(r.output, /::error::no coverage report found \(expected: .*(lcov\.info|coverage\.xml|jacoco\.xml)/);
    assert.match(r.output, /sonar-no-coverage-reason/);
  });

  test(`${name}: no report with the explicit opt-out → passes and prints the reason`, () => {
    const r = runCollect(name, { reason: "a pure documentation repo" });
    assert.equal(r.status, 0, r.output);
    assert.match(r.output, /a pure documentation repo/);
    assert.match(r.summary, /a pure documentation repo/);
  });
}

// krizaka-internal#3567: a light scan has no coverage; run on a push to main it would replace main's measures with a partial analysis.
for (const name of ["node-ci", "maven"]) {
  test(`${name}: the docs-only light scan never runs on a push to main, and the gate does not ask for it there`, () => {
    const src = read(name);
    const light = jobs(src).find((j) => j.id === "sonar-light");
    assert.match(light.text, /github\.event_name != 'push'/);
    const gate = jobs(src).find((j) => j.id === "gate").text;
    assert.match(gate, /EVENT: \$\{\{ github\.event_name \}\}/);
    assert.match(gate, /"\$CODE" = "false" \] && \[ "\$EVENT" != push \]/);
  });
}

// --- Merge queue: an entry a green pull-request run already proved (changes.yml `proven-run`, krizaka-internal#4840).
const PROVEN = (o) => NODE({ CODE: "false", PROVEN: "45427944854", EVENT: "merge_group", VERIFY: "skipped", SONAR_WANTED: "true", SONAR_LIGHT: "skipped", ...o });

test("node gate, proven queue entry: the heavy jobs skipped, the SonarCloud analysis (the run's coverage) must succeed", () => {
  assert.deepEqual(runGate("node-ci", PROVEN({ SONAR: "success" })), { status: 0, result: "success" });
  assert.equal(runGate("node-ci", PROVEN({ SONAR: "skipped" })).status, 1, "a proven entry still owes its Sonar analysis");
  assert.equal(runGate("node-ci", PROVEN({ SONAR: "failure" })).status, 1);
  // the light scan is not the proven entry's job
  assert.equal(runGate("node-ci", PROVEN({ SONAR: "success", SONAR_LIGHT: "skipped" })).status, 0);
  // Sonar not wanted: nothing owed
  assert.equal(runGate("node-ci", PROVEN({ SONAR_WANTED: "false", SONAR: "skipped" })).status, 0);
});

test("node gate, proven queue entry: the image and its Trivy scan still run (a security scan keeps running on merge_group)", () => {
  const image = { SONAR: "success", CONTAINER_WANTED: "true", DOCKER_CODE: "false" };
  assert.equal(runGate("node-ci", PROVEN({ ...image, CONTAINER: "success" })).status, 0);
  assert.equal(runGate("node-ci", PROVEN({ ...image, CONTAINER: "skipped" })).status, 1, "the image scan was skipped on a proven entry");
  assert.equal(runGate("node-ci", PROVEN({ ...image, CONTAINER: "failure" })).status, 1);
});

test("node gate: a docs-only queue entry (no proven run) still owes the light scan, as before", () => {
  assert.equal(runGate("node-ci", PROVEN({ PROVEN: "", SONAR: "skipped", SONAR_LIGHT: "success" })).status, 0);
  assert.equal(runGate("node-ci", PROVEN({ PROVEN: "", SONAR: "skipped", SONAR_LIGHT: "skipped" })).status, 1);
});

test("node-ci: a proven queue entry analyses with the pull-request run's coverage; the image gate never reuses a run", () => {
  const src = read("node-ci");
  const job = (id) => jobs(src).find((j) => j.id === id).text;
  const pins = [...src.matchAll(/uses: krizaka\/\.github\/\.github\/workflows\/changes\.yml@([0-9a-f]{40})/g)].map((m) => m[1]);
  assert.equal(new Set(pins).size, 1, "one changes.yml pin");
  assert.notEqual(pins[0], "10140f24680f66980862a3d90978c016942f74e8", "the pin has the proven-run output (bb172ae or later)");
  assert.match(job("docker-changes"), /^ {6}reuse-pr-run: false$/m);
  assert.match(job("sonar-light"), /needs\.changes\.outputs\.proven-run == ''/);
  const sonar = job("sonar");
  assert.match(sonar, /if: \$\{\{ inputs\.sonar && !cancelled\(\) && \(\(.*\) \|\| needs\.changes\.outputs\.proven-run != ''\) \}\}/, "only when sonar is wanted");
  assert.match(sonar, /^ {6}actions: read {2}# /m, "actions: read on the sonar job only, with its reason");
  assert.match(sonar, /run-id: \$\{\{ needs\.changes\.outputs\.proven-run \}\}/);
  assert.match(sonar, /if: \$\{\{ needs\.changes\.outputs\.proven-run == '' \}\}\n {8}uses: actions\/download-artifact@/);
  for (const other of jobs(src).filter((j) => j.id !== "sonar")) assert.doesNotMatch(other.text, /actions: read/, other.id);
  assert.match(job("container"), /needs\.changes\.outputs\.proven-run != ''/);
  assert.match(job("verify"), /name: sonar-coverage\n(?: {10}.*\n)*? {10}retention-days: 7$/m, "the coverage outlives a PR enqueued the next day");
});

// The light scan has no coverage and, outside a pull request, the full gate: on a proven queue entry (`code` is false) it would
// fail the new-code coverage condition. node-ci keeps it off such an entry (the test above); maven.yml has no step that reads a
// proven run, so its queue entry runs whole.
test("maven.yml does not reuse the pull-request run", () => {
  const job = (id) => jobs(read("maven")).find((j) => j.id === id).text;
  assert.match(job("changes"), /^ {6}reuse-pr-run: false$/m);
  assert.doesNotMatch(read("maven"), /outputs\.proven-run/, "no job of maven.yml reads a proven run");
});

// The shared CI workflows still write the scanner step inline (krizaka-internal#7497): each copy carries what actions/sonar-scan does.
const INLINE_SCANNERS = ["node-ci", "maven", "python-ci"];
/** The inline scanner steps of a workflow: from `uses: SonarSource/…` to the next step. */
const scannerSteps = (src) => src.split(/\n {6}- /).filter((step) => /uses: SonarSource\/sonarqube-scan-action@/.test(step));

test("every inline scanner step measures a merge-queue entry against main", () => {
  for (const name of INLINE_SCANNERS) {
    const steps = scannerSteps(read(name));
    assert.ok(steps.length > 0, `${name} has a scanner step`);
    for (const step of steps) {
      const args = step.match(/^ {10}args: (.*)$/m)?.[1] ?? "";
      // The whole expression: the reference branch on merge_group, an empty string on a pull request or a push.
      assert.ok(
        args.endsWith("${{ github.event_name == 'merge_group' && '-Dsonar.newCode.referenceBranch=main' || '' }}"),
        `${name}: a scanner step does not pass the reference branch on merge_group only (args: ${args})`,
      );
      assert.equal(args.split("referenceBranch").length, 2, `${name}: the reference branch is named once`);
    }
  }
});

test("sonar-scan pins the current scanner", () => {
  const pin = /SonarSource\/sonarqube-scan-action@([0-9a-f]{40}) # (v[\d.]+)/g;
  const pins = new Set(INLINE_SCANNERS.flatMap((name) => [...read(name).matchAll(pin)].map((m) => `${m[1]} ${m[2]}`)));
  assert.equal(pins.size, 1, `one scanner pin in the workflows, got ${[...pins].join(", ")}`);
  const own = [...readFileSync(new URL("../actions/sonar-scan/action.yml", import.meta.url), "utf8").matchAll(pin)].map((m) => `${m[1]} ${m[2]}`);
  assert.deepEqual(own, [...pins], "the action runs the release the workflows pin");
});

// The three alert workflows wrote their own filer and looked for the open issue in one page of 100 (krizaka-internal has
// thousands of open issues): an alert older than that page was opened again. They file through actions/alert-issue, one key per site.
const ALERT_WORKFLOWS = {
  "post-deploy": { title: "fix(deploy): post-deploy check failing: ${host}", key: /key=post-deploy\/\$\{host\}/ },
  "post-deploy-journeys": { title: "fix(journeys): post-deploy journeys red: ${PRODUCT} ${TARGET}", key: /key=post-deploy-journeys\/\$\{PRODUCT\}\/\$\{TARGET\}/ },
  "seo-family": { title: "fix(seo): SEO family check failing: ${{ matrix.host }}", key: /alert-key: seo-family\/\$\{\{ matrix\.host \}\}/ },
};

test("the alert filers call alert-issue with a key per site", () => {
  for (const [name, want] of Object.entries(ALERT_WORKFLOWS)) {
    const text = read(name);
    assert.match(text, /uses: krizaka\/\.github\/actions\/alert-issue@[0-9a-f]{40} # main/, name);
    assert.match(text, /^ {10}alert-key: \S/m, `${name}: an alert key`);
    assert.match(text, want.key, `${name}: the key names the site`);
    assert.ok(text.includes(want.title), `${name}: the title « ${want.title} » is unchanged`);
    assert.doesNotMatch(text, /per_page=100|gh issue list|gh api "?repos\/krizaka\/krizaka-internal\/issues/, `${name}: no hand-written lookup or filer`);
    assert.doesNotMatch(text, /issues: write/, `${name}: the caller grants nothing for the alert, the action mints its own token`);
  }
});

// The guard's issue is filed on a scheduled run only: a manual run that mints the write token mints it for nothing.
test("an audit workflow mints its issues token on a scheduled run only", () => {
  for (const name of ["actions-audit", "audit-guards", "sonar-drift"]) {
    const text = read(name);
    assert.ok(text.includes("      - id: issues\n"), `${name}: the step that mints the token`);
    const mint = text.slice(text.indexOf("      - id: issues\n")).split("\n      - ")[0];
    assert.match(mint, /permission-issues: write/, `${name}: the step that mints the write token`);
    assert.match(mint, /^ {8}if: \$\{\{ always\(\) && github\.event_name == 'schedule' \}\}$/m, name);
  }
});

// --- mobile-e2e.yml: a capture named by a flow is a proof (krizaka-internal#7402).
/** The Python capture check (the workflow-level `CHECK_CAPTURES_PY` variable of mobile-e2e.yml, shared by both jobs), written to a temp folder. */
function captureChecker(dir) {
  const src = read("mobile-e2e");
  const start = src.indexOf("  CHECK_CAPTURES_PY: |\n") + "  CHECK_CAPTURES_PY: |\n".length;
  const lines = src.slice(start).split("\n");
  const end = lines.findIndex((l) => l !== "" && !l.startsWith("    "));
  const path = join(dir, "check-captures.py");
  writeFileSync(path, `${lines.slice(0, end).map((l) => l.slice(4)).join("\n")}\n`);
  return path;
}

function captureFixture(pngs) {
  const dir = mkdtempSync(join(tmpdir(), "captures-"));
  const flows = join(dir, "flows");
  const shots = join(dir, "shots");
  mkdirSync(join(flows, "sub"), { recursive: true });
  mkdirSync(shots);
  writeFileSync(join(flows, "login.yaml"), "appId: x\nname: login\ntags:\n  - smoke\n---\n- launchApp\n- takeScreenshot: login-home\n- runFlow: sub/profile.yaml\n");
  writeFileSync(join(flows, "sub", "profile.yaml"), "appId: x\n---\n- takeScreenshot:\n    path: profile-page\n");
  writeFileSync(join(flows, "paid.yaml"), "appId: x\ntags: [manual]\n---\n- takeScreenshot: paid-result\n");
  for (const name of pngs) writeFileSync(join(shots, `${name}.png`), "");
  return { dir, flows, shots };
}

function runCaptureCheck(pngs, { exclude = "manual", include = "" } = {}) {
  const { dir, flows, shots } = captureFixture(pngs);
  const result = spawnSync("python3", ["-I", captureChecker(dir), flows, shots, exclude, include], { encoding: "utf8" });
  return { status: result.status, out: result.stdout };
}

test("mobile-e2e captures: a capture named by a selected flow or its sub-flow with no PNG fails the job and is named", () => {
  const missing = runCaptureCheck(["login-home"]);
  assert.equal(missing.status, 1);
  assert.match(missing.out, /::error::the capture 'profile-page' of the flow login\.yaml has no PNG/);
  assert.doesNotMatch(missing.out, /login-home' of the flow/);
  const cleared = runCaptureCheck(["login-home", "profile-page"]);
  assert.equal(cleared.status, 0);
  assert.match(cleared.out, /\| `profile-page` \| `login\.yaml` \| present \|/);
});

test("mobile-e2e captures: a flow excluded by its tag needs no capture, an included tag selects", () => {
  assert.equal(runCaptureCheck(["login-home", "profile-page"]).out.includes("paid-result"), false);
  const all = runCaptureCheck(["login-home", "profile-page"], { exclude: "" });
  assert.equal(all.status, 1);
  assert.match(all.out, /paid-result/);
  assert.equal(runCaptureCheck(["login-home", "profile-page"], { include: "smoke" }).status, 0);
});

test("mobile-e2e: animations default to off as today (scales set to 0, runner disables them); true leaves them alone", () => {
  const src = read("mobile-e2e");
  assert.match(src, /animations:\n\s+description:[^\n]*\n\s+type: boolean\n\s+default: false/);
  assert.match(src, /retention-days:\n\s+description:[^\n]*\n\s+type: number\n\s+default: 90/);
  assert.match(src, /retention-days: \$\{\{ inputs\.retention-days \}\}/);
  assert.match(src, /disable-animations: \$\{\{ !inputs\.animations \}\}/);
  assert.doesNotMatch(src, /disable-animations: true/);
  // The only place a scale is set to 0 is under the `animations` guard.
  const puts = src.split("\n").filter((l) => /settings put global "\$scale" 0/.test(l));
  assert.equal(puts.length, 1);
  assert.match(src, /if \[ "\$ANIMATIONS" != "true" \]; then\n\s+for scale in [^\n]+settings put global "\$scale" 0/);
  assert.match(src, /ANIMATIONS: \$\{\{ inputs\.animations \}\}/);
});

// --- mobile-e2e.yml: the same flows on an iPhone simulator, opt-in (krizaka-internal#7403).
const iosJob = () => jobs(read("mobile-e2e")).find((j) => j.id === "ios");

test("mobile-e2e ios: the input is off by default, so no macOS job starts unless a caller asks", () => {
  const src = read("mobile-e2e");
  assert.match(src, /\n {6}ios:\n {8}description:[^\n]*\n {8}type: boolean\n {8}default: false/);
  assert.match(src, /\n {6}ios-include-tags:\n {8}description:[^\n]*\n {8}type: string\n {8}default: ""/);
  assert.match(src, /\n {6}ios-setup-command:\n {8}description:[^\n]*\n {8}type: string\n {8}default: ""/);
  const job = iosJob().text;
  assert.match(job, /runs-on: macos-/);
  assert.match(job, /inputs\.ios\b/);
  // The Android job never runs on a Mac and the only Mac job is this one.
  assert.equal((src.match(/runs-on: macos-/g) ?? []).length, 1);
});

test("mobile-e2e ios: on a PR it needs the `ios` label, on main it runs; a merge-queue entry never starts it", () => {
  const cond = iosJob().text.match(/^ {4}if: (.+)$/m)[1];
  assert.match(cond, /inputs\.ios/);
  assert.match(cond, /github\.ref == 'refs\/heads\/main'/);
  assert.match(cond, /contains\(github\.event\.pull_request\.labels\.\*\.name, 'ios'\)/);
  assert.match(cond, /needs\.changes\.outputs\.code != 'false'/);
});

test("mobile-e2e ios: the gate stays green when the ios job is skipped, and does not depend on it yet", () => {
  const gate = jobs(read("mobile-e2e")).find((j) => j.id === "gate").text;
  assert.doesNotMatch(gate, /ios/);
  assert.equal(runGate("mobile-e2e", E2E({ CODE: "false", E2E: "skipped" })).status, 0);
});

test("mobile-e2e ios: a timeout, every action pinned by SHA, an unsigned simulator build, Maestro sha256-checked", () => {
  const job = iosJob().text;
  assert.match(job, /^ {4}timeout-minutes: \$\{\{ inputs\.timeout-minutes \}\}$/m);
  for (const m of job.matchAll(/^\s+- uses: (\S+)|^\s+uses: (\S+)/gm)) assert.match(m[1] ?? m[2], /@[0-9a-f]{40}$/, "every action is pinned");
  assert.match(job, /expo prebuild --platform ios/);
  assert.match(job, /xcodebuild[^\n]*-sdk iphonesimulator/);
  assert.match(job, /CODE_SIGNING_ALLOWED=NO/);
  assert.match(job, /sha256 -c|shasum -a 256 -c/);
  assert.match(job, /xcrun simctl boot/);
  assert.doesNotMatch(job, /docker|postgres/i, "the Android setup (Postgres in Docker) is not reused");
});

test("mobile-e2e ios: the flows selected by ios-include-tags run, then the capture check, then the artifact maestro-e2e-ios", () => {
  const job = iosJob().text;
  assert.match(job, /INCLUDE_TAGS: \$\{\{ inputs\.ios-include-tags \}\}/);
  assert.match(job, /SETUP: \$\{\{ inputs\.ios-setup-command \}\}/);
  assert.match(job, /maestro test/);
  assert.ok(job.indexOf("maestro test") < job.indexOf("check-captures.py"), "captures are checked after the flows");
  assert.match(job, /uses: actions\/upload-artifact@[0-9a-f]{40}[^\n]*\n\s+if: \$\{\{ always\(\) \}\}\n\s+with:\n\s+name: maestro-e2e-ios/);
});

test("mobile-e2e ios: the demo account is masked and scrubbed here too", () => {
  const job = iosJob().text;
  assert.match(job, /::add-mask::\$password/);
  assert.match(job, /Scrub the demo account from the reports/);
});
