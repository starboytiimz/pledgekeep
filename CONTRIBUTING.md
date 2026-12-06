# Contributing to PledgeKeep

Install Rust through rustup, Stellar CLI 28.1.0, and Node 22.23.5. The repository selects Rust 1.95.0, rustfmt, Clippy and the WASM target. Run the same checks as CI before proposing a change.

```bash
./scripts/verify-all.sh
```

For a contract change, include the expected authorization tree, ledger deadline behavior, and token balance changes. Test both economic outcomes and failed payouts if your change can affect custody. For a client change, distinguish wallet approval, RPC submission, execution success and the verified state shown to the user. [Architecture](docs/ARCHITECTURE.md) · [Verification](docs/EVIDENCE.md)

Keep keys and personal evidence outside the repository. For a Testnet receipt, include the source revision, network, relevant public addresses and the deployed WASM hash. Follow the [Testnet procedure](docs/DEPLOYMENT.md) so another person can inspect the same outcome.

## Useful next contributions

| Task | Scope and acceptance criteria |
|---|---|
| Pending transactions across tabs | In `web/src/app/page.tsx` and `web/tests/dashboard.test.mjs`, exercise simultaneous signing attempts from two tabs and browser storage revocation. Accept when at most one envelope is sent and an unresolved hash survives the other tab closing. |
| Archived pledge recovery | Extend `contracts/pledgekeep/src/test.rs` and `scripts/read-testnet.sh` with an archival fixture. Use a standalone Stellar node to exercise archival of the pledge, owner index and instance/code. Demonstrate that a fresh simulation prepares or clearly requests restoration and that the restored pledge pays once. Record protocol, ledger progression and asset balances. |
| Check-in history | Extend `web/src/lib/soroban.ts` and the pledge detail view. Read events for a known pledge ID. Display sequence, referee, ledger time and optional commitment. Distinguish an incomplete provider window from an empty history, and avoid showing private source material. |

These tasks have no assigned contributors. Each can be evaluated independently of a Drips Wave.
