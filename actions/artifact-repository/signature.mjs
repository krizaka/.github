// Whether a file carries a detached signature made by one public key. gpg runs in a folder of its own, which holds that key only.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const GPG = "/usr/bin/gpg"; // where the runner has it: a fixed path, never the first gpg of PATH
const TIMEOUT_MS = 30_000;

/** `verify(file)`: true when `file.asc` is a good signature of `file` by the key in `publicKeyFile`. */
export function signatureCheck(publicKeyFile, command = GPG) {
  return (file) => {
    const home = mkdtempSync(join(tmpdir(), "keyring-"));
    const gpg = (...args) => spawnSync(command, ["--homedir", home, "--batch", "--no-autostart", ...args], { encoding: "utf8", timeout: TIMEOUT_MS });
    try {
      if (gpg("--import", publicKeyFile).status !== 0) throw new Error(`gpg cannot read the public key ${publicKeyFile}`);
      const { status, stdout } = gpg("--status-fd", "1", "--verify", `${file}.asc`, file);
      // GOODSIG only: an expired or revoked key answers EXPKEYSIG or REVKEYSIG, sometimes with the exit code 0.
      return status === 0 && stdout.includes("[GNUPG:] GOODSIG ");
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  };
}
