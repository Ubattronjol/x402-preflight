// Shared probe: fetch an x402 endpoint WITHOUT paying, validate the 402
// challenge, optionally check the payer's trustline/balance on Horizon.
// Used by the CLI and the web UI so both report identical verdicts.
import { Horizon } from "@stellar/stellar-sdk";
import { decodePaymentRequired, pickStellarRequirement, validateRequirement, summarize } from "./preflight.mjs";

export async function probeEndpoint(url, { accountId = null, maxUsdc = 0.05 } = {}) {
  const res = await fetch(url, { redirect: "follow" });
  const report = { url, httpStatus: res.status, checkedAt: new Date().toISOString() };
  if (res.status !== 402) {
    report.verdict = "NOT_PAYWALLED";
    report.detail = `expected HTTP 402, got ${res.status}`;
    report.checks = [];
    return report;
  }
  const challenge = decodePaymentRequired(res.headers.get("payment-required"));
  const req = pickStellarRequirement(challenge);
  report.challenge = { x402Version: challenge.x402Version, resource: challenge.resource ?? null, requirement: req };
  report.checks = validateRequirement(req, { maxAmount: BigInt(Math.round(maxUsdc * 10_000_000)) });
  if (accountId) {
    const horizon = new Horizon.Server("https://horizon-testnet.stellar.org");
    try {
      const account = await horizon.loadAccount(accountId);
      const usdc = account.balances.find((b) => b.asset_code === "USDC");
      report.payer = {
        account: accountId,
        xlm: account.balances.find((b) => b.asset_type === "native")?.balance ?? "0",
        usdcTrustline: Boolean(usdc),
        usdcBalance: usdc?.balance ?? null,
      };
      report.checks.push({
        id: "payer-usdc",
        ok: Boolean(usdc) && Number(usdc.balance) * 10_000_000 >= Number(req?.amount ?? req?.maxAmountRequired ?? 0),
        detail: usdc ? `payer holds ${usdc.balance} testnet USDC` : "payer has no USDC trustline",
      });
    } catch (e) {
      report.checks.push({ id: "payer-usdc", ok: false, detail: `account lookup failed: ${e.message}` });
    }
  }
  Object.assign(report, summarize(report.checks));
  return report;
}
