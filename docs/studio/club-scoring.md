# Club scoring playtest

[S03](backlog.md#s03) · [Task #227](https://github.com/DarthShoge/Ballerz-NFT/issues/227) · [Gameplay decision](https://github.com/DarthShoge/Ballerz-NFT/issues/227#issuecomment-7733656737)

For evenly matched clubs, aim for **2–3 goals and 18–30 shots combined per match, with fewer than 20% finishing 0–0**. Compare the four kickoff plans equally weighted. Inspect the breakdown for each plan as well. This is a local playtest target. Every score must come from the simulation. Preserve player development, substitutions and keeper contributions. Keep a calibration out of competitive use if it distorts these outcomes, fails a fresh sample or makes superior players ineffective.

## Reproduce the control

From `matchday` use Node 24 with the installed project dependencies.

```sh
node scripts/benchmark-clubs.mjs starter ai baseline 200 --summary
node scripts/benchmark-clubs.mjs starter ai repeat 100 --summary
node scripts/benchmark-clubs.mjs gap equal baseline 100 --summary
node scripts/benchmark-clubs.mjs gap reverse baseline 100 --summary
```

The four arguments select the following inputs.

| Input | Choices |
| --- | --- |
| Squad | `starter` uses the free squad on each side. `mixed` uses the first two draft squads. `gap` pairs 200 with 400. Use 0, 150, 200, 250, 300, 400, 500, 650, 850 or 1000 to give every player the same ability on both teams. |
| Control | `ai` uses the live computer manager. `fixed` freezes its initial counter plan with normal engine substitutions. `mirror` swaps the fixed clubs and their plans. `equal` gives both clubs the same starting tactics. `reverse` swaps those clubs. |
| Seed block | `baseline` starts at index 1, `repeat` at 1001 and `holdout` at 10001. Multiply each index by 1234. Reserve the holdout until a candidate is selected. |
| Seeds per plan | 1–200. The first club plays balanced and pressing football in both 4-4-2 and 4-3-3. Each plan uses the same seed indices. |

For skill controls in the original conversion, try `shooting` (finishing and composure), `passing` (passing, vision, touch and decisions), `movement` (off the ball) or `carrying` (dribbling). Only those outfield skills on both sides take the values of a 300 player. Keepers stay at 200.

Omit `--summary` for one JSON record per fixture with the seed, tactics, scores, changes and per-side statistics. The summary uses complete matches and counts abandonments separately. Scoreless is a count. The score histogram lists home goals first. Per-side figures are means. Possession is the engine's percentage of ball-in-play time. Attacks count possessions with a pass, carry or shot and final third counts those with such an action starting in the attacking third. Shots split into blocks, misses, woodwork and attempts on target. Cross-check on-target attempts against goals plus opposing saves.

The harness plays the live engine through half-time and normal substitutions. Fixed plans represent repeatable manager choices. They cannot measure how a person reacts to the score. The script has no wallet, database or network input. Substitute minutes include stoppage time and confer no experience.

## Baseline on 15 December 2026

Engine 13 with the [original squad conversion](https://github.com/DarthShoge/Ballerz-NFT/tree/84f505f941a9b67c39efc32c56f3e6ccaad3f809). Both clubs have free squads and the away manager is the computer.

| Plan | Matches | Goals | Shots | On target | xG | Saves | 0–0 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 4-4-2 balanced | 200 | 0.20 | 3.59 | 1.01 | 0.29 | 0.81 | 164 |
| 4-4-2 press | 200 | 0.31 | 5.97 | 1.75 | 0.48 | 1.45 | 145 |
| 4-3-3 balanced | 200 | 0.46 | 6.34 | 1.91 | 0.63 | 1.45 | 132 |
| 4-3-3 press | 200 | 0.60 | 9.25 | 2.84 | 0.90 | 2.24 | 118 |

The first block averaged 0.39 goals and 6.29 shots, with 559 scoreless draws in 800. The repeat averaged 0.42 and 6.22 with 282 in 400. Balanced 4-4-2 had more time with the ball in play (4,749 seconds) than pressing 4-3-3 (4,431 seconds) but fewer possessions reaching the final third by the definition above (68 versus 93). Formation changes also change personnel.

With 100 baseline seeds per plan, freezing the counter plan gave 0.29 goals and reversing the sides gave 0.28. Identical kickoff tactics yielded 0.81. The mixed draft teams against the computer averaged 1.85. The stronger side in the 200 versus 400 comparison scored 14.27 away and 14.39 at home with identical plans. Check both chance generation and conversion before changing the game. A finishing adjustment alone would leave very few chances in the starter fixtures.

## First-team friendlies

[Task #229](https://github.com/DarthShoge/Ballerz-NFT/issues/229) enables **friendly rating version 1** for new active-club friendlies, including two-manager invitations at acceptance. The engine remains version 13. On creation the server stores the eligible lineups and match inputs together. Tactical previews, kickoff and the bench use these same values. Existing fixtures keep the values and tactics with which they were created. The private values do not change the club profile, role eligibility, wages, training records, BB or league results.

The experiment uses 75% of each existing positional template at 200 ability. Each ability point above or below 200 changes creation skills (dribbling, off the ball, first touch, vision, passing) by 0.001, prevention skills (handling, reflexes, one-on-ones, tackling, positioning) by 0.004 and remaining skills by 0.003. This reflects how frequently small advantages compound during build-up. The existing profile bonus of two and whole training gains still apply. Each attribute stays within 1–20. Emergency stand-ins stay at one. Both clubs use the same function regardless of opposition, score and time.

The computer still fields the same free squad. It opens with a pressing 4-4-2, then reviews tactics and replacements at the existing times. Use the optional fifth argument to isolate this change. `original` is the default and reproduces the first benchmark. `ratings` applies only the new scale, retaining the counter plan. `friendly` uses both the new scale and the new opening. The individual skill controls only apply to `original`.

```sh
node scripts/benchmark-clubs.mjs starter ai baseline 200 ratings --summary
node scripts/benchmark-clubs.mjs starter ai holdout 200 friendly --summary
node scripts/benchmark-clubs.mjs starter equal holdout 200 friendly --summary
node scripts/benchmark-clubs.mjs mixed ai holdout 200 friendly --summary
```

### Results on 15 December 2026

Across 800 baseline games against the computer, the new scale alone produced 1.95 goals and 19.89 shots. With the pressing opener this rose to 2.45 goals and 26.71 shots, with 85 scoreless draws. The repeat block of 400 produced 2.25 goals and 26.10 shots, with 52 scoreless draws. We selected those parameters before inspecting the holdout.

| Holdout, 200 seeds per plan | Games | Goals | Shots | On target | xG | Saves | 0–0 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Starter, original AI | 800 | 0.45 | 6.33 | 1.80 | 0.58 | 1.35 | 545 |
| Starter, new AI | 800 | 2.33 | 26.16 | 10.88 | 2.54 | 8.55 | 99 |
| Starter, identical tactics | 800 | 2.66 | 28.28 | 11.55 | 2.91 | 8.88 | 90 |
| Mixed draft, new AI | 800 | 2.11 | 26.45 | 10.91 | 2.59 | 8.81 | 140 |

On those same starter seeds the new AI games had 6,840 keeper saves and 121,353 substitute minutes versus 1,083 saves and 116,269 substitute minutes on the original inputs. Both are sums. We reconciled every attempt to an outcome, every on-target attempt to a goal or opposing save, and appearances to starters plus substitutions. Goalkeeper ratings and individual training outcomes still need review before any competitive rollout. No friendly supplies league experience.

| New AI against starter, holdout | Goals | Shots | 0–0 |
| --- | ---: | ---: | ---: |
| Balanced 4-4-2 | 1.61 | 18.90 | 21% |
| Pressing 4-4-2 | 1.79 | 23.87 | 18.5% |
| Balanced 4-3-3 | 2.73 | 27.62 | 7% |
| Pressing 4-3-3 | 3.21 | 34.27 | 3% |

The pooled results meet the local targets. Specific plans fall outside them. Two pressing 4-3-3 teams averaged 4.41 goals and 42.86 shots. Two balanced 4-4-2 teams averaged 1.29 goals and 16.91 shots. Treat the formation gap as an open balance question. The first 100 holdout seeds per plan for mixed draft teams against AI yielded 1.98 goals and 81 scoreless draws in 400. The table includes those games in the expanded sample. With 200 seeds per plan the mixed baseline was also marginal at 1.98 goals, and the repeat was 2.04.

For the remaining equal-ability AI controls (0, 150, 250, 300, 400, 500, 650, 850 and 1000), 100 holdout seeds per plan gave 2.14–2.62 goals, 25.99–28.75 shots and 9.25–17.25% scoreless. With the same seed block and `gap equal`, the 400 team beat the 200 team 197 times in 400. With `gap reverse` the stronger team won 196. The stronger side still benefits without the original 14-goal average. These are repeated simulated controls. Real managers can change tactics, select different players and make different substitutions.
