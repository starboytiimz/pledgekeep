# PledgeKeep

**Peer-Verified Habit & Goal Accountability Staking App on Stellar Soroban**

PledgeKeep lets anyone stake USDC on a personal goal (fitness, study streak, shipping schedule), designate a trusted friend/referee to sign on-chain check-ins, and assign a forfeit recipient (charity or accountability buddy) if the goal is missed.

## Why Stellar & Soroban

- **No external oracle risk:** Your chosen referee attests check-ins directly via Soroban `require_auth()`.
- **Sub-cent transaction fees:** Makes $5–$50 consumer stakes and weekly check-ins practical.
- **Deterministic on-chain settlement:** Hit your required check-ins before the deadline to reclaim 100% of your stake; miss the deadline and anyone can trigger automatic forfeit payout to the beneficiary.

## Repository Structure

```text
pledgekeep/
├── contracts/pledgekeep/   # Rust Soroban smart contract (soroban-sdk 22)
└── web/                    # Consumer web app (Next.js / TypeScript)
```

## Quick Start

```bash
cargo test
cargo build --target wasm32-unknown-unknown --release
```

## License

MIT OR Apache-2.0
