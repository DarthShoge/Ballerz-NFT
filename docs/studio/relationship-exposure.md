# Can a reserve keeper get a fair personality review?

Design exercise for [#245](https://github.com/DarthShoge/Ballerz-NFT/issues/245) and [#130](https://github.com/DarthShoge/Ballerz-NFT/issues/130) · [Dressing room](relationship-study.md)

A starter can generate many more observations than a reserve. A service that simply counts favourable events can reward the opportunity to play. A salary, transfer, coach subscription or club purchase must never buy a personality change. No live assessment, trait weight or additional source of evidence is introduced here.

## How often would a rating change?

The example starts away from either end of the private scale. The [existing study](../../matchday/studies/relationships/scenarios.mjs) gives one point for each three net signals, with a two-point limit in either direction. Holding the probability of a favourable observation constant at 65% illustrates the effect of sample size.

| Assumption | Probability of a gain |
| --- | ---: |
| Three independent signals | 27.5% |
| Six independent signals | 31.9% |
| Eighteen independent signals | 72.8% |
| Three pairs with the second observation in each pair no better than chance | 19.3% |

At even odds, an 18-observation player still has a 48.1% chance of moving in either direction combined. A zero group average hides those individual changes.

## Could fixed observation opportunities work?

One proposal preselects two observations in each of three six-fixture windows. Missing reports are recorded as missing. They cannot be replaced by extra reports later or by duplicating evidence at a new club. Keep **insufficient evidence** distinct from **no change**. A reserve with only three reports would receive no assessment under this proposal. A conversation alone establishes no additional evidence.

Giving everyone the same number of reports does not guarantee equal quality. At even odds six independent observations produce a two-point change 3.1% of the time. If every second report repeats its partner, that rises to 25%. Unique identifiers prevent duplicate counting but cannot establish that two observers independently assessed different events.

**Report selection matters.** If every observation is an independent coin flip, six reports fixed in advance give a 10.9% chance of a gain. Keeping the most favourable six after seeing all eighteen raises the chance to 98.5%. This is a deliberately biased comparison. An observed positive record is much less meaningful if a manager, club or agent can suppress earlier reports.

For a future playtest, measure coverage and correlation by position, injury and minutes played. Compare independently selected observations with manager-selected opportunities. Check that missed opportunities cause no negative marks and that new staff, connected clubs and loans cannot reset the assessment.

## Reproduce

From `matchday` run `node --test test/relationship-exposure.test.mjs` using Node 24. Open section 07 of the private [dressing room walkthrough](relationship-study.md) for a short comparison. To inspect all 39 aggregate examples, run `node studies/relationships/exposure.mjs`. The study enumerates outcome probabilities, including all 64 possible sign patterns for six observations. Cross-checks include closed-form probabilities, directional symmetry, threshold changes, zero observations, replay on loan, missing slots and contradictory reports. Signed contracts, private conversations, sporting outcomes and the production engine remain unchanged.

All probabilities are hypothetical. These examples do not measure actual ability, behaviour or human preference. The study returns summary probabilities and uses no private player data.
