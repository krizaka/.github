// The artifact repository as an S3-compatible bucket, through the aws command line of the runner.
import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";

const REGION = "us-east-1"; // S3-compatible stores name their region in the endpoint and expect this one in the signature.
const TIMEOUT_MS = 300_000;
const LARGEST_ANSWER = 64 * 1024 * 1024;

const runAws = async (args, env) => {
  const { stdout } = await promisify(execFile)("aws", args, { env: { ...process.env, ...env }, encoding: "utf8", timeout: TIMEOUT_MS, maxBuffer: LARGEST_ANSWER });
  return stdout;
};

/** `https://<bucket>.<endpoint>/<folder>/`, the public address, says where to write: { bucket, endpoint, prefix }. */
export function targetOf(publicUrl) {
  const { protocol, host, pathname } = new URL(publicUrl);
  if (protocol !== "https:") throw new Error(`the artifact repository must be https: ${publicUrl}`);
  const prefix = pathname.slice(1).replace(/\/?$/, "/");
  if (prefix === "/") throw new Error(`the artifact repository must be a folder of its bucket: ${publicUrl}`);
  const dot = host.indexOf(".");
  return { bucket: host.slice(0, dot), endpoint: `https://${host.slice(dot + 1)}`, prefix };
}

/** The store of `target`: { list, read, upload } over keys relative to its folder. */
export function awsStore({ bucket, endpoint, prefix }, { accessKeyId, secretAccessKey }, run = runAws) {
  const env = {
    AWS_ACCESS_KEY_ID: accessKeyId,
    AWS_SECRET_ACCESS_KEY: secretAccessKey,
    AWS_REGION: REGION,
    AWS_RETRY_MODE: "standard",
    AWS_MAX_ATTEMPTS: "5",
    // Newer aws versions add a checksum trailer S3-compatible stores may refuse; every file is read back and compared anyway.
    AWS_REQUEST_CHECKSUM_CALCULATION: "when_required",
    AWS_RESPONSE_CHECKSUM_VALIDATION: "when_required",
  };
  const aws = (...args) => run([...args, "--endpoint-url", endpoint], env);
  const address = (key) => `s3://${bucket}/${prefix}${key}`;
  return {
    /** The version folders and the files directly under a module. */
    async list(module) {
      const folder = `${prefix}${module}/`;
      const answer = await aws("s3api", "list-objects-v2", "--bucket", bucket, "--prefix", folder, "--delimiter", "/", "--output", "json");
      const { CommonPrefixes, Contents } = answer.trim() ? JSON.parse(answer) : {};
      return {
        versions: (CommonPrefixes ?? []).map(({ Prefix }) => Prefix.slice(folder.length, -1)),
        files: (Contents ?? []).map(({ Key }) => Key.slice(folder.length)),
      };
    },
    read: (key) => aws("s3", "cp", address(key), "-"),
    async upload(folder, keys) {
      for (const key of keys) await aws("s3", "cp", join(folder, key), address(key), "--acl", "public-read", "--only-show-errors");
    },
  };
}
