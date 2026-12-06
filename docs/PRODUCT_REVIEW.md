# Product review

## Why the workflow fits Stellar

A study partner can already observe a session in a focus room. PledgeKeep adds a commitment the participant funds before the work. Soroban makes the two outcomes independently checkable. The participant retrieves the stake after the referee records enough check-ins. An unrelated account can deliver the stake to the designated recipient if the target is missed. The app and referee have no discretionary payout button.

Trustless Work is a close technical comparator. Its single-release escrow coordinates client funds, milestone deliverables, approval and eventual payment to a service provider or resolver-directed payout. PledgeKeep's owner funds their own goal and normally receives their original deposit back. The peer supplies progress attestations, and a missed deadline sends the stake to a separate recipient. [Trustless Work single-release escrow](https://docs.trustlesswork.com/trustless-work/api-rest/deploy)

GigPay uses Soroban custody for client-to-freelancer milestone payments. PledgeKeep shares custody and conditioned settlement. Its verification event represents repeat progress against a personal goal, and its payout rules link a missed goal to forfeiture. [GigPay product workflow](https://www.gigpay.tech/)

The workflow distinction is observable in the contract. The product still needs evidence that people want financial consequences for personal goals.

## Validation target

An adult study-partner group in StudyStream's focus-room community is a potential Testnet audience. StudyTogether documents group focus rooms and accountability practices. A voluntary, no-value trial could measure whether pairs can agree on a concrete check-in, complete wallet setup, and understand both stake outcomes before signing. No participant recruitment, partnership or external product validation has occurred. [StudyTogether and StudyStream](https://www.studytogether.com/study-stream)

## Optional Testnet pilot

Invite consenting adult study partners to try one short goal with test funds. Each pair agrees in advance on the observable check-in and who will act as referee. Explain the public goal title, the two payout paths and what happens if the referee goes offline. Use separate public role accounts and an unrelated settlement caller. Record how many people accept and start, including people who drop out during wallet setup.

| Measure | Collection method |
|---|---|
| Participants and referee participation | Count distinct consenting people by role, designated referees, and referees who signed at least once. Keep people counts separate from address counts. |
| Pledges, check-ins, refunds and forfeitures | Count unique verified pledge IDs and confirmed transaction hashes by action. Report unresolved pledges separately. |
| Friction | Ask each participant which step was hardest, whether they needed help, and whether the payout matched their expectation. Record withdrawals and incomplete flows. |
| Repeat use | Ask “Would you use this again for another goal?” Report yes, no and undecided with the number who answered. |

Keep optional feedback private. Publish aggregate counts only with consent. No pilot results are available.

## Evidence a skeptical reviewer should demand

1. Check that the funded account actually loses exactly the stake and custody increases by the same amount.
2. Verify Bob's signature and the pledge's check-in count independently of the app.
3. Recover a completed stake and use an unrelated account to forfeit a different stake. Compare each receipt and the three asset balances.
4. Match the deployment's WASM hash to a pinned source revision. Open the hosted CI run for that revision and confirm it runs the WASM matrix and frontend checks.
5. Keep product demand separate from working software. The potential audience above is a hypothesis.

## Review assessment

Scores are an engineering judgment about the local working tree. The competition score measures exposure to alternatives, with 10 indicating the greatest exposure.

| Dimension | Score | Basis |
|---|---:|---|
| Stellar relevance | 9 | Freighter signatures, Testnet USDC custody and both Soroban settlement paths are central. |
| Greenfield | 7 | The repository history shows the goal and referee lifecycle developing in its own contract. Global novelty is unverified. |
| Flagship demonstrability | 7 | A reviewer can reproduce both local WASM outcomes and the dashboard workflow. Live wallet receipts are outstanding. |
| External validation | 1 | A study group is a plausible audience. No participants, interviews or repeat use have been documented. |
| Contributor surface | 7 | The contributor guide identifies cross-tab signing, archived-state recovery and event history work, with modules and acceptance criteria. |
| Technical depth | 8 | The tests exercise nested custody authorization, collateral balances, time boundaries, storage, replay rejection and receipt verification. |
| Competition risk | 6 | Stellar escrow products already offer conditional custody and approvals. The personal goal, repeated referee check-ins and missed-goal payout give PledgeKeep a distinct workflow. |
| Product maturity potential | 6 | The flagship has bounded contract terms and recoverable transactions. Referee availability, wallet friction and demand remain open questions. |
