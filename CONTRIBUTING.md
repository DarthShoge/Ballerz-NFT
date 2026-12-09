# Ballerz contribution and testing policy

**Every implemented behaviour requires executable tests at each logical layer that enforces it and at the boundaries it crosses.** This applies to game simulation, rules, clients, storage, workers, permissions, agents, economic calculations, Solana instructions and release operations. A feature is complete when the team can reproduce its intended result, its rejection cases and its recovery behaviour. Existing functionality with missing evidence is a tracked coverage gap. New behaviour and fixes ship with their tests in the same change.

## Before implementation

Link the feature to its [backlog ID](docs/studio/backlog.md) and source decision. Identify who acts, who has authority, the prior state, the expected observable result and what must remain true after failure. Write acceptance examples using actual units, clocks and identifiers. For an economic rule, name the payer, payee, asset, custodian, enforceable restriction and finality requirement. For a balancing experiment, record the control, seed, rule version, target and what result would cause us to change the parameter.

## Security review

Every PR to main gets a security review after implementation. Check the final commit for access control, signature scope, private data, recovery, and any new trust boundary relevant to its diff. Record what was checked, link the evidence and identify remaining findings. Fix blockers and review the updated commit before merging.

To record the decision, a repository admin or maintainer posts a new PR conversation comment with the following format. Replace the example fields with actual evidence. Use BLOCK if a blocking finding remains. Use a fresh comment for corrections. Edited comments cannot grant approval.

```text
Security review: PASS <full PR head SHA>
Scope: <boundaries and code reviewed>
Evidence: <tests or CI evidence for that revision>
Findings: <fixes and remaining issues>
```

GitHub Actions verifies the current commit, the reviewer's repository permission and the recorded evidence fields before publishing **Ballerz security review**. A push needs a new review. The newest valid decision for that commit takes precedence. The gate permits a maintainer to document a self-review during the pilot. The independent reviewer requirement for funded releases still applies. CodeQL separately scans JavaScript/TypeScript and Actions and blocks newly introduced medium-or-higher security alerts and error-level findings on main. Both existing test checks remain required.

At issue triage, apply `security` when acceptance depends on who may act, which assets or private data they can reach, or how the system preserves financial or competitive integrity. Include signing interfaces, custody and recovery, fee sponsorship, delegated agents, sensitive data, build credentials and releases. Keep the gameplay and engineering labels alongside it.

For each affected boundary, record the protected asset or data, the authorised actor, the component that enforces the rule and the consequence of failure. Link an executable rejection test to the PR. For transactions, demonstrate exactly which terms a signature covers, who pays, and what happens to balances, title and authority after cancellation, replay, concurrent requests or an uncertain RPC response. For private data, exercise the public response and the unauthorised viewer. Keep keys, signed live transactions and private reports out of public issues and CI artifacts.

At funded release review, record a reviewer independent of the implementation for custody, signing, treasury and upgrade changes. Attach the tested commit, open findings, owners, and the pause and reconciliation procedure. An unresolved path to unauthorised asset movement or private data disclosure blocks a funded release. The label tracks work that needs review. The linked tests and review decision establish what was verified.

## Evidence required

