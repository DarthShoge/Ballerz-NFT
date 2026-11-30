# Reference careers for wingers and goalkeepers

In the first 18-fixture season, all 128 matched sets for each position met the agreed targets. The median reserve finished at 204.96 ability, the 30-minute substitute at 210.72 and the regular at 222.24. Over a full career, **70 of 128 regular wingers** and **118 of 128 regular keepers** reached 648 of their committed 720 ceiling. These are synthetic playtest results for candidate rates. [S14-04](https://github.com/DarthShoge/Ballerz-NFT/issues/86) · [Founder targets](founder-rules.md#career-development)

## Career outcomes

| Position | Workload | Peak ability, P10 / median / P90 | Median age at peak | Careers reaching 648 |
| --- | --- | --- | ---: | ---: |
| Winger | Reserve | 426.32 / 457.23 / 485.59 | 33.00 | 0/128 |
| Winger | Substitute | 496.32 / 534.30 / 570.71 | 34.02 | 0/128 |
| Winger | Regular | 627.46 / 648.99 / 664.04 | 33.13 | 70/128 |
| Winger | Regular, six missed fixtures | 621.27 / 644.96 / 660.68 | 33.60 | 55/128 |
| Winger | Regular, retires at 41 | 628.01 / 649.03 / 664.04 | 33.31 | 70/128 |
| Keeper | Reserve | 461.38 / 493.92 / 525.08 | 34.46 | 0/128 |
| Keeper | Substitute | 535.03 / 575.42 / 611.39 | 35.25 | 0/128 |
| Keeper | Regular | 648.76 / 668.61 / 682.86 | 33.42 | 118/128 |
| Keeper | Regular, six missed fixtures | 643.95 / 664.59 / 679.46 | 34.02 | 109/128 |
| Keeper | Regular, retires at 41 | 648.76 / 668.61 / 682.86 | 33.42 | 118/128 |

The injured regular missed six fixtures and 16 training weeks in the first season. Both positions finished that season a median of 13.44 ability points behind their healthy copies. Ordinary ageing continued during absence and training resumed on return.

Holding retirement at age 41 produced the same number reaching 648 for each position. In this cohort, changing retirement alone would leave the positional gap in place. The open balance decision is how often a continuously trained regular should reach 648 in each position. If the studio wants similar rates, vary the age when attribute decline begins and rerun the same seeds before adopting live growth rates.

## Reproduce the experiment

From the `matchday` directory, run the cohort, inspect one player's paired histories, or run the regression tests.

```sh
node scripts/calibrate-careers.mjs
node scripts/calibrate-careers.mjs --seed 42
node --test test/career-calibration.test.mjs
```

`reference-careers-v1` uses every integer seed from 1 through 128. Each seed fixes a player's growth multiplier (0.9–1.1), maturity offset (within one year) and year-end retirement draws. Each matched copy gets the same draws. Percentiles use nearest rank. The season target uses whole displayed ability. The career threshold uses the unrounded weekly peak.

- **Opportunity.** An 18-year-old starts at 180. Each healthy copy receives ordinary team training and one full-weight focused session in each of 52 game weeks. The 18 league fixtures fall in weeks 1, 4, …, 52. Workloads give 0, 30 or 90 minutes per fixture through the game's role-based weekly experience calculation. The injury control misses weeks 16 through 31 inclusive in season one. [League experience](../../matchday/src/league-experience.js)
- **Growth.** Four fractional contributions start at 45 each. A full training week adds a reference 0.10 physical, 0.14 technical, 0.08 reading and 0.04 decisions, plus 0.12 technical for the focused session. A full 90 adds 0.96 split across the role's reading and decisions skills. Growth tapers by 4.6 percentage points per maturity year beyond 24, to a floor of 20%. In the final 120 points below the ceiling it also scales with remaining headroom. These contributions are units of overall ability in the experiment.
- **Ageing and retirement.** Pace and crossing begin declining after maturity ages 27 and 32. Reflexes and handling begin after 30 and 35. Each week the loss is 0.065% of the physical contribution or 0.012% of the technical contribution per maturity year beyond that attribute's onset. The outfield retirement curve runs from 32 to 38. The candidate keeper curve shifts those probabilities three years later. Median simulated retirement ages were 35 and 38. [Finite careers decision](../adr/0010-generate-footballers-with-finite-careers.md)
