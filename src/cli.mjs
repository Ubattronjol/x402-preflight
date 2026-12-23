#!/usr/bin/env node
// Usage: node src/cli.mjs <url> [--account G...] [--max-usdc 0.05] [--json]
// Probes an x402 endpoint WITHOUT paying. Exit 0 = SAFE_TO_PAY, 1 = do not
// pay / not paywalled, 2 = usage error. JSON mode is meant for CI and agent
// tool loops.
import { probeEndpoint } from "./probe.mjs";

const args = process.argv.slice(2);
const url = args.find((a) => a.startsWith("http"));
const jsonOut = args.includes("--json");
const accountId = args[args.indexOf("--account") + 1]?.startsWith("G") ? args[args.indexOf("--account") + 1] : null;
const maxUsdc = Number(args[args.indexOf("--max-usdc") + 1]) || 0.05;
if (!url) {
  console.error("usage: node src/cli.mjs <url> [--account G...] [--max-usdc 0.05] [--json]");
  process.exit(2);
}

const report = await probeEndpoint(url, { accountId, maxUsdc });
if (jsonOut) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`${report.verdict}  ${url}  (HTTP ${report.httpStatus})`);
  for (const c of report.checks ?? []) console.log(`  ${c.ok ? "PASS" : "FAIL"}  ${c.id}: ${c.detail}`);
  if (report.detail) console.log(`  ${report.detail}`);
}
process.exit(report.verdict === "SAFE_TO_PAY" ? 0 : 1);
