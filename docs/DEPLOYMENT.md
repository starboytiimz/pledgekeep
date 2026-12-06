# Reproduce the flagship on Stellar Testnet

The commands that fund accounts, set trustlines, deploy a contract or sign pledges require authorization from the operator. For verification alone use the receipt and read commands below. Install `jq` and `curl` for the read script.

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
export ALICE='paste Alice public key'
export BOB='paste referee public key'
export RECIPIENT='paste recipient public key'
export CALLER='paste fourth account public key'
bash scripts/read-testnet.sh | tee target/testnet-before.txt
```

The read-only script uses an independent Stellar CLI simulation for balances and pledge state. It also records the complete RPC transaction responses under `target/` for hashes you provide. Each hash must report `SUCCESS` and match the query. Complete the checks before RPC retention removes old receipts.

## A. Completion and refund

1. Connect Alice. Create a pledge for 1 USDC, two required check-ins and 20 minutes. Enter Bob's and the recipient's public keys. Record the confirmed creation hash and assigned pledge ID.
2. Run `bash scripts/read-testnet.sh "$A_ID" "$A_CREATE"`. Expect `Active` with zero check-ins, Alice debited by 10,000,000 base units and custody credited by the same amount.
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

1. Connect Alice. Create a separate pledge for 2 USDC, two check-ins and five minutes. Save the confirmed ID and hash. Read the new record and balances. Expect a 20,000,000 base-unit debit from Alice and a matching credit to custody.
2. Leave the pledge incomplete. After the deadline, switch to the fourth account, reconnect and open the pledge. Refresh until the displayed ledger timestamp is strictly after the deadline.
3. Sign forfeiture and keep the confirmed hash. Run:

```bash
bash scripts/read-testnet.sh "$B_ID" "$B_CREATE" "$B_FORFEIT" | tee target/testnet-forfeit.txt
```

```bash
node web/scripts/verify-receipts.mjs forfeit "$B_ID" 20000000 "$B_CREATE" "$B_FORFEIT"
```

The checker validates the signed envelopes, role accounts, contract ID, asset, amounts, event destinations, pledge ID, check-in return values, inclusion order and timing. Compare the printed final state and balance snapshots separately. The public RPC remains the source of the saved evidence.

Expect `Forfeited`, zero check-ins, custody back at baseline, Alice down 20,000,000 base units from baseline, and the recipient up by that amount. Verify the transaction source is the unrelated account. Attempt a read-only refund simulation from Alice:

```bash
stellar --no-cache contract invoke --id "$PLEDGEKEEP_CONTRACT_ID" --network testnet \
  --source "$ALICE" --send=no -- claim_refund --pledge-id "$B_ID"
```

Expect a contract error `PledgeNotActive` (code 6). Re-read the balances to confirm no second payout.

## Evidence to retain

Capture the source commit and working-tree status, local and deployed WASM hashes, network, deployment ID, asset code and issuer, all four public keys, pledge IDs, transaction responses, and before/after balance reads. Verify deployed bytes with `stellar contract info hash --id "$PLEDGEKEEP_CONTRACT_ID" --network testnet`. In Stellar Lab or Stellar Expert, inspect the transaction envelope, method, source and token transfer event. A browser screenshot can document the interface. Use receipts and balance reads for the execution evidence.
