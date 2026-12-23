import { test } from "node:test";
import assert from "node:assert/strict";
import { decodePaymentRequired, pickStellarRequirement, validateRequirement, summarize } from "../src/preflight.mjs";

const good = {
  scheme: "exact",
  network: "stellar:testnet",
  amount: "100000",
  asset: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  payTo: "GDPTI332OSWTLZILW4VZ6DQREHBQLDMKP6ESDRQJI4ILD7EQD7C6BUVL",
  maxTimeoutSeconds: 60,
  extra: { areFeesSponsored: true },
};

test("decodes base64 payment-required header", () => {
  const header = Buffer.from(JSON.stringify({ x402Version: 2, accepts: [good] })).toString("base64");
  const challenge = decodePaymentRequired(header);
  assert.equal(pickStellarRequirement(challenge).network, "stellar:testnet");
});

test("valid requirement is SAFE_TO_PAY", () => {
  assert.equal(summarize(validateRequirement(good)).verdict, "SAFE_TO_PAY");
});

test("amount above cap is DO_NOT_PAY", () => {
  const checks = validateRequirement({ ...good, amount: "99999999" });
  assert.equal(summarize(checks).verdict, "DO_NOT_PAY");
});

test("unknown asset contract is DO_NOT_PAY", () => {
  const checks = validateRequirement({ ...good, asset: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4" });
  assert.equal(summarize(checks).verdict, "DO_NOT_PAY");
});

test("no stellar accept entry is DO_NOT_PAY", () => {
  assert.equal(pickStellarRequirement({ accepts: [{ network: "eip155:8453" }] }), null);
  assert.equal(summarize(validateRequirement(null)).verdict, "DO_NOT_PAY");
});
