# Can two requests charge the club twice?

[Staff study](staff-study.md) · [#115](https://github.com/DarthShoge/Ballerz-NFT/issues/115) · [#246](https://github.com/DarthShoge/Ballerz-NFT/issues/246) · [#130](https://github.com/DarthShoge/Ballerz-NFT/issues/130)

This exercise tests one hypothetical development-coach order for one game week. It uses two owner devices, revocation, a handover and deliberately interrupted writes. No production service or wallet calls this module. The 600 test BB quote and split are examples for design review.

## Reproduce

From `matchday`, use Node 24 and run `node --test test/staff-recovery.test.mjs`. Each case creates an empty temporary SQLite database. Separate worker threads open separate connections before the test releases them to compete. The original order model reconstructs the example from its committed events, without reapplying any charges. There is no clock wait or live account.

## Compare the outcomes

| Situation | What the club should find after reopening |
| --- | --- |
| Two owner devices accept the same terms | One 600 BB reservation. Of 2,400 BB in example income, 1,800 remains. The 1,500 wage provision and 9,000 restricted BB remain protected. |
| A new week, different player service or a changed fee split is supplied | The old approval cannot authorise new terms, even if the total is unchanged. |
| Two workers report the same delivered plan | One 300 BB fee. A duplicate attempt does not use another allowance. A different result for the same receipt is rejected. |
| Owner cancels, manager revokes and the week expires after that plan | One closure returns 300 BB to the club. There is 2,100 BB of income with 1,500 still protected. |
| A delivery and a handover compete | If delivery commits first, return 300 BB. Otherwise return all 600 BB. The former owner loses access on both devices. Only the successor can inspect the owner receipt. |
| Six failures, each from a fresh connection | No seventh attempt. Expiry releases all 600 BB. The platform would still incur the cost of six attempts. |
| Income write fails | Roll back the order, closure and any owner change in the same transaction. Retry from the last committed state. |
| Opening terms or balance no longer reconcile | Stop and investigate. Do not infer that the club is owed a second refund. |

## Decisions before implementation

The exercise uses one club, a fixed week and a closed set of fictional principals. It assumes no unrelated income or expenditure. These assumptions let the test check conservation against the opening balance. In a live ledger, reconcile per reservation and funding source alongside concurrent wages and income. Authenticate the actor separately, bind every approval to canonical terms, recheck current identity and scope, verify delivery evidence and recover external finality before retry. A SQLite commit cannot establish chain finality.

The example treats revocation before acceptance as closing the proposed order for that week. Decide whether and how a separately reviewed replacement could use the remaining budget, work allowance and training capacity. A new wallet, provider, connected club or replacement coach must never create an extra allowance. Provider costs, invalidated work, independent dispute handling and any fee remain open.
