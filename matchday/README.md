# Ballerz Matchday

Manager home uses the signed-in wallet to resume registration, select a club and review its squad, inbox, fixtures and wallet. The separate **Practice match** opens a demo where two managers take charge of Northbank Athletic and Eastport Rovers. Each club has 17 fictional players. Inspect their attributes, pick an XI, and decide where each player goes with and without the ball. Watch both halves on the live 2D pitch and make touchline decisions as the server plays the match.

## Coast League playtest

On a first-team match sheet choose **Compare starters** to see the two phases, change the bench alternative and try the swap. Saving a decision records the intended XI and a private reason, then applies the swap to the editable sheet. It does not sign a promise, update the shared formation or start the match. Use **Lock team sheet** to commit. After play, **Selection review** shows the planned XI and actual appearances. The next comparison can keep or reverse the choice when the players are still eligible. Notes belong to the wallet and current appointment, club and fixture. They stay in the local database and never go into a public receipt. See #236, #237 and the automated journey in #238.

### Fresh recruitment season

Open a generated opponent from **Fixtures** for a club report, recent scores and the last meeting. **My season** jumps to any of the 18 rounds. Before opening the next match, **Compare starters** on the desk puts an eligible starter alongside a reserve by the two skills in the opposition preview. This is a suggestion based on public playing style. It has no future result or private opponent team sheet. **Compare on team sheet** opens the fixture, then checks those exact players against the editable lineup. A stale pair needs a fresh choice. Neither view submits a team sheet.

**Since your last visit** links the latest result, new office notices, training bookings and saved formation from the current appointment. The browser stores a visit time per wallet, role, club and season. Switching device or clearing site data starts a new briefing history. Holds, sheet deadlines and transfer bans stay visible in both views. Reading news never submits a lineup or accepts an invitation. The seven-day guide counts from squad signing. Training weeks turn over at midnight UTC. The desk shows the local deadline.

