# Reproduce the flagship on Stellar Testnet

Install Stellar CLI 30.0.1, `jq` and `curl`. Run `./scripts/verify-all.sh` on the exact revision to deploy before signing. Prefer the verified build's SHA-256 from the exact push run. Record the git SHA and digest before starting and keep all activity on Stellar Testnet.

Use independent funded Testnet accounts for Alice (owner), Bob (referee), a USDC recipient, and a fourth account (settlement caller). The fourth account must differ from all three pledge roles. Use the same Alice, Bob and recipient for both scenarios. Everyone who signs needs Testnet XLM for fees, and Alice needs at least 2 USDC. Alice and the recipient need trustlines for Circle Testnet USDC. Use Freighter or the CLI to establish those trustlines. [Circle Testnet faucet](https://faucet.circle.com/) · [Circle Testnet asset identity](https://developers.circle.com/stablecoins/usdc-contract-addresses)

For an existing funded CLI identity, a trustline command is:

```bash
ASSET=USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5
stellar tx new change-trust --source pledgekeep-alice --network testnet --line "$ASSET"
stellar tx new change-trust --source pledgekeep-recipient --network testnet --line "$ASSET"
```

Use Testnet keys only. The CLI can fund a new deployment identity with `stellar keys generate pledgekeep-deployer --network testnet --fund`. The deployment and trustline commands submit transactions. Use the deployer alias that you control.

```bash
STELLAR_SOURCE=pledgekeep-deployer ./scripts/deploy-testnet.sh
cp web/.env.example web/.env.local
# Copy both NEXT_PUBLIC_PLEDGEKEEP_CONTRACT_ID and NEXT_PUBLIC_PLEDGEKEEP_WASM_HASH
# from the deployment output into web/.env.local.
npm --prefix web ci
npm --prefix web run dev
```

Open the local URL printed by Next.js. Switch Freighter to Testnet and verify that the connected public key matches the role for each step. The browser compiles the public environment variables into the app, so restart it after changing them.

Set the following **public** values in a shell for independent reads. Use a fresh deployment with no concurrent activity so balance changes can be attributed to the checks below.

```bash
set -o pipefail
export PLEDGEKEEP_CONTRACT_ID='paste the printed contract address'
export PLEDGEKEEP_WASM_HASH='paste the reviewed WASM SHA-256'
export ALICE='paste Alice public key'
export BOB='paste referee public key'
export RECIPIENT='paste recipient public key'
export CALLER='paste fourth account public key'
bash scripts/read-testnet.sh | tee target/testnet-before.txt
```

The read-only script checks the deployed hash and configured asset, then simulates balance and pledge reads independently of the browser. Each supplied hash must match a `SUCCESS` receipt. Complete the checks while RPC still retains the transactions. Raw receipts are written to private local files under `target/`. Share hashes and decoded evidence fields only.

## A. Completion and refund

1. Connect Alice. Create a pledge for 1 USDC, two required check-ins and 20 minutes. Enter Bob's and the recipient's public keys. Record the confirmed creation hash and assigned pledge ID.
2. Run `bash scripts/read-testnet.sh "$A_ID" "$A_CREATE" | tee target/testnet-refund-created.txt`. Expect `Active` with zero check-ins, Alice debited by 10,000,000 base units and custody credited by the same amount.
3. Switch Freighter to Bob, reconnect, and open that ID. Sign two check-ins. Record both hashes. Refresh and confirm the contract reports two check-ins.
4. Switch to Alice, reconnect, open the pledge and claim the refund. Record the confirmed refund hash.
5. Run the independent check:

```bash
bash scripts/read-testnet.sh "$A_ID" "$A_CREATE" "$A_CHECKIN_1" "$A_CHECKIN_2" "$A_REFUND" \
  | tee target/testnet-refund.txt
```

Set the ID and hash shell variables in the commands to the actual values displayed after confirmation. The offline checker reads the raw RPC responses saved by the independent CLI procedure.

```bash
node web/scripts/verify-receipts.mjs refund "$A_ID" 10000000 "$A_CREATE" "$A_CHECKIN_1" "$A_CHECKIN_2" "$A_REFUND"
```

Expect `Completed`, two check-ins, Alice and custody back at baseline, and the recipient balance unchanged. Inspect the returned receipts to confirm Alice signed create and refund and Bob signed both check-ins.

## B. Missed deadline and third-party settlement

1. Connect Alice. Create a separate pledge for 2 USDC, two check-ins and five minutes. Save the confirmed ID and hash. Run `bash scripts/read-testnet.sh "$B_ID" "$B_CREATE" | tee target/testnet-forfeit-created.txt`. Expect a 20,000,000 base-unit debit from Alice and a matching credit to custody.
2. Leave the pledge incomplete. After the deadline, switch to the fourth account, reconnect and open the pledge. Refresh until the displayed ledger timestamp is strictly after the deadline.
3. Sign forfeiture and keep the confirmed hash. Run:

```bash
bash scripts/read-testnet.sh "$B_ID" "$B_CREATE" "$B_FORFEIT" | tee target/testnet-forfeit.txt
```

```bash
node web/scripts/verify-receipts.mjs forfeit "$B_ID" 20000000 "$B_CREATE" "$B_FORFEIT"
```

The checker validates the signed envelopes, role accounts, contract ID, asset, amounts, event destinations, pledge ID, check-in sequence, attestation event data, inclusion order and timing. Compare the printed pledge state and balance snapshots separately.

Expect `Forfeited`, zero check-ins, custody back at baseline, Alice down 20,000,000 base units from baseline, and the recipient up by that amount. Verify the transaction source is the unrelated account. Simulate a second forfeiture from the same caller and a refund from Alice.

```bash
stellar --no-cache contract invoke --id "$PLEDGEKEEP_CONTRACT_ID" --network testnet \
  --source "$CALLER" --send=no -- settle_forfeit --pledge-id "$B_ID"
stellar --no-cache contract invoke --id "$PLEDGEKEEP_CONTRACT_ID" --network testnet \
  --source "$ALICE" --send=no -- claim_refund --pledge-id "$B_ID"
```

Expect both attempts to return `PledgeNotActive` (code 6). Re-read the balances to confirm no second payout. These rejections are read-only simulations.

## Restore an archived deployment

If the browser cannot read the contract instance, confirm the contract ID and check the RPC first. If it is archived, a funded Testnet fee payer can restore the code using the reviewed hash and the instance using its contract ID. These commands submit restoration transactions.

```bash
stellar contract restore --network testnet --source pledgekeep-deployer --wasm-hash "$PLEDGEKEEP_WASM_HASH"
stellar contract restore --network testnet --source pledgekeep-deployer --id "$PLEDGEKEEP_CONTRACT_ID"
stellar contract info hash --network testnet --id "$PLEDGEKEEP_CONTRACT_ID"
```

Retry with a fresh simulation after the hash matches. Protocol 23+ RPC simulation can include archived pledge, owner index and SAC balance entries in the operation's restore list. If the provider returns a separate restore preamble, use Stellar CLI with the same exact invocation and a Testnet fee payer, and follow its restoration prompt. Re-read the pledge and balances before retrying any pending payout. [Stellar state archival](https://developers.stellar.org/docs/learn/fundamentals/contract-development/storage/state-archival)

## Evidence to retain

Capture the reviewed and executed source SHA, clean working-tree status, network and protocol, deployment ID and transaction hash, local and deployed WASM digests, asset code and issuer, pledge IDs, and before/after balance reads. Use public addresses dedicated to Testnet roles. For each transaction, record the public hash, method, role, inclusion ledger and time, execution result, and decoded transfer or check-in event. Verify deployed bytes using `stellar contract info hash --id "$PLEDGEKEEP_CONTRACT_ID" --network testnet`. Use the hashes for independent lookup in Stellar Lab or Stellar Expert. Keep keys, raw signed envelopes and identifiable participant data out of the evidence.
