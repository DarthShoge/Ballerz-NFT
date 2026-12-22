# Coast assistant and practice matches

Playtest decision from manager feedback on 20 December for #130, #227, #229, S19-01 and S14-01. Local Coast trial only.

* Before an appointment, a draft shows an initial assessment, role, fee and age. With a signed appointment the owner gets a more precise assessment and may spend the existing one forecast swap. A dismissed assistant cannot supply new forecasts. Nobody sees the private development limit.
* Free assistant. The owner signs the mode and club version. Scouting is included. Optional XI selection uses eligible players when a new fixture opens. A human can change the XI and must kick off. Training fills unused weekly slots after existing plans. No extra sessions, transfers, spending, custody or token rights. Revocation stops future work. Restart and replay cannot repeat bookings.
* A practice side starts about 5% below the current squad by position. Use paired seeded exhibitions against the old control. Check both free and fully spent squads for an advantage without a guaranteed win. Never adjust scores or competitive opponents. Keep existing fixture snapshots.
* Compare rushed passing under pressure with normal passing using the same players and seed. Revisit tuning if stronger technique fails to reduce rushed errors or equal clubs leave the #227 scoring envelope.

## Staff Room trial

### Manager walkthrough for #271

From `matchday`, run `node integration/assistant-playtest.mjs` with Playwright Chromium installed. For installed Chrome use `$env:BALLERZ_TEST_BROWSER='chrome'` in PowerShell first. This opens a temporary Hazel Bay club with 18 free players and no assistant. The trial uses a disposable identity on loopback. It asks for confirmation on free assistant, role plan and weekly training changes. Close the window to discard the trial. Never connect a real wallet. Use a fresh run for each manager.

Give the manager these goals before showing the detailed controls below. Ask what they expect to change before each confirmation.

1. Hire a free assistant for selection and training. Describe its authority, cost and the uncertainty in a player's skill and potential.
2. Review the suggested XI. Give a reserve a starting place and save the change. Explain which lineup will be used for the next fixture.
3. Take back a pending training slot and book it manually. Training checks every 15 seconds and pending sessions can complete after a minute. If they have completed, start a fresh trial and try training first.
4. Dismiss the assistant and verify which plans remain. Try a keyboard-only pass and check what a screen reader announces on changing duties, cancelling a session and declining a prompt.

Record each manager's device, input method, goals completed without help, points of confusion and any unexpected outcome in #271. Omit names, wallet details and private player reports. Keep human feedback separate from automated checks. Recruitment comparisons and paid scouting require the wider Coast trial.

For the automated version run `node integration/assistant-playtest.mjs --check`. It uses the same local server and signs scripted actions with the disposable identity.

### Facilitator notes

