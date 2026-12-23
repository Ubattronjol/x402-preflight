#!/usr/bin/env node
// Demo x402 seller with deliberately broken configurations, so the preflight
// doctor can be shown catching each failure before any money moves.
//
//   node src/seller.mjs [--port 4021]
//   GET /api/protected?mode=good|wrong-asset|over-cap|no-sponsor|bad-timeout|bad-payto|wrong-network
//
// Without a payment header it answers HTTP 402 with a base64
// `payment-required` challenge, exactly like a real x402 endpoint. With a
// `payment-signature` header it returns the protected payload. NOTE: this
// demo seller does NOT verify settlement on-chain (that is the facilitator's
// job in production); it exists to exercise the preflight checks locally.
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

export const SELLER_MODES = ["good", "wrong-asset", "over-cap", "no-sponsor", "bad-timeout", "bad-payto", "wrong-network"];

const TESTNET_USDC_CONTRACT = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
// Demo payTo: the project's own testnet account (public address only).
const DEMO_PAY_TO = "GDPTI332OSWTLZILW4VZ6DQREHBQLDMKP6ESDRQJI4ILD7EQD7C6BUVL";

export function challengeForMode(mode, resourceUrl) {
  const req = {
    scheme: "exact",
    network: "stellar:testnet",
    amount: "100000", // 0.01 USDC in smallest units (7 decimals)
    asset: TESTNET_USDC_CONTRACT,
    payTo: DEMO_PAY_TO,
    maxTimeoutSeconds: 300,
    extra: { areFeesSponsored: true },
  };
  switch (mode) {
    case "good":
      break;
    case "wrong-asset":
      // Plausible-looking SEP-41 contract that is not the known USDC.
      req.asset = "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4";
      break;
    case "over-cap":
      req.amount = "50000000"; // 5 USDC, far above a 0.05 cap
      break;
    case "no-sponsor":
      req.extra = { areFeesSponsored: false };
      break;
    case "bad-timeout":
      req.maxTimeoutSeconds = 2; // impossible to settle in time
      break;
    case "bad-payto":
      req.payTo = "not-a-stellar-address";
      break;
    case "wrong-network":
      req.network = "eip155:8453"; // Base, not Stellar
      break;
    default:
      return null;
  }
  return { x402Version: 2, resource: { url: resourceUrl, description: `demo seller (${mode})` }, accepts: [req] };
}

export function createSellerServer() {
  return createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ seller: "x402-preflight demo seller", modes: SELLER_MODES, usage: "/api/protected?mode=good" }, null, 2));
      return;
    }
    if (url.pathname !== "/api/protected") {
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "not found" }));
      return;
    }
    const mode = url.searchParams.get("mode") ?? "good";
    const challenge = challengeForMode(mode, url.toString());
    if (!challenge) {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: `unknown mode, use one of: ${SELLER_MODES.join(", ")}` }));
      return;
    }
    if (req.headers["payment-signature"]) {
      // Demo only: a production seller verifies settlement via its facilitator.
      const settlement = { success: true, network: "stellar:testnet", payer: "demo", transaction: "" };
      res.writeHead(200, {
        "content-type": "application/json",
        "payment-response": Buffer.from(JSON.stringify(settlement)).toString("base64"),
      });
      res.end(JSON.stringify({ paid: true, mode, data: "the protected payload your agent wanted" }));
      return;
    }
    res.writeHead(402, {
      "content-type": "application/json",
      "payment-required": Buffer.from(JSON.stringify(challenge)).toString("base64"),
    });
    res.end(JSON.stringify({ error: "payment required", mode }));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const portArg = process.argv.indexOf("--port");
  const port = portArg >= 0 ? Number(process.argv[portArg + 1]) : 4021;
  createSellerServer().listen(port, () => {
    console.log(`demo seller on http://localhost:${port}/api/protected?mode=good`);
    console.log(`modes: ${SELLER_MODES.join(", ")}`);
  });
}
