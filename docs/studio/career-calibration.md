# Reference careers for wingers and goalkeepers

In the first 18-fixture season, all 128 matched sets for each position met the agreed targets. The median reserve finished at 204.96 ability, the 30-minute substitute at 210.72 and the regular at 222.24. Over a full career, **70 of 128 regular wingers** and **96 of 128 regular keepers** reached 648 of their committed 720 ceiling. These are synthetic playtest results for candidate rates. [S14-04](https://github.com/DarthShoge/Ballerz-NFT/issues/86) · [Founder targets](founder-rules.md#career-development)

## Career outcomes

| Position | Workload | Peak ability, P10 / median / P90 | Median age at peak | Careers reaching 648 |
| --- | --- | --- | ---: | ---: |
| Winger | Reserve | 426.32 / 457.23 / 485.59 | 33.00 | 0/128 |
| Winger | Substitute | 496.32 / 534.30 / 570.71 | 34.02 | 0/128 |
| Winger | Regular | 627.46 / 648.99 / 664.04 | 33.13 | 70/128 |
| Winger | Regular, six missed fixtures | 621.27 / 644.96 / 660.68 | 33.60 | 55/128 |
| Winger | Regular, retires at 41 | 628.01 / 649.03 / 664.04 | 33.31 | 70/128 |
| Keeper | Reserve | 438.74 / 469.92 / 499.57 | 34.15 | 0/128 |
| Keeper | Substitute | 512.74 / 551.97 / 589.55 | 36.02 | 0/128 |
| Keeper | Regular | 637.65 / 655.57 / 669.97 | 34.02 | 96/128 |
| Keeper | Regular, six missed fixtures | 633.48 / 651.98 / 666.57 | 34.48 | 82/128 |
| Keeper | Regular, retires at 41 | 637.65 / 655.57 / 669.97 | 34.02 | 96/128 |

The injured regular missed six fixtures and 16 training weeks in the first season. Both positions finished that season a median of 13.44 ability points behind their healthy copies. Ordinary ageing continued during absence and training resumed on return.

On 30 November 2026, the studio selected maturity age 28 for the keeper reflex playtest. Moving the onset from 30 to 28 reduced the number of regular keepers reaching 648 from 118 to 96 in the same 128 careers. On the next 512 seeds (129 through 640), 381 keepers (74.4%) and 277 wingers (54.1%) reached 648. The roughly 20 percentage point gap is an observed playtest result. Live ageing rates remain open. [Age-30 baseline](https://github.com/DarthShoge/Ballerz-NFT/blob/e51b03f/docs/studio/career-calibration.md) · [Comparison of decline and retirement ages](https://github.com/DarthShoge/Ballerz-NFT/issues/86#issuecomment-7265862365)

## Six missed fixtures

The S15-01 playtest follows the same 128 synthetic seeds under three workloads. A healthy regular plays and trains, a second copy keeps training but misses the matches, and an injured copy misses both. At ages 18, 32 and 36, all three start from the same healthy player's banked attributes at the end of week 15. The absence covers weeks 16–31, costing six full fixtures (540 minutes) and 16 training weeks. Each new age comparison starts from an uninterrupted career, with survival held constant to observe veterans. [Source decision](founder-rules.md#career-development) · [Issue #89](https://github.com/DarthShoge/Ballerz-NFT/issues/89)

| Position and age | Change during absence from ordinary ageing | Shortfall from missed training | Additional shortfall from missed matches | Total gap to healthy copy |
| --- | ---: | ---: | ---: | ---: |
| Winger, 18 | 0.00 | 7.66 | 5.75 | 13.41 |
| Keeper, 18 | 0.00 | 7.66 | 5.75 | 13.41 |
| Winger, 32 | −3.93 | 2.87 | 2.10 | 4.97 |
| Keeper, 32 | −3.52 | 2.62 | 1.91 | 4.53 |
| Winger, 36 | −4.55 | 2.11 | 1.57 | 3.67 |
| Keeper, 36 | −3.75 | 1.84 | 1.36 | 3.20 |

Figures are mean ability contributions. The first column measures change from the injured player's own starting value. The last three compare the controls at the end of the absence. Rounding can affect the totals.

For this comparison, the winger splits the existing reading contribution and its ordinary training allocation equally between off-the-ball movement and positioning. Match minutes still credit off-the-ball movement and decisions. This preserves the reference career's total ability and lets us measure defensive positioning separately. At age 32 the healthy winger lost 3.14 pace points and gained 0.24 positioning points. The injured winger lost 3.72 pace points and held positioning. At the same age, the healthy keeper gained 1.40 handling points while losing 2.99 reflex points. The injured keeper held handling and lost 3.52 reflex points.

On return, all players resumed ordinary training in week 32 and played their first full fixture in week 34. At age 36, ability still fell slightly over those three weeks on average (0.16 for wingers and 0.11 for keepers) as ageing continued. The simulation applies no injury-specific permanent deduction. These results quantify the opportunity cost under that rule.

From `matchday`, run `node scripts/compare-injury.mjs` for the full three-control breakdown and `node --test test/position-injury.test.mjs` to verify banking, ageing and recovery.

## Reproduce the experiment

From the `matchday` directory, run the cohort, inspect one player's paired histories, or run the regression tests.

```sh
node scripts/calibrate-careers.mjs
node scripts/calibrate-careers.mjs --seed 42
node --test test/career-calibration.test.mjs
```

`reference-careers-v2` uses every integer seed from 1 through 128. Each seed fixes a player's growth multiplier (0.9–1.1), maturity offset (within one year) and year-end retirement draws. Each matched copy gets the same draws. Percentiles use nearest rank. The season target uses whole displayed ability. The career threshold uses the unrounded weekly peak.

- **Opportunity.** An 18-year-old starts at 180. Each healthy copy receives ordinary team training and one full-weight focused session in each of 52 game weeks. The 18 league fixtures fall in weeks 1, 4, …, 52. Workloads give 0, 30 or 90 minutes per fixture through the game's role-based weekly experience calculation. The injury control misses weeks 16 through 31 inclusive in season one. [League experience](../../matchday/src/league-experience.js)
- **Growth.** Four fractional contributions start at 45 each. A full training week adds a reference 0.10 physical, 0.14 technical, 0.08 reading and 0.04 decisions, plus 0.12 technical for the focused session. A full 90 adds 0.96 split across the role's reading and decisions skills. Growth tapers by 4.6 percentage points per maturity year beyond 24, to a floor of 20%. In the final 120 points below the ceiling it also scales with remaining headroom. These contributions are units of overall ability in the experiment.
- **Ageing and retirement.** Pace and crossing begin declining after maturity ages 27 and 32. Reflexes and handling begin declining after maturity ages 28 and 35. Each week the loss is 0.065% of the physical contribution or 0.012% of the technical contribution per maturity year beyond that attribute's onset. The outfield retirement curve runs from 32 to 38. The candidate keeper curve shifts those probabilities three years later. Median simulated retirement ages were 35 and 38. [Finite careers decision](../adr/0010-generate-footballers-with-finite-careers.md)
