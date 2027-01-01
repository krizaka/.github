/* What the contract tests of the reusable workflows read (krizaka-internal#8035). No YAML dependency: the file is read as text. */
import { readFileSync } from "node:fs";

/** The text of a workflow of this repository. */
export const workflow = (name) => readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), "utf8");

/** The inputs of a `workflow_call`, as { name: "type required default" }. */
export function inputsOf(text) {
  const block = text.slice(text.indexOf("\n    inputs:\n") + 13, text.indexOf("\n    secrets:\n"));
  const field = (body, name) => body.match(new RegExp(`^ {8}${name}: (.*)$`, "m"))?.[1] ?? "-";
  return Object.fromEntries(block.split(/^ {6}(?=[a-z])/m).slice(1).map((entry) => {
    const [name] = entry.split(":", 1);
    return [name, `${field(entry, "type")} ${field(entry, "required")} ${field(entry, "default")}`];
  }));
}

/** Whether the preflight step of a journeys workflow reads the input `access`. */
export const preflightReadsAccess = (text) =>
  text.slice(text.indexOf("- name: Preflight"), text.indexOf('journeys.mjs" preflight')).includes("ACCESS: ${{ inputs.access }}");
