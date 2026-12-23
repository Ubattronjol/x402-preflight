# x402 Preflight — Stellar Agent Payment Doctor

**Before your AI agent pays an x402 endpoint on Stellar, run preflight.**

x402 lets agents pay per HTTP request in USDC, but the failure modes are
opaque: the challenge hides in a base64 header, the asset is a `C…` contract
address, amounts are in smallest units, a missing trustline errors instead of
returning zero, and a facilitator may or may not sponsor the settlement fee.
Agents that pay blind can overpay, pay the wrong asset, or fail silently.

x402 Preflight probes an endpoint **without paying**, decodes the `402`
challenge, and returns a plain verdict — `SAFE_TO_PAY` or `DO_NOT_PAY` — with
one PASS/FAIL line per check:

- scheme is `exact`, network is `stellar:*`
- asset contract is a known SEP-41 USDC (testnet/pubnet allowlist)
- amount parses and is under your cap (`--max-usdc`)
- `payTo` is a valid Stellar address, timeout is sane
- whether the facilitator sponsors the settlement fee
- payer account actually holds a USDC trustline and enough balance

Only when every check passes does `pay` settle the payment through the stock
`@x402/stellar` + `@x402/fetch` client, then verify the settlement transaction
on Horizon and record the receipt.

![Demo: good endpoint passes, over-cap endpoint is rejected](docs/demo.gif)

| `SAFE_TO_PAY` — every check passes | `DO_NOT_PAY` — amount 100× over cap |
|---|---|
| ![SAFE_TO_PAY report](docs/ui-safe-to-pay.png) | ![DO_NOT_PAY report](docs/ui-do-not-pay.png) |

## Who it is for

Developers building agent-payment flows on Stellar (x402/MPP) who need a
preflight check in CI, in an agent's tool loop, or while debugging why a paid
endpoint will not settle.

## How to run

Requires Node.js 22+.

```bash
npm install
npm test                      # offline unit tests

# Probe without paying (uses Stellar's official x402 demo endpoint):
node src/cli.mjs https://stellar.org/x402-demo/api/protected/testnet \
  --account GDPTI332OSWTLZILW4VZ6DQREHBQLDMKP6ESDRQJI4ILD7EQD7C6BUVL

# Create your own funded testnet payer (secret stays in ~/.config, mode 600):
node src/setup-testnet.mjs
node src/get-testnet-usdc.mjs 2

# Pay only if preflight passes (0.01 testnet USDC for the demo endpoint):
node src/pay.mjs https://stellar.org/x402-demo/api/protected/testnet --max-usdc 0.05

# Local demo seller with deliberately broken modes + web UI report:
npm run seller    # http://localhost:4021/api/protected?mode=good
npm run ui        # http://localhost:4022
node src/cli.mjs "http://localhost:4021/api/protected?mode=over-cap" --json
```

Demo seller modes: `good`, `wrong-asset`, `over-cap`, `no-sponsor`
(warning only — payer needs XLM for the fee), `bad-timeout`, `bad-payto`,
`wrong-network`. Every broken mode must come back `DO_NOT_PAY` before any
money moves; `npm test` asserts exactly that. The demo seller does not verify
settlement on-chain (that is a facilitator's job in production) — the real
settlement proof is the official endpoint run in `evidence.json`.

CLI exit codes for CI / agent tool loops: `0` = `SAFE_TO_PAY`,
`1` = `DO_NOT_PAY` or not paywalled, `2` = usage error. `--json` prints the
full report (verdict, per-check PASS/FAIL, decoded challenge, payer state).

## On-chain evidence (Stellar testnet)

See [`evidence.json`](./evidence.json). Highlights from the first run
(15 Dec 2026):

- Payer account: `GDPTI332OSWTLZILW4VZ6DQREHBQLDMKP6ESDRQJI4ILD7EQD7C6BUVL`
- USDC trustline tx: `54edc5c4a0570f9cd0fbfba06492c6674d1d120a60e49cff48ba75a3c622ea94`
- XLM→USDC path payment tx: `3e89e6d7a030fba9e5860ca56d47d2aa87b93a5c8441fa96746d8d05457f4ce2`
- x402 settlement tx (0.01 USDC, fee sponsored):
  `50e031034ed872c08d80840cd42151351163355a58e7d0604c4d504b680f01db`

## Status / roadmap

Working today: challenge decoding, validation, payer checks, capped payment,
settlement verification, demo seller with seven modes (one good, six broken),
web UI report, JSON/exit-code output for CI and agent tool loops, 15 offline
tests, demo video (`docs/demo.mp4`, script in `docs/demo-script.txt`).
Honest limits: the demo seller does not verify settlement on-chain (a
facilitator's job in production); asset allowlist covers known SEP-41 USDC
contracts only. Next: public repo + DoraHacks submission.

Built for Stellar Hacks: Full Orbit (Dec 2026). Testnet only; never point
this at a mainnet key with a real balance without reviewing the cap logic.
