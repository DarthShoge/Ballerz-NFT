# Club identity and facilities

## Phase 1 · Local playtest

[S05-01](backlog.md#s05-01) and [S17-01](backlog.md#s17-01) · [Identity #289](https://github.com/DarthShoge/Ballerz-NFT/issues/289) · [Editor #290](https://github.com/DarthShoge/Ballerz-NFT/issues/290) · [Profiles #291](https://github.com/DarthShoge/Ballerz-NFT/issues/291)

The owner can sign a design with the approved name reservation or edit a registered club. Registration is free. The badge preset in a historical draft remains part of that signed draft. A custom identity takes precedence for presentation. Existing club IDs, aliases, player rights and name digests are unchanged. A new registration records its date. Older clubs without a recorded date omit the year.

Profiles are visible inside the signed-in game at /club.html#profile-CLUB_ID. A profile can preselect the opponent in Matches. Sending an invitation still needs a separate approval. City, country and playing philosophy affect presentation only. Never use profile fields to grant authority, alter fixture odds or set league membership.

## Phase 2 · Local stadium playtest

[S21-01](backlog.md#s21-01) · [Construction #292](https://github.com/DarthShoge/Ballerz-NFT/issues/292)

Open Stadium in the Coast navigation or Manage stadium under Club office. Every club has free access to a 2,500-seat municipal ground. The owner can preview seven presets, mix stands and choose a name, seat colour and roof. A signed build activates the ground for new supported fixtures. The owner may return to municipal use without losing the built venue. Existing fixtures retain their original ground. Training and the academy continue through the club.

The local experiment gives each permanent club a separate 1,100,000 test BB construction budget. It cannot be withdrawn, transferred, converted or spent on footballers. No grant is issued to a wallet. Each stand supplies one quarter of its preset's seats and upkeep. The four construction prices add up to the original preset price. Construction and first-season upkeep are reserved at the difference between the old and new designs. A 5,000-seat ground uses 75,000 plus 2,000. Expanding to 10,000 then uses 125,000 plus 3,000. Either route leaves 895,000. Future upkeep is an estimate with no scheduled debit. Bigger presets are available to preview even when over budget. Roof and colour changes are cosmetic. Building cannot remove completed stands.

The office validates the owner, unfrozen club, signature, club revision, exact venue and design version, price and remaining funds in one SQLite transaction. Only the owner receives the construction balance and history. Spectators see the active ground. The venue has its own ID and a separate record with one ground per club for this pilot. Rentals, bookings and separate title transfer need later phases. No on-chain instruction or live funds are involved.

Run `node --test test/grounds.test.mjs test/devnet-division.test.mjs` and `node scripts/club-identity-browser.mjs` from matchday. Set CHROME_PATH for an installed browser if needed.

### [Independent stands #306](https://github.com/DarthShoge/Ballerz-NFT/issues/306)

Rotate the ground, pick an end and change its size, name, seat colour, roof and seating decks. Only capacity affects construction cost. A single 1,250-seat stand can open immediately. The municipal ground stays available even when it offers more seats. Presets apply sizes only. The signing screen shows the changes before approval.

| Side | Share of preset build price | First stand | Upgrade from 1,250 to 2,500 seats |
| --- | ---: | ---: | ---: |
| North | 24% | 18,000 | 30,000 |
| East | 24.5% | 18,375 | 30,625 |
| South | 25.5% | 19,125 | 31,875 |
| West | 26% | 19,500 | 32,500 |

Amounts in local test BB exclude the separate upkeep reserve of 500 on the first stand and another 750 for that upgrade. Existing paid receipts are unchanged. Future upgrades use the difference between the new and current size at that side’s rate. Existing shared designs inherit the saved roof and seat colour until customised. Changes do not reset condition, alter prior fixtures or permit demolition.

### [Construction time #307](https://github.com/DarthShoge/Ballerz-NFT/issues/307)

Local playtest defaults use elapsed server time. One in-game week lasts 24 real hours. Construction starts when the signed order succeeds. Fees and upkeep reserves are committed once. Work continues while the manager is offline. The following times apply to one stand starting from an open end.

| Stand size | Seats | Real time |
| --- | ---: | ---: |
| Community | 1,250 | 6 hours |
| Town | 2,500 | 12 hours |
| City | 5,000 | 24 hours |
| Regional | 8,750 | 48 hours |
| National | 13,750 | 72 hours |
| Elite | 18,750 | 120 hours |
| Grand | 25,000 | 168 hours |

Expanding costs only the additional time between sizes. For example, a Town stand needs another 12 hours to become a City stand. Fitting a different roof to an existing stand takes six hours, and each deck added or removed takes six hours. Concurrent work uses the longest duration. Names and colours change instantly. A side already under construction is locked until reopening.

A stand under construction supplies no seats. New league gates use only open stands at fixture opening, with the municipal ground covering complete closures. Existing fixtures retain their original attendance and venue. A voluntary switch to municipal use persists after work finishes. Opening does not reset wear, issue another payment or depend on a running browser. Previously built grounds without recorded works remain open.

## Phase 3 · Matchday and supporters

[Gate funding #293](https://github.com/DarthShoge/Ballerz-NFT/issues/293) and [club discovery #294](https://github.com/DarthShoge/Ballerz-NFT/issues/294) · Local playtest only. The rules below are balancing choices for this version.

### League gates

The owner sets one of five policies on Stadium → Matchday. The server records policy, active ground, usable seats, crowd and reserved gate credit at fixture opening. A postponement retains the same reservation. Completed home league matches settle once in the same transaction as the final result. Coast uses the manager's actual venue in the draw. The 80-club pilot excludes neutral qualifiers. Friendlies never reserve money. Forfeits, abandonments and no-contests release all holds. A pre-existing fixture without a snapshot has no retroactive payout.

The test pool receives 20% of settled construction cost and 25% of repairs already paid. Both sources round down separately over cumulative spending. Unallocated funds equal those contributions less all outstanding reservations and all settled gate credits. The held amount cannot exceed the unallocated balance, 2,000 test BB or the cumulative contribution divided by nine home dates per participating human club, rounded down. This is a ceiling, not an entitlement. The first clubs to open fixtures can consume remaining funds in a depleted pool. A zero balance gives zero gate credit. No cash, tokens, prize money or wages fund the pool. Credits are restricted to maintenance.

Attendance is limited by demand and open seats. Demand starts at 1,500 supporters, responds to price and condition, and changes after completed home league matches with a floor of 100 supporters. The model for uncapped gate credit is 15 times the square root of attendance times the relative ticket price, rounded down. A team that plays behind closed doors has no gate. Signed visitor counts never enter this calculation.

An owned ground loses six condition points per completed home league match. Below 75%, each lost point closes another percentage point of seats. Below 20%, new fixtures use the municipal ground. Repairs restore full condition, costing seasonal upkeep times missing points divided by 54, rounded up. A signed quote draws from the initial upkeep reserve, then unused gate credit, then the remaining local construction budget. No automatic payments. Neither changing ground nor expanding stands clears wear.

### Matched comparison

Model v1, deterministic control with a new 5,000-seat stadium, 1,500 fans and 15,000 test BB in the pool. Repeat a 1–0 win, 0–0 draw and 0–1 loss three times. No mid-season repairs. Full restoration after nine home games costs 2,000 test BB at all prices.

| Policy | Price | Total attendance | Final supporters | Gate credit in test BB |
| --- | ---: | ---: | ---: | ---: |
| Community | 60% | 22,978 | 3,330 | 4,077 |
| Affordable | 80% | 18,913 | 2,880 | 4,939 |
| Standard | 100% | 15,543 | 2,475 | 5,603 |
| Premium | 125% | 11,097 | 2,025 | 5,920 |
| Exclusive | 150% | 6,535 | 1,440 | 5,447 |

Use these values as a comparison, not a forecast for a live economy. Revisit pricing if a single policy dominates both attendance and receipts, or expensive venues become necessary to compete. Reject any negative pool balance, duplicate payout, or creation of value on a repair cycle. A separate 120-match test exercises exhaustion and reconciles the full 1,100,000 test BB starting allocation, including sinks.

### Discovery

Signed check-ins and follows count at most once per wallet per club each UTC day. The directory rotates through the top group and independently highlights a low-traffic club. Search is unranked. Following saves a club shortcut and shows the most recent home attendance. The visitor can open the friendly invitation flow, which still requires independent approval. Private stamps unlock after one, three and seven distinct days. A new check-in at an owned stadium already at 50 prestige or more earns a permanent Landmark visitor stamp for that venue.

Capacity contributes at most 15 points, condition 20, following 25, returning visitors 25 and recent visitors 15. Municipal grounds get five maintenance points. Recent means the last seven UTC dates. Exclude owner, manager, coach, guardian and pending successor. Only aggregate community counts and the viewer's own status are visible. A wallet may represent a repeat account. Multi-wallet collusion and actual conversion to repeat visits still need human playtesting.

Reproduce with `node --test test/match-gates.test.mjs test/grounds.test.mjs test/devnet-division.test.mjs test/league-office.test.mjs` and `node scripts/club-identity-browser.mjs`.

## Coaching and youth construction · Local playtest

[S21-01](backlog.md#s21-01) · [Timed facility upgrades #308](https://github.com/DarthShoge/Ballerz-NFT/issues/308)

Open Club facilities from Club office or Stadium. Every club starts with a practice pitch and junior pitch, each with one private planning slot. The playtest gives each club 950,000 non-transferable facilities test BB, exactly enough for both paths. No withdrawals, gate pool contributions, token transfers or stadium charges.

| Level | Coaching test BB | Hours | First-team plans | Youth test BB | Hours | Mentor pairings |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 15,000 | 6 | 3 | 20,000 | 8 | 2 |
| 2 | 35,000 | 12 | 6 | 45,000 | 18 | 4 |
| 3 | 70,000 | 24 | 10 | 85,000 | 36 | 6 |
| 4 | 120,000 | 48 | 14 | 150,000 | 72 | 9 |
| 5 | 180,000 | 96 | 18 | 230,000 | 120 | 12 |

The owner signs each incremental cost and duration. The office checks the balance and next level in one transaction. Work runs in real hours from server acceptance. Each site can have one project underway while its current level stays open. Readers derive completion from the stored deadline. Handover freezes new approvals while existing builds continue with the club.

Owners and managers can record a first-team goal or pair a registered academy player with a senior mentor. These are private planning aids shown on squad records. Players outside the relevant roster no longer occupy visible slots. No extra training, automatic ability gain, extra prospects or promotion changes. Visiting groups below remain a proposal.

### Specialist clinics and the academy pathway · S21-01 local playtest

[Specialists #309](https://github.com/DarthShoge/Ballerz-NFT/issues/309) · [Academy scouting #310](https://github.com/DarthShoge/Ballerz-NFT/issues/310) · [Development #311](https://github.com/DarthShoge/Ballerz-NFT/issues/311)

| Open level | Added coaching option | Concurrent academy observations | Mentor slots |
| --- | --- | ---: | ---: |
| 0 | Manual plan | 1 | 1 |
| 1 | Passing coach | 2 | 2 |
| 2 | Goalkeeping coach | 4 | 4 |
| 3 | Defensive coach | 6 | 6 |
| 4 | Attacking coach | 9 | 9 |
| 5 | Technique coach | 12 | 12 |

A specialist prepares a private group drill for up to six eligible senior players within current plan capacity. The manager reviews the selection and signs once to update those plans. Each training link preselects the drill. Weekly training independently validates eligibility, limits and the booking signature. These local specialists have no wallet, fee or delegated permissions.

One six-hour observation covers one of the existing registered reserves. The report compares available senior depth to the current valid squad plan, suggests a mentor and selects a drill from the tactical instructions. Without a usable plan it uses balanced 4-4-2. The report updates with the squad. It makes no inference about hidden ability or potential.

A manual or recommended pairing starts a 24-hour review. Changing either mentor or focus restarts that clock. Older pairings can start a review by saving again. Owners can still promote early through Club office under normal roster and fixture rules. A planned graduate retains the goal and review status. A signed weekly booking only counts toward the first senior milestone after the matching session completes. No facility action grants training credits, extra players or ability.

Check [signed integration coverage](../../matchday/test/development-path.test.mjs) and [browser coverage](../../matchday/scripts/club-identity-browser.mjs) for authority, capacity, deadline boundaries, promotion and weekly training.

### Staff recruitment · S21-01 local playtest

[Market #313](https://github.com/DarthShoge/Ballerz-NFT/issues/313) · [Contracts #314](https://github.com/DarthShoge/Ballerz-NFT/issues/314) · [Assignments #315](https://github.com/DarthShoge/Ballerz-NFT/issues/315)

Open Staff market from Club facilities with an active squad. Twenty fictional candidates share one local market. Each coach or scout can hold one active club contract. At each completed level, the corresponding department gains one post and two new eligible candidates, subject to availability. Level zero keeps manual coaching and standard six-hour observations.

| Level | Qualification | Coach wages per week | Scout wages per week | Specialist report |
| --- | --- | ---: | ---: | ---: |
| 1 | Foundation | 350–425 | 275–325 | 5 hours |
| 2 | Club certificate | 600–675 | 450–525 | 4 hours |
| 3 | Advanced diploma | 900–950 | 700–800 | 3 hours |
| 4 | Elite licence | 1,200–1,350 | 1,050–1,100 | 2 hours |
| 5 | Master licence | 1,800–2,000 | 1,550–1,700 | 1 hour |

Wages reserve part of a shared 5,000 test BB weekly staff limit throughout each fixed 3–12 game-week term. A game week lasts 24 hours. Unused capacity never accumulates or converts to BB. No player wages, facility allowances, gate funds or tokens move. The owner approves the candidate, qualification, specialisms, term, weekly cost, total cost and available budget. The office rechecks all terms, facility completion, availability and posts inside the signed transaction. Free-agent contracts start immediately. Signed contracts stay with the club during handover. Early release requires a staff request and owner approval. There is no automatic renewal.

The owner or manager can assign hired coaches to group drills within the existing plan and training limits. Hired scouts handle one assignment each within the academy limit and only work in their listed positions. Work accepted before expiry keeps its original deadline and plans remain visible. No wallet permissions are delegated. The free assistant and manual routes remain available.

[Market tests](../../matchday/test/staff-market.test.mjs) cover signed competing offers, altered terms, authority, payroll, expiry and assignments. [Browser tests](../../matchday/scripts/club-identity-browser.mjs) exercise review, cancellation, hiring, filtering and both assignment paths.

### Staff careers and approaches · S21-01 local playtest

[Results #322](https://github.com/DarthShoge/Ballerz-NFT/issues/322) · [Reputation #323](https://github.com/DarthShoge/Ballerz-NFT/issues/323) · [Approaches #324](https://github.com/DarthShoge/Ballerz-NFT/issues/324)

A signed clinic links a hired coach to a player’s focus. Booking the matching drill during that contract records the coach. A positive skill gain awards one point per coach, player and game week. Substitutions, skipped sessions and zero gains earn nothing. For scouts, the promoted reserve must have a completed specialist report and a mentor plan matching its recommended focus at promotion. The first gain in that focus earns the scout three points, even after a move. Earlier sessions are not backfilled. The market shows aggregate points only.

| Points | Reputation |
| --- | --- |
| 0 | Newcomer |
| 3 | Proven |
| 7 | Respected |
| 12 | Renowned |
| 18 | Distinguished |

Each step advances qualification up to level five. Coaches add a position-appropriate drill while any remain. Scout report times fall by one hour to a minimum of one. New asking wages rise by 100 test BB per step. Signed deals keep the agreed wage and duration unless both parties agree a raise or early release. Earned skills apply to new assignments. Existing report deadlines stay fixed. Renewals and new hires check current qualifications against the completed facility.

### Staff negotiations · S21-01 local playtest

[Personalities #325](https://github.com/DarthShoge/Ballerz-NFT/issues/325) · [Competing offers #326](https://github.com/DarthShoge/Ballerz-NFT/issues/326) · [Negotiation screens #327](https://github.com/DarthShoge/Ballerz-NFT/issues/327)

Free agents accept qualifying wages immediately. In the final 24 hours of a contract, the employer and rivals can submit competing offers for the next term. Each club owner can revise one binding offer per candidate until expiry. The club reserves the full future post and wage. Handover preserves those commitments. Previously signed pre-contracts remain guaranteed.

Staff consider the wage relative to their asking price, ground and community prestige, the completed level in their department, and continuous weeks of service at expiry. Loyal staff give more weight to continuity. Ambitious staff favour prestige, developers favour facilities and pragmatic staff favour wages. Loyalty grows across uninterrupted renewals up to 12 game weeks. Club fit can reduce the minimum acceptable wage by up to 20%. A lower offer produces a counteroffer before signing.

The server checks the club facts and terms when signed. Decisions compare those snapshots at expiry. An exact tie favours the incumbent, then the earlier submission and finally stable club ID. Winners start at expiry. Losing offers release their reservations. The market shows each bidding club its own outcome and the strongest advantage of the winning offer. Rival wages and identities remain private. No token transfer or automatic renewal.

[Signed career tests](../../matchday/test/staff-careers.test.mjs) cover performance attribution, restarts, rival and renewal races, overlapping commitments, ownership changes and expiry. [Browser tests](../../matchday/scripts/club-identity-browser.mjs) cover a graduate’s weekly session, a qualification change, a renewal preview and an incoming hire.

### Staff relationships and happiness · S21-01 local playtest

[Relationships #331](https://github.com/DarthShoge/Ballerz-NFT/issues/331) · [Happiness #332](https://github.com/DarthShoge/Ballerz-NFT/issues/332) · [Responses #333](https://github.com/DarthShoge/Ballerz-NFT/issues/333)

Owners and managers see staff requests in their inbox and under Staff market. The appointed manager leads check-ins. The owner takes this role if there is no manager. Manager trust starts at 50 and follows the individual who made the assignment or held the conversation. A new manager has their own trust score. A coach or scout builds a relationship with each assigned player. The first assignment per player in each contract week adds 10 to a starting score of 40, and a verified career result adds 20. Current player relationships carry through continuous renewals at the same club. A different club cannot see the former relationships. Previous assignments are not backfilled.

Happiness combines manager trust, player relationships, recent contact, idle time and the gap to current market pay. Happy staff are more inclined to renew. Two game weeks without work can trigger a release request. One private check-in per game week can ease this concern temporarily. Below-market pay triggers a review after a week, or immediately for a gap of at least 100 test BB per week. A declined pay request can escalate into a request to leave a week later.

Only the owner can approve or decline contract changes. A raise takes effect immediately for the remaining term. It must fit current and reserved payroll. Agreed release ends the contract and frees the post and budget. Existing offers and pre-contracts block early release. Completed plans and ongoing observations remain available. Existing signed renewal offers retain their original terms. During handover, new responses are paused.

[Signed tests](../../matchday/test/staff-careers.test.mjs) cover private evidence, trust changes, request escalation, payroll, handover and early exit. [Browser checks](../../matchday/scripts/club-identity-browser.mjs) exercise both staff roles at 360 and 1280 pixels.

## Facilities proposal · Decisions before implementation

The founder chose separately transferable and rentable stadiums, construction by stand with presets, and the opportunity for profitable hosting when somebody funds the event. Stadium prestige should help real people find a club. No prices, performance bonuses, funded settlement or discovery weights are approved here.

Keep a club ID, venue ID, and dated usage agreement separate. A club can own its academy, use a shared training centre and rent a match ground. A stadium sale transfers booked hosting obligations. It does not transfer academy players, staff or permission to manage the club. If an agreement ends, the club retains free access to a municipal ground, training and academy continuity.

| Area | Free access | Proposed investment | What a visitor can do |
| --- | --- | --- | --- |
| [Stadium #292](https://github.com/DarthShoge/Ballerz-NFT/issues/292) | Play every home fixture | Build stands, add hospitality, host events | Find a match, visit the club, arrange a friendly |
| [Training centre #296](https://github.com/DarthShoge/Ballerz-NFT/issues/296) | Manual focus plans and free assistant | Host specialist clinics and offer shared facilities | Reserve a clinic with an available coach |
| [Youth academy #297](https://github.com/DarthShoge/Ballerz-NFT/issues/297) | Registered reserves, cover and eligible promotion | Plan mentoring, host showcases and display alumni | Attend a showcase and invite another academy |

### Coaching

Connect to the [coaching roadmap](https://github.com/DarthShoge/Ballerz-NFT/issues/266). Start with an analysis room for group reviews and a practice pitch for hosted sessions. The facility provides a location and a bookable timeslot. The coach supplies the plan. A manager can reproduce the same work manually. A second pitch allows a second visiting group with a different available coach.

A booking reserves the room, coach, club allowance and eligible player workload together. The current [training rules](../../matchday/src/training-load.js) allow six focused sessions per club and two per player each game week. If a winger has used both, a visiting coach cannot book a third. A loan, rental, sale or change of coach cannot reset usage. Do not expose private ratings to hosts. Recheck delegation at execution. Cancel undelivered work, release holds and settle completed work once.

### Academy

Start from the existing [12 club-bound reserves](../../matchday/src/starter-stock.js) and [promotion rules](../../matchday/src/starter-desk.js). Let managers name a mentor, set a development goal and review first-team readiness before promotion. Keep a free route through this entire process. Do not assume every reserve is currently eligible for focused training. Show eligibility before booking. Preserve goalkeeper cover and transfer-ban restrictions.

A showcase publishes selected match events and graduate milestones with club approval. A visiting manager can request a return fixture. No private potential, automatic transfer listing, extra training credit or tradeable player creation. Keep the separate retirement-linked intake and youth credit rules in [founder decisions](founder-rules.md).

### Discovery and receipts

[Gate funding #293](https://github.com/DarthShoge/Ballerz-NFT/issues/293) · [Discovery #294](https://github.com/DarthShoge/Ballerz-NFT/issues/294) · [Ownership #295](https://github.com/DarthShoge/Ballerz-NFT/issues/295)

Test a rotating featured fixture, an open clinic and an academy showcase. Rank only available events. Give prestige a bounded contribution based on completed hosting, distinct returning visitors and event reliability. Reserve a rotation for new hosts. Display the reason for each recommendation. Prestige never changes search for an exact handle. A large empty ground cannot buy permanent placement.

Separate simulated attendance from signed-in visitors. Never pay for clicks. Count one visitor per club and game week, exclude the club's own staff and flag reciprocal patterns. A wallet is an account, not proof of a unique person. Measure accepted invitations, attended clinics and return visits separately. Keep raw identities off public profiles.

For a future paid clinic the visiting club authorises a maximum BB fee from unrestricted funds. A signed quote states the coach and venue shares, expiry, cancellation terms and payer. Settle only after delivery against a unique booking ID. Never pay more than collected. Custody, refunds and finality still need a funded design review. Gate distributions require a separate pre-funded ceiling, including a zero-budget season. Test upkeep without new construction income.

### First playtest

[Comparison #298](https://github.com/DarthShoge/Ballerz-NFT/issues/298) · Proposed protocol v1, seed 298. Replay identical squads and plans over 18 fixtures using free facilities, stadium investment, training investment and academy investment. Match training work and minutes. Reject any investment that changes progression under identical work, adds tradeable supply or grants extra workload. Report BB collected, maintenance, net receipts and unfunded obligations per branch. Stop on any unfunded liability.

Separately rotate eligible events between neutral placement and featured placement with signed-in playtesters. Compare accepted invitations or attended events per 100 impressions, repeat visits within seven days and exposure for new clubs. Keep the boost only if meaningful interaction improves without reducing newcomers' exposure against the neutral rotation. Automated visits cannot validate human interest.