The [manager workspace](../docs/studio/backlog.md#s22-01) uses the desk direction in #130. In recruitment mode open the server root in the dedicated Solflare profile. The desk offers the next decision, active squad, calendar, last result, recent form, training deadline and a read-only summary of startup claims. Detailed view adds standings and suggested end-of-day rounds 3, 6, 8, 11, 13, 16 and 18. Day one starts when you sign your squad. Pausing costs no points and does not advance a round. A match already kicked off may progress while the page is closed. The inbox keeps read markers in this browser, separate from the server save.

The 19 December pilot extends [S08-01 to S08-04](../docs/studio/backlog.md#s08) and [startup grant recovery](../docs/studio/founder-rules.md#grant-loss). Set `BALLERZ_COAST_RECRUITMENT=1` alongside the division settings below. This opens a separate `recruitment.sqlite` in the same private directory. Leave this setting off to return to the original `division.sqlite`. Use different loopback ports for simultaneous play. Each season has its own draw and round receipts. No new payer is required.

Register an available club name in Solflare. Choose a formation and recruit from 18 fixed shortlists with three options at each of three prices. The pilot allowance is 1,000,000 restricted test BB. Standard players are free and permanently club-bound. Specialists cost 100,000 BB and cornerstones cost 300,000 BB with a two-player cap. The nine opponents use the same budget. Picks save as you go. One optional swap exchanges forecast bands and one optional pre-season match tests the team before signing. Undo changes selections only.

Review the roster and sign once. The server verifies the exact selection and spend, closes the allowance, records the per-player treasury claims and privately sets each development ceiling. One game week passes per real day. The first league fixture waits for your team sheet. Your saved formation and squad also appear in Role planner, Training and Match centre.

In **Squad**, search by name, speciality or signing tier. The two attributes on each row come from the role you recruited for. Technical attributes are displayed out of 100. Ability and the scouted potential range still use 1,000. In recruitment mode, verified fractions from focused training count in a newly opened fixture before the displayed attribute rounds up. Earlier fixtures keep their original ratings. Other cohorts keep their previous whole-point rules.

**Training** projects the remaining allowance and the weight of both choices. The actual weight follows completed work. Read the weekly report to see whether the intended player or their backup trained. **Plan next session** fills a fresh form with that player's actual skill. Repeating the plan and reserving a session still require explicit approval. This report records training, separate from competitive minutes and contractual reviews. See #241.

These are demo registrations. No transferable BB, tradeable title or wage escrow is issued. The separate funded founder programme is unchanged. A paid recruit's profile shows the existing settlement calculation for independent and connected sales. The treasury recovers first. Independent shortfalls are written off without debt or a ban. Connected shortfalls travel with the player. No sale replenishes the grant. Wages remain separate and suspected collusion requires review and appeal. These illustrations cannot authorise a transfer.

Run `node --test test/coast-recruitment.test.mjs test/devnet-division.test.mjs` and `node --test integration/division-browser.mjs` with Playwright Chromium installed. The browser suite uses disposable accounts and blocks public RPC traffic.

The required regression job also runs `node --test integration/manager-return.mjs integration/manager-week.mjs` for #235, #238 and the Coast subset of #244. These exercise separate appointments with revocation and a week of accelerated server restarts, 18 rounds and 19 distinct pending receipts offline. The second test controls the clock only in disposable processes and uses a new browser context at each return. A pass does not count as a human usability session or a public settlement.

#### Local recovery for the recruitment week

Your club saves to the live database as you play. Open **Coast League → Local recovery** to see the last checked copy and how many public receipts have finalized. A recent save can still have pending receipts. Keep playing from the same wallet and port after a normal restart.

The recruitment server uses SQLite online backup at startup and checks for committed changes every 30 seconds. It keeps one rolling copy per UTC weekday under the private division directory in `recovery`. Each candidate must pass SQLite checks and agree with the assigned wallet, signer, season draw, completed results and receipt chain before replacing the corresponding copy. These local checks detect inconsistencies but cannot authenticate a compromised computer or prove public finality. A crash may lose changes since the last copy if the main database also fails.

Treat the directory as private. It contains squad, session and signed transaction records. Keep it on a local disk outside synced or served directories with only the operator account able to write. No separate key files are copied. A warning leaves the original save in use. Check private disk space and permissions. Do not delete the live file, upload the database or start a second server from a snapshot.

In case of corruption, stop the recruitment process, preserve the database and its WAL together with all recovery copies and investigate offline. Inspect a copy read-only. Compare its season, club, latest round, receipt hashes and signed bytes against retained records and every published signature on Devnet. Stop on gaps or unresolved signatures. Restoring older records could discard a signed submission and cause duplicate spending. Recovery never automatically rolls back the league, recreates a payer or resubmits a receipt. A verified operator restore remains a separate procedure.

### Division setup

[Playtest #255](https://github.com/DarthShoge/Ballerz-NFT/issues/255) runs a private season for one manager on loopback. Set `BALLERZ_DIVISION_MANAGER` to the manager's **public** Solana address and `BALLERZ_DIVISION_DIR` to a private, persistent directory outside the checkout. Provision a dedicated low-balance Devnet test key as `payer.json` there. Never point this at a sponsor or personal wallet. Leave the fixture, loan operator and listing sponsor overrides unset. Start `node server.js` and visit `/division.html`. The optional `BALLERZ_PLAYTEST_CONTROLS=1` enables ten-minute jumps.

1. Sign in, reserve an available name, register and select **Use free squad**. Choose **Play my league** or **Devnet league**.
2. **Pick team** takes a snapshot of your active squad. Lock the XI in Match centre. The manager appears on the left for both legs. The league table and reports use the venue from the draw.
3. Return to **League table** after full time. All five scores count once. Select any completed round to reopen the result. A live match continues while the server runs. The next round waits until you choose to play.

The same directory, manager and signer resume the same season across restarts. Shut down the server before copying the entire directory for backup. Treat the backup as private. The local SQLite file holds the club, 90 fixtures, match state and receipts. Losing the file loses the save. This generated division is separate from the opening cup and the funded competition. It awards no BB or contractual minutes.

The worker sends one signed Memo per draw or completed round to public Solana Devnet. It publishes only `ballerz:division:v1:` and the SHA-256 of the exact UTF-8 JSON under **Receipt data**. Round records include the previous hash. The signed bytes are persisted before broadcast. On interruption the worker checks the original signature and resends only those bytes while valid. If the signature expires without a confirmed outcome, pause publication and reconcile the stored signature on Devnet. Never delete a pending row to force another charge. Play can continue locally during an outage. A finalized memo verifies a commitment to the record, while simulation and storage remain local.

## Play with your club

[Manager setup and navigation](https://github.com/DarthShoge/Ballerz-NFT/issues/223) follow the [club identity decision](../docs/adr/0014-club-identity-and-custody.md).

1. Sign in with the dedicated Ballerz wallet and open **Manager home**. Resume an existing reservation with **Finish registration**. If your club already exists, select it from **Current club** when you have multiple appointments.
2. For a name awaiting moderation, use **View reservation**. You can wait for review or use **Review name change** to consider another name. **Keep my review** leaves the original intact. **Sign and replace reservation** withdraws the original only if the replacement succeeds. Check your inbox after a decision. An approved name has a ten-minute registration window.
3. **Register club** confirms the name and permanent club ID. **Use free squad** is a separate signed choice for 18 club-bound players and 12 academy reserves. These actions use the local playtest database and cost no SOL or BB. If a response is lost, use **Reload club status**.
4. Open **First team** to inspect your players. **Role planner** saves the XI and role drafts. **Transfer market** compares players and saves a shortlist. **Matches** lets you submit a team sheet or play a friendly with your own squad. Each destination checks the current appointment. A free squad can play while founder admission is pending.

## Return to a friendly

[Match recovery](https://github.com/DarthShoge/Ballerz-NFT/issues/17) uses the current wallet and club appointment. Manager home and Matches show an active game before newer drafts, including the score from your club's perspective. If nobody has kicked off, a submitted lineup waiting for the other manager comes first. Check **Club calendar → Friendlies** for the rest of your fixtures. The overview shows a snapshot. Open a fixture for live updates.

If your connection drops, the server can keep playing. On return, Ballerz checks your sign-in and club permissions again. A server restart requires a fresh sign-in. Check the match events and team sheet before repeating any instruction. Reconnecting does not submit a pending change. Practice matches use their original browser's manager key and stay outside club form and rewards.

## Match evidence and Player of the Match

[The club award decision](../docs/studio/founder-rules.md#voting-review) puts the match engine in charge of the result. New matches use engine v14. Shots and incidents share one sequence starting at 1. Identify an event by its fixture, event version and sequence. Reports reject repeated numbers, gaps, reordered entries and an award inconsistent with the final performances. A private club view includes only the relevant events and can therefore skip numbers. Existing v13 checkpoints and finished reports keep their original format.

**Playtest rule v1.** Among players with at least one displayed minute, use the highest final rating, then most minutes. If still tied, use the lowest SHA-256 digest of the v1 label, the recorded shot sequence and the player's stable ID. See [the tie calculation](src/match-awards.js). This leaves the match random stream unchanged. Fixture-only AI cover is ineligible. A completed friendly can have a match winner without affecting development, wage evidence or BB. No poll, forfeit or abandonment issues an award.

The full-time pitch report shows the winner. The private report under **Matches** links a current winner from your squad back to their profile. Other clubs' players stay anonymous there. Player form shows the honour for that fixture once, even after a reconnect.

Run `node scripts/replay-clubs.mjs 10` from this directory. This compares 14 formations, two tactics and ten fixed seeds in matched first-team friendlies. Each run checks uninterrupted play against two checkpoint restores with fast-forward, reconciles shots, goals, cards, changes, minutes and xG, and checks both reports. With 280 fixtures, the sample contained 6,566 shots, 588 goals, 1,205 cards and 372 injuries. Ratings tied 53 times, including 20 ties on minutes too. Each side won 140 awards and 48 went to substitutes. These counts describe the sample. They are not selection quotas.

The substitution at 79:30 in seed 49366170 is a rounding regression case. Displayed minutes use the difference between millisecond entry and exit timestamps, rounded once to minutes. The league role ledger keeps millisecond precision. The weekly development cap is unchanged.

## When a league match stops

Open **Matches → Recent results**. An abandoned match shows the official result for the table and the score when play stopped. If both sides fell below seven, both record a loss without an official score. Only real goals, assists and minutes count in the player report. A forfeit before kick-off creates no player statistics.

The league desk checks the submitted sheets, deadlines, stand-in allowance and players left on the field before calculating payments. A side below seven keeps its 8,000 BB base if it would still be short with its dismissed players restored. Abandonments and forfeits pay no result bonus. After a verified disruption on the last reserve date, ready eligible sides can receive the base without recording a match played. This requires the league's incident record. Practice, private friendlies, qualifiers and matches against the computer earn no BB.

Run `node --test test/fixture-outcomes.test.mjs` for points, readiness, player reports and payments. The same [14 scenarios](test-support/fixture-outcomes.mjs) drive the signed LiteSVM checks in `integration/treasury-runtime.mjs`, including retries and both club balances.

## Wide support in club friendlies

New first-team friendlies use [the same scoring target and rating scale](../docs/studio/club-scoring.md) with a second movement model. Choose **In possession**, then **Preview movement** and **Middle third**. Compare the wide players in 4-4-2 and 4-3-3. Wide midfielders offer an earlier forward pass. Wide forwards come closer to the ball in build-up. Hold duties and the defending shape keep their previous movement. Club profiles, finishing calculations, registration and payment evidence are unchanged. Each team still makes its own decisions. There is no adjustment for the score, club strength or formation name.

The server saves the model alongside the two rating maps when the fixture is created. An accepted invitation and a computer friendly use the same rules for both teams. Fixtures without the movement flag retain the previous simulation, even before kickoff. The change is limited to new first-team friendlies. Practice, league, cup and qualifier matches stay on their existing movement rules.

### Reproduce the comparisons

From `matchday` with Node 24, run these commands individually. Each of the first two runs simulates 7,840 matches and can take several minutes.

```sh
node scripts/formation-playtest.mjs friendly 10
node scripts/formation-playtest.mjs support 10
node scripts/benchmark-clubs.mjs starter ai validation 200 support --summary
node scripts/benchmark-clubs.mjs mixed ai validation 200 support --summary
node scripts/benchmark-clubs.mjs starter equal validation 200 support --summary
node scripts/replay-clubs.mjs 10 support
node --test integration/club-scoring.mjs
```

The formation comparison plays every ordered pair of 14 shapes and two styles, including identical plans, on ten shared seeds (50,001–50,010 multiplied by 1,234). That gives each formation 1,120 team appearances. The original free squads made far more shots with wide forwards. Against the same opponents, the difference in win rate between the highest and lowest formation fell from 51.2 to 24.3 percentage points. This experiment measures the effect of the default plans. Managers can still choose individual roles and make live changes.

| Free squads | Matches | Goals | Shots | Scoreless |
| --- | ---: | ---: | ---: | ---: |
| Original friendly movement | 7,840 | 2.36 | 25.57 | 976 |
| Earlier support | 7,840 | 2.22 | 24.94 | 1,025 |

For the separate `validation` block, multiply 90,001–90,200 by 1,234. The four plans per seed are balanced and pressing 4-4-2 and 4-3-3. Goals and shots below are combined per completed match. Averages exclude interruptions. The original computer control stopped once on seed 111250036, with a 1–0 score and a 3–0 ruling. The regression in `test/friendly-ratings.test.mjs` checks the real goal, six remaining players and three dismissals.

| Validation against the computer | Completed | Goals | Shots | 0–0 |
| --- | ---: | ---: | ---: | ---: |
| Original starter control | 799 | 2.36 | 26.70 | 85 |
| Starter, earlier support | 800 | 2.25 | 22.98 | 88 |
| Mixed draft, earlier support | 800 | 2.03 | 22.60 | 92 |

The last command checks three 800-game samples offline. It reports the plans separately and tests the pooled target against unrounded totals. It also checks each attempt against the shot outcomes, goals, goalkeeper saves and appearances. A sample with no completed matches fails. This takes longer than the regular unit suite.

The starter sample met the target for each plan individually. Mixed pressing 4-4-2 averaged 1.91 goals. With identical starter tactics on both sides the overall figures were 2.64 goals, 27.28 shots and 61 scoreless games in 800. In that identical-plan sample, pressing 4-3-3 against itself averaged 3.75 goals and 43.06 shots, compared with 2.26 and 20.27 when both used balanced 4-3-3. This is a remaining balance issue. Review individual plans, player development and goalkeeper ratings before considering competitive use. Across 400 equal-plan matches with a 400 squad facing a 200 squad, the stronger team won 219 away and 209 in a second run at home. All 280 controlled replay comparisons matched after checkpoint restores and fast-forward.

## Scoring playtest

Run `node scripts/benchmark-clubs.mjs starter ai baseline 5 --summary` for a short offline check. The [club scoring guide](../docs/studio/club-scoring.md) lists the controls, agreed local targets and reproducible run sizes.

## Match reports and form

[Club performance reports](https://github.com/DarthShoge/Ballerz-NFT/issues/225) follow the manager's active appointment. In **Matches**, select a result or use the calendar for older games. You can open **Club player ratings** directly from a completed first-team friendly. Expand a player to see their match statistics. For a player still registered with your club, follow **View profile**, **Plan role** or **Transfer status**.

In **First team**, switch **View** from **Squad overview** to a competition to compare appearances, minutes and mean ratings. The average counts each appearance once, including substitutes. A dash means no appearance in that sample. In recruitment comparisons the form figures belong to your selected squad member.

Use **Review XI in role planner** to check whether you can field the same players again. **Load starting XI** replaces the draft lineup, formation and playing style while retaining draft roles. If any starter is unavailable or the shape cannot support those roles, your plan stays unchanged. **Save club plan** requires separate approval. This never submits a team sheet.

In **Match plan → Set-piece takers**, choose outfield starters for corners, free kicks in the attacking third and penalties. One player can take several kinds. **Automatic** uses the engine's usual choice. A change on the **Touchline** applies when the next restart begins setting up. A taker who leaves the pitch returns that duty to automatic. Cup and league team sheets include your choices in the signed XI and receipt. Late replacements do not inherit them. Neutral qualifiers keep automatic selection.

New first-team friendlies apply the same [playtest rating scale](../docs/studio/club-scoring.md#first-team-friendlies) to both clubs at fixture creation. Your player profiles and saved role plan keep their original attributes. Eastport uses a fixed free squad and starts in a pressing 4-4-2 when managed by the computer. The opponent does not scale with your players. Earlier fixtures, previews before activation, competitions and the separate Practice match keep their existing rules.

The report keeps the club names and team selection used for that match. The timeline shows goals and assists, plus your substitutions, cards and injuries. It shows your score first, including away games. Player panels use your club's five latest reports in each competition and show the appearances within those games. Minutes include added time. These figures award no role credit, development or BB.

Only a current owner or manager can open the private report. Reports start with newly completed matches. Preview teams, neutral qualifier squads, forfeits and unfinished games never produce registered appearances. The result and report are saved together. Refresh after a connection failure to check the recorded result.

## Play locally

From **Practice match**, choose **Play AI** to kick off immediately with the team sheet shown in the match centre. Expand **Schedule a fixture** to choose a kickoff time for a multiplayer playtest. Eastport selects a starting XI by position and opens in a counterattacking 4-4-2. Its manager reviews the score and fatigue at 55, 69 and 80 minutes, adjusts the team instructions and can queue a like-for-like substitution at a stoppage. **Invite a manager** starts a two-manager friendly.

Use Node.js 22.13 or newer with the locked dependencies installed. Open the site in your dedicated Ballerz Chrome profile with Solflare on Devnet. Choose **Connect Solflare** and sign the message showing the local domain and wallet. No network fee is required to enter. Transfers and club approvals still have separate review screens.

```sh
node server.js
```

Open http://127.0.0.1:4173 and select **Practice match** to create a friendly as Northbank. Copy the away invitation and open it in another signed-in browser profile to manage Eastport. Fixture keys and drafts are saved separately by wallet in each profile. Old unscoped browser keys are left untouched and cannot automatically reopen a match under a new wallet.

### Wallet-first access

The Devnet playtest requires a verified wallet before sending game pages, scripts or API data. A one-use challenge binds the address, site, network and a two-minute deadline. The server verifies the Ed25519 signature and issues a one-hour, in-memory session using an HttpOnly, SameSite=Strict cookie. Reopening a link during that session preserves its destination. Use **Sign out** to revoke access across tabs. The app also signs out on wallet disconnect or account change events. Restarting the server expires all sessions.

Any wallet can enter the shared playtest. Signing in alone cannot approve a club operation. Practice invitations use separate manager keys. Club friendlies check the current owner or manager on every request. For shared computers use separate browser profiles since browser storage is accessible within a profile. The HTTP server targets trusted loopback development only. Cookies can reach other services on the same hostname. Use an isolated HTTPS origin, Secure cookies and deployment-specific session controls before hosting.

### Manager home

[S22-01](../docs/studio/backlog.md#s22-01) starts at `/` or `/index.html`. Existing fixture URLs still open Match centre. The club office is authoritative for local identity. Reconnect with the same wallet against the same fixture database. A reservation under review needs a decision, then a signature to register. An approved reservation is held for ten minutes. Check the inbox if a reservation expired. A confirmed owner can rename the existing club and keep its permanent ID.

If several roles are available, the owner role comes first by default. Switching clubs remembers only a tab-local preference for that wallet and selects the corresponding eligible office squad in Training. The server verifies each action separately. Appointments and pending ownership changes do not confer owner privileges. If the service cannot load your club, retry before starting registration.

The dashboard links to the first squad, team sheet and club wallet in Club office. The active club has a role planner, transfer market and matches. Practice fixtures and the Devnet trial winger use separate players. Home does not mint assets or migrate historical demo players. The tests in `test/club-office.test.mjs`, `test/wallet-access.test.mjs`, `integration/club-browser.mjs` and `integration/wallet-browser.mjs` cover these paths.

### First team and matchday

From Manager home, choose **First team**. An owner or appointed manager can open a profile and follow **Train this player** into the same squad. Selection uses the permanent player ID and, for a paid player, the delivered mint. A stale or unauthorized link shows an unavailable state. Club-bound players retain their IDs through academy promotion and cannot be traded. A paid player moved into the sporting register leaves the starter selection pool. The trial winger and any titles already under sporting registration stay outside the club starter desk.

New club friendlies use a snapshot of the available squad or a preview of the free players before activation. A short position gets fixture-only cover. The snapshot keeps the fixture consistent through substitutions, reloads and later squad changes. Club access is checked on every request. Existing demo fixtures keep their original squads. Friendlies award no BB or development.

The profile, competitive sheet and new friendly use settled ability. Each full point of focused skill gain adds one to the corresponding match attribute, capped at 20. Fractions remain visible on the profile. Competitive matches use training evidence through lineup lock. Neutral qualifiers keep their common temporary players. These are pilot tuning choices for [S22-01](../docs/studio/backlog.md#s22-01).

### Club transfer market

For [#212](https://github.com/DarthShoge/Ballerz-NFT/issues/212), choose **Transfer market** on Manager home or **Transfer status** on a player. The market shows the selected club’s players, saved XI, role windows and annual wages. Start with **Compare recruitment options** on a club-bound player. You can change the comparison, save a private club shortlist and open that target directly in recruitment. Only the separate draw approval commits a choice.

For a registered funded squad, the owner can review and sign a fixed test-BB listing for up to 24 hours. The office checks the original order, delivered titles, wage escrows and current eligibility. Another independently controlled founder owner can sign purchase interest. Outstanding wages block incoming interest. The seller can choose one response. Either party can end the negotiation. Check the club inbox or refresh after a lost reply. An ownership handover or recovery request cancels outstanding listings and interest.

These local approvals record negotiations only. The estimate follows the [founder grant rules](../docs/studio/founder-rules.md). An independent settlement still requires current chain evidence, wage and grant checks, approval of actual payment terms and separate registration. Only the separate local test operator can complete a purchase after both owners approve it. The Devnet trial winger remains a separate signing rehearsal.

#### Owner review and local settlement

For [#221](https://github.com/DarthShoge/Ballerz-NFT/issues/221), use a disposable local validator, the matching test club program and two independent funded test clubs with verified deliveries and wage evidence. The ordinary free squad has club-bound players. This exercise does not spend Devnet or mainnet funds.

1. After choosing a buyer, open the player in **Transfer market** and give the operator the listing reference. Arrange for both owners to be present.
2. The operator runs `node scripts/club-transfer.mjs <existing-database> <manifest.json> <listing> watch <disposable-league-key.json>` outside the web process. The trusted manifest includes `network` set to `test`, integer `port` on 127.0.0.1, `genesis`, `program`, `league`, `bb`, `trustees` and `maxTotalLamports` for all sales in that database. Keep the disposable test key outside the repository. Never supply it to the site.
3. Both owners refresh, choose **Review** beside the player and open **Review transfer**. Compare the price, grant recovery, net proceeds, wage reserve, sponsor limit, clubs, accounts and deadline. Only sign the reviewed local transaction with a compatible dedicated test wallet. Stop on any wallet warning or if simulation or local signing is unavailable.
4. Refresh **Transfer activity** after signing. A registered buyer can open the player from the receipt. If a response is lost, check status before doing anything else.
5. For manual operation replace `watch` with `prepare`, `status` or `reconcile` and omit the key. Only `watch` and `relay` require the key. Watch follows one short-lived quote and stops on changes. Relay checks both signatures or retries the identical pending transaction. Reconcile only looks up the original signature and applies a verified receipt. If no transaction was journalled and the quote expired, prepare a fresh one and collect both signatures again.

The [local custody exercise for #215](https://github.com/DarthShoge/Ballerz-NFT/issues/215) requires a fresh club program and matching clients. A funded starter delivery creates a permanent grant record for that mint. Ordinary listing and purchase require proof that the record is absent. Do not upgrade a populated deployment without reconciling and migrating earlier titles.

With independent active founder clubs, the league and both owners sign one transaction. It reserves the buyer’s remaining wages, moves the title and pays the lesser of the price and outstanding grant to the treasury book’s recovery account. Excess goes to the selling club. The [shortfall rule](../docs/studio/founder-rules.md#grant-loss) leaves the lifetime allowance spent. Recovered BB stays ring-fenced pending separate trustee release rules. The local validator checks exact fees, rent destinations, balances, grant state and wage receipt. Public deployment, external review and real funds remain outside this exercise.

[The transfer worker in #217](https://github.com/DarthShoge/Ballerz-NFT/issues/217) uses the office’s existing database. In the local validator exercise, the operator prepares a short-lived quote for a signed selection. Both club owners sign the same transaction separately. The operator rechecks the signed negotiation, grant, membership, owners, buyer liquidity and wage year before sponsoring it. A verified opening order and matching wage escrow can establish a starter's first wage only in its approved year. Later years need separate wage evidence. No web request accepts a sponsor key, trusted manifest or settlement receipt.

The sponsor reserves a conservative budget for the fee, two token accounts and one wage receipt. The signed transaction is journalled before broadcast. After a lost response, reconcile the original signature. Retrying can only send the identical transaction while valid. Missing history requires a finalized expired blockhash, no known signature status and unchanged title before releasing the locks. Keep the full provision charged against the test budget in that case. A confirmed sale stays locked through [sporting registration for #219](https://github.com/DarthShoge/Ballerz-NFT/issues/219). A second database transaction moves the player between rosters, keeps the permanent mint and training history, records a shared receipt, then releases both clubs. If interrupted, retry reconciliation. While a signature is uncertain, training reservations for that player pause and the worker rechecks control and eligibility before any rebroadcast. See `test/club-exchange.test.mjs` and `integration/club-exchange-validator.mjs`.

The [team-sheet rule](../docs/studio/founder-rules.md#transfer-followup) uses the timestamp in the verified wage receipt. A move at or after lock preserves the previous roster for that match. An earlier move removes the seller’s player from selection. The buyer must submit an eligible lineup in time. Existing friendly snapshots stay fixed. A departure that invalidates a saved XI or role draft requires a new plan. Confirmed arrivals stay with their club through the starter draw. The role planner remains a draft tool.

Club finances separates sale proceeds, grants and write-offs from purchase prices and wage reserves. Include the treasury book and both club vault owners in the opening BB inventory for a transfer audit, recording zero where a destination account is new. Stop if history is incomplete or balances differ. The transfer audit rechecks final messages, latest grant records and wage receipts. It counts economic receipts once across the registration boundary.

The market tests in `test/club-office.test.mjs` and `integration/club-browser.mjs` use disposable wallets and synthetic finalized postings. The Agave founder journey in `integration/founder-validator.mjs` also verifies that one delivered title cannot be listed from a partly settled squad.

### Competitive sheets and the club calendar

Owners and appointed managers can open **Choose starting XI** from their calendar. Select a formation and playing style, then a shirt. Choose a reserve or swap an existing starter within their registered position group. Expand the XI to check all eleven names before signing. You can revise before the deadline. Each revision signs the current fixture, squad version, formation, style and ordered player IDs. The latest accepted receipt wins. A qualifier uses temporary players in 4-4-2 with a choice of style.

In the S22 pilot the default 4-4-2 keeps existing cover rules. A different shape must be fully staffed when signed. Late absences are resolved at kickoff in the signed formation, keeping eligible picks first. Only actual stand-ins count towards the existing limits. A suggested revision after an injury never replaces your signed sheet without approval. Old receipts default to 4-4-2 and the original playing style. The calendar shows the selected club’s score first. The public league schedule still lists the home team first.

**Club finances** separates rewards received, pool reservations, unpaid awards and restricted payments. Search finalized payments by reference, purpose or source. Owners also see current commitments and the latest 20 withdrawal receipts. Only a current eligible vault checkpoint can show a withdrawable amount. The office rechecks eligibility before approval. Home is read-only. The test ledger and local competition receipts carry no real value.

### Recruitment and finance rehearsal

[S22-02](../docs/studio/backlog.md#s22-02) starts with **Explore recruitment** on Manager home after activating a first team. Check the original and replacement fees, annual payroll, whole-squad total and change in cost. Preview mode cannot reserve a player. During an open draw only the owner can sign. The browser includes both names, the fee, wages and total with the server-issued quote. Entering the draw does not spend funds.

If the office loses a reply, use **Reload club status**. The client discards stale buttons and reads the current choice or approval without posting it again. After publication the owner can approve the exact order. Track title delivery and annual wage escrow separately for every player. Activation still needs all 36 receipts and an eligible fixture window. Approval never cancels a submitted team sheet. Overdue wages block incoming recruitment until the last BB is reconciled.

Use **Club finances** to check payments and **Open owner controls** for withdrawals. After an interrupted transfer, check for a pending approval or finalized receipt before deciding whether to sign. The dashboard and signing views use the same browser locale and local time zone.

**Evidence.** `test/recruitment.test.mjs`, `test/starter-squads.test.mjs` and `integration/club-browser.mjs` exercise the keyboard, mobile and lost-reply path. The full intake in the browser uses synthetic journal entries in a disposable database. `integration/term-validator.mjs` runs the signed founder and treasury flows on Agave, including a real test title and its wage escrow, owner withdrawal recovery and wage debt. A live estimate or new wage lock pauses if the host clock is behind recorded evidence. Existing locks and historical statement cutoffs remain reproducible. See `test/wage-observations.test.mjs` and [S10](../docs/studio/backlog.md#s10-01).

### Club office

Open **Club office** from Manager home. Select a suggestion or type your own name, reserve it, check the normalized handle and register. Approve each change separately in Solflare. The local office never requests a transaction or a private key. The operator can moderate the name but cannot appoint staff or authorize a transfer through the review tool.

Use **Staff and recovery** to invite one manager, coach and separate recovery guardian. Each invitee must sign in and accept. The old appointment remains until acceptance or removal. Owners and managers can play or reopen club friendlies with the sample squad. Coaches can recommend a focus. Search the directory by current or previous name. The permanent ID, fixture history and appointments survive a rename.

A guardian can start recovery with a replacement public key. The owner sees the request in the inbox and can challenge it until completion. An unchallenged replacement must sign after 72 real hours. A voluntary handover needs the recipient's signature too. Both clear all appointments and require fresh sign-in. Only use unencumbered test clubs.

For the trusted local reviewer, run **node scripts/club-review.mjs data/fixtures.sqlite list** from matchday, substituting the active FIXTURE_DB file. Replace **list** with **approved TICKET "Decision reason"** or **rejected TICKET "Decision reason"** for reservations and appeals. Use **upheld** or **dismissed** for disputes. Reasons reach the affected wallets. Keep evidence private. Upholding a dispute gives the club a neutral name and retains its records.

Pilot defaults allow one club and one pending reservation per wallet, 128 concurrent reservations overall, five reservations and three reports per hour per wallet. Ordinary holds expire after ten minutes. Reviews expire after a day and approval gives ten minutes to confirm. A rejected applicant may appeal once per case. Previous handles cool down for seven days. These limits cannot establish unique human identity.

[ADR 0014](../docs/adr/0014-club-identity-and-custody.md) covers the custody prototype and deployment boundary. Browser records stay in SQLite. The browser test replays registration, rename, guardian, challenge and handover against an isolated Solana runtime with disposable signers. Agave separately verifies sponsored custody and recovery. The pilot does not migrate legacy listings or control real funds.

### Run a funded Devnet fixture

Run these commands in `matchday`. Install the locked packages, then print the public fee-payer address and supply it with Devnet SOL for transaction fees and account rent. The observed setup and first match used less than 0.01 Devnet SOL.

```sh
pnpm install --frozen-lockfile
node scripts/devnet-appearances.mjs wallet
node scripts/devnet-appearances.mjs play
node scripts/devnet-appearances.mjs settle FIXTURE_ID
```

`play` creates the demo treasury if needed, schedules one new two-manager fixture, submits both default sheets, and uses the existing playtest clock to reach full time. It prints the fixture ID before kickoff. It settles that fixture and immediately repeats settlement. After a crash or restart, use `settle` with the original ID. Each invocation of `play` creates a different fixture.

For browser play, run `node scripts/devnet-appearances.mjs setup` once, start the local match server, schedule a two-manager fixture, and run `node scripts/devnet-appearances.mjs approve FIXTURE_ID` before lineup lock. Both commands must use the same key directory and `FIXTURE_DB` as the corresponding demo or local server. Have the managers submit their teams. After full time, run `settle FIXTURE_ID` and refresh the match report to see the public receipt.

The CLI pins the Devnet genesis hash. It keeps three dedicated test keys under `%LOCALAPPDATA%/Ballerz/matchday-devnet` on Windows or `~/.local/share/Ballerz/matchday-devnet` elsewhere. `BALLERZ_DEVNET_KEYS` overrides the directory and `BALLERZ_DEVNET_RPC` can select a different Devnet RPC. Keep the private files local. The payer acts as the match operator and test treasury authority. Each named club has its own wallet and token account. Setup atomically issues 160,000 whole test BB to the treasury and revokes mint authority. Minting is a one-time test setup and earns a club no appearance payment.

The match runs on the matchday server. The trusted operator binds the clubs before kickoff and attests its final result. Solana executes the SPL Token transfers. One atomic transaction creates a permanent zero-data receipt owned by the Memo program at a deterministic address for the fixture and operator, pays 8,000 BB per eligible side and records the result in a memo. The receipt creation cannot succeed twice. Only timely submitted sheets qualify. A single pre-kickoff forfeit pays the ready side; a double forfeit pays zero. Abandonments use per-side engine evidence under the existing seven-player rule. Settlement fails closed on incomplete legacy evidence.

Verification checks the finalized transaction, signer, receipt creation, memo, mint, recipients and exact pre/post token-balance changes. A retry recovers the original finalized signature from the receipt history. Use the same treasury identity across restarts. This pilot trusts the operator’s signing key and fixture database; deployed standard Solana programs enforce the transaction, while the operator authorizes the sporting outcome.

To play with another device on the same trusted network, start the server in PowerShell with the following commands. Open the host computer's LAN address on port 4173 **before** creating the fixture so the copied invitation points to a reachable address.

```powershell
$env:HOST = '0.0.0.0'
node server.js
```

The local server uses SQLite in `data/fixtures.sqlite`. Restarting it preserves submitted team sheets, manager access, live match progress and results. `PORT` and `FIXTURE_DB` override the listening port and database path.

## Try a scheduled fixture

From this folder, start a fresh test world in PowerShell.

```powershell
$env:FIXTURE_DB = 'data/playtest.sqlite'
$env:WORLD_START_UTC = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
node server.js
```

The database saves the world start on first launch. On subsequent launches, use the same start or clear the environment variable with `Remove-Item Env:WORLD_START_UTC`. Use a fresh database to try a different start.

Open the match centre, choose a local kickoff more than 30 minutes away, and select **Schedule fixture**. Send the invitation to the away manager. Both managers can submit and revise their team sheets until 30 minutes before kickoff. The server starts the fixture at kickoff even if neither browser is open. A missing sheet results in a forfeit. The calendar advances one in-game week per real day.

Set `BALLERZ_PLAYTEST_CONTROLS=1` before starting the server to give the home manager time controls. **Kick off now** starts a scheduled fixture once both sheets have been submitted. In a live fixture, **Fast-forward 10 min** advances the shared simulation by ten match minutes or until halftime or full time. **Resume second half** skips the remaining halftime wait.

## On the touchline

The team sheet offers 14 formations for each phase, 11 tactical styles, and 12 team instructions. Select a shirt on the pitch or choose a starter in **Player selection** directly underneath. You can bring in a reserve, switch two starters, inspect a profile and set both phase roles there. Try a false nine beside a poacher, or put a stopping wide centre-back and a covering wide centre-back on opposite sides of a three. The optional pitch preview uses the match engine to show where the team settles with the ball in each third.

A friendly starts when both team sheets are locked. New fixtures advance at nine match seconds per real second. Each half takes five real minutes before added time, with a one-minute halftime break. Both managers see the same score, clock and positions. Use **Touchline** to change roles, the defensive shape, or instructions during play. Changes take effect on the next action. A same-position substitute takes over the outgoing shirt’s role pair and duty at the next eligible stoppage. After a manual substitution, the manager controls subsequent discretionary changes. The engine still handles forced injury and goalkeeper cover.

Ratings start at 6.6 on a 1–10 scale and update with recorded contributions such as goals, assists, chances created, saves and possession regains. The final report uses the same scale. The pitch displays the server's positions and interpolates the movement between actions. [FM26 matchday reference](https://www.footballmanager.com/the-dugout/maximising-your-match-days-fm26)

Live commentary runs directly underneath the pitch. The main match page shows shots, shots on target, xG, challenges won, set pieces and a selectable shot map. On a wide screen the comparisons sit beside the pitch. On a phone they follow the pitch and commentary. **Ratings** opens each player’s shooting and defensive totals.

During open play, **Ratings → Roles** also shows the latest defensive assignment. A player pressing the carrier, marking a receiver, screening a passing lane or covering a teammate can have a different target on the next action. The role comparison lists the assignments available by position. [FM26 and Ballerz role coverage](../docs/fm26-role-coverage.md)

Select an outfield shirt under **Player selection** or in **Touchline** to adjust its marking, pressing and tackling independently. Standard follows the role. An individual instruction stays with the tactical position when a replacement takes over. **Ratings → Defending** shows each player's regains and fouls. Use the other team's shots and xG in the main match stats to see the chances your side has conceded. [Individual instructions and measured outcomes](../docs/fm26-player-instructions.md)

During a stoppage, players run from their current positions into the restart setup. Throw-ins bring short passing options to the touchline, defenders can form a wall near goal, and corner targets and markers prepare their runs. The ball stays at the restart spot until play resumes.

## First player transfer on Devnet

With the three dedicated matchday Devnet demo keys in place and SOL in the fee payer, run `node scripts/first-transfer.mjs play`. Northbank lists a newly issued, single-supply test winger. Eastport approves 100,000 trial BB to Northbank and 30,000 to the operator-controlled payroll account. Title, fee and wage reserve settle in one transaction. The trial BB mint is separate from fixture rewards. Both trial mints revoke minting and have zero decimals and no freeze authority.

The two club keys and the sponsor sign the closing terms. The listing's displayed expiry is its last valid block height. A fresh two-signature SPL multisig identifies each listing version. The seller can revoke the current delegate or replace it with a new listing. The transaction signatures bind the buyer, seller, asset, price, wages and blockhash. Both official club token accounts and the payroll account are checked in the transaction. The demo uses distinct test wallets operated locally and assumes a tradeable player, eligible clubs and zero deductions. Grant-funded players use the separate grant ledger described below. Production permissions, wage disbursement and sporting registration remain tracked in the marketplace epic.

The signed messages are saved in the private Devnet key directory before either is submitted. Repeating `play` reconciles those exact signatures. `node scripts/first-transfer.mjs status` reads the purchase signature without submitting anything. Keep the signed journal private while the offer is live. A finalized receipt reports both token mints, title, each BB balance change and the effective block time. [Marketplace epic](https://github.com/DarthShoge/Ballerz-NFT/issues/63)

## How the match engine works

The server resolves one action at a time on a 105 × 68 metre pitch. Each action advances the match clock. A successful action can keep possession across several passes. An interception, tackle, restart or shot can change who controls the ball. Formation, work rate, condition and pressing affect how players take up space and when they close down.

Passing options compete on distance, progress, the receiver and whether a defender can reach the lane in time. Build-up changes how players weigh the trade-offs. At a shot, the engine records distance, angle, visible goal, pressure and shot type. The reporting xG estimate uses that snapshot. Shot execution also uses the shooter's and goalkeeper's attributes to resolve the outcome. See the [research and benchmark notes](../docs/match-simulation-research.md).

The referee assesses contact from the approach, tackling, decisions and condition. Wide players can choose a high cross, low cross or cutback. The ball's path after a defender's touch decides whether it stays in play, goes out for a throw-in or goes behind for a corner. Corner routines assign takers, targets and defenders from the players on the pitch. Build-up influences delivery choice. A corner can end in contested first contact, a goalkeeper claim, a clearance or a second ball.

A forward through on goal can carry into range, finish or square to a teammate with a better chance. The keeper can come out to narrow the angle. An advancing keeper offers a chipped finish if the striker has room to lift the ball. Shots carry their strike and impact positions into the pitch replay. Ground passes, high deliveries, blocks and deflections each have their own movement. A successful defensive challenge is a dispossession of the ball carrier. Intercepting a pass or gathering a loose ball counts separately.

The report includes a shot map, the actions leading to a selected shot, chance quality, incidents and player performances. The timeline shows why each corner was awarded and who won a second ball after a clearance. Detailed stats include crosses, corners taken, corners leading to a shot, claims, clearances, quick shots after a clearance and advantages won. Each completed match retains its action log and engine version. Earlier reports can still be reopened.

The fixture uses a single starting formation per team with moving attacking and defending shapes. Players outside the starting eleven are available for automatic substitutions. The server uses up to five replacements across three stoppages and handles forced goalkeeper cover. In-match injuries and red cards affect the current fixture. Match reports preserve the score at stoppage and the administrative result when play is abandoned. [IFAB Law 3](https://www.theifab.com/laws/latest/the-players/) · [IFAB Law 7](https://www.theifab.com/laws/latest/the-duration-of-the-match/) · [Ballerz fixture rules](../docs/adr/0003-schedule-league-fixtures.md)

## Development

### Role capacity playtest

From **Manager home → Role planner** or **First team → Plan role**, choose a player, formation, starting place and playing style. The club view uses the player’s registered age and current attributes. Owners and appointed managers can sign **Save club plan** to share the XI and draft roles across sessions. Saving cannot create contractual promises or results. A roster change that makes the plan invalid requires a fresh selection. The signed competitive sheet takes precedence. Qualifiers keep their temporary players.

From **Matches**, prepare a team sheet, play the computer with your squad, or sign an invitation to another registered club. Invitations expire after 24 hours or a club revision. Each side needs an active team and separate managers. Acceptance fixes both eligible matchday rosters in one transaction. Each club can see the opponent’s matchday players and attributes, while draft roles and unsubmitted plans stay private. The live match starts when both managers lock their teams. Friendlies pay no BB and do not count towards role evidence. See [#211](https://github.com/DarthShoge/Ballerz-NFT/issues/211), [S17](../docs/studio/backlog.md#s17) and [S22](../docs/studio/backlog.md#s22).

The practice planner at `/role-planner.html?practice=1` uses the two demo teams. Practice entries are local to the tab. Regulars need 360 league minutes per six eligible fixtures, rotation players need 180, and development players need focused sessions in four distinct weeks out of six. The planner treats fixture and training-week numbers separately. A promise fits only if the plan has room within its own six-period window. Removing an entry releases that capacity.

For the goalkeeper boundary, add Northbank’s Leon Farrow as a regular starting at fixture 1. Select Finn Aubry as a second regular to see the 180-minute shortfall. Both keepers would need 720 minutes across six fixtures with 540 available. Choose **Try Rotation** to preview a promise that uses the remaining 180, then **Add to draft** to keep it. For outfield commitments, the planner first looks for a formation that fits the proposed role.

Open **Why these roles?** to see the three visible attributes used for the signing comparison. Only the practice planner offers an age override. A player below the peer median may take a development role. A player aged 21 or younger may also take it when below the leading peer. Every player may be offered regular or rotation. Unsaved changes and simulated reviews clear on reload. Contract terms at purchase or renewal and live review evidence remain separate. [Role decisions and capacity examples](../docs/studio/founder-rules.md#role-transfers)

Choose **Review** beside a drafted promise to rehearse six-period reviews. For a regular, record six fit-player forfeits to open a concern, then six 60-minute appearances to clear it. An injury absence, opponent loss or service outage pauses a fixture review. Development roles count completed role-relevant work once per eligible week. The review shows each completed window, the next review, and the effect of undoing an entry. Entries are local to the draft. Live enforcement requires signed terms and verified fixture, training and absence evidence. [Promise and remedy rules](../docs/studio/founder-rules.md#player-autonomy) · [Task #96](https://github.com/DarthShoge/Ballerz-NFT/issues/96)

### Manager transfer listings (Devnet)

Open **Transfer listings** in the match centre. The current owner of the trial winger connects a Solana wallet, enters a whole-BB price, reviews proceeds, wage reserve, restrictions and block expiry, then approves the exact listing transaction in their wallet. A replacement or cancellation needs its own approval. The public view follows the finalized title delegate. The original signed transaction is recoverable after a restart.

To enable the pilot, set `BALLERZ_LISTING_SPONSOR` to the path to the capped Devnet fee payer used to provision the first-transfer assets, then run `node server.js`. The server needs only the sponsor key. Keep the seller key in the manager's wallet. The page uses an injected Solana wallet that supports `signTransaction`. Optional settings are `BALLERZ_DEVNET_RPC` and `BALLERZ_LISTING_DB`. The isolated fixed-supply trial winger has zero commission, grant recovery and arrears and a 30,000 test BB wage reserve. Buyer settlement still needs the buyer and seller to approve the sale. [First-transfer rules](../docs/studio/founder-rules.md) · [S11-01](../docs/studio/backlog.md#s11-01)

Install the test browser with `pnpm exec playwright install --with-deps chromium` before running the validator suite. It drives the seller page in Chromium against a fresh local validator using a disposable wallet.

### Sporting registration for scheduled matchday fixtures

Run `node scripts/register-transfers.mjs operator.json` to reconcile signed purchases into the local matchday SQLite database. Add `--watch` to poll every 15 seconds. The operator config identifies the same `fixtureDb` used by the matchday server, the approved public `sponsor` and `bbMint`, the `players` map (title mint to existing matchday player ID), and the `wallets` map (wallet address to Northbank or Eastport club ID). Use `northbank` and `eastport` as the IDs. Supply `journals` as an array of signed trial file paths or `grantLedger` as the grant database path. Paths resolve relative to the config. Keep the file and financial journals private. The worker reads the financial source and Devnet without a signer. For a local validator, pin `validatorGenesis` and set `BALLERZ_DEVNET_RPC` to its loopback RPC URL.

Both managers see the same purchase reference in their scheduled fixture. Registration requires finalized transfer evidence for the exact signed terms and the single player title. The block time determines the settlement time. A timely verified sale updates the squads of open fixtures, and a manager whose submitted XI becomes invalid must submit a valid replacement before lock. A late index update leaves locked squads and recorded matches intact. The first eligible fixture is the earliest scheduled sheet that actually received that registration. Reloading the worker recovers pending references from the matchday database. [Founder team-sheet rule](../docs/studio/founder-rules.md) · [S11-04](../docs/studio/backlog.md#s11-04)

### Grant-funded transfers (closed pilot)

The grant ledger records the purchase bursary against a player mint. A signed sale pays the treasury up to the outstanding claim, pays the seller any surplus and funds payroll separately in one Solana transaction. An independent sale records the shortfall as a treasury loss. A connected sale carries it into the buyer's next sale. The original allocation can only be registered once. [Founder decision](../docs/studio/founder-rules.md#grant-loss) · [S11-03 acceptance cases](../docs/studio/backlog.md#s11-03)

The operator keeps a private JSON configuration with `ledger` (SQLite path), `treasury` (a dedicated public wallet), `controlGroups` (verified wallet-to-group map), and optional `reviewHolds` (entries with `clubs` and an appealable `reason`). Keep one authoritative ledger and back it up with the signing service. Unknown clubs and held pairs require operator review. The current browser rehearsal uses the original grant-free winger. Grant-bearing sales use the operator flow below. A direct SPL title transfer outside the pilot does not settle a grant. A subsequent sale by an unrecorded owner requires reconciliation.

- Record an actual funded allocation with `node scripts/grant-sale.mjs register operator.json allocation.json`. Supply public `playerMint`, `bbMint`, `seller`, `sponsor` and whole-BB `claim`. Registration records the funding event and does not disburse BB.
- Review the split before approval with `node scripts/grant-sale.mjs review operator.json terms.json`. Supply the same public accounts plus `buyer`, `price` and `wages`. The review shows the treasury write-off, the claim the buyer would inherit, the SOL fee payer, zero commission and a breakdown of fees and maximum account rent in lamports. If that breakdown changes, obtain a fresh review.
- The closed trial's `signTrial` takes the ledger and the full reviewed terms. It rechecks the outstanding claim and club relationship before signing. It binds the split to both clubs' signatures and reserves the sale before returning the signed journal. The operator submits it with `node scripts/grant-sale.mjs settle operator.json signed-trial.json`. Quarantine a database or chain discrepancy before issuing more signatures.
- After a restart or unknown RPC outcome, run `node scripts/grant-sale.mjs recover operator.json PLAYER_MINT` to use the reserved signatures. A finalized purchase updates the owner, remaining claim and receipt together; a retry returns the stored receipt. An expired or failed purchase can release the reservation after reconciliation.

The browser checks the token instructions, player mint, delegate, fee payer and signed terms before opening the wallet. Offer expiry stops purchases. If a delegate remains on the title account, the seller can still revoke it. The desk defaults to 12 sponsored requests per trial mint across restarts in the same database, with one slot reserved for cancellation. Failed and expired submissions count because they can incur fees. Set `BALLERZ_LISTING_REQUEST_LIMIT` to change the pilot allowance; keep the same ledger when restarting.

For seller listings and cancellations, set `BALLERZ_LISTING_BUDGET_LAMPORTS` to the total SOL allowance in whole lamports (1 SOL = 1,000,000,000 lamports). Zero pauses new approvals. With no explicit value, the first startup records the dedicated payer's finalized balance as its ceiling. Restarts and wallet top-ups preserve that ceiling. An explicit new limit includes all charges recorded since this ledger first enabled budgeting. Earlier signed submissions remain recoverable. Keep the same database and dedicated payer.

The desk checks the current network fee, account rent and spendable SOL before approval. Each new signed submission reserves its maximum cost in the listing journal before broadcast. A retry uses the same reservation. Failed and expired approvals retain the conservative charge. Publishing or replacing a listing must leave room for a cancellation. The seller sees the fee payer and allowance before signing. A pause leaves ordinary matches available. Buyer purchase settlement has a separate operator flow.

Run the buyer purchase operator and the seller desk with the same private `BALLERZ_LISTING_DB` and dedicated fee payer. Both draw on the same cumulative allowance. The operator reserves the publication fee, listing multisig rent, purchase fee and enough rent to create every distinct token account in the signed purchase, including any grant treasury and wage bursary accounts. Existing accounts can make the actual SOL debit smaller. The clubs pay zero marketplace commission.

Each signed transaction consumes its allowance once. Purchases sharing a signed publication share its charge. The private sponsor journal retains the original signed messages before the operator returns the approval. Restrict the database, sidecar files and backups to the operator. Use the same database on restart. The grant recovery command or the first-transfer play command reuses those messages even if the budget is paused. Finality releases the pending cash hold. The lifetime budget retains the original conservative charge.

```sh
node --test
node scripts/benchmark.mjs 120 20261201
```

### Ordinary loan agreements

From the match centre choose **Loans**, then **Open my inbox**. Connect the designated Solflare account and sign the short-lived read-only request. Select an agreement to review the player, dates, wage shares and counterparty. **Approve loan terms** is a separate signature. Managers with a private invitation can paste the link or reference on the same Loans screen. The operator issues offers using the procedure below.

Run `node scripts/review-loan.mjs operator.json proposed-loan.json` for a read-only preview. Supply `player` (matchday ID), `borrower` (club ID), `startAt` and `endAt` (UTC epoch milliseconds). The pilot minimum is four in-game weeks. Optional `borrowerWageBps` defaults to 10000 for the full wage. The command reads the latest verified purchase and checks the owner's title account and mint together at a finalized slot. [Loan rules](../docs/adr/0003-schedule-league-fixtures.md) · [Wage split](../docs/adr/0009-fund-first-squads-with-ballerbuckz.md) · [S11-05](../docs/studio/backlog.md#s11-05)

1. In the sporting operator file, set `loanManagers` to a map from each club ID to its designated public wallet. The existing `wallets` and `players` bindings must agree. The parent signs with the wallet holding the title.
2. Set `BALLERZ_LOAN_OPERATOR` to the operator file and `FIXTURE_DB` to its existing sporting database. Run `node server.js`. Both managers must reach the same matchday service and database.
3. Run `node scripts/propose-loan.mjs operator.json proposed-loan.json`. Give both managers the returned `reviewPath` on that service. Anyone with the link can read the terms. Reissuing identical pending terms returns the same agreement. A revised offer supersedes overlapping pending offers and requires two fresh approvals. A confirmed agreement reserves its full period.
4. Each manager opens the link in their Ballerz Solflare profile, connects and reviews the player, wallets, dates, wage shares and training club. **Approve loan terms** signs the displayed text. Both signatures must arrive before the start. Use **Refresh agreement** to recover the recorded result after an interrupted response.

The pilot records the two approvals and one confirmation in SQLite. It rechecks finalized Solana ownership and current club authority before accepting each signature. The agreement becomes active at the inclusive start and ends at the exclusive end. Wallet signing costs zero SOL and the parent retains the title.

For a recallable loan, include `"arrearsRecall": true` in the proposal. Both managers sign the clause. Existing agreements retain their signed terms. After four in-game weeks, the current parent can open **Loans**, select the agreement, connect Solflare and choose **Request recall** if the borrower owes wages. Matchday checks the current finalized title and the recorded debt before recording the signed request. The buyer's sporting review discloses the clause and any pending request.

At the announced settlement cutoff, the operator runs `node scripts/capture-recall-cutoff.mjs operator.json` from the matchday directory. The command records one **finalized** Solana slot, block hash and block time for all outstanding recall requests in the batch. The agreement shows managers which slot applies. If the RPC is unavailable before a checkpoint can be recorded, keep the requests pending and announce a replacement cutoff. A retry preserves each recorded checkpoint.

Run `node scripts/capture-recall-cutoff.mjs operator.json settle AGREEMENT` to decide a request. The worker checks finalized transfers through the saved slot, including payments first discovered during reconciliation. It follows the BB mint's transaction history back to its initialization and verifies payments against the club's payroll account. Operators can pin the initialization signature in `wageSettlement.mintCreationSignature`. Incomplete history or an unresolved automatic collection keeps the request pending.

Full repayment by the cutoff cancels the request. If debt remains and the request still has the current parent's authority, confirmation ends the loan and the parent takes the full wage from that moment. A competitive starting XI already locked for the borrower keeps its fixture. Later payments reduce the debt. If the loan reaches its agreed end first, the ordinary return takes effect. [Recall decision](../docs/adr/0003-schedule-league-fixtures.md)

Scheduled team sheets use the registration effective immediately before their deadline. A start or return exactly at lock applies to the next eligible sheet. The second approval updates open squads. A sale during the loan changes the parent, and the borrower keeps its registration for the term. A manager whose submitted XI becomes invalid can select a replacement and resubmit before lock.

In an operator-approved fixture, a borrower’s locked starter or a substitute who already took the pitch can finish the match across the return date. Other clubs regain selection at a deadline after the last such fixture resolves. An unused reserve loses substitution eligibility on return to another club. The existing pre-lock fixture approval authorizes cross-club effects. A self-scheduled rehearsal can exercise the lineup flow without delaying another club or earning loan minutes.

Both managers can refresh the agreement to see verified minutes from the match engine’s final performance report. A fixture credits the agreement once, including time actually played before abandonment. A pre-kickoff forfeit contributes zero.

### Accrued wages on loan

With the shared world clock initialized, run `node scripts/publish-wage-rate.mjs operator.json rate.json` to lock a registered player's calculated wage. Supply the `mint` and the one-based wage `year`. An optional `annualBB` checks the expected result. The operator command writes the payroll rate and its evidence in one transaction. A retry returns the original record.

Each wage year lasts 52 in-game weeks. Publishing for the upcoming year freezes the readings available at publication. If publication first runs after rollover, it uses evidence recorded strictly before the new year began. A player's first pilot rate can use its verified mint assessment when first registered during the year. The new annual rate applies from the shared year boundary wherever a paid obligation exists. Renewal consent and funding are separate contract actions.

Use `node scripts/observe-wages.mjs evidence operator.json rate.json` to read a published record privately. It includes the mint and market, rule version and curve, eligible weekly readings or mint reference, median, evidence cutoff, publication time, effective year and BB amount. Historical manually published rates retain their original amount and return `evidence: null`.

For the [weekly wage playtest](../docs/studio/backlog.md#s10-01), run these private operator commands from `matchday` with the same operator configuration and sporting register.

- `node scripts/observe-wages.mjs assess operator.json assessment.json` records a verified mint assessment once. Supply `mint`, whole-number `ability` from 0 to 1,000 and the evidence `reference`.
- With the shared world clock and `BALLERZ_LOAN_OPERATOR` configured, the matchday server checks for due readings at startup and every minute. Each finalized registered title gets one observation of its underlying ability at the opening of each game week. For its first eligible week the sample is taken when both registration and verified ability are available. Selection, temporary condition, morale, injuries and changes of club do not affect sampling.
- The source is the most recent settled development result, verified mint assessment or historical operator reading available at that instant. Each automatic observation keeps its source reference, source time, sampling cutoff and actual recording time. The worker carries forward the last verified ability while it remains current. A missing baseline is reported and retried while other titles continue. It recovers up to eight weeks per title per pass after downtime. A late observation cannot change a published wage or enter an earlier statement. The private command `node scripts/observe-wages.mjs due operator.json` runs one recovery pass immediately.
- Older weekly imports remain valid. The private `capture operator.json week.json` command accepts the original `{week,readings:[{mint,ability}]}` format. Once a title has started automatic capture, the worker owns its new weekly observations.
- `node scripts/observe-wages.mjs estimate operator.json PLAYER_MINT` shows the locked rate and next-year estimate with its inputs. The playtest curve interpolates 3,000, 5,000, 10,000, 20,000 and 40,000 annual test BB at abilities 0, 250, 500, 750 and 1,000. It uses the median of the last eight weekly readings, the available readings for newcomers, or the verified mint assessment before the first observation.

In **My loans → Club loan wages**, open the current year's statement with the registered parent club's manager wallet. **Annual player wages** shows the current rate. The following year’s estimate changes to a locked rate once the operator publishes it. The operator can inspect the underlying evidence privately. Binding renewal approval is tracked under [S12-01](../docs/studio/backlog.md#s12-01).

The agreement shows the published rates and the accrual over the confirmed loan term in test BB. For example, at 52,000 BB per year, a four-week loan accrues 4,000 BB. With a 75% borrower share and a sale halfway through, the borrower accrues 3,000 BB, the old parent 500 BB and the new parent 500 BB. If the borrower buys the player, its two obligations appear under one club. A delayed index uses the finalized sale's effective time. A fixture that runs past the agreed return cannot extend wage accrual.

Liabilities are reconstructed from the signed shares, immutable rates and finalized ownership history. The report keeps exact fractions per club and displays whole BB. A missing rate for elapsed time makes the total unavailable until the operator supplies it. [S11-05](https://github.com/DarthShoge/Ballerz-NFT/issues/68) · [Wage timing](../docs/adr/0009-fund-first-squads-with-ballerbuckz.md) · [Founder wage rules](../docs/studio/founder-rules.md)

### Club loan wage statements

The club-wide loan wage statement is available under **Manager home → Loans → Club loan wages**. Open a wage year using the designated manager’s Solflare wallet. The read-only signature names the selected year. The statement shows accrued wages and, after reconciliation, the billed, paid and outstanding amounts at the operator’s last checkpoint. [Wage timing and ownership](../docs/adr/0009-fund-first-squads-with-ballerbuckz.md)

### Year-end loan payroll

The pilot allocates prepaid test BB to closed wage years, oldest first. In the operator JSON set `wageSettlement.treasury` to the dedicated wage treasury public key and `wageSettlement.payroll.northbank` and `wageSettlement.payroll.eastport` to the separate club payroll public keys. Use previously unused payroll wallets and provision the ordinary associated test BB token accounts for the treasury and paying clubs. Each paying wallet needs Devnet SOL for its own transaction fee. Preparing the first payment or running the first reconciliation pins the accounts, currency, network, sponsor and calendar to this fixture database.

1. Run `node scripts/reconcile-loan-wages.mjs operator.json prepare eastport 40` for a 40 test BB prepayment. The command prints the public terms and an unsigned transaction. The club payroll wallet reviews, signs and submits this transfer separately. Keep its signature for recovery.
2. Run `node scripts/reconcile-loan-wages.mjs operator.json reconcile eastport SIGNATURE` to admit the finalized payment. Repeating the command recovers the same credit. The operator must submit each payment signature. A payment awaiting import is excluded from the displayed checkpoint.
3. Run `node scripts/reconcile-loan-wages.mjs operator.json reconcile eastport` at year-end, after match rewards and sporting transfers are reconciled, and after any late ownership correction. Repeat for Northbank. The operator can admit payments before year-end. Unapplied funds remain club-specific, and whole BB from accumulated fractions carry into later bills.

### Automatic wage collection

Run `node scripts/collect-loan-wages.mjs operator.json eastport reserve /private/path/to/custody-key.json --watch` for the local pilot. The worker polls every 15 seconds and collects one eligible payment per pass. Omit `--watch` for one pass. The CLI loads the signer in the worker process. The matchday HTTP server only serves the manager’s read-only statement. Use a single durable fixture database for each market and back it up with SQLite’s backup mechanism.

| Source argument | Signer | Funds available to settle closed wage bills |
| --- | --- | --- |
| `reserve` | Transfer pilot custody sponsor | Purchase wage deposits from ordinary club funds and any restricted bursary, verified against the original finalized purchase. The maximum is the player's whole accrued loan share during the buyer's ownership in the purchase year, the unspent deposit and the outstanding bill for that year. |
| `proceeds` | Club’s dedicated payroll wallet | Finalized sale proceeds after grant recovery. The seller authorizes a bounded SPL token allowance to the payroll wallet on its test BB account. The worker checks the current delegate, remaining allowance, net proceeds, available BB and club arrears. Revocation takes effect on chain. |
| `income` | Club’s dedicated payroll wallet | Same-mint BB available in the club payroll account, capped at remaining arrears. This includes ordinary club wage funding and income routed directly to that wallet. The original appearance and transfer trial currencies are distinct. |

General collections leave room for eligible purchase reserves in the oldest outstanding bill.

#### Incoming transfers and wage arrears

The funded pilot checks the receiving club at purchase review, reservation and submission, and before issuing or approving an incoming loan. A positive unpaid balance in any closed wage year blocks arrivals, including zero-fee loans. A partial payment keeps the ban in force. The finalized receipt that clears the last overdue BB restores eligibility on the next attempt. Outgoing sales, existing loans and match selection continue. Managers can see their current club-wide status under **My loans → Club loan wages**, even when viewing an earlier year.

Set `saleLedger` in the payroll operator configuration to the grant sale database for the funded market. Open the loan desk or run the payroll reconciler before issuing funded purchases. This permanently connects all titles in that BB mint and sponsor market to the same sporting database. Configure each buyer wallet in `wallets` and reopen the desk after adding an alias. A missing club binding or an unclosed completed wage year holds a purchase for reconciliation. Reconcile outstanding legacy signed purchases before first attaching payroll.

The manager's payroll-backed purchase approval contains the club signatures. The private operator journal retains the fee sponsor signature for submission after the eligibility check. Keep that journal private. A finalized transfer can always be recovered by its receipt. The standalone first-transfer demo uses its own fixed assets and game accounts. [Incoming transfer ban decision](../docs/studio/founder-rules.md#transfer-ban) · [S10-03](../docs/studio/backlog.md#s10-03) · [#68](https://github.com/DarthShoge/Ballerz-NFT/issues/68)

#### Purchase reserve funding and refunds

The grant operator can award a restricted wage contribution using a `wageBursaries` entry with `playerMint`, `buyer`, `revision`, `owner` and whole-BB `bb`. Assign a dedicated operator-controlled source wallet per beneficiary. Its BB token account must authorize the custody sponsor for the intended SPL allowance. The transfer review shows the award and the buyer's debit. At settlement the purchase draws both contributions atomically into wage custody. A historical purchase without an award is entirely club-funded.

After a finalized resale or the close of the purchase wage year, the worker retains accrued obligations and returns the unused amount in the original funding proportions. For release before year-end, the next finalized purchase must fund at least the unused portion. A fractional BB in the refund split goes to the restricted account. For example, a 30,000 BB reserve funded with 18,000 restricted BB and 12,000 club BB that retains 10,000 BB returns 12,000 to the bursary and 8,000 to the original buyer. Missing wage rates and unresolved sporting transfers hold funds in custody.

Run `collect-loan-wages.mjs` with `refund-escrow` and the custody signer to release unused deposits, or `refund-treasury` and the dedicated wage treasury signer to return an excess remittance after a correction. Both modes use the same operator, club and optional `--watch` arguments as collections. The worker verifies the original purchase and pays its recorded source account. The signing budget must cover transaction fees, marker rent and potential recreation of the destination token account. Managers can see each source's contribution, remittance and refund under **My loans → Club loan wages**.

Import outstanding manual payments from older builds before enabling the collector. New manual payment requests pause automatic collection until imported or expired. After expiry the worker checks finalized wallet history for the exact prepared message. Each automatic payment carries an on-chain receipt marker. A worker journals the signed transaction before sending, verifies finalized token-balance changes and posts the receipt once. Restart the same command to recover an interrupted submission. A missing finalized history for an existing marker requires recovery of the original journal. Set a cumulative lamport cap per signing public key in `wageSettlement.collectionBudgetLamports`. The worker reserves the fee and marker rent in the database before submission, including across clubs sharing the sponsor. Expired or failed attempts still consume the operator budget. Recovery of the same signed transaction consumes it once. The source signer also needs enough Devnet SOL. An SPL delegate can spend up to its approved allowance, so use only an allowance intended for this pilot, and keep the worker keys private.

### Weekly training playtest

Open **Manager home → Training** with your Ballerz wallet. For an empty club use **Club office → Use free squad** first. Pick one player and technical skill, optionally choose a backup and their skill, then select whether to repeat. Check the names, skill, club and repeat instruction in Solflare. No token or transaction is involved. Reload to recover a booking if the response was interrupted. Cancel a pending session or stop a repeating plan from Saved plans.

Keep the Matchday server running. The worker checks every 15 seconds and completes reservations after one minute. Check the weekly report for completion, weight, backup and fractional effects. A registered title without an assessment records workload only. **Contracts & loan reports** retains the separate manual workflow and role evidence.

A trusted operator can run `node scripts/training-absence.mjs <absolute-fixtures.sqlite> <permanent-id> <game-week-start-ms> "protected rest" [absolute-operator.json]` before completion. Use the week timestamp in the signed plan, include the loan operator for registered titles, and use `injury` or `fit` to record injury or clear an override. Starter desk injury evidence still takes priority. [S14 pilot limits](../docs/adr/0021-weekly-training.md)

### Focused training on loan

The private loan report also counts completed league fixtures in which the match engine recorded the player as an unused substitute. A missing appearance alone earns no such record. Older fixtures without final bench evidence remain unknown. An unused substitute earns zero playing time. This observation does not establish fitness or a missed contractual promise.

For a what-if comparison, open **Compare a playing-time remedy** in the authorised loan report. Enter the minutes and optional seconds outstanding at loan start and the original review cutoff in UTC. This calculation stays in the tab and cannot change the signed record.

Before proposing a loan, the designated title holder can open **Focused training → Review a role promise**, choose a role, review the terms and sign with Solflare. The pilot accepts one promise per finalized purchase. The server verifies the finalized title on the configured Solana cluster before storing the signature. Both subsequent loan approvals cover the promise reference. Invited managers can check the matching terms in their authenticated inbox.

**Rotation and regular** require 180 and 360 minutes respectively per six eligible fixtures. The first eligible team sheet must lock after acceptance. The report counts up to 90 minutes per approved league fixture in kickoff order, across the parent club, linked loans and return. After a shortfall, the next six eligible fixtures form the remedy window. A later successful window clears the consecutive shortfall count.

Opponent forfeits and verified injuries pause the count. For an explicit unused substitute or own forfeit, the operator checks independent fitness evidence and runs `node scripts/record-availability.mjs operator.json FIXTURE_ID PLAYER_MINT fit|injured EVIDENCE_REFERENCE` with one verdict and an opaque reference (8–96 letters, digits, underscores or hyphens). A fit player earns zero. The same ruling can be retried. Conflicts require separate adjudication. Keep medical details outside the game. Missing evidence, unresolved discipline and abandoned fixtures hold the review open. An operator can adjudicate disputed evidence using the revision process below.

**Development** begins the next shared game week and requires focused work in the chosen skill in four of six weeks. Parent and borrower sessions in the same game week earn at most one credit. Each missed window opens a remedy over the next six eligible weeks. A later full window meeting the target clears the concern. A signed pilot promise does not attest role suitability or capacity at purchase or renewal. Existing loans and unsigned planner drafts are never upgraded retrospectively.

**Compare a development remedy** remains available for what-if comparisons. Its inputs cannot change the signed record. [Role transfers](../docs/studio/founder-rules.md#role-transfers) · [Task #97](https://github.com/DarthShoge/Ballerz-NFT/issues/97)

During an active loan, **Work during this loan** shows the signing parent (while still the registered owner) and the controlling borrower the player's actual league minutes and completed borrower training. Each appearance counts once across tactical roles, and two sessions in one week count as one training week. The role promise report separately tracks qualifying work across clubs. [Loan remedy decision](../docs/studio/founder-rules.md#role-transfers) · [Task #97](https://github.com/DarthShoge/Ballerz-NFT/issues/97)

Players can also be managed through **Manager home → Loans → Focused training**. Open the report with the designated club wallet. A confirmed borrower can see the start date before taking training control. During the term the borrower reserves sessions and the current parent can read the weekly report. At the exclusive end date control returns to the current registered owner. A sale during the term preserves the borrower's reservations.

Each manual booking reserves a club slot and a player slot in the shared game week. The caps are six and two respectively. The manager can cancel a reservation from the report. The pilot operator verifies availability, attendance and skill, then runs `node scripts/finish-training.mjs operator.json RESERVATION_ID completed` (or `skipped`). Find the ID in the operator's sporting SQLite table `focused_sessions`. A completed session carries 100% weight for the player's first weekly session and 50% for the second, across clubs. Cancellation, a missed session, loss of training authority or a week rollover releases an unused reservation. This pilot records session evidence. Attribute progression, recurring plans and automatic injury or rest checks are separate development work. [Loan training decision](../docs/studio/founder-rules.md#training-close)

When the trusted development producer has a settled ability result for a completed reservation, pass its JSON file as the final argument to the private completion command. The record contains `session`, `mint`, `weight`, `beforeAbility` and `ability`. The service verifies the session, title, authority, actual session weight and prior ability. It commits the result and completion together. Replaying the same result is safe. The training weights alone do not specify how much ability a player gains. Numerical growth and decline calibration are tracked under S14. [Wage measurement rules](../docs/studio/founder-rules.md#wage-growth)

### Weekly development results

Open **Loans → Focused training → Open training report with Solflare**. Each completed session shows its trained skill and actual weight. The current owner and active borrowing manager can also see any settled overall ability and skill readings. For example, a passing change from 15 to 15.25 displays a gain of 0.25 and a whole rating of 15. The next reading starts at 15.25, including after a transfer or a new game week. A session with attendance evidence alone shows that its development result is unavailable. [Weekly report rules](../docs/studio/founder-rules.md#development-results)

The private completion command accepts an optional `skillChange` alongside the existing ability result. For example, `"skillChange":{"skill":"passing","beforeMilli":15000,"afterMilli":15250}` records the trusted producer's readings in thousandths on the 1–20 skill scale. Its first reading establishes the opening value for that title and skill. Subsequent readings must continue from the last recorded value. Each result already reflects the completed workload and is recorded once per session. The report rounds whole skill ratings to the nearest point and retains the underlying integers. League minutes remain a separate measure of opportunity. [S14-05](https://github.com/DarthShoge/Ballerz-NFT/issues/87)

### League experience in the training report

Before lineup lock, the competition operator designates a scheduled pilot league match with `node scripts/devnet-appearances.mjs approve FIXTURE_ID --league`. The Match centre labels it **League** and the shared clock runs the match. Existing approvals, friendlies, qualifiers and games forfeited without play give no development minutes.

In **Loans → Focused training**, the current owner and active borrowing manager can see the registered player's credited minutes for the kickoff week. The engine measures on-pitch time in the player's actual tactical role for each phase, including substitutions, position changes and minutes played before abandonment. The report divides at most 90 minutes per title and game week proportionally across those roles, including time played for different clubs. Millisecond precision is retained between fixtures. The weekly figures update as results arrive.

| Position in the active shape | Development skills in this pilot |
| --- | --- |
| Goalkeeper, centre-back or defensive midfielder | Positioning and decisions |
| Full-back | Positioning and off-the-ball movement |
| Wing-back, wide midfielder, wide forward or striker | Off-the-ball movement and decisions |
| Central midfielder | Vision and decisions |
| Attacking midfielder | Off-the-ball movement and vision |

These are inputs to the career calibration in S14-04. The training report shows credited time without changing the player's ability or published wage. [Development rules](../docs/studio/founder-rules.md#development-results)

Run `node scripts/calibrate-careers.mjs` from this directory to reproduce the matched winger and goalkeeper careers. Add `--seed 42` to inspect each season for one set of controls. [Published playtest results and assumptions](../docs/studio/career-calibration.md)

Run `node scripts/compare-injury.mjs` to compare 16 weeks of training and ageing across six missed league fixtures at ages 18, 32 and 36. [Attribute and injury results](../docs/studio/career-calibration.md#six-missed-fixtures)

### Retirement risk and service playtest

In the local Matchday pilot, a squad player's **View profile**, **Transfer listings → Buyer review**, and the owner's **Club loan wages → Annual player wages** renewal-planning view show the same year-end outlook. The risk uses the verified age the player will have at the shared year-end. Outfield checks begin at age 32 and goalkeeper checks at 35. The seven annual chances are 5%, 10%, 20%, 35%, 55%, 75% and 100%. An unenrolled player shows that the verified age is missing. An enrolled player's buyer acknowledgement includes the outlook and the new owner's service reset.

Enrol a finalized registered test title using `node scripts/enrol-retirement.mjs existing-sporting.sqlite PLAYER_MINT CURRENT_GAME_YEAR VERIFIED_YEAR_END_AGE` from `matchday`. The position comes from the bound squad player. Enrolment is immutable and safe to retry. The server checks enrolled titles on startup and every minute against the shared game clock. A due year with an unresolved registered transfer or unfinished prior league fixture waits for reconciliation. Each committed outcome is keyed by title and closing year. Later transfers, restarts and missed ticks preserve the result. The closing club earns a regular youth credit when the retirement meets the service test. Binding renewals are tracked separately in S12-01.

### Regular youth signing credits (closed pilot)

The retirement register exposes one earned credit per qualifying retired mint through `regular_youth_credits`, including earlier qualifying outcomes. The credit belongs to the closing club and carries forward indefinitely. A scheduled intake must open at or after the year-end that earned it. A 250,000 BB place costs 187,500 BB after credit, plus its full wage reserve. Fractions of a BB round down and the discount caps at 100,000 BB. Resale does not recover this discount. [S15-03](https://github.com/DarthShoge/Ballerz-NFT/issues/91)

1. In the private grant-sale configuration set `youthIntake.sporting` to the Matchday sporting database, `youthIntake.treasuryWallet` to the wallet holding intake titles and receiving fees, and `youthIntake.managers` to the current club-to-manager public wallet map. Configure independent control groups for the buying club and intake treasury. The separate grant recovery wallet remains in `treasury`. Use the same private SQLite file for `ledger` and `BALLERZ_LISTING_DB` so a spendable authorization and its credit reservation commit together.
2. After allocation, use the existing grant-sale `register` command with the prospect's published `intake` object containing `club`, `fee`, `wages`, `opensAt` and `closesAt` (UTC epoch milliseconds). Supply zero for `claim` on an unfunded title. Keep the published allocation and the signed review for the rehearsal.
3. Run `node scripts/grant-sale.mjs credits operator.json northbank` to see available, reserved and redeemed credits. Pass the chosen retired mint as `creditMint` in the existing `review` input. The desk calculates the fee and wages from the registered place. Omitting the credit quotes the full fee. Use the returned review in the pilot signing flow. The signatures bind the reviewed discount and the manager's total payment.
4. Use the existing `settle` and `recover` commands. A pending journal reserves the credit. A finalized receipt records the foregone fee once under `youthCredit.discountBB`. A conclusively failed or expired purchase releases the reservation under the existing recovery rules. Restore the sale ledger and retirement register together.
5. For the sporting index, set `youthTreasuryWallet` to the same intake wallet and `grantLedger` to the settlement journal. Map the prospect and buying manager in `players` and `wallets`. The index verifies the finalized signing and allocation before assigning the prospect to the buying club.

### Publishing youth intake supply

Managers can open **Youth intake** from Manager home to see the next published positional mix and its scheduled ranking opening time. Once all openings are past, the page shows the last report. Publication counts settled tradeable retirements through the chosen game year, including retirements that earned no credit. Each retired mint funds one replacement place. Club-bound retirements are excluded. [S15-04](https://github.com/DarthShoge/Ballerz-NFT/issues/92)

From `matchday`, run `node scripts/publish-intake.mjs operator.json intake.json` against the existing sporting database and grant-sale ledger. In the grant-sale operator configuration, set `youthIntake.catalogue` to the private, reconciled pilot title catalogue. Each entry has a public player `mint`, a `position` of GK, DF, MF or FW, and a `kind` of tradeable or club-bound. Include retired titles as well as treasury stock. The operator maintains catalogue completeness. The publisher checks holdings at a finalized Solana slot and verifies fixed supply. Delegated, frozen, retired, allocated and pending-sale titles are ineligible.

The publication input takes `throughYear` and `opensAt` (epoch milliseconds UTC). Publish after the year closes and before rankings open. The default replacement mix follows retiring positions. When existing stock sits in a different position, supply `replacementMix` with all four position counts so the plan uses that stock before proposing new titles. For expansion, configure a separate approved mix in `youthIntake.expansionBudgets` keyed by a unique approval reference, then select it with `expansionApproval`. For example, a separate budget of `{"GK":1,"DF":2,"MF":2,"FW":1}` adds six places.

The report, its retirement references, the stock earmarked for it and the expansion budget commit together. Repeating the same opening and terms returns the original report. The supply report publishes aggregate figures.

#### Ranked wonderkid allocation playtest

1. Add ten tradeable wonderkids to the private catalogue within the published positional mix. Each needs a `mint`, `position`, `name`, `kind: "tradeable"`, `wonderkid: true`, current `ability` (0–1000), public `scoutingReport`, gross `fee` and full `wages` in whole BB. Use only the scouting information managers may see.
2. Before the opening, run `node scripts/ranked-intake.mjs publish operator.json draw.json`. The draw file contains the published `opensAt`, a later `closesAt` in UTC epoch milliseconds and the ten mints in `wonderkids`. The sporting register freezes the catalogue, participating club IDs and seed on first publication. To reproduce the draw, sort IDs by the SHA-256 hex digest of the UTF-8 JSON array `["ballerz-intake-v1",seed,category,id]` with no whitespace. The first five mints in the `reserve` order form the succession pool. The `clubs` order breaks ties.
3. New draws freeze elite eligibility at publication. The existing retirement-service credit and two separate game years with at least 26 weekly ability readings of 750 or higher during the retiring club's final ownership spell earn reserved access. Weekly observations use the sampled instant for automatic captures and the original recording time for older imports. Weeks registered away on loan are excluded. New draws require a verified joint test BB reservation. Historical manual draws and explicit `youthIntake.rehearsal: true` draws simulate allocation only.
4. In **Manager home → Youth intake**, the manager selects the club, enters the retired player's mint, adds prospects in preference order and signs a ranking file with Ballerz Solflare. Deliver the file privately to the operator. Run `node scripts/ranked-intake.mjs fund operator.json signed.json` for a new reservation. Review and sign the unsigned transaction separately, then wait for finality. Run `node scripts/ranked-intake.mjs submit operator.json signed.json` during the window. Reuse an existing reservation if it covers a revision. Revisions start at 1 and increase by one. An empty signed list withdraws the ranking. The optional `review` command prints the exact message for the same input.
5. At or after the deadline, run `node scripts/ranked-intake.mjs allocate operator.json opening.json`, where `opening.json` contains `opensAt`. Each funded claim takes its highest available choice in earned-intake order. A club takes at most one prospect per pass. Eligible unfilled claims keep their first eligible intake for future draws. The public page shows picks and regular-market prospects, including any unused reserve. Rerunning allocation returns the stored result.
6. Return unsuccessful reservations with the private `refund` command. Register each winner with the published terms and a matching player ID, then review and settle the signed purchase. Follow the [operator procedure and pilot limits](../docs/adr/0022-ranked-youth-settlement.md).

The balance test exercises 200 draws across 80 clubs. The browser test signs a ranking with a disposable manager key, submits it privately and checks the public allocation. [Finite careers and intake rules](../docs/adr/0010-generate-footballers-with-finite-careers.md)

Use `node scripts/ranked-intake.mjs entitlements operator.json opening.json` for the private evidence behind an offer, including qualifying years, weekly counts and eligible unfunded intakes through that draw. Allocation records one skip for an eligible club that submitted no funded list or withdrew its list. It requires available reserved stock and the same eligible manager at publication and allocation. Administrative invalidation of an accepted funded list preserves priority. Three skips end reserved access. The club retains its regular signing credit. Draws published under the earlier manual pilot retain their published terms and do not create retrospective skips. [Elite succession pilot](https://github.com/DarthShoge/Ballerz-NFT/issues/93)

Run `node scripts/compare-elite-access.mjs` for a matched sensitivity test. Each position has 144 established players, spanning starting ages 24, 28 and 32, initial abilities 650, 700 and 750, and 16 seeds. All stay with their club, have a ceiling of 900, train weekly and play 18 full fixtures per year until simulated retirement. Of 102 service-qualified wingers, 74 qualified for reserve access. Of 135 service-qualified keepers, 85 qualified. Live supply calibration still needs representative club and playing-time distributions.

The service test requires five full game years in the same club ownership spell and 60 verified league appearances for that club across at least three years. A nonzero appearance counts once per fixture regardless of role changes. Actual milliseconds played determine the optional 2,700-minute comparison. The pilot uses finalized club identities for Teams. Changing manager wallets within a Team preserves service. Selling the footballer to another club starts a new spell, including after a buyback. Games played for a borrowing club do not count as appearances for the owner. Closing evidence uses events strictly before the year boundary.

Run `node scripts/compare-retirement-service.mjs` to repeat the five-year workload comparison. Each row contains 36 equally weighted scenarios over six appearance frequencies and six playing-time patterns. Wingers make 10–15 appearances per year at 35–60 minutes each, starting keepers make 13–18 at 80–90 minutes, and backup keepers make 8–13 with a varying mix of 90-minute starts and 20-minute relief appearances.

| Role | Qualify on years and appearances | Also meet 2,700 minutes |
| --- | ---: | ---: |
| Winger | 24/36 | 18/36 |
| Starting keeper | 36/36 | 36/36 |
| Backup keeper | 12/36 | 7/36 |

These counts describe the specified workloads. The minutes condition remains a playtest comparison. [Service rules](../docs/studio/founder-rules.md#retirement-pilot) · [S15-02](https://github.com/DarthShoge/Ballerz-NFT/issues/90)

### Buying a player on loan

From **Manager home → Transfer listings → Review loan and suspension terms**, select a registered player to see the borrower, agreed dates, outstanding return and wage split. A registered buying wallet can acknowledge the terms with a Solflare message. The financial worker requires a separate signed purchase. The grant-backed listing and purchase include the digest of that buyer's acknowledgement. A new reservation compares the latest report, and recovery of an existing reservation uses the original signed journal. [Loan resale decision](../docs/adr/0003-schedule-league-fixtures.md)

Set `saleLedger` in the loan operator configuration to the existing grant settlement SQLite file. Keep this file and the sporting register at stable paths. At startup the desk links previously confirmed grant-backed loans. A new grant-backed loan or verified suspension also links that title. Record the initial count or a new disciplinary ruling with `node scripts/record-suspension.mjs operator.json PLAYER_MINT MATCHES`. An unknown count blocks buyer acknowledgement.

In this two-club pilot, operator approval identifies a competitive fixture. Once a ruling is recorded, Matchday excludes the suspended player from its squad and bench. Completing an eligible fixture serves one match against that player's mint. The registered club can serve the suspension during a loan. A change of club after lineup lock preserves the original club's fixture. A deadline at or before that lock's release cannot count for the new club. Forfeits, abandonments, friendlies and early playtest kickoffs earn no credit. A red card in official play requires an operator ruling. A changed suspension requires the buyer to acknowledge the updated terms.

Before play starts, the operator can move an approved kickoff with `node scripts/reschedule-fixture.mjs FIXTURE_DB FIXTURE_ID delay|postpone UTC_KICKOFF` (use an ISO timestamp ending in Z). A delay retains the existing deadline and submitted sheets. A postponement releases the original lock without service and opens new sheets with a deadline 30 minutes before the replacement kickoff.

To run the payout integration suite on x86-64 Linux or WSL, install the locked Node dependencies and run `bash scripts/test-payouts.sh` from this directory. It provisions an isolated validator, checksum-verifies the Solana programs, plays fixtures and starts separate settlement processes. Each run uses temporary keys, ledger and SQLite files. Set `SOLANA_TEST_VALIDATOR` to reuse an installed Agave 4.4.1 validator. GitHub requires both **Matchday regression tests** and **Solana payout integration** on pull requests to `main`.

The server validates club membership, formation and eleven unique selections. Unsubmitted tactics stay in the manager's browser. In friendlies, each team sheet locks on submission and the match starts when both managers are ready. Locked team sheets stay hidden from the opponent until full time. A version check protects simultaneous submissions, so both managers see the same result.

Both modes use two fixed squads. Scheduled playtest fixtures support optional operator-approved Devnet appearance payments. League standings, outage rescheduling, transfers and Solana club ownership belong to later development.

### Correcting private role evidence · #96

Run `node scripts/rule-role-evidence.mjs operator.json ruling.json` after verifying the independent evidence. Include `mint`, `kind`, `event`, `previous` (0 initially, then the last revision returned), `verdict` and a unique opaque `source` of 8–96 ASCII letters, digits, underscores or hyphens. Keep clinical records outside the game.

- For `week`, use the completed week start in epoch milliseconds as a string and `injured` or `available`. A full-week absence pauses the review.
- For `session`, use an adjudicated session ID and `completed` or `skipped`. A correction only affects promise credit.
- For `fixture`, use the fixture ID and `fit` or `injured` for an unused substitute or club forfeit, `service` for a verified service interruption on a failed fixture, or `restore` to return to original evidence.

Rulings are append-only. Reopening the private report recalculates the windows in order and shows the reasons without source records. Corrections cannot change wages, player attributes, match scores or rewards. [Review rules](../docs/studio/founder-rules.md#playing-role-terms)

### Signed role contracts · S16 playtest

[Signing and sales](../docs/studio/founder-rules.md#role-transfers) · [Reviews](../docs/studio/founder-rules.md#playing-role-terms) · [Refusal and claims](../docs/studio/founder-rules.md#after-role-refusal) · [Epic #94](https://github.com/DarthShoge/Ballerz-NFT/issues/94)

Use a dedicated test register and a finalized grant-backed title. The old single-promise rehearsal has no renewal consequence. Enrol a new title before signing a promise. The operator needs the same `saleLedger`, club wallets, `loanManagers`, verified career age and ability records as the transfer and wage workers. Add private `roleGroups` mapping each club ID to its reviewed control group. For example, two independent clubs could use `{"eastport":"groupA","northbank":"groupB"}`. This mapping must agree with the grant operator. Changes to a pinned group or manager require reconciliation.

Run `node scripts/role-contract.mjs operator.json action.json`. Each action file contains `action` and `mint`. All timestamps are UTC epoch milliseconds. Keep the files and output private.

1. Use `enrol` with `expires` 3–52 real days ahead. In **My loans → Focused training**, open the private report, choose a role, inspect the exact terms and sign. Enrolment alone gives no approval. The offer uses age, current ability and registered same-position peers. Development is available below the peer median or for an under-22 below the strongest peer. With no comparable registration the pilot offers rotation and regular. The desk checks all supported formations and reserves recurring six-period commitments across overlapping active promises, incoming loans and outstanding new terms. A tight plan remains available.
2. A borrower can check the proposed role, outstanding opportunity, formation and capacity in **My loans**. Both signatures bind the private plan digest. Obtain new terms after a change.
3. Before a sale use `invite` with the buyer's `club`. The invited manager signs through Focused training, then acknowledges the normal buyer review. The purchase commits to both approvals. A connected sale or timely return carries the prior promise. An independent buyer signs fresh terms. `release` withdraws outstanding invitations and role holds for that title before financial reservation. Recover a pending transaction through the original grant ledger. Never replace its signed journal.
4. Issue `notice` at least 72 real hours ahead. The player and each registered positional peer need eight consecutive weekly readings. The minimum is frozen during notice. Late publication extends the deadline. Sign a renewal role before the deadline and run `decide` at expiry. A second unresolved miss requires two full failed windows in the notice and still-valid evidence at decision time. An open first remedy cannot trigger refusal. Rulings must be reconciled before deciding.
5. On ordinary expiry or refusal, use the returned decision timestamp as `round`. The role claim window lasts 24 real hours. Use `reserve` with `round`, `club`, the published annual wage in `amount` and a unique verified wage-hold `receipt`. The manager signs a claim through Focused training. A refusal excludes the former group for seven real days. Use `draw` with `round` after the window. A single eligible entry per group gets equal odds. Capacity, incoming eligibility and holds are checked again. The durable decision selects one hold and releases the other role reservations. A retry returns the recorded result. After an empty draw, use `reopen` with the previous round when the next funded claimant arrives.

The S16 pilot records role approvals, a private history, eligibility decisions and the draw. Its operator verifies the wage-hold receipt. The S12 contract and treasury services still own economic renewal, actual wage escrow and refunds, custody at expiry, claim limits and final title delivery. An S16 result alone cannot pay a wage or move a token. Keep funded play disabled pending those integrations and independent review.

### Paid terms and free agency · S12

[Backlog](../docs/studio/backlog.md#s12) · [Notice and expiry](../docs/studio/founder-rules.md#free-agents) · [Custody program and trust boundaries](programs/paid-term/README.md) · [Group limits](../docs/studio/founder-rules.md#connected-clubs)

Managers can reach **Free agents** from Manager home or Loans. The public window shows the remaining wage reserve, closing time, signing restriction, commitment and completed draw evidence. Use **Loans → Focused training → Open training report with Solflare** for individual offers and payment approvals. A role signature agrees the promise. The separate Solflare transaction reserves BB or transfers the title into program custody. The operator submits the reviewed transaction and pays fees. Only finalized receipts change registration. Use the dedicated Ballerz wallet and test assets.

#### Two-club pilot runbook

Use an isolated grant register, an immutable zero-decimal SPL test currency, the current approved program, and a newly signed S16 initial role. The original term must have a whole-second expiry with more than 72 hours remaining. Existing titles are never migrated automatically. Use the S16 configuration with these additional private settings.

- `paidProgram` is the reviewed program address. Compare the deployed bytes against the approved Agave v3 build before use. Keep the upgrade signer separate from the game server.
- `paidPayroll` is a dedicated test wage-reserve wallet. The grant treasury comes from the attached sale ledger. Keep all payroll, treasury, manager and sponsor addresses distinct. The test wage wallet holds committed wages. Separately reconcile payroll disbursements and unused commitments before any funded use.
- `controlSalt` is 32 random bytes encoded as 64 lowercase hex characters. Keep it stable and offline with the private control mapping and backups of the databases. The signed control identifier is pseudonymous. The program pins it at enrolment. A real change of control requires operator reconciliation. Historical signing slots retain both original identifiers.

Run `node scripts/paid-term.mjs operator.json` followed by one of the operations below. Only the private operator has the signing key. Keep keys, job records, unrevealed seeds and private proof data out of the public directory.

1. `setup MINT league-key.json` creates missing associated accounts using the test sponsor. Then use `prepare request.json` with an object containing `mint` and `action`. The result shows the review, manager addresses, job ID and last valid block height. A single payment review per title may be pending. Request each listed manager’s Solflare approval through the private report. The web server cannot co-sign or broadcast.
2. `submit ID league-key.json` rechecks sporting evidence and the exact message, journals the signed wire, and waits for finality. Use `recover ID` after any uncertain result. Only the original wire may be resubmitted. `discard ID` abandons a review before the league signs. After a confirmed error or verified expiry prepare fresh terms. If a signature or ledger cannot be reconciled, pause that title and restore the original journal and grant ledger before retrying.
3. Start with `enrol`. Use `quote` after capturing the latest eight weeks for the player and positional peers. The proof binds those observations and the notice. The operator must publish before the deadline. A late first quote or increase extends it. After the manager agrees the renewal role, prepare `approve` with `amount` equal to the quote or a higher funded ceiling. At cutoff prepare and submit `settle` even when the old manager is absent. Resolve disputed role evidence first.
4. After release each manager can sign a claim role. Prepare `claim` with `club` to fund it or `withdraw` with `club` to release it before close. Prepare `draw` after 24 real hours. The published mask identifies eligible entries, bit zero first. Compare the SHA-256 hash of the base58-decoded seed with the commitment. The seed and mask must agree with the finalized instruction. `pool` lists current players and draw proofs. No qualifying entries leaves a visible waiting player. Only another funded claim opens a new window.
5. After the seven-day lock, the existing loan process checks custody. For paid resale use the role invitation and current buyer disclosure first, then `sale` with buyer `club` and a positive whole-BB `sale` price. Both managers approve the combined fee, grant recovery and wage reserve. This path requires no open loan or published renewal. Legacy wallet listings cannot sell a custodied title.

The pilot trusts the private operator for signed eligibility, attendance corrections, seed generation, prompt publication, timely finality reconciliation and group mapping. The public ledger exposes timing, reserve amounts and eligibility restrictions. Private role histories and group names stay off the public feed. Do not use personal funds. Independent security review, payroll reconciliation, signer recovery and upgrade governance remain funded-release gates.

### Funded treasury rehearsal

[S06](../docs/studio/backlog.md#s06) · [Pilot decision and stress results](../docs/adr/0015-fund-treasury-obligations.md)

From Manager home choose **Club office** as an owner or accepted manager. The club wallet separates received rewards, restricted provider payments, commitments and outstanding earnings. The totals cover imported test treasury receipts only. They exclude personal assets and legacy listings. Private practice friendlies have no payments. **What carries over?** shows the migration rule.

Run `node scripts/founder-runway.mjs` for the 80-club and full-cohort calculations. Run `bash scripts/test-payouts.sh` on the supported Linux environment for the compiled governance, payout, recovery and browser rehearsals. The [validator journey](integration/treasury-validator.mjs) creates a disposable manifest, opening snapshot and signed transactions, then tests replay and the audit tool.

For an existing isolated test ledger, use `node scripts/treasury-audit.mjs data/fixtures.sqlite audit.json`. The trusted local JSON file contains the numeric validator RPC port, a manifest and an opening snapshot. The manifest specifies network "test", program, operator, trustees (three distinct public keys) and mint. Opening contains lamports for the dedicated fee payer and bb keyed by the public address of every funding and receiving authority. Capture them before the first transaction. Use public identifiers only. No private key is needed.

The audit runs against the local validator while settlement is paused. It reads the journal, pool balances, obligation references, recipient and source balances, fees and rent. On a mismatch stop payments. Investigate unreported receipts or external balance changes before continuing. Rebuild a missing entry with the trusted operator's original manifest, job and finalized signature through `store.treasury.recover`. Do this in posting order. Recovery never submits a transaction. Do not mix ledger environments, post new balance adjustments to cover a discrepancy, or redirect the legacy payout worker to these accounts.

### Founder playtest

Sign in, open **Club office**, register a club and choose **Founder admission**. A reviewer processes both verification routes off the web server. Refresh the office to see the decision or funded invitation. Use synthetic game credentials only. See the [operator exercise and settlement checks](../docs/adr/0016-founder-admission.md).

### First squad playtest

In **Club office**, register a club, choose **Use free squad**, then **Review starting XI** and **Submit competitive sheet**. Check the dated receipt. Practice friendlies are optional. **Preview funded recruitment** compares the suggested squad with the full swap pool. Actual funded draws require the [league operator workflow](../docs/adr/0017-starter-squads.md).
