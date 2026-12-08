# Security and trust

## Authorization and custody

- Creation requires the owner's Soroban authorization. The transfer and record creation succeed or roll back together. The owner, referee and recipient must have distinct addresses. The contract cannot be any of those parties.
- Only the stored referee authorizes check-ins. The signature binds the next check-in sequence. The contract enforces the count, deadline and uniqueness of supplied commitments within each pledge. Only the owner can authorize a completed pledge's refund. Anyone can initiate an eligible forfeit, whose destination comes from the stored terms.
- Changes and cancellation require the owner, referee and recipient already on the pledge. The terms lock after the first check-in and after the original or agreed deadline. A transaction cannot overwrite a pending loss after expiry.
- Payouts transition the pledge before transferring the asset. A failed transfer rolls back the entire invocation. A terminal pledge cannot pay again.
- The Testnet constructor pins the asset to Circle's Stellar USDC contract. Owner stake and refunds use its seven-decimal units. The constructor rejects other network IDs apart from the zero network ID used by the isolated SDK test host. Both the USDC issuer and the custody contract are excluded as owner and payout destination. [Circle USDC addresses](https://developers.circle.com/stablecoins/usdc-contract-addresses)

## Referee and proof

The referee is trusted to verify what the parties agreed off-chain. A referee can record a false check-in or withhold an honest one. The contract cannot establish that two separately controlled addresses belong to different people. An unavailable referee can leave the pledge incomplete, which permits forfeiture once the deadline passes. Before the first check-in and deadline, a referee change requires all three existing parties.

The contract accepts a 32-byte commitment. A verifier with the original material can compute its SHA-256 hash and compare it with those bytes. It cannot establish when the source material was created, whether a goal was fulfilled, or whether separate check-ins correspond to separate events. Store the original material off-chain. The goal title, role addresses, ledger timestamps and proof hashes are public. Avoid personal details and low-entropy commitments.

## Operator controls

The browser uses Freighter and never requests a seed phrase or secret key. Its browser configuration contains public values only. The local pending receipt holds the transaction hash and enough public action parameters to verify the result. It carries no key or signed envelope. The client checks the deployed instance’s WASM hash against the operator’s reviewed build before signing. It verifies financial movements using the executing transaction’s SAC event. The app trusts its configured RPC for simulation and ledger reads, so verify deployment identity and use a trusted endpoint.

The sender and forfeit recipient depend on USDC trustlines and issuer policy. An authorized recipient at creation can later lose the ability to receive. An owner can also lose the ability to receive a refund. A failed payout leaves the stake in custody for retry when the account or asset permits the transfer. The contract provides no admin override or alternate payout address for an expired pledge.

Use GitHub's private vulnerability reporting if enabled, or reach the maintainer privately with the affected revision and deployment. Avoid publishing secrets, signed envelopes or private records.

## Rust dependency review

The December 8 advisory refresh flagged `serde_json` in the Rust build and test tooling. The lockfile pins the patched resolution `1.0.157`. [RUSTSEC-2026-0649](https://rustsec.org/advisories/RUSTSEC-2026-0649.html) · [RUSTSEC-2026-0650](https://rustsec.org/advisories/RUSTSEC-2026-0650.html) · [RUSTSEC-2026-0659](https://rustsec.org/advisories/RUSTSEC-2026-0659.html)

The lockfile now uses `curve25519-dalek` 5.1.0 for the Soroban host's direct dependency. Its Ed25519 stack still resolves 4.1.3. The advisory's affected 4.1.3 backend requires a nightly build. Verification uses stable Rust 1.95.0. [RUSTSEC-2026-0620](https://rustsec.org/advisories/RUSTSEC-2026-0620.html)

The RustSec scan also reported a timing advisory for `crypto-bigint` 0.5.5 in the SDK's native host and an unmaintained `paste` build dependency. The app keeps secret keys in Freighter, and the local contract tests use isolated test authorization. The flagged cryptography packages are absent from the contract’s normal WebAssembly dependency graph. The scan covers local tooling and host code. It cannot establish the dependency configuration of an external Stellar node or wallet. [RUSTSEC-2026-0387](https://rustsec.org/advisories/RUSTSEC-2026-0387.html) · [RUSTSEC-2024-0436](https://rustsec.org/advisories/RUSTSEC-2024-0436.html)
