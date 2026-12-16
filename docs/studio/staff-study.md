# Staff desk playtest

**Design exercise** · [#246](https://github.com/DarthShoge/Ballerz-NFT/issues/246), [#115](https://github.com/DarthShoge/Ballerz-NFT/issues/115), [#130](https://github.com/DarthShoge/Ballerz-NFT/issues/130) and [S19](backlog.md#s19). The [founder decisions](founder-rules.md#the-first-ai-staff-appointment--direction-agreed) retain manual play, bounded coaching and human approval. All prices, quotas, cost assumptions and delivery terms below are proposals.

## Run a private walkthrough

From `matchday` with Node 24, run `node studies/staff/build.mjs > staff-desk.html` in a UTF-8 shell. In Windows PowerShell use `node studies/staff/build.mjs | Set-Content -Encoding utf8 staff-desk.html`. Open the resulting file locally. There is no server, model call, live authorisation or financial action. Reloading discards the sample ledger. Anyone with this file can inspect every fictional role.

1. **Owner.** Reserve 600 test BB. Fail one attempt, replay its receipt, deliver the first item and cancel. Earned fees should be 300 BB, with 300 released to club income. An opening 900 available leaves 600. Check that wages and the grant are unchanged.
2. **Manager.** Try reserving funds without spending rights. Try the owner with debt, a short budget and restricted funds. Record whether the reason is clear before proceeding.
3. **Staff.** Compare seven appointments. Identify the evidence, audience and forbidden action for each. Switch to a revoked appointment, another club or a suggestion containing an extra command. Ask an editor to identify the evidence behind the press draft.
4. **Producer.** Compare three calls and six calls over a real week. Change the order count and cost. Keep the model's units separate. Record whether staff time saved justifies the proposed cost.

Record role, viewport, navigation method, scenario, expected outcome, observed outcome and any confusing text. Never collect signing keys, personal club messages or live balances. Automated checks are separate from human sign-off.

## What happens to a draft during a handover?

From **Staff roles**, choose the development coach. Each setting runs a new fictional example. No private club data belongs in this file.

1. Compare the intended audience with a supporter or someone from another club. An unauthorised viewer gets no advice or source. The club owner does not inherit a manager’s private recommendations merely by owning the club.
2. Select **New recipient appointed** after preparation. The original reader loses access and the successor cannot open the earlier draft. Change the timing to **While waiting for staff**. Preparation should now stop. Reappointing the same person does not revive a request.
3. Check a staff replacement, a sale and a changed source record. Earlier requests cannot be reused. Compare the last minute before the illustrative cutoff with the cutoff itself.
4. Choose the press officer, then try an extra command. Only a predefined draft based on the released result can be returned. Staff cannot forward a message, attribute a quote or publish. Ask the reviewer which evidence vanished and when they would request a fresh report.

One study instance holds one reference for the current role and source. The tests request it 100 times per role and check that the prepared text is produced once. On invalidation the study drops both the draft and reference. In a real service, keep a separate record of who did what and when without logging the private draft itself. The offline exercise cannot deduplicate work across real devices or authorise a fee.

Run `node --test test/staff-handover.test.mjs integration/staff-study-browser.mjs`. The exercise checks all seven roles before preparation and again when reading. It uses object identity inside a single process, fixed sample recipients, prewritten text and simulated events. The entire offline document is inspectable. It cannot enforce privacy, authenticate people or retrieve copies someone has already seen. A live design must verify each session, club, role, authority change, evidence revision and expiry on the server. It must clear previews on access changes, avoid retaining private content in links, logs or caches, and require separate human approvals for binding actions.

## Follow the same order through the week

1. **Coach hire** — reserve the example, fail a delivery, replay the receipt and then deliver the first item. The failed attempt consumes compute but earns no BB.
2. **Weekly briefing** — inspect the finishing plan’s evidence. Move the example clock from 16:59 to 17:00 GMT. The friendly team sheet locks separately from the end of the sample service week. No staff action can submit it.
3. **Check exceptions** — compare protected rest, a full club, a prior reservation at another club and a player departure. Check a replacement coach, changed manager and switched wallet. These options change the hypothetical view only. Use the original hire screen to revoke the order itself.
4. **Cost model** — compare the adoption estimate against the history of this one order. At 20 thousandths of a dollar per attempt, two attempts cost an illustrative USD 0.04. One delivered plan earns 300 test BB. Cancelling returns the remaining 300 to club income. Replaying a receipt adds no extra attempt.

The build uses a temporary in-memory SQLite database and the existing training load reader to compute examples with shared club and player limits. The resulting page receives only capacity, rest and weight values. No booking or live database changes. The example Friday lock, owner budget and illustrative model cost remain design inputs. The fictional briefing filters role, appointment, club and week before projecting records. Every scenario is inspectable in the offline file. A production client must receive only the projection authorised on the server.

Run `node --test test/staff-week.test.mjs test/staff-rehearsal.test.mjs integration/staff-study-browser.mjs` for the combined study. Live cost measurement, account isolation, prospective approvals and human comprehension still require separate evidence.

## How often would I hire a coach?

Open **Hire calendar**. This is a separate experiment with seven explicit decisions. Each example game week lasts one real day. Dates are in GMT. The club starts with 6,300 test BB of income and protects 1,500 for wages. No grant or additional income enters the forecast. Every proposed hire needs 600 BB available even if only a plan is eventually delivered. A partial refund restores headroom for the next order. It never restores attempts.

1. Leave all seven days manual. Check the club and provider totals are zero. Switching to Coach hire should leave its ledger unchanged.
2. Choose **Full delivery**, **Revoke after plan** and **Full delivery** for the first three days. With the example manager limit of 1,200 BB, the first two cost 900 BB and return 300 BB. That leaves only 300 BB of the service budget. The third reservation needs 600.
3. Raise the manager limit to 4,200 BB. Lower the provider limit to 10 US cents. The third day is now blocked by the cost of five earlier attempts. Change the first day to **Six failures**. Work stops after five attempts. The entire 600 BB reservation comes back and the provider still bears the cost. Try the same week manually.
4. Compare seven full deliveries with seven days of retries. They deliver the same 21 items for 4,200 test BB. With the illustrative 2 US cents per attempt, retries double the cost from USD 0.42 to USD 0.84. The model assumes no cost for denied requests, hosting, support or manual play. Measure those separately.

The owner and manager limits, the attempt cap and the compute ceiling each apply to the current day and six preceding days. This example allocates compute to one club. Multiple providers, simultaneous clubs, connected owners and real changes of authority would require shared enforcement. New appointments must never reset a budget. No scheduling or extra training slots are included in any option.

Run `node --test test/staff-calendar.test.mjs integration/staff-study-browser.mjs` from `matchday`. The calculator also accepts 52 individual decisions. The tests check each rolling window in 200 mixed years. This projection assumes one week closes before the next one opens. See [the separate recovery study](staff-recovery.md) for competing operations.

## Decisions to make

- **What counts as delivery?** This example uses a 300 BB plan, 200 BB fixture review and 100 BB summary. Each earns its quoted amount once. A failure consumes compute but earns zero. Unused funds are released upon expiry, cancellation, revocation or owner change. An agent's own claim is insufficient proof in a real system.
- **Which clock?** One game week lasts one real day. At 600 BB per game week, seven separately approved orders cost up to 4,200 BB per club. A seven-real-day bundle for 600 BB would collect one seventh as much for the same 21 delivered items. Quote the period and absolute deadline explicitly.
- **How much compute?** For 80 clubs at 25% adoption, 20 clubs opting in daily over seven days place 140 orders. Three attempts per order at an illustrative USD 0.020 cost USD 8.40. Six cost USD 16.80 for the same maximum 84,000 BB of completed service. All failures earn zero BB. Measure actual inference, hosting and support costs separately. No BB exchange rate is assumed.
- **What can a paid tier offer?** Compare manual training, on-demand advice and separately authorised scheduling of named players. Preserve the same six club slots, two player slots, scouting evidence and rest constraints across staff changes. The current experiment only produces examples of advice. All alternatives without a hired agent remain available.
- **Whose money?** Test owner-approved, unrestricted income after wage protection and an explicit budget. The sample has no provider payout or agent salary. Do not enable third-party splits until the platform can identify conflicts, prevent connected-party grant extraction and reconcile payments and disputes.

## Before implementing a paid service

The study models one in-memory order. It cannot prove a wallet signature, the truth of a delivery, transaction finality, prompt safety or isolation between real clubs. Its suggestion boundary accepts a known identifier for a predefined draft only. The HTML contains no private data. Never authorise a live operation using its actor strings, inputs or balances.

| Boundary | Required implementation evidence |
| --- | --- |
| Quote and ownership | Verify a human signature over club, owner epoch, named provider, work, maximum BB, funding source, deadline and cancellation terms. Recheck owner, budget, arrears and restrictions at acceptance. |
| Funding and replay | Use a stable order identity across wallet changes, durable reservations and a distinct receipt per deliverable. Race concurrent writers, simulate dropped replies and reconcile finalized records before retry. Reject conflicting payloads. |
| Coach access | Resolve authority from the current server record and recheck before each action. Use the existing training scheduler, shared slots and player identity across loans. Exercise locked rest days, departure and changing manager midweek. |
| Isolation and output | Retrieve only role-authorised evidence. Validate generated suggestions as data, never commands. Keep private shortlists, concerns and hidden potential out of public material. Require independent publication approval. |
| End of service | Stop queued work at revocation or expiry. Reconcile any earlier confirmed delivery. Release only the undelivered amount once to the original source. Test a sale while a receipt is pending. |
| Operating cost | Limit attempts per order and aggregate usage per club and provider. Measure denied requests, retries and failed work. Test manual fallback during outage. |

Run `node --test test/staff-rehearsal.test.mjs` and `node --test integration/staff-study-browser.mjs` after installing locked dependencies and Chromium. Before any funded release, require the existing signed runtime, validator, Devnet and independent review gates for actual payment paths.
