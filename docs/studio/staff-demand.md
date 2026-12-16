# When a busy coach has to ration work

Design evidence for [#115](https://github.com/DarthShoge/Ballerz-NFT/issues/115) and [#246](https://github.com/DarthShoge/Ballerz-NFT/issues/246) · [Staff desk](staff-study.md)

The question is how to protect other clubs when a service keeps failing. Eight clubs in an illustrative 80-club pilot either receive every report, experience one failed first attempt each, or see every request fail. All other clubs receive their work whenever capacity is available. The experiment assumes all 80 orders arrive before the first attempt and every club has the same deadline.

Use Node 24 from `matchday` and run `node --test test/staff-demand.test.mjs`. The tests exercise 168 combinations of policy, service quality, control assumptions and capacity. Every case runs again with 100 requests per club. The roster, links between clubs and failures are fixed fictional inputs. No service is called.

## Compare an outage with normal service

Open **Service capacity** in the [offline staff study](staff-study.md). Start with all eight clubs failing and 240 attempts. Open Costs and unused attempts in each section. Then try normal service. Finally select the first-attempt failure example, raise capacity to 480 and compare shared control with independent clubs. This view uses only aggregate totals generated at build time.

Each order reserves 600 test BB, and needs three successful attempts to complete. Each order is capped at six attempts. The table gives the first eight clubs one shared controller and the service a total budget of 240 attempts. An incomplete order earns only the delivered portion. Unused BB goes back to the originating club in this exercise.

| Allocation proposal | First eight calls during outage | Other clubs receiving all three items | Spare calls | First eight finishing when healthy |
| --- | ---: | ---: | ---: | ---: |
| Finish one club before the next | 48 | 64 of 72 | 0 | 8 of 8 |
| One turn per club per round | 24 | 72 of 72 | 0 | 8 of 8 |
| Six attempts across the whole linked group | 6 | 72 of 72 | 18 | 0 of 8 |
| Six retries across the group, with normal first attempts | 14 | 72 of 72 | 10 | 8 of 8 |

Each attempt costs the provider even if no plan is delivered. At an illustrative USD 0.02 a call, the last two outage cases would cost USD 4.44 and USD 4.60 respectively. This excludes admission, traffic, hosting and support costs. There is no assumed conversion rate between BB and dollars.

## How much does a shared limit cost a healthy club?

An absolute six-call limit across eight linked clubs gives just six clubs even a first plan. A retry limit alone lets all eight finish under normal conditions. But when the first attempt for each of the eight fails and service immediately recovers, two still receive no plan with that retry limit, even with 480 total calls available. No shared classification should be imposed based on a shared network or device alone.

**Proposed next playtest.** Start with one turn per club before retries. Rotate the starting place to avoid giving the same clubs first access every day. In an unchanged group of 80 independent clubs competing for 40 first attempts each day, rotating once a day gives every club a turn on 40 of 80 days. Try clubs arriving and leaving, competing deadlines, disconnected providers, appeals and changes in control before deciding whether an additional shared ceiling is warranted.

## Limits of this evidence

The study drops duplicate approvals using a fixed roster and replays each delivery receipt. No second request can buy a better position. Independent provider verification, identity resolution, durable billing, concurrency, cancelled work and fairness across actual time zones remain separate problems. No fee, service policy, sharing rule or sporting change has been approved. Training and manual play are outside this calculation.
