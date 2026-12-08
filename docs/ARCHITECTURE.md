# Architecture

PledgeKeep lets a person stake Testnet USDC on a goal. A peer records the check-ins. Soroban holds the stake and enforces where it goes.

```mermaid
flowchart LR
    Browser[Browser] -->|prepare and simulate| RPC[Stellar RPC]
    Browser -->|request signature| Wallet[Freighter]
    Wallet -->|signed envelope| Browser
    Browser -->|submit and poll by hash| RPC
    RPC -->|invoke| Contract[PledgeKeep contract]
    Contract -->|custody and payout| Asset[Circle Testnet USDC SAC]
    Browser -->|read pledge at inclusion ledger or later| RPC
```

| Phase | On-chain effect |
|---|---|
| Create | The owner authorizes a transfer into custody. The contract stores the goal, roles, stake, deadline and check-in target. |
| Check-in | The designated referee signs the next sequence number. The contract rejects stale and skipped sequences and repeated proof hashes for that pledge. Check-ins are allowed through the deadline, and the target caps the count. |
| Refund | The owner can reclaim the full stake once the target is met, including after the deadline. |
| Forfeit | After the deadline, any fee-paying account may send the full stake to the designated recipient if the target was missed. |
| Cancel or change terms | The contract requires the owner, current referee and current recipient to authorize the operation while the pledge has zero check-ins and remains within its deadline. An extension stays within seven days of creation. The browser exposes the four flagship actions only. |

The [contract](../contracts/pledgekeep/src/lib.rs) binds each instance to one asset. Testnet construction requires the Circle-issued USDC Stellar Asset Contract. Creation rejects any other token address, and the browser verifies the RPC network, deployed WASM hash and configured contract asset. The UI accepts Stellar account addresses and performs amount arithmetic in integer base units.

The [client](../web/src/lib/soroban.ts) builds the Soroban invocation from the connected account, simulates it, verifies that the required authorization is compatible with the connected source, assembles the XDR, and requests a Freighter signature. The browser checks the signed envelope and saves its hash before submission. Confirmation requires RPC execution success, the expected invocation return value, and a separate pledge read at or beyond the inclusion ledger. For custody and both payouts, the client also decodes the execution receipt and checks the USDC SAC transfer source, destination and exact base-unit amount. The interface displays the ledger used for the read. The pledge ID returned by creation is the reference the referee and caller use to find it.

Pledges and bounded owner indexes are persistent entries. The asset configuration and next-ID counter live in instance storage. Writes and the permissionless `maintain_pledge` invocation refresh the pledge entry, owner index, instance and code when their remaining TTL reaches the threshold. The target is 777,600 ledgers and the renewal threshold is 691,200, each capped by the network maximum. Creation and deadline extension reject terms unless the storage cap covers the remaining seconds plus 86,400 ledgers. Stellar Core requires strictly increasing whole-second close times, so one ledger per second is the conservative bound. This reserves time for settlement after the longest permitted goal even without a check-in. Terminal writes follow the same renewal policy. [Stellar Core close-time validation](https://github.com/stellar/stellar-core/blob/master/src/herder/HerderSCPDriver.cpp) Reads do not refresh TTL. The contract uses the ledger close timestamp for business deadlines and ledger sequence for storage lifetime. [Stellar state archival](https://developers.stellar.org/docs/learn/fundamentals/contract-development/storage/state-archival)

Check-in events include the pledge ID, sequence, referee and ledger close time. Proof-bearing events also include the commitment hash. The pledge record keeps the latest hash and the bounded set of submitted hashes. Keeping that set inside the pledge preserves duplicate detection through restoration. The receipt checker compares event data with the invocation, source and inclusion time.

The owner index retains terminal IDs and has no pruning. Archived persistent indexes restore with the other contract state. The 256 limit applies per owner per deployment, including terminal records, while that network retains the instance. The frontend browses that index and allows other roles to look up a pledge ID directly.