| Layer | Use it to prove | Examples |
| --- | --- | --- |
| Unit and property tests | Exact boundary behaviour and invariants across generated input sequences | Before/at/after a deadline, partial weeks, rounding, caps surviving transfer, budgets conserving BB, published draw reproduced from seed. Save failing seeds. |
| Service, database and worker integration | Real commands update durable state once and enforce permissions | Two submissions race, server restarts, old database records load, migration can resume, a stale manager cannot approve a sale. Exercise normal API entry points. |
| Solana runtime | Signed instructions execute with expected account and token transitions | Use LiteSVM for fresh state, rights, mint/recipient bindings, account ownership, token conservation, insufficient funds, atomic rollback, expiry, replay and stale approvals. Run the instructions built by the application. |
| Local validator and RPC | Client, signer, transaction history, confirmation, indexer and job recovery agree | Use an ephemeral local validator, a real client and disposable keys. Test lost RPC replies, delayed indexing, mismatched networks, separately signed submissions, concurrent workers and restart after finalization. |
| Client and end-to-end | A person can complete the journey and see the correct authority, cost and state | Browser tests exercise signup, lineup, pending/rejected/finalized payments, transferred ownership, keyboard use and private/public views. Human playtests assess clarity, tactical agency and accessibility. |
| Simulation and balance | A tuning rule creates the intended footballing and economic outcomes | Match paired winger/keeper histories, simulate mass retirement, no-sponsor economies and multi-season cohorts. Keep seed sets, distributions, configuration and exceptions with the build. |
| Devnet and operational rehearsals | A release candidate can operate and recover on the intended cluster | Use dedicated test assets and capped funding. Save cluster, build, programme/mint IDs, fixture ID, signatures and balances. Rehearse reconciliation, key rotation, restore and pausing payouts. |

Pure game rules need direct and integration evidence wherever their outputs are consumed. Chain-backed functionality requires real instruction execution and a validator/RPC integration path. A signed receipt establishes what transferred. Matchday tests must independently establish who qualified. Check the BB token delta separately from SOL fees and rent. A successful signature, a screenshot, a stubbed RPC response or a line-coverage percentage alone cannot demonstrate that the right club received the right amount.

## Merge, release and incident gates

1. **Every pull request.** Run the existing deterministic `node:test` suite in `matchday` and the tests for the affected logical parts. Include fast signed-transaction tests for instruction changes, a real local-validator path for settlement/client changes, and browser journeys for affected user flows. A changed invariant requires a failing-before regression or an equivalent reproducible test. Review permissions, migrations, prior records and concurrent operations.
2. **CI and evidence.** Give each required workflow a stable check name; configure protected-branch checks after validating them. Fail if a required suite silently skips, cannot set up its environment or asserts no relevant cases. A red test keeps its issue open. A flaky test gets an owner and reproducible evidence; rerun alone does not clear an unresolved release risk. Keep wallets and secrets out of artifacts. Store only public test identifiers and redacted logs.
3. **Release candidate.** Run the full regression suite on the candidate commit, perform the first-time and returning-user journeys, run balance/scale tests against the changed release, exercise migration and recovery from a prior release, and record a Devnet check for changed chain behaviour. Log versions, expected/actual results, coverage gaps and the producer/QA decision. Failed funds, custody, data integrity or permission checks block release.
4. **After release.** Reconcile BB, signers, receipts, indexes and club ledgers. A duplicate payment, wrong owner, hidden data disclosure or irrecoverable fixture is a release-blocking incident. Pause the affected operation, preserve evidence, reconcile before retrying, and add a regression test before closing the incident. A code rollback cannot reverse a finalized transfer.

## Reference acceptance case

Start with 16,000 test BB in a dedicated vault and zero in both club accounts. Two managers submit valid sheets and play an eligible fixture. Assert the server's readiness decision, the signed mint and destinations, final vault balance zero, each club balance 8,000 and exactly one receipt for that fixture. Retry with a fresh blockhash. Restart after finalization and before the SQLite receipt write. Recover the same signature both times. In a new world give the vault only 8,000 and verify neither club is paid and no receipt is created. Then settle a second legitimate fixture after funding and verify both clubs can earn again.

**Current evidence.** From `matchday`, install the locked dependencies and run `node --test`. On x86-64 Linux or WSL, run `bash scripts/test-payouts.sh` for signed LiteSVM transactions and isolated validator, SQLite and worker integration. The active main-branch ruleset requires both GitHub Actions checks. Browser automation and the broader quality dashboard remain backlog work. [Appearance rules](matchday/test/appearance-rewards.test.mjs) · [Signed instructions](matchday/integration/payout-runtime.mjs) · [Validator and worker integration](matchday/integration/payouts.mjs) · [Required checks](https://github.com/DarthShoge/Ballerz-NFT/rules/28231045)
