// krizaka-deploy, the command line: the command table (what each command takes, what it does, how it runs) and the usage text built
// from it. A command returns its exit code; `deploy` returns nothing and lets the process end by itself.
import { appendFileSync, readFileSync } from "node:fs";
import { loadConfig } from "./config.mjs";
import { createDoctl } from "./doctl.mjs";
import { deploy, runChecks } from "./deploy.mjs";
import { driftAllCommand } from "./drift-all.mjs";
import { driftCommand } from "./drift.mjs";
import { GuardError, printError } from "./errors.mjs";
import { createSecretProvider } from "./secrets.mjs";
import { applyTarget } from "./spec-apply.mjs";
import { assertIngressRoutes, parseSpec } from "./spec.mjs";
import { verifyCommand } from "./verify-cli.mjs";
import { watchCommand } from "./watch-cli.mjs";

const CONFIG = "[--config .krizaka-deploy.json]";
const registry = () => JSON.parse(readFileSync(new URL("../apps.json", import.meta.url), "utf8"));
const keys = (text) => (text ?? "").split(",").filter(Boolean);

async function deployCommand({ flag, value, argv }) {
  const config = loadConfig(value("--config") ?? ".krizaka-deploy.json");
  const target = value("--app");
  const allowChange = keys(value("--allow-change"));
  if (target) {
    const { repo, spec } = applyTarget(registry(), target, config, allowChange);
    console.log(`target: ${target} (${repo}, ${spec}), listed in deploy/apps.json`);
  }
  const report = await deploy(
    config,
    {
      dryRun: flag("--dry-run"),
      apply: flag("--apply"),
      expectSha: value("--expect-sha") || null,
      skipHeadCheck: flag("--skip-head-check"),
      allowDrop: keys(value("--allow-drop")),
      allowChange,
      setSecret: keys(value("--set-secret")),
      shareSecret: keys(value("--share-secret")),
      only: keys(value("--only")),
      // Defaults (12 x 10 s) stay those of a real deploy; tests and local dry runs may shorten the wait.
      ...(value("--health-attempts") ? { healthAttempts: Number(value("--health-attempts")) } : {}),
      ...(value("--health-delay-ms") ? { healthDelayMs: Number(value("--health-delay-ms")) } : {}),
    },
    { doctl: createDoctl(), secret: createSecretProvider({ product: config.product }), argv },
  );
  const out = process.env.GITHUB_OUTPUT;
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (out) appendFileSync(out, `app-id=${report.appId}\nprevious-deployment=${report.previous?.id ?? ""}\ndeployment=${report.deployment?.id ?? ""}\n`);
  if (summary) {
    appendFileSync(
      summary,
      `### krizaka-deploy ${report.app}${report.dryRun ? " (dry run)" : ""}\n\n${stepLines(report.steps)}\n\n\`\`\`\n${report.rollback}\n\`\`\`\n`,
    );
  }
}

const stepLines = (steps) => steps.map((s) => `- **${s.name}** ${s.detail}`).join("\n");

async function checkCommand({ value }) {
  const config = loadConfig(value("--config") ?? ".krizaka-deploy.json");
  await runChecks(config, { fetch: globalThis.fetch, step: (n, d) => console.log(d ? `${n}: ${d}` : n), sleepFn: (ms) => new Promise((r) => setTimeout(r, ms)) });
  return 0;
}

async function driftOne({ value, argv }) {
  await driftCommand(loadConfig(value("--config") ?? ".krizaka-deploy.json"), { doctl: createDoctl(), argv });
  return 0;
}

async function driftEvery() {
  const report = await driftAllCommand({ registry: registry(), doctl: createDoctl() });
  return report.drift.length ? 1 : 0;
}

/** Offline: one line per spec file; a refused file is named and the others are still read. */
function routesCommand({ rest }) {
  let failed = false;
  for (const file of rest.filter((a) => !a.startsWith("-"))) {
    try {
      console.log(`${file}: ${JSON.stringify(assertIngressRoutes(parseSpec(readFileSync(file, "utf8")), { label: file }))}`);
    } catch (error) {
      if (!(error instanceof GuardError)) throw error;
      console.error(error.message);
      failed = true;
    }
  }
  return failed ? 1 : 0;
}

/** Every command: `args` is what follows its name, `what` says what it does, `run` returns the exit code. */
export const COMMANDS = {
  deploy: {
    args: `${CONFIG} [--dry-run] [--apply] [--expect-sha <sha>] [--skip-head-check] [--allow-drop KEY,…] [--allow-change KEY,…] [--set-secret KEY,…] [--share-secret KEY,…] [--app <name>] [--only services/web,…] [--health-attempts n] [--health-delay-ms ms]`,
    what: "guards, then a deployment that must reach ACTIVE, then the live checks. --apply sends the spec file; --app (CI, deploy-spec-apply) refuses unless deploy/apps.json lists <name>, of the Krizaka team, with the configuration's spec, and lists every key of --allow-change for it; --only takes only these components from the file, the others stay as they run; --dry-run reads everything (guards, live spec, the file's merge, the live site) and changes nothing",
    run: deployCommand,
  },
  check: { args: CONFIG, what: "live checks only (health, robots/noindex, SEO family)", run: checkCommand },
  watch: { args: "[--grace 10] [--trigger] [--apps a,b]", what: "post-merge check: a merge to main must start a deployment within the grace period (exit 1 if not)", run: watchCommand },
  verify: { args: "--app <name> --sha <sha> [--grace 10] [--timeout 25]", what: "per-merge guard: the deployment caused by that commit must reach ACTIVE (exit 1 otherwise)", run: verifyCommand },
  routes: { args: "<spec.yaml>…", what: "offline: fails a spec that lists routes one by one (max 3 path rules per component)", run: routesCommand },
  drift: { args: CONFIG, what: "the repository's spec equals the live spec (read-only; exit 1 and the differences otherwise)", run: driftOne },
  "drift-all": { args: "", what: "every app of the team against its repository's spec (deploy/apps.json); report only", run: driftEvery },
};

export const usage = () =>
  [
    "usage: krizaka-deploy [command] [options]   (no command: deploy)",
    ...Object.entries(COMMANDS).map(([name, { args, what }]) => "  krizaka-deploy " + `${name} ${args}`.trim() + `\n      ${what}`),
    "Exit codes: 0 done · 1 a guard refused or a check failed · 2 usage.",
  ].join("\n");

/** @param {string[]} argv the arguments after the program's name @returns {Promise<number | undefined>} the exit code */
export async function main(argv) {
  const rest = [...argv];
  const command = rest[0] && !rest[0].startsWith("-") ? rest.shift() : "deploy";
  const flag = (name) => rest.includes(name);
  const value = (name) => {
    const i = rest.findIndex((a) => a === name || a.startsWith(`${name}=`));
    if (i < 0) return undefined;
    return rest[i].includes("=") ? rest[i].slice(name.length + 1) : rest[i + 1];
  };
  if (flag("--help") || !Object.hasOwn(COMMANDS, command)) {
    console.log(usage());
    return Object.hasOwn(COMMANDS, command) ? 0 : 2;
  }
  try {
    return await COMMANDS[command].run({ flag, value, rest, argv });
  } catch (error) {
    printError(error);
    return 1;
  }
}
