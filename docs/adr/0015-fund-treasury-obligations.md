# Fund treasury obligations before releasing BB

**S06 decision for the pilot and release gate** · 13 December 2026 · [Scope](../studio/backlog.md#s06) · [Founder funding](../studio/founder-rules.md#pilot-treasury) · [Custody](0014-club-identity-and-custody.md) · [Price ceiling proposal](0013-use-a-one-sided-dollar-price-ceiling-for-baller-bucks.md)

## Policy

Use finite, pre-funded pools with a fixed whole-unit SPL mint and no ongoing mint or freeze authority. Keep the main reserve and unallocated inventory locked. Require two of three independent trustees for each opening and transfer of unused capacity. The pilot issues no token for signing in. No mid-season minting, automatic conversion, public market making, guaranteed exit or active price ceiling. Existing sporting promises take priority over expansion.

This decision selects a design for security and balance testing. It grants no authority to mint, list, market or distribute a live token. The 1 trillion supply and 10% main reserve are scenario inputs. The founder must approve actual supply, vesting, independent trustees, cash and SOL budgets and the release manifest before any live commitment. Keep the one-sided dollar facility in ADR 0013 at proposal status. Its inventory would require a separate appropriation.

| Choice | Pilot treatment | Alternative and consequence |
| --- | --- | --- |
| Issuance | Fixed inventory. Stop new admissions when coverage fails. | Program-controlled issuance could replenish inventory but increases dilution and signing risk. No deficit financing. |
| Unlocks and vesting | Ring-fence lifetime promises before admitting a cohort. Unlock grants only at eligibility and rewards only on accrual. No insider unlocks during the pilot. | Calendar releases can increase circulation without funding a single additional entitlement. Any later vesting schedule requires a separate signed decision. |
| Fees and sinks | Track fees and rent in SOL. Return settled starter and service receipts to a separately tagged recycled pool after reconciliation. Assume zero recycling until then. | Burning permanently reduces available inventory. Avoid burns, trading taxes and fees for ordinary play. |
| Circulation | Report locked, available, committed, accrued and paid separately. Restricted provider payments never become manager spending power. | Supply times price describes a hypothetical valuation. It does not increase executable inventory. |
| Liquidity | No protocol redemption. Keep any eventual BB/SOL market inventory separate from grants, operating reserves and payroll. | A finite sell facility can run out. Market liquidity can vanish. A floating price exposes paid options to price swings. Suspend affected offers when inventory, pricing evidence or settlement is unreliable. |

## Reproducible rehearsal

From `matchday`, run `node scripts/founder-runway.mjs` for all seasons, sensitivities and stress results. [Model](../../matchday/src/founder-runway.js) · [Assertions](../../matchday/test/founder-runway.test.mjs). Inputs below are deterministic test assumptions, not quotes, forecasts or actual balances.

Ten clubs play 90 fixtures. A division reserves 180 appearances at 8,000, 90 result pools at 1,000, ten completion awards at 20,000 and 70,000 in placement awards. This totals 1.8M BB per season. Each club gets 15 seasons of 52 days from admission. The model uses an aligned 780-day cohort. Staggered admissions require extending the operating calendar. No sponsors, buyers, further issuance or recycled income are needed in the BB model.

| Allocation in BB | First 80 | First 100,000 |
| --- | ---: | ---: |
| Starter grants | 400,000,000 | 500,000,000,000 |
| Presentation credits | 19,992,080 | 12,500,000,000 |
| Each season | 14,400,000 | 18,000,000,000 |
| All 15 seasons | 216,000,000 | 270,000,000,000 |
| Total commitment | 635,992,080 | 782,500,000,000 |

The credit drops linearly from 250,000 BB at rank 1 to zero at rank 100,000, rounded to the nearest whole BB. Keep the published conservative 636M pilot envelope. The 1T case leaves 117.5B of the 900B game allocation after the full commitment. None of the 100B main reserve is counted. At season 15 the cumulative paid amount equals 782.5B and outstanding scheduled obligations are zero. At each earlier close the same sum is split between paid and outstanding.

The reference squad leaves 1,092,400 BB of its restricted bursary after 3.8M in signings and a 107,600 first payroll. A fully eligible tenth-place team losing every fixture has a 57,400 BB seasonal margin after that payroll. Neither figure assumes a buyer. Higher renewal quotes and missed eligibility can remove the margin. Preserve free replacement play and enforce existing wage rules.

**Expansion drill.** With 900M BB in the pilot treasury and 636M already promised, the next ten places at ranks 81–90 need 56,097,885 BB including two seasons, or 79,497,885 over their full terms. The two-season-only case funds 180 fixtures after entry and awards yet must decline expansion. At the full 264M free balance the comparable independent capacities are 52 ordinary bursaries or 12,409 fixture pools after the proposed entry and two seasons of awards. Do not add those capacities together. Require reconciliation, operating capacity, fee coverage and 64 of 80 ready for 16 fixtures before expanding.

## Costs and shocks

- **SOL.** Budget three transactions per payment at 10,000 lamports each and 2M lamports of retained receipt rent. Allow 380 payments per division per season including both sides of every draw. This illustrative award-only estimate is 92.568 SOL for 80 clubs and 115,710 SOL for 100,000. At 1M lamports per transaction the totals are 228 and 285,000 SOL. A hypothetical 500 SOL reserve covers the pilot award path and falls short by 115,210 SOL at full scale or 284,500 SOL under stress. Account creation, other transactions, failures and infrastructure require further budgeting. Measure batched settlement and receipt compaction before scaling. Never reclaim a replay marker without a durable substitute.
- **Cash.** A synthetic operating allowance of USD 20,000 per aligned season consumes USD 300,000 over 15 seasons. This is a separate funding exercise. No conversion of BB or SOL is assumed. A zero cash reserve fails the operational gate even when BB is covered.
- **Retirement.** Seed 6 removes exactly 900,000 of 1.8M players without replacement. 76,001 clubs have fewer than eleven players. With 900,000 free replacements all clubs recover 18 players. With no academy capacity only 23,999 retain eleven. This measures headcount, not positional coverage. Require an affordable keeper and eligible XI test under S08.
- **Duplicate claims and concentration.** Replaying 100,000 already recognized credentials adds zero grants. If 60,000 entries have one controller, 40,001 groups remain and 59,999 claims are held for review. This stress assumes perfect linkage. Identity verification, false positives and appeals are S07 gates. A held grant never removes ordinary free play.
- **Withdrawal run.** Model one independent constant-product venue holding 1B BB and 1,000 SOL, with a 30 basis point fee. Round output down in lamports. A 1M BB sale returns 0.996006981 SOL. Selling 5.74B BB (100,000 reference margins) returns 851.252011816 SOL, an 85.17% shortfall against the initial spot quote including fees. Remaining reserves cannot guarantee later exits. No BB promise, cash balance or network fee budget changes.
- **Valuation.** At the proposed USD 0.00001 reference, 1B circulating BB implies USD 10,000. Hypothetical fully diluted values at 1T, 100T and 1 quadrillion supply are USD 10M, 1B and 10B respectively. At 100× and 0.1× the reference, a 100,000 BB optional item changes from USD 1 to USD 100 or USD 0.10. Free play stays zero. Absolute BB obligations are unchanged. Pause or reprice optional offers before charging if affordability fails.

## Operational and security boundary

The isolated program uses an ordered three-key board, a separate settlement operator and a pinned currency account per board and mint. Each opening transfers real test tokens into a dedicated pool. Reallocations preserve provenance and leave committed amounts untouched. Sponsor money is presentation-only. Trustees attest independent control, legitimate source and named service beneficiaries. A program cannot infer the purpose of a downstream payment or prove separate human control from addresses.

An approved pool binds one club, destination, source, category and installment amount. The operator attests the final Matchday record and common-control evidence. On chain the operator can reserve one approved unit, accrue it and settle the same obligation once. The program cannot independently verify sporting truth. A compromised operator could fabricate eligibility within the approved cap. Use a separately reviewed attestation service and bind it to one production settlement path before enabling automatic live payments. Do not run both legacy and funded payouts for the same fixture. Until then retain the existing practice and Devnet flows unchanged.

Use a trusted finalized RPC and reconcile on a quiet ledger. Check opening funder, recipient and fee balances, token deltas, immutable instruction references, pool and obligation accounts and payer fees and rent. Stop on unexplained changes, including failed-transaction fees, rather than silently netting them against BB. Recover the original signature before any resubmission. Custody upgrade controls, operational monitoring, independent security and financial/legal review, a full-scale cost rehearsal and Devnet release evidence remain mandatory before funded use.

The browser displays test treasury receipts and totals scoped to the current club owner and manager. History follows the club ID. Migration exports only identity, aliases and match history with zero converted BB. A launch rehearsal uses a separate approved mint and freshly deposited allocation. No migration of keys, authorities, legacy assets or test entitlements is authorized.