[Coaching roadmap #266](https://github.com/DarthShoge/Ballerz-NFT/issues/266) · [S19](backlog.md#s19) · [AI staff decisions](founder-rules.md#ai-staff)

1. Open **Staff Room** on Manager home or in recruitment. As owner, hire the assistant for 0 BB. Compare the scout's assessment across the three candidates in the selected price tier. Change tiers and verify the advice changes with the candidates.
2. Enable XI and training duties. Check the positions and strengths on Manager home. Open the role planner and choose **Try assistant XI**. Changes stay in the draft until signed. While selection is delegated the assistant picks again for each new fixture. Disable selection to start from your own saved XI.
3. Review the training decisions. The assistant compares two skills from the player's draft profile and favours development roles. Cancel a pending session before it runs and use the freed slot manually. Dismiss the assistant and check that manual plans survive and the next fixture uses your plan.

From `matchday`, run `node --test test/coast-recruitment.test.mjs test/coast-practice.test.mjs` for signed actions, eligibility, slot recovery and appointment changes. Run `node scripts/staff-room-browser.mjs` with Playwright Chromium or set `CHROME_PATH` to a local browser. This uses fictional data and a rejected wallet connection. Record human playtest observations separately in #271.

## Scout reports in the local trial

[#286](https://github.com/DarthShoge/Ballerz-NFT/issues/286) shows technical skill and potential separately out of five stars. Technical stars summarise the player's position-specific skills. The potential estimate shows the likely star rating and its range. Paid recruits retain their individual skill readings. For a free footballer with a skill of 47 and no extra development uncertainty, the reports look like this.

| Appointment | Reading |
| --- | --- |
| No assistant | 38–62 |
| Cheap | 40–60 |
| Mid | 45–55 |
| Good | 45–50 |
| Generational | 47 |

The free assistant starts at cheap grade. In a private test database the league operator can send `{"action":"scout-grade","club":"<club id>","grade":"mid"}` to `node scripts/starter-review.mjs <database>` on standard input. The accepted grades are `cheap`, `mid`, `good` and `generational`. Owners can change duties. Dismissal ends the appointment and hiring anew starts at cheap. Only the current club's authorised readers receive its grade.

The trial counts each completed focused session and each started block of 90 accumulated match minutes as one observation. One, two and four observations raise confidence by one, two and three levels respectively, capped at good. Unplayed selections, cancelled sessions, passive team practice and retries earn no observations.

For the #271 goalkeeper check, run `node integration/assistant-playtest.mjs --keeper`. Compare handling, reflexes and distribution. The initial estimate spans at most 24 points for a mature player and 28 for a developing player. Neighbouring estimates overlap, so a ten-point difference can move the displayed range without revealing the exact skill.

A player below 45% of their forecast midpoint receives extra uncertainty in both estimates. For skill 47 the initial estimate is 36–64 and a cheap coach sees 38–62. Each of the first two observations removes one point of uncertainty from each end alongside the normal confidence improvement. The generational bot always sees the actual skill. Even the best coach gets a forecast for potential. The game keeps its separately drawn development ceiling private.

Exact values previously delivered to browsers cannot be recalled. New Coast draws use private skill rolls. Existing signed players and frozen fixtures retain their original playing values. Recheck the draft, squad, live match and replay tests before changing any player payload. Human playtesting and grade calibration remain release checks.

## Phase 2 specialist trial (#266, #272)

After signing the Coast squad, the owner can open **Staff Room → Browse specialists**. The directory compares each job, the squad evidence available for it, preferred formation, style, risk and price. Each specialist can take one contract per game week. The free assistant and manual controls remain available.

The trial gives each club 1,000 test BB per game week (24 real hours). These provisional prices let us test trade-offs. For example, an assistant, first team coach and director together use the full allowance.

| Specialist | Report | Test BB |
| --- | --- | ---: |
| Assistant manager | Compare two forwards | 350 |
| First team coach | Plan a named session or suggest a midfielder | 250 |
| Scout | Compare candidates from the original Coast draft | 150 |
| Youth coach | Identify a prospect aged 23 or under | 300 |
| Tactical analyst | Review up to three results | 200 |
| Fitness coach | Check recent minutes | 150 |
| Director of football | Suggest cover for the oldest player | 400 |

Review the remaining allowance and expiry before signing. The server checks the owner, squad version, week, price, available evidence and remaining allowance. It saves the report and debit together. If the wallet declines or the connection drops, reload the Staff Room to check for delivery before retrying. Repeat bookings are blocked. A handover preserves spending and hides the previous owner's reports. Reports leave the Staff Room at the weekly reset.

### Instructions and evidence (#273, #277, #278)

**Advise** gives an opinion. **Prepare** adds a private draft to review. The owner selects constraints from fixed options. Player names and match comments are display text and cannot issue instructions. No specialist can sign a sheet, publish, bid or renew.

**Delegate** is available only to the first team coach. It authorises one named focused session for the contract, including a two-report bundle. The report fee covers analysis. A blocked session costs no extra fee. The coach checks the last three matches, the signed minutes ceiling, the reserved game day, active division fixtures and one game day on either side of a recorded fixture. The normal training queue checks availability, registration, transfer status and the same six club and two player limits as manual work. Existing sessions take priority. The free assistant skips the named player. A manager can stop a session in Training or the owner can revoke the duty in the Staff Room. A released session never silently rebooks.

The scout filters historical draft profiles by maximum cost, age, position, role and preferred trait. Results use visible specialities and original prices. Availability on today's market is unknown. Tactical and fitness reports use the club's completed matches and link to the source records. The coach has no access to private opposition ratings.

### Pricing and settlement (#274–276)

The owner can sign a recurring spending limit from 0 to 1,000 test BB. This caps a separate simulated weekly income. It cannot draw on wages, grants, recruitment credit or a token account. Arrears, unresolved payroll and pending disbursements pause spending. A budget of 200 covers one scout report and leaves 50. A weekly scout bundle requires 270. The study example with 500 income, 200 wages and 100 restricted funds leaves 200 available.

One report arrives on signing. A two-report bundle costs 10% less than buying twice. The first delivery earns half, with the balance held until the owner collects the second assessment from halfway through the remaining week until reset. A fresh assessment may repeat advice when evidence is unchanged. Cancel to release the unused hold. Expiry releases it automatically. Renewal needs a new signature in the next week. The comparison price for 52 game weeks (52 real days) assumes two reports per week at 20% off. Season commitments are unavailable in this trial.

### Service checks (#279, #115, #246)

The weekly statement shows contracted and completed reports, average test BB per delivery, released amounts and model calls. Reports use deterministic local rules with zero model calls and zero automatic delivery retries. Each receipt allows one follow-up. Reopen the Staff Room for current status after an outage. Follow-up reminders are in-app only. Earlier receipts show the last 14 orders without report text.

Run `node --test`, `node scripts/staff-room-browser.mjs` and `node --test integration/division-browser.mjs` in `matchday`. Human trials should record whether a manager would buy again at the quoted price, weekly income, time saved and missed deadlines. Automated bookings provide no evidence of real demand. Any inference service needs its own measured cost per successful delivery.

The trial has no treasury allocation or on-chain settlement. Funding requires approved prices, real income reservations, signed RPC tests against the funded flow, independent security review and explicit launch approval. Keep those gates and human willingness-to-pay evidence open before Phase 3.

## Phase 3 local career study (#280, #281)

Open **Staff Room → Browse specialists → Club history**. Each card shows the specialist's experience with the current owner at this club. The study is private. It cannot establish a public reputation, a coach's market value or the terms of a future rental. The Phase 2 funding and demand gates remain open.

The history counts signed appointments, reports delivered and named sessions with a completed development record. It shows the six latest appointments. Squad stars are a rounded average of visible technical estimates for available players at hiring, with at least eleven readings required. Older appointments without a snapshot stay unrated. The history omits private instructions, individual skill changes and player identities.

Wins, draws and losses describe the club's competitive results recorded after hiring and before expiry or cancellation. Friendlies and rulings are excluded. Several specialists may see the same match. A team result cannot demonstrate which advice the manager followed or how much the coach contributed.

### Trial progression

One completed, uncancelled week earns one credit when the club recorded a competitive match during the appointment or the specialist completed a named development session. A bundle, an additional fixture, a larger winning margin or a higher fee adds no extra credit. A new owner starts with an empty private history.

| Verified weeks | Club record | Qualification |
| --- | --- | --- |
| 0–2 | Provisional | Trainee |
| 3–7 | Established | Qualified |
| 8 or more | Experienced | Senior |

### Scout qualifications and costs (#305)

After signing the Coast squad, open **Staff Room → Browse specialists → Amadou Diallo**. Choose scouting quality before signing. Prices below use the trial staff allowance in test BB.

| Qualification | Current skill 47 before observations | One report | Two reports |
| --- | --- | ---: | ---: |
| Trainee | Mid · 45–55 | 150 | 270 |
| Trainee with upgraded coverage | Good · 45–50 | 300 | 540 |
| Qualified or Senior | Good · 45–50 | 150 | 270 |
| Senior with optional generational bot | Exact · 47 | 500 | 900 |

Both durations cover the rest of the current game week. The shortlist shows technical and potential stars. Authorised readers see the stronger of Diallo's coverage and the assistant grade on squad and match views. Hiring both adds no extra levels. Only explicit bot selection reveals exact current skills for free players in normal play. Potential stays estimated. Anyone who already saw a rating may remember it.

Cancel to end the upgrade immediately on subsequent reads. Delivered work remains charged. Check expiry, pending handover and a new owner for loss of coverage. Old receipts without signed scouting terms confer no upgrade. Other qualifications leave team permissions, training capacity and match performance unchanged. Confirm trial prices and demand in #274 and #279.

## Retired coaches and rentals (#282–285)

This local study uses the shared sporting register and Club office. It is separate from the seven directory specialists. Open **Staff Room → Retired coaches and rentals** or **Club office → Retired coaches** as a club owner. A new save has no retired coaches. Coast recruits without a registered retirement record cannot opt in.

### Eligibility and consent

A registered fictional player must have a settled retirement and a final service club linked to an office club through the payroll register. A previous owner has no claim. The pilot operator records a player's decision separately from the owner signing the appointment. Use only a local study database with a verified retirement. From `matchday`, substitute the database path and registered player ID in these examples.

```sh
node scripts/coach-consent.mjs <database> <player-id> opt-in
node scripts/coach-consent.mjs <database> <player-id> withdraw
```

Withdrawal is available until appointment and invalidates outstanding appointment terms. A fresh opt-in needs a fresh signature. The final club can appoint once, retaining the player's ID, playing position, retirement year, club and final service totals. Coaching does not revive the playing registration or mint an asset. Operator-recorded consent is a simulation. A public service needs an approved process for consent and later withdrawal.

### Proposed rights and availability

The club holds a right to schedule advice. There is no wallet custody, token issuance, exclusive title to a person or access to private ratings. Recovery and handover freeze changes and withdraw open listings. The successor keeps the club's rights and existing bookings. Previous readers' reports are removed on acceptance. Challenging a pending handover restores the same reader's access.

Choose own use for free or list the current or following game week. Each slot lasts 24 real hours from the shared week boundary. A current-week booking has only the remaining time. The right cannot be sold with open slots or live commitments. The owner can instead offer a free right for sale. A buyer confirms the exact price and receives the coaching right. The full sale price goes to the selling club. A club already holding three rights cannot buy another. Original appointments are independent of that purchase limit.

Each booking provides one position report. Collect during the signed interval. The coach reviews available players at their former position and suggests a training focus. A report has no authority to book training, change a sheet or spend club money. If there is no eligible player the booking can be cancelled. After delivery the coach remains exclusive until the slot ends.

### Trial accounting and verification

The exchange starts each club with a separate 1,000 non-withdrawable test BB. Trial price choices are 100, 250 and 500. A rental reserves the full amount. Cancellation or expiry before delivery returns it. Delivery credits 90% to the holder and 10% to a simulated platform account. The office checks that cumulative reservations equal held funds, owner income, platform fees and refunds together. Receipts and market totals show the largest holding and total supply. Self-rental is blocked. Multiple wallets and coordinated clubs can still distort demand. Never treat trial credits or bookings as evidence of real demand.

Run `node --test test/coach-market.test.mjs` and `node --test integration/coach-browser.mjs`. With the pinned Agave validator and SPL Token program from `scripts/test-payouts.sh`, run `node --test integration/coach-validator.mjs`. The validator test uses newly generated keys and temporary SPL accounts on loopback. It replays journal amounts, discards a payout response, reopens the client and resubmits the saved signed bytes, then verifies final balances. It does not deploy custody code or authorise live payments.

Funding requires demonstrated demand, review of concentration and abuse, an approved custody and settlement design, independent security review, signed real RPC tests of that design and explicit launch approval. Prices, fee split, purchase limits and transfer rights remain proposals.
