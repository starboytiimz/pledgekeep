# PledgeKeep

PledgeKeep is a peer-attested commitment and escrow app on Stellar. It is for study partners and other peers who can agree on observable check-ins. The owner locks Testnet USDC against a goal, a designated referee records check-ins, and Soroban enforces the refund or forfeiture terms.

1. Connect Freighter on Stellar Testnet and lock a stake with a deadline and a check-in target.
2. Share the pledge ID with the referee, who opens it and signs each check-in.
3. If the referee records enough check-ins through the deadline, the owner can reclaim the stake.
4. If the goal is missed, any fee-paying account can trigger a transfer to the designated recipient after the deadline.

Stellar provides the asset and transaction receipts. Soroban applies the same authorization, deadline and payout rules regardless of which client submits the transaction. The peer still decides whether an off-chain check-in occurred.

## Run the review checks

Install Rust through rustup, Stellar CLI 30.0.1 and Node 22.23.5. The browser tests use installed Chrome or download Chromium. Run the command from the repository root. [Stellar CLI download](https://github.com/stellar/stellar-cli/releases/tag/v30.0.1)

```bash
./scripts/verify-all.sh
```

The command tests the contract, builds and exercises its optimized WebAssembly (WASM), and checks the app in a browser. [Evidence log](docs/EVIDENCE.md)

## Contract and asset

One Soroban contract stores the goal, deadline, parties, check-in count and status. Circle’s Testnet USDC Stellar Asset Contract holds the contract’s balance and executes transfers. The browser compares the deployed code hash with the reviewed WASM and derives the asset address from the issuer and Testnet passphrase. [Architecture](docs/ARCHITECTURE.md) · [Circle USDC addresses](https://developers.circle.com/stablecoins/usdc-contract-addresses)

## Try the live Testnet preview

Open the hosted HTTPS preview at **[https://starboytiimz.github.io/pledgekeep/](https://starboytiimz.github.io/pledgekeep/)** (built from `main` by GitHub Pages against verified Testnet contract `CCU7RN4Y3NETHIP5VEOOAYFPWUUQ22RBXK6HVYVM5PNUMB66LOPKK7ES`), or run locally:

```bash
cp web/.env.example web/.env.local
# Set NEXT_PUBLIC_PLEDGEKEEP_CONTRACT_ID and NEXT_PUBLIC_PLEDGEKEEP_WASM_HASH
# to the deployment address and the SHA-256 of the locally reviewed WASM.
npm --prefix web ci
npm --prefix web run dev
```

After connecting, the dashboard loads your pledge IDs and opens the latest pledge. Share the deployment and confirmed pledge ID with your referee. Referees and settlement callers can open a shared pledge ID. The owner reviews the terms before signing. The app waits for execution, reads the pledge again and checks the USDC transfer for custody and payouts. The Testnet guide covers deployment, funding and verification of both outcomes. [Testnet procedure](docs/DEPLOYMENT.md)

| Status | Scope |
|---|---|
| Implemented | Testnet Freighter integration, custody, referee check-ins, owner refunds, and permissionless forfeiture. |
| Tested locally | Native contract behavior, optimized WASM with an isolated Stellar Asset Contract, client transaction flow against an RPC test double, and real Chromium interactions with controlled Freighter and RPC transports. |
| Checked on Testnet | Circle USDC asset identity and decimal scale, verified deployment (`CCU7RN4Y3NETHIP5VEOOAYFPWUUQ22RBXK6HVYVM5PNUMB66LOPKK7ES`) matching the CI-tested WASM SHA-256, hosted HTTPS preview ([starboytiimz.github.io/pledgekeep](https://starboytiimz.github.io/pledgekeep/)), both four-account flagship scenarios (1 USDC refund and 2 USDC third-party forfeit, CLI-signed) and a live Varial (Freighter) browser-extension `create_pledge` receipt (Pledge `#3`), all independently verified. See [docs/EVIDENCE.md](docs/EVIDENCE.md#testnet-proof-status). |
| Unsupported | Mainnet, arbitrary assets, automatic settlement, dispute handling and browser signing for changes to existing terms. |

Accountability groups and commitment products also help peers follow through. PledgeKeep’s specific workflow lets a wallet owner commit their own Stellar USDC up front, then gives both parties public receipts for custody and settlement. [Comparison and proposed pilot](docs/PRODUCT_REVIEW.md)

See the [architecture](docs/ARCHITECTURE.md), [security model](docs/SECURITY.md), [known limitations](docs/KNOWN_LIMITATIONS.md), and [contributor guide](CONTRIBUTING.md).

[MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE).
