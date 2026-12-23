// Pay an x402 endpoint on Stellar testnet ONLY after preflight says
// SAFE_TO_PAY. Usage: node src/pay.mjs <url> [--max-usdc 0.05]
// Secret: STELLAR_SECRET env, or ~/.config/stellar-hacks/testnet-secret.txt.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Horizon, Keypair } from "@stellar/stellar-sdk";
import { wrapFetchWithPaymentFromConfig, decodePaymentResponseHeader } from "@x402/fetch";
import { createEd25519Signer } from "@x402/stellar";
import { ExactStellarScheme } from "@x402/stellar/exact/client";
import { decodePaymentRequired, pickStellarRequirement, validateRequirement, summarize } from "./preflight.mjs";

const args = process.argv.slice(2);
const url = args.find((a) => a.startsWith("http"));
const maxUsdc = Number(args[args.indexOf("--max-usdc") + 1]) || 0.05;
if (!url) {
  console.error("usage: node src/pay.mjs <url> [--max-usdc 0.05]");
  process.exit(2);
}
const secret =
  process.env.STELLAR_SECRET ??
  readFileSync(join(homedir(), ".config/stellar-hacks/testnet-secret.txt"), "utf8").trim();
const payer = Keypair.fromSecret(secret).publicKey();

// 1. Preflight without paying.
const probe = await fetch(url);
if (probe.status !== 402) throw new Error(`expected HTTP 402, got ${probe.status}; refusing to pay`);
const req = pickStellarRequirement(decodePaymentRequired(probe.headers.get("payment-required")));
const checks = validateRequirement(req, { maxAmount: BigInt(Math.round(maxUsdc * 10_000_000)) });
const horizon = new Horizon.Server("https://horizon-testnet.stellar.org");
const account = await horizon.loadAccount(payer);
const usdc = account.balances.find((b) => b.asset_code === "USDC");
checks.push({
  id: "payer-usdc",
  ok: Boolean(usdc) && Number(usdc.balance) * 10_000_000 >= Number(req.amount ?? req.maxAmountRequired),
  detail: usdc ? `payer holds ${usdc.balance} testnet USDC` : "payer has no USDC trustline",
});
for (const c of checks) console.log(`  ${c.ok ? "PASS" : "FAIL"}  ${c.id}: ${c.detail}`);
const { verdict } = summarize(checks);
console.log(verdict);
if (verdict !== "SAFE_TO_PAY") process.exit(1);

// 2. Pay through the stock x402 client.
const signer = createEd25519Signer(secret, "stellar:testnet");
const fetchWithPayment = wrapFetchWithPaymentFromConfig(fetch, {
  schemes: [{ network: "stellar:*", client: new ExactStellarScheme(signer) }],
});
const res = await fetchWithPayment(url);
const header = res.headers.get("payment-response");
const settlement = header ? decodePaymentResponseHeader(header) : null;
console.log("HTTP", res.status, "settlement:", JSON.stringify(settlement));
const body = await res.text();
console.log("body preview:", body.slice(0, 200).replace(/\s+/g, " "));

// 3. Verify settlement on Horizon and record evidence (public data only).
if (settlement?.transaction) {
  const tx = await horizon.transactions().transaction(settlement.transaction).call();
  const ledger = typeof tx.ledger === "number" ? tx.ledger : tx.ledger_attr;
  console.log("on-chain successful:", tx.successful, "ledger:", ledger);
  const evidencePath = join(dirname(fileURLToPath(import.meta.url)), "..", "evidence.json");
  const evidence = existsSync(evidencePath) ? JSON.parse(readFileSync(evidencePath, "utf8")) : {};
  evidence.x402Settlement = {
    url,
    payer,
    transaction: settlement.transaction,
    explorer: `https://stellar.expert/explorer/testnet/tx/${settlement.transaction}`,
    successful: tx.successful,
    ledger,
    recordedAt: new Date().toISOString(),
  };
  writeFileSync(evidencePath, JSON.stringify(evidence, null, 2) + "\n");
}
