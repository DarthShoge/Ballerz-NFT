# 0021 · Share the weekly training allowance

14 December 2026 · Local playtest · [S14-01](../studio/backlog.md#s14-01) and [S14-02](../studio/backlog.md#s14-02) · [Founder rules](../studio/founder-rules.md#focused-sessions)

## Decision

A signed plan records the manager, origin, access epoch, squad, week, expiry, unique ID, exact primary and optional backup, skills, current authority proofs and repeat choice. A separate signed stop identifies the plan and club. Existing owner and manager appointments allow planning. Coaches retain their recommendation permission. A registered title follows the designated manager of the controlling club during a confirmed loan. The private server journal is trusted for finality, appointments and availability. No training currency, SPL operation or additional chain authority is created.

The worker takes a SQLite write lock, checks control and availability again, and writes the outcome, development and report together. It checks every 15 seconds while Matchday runs. Allow one minute before execution for cancellation. A reserved slot counts toward capacity. Completion consumes it. A cancellation or skip releases it. Work that misses the week boundary expires. The first tick after downtime schedules only the current game week. Active repeating plans have a six-plan limit per club and two per primary. A one-off can reuse capacity released after a skip. A backup can use only an available slot of its own and takes the original club slot. Its own completion history determines 100% or 50%. Sale, loss of permission, loan handover, retirement or recovery can invalidate the plan. Recheck a replacement's proof even when the original is still controlled.

The existing one-off loan desk and this worker share focused_sessions. A linked office and sporting club share the payroll club allowance. The original mint or permanent club-bound ID follows the player. Only the private operator records a training rest day. Starter injuries also apply. League minutes, private role decisions and manual result imports remain separate. The authenticated training view returns only the current manager's squads, with up to 60 of the latest runs across this week and last. The existing loan report gives parents completed work.

## Playtest measurements

Use the [career study](../studio/career-calibration.md) as a starting point. Under this flat pilot rule team training contributes 360 thousandths once per available player per game week. Focus contributes 120 then 60 to overall progression, with the same increment to the chosen skill up to 20. Overall fractions carry across weeks. Enforce the private issued ceiling where known and the scale limit of 1,000 elsewhere. Use the latest verified readings and committed skills. Where a starter lacks a skill rating, initialise that skill at one plus the whole current ability divided by 50, rounded down and capped at 20. A missing market assessment records workload only. No backfill is awarded on later verification.

In `matchday/test/loan-training.test.mjs`, seed 1402 varies worker order and retries across 18 weeks. An assessed keeper and outfielder each gain 9.720 points with two focuses per week, compared with 6.480 from team work alone and 10.800 for a hypothetical second full session. Revisit the rule if duplicate processing, role, spending or club history can change the same completed workload. The separate full career experiment covers match experience, age and taper. These pilot numbers do not set live ageing or wage policy.

## Operating limits

Use the shared world start. For an isolated office without one, game weeks start at midnight UTC. Establish the season before admitting registered players. Preserve the database across restarts and keep the clock, trusted operator files and title journal consistent. Back up before rollout. Pause the worker by stopping Matchday during recovery and reconcile the journal before reopening. Restoring a stale copy can lose a signed stop or completed result.

The progress journal feeds development and existing ability sampling. Starter sheets and the friendly simulation keep their original roster snapshots. The local pilot scans squads synchronously. A funded rollout still needs multi-club load testing, calibration, independent review of trust and privacy, and reconciliation against the live registration service.
