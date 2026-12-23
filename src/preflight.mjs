// Core checks for an x402 payment challenge on Stellar.
// Pure functions where possible so judges can run the unit tests offline.

export const KNOWN_ASSETS = {
  "stellar:testnet": {
    // SEP-41 contract for testnet USDC (Stellar developer docs).
    CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA: { code: "USDC", decimals: 7 },
  },
  "stellar:pubnet": {
    CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75: { code: "USDC", decimals: 7 },
  },
};

export function decodePaymentRequired(headerValue) {
  if (!headerValue) throw new Error("missing payment-required header");
  let json;
  try {
    json = JSON.parse(Buffer.from(headerValue, "base64").toString("utf8"));
  } catch {
    // Some servers send raw JSON instead of base64.
    json = JSON.parse(headerValue);
  }
  if (!Array.isArray(json.accepts) || json.accepts.length === 0) {
    throw new Error("payment-required has no accepts[] entries");
  }
  return json;
}

export function pickStellarRequirement(challenge, network = "stellar:testnet") {
  return (
    challenge.accepts.find((a) => a.network === network) ??
    challenge.accepts.find((a) => typeof a.network === "string" && a.network.startsWith("stellar:")) ??
    null
  );
}

// Returns a list of checks: {id, ok, detail}. ok=false means "do not pay".
export function validateRequirement(req, { maxAmount = 500_000n } = {}) {
  const checks = [];
  const add = (id, ok, detail) => checks.push({ id, ok, detail });
  if (!req) {
    add("stellar-accept", false, "server does not accept payment on Stellar");
    return checks;
  }
  add("scheme", req.scheme === "exact", `scheme=${req.scheme ?? "?"} (expected exact)`);
  add(
    "network",
    typeof req.network === "string" && req.network.startsWith("stellar:"),
    `network=${req.network ?? "?"}`,
  );
  const asset = KNOWN_ASSETS[req.network]?.[req.asset];
  add(
    "asset-known",
    Boolean(asset),
    asset ? `asset=${asset.code} contract ${req.asset}` : `unknown asset contract ${req.asset ?? "?"}`,
  );
  const rawAmount = req.amount ?? req.maxAmountRequired;
  let amount = null;
  try {
    amount = BigInt(rawAmount);
  } catch {
    /* handled below */
  }
  add(
    "amount",
    amount !== null && amount > 0n && amount <= maxAmount,
    amount === null
      ? `unparsable amount ${rawAmount ?? "?"}`
      : `amount=${amount} smallest units (cap ${maxAmount})`,
  );
  add(
    "pay-to",
    typeof req.payTo === "string" && /^[GC][A-Z2-7]{55}$/.test(req.payTo),
    `payTo=${req.payTo ?? "?"}`,
  );
  const timeout = Number(req.maxTimeoutSeconds ?? 0);
  add("timeout", timeout >= 10 && timeout <= 3600, `maxTimeoutSeconds=${req.maxTimeoutSeconds ?? "?"}`);
  add(
    "fee-sponsored",
    req.extra?.areFeesSponsored === true,
    req.extra?.areFeesSponsored === true
      ? "facilitator sponsors the settlement fee"
      : "fees NOT sponsored: payer also needs XLM for the settlement fee",
  );
  return checks;
}

export function summarize(checks) {
  const failed = checks.filter((c) => !c.ok && c.id !== "fee-sponsored");
  return { verdict: failed.length === 0 ? "SAFE_TO_PAY" : "DO_NOT_PAY", failed: failed.map((c) => c.id) };
}
