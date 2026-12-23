// Foundation proof: create/reuse a dedicated Stellar TESTNET account,
// fund it via Friendbot, add a testnet USDC trustline, and submit a
// memo payment. The secret is stored only in ~/.config/stellar-hacks/
// (mode 600) and is never printed or written into the repo.
import { Keypair, Horizon, TransactionBuilder, Networks, Operation, Asset, BASE_FEE, Memo } from "@stellar/stellar-sdk";
import { readFileSync, writeFileSync, existsSync, mkdirSync, chmodSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const SECRET_PATH = join(homedir(), ".config/stellar-hacks/testnet-secret.txt");
const EVIDENCE_PATH = join(dirname(fileURLToPath(import.meta.url)), "..", "evidence.json");
import { TESTNET_USDC, TESTNET_USDC_CONTRACT } from "./constants.mjs";

function loadOrCreateKeypair() {
  if (existsSync(SECRET_PATH)) return Keypair.fromSecret(readFileSync(SECRET_PATH, "utf8").trim());
  const kp = Keypair.random();
  mkdirSync(dirname(SECRET_PATH), { recursive: true, mode: 0o700 });
  writeFileSync(SECRET_PATH, kp.secret() + "\n", { mode: 0o600 });
  chmodSync(SECRET_PATH, 0o600);
  return kp;
}

const horizon = new Horizon.Server("https://horizon-testnet.stellar.org");
const kp = loadOrCreateKeypair();
const publicKey = kp.publicKey();
console.log("testnet account:", publicKey);

let account;
try {
  account = await horizon.loadAccount(publicKey);
  console.log("account already funded");
} catch {
  const res = await fetch(`https://friendbot.stellar.org?addr=${encodeURIComponent(publicKey)}`);
  if (!res.ok) throw new Error(`friendbot failed: HTTP ${res.status}`);
  const body = await res.json();
  console.log("friendbot funded, tx:", body.hash);
  account = await horizon.loadAccount(publicKey);
}

const hasTrustline = account.balances.some(
  (b) => b.asset_code === "USDC" && b.asset_issuer === TESTNET_USDC.getIssuer(),
);
let trustlineTx = null;
if (!hasTrustline) {
  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.changeTrust({ asset: TESTNET_USDC }))
    .setTimeout(120)
    .build();
  tx.sign(kp);
  const result = await horizon.submitTransaction(tx);
  trustlineTx = result.hash;
  console.log("USDC trustline added, tx:", trustlineTx);
  account = await horizon.loadAccount(publicKey);
} else {
  console.log("USDC trustline already present");
}

// Proof payment: 1 stroop to self with a project memo.
const proofTx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
  .addOperation(Operation.payment({ destination: publicKey, asset: Asset.native(), amount: "0.0000001" }))
  .addMemo(Memo.text("x402-preflight genesis"))
  .setTimeout(120)
  .build();
proofTx.sign(kp);
const proof = await horizon.submitTransaction(proofTx);
console.log("proof payment tx:", proof.hash, "ledger:", proof.ledger);

account = await horizon.loadAccount(publicKey);
const evidence = {
  network: "stellar:testnet",
  account: publicKey,
  explorerAccount: `https://stellar.expert/explorer/testnet/account/${publicKey}`,
  proofTx: proof.hash,
  proofTxExplorer: `https://stellar.expert/explorer/testnet/tx/${proof.hash}`,
  ledger: proof.ledger,
  trustlineTx,
  usdcIssuer: TESTNET_USDC.getIssuer(),
  usdcContract: TESTNET_USDC_CONTRACT,
  balances: account.balances.map((b) => ({ asset: b.asset_code ?? "XLM", balance: b.balance })),
  recordedAt: new Date().toISOString(),
};
writeFileSync(EVIDENCE_PATH, JSON.stringify(evidence, null, 2) + "\n");
console.log("evidence written to evidence.json");
