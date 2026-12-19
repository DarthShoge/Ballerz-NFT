# Coast League scoring study · 19 December 2026

## What to try this week

Start with the players and approach you want. Spend time at half-time comparing shots on target, who is tiring and the effect of your next substitution. Record the opening approach, the opponent and your changes. A scoreless match can be a consequence of the way two sides set up.

Leave scoring and rewards unchanged for this trial. Across 32,400 matched starts without a coach changing tactics, the average was **2.039 goals, 20.582 shots and 16.873% scoreless draws**. The target is 2–3 combined goals, 18–30 combined shots and fewer than 20% scoreless draws. Each of the five pooled runs met it. Some pairings missed it by a wide margin.

## Design

Each run used 30 deterministic draws, nine opponents, three formations, four recruitment templates, five styles and two venue assignments. Each grouping below reuses games within the run. These are matched simulation comparisons. They do not estimate player behaviour or the chance that a particular manager will win. The 162,000 matches used no wallets or live saves. None were abandoned.

- Control uses the generated opponent model. The opponent starts with its assigned playing style, own roster and normal XI. Holdout repeats that design with fresh draws.
- Matched gives the other side the same budget template, formation and style with independent player draws. Only the opponent has computer management.
- Both passive removes the computer manager from that matched setup. Engine substitutions can still happen.
- Rotating keeps the cost template matched while changing the opponent’s style and formation. Each opponent plays each shape over a three-draw cycle. The opponent retains computer management.

The manager side receives no human tactical input after kickoff. Each run mirrors venues and uses common kickoff seeds across alternatives. The generator pins the opponent's declared approach to a roster construction pattern. Treat a comparison between two AI styles as a comparison of whole opponents. Repeated seeds and shared players mean the games are correlated.

| Run | Goals | Shots | 0–0 | Manager points per game | Minutes in play |
| --- | ---: | ---: | ---: | ---: | ---: |
| Control | 2.104 | 19.998 | 13.457% | 1.513 | 72.28 |
| Holdout | 2.108 | 20.054 | 13.253% | 1.507 | 72.291 |
| Matched | 2.105 | 20.341 | 15.244% | 1.047 | 73.031 |
| Both passive | 2.039 | 20.582 | 16.873% | 1.349 | 73.671 |
| Rotating | 2.162 | 21.025 | 13.867% | 1.06 | 73.557 |

Each pair shows the manager first and the opponent second across both venues.

| Run | Goals | Shots | On target | xG | Saves | Subs |
| --- | --- | --- | --- | --- | --- | --- |
| Control | 1.195 / 0.909 | 10.023 / 9.975 | 4.369 / 3.797 | 1.039 / 1.103 | 2.887 / 3.174 | 2.995 / 3.007 |
| Holdout | 1.196 / 0.912 | 10.029 / 10.025 | 4.369 / 3.809 | 1.04 / 1.106 | 2.898 / 3.174 | 2.994 / 3.007 |
| Matched | 0.946 / 1.158 | 9.25 / 11.091 | 3.944 / 4.847 | 1.016 / 1.236 | 3.689 / 2.998 | 2.996 / 3.01 |
| Both passive | 1.028 / 1.011 | 10.321 / 10.261 | 4.445 / 4.419 | 1.118 / 1.11 | 3.407 / 3.417 | 2.994 / 2.994 |
| Rotating | 0.961 / 1.201 | 9.445 / 11.58 | 4.066 / 5.09 | 1.025 / 1.277 | 3.889 / 3.105 | 2.993 / 3.007 |

## Where the averages hide problems

The passive pairs produced 27.21% goalless matches for two defence-first squads and 7.864% for two attack-first squads. Two high presses averaged 36.232 shots. Two wing-play sides averaged 13.914. The engine therefore allows specialisation to show up on the pitch, but the tactical extremes need a closer look.

A 4-2-3-1 earned 1.804 points per match against the generated mix and 1.053 with rotating opponents. With matching investment and varied opposition it earned 1.551 against 4-4-2 and 0.668 against 4-3-3. Keep the registered opponent squads stable for the pilot. Before changing the engine, vary each opponent's opening formation independently of its budget and style in a separate draw. Recheck the control and holdout. Compare the chance locations and finishing of both sides, particularly the difference between the control’s xG and goals.

The first five numeric columns show manager points per game. The final three columns describe both passive sides combined. The rows for free, spread, finish and back correspond to the four draft templates.

| Selection | Control | Holdout | Matched | Both passive | Rotating | Goals | Shots | 0–0 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| free | 1.313 | 1.300 | 1.046 | 1.402 | 1.048 | 1.965 | 19.912 | 16.407% |
| 4-4-2 | 1.391 | 1.375 | 1.142 | 1.325 | 0.975 | 1.734 | 19.089 | 19.333% |
| balanced | 1.512 | 1.481 | 1.040 | 1.390 | 1.099 | 2.205 | 21.05 | 12.377% |
| press | 1.851 | 1.832 | 1.218 | 1.387 | 1.177 | 3.013 | 36.232 | 8.981% |
| counter | 1.480 | 1.485 | 0.995 | 1.308 | 1.038 | 1.575 | 12.987 | 22.13% |
| wing | 1.192 | 1.197 | 0.924 | 1.313 | 0.865 | 1.474 | 13.914 | 24.877% |
| possession | 1.530 | 1.541 | 1.057 | 1.347 | 1.124 | 1.93 | 18.725 | 16.003% |
| spread | 1.609 | 1.596 | 1.040 | 1.297 | 1.048 | 1.996 | 20.878 | 16.012% |
| finish | 1.631 | 1.632 | 1.041 | 1.367 | 1.076 | 2.813 | 22.597 | 7.864% |
| back | 1.498 | 1.501 | 1.059 | 1.331 | 1.070 | 1.383 | 18.94 | 27.21% |
| 4-3-3 | 1.343 | 1.335 | 1.038 | 1.376 | 1.153 | 2.287 | 21.478 | 15.685% |
| 4-2-3-1 | 1.804 | 1.811 | 0.960 | 1.346 | 1.053 | 2.096 | 21.178 | 15.602% |

## Reproduce

Run from `matchday` with the locked dependencies. Each command prints JSON on standard output. The checks in `test/coast-study.test.mjs` compare the runner with a real fixture timeline.

```sh
node scripts/coast-study.mjs 30 control --styles --mirror
node scripts/coast-study.mjs 30 holdout --styles --mirror
node scripts/coast-study.mjs 30 control --styles --mirror --peers
node scripts/coast-study.mjs 30 control --styles --mirror --peers --no-coach
node scripts/coast-study.mjs 30 control --styles --mirror --rotate
```

This is recruitment-cohort evidence for #227 and #244. It does not replace the full ability-range regression, live tactical decisions or timed human sessions.
