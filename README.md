# PledgeKeep

Peer-Verified Habit & Goal Accountability Staking App on Stellar Soroban.

## Overview

PledgeKeep locks USDC behind a personal goal with a chosen peer referee and a forfeit charity/friend address. Complete the required referee-attested check-ins before the deadline to reclaim 100% of your stake; miss the deadline and anyone can trigger permissionless settlement to the forfeit recipient.

### Smart Contract (`contracts/pledgekeep` — `soroban-sdk 29.0.1`)
- **Pledge Lifecycle:** `create_pledge`, `record_checkin`, `record_checkin_with_proof` (SHA-256 off-chain proof hash), `claim_refund`, `settle_forfeit`, `cancel_unstarted_pledge`.
- **Management & Queries:** `extend_deadline`, `update_referee` (prevents self-refereeing), `update_forfeit_recipient`, `get_pledge`, `list_owner_pledges`, `owner_pledge_count`, `remaining_checkins`, `is_active`, `is_forfeitable`, `total_pledges`.
- **Typed Events & Auth Tests:** Emits modern `#[contractevent]` records across all state transitions and includes 10 Soroban host tests with 3 explicit `require_auth()` authorization-failure panic tests (`record_checkin`, `claim_refund`, `update_referee`).

### Web Consumer App (`web/` — Next.js 15 / React 19 / TypeScript)
- Interactive multi-tab UI (`Live Streak Tracker`, `Create Pledge`, `Referee Portal`, `Receipts`) with live progress bars, Freighter wallet XDR signing (`web/src/lib/wallet.ts`), `@stellar/stellar-sdk` Soroban RPC simulation & transaction submission (`web/src/lib/soroban.ts`), and Stellar Expert Testnet links.

## Build, Test & Verify

Run the complete single-command verification script (Rust contract tests, optimized `stellar contract build` WASM compilation, and Node web tests):

```bash
./scripts/verify-all.sh
```

### Deploy to Stellar Testnet

```bash
cp web/.env.example web/.env.local
STELLAR_SOURCE=alice ./scripts/deploy-testnet.sh
# Paste the printed Contract ID into web/.env.local (NEXT_PUBLIC_PLEDGEKEEP_CONTRACT_ID)
cd web && npm install && npm run dev
```

## License

Apache-2.0 OR MIT
