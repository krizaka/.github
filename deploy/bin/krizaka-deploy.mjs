#!/usr/bin/env node
// krizaka-deploy — one way to deploy a Krizaka app to DigitalOcean App Platform (krizaka/.github#113).
// The commands, their options and the exit codes: `krizaka-deploy --help` (the table of lib/cli.mjs).
import { main } from "../lib/cli.mjs";

const code = await main(process.argv.slice(2));
if (code !== undefined) process.exit(code);
