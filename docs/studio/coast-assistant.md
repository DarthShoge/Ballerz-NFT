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
