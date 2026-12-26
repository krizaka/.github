// What Maven staged for a release (`mvn deploy` into a local folder), read as modules, with the reasons to refuse it.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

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
    .map((entry) => described(relative(stage, join(entry.parentPath, entry.name))))
    .sort((a, b) => a.file.localeCompare(b.file));
}

const withoutComments = (xml) => xml.split("<!--").map((part, at) => (at === 0 ? part : part.slice(part.indexOf("-->") + 3))).join("");

/** The version a POM gives its project: its own, else its parent's; undefined when it says neither. */
export function pomVersion(xml) {
  const open = [];
  const texts = new Map();
  for (const piece of withoutComments(xml).split("<").slice(1)) {
    const [tag, text = ""] = piece.split(">");
    if (tag.startsWith("/")) open.pop();
    else if (!tag.startsWith("?") && !tag.endsWith("/")) {
      open.push(tag.split(/\s/)[0]);
      texts.set(open.join("/"), text.trim());
    }
  }
  return texts.get("project/version") ?? texts.get("project/parent/version");
}

/**
 * Why the module's POM shows another release than `version`, or null: a file signed for an older one keeps a good signature.
 * The limit: only the POM is read. A jar of an older release put beside a POM of this one is not seen; the stage is trusted for
 * that, since the job that signs builds it from the release's tag.
 */
function pomRefusal(stage, version, module) {
  const pom = `${module}/${version}/${module.split("/").at(-1)}-${version}.pom`;
  if (!existsSync(join(stage, pom))) return `no POM: ${pom}`;
  const written = pomVersion(readFileSync(join(stage, pom), "utf8"));
  return written === version ? null : `its POM says ${written ?? "no version"}: ${pom}`;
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
  if (version.endsWith("-SNAPSHOT")) throw new Error(`${version} is a snapshot: the repository holds releases only`);
  const built = builtFiles(stage);
  if (built.length === 0) throw new Error(`nothing is staged in ${stage}`);
  const modules = [...new Set(built.map((entry) => entry.module))];
  const wrongFiles = built.map((entry) => refusal(stage, version, verify, entry)).filter(Boolean);
  const refusals = wrongFiles.length > 0 ? wrongFiles : modules.map((module) => pomRefusal(stage, version, module)).filter(Boolean);
  if (refusals.length > 0) throw new Error(`the staged release is refused:\n${refusals.join("\n")}`);
  return { files: built.map((entry) => entry.file), modules };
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
