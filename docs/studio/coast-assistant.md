# Coast assistant and practice matches

Playtest decision from manager feedback on 20 December for #130, #227, #229, S19-01 and S14-01. Local Coast trial only.

* Before an appointment, a draft shows an initial assessment, role, fee and age. With a signed appointment the owner gets a more precise assessment and may spend the existing one forecast swap. A dismissed assistant cannot supply new forecasts. Nobody sees the private development limit.
* Free assistant. The owner signs the mode and club version. Scouting is included. Optional XI selection uses eligible players when a new fixture opens. A human can change the XI and must kick off. Training fills unused weekly slots after existing plans. No extra sessions, transfers, spending, custody or token rights. Revocation stops future work. Restart and replay cannot repeat bookings.
* A practice side starts about 5% below the current squad by position. Use paired seeded exhibitions against the old control. Check both free and fully spent squads for an advantage without a guaranteed win. Never adjust scores or competitive opponents. Keep existing fixture snapshots.
* Compare rushed passing under pressure with normal passing using the same players and seed. Revisit tuning if stronger technique fails to reduce rushed errors or equal clubs leave the #227 scoring envelope.

## Staff Room trial

[Coaching roadmap #266](https://github.com/DarthShoge/Ballerz-NFT/issues/266) · [S19](backlog.md#s19) · [AI staff decisions](founder-rules.md#ai-staff)

1. Open **Staff Room** on Manager home or in recruitment. As owner, hire the assistant for 0 BB. Compare the scout's assessment across the three candidates in the selected price tier. Change tiers and verify the advice changes with the candidates.
2. Enable XI and training duties. Check the positions and strengths on Manager home. Open the role planner and choose **Try assistant XI**. Changes stay in the draft until signed. While selection is delegated the assistant picks again for each new fixture. Disable selection to start from your own saved XI.
3. Review the training decisions. The assistant compares two skills from the player's draft profile and favours development roles. Cancel a pending session before it runs and use the freed slot manually. Dismiss the assistant and check that manual plans survive and the next fixture uses your plan.

From `matchday`, run `node --test test/coast-recruitment.test.mjs test/coast-practice.test.mjs` for signed actions, eligibility, slot recovery and appointment changes. Run `node scripts/staff-room-browser.mjs` with Playwright Chromium or set `CHROME_PATH` to a local browser. This uses fictional data and a rejected wallet connection. Record human playtest observations separately in #271.

## Scout reports in the local trial

[#286](https://github.com/DarthShoge/Ballerz-NFT/issues/286) shows technical skill and potential separately out of five stars. Technical stars summarise the player's position-specific skills. The potential estimate shows the likely star rating and its range. Paid recruits retain their individual skill readings. For a free footballer with a skill of 47 and no extra development uncertainty, the reports look like this.

| Appointment | Reading |
| --- | --- |
| No assistant | 40–80 |
| Cheap | 40–60 |
| Mid | 45–55 |
| Good | 45–50 |
| Generational | 47 |

The free assistant starts at cheap grade. In a private test database the league operator can send `{"action":"scout-grade","club":"<club id>","grade":"mid"}` to `node scripts/starter-review.mjs <database>` on standard input. The accepted grades are `cheap`, `mid`, `good` and `generational`. Owners can change duties. Dismissal ends the appointment and hiring anew starts at cheap. Only the current club's authorised readers receive its grade. Paid hiring terms belong to Phase 2.

The trial counts each completed focused session and each started block of 90 accumulated match minutes as one observation. One, two and four observations raise confidence by one, two and three levels respectively, capped at good. Unplayed selections, cancelled sessions, passive team practice and retries earn no observations.

For tuning, a player below 45% of their forecast midpoint receives extra uncertainty in both estimates. A cheap coach initially sees 35–65 for the example skill. Two observations remove the extra uncertainty. The generational bot always sees the actual skill. Even the best coach gets a forecast for potential. The game keeps its separately drawn development ceiling private.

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

**Advise** gives an opinion. **Prepare** adds a private draft to review. The owner selects constraints from fixed options. Player names and match comments are display text and cannot issue instructions. No specialist can sign a sheet, publish, bid, change a scouting grade or renew.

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

These provisional labels describe experience within the specialist's field. They leave scouting precision, team permissions, training capacity, match performance and pricing unchanged. Human playtesting should check whether managers understand the distinction between experience and effectiveness before any wider use.
