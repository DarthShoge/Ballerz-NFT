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
