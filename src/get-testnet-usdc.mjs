// Swap testnet XLM -> testnet USDC via a strict-receive path payment,
// so the payer account can actually settle x402 challenges.
// Secret is read from ~/.config/stellar-hacks/ and never printed.
import { Keypair, Horizon, TransactionBuilder, Networks, Operation, Asset, BASE_FEE } from "@stellar/stellar-sdk";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { TESTNET_USDC } from "./constants.mjs";

const kp = Keypair.fromSecret(
  readFileSync(join(homedir(), ".config/stellar-hacks/testnet-secret.txt"), "utf8").trim(),
);
const horizon = new Horizon.Server("https://horizon-testnet.stellar.org");
const destAmount = process.argv[2] ?? "2";

const paths = await horizon.strictReceivePaths([Asset.native()], TESTNET_USDC, destAmount).call();
if (!paths.records.length) throw new Error("no XLM->USDC path on testnet order books");
const best = paths.records
  .filter((r) => r.source_asset_type === "native")
  .sort((a, b) => Number(a.source_amount) - Number(b.source_amount))[0];
if (!best) throw new Error("no native-XLM source path found");
console.log(`best path: pay ${best.source_amount} XLM for ${destAmount} USDC via ${best.path.length} hops`);
const sendMax = (Number(best.source_amount) * 1.05).toFixed(7);

const account = await horizon.loadAccount(kp.publicKey());
const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
  .addOperation(
    Operation.pathPaymentStrictReceive({
      sendAsset: Asset.native(),
      sendMax,
      destination: kp.publicKey(),
      destAsset: TESTNET_USDC,
      destAmount,
      path: best.path.map((p) =>
        p.asset_type === "native" ? Asset.native() : new Asset(p.asset_code, p.asset_issuer),
      ),
    }),
  )
  .setTimeout(120)
  .build();
tx.sign(kp);
const result = await horizon.submitTransaction(tx);
console.log("path payment tx:", result.hash);
const after = await horizon.loadAccount(kp.publicKey());
console.log("balances:", after.balances.map((b) => `${b.asset_code ?? "XLM"}=${b.balance}`).join(" "));
