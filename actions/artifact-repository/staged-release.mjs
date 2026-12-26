// What Maven staged for a release (`mvn deploy` into a local folder), read as modules, with the reasons to refuse it.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const GROUP = "com.krizaka";
const GROUP_FOLDER = `${GROUP.replaceAll(".", "/")}/`;
const METADATA = "maven-metadata.xml";
const CHECKSUMS = ["md5", "sha1", "sha256", "sha512"];
const SIDECARS = [".asc", ...CHECKSUMS.map((algorithm) => `.${algorithm}`)];

const isSidecar = (file) => SIDECARS.some((suffix) => file.endsWith(suffix));

const digest = (algorithm, bytes) => createHash(algorithm).update(bytes).digest("hex");
export const sha256 = (bytes) => digest("sha256", bytes);

/** One staged file: `com/krizaka/a/1.2.3/a-1.2.3.jar` is of module `com/krizaka/a`, version `1.2.3`. */
function described(file) {
  const parts = file.split("/");
  return { file, module: parts.slice(0, -2).join("/"), version: parts.at(-2) };
}

/** The files Maven built, without its checksums, signatures and metadata: { file, module, version } each. */
function builtFiles(stage) {
  return readdirSync(stage, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !isSidecar(entry.name) && entry.name !== METADATA)
    .map((entry) => described(join(entry.parentPath, entry.name).slice(stage.length + 1)))
    .sort((a, b) => a.file.localeCompare(b.file));
}

/** Why one staged file may not be published, or null. */
function refusal(stage, version, verify, { file, version: staged }) {
  if (!file.startsWith(GROUP_FOLDER)) return `outside ${GROUP}: ${file}`;
  if (staged !== version) return `another version than ${version}: ${file}`;
  if (!existsSync(join(stage, `${file}.asc`))) return `not signed: ${file}`;
  return verify(join(stage, file)) ? null : `signature refused: ${file}`;
}

/** The files and modules of the release staged in `stage`; throws with every reason when one file may not be published. */
export function readRelease({ stage, version, verify }) {
  const built = builtFiles(stage);
  if (built.length === 0) throw new Error(`nothing is staged in ${stage}`);
  const refusals = built.map((entry) => refusal(stage, version, verify, entry)).filter(Boolean);
  if (refusals.length > 0) throw new Error(`the staged release is refused:\n${refusals.join("\n")}`);
  return { files: built.map((entry) => entry.file), modules: [...new Set(built.map((entry) => entry.module))] };
}

/** Writes the four checksums beside `file` of `stage`; returns the names written. */
export function writeChecksums(stage, file) {
  const bytes = readFileSync(join(stage, file));
  return CHECKSUMS.map((algorithm) => {
    writeFileSync(join(stage, `${file}.${algorithm}`), digest(algorithm, bytes));
    return `${file}.${algorithm}`;
  });
}

export const metadataFile = (module) => `${module}/${METADATA}`;

/** `com/krizaka/a` as Maven coordinates. */
export function coordinatesOf(module) {
  const parts = module.split("/");
  return { groupId: parts.slice(0, -1).join("."), artifactId: parts.at(-1) };
}
