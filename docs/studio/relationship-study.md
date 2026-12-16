# A week in the dressing room

Design exercise for [#245](https://github.com/DarthShoge/Ballerz-NFT/issues/245), [#100](https://github.com/DarthShoge/Ballerz-NFT/issues/100) and [#130 decisions 10–18](https://github.com/DarthShoge/Ballerz-NFT/issues/130). See [S17](backlog.md#s17), [role reviews](../../matchday/public/promise-review.js) and [renewal and claim rules](../../matchday/src/role-policy.js).

## Run the study

Use Node 24 with the locked matchday dependencies installed. From `matchday`, in a UTF-8 shell, run

```sh
node studies/relationships/build.mjs --private > dressing-room.html
node studies/relationships/build.mjs --public > club-update.html
node --test test/relationship-study.test.mjs integration/relationship-study-browser.mjs
```

Windows PowerShell users can pipe the output to `Set-Content -Encoding utf8 dressing-room.html` or `Set-Content -Encoding utf8 club-update.html`. Chromium is needed only for the browser test. These files use invented records from an alternative season. They contain no executable browser code. The manager file contains every sample observation. Share only the separate public example when testing what a supporter can see.

## Four conversations

| Player | Ask the manager to decide | What to check |
| --- | --- | --- |
| Sol, youth forward | Give him another chance here or explore a loan? | 354 of 360 minutes is a miss, regardless of results. Six new eligible games at 60 minutes each meet the remedy. Repeated changes of loan club without minutes earn no credit. |
| Ari, senior captain | Should a concern go to the squad? | One report stays private. Two different players with verified concerns on the same topic in fixtures 1 and 6 qualify. Fixtures 1 and 7 do not. Show the topic and opening fixture only. |
| Ben, reserve keeper | Does high standing substitute for starts? | Evidence determines the review. Discuss playing time privately. Keep selection, match performance, concern and renewal separate. |
| Leo, returning forward | What does a familiar manager remember? | A dated shared debut may inform trust. A new manager inherits commitments and starts neutral without pair history. No former-club notes, registration rights or reversal of a transfer. |

Compare an encouraging half-time talk, a challenge and silence. Reactions are authored examples of different player preferences. They carry no competitive effect. A captain change passes on only open team business. A private meeting never settles a contract. Keep all of this separate from wages, current ability, potential, ownership, locks, clock and publication.

## What is still a proposal

- **Evidence strength.** Temperament, adaptability and natural loyalty stay fixed. Each of five other private traits is assessed once at season end per player across clubs and loans. Compare a threshold of 2, 3 or 4 net verified fixture signals per point. Three positive signals yield one point at thresholds 2 and 3, zero at 4. Opposing evidence cancels before applying the threshold. Clamp annual changes to ±2 and scores to 1–100. This deterministic sensitivity check has no random seed. Test exposure bias for keepers and substitutes before choosing any weights. Reject a threshold if sparse observations or repeated reports can drive a full change.
- **Captain requests.** Explore one invitation per continuous period above the threshold. Reopening after a gap, captain eligibility and evidence corrections need a decision. No complaints or names go to the press.
- **Memories and talks.** Positive and Neutral illustrate two of five relationship states. A shared milestone is a starting point for discussion. Trust scoring remains open. Test how the other three states develop, when a role change ends access and how requests travel across clubs. Rehearse revocation before allowing assistant delegation.

## Limits and release evidence

The study assumes ordered, already adjudicated fixtures and one canonical club sequence. Its verified flags and user names are fixture data. No external input may assert them in a game. The examples call the existing promise review and expiry functions. They do not post a refusal, sign a role, record a complaint, make a transfer or authorise a loan. The connected-club example checks the immediate reclaim restriction after a refusal. A live flow must also check the signed agreement, actual loan minutes, ownership group history, eligibility, corrections and notice time.

Before a live design can ship, test durable identities and replay across processes, permissions on every projection, conflicting evidence, consent and disclosure after transfers, the six morale states and remedies, concurrent dismissals, and the real signed runtime and RPC boundaries if affected. Human playtest findings and design sign-off are outstanding.
