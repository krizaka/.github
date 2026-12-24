#!/usr/bin/env node
/* Probe what can be checked from outside for the Dev preview bar (docs/standards/dev-preview.md).
   Usage: node scripts/dev-preview-probe.mjs <product|all> [--json]
   Needs Node 20+ and an authenticated `gh` (alerts, CI). Prints no secret: it never reads credentials. */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { loadRegistry } from "./products.mjs";

/** What only this probe knows of a dev site: where sign-up is refused, and the host of its operator console when it has one. */
const SITES = {
  sovkora: { signup: ["/api/auth/register"], admin: "admin.sovkora.com" },
  verikora: { signup: ["/api/auth/sign-up"], admin: "admin.verikora.com" },
  folioviv: { signup: ["/api/auth/sign-up"], admin: "admin.folioviv.com" },
  kridoc: { signup: ["/api/auth/sign-up"] },
};

/** The probed products: the apps of the org profile (profile/products.json: dev host, health path), with the repositories of the registry (products.json). */
function probedProducts() {
  const profile = JSON.parse(readFileSync(new URL("../profile/products.json", import.meta.url), "utf8"));
  const registry = loadRegistry().products;
  return Object.fromEntries(
    profile.order.map((id) => {
      const known = registry.find((p) => p.id === id);
      if (!known) throw new Error(`${id} is in profile/products.json but not in products.json`);
      const site = profile.products[id];
      return [id, { host: site.dev.host, health: profile.healthPath, signup: SITES[id]?.signup ?? [], admin: SITES[id]?.admin, repos: known.repos.map((r) => r.name), ci: site.repo }];
    }),
  );
}
export const PRODUCTS = probedProducts();

/** Count the alerts that block `security.alerts`: CodeQL high/critical, Dependabot high/critical, any secret alert. */
export function blockingAlerts({ codeql = [], dependabot = [], secrets = [] }) {
  const hi = (s) => s === "high" || s === "critical";
  return {
    codeql: codeql.filter((a) => a.tool?.name === "CodeQL" && hi(a.rule?.security_severity_level)).length,
    dependabot: dependabot.filter((a) => hi(a.security_advisory?.severity)).length,
    secrets: secrets.length,
  };
}

/** GET a GitHub API list (paginated) with the authenticated `gh`; [] when the endpoint is closed to us. */
const gh = (path, jq = ".[]", paginate = true) => {
  try {
    const out = execFileSync("gh", ["api", ...(paginate ? ["--paginate"] : []), path, "--jq", jq], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return out.split("\n").filter(Boolean).map((l) => JSON.parse(l));
  } catch {
    return [];
  }
};

async function status(url, init) {
  try {
    return (await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(20000), ...init })).status;
  } catch {
    return 0;
  }
}

/** Sign-up is closed: every sign-up endpoint answers 403. */
async function signupClosed(p, base) {
  if (p.signup.length === 0) return { ok: false, note: "no sign-up endpoint known: prove it by a test" };
  const body = JSON.stringify({ email: "probe@example.invalid", password: "Aa1!" + "probe".repeat(2), username: "probe" });
  const codes = await Promise.all(p.signup.map((s) => status(base + s, { method: "POST", headers: { "content-type": "application/json" }, body })));
  return { ok: codes.every((c) => c === 403), note: `POST ${p.signup.join(",")} -> ${codes.join(",")}` };
}

export async function probe(id) {
  const p = PRODUCTS[id];
  const r = {};
  const base = `https://${p.host}`;
  const home = await fetch(base + "/", { redirect: "follow", signal: AbortSignal.timeout(20000) }).catch(() => null);
  const html = home ? await home.text() : "";
  const health = (await status(base + p.health)) === 200;
  r["site.healthy"] = { ok: Boolean(home?.ok) && health && /v\d+\.\d+\.\d+/.test(html), note: `home ${home?.status}, health ${health}, version ${/v\d+\.\d+\.\d+[^<"\s]*/.exec(html)?.[0] ?? "none"}` };
  r["ui.krizaka-ui (one footer)"] = { ok: (html.match(/<footer/g) ?? []).length === 1, note: `${(html.match(/<footer/g) ?? []).length} <footer>` };
  r["site.signup-closed"] = await signupClosed(p, base);
  if (p.admin) {
    const robots = await (await fetch(`https://${p.admin}/robots.txt`, { signal: AbortSignal.timeout(20000) }).catch(() => null))?.text();
    const head = await fetch(`https://${p.admin}/`, { redirect: "manual", signal: AbortSignal.timeout(20000) }).catch(() => null);
    r["admin.noindex"] = { ok: /Disallow:\s*\/\s*$/m.test(robots ?? "") && /noindex/.test(head?.headers.get("x-robots-tag") ?? ""), note: "robots Disallow / and X-Robots-Tag" };
  }
  const alerts = { codeql: [], dependabot: [], secrets: [] };
  for (const repo of p.repos) {
    alerts.codeql.push(...gh(`repos/krizaka/${repo}/code-scanning/alerts?state=open&per_page=100`));
    alerts.dependabot.push(...gh(`repos/krizaka/${repo}/dependabot/alerts?state=open&per_page=100`));
    alerts.secrets.push(...gh(`repos/krizaka/${repo}/secret-scanning/alerts?state=open`));
  }
  const b = blockingAlerts(alerts);
  r["security.alerts"] = { ok: b.codeql + b.dependabot + b.secrets === 0, note: `codeql high ${b.codeql}, dependabot high ${b.dependabot}, secrets ${b.secrets} over ${p.repos.length} repos` };
  const runs = gh(`repos/krizaka/${p.ci}/actions/runs?branch=main&per_page=40`, ".workflow_runs[]|{name,conclusion}", false).filter((x) => x.conclusion && /^(CI|Continuous Integration)$/.test(x.name));
  r["quality.ci-green"] = { ok: runs[0]?.conclusion === "success", note: `latest ${runs[0]?.conclusion ?? "none"}` };
  return r;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { json: { type: "boolean", default: false } } });
  if (positionals.length > 1) throw new Error(`one product, or all: ${positionals.join(" ")}`);
  const target = positionals[0] ?? "all";
  const ids = target === "all" ? Object.keys(PRODUCTS) : [target];
  const all = {};
  for (const id of ids) {
    if (!PRODUCTS[id]) throw new Error(`unknown product ${id}`);
    all[id] = await probe(id);
  }
  if (values.json) console.log(JSON.stringify(all, null, 2));
  else for (const [id, r] of Object.entries(all)) for (const [k, v] of Object.entries(r)) console.log(`${v.ok ? "ok " : "GAP"} ${id} ${k} — ${v.note}`);
}
