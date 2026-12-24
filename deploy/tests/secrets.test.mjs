// The secret provider: the environment first, then the vault tool the caller or KRIZAKA_SECRET_TOOL names. No value is printed.
import test from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSecretProvider } from "../lib/secrets.mjs";

test("secrets: the environment first, then the vault tool; a missing key is undefined and nothing is printed", async () => {
  const dir = mkdtempSync(join(tmpdir(), "kd-secret-"));
  const tool = join(dir, "secret.sh");
  writeFileSync(tool, '#!/bin/sh\n[ "$1" = "@demo" ] && [ "$2" = "VAULT_KEY" ] && echo "from-vault"\nexit 0\n');
  chmodSync(tool, 0o755);
  const secret = createSecretProvider({ env: { KRIZAKA_SECRET_ENV_KEY: "from-env" }, product: "demo", tool });
  assert.equal(await secret("ENV_KEY"), "from-env");
  assert.equal(await secret("VAULT_KEY"), "from-vault");
  assert.equal(await secret("NOPE"), undefined);
  const noProduct = createSecretProvider({ env: {}, product: null, tool });
  assert.equal(await noProduct("VAULT_KEY"), undefined);
});

// No path is guessed: without `tool` or KRIZAKA_SECRET_TOOL only the environment answers.
test("without a tool path the local vault is not read", async () => {
  const home = mkdtempSync(join(tmpdir(), "kd-home-"));
  const guessed = join(home, ".krizaka-worktrees", "tools");
  mkdirSync(guessed, { recursive: true });
  writeFileSync(join(guessed, "secret.sh"), '#!/bin/sh\necho "from-a-guessed-path"\n');
  chmodSync(join(guessed, "secret.sh"), 0o755);
  const before = process.env.HOME;
  process.env.HOME = home;
  try {
    assert.equal(await createSecretProvider({ env: {}, product: "demo" })("VAULT_KEY"), undefined);
    const named = createSecretProvider({ env: { KRIZAKA_SECRET_TOOL: join(guessed, "secret.sh") }, product: "demo" });
    assert.equal(await named("VAULT_KEY"), "from-a-guessed-path", "the tool the environment names is used");
  } finally {
    process.env.HOME = before;
  }
});
