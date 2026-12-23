import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createSellerServer, SELLER_MODES } from "../src/seller.mjs";
import { createUiServer } from "../src/ui.mjs";
import { probeEndpoint } from "../src/probe.mjs";

let seller, ui, sellerBase, uiBase;

before(async () => {
  seller = createSellerServer();
  ui = createUiServer();
  await Promise.all([
    new Promise((r) => seller.listen(0, r)),
    new Promise((r) => ui.listen(0, r)),
  ]);
  sellerBase = `http://127.0.0.1:${seller.address().port}`;
  uiBase = `http://127.0.0.1:${ui.address().port}`;
});

after(() => {
  seller.close();
  ui.close();
});

const EXPECTED = {
  good: "SAFE_TO_PAY",
  "wrong-asset": "DO_NOT_PAY",
  "over-cap": "DO_NOT_PAY",
  "no-sponsor": "SAFE_TO_PAY", // warning only: payer needs XLM for the fee
  "bad-timeout": "DO_NOT_PAY",
  "bad-payto": "DO_NOT_PAY",
  "wrong-network": "DO_NOT_PAY",
};

for (const mode of SELLER_MODES) {
  test(`demo seller mode=${mode} -> ${EXPECTED[mode]}`, async () => {
    const report = await probeEndpoint(`${sellerBase}/api/protected?mode=${mode}`, { maxUsdc: 0.05 });
    assert.equal(report.httpStatus, 402);
    assert.equal(report.verdict, EXPECTED[mode], JSON.stringify(report.checks));
  });
}

test("no-sponsor mode fails only the fee-sponsored warning check", async () => {
  const report = await probeEndpoint(`${sellerBase}/api/protected?mode=no-sponsor`, { maxUsdc: 0.05 });
  const failed = report.checks.filter((c) => !c.ok).map((c) => c.id);
  assert.deepEqual(failed, ["fee-sponsored"]);
});

test("seller returns the payload once a payment header is present", async () => {
  const res = await fetch(`${sellerBase}/api/protected?mode=good`, {
    headers: { "payment-signature": "demo" },
  });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).paid, true);
});

test("UI serves the page and the same verdict as the probe", async () => {
  const page = await (await fetch(`${uiBase}/`)).text();
  assert.match(page, /x402 Preflight/);
  const q = new URLSearchParams({ url: `${sellerBase}/api/protected?mode=over-cap`, maxUsdc: "0.05" });
  const report = await (await fetch(`${uiBase}/api/preflight?${q}`)).json();
  assert.equal(report.verdict, "DO_NOT_PAY");
  assert.ok(report.failed.includes("amount"));
});
