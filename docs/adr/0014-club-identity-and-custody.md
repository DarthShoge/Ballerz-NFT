# Keep the club's identity and treasury independent of its signers

Accepted for the S05 playtest. [Club identity](../studio/backlog.md#s05) · [Naming](../BALLERZ_IDENTITY_NAMING_REGISTRY_V0.1.md) · [Team transfers](0002-represent-teams-as-transferable-nfts.md) · [First transfer](../studio/founder-rules.md#first-real-transfer)

## Entry and identity

Sign in with Solflare. Registration costs the manager zero SOL and zero BB. Personal accounts retain their own property. The club gets a permanent 32-byte ID. Identical footballer names remain distinct through their separate player IDs. A display name is descriptive. A normalized handle is unique within the league, follows the club, and has no independent transfer instruction.

The playtest uses the league-scoped club program account as the authoritative identity in validator tests. Its address derives from the program, league and immutable ID. The client commits the UTF-8 JSON array of version, ID, approved name and handle to SHA-256. Owners approve changes and the league attests moderation. A separate name account enforces atomic claims and a seven-day cooldown. Index public aliases separately from private evidence.

## Asset decision and authority

Use classic SPL Token for whole test BB and for player and eventual Team NFT mints with zero decimals, unit supply, and permanently removed mint and freeze authorities. The custody prototype holds the player NFT and unrestricted test BB in the club PDA's associated token accounts. It tests signing authority changes directly on that PDA. Do not issue a freely transferable team bearer token. Before team issuance the unit token must remain in program custody across a change of controller. All transfer paths must enforce ADR 0002, including cup admission, arrears acceptance and succession claims. Until then restrict handovers to unencumbered pilot clubs. An ordinary external SPL transfer cannot change club control.

The league sponsors fees and account rent and must co-sign every operation. Its signer stays outside the HTTP service. Verify the program ID, sponsor, BB mint, club ID, current revision, counterparties, eligibility and exact instructions before co-signing. Test listing and buying require separate human owners. Only the two club accounts exchange assets. This prototype has no personal withdrawal, restricted grant, wage reserve or unrestricted treasury sweep instruction. The funding rules still apply separately before a competitive transfer.

The owner appoints a manager, coach and independent recovery signer. Sporting appointments never grant spending rights. Recovery starts with the nominated signer, immediately voids any listing, and freezes outgoing title and currency movement. Notify the owner in the club inbox. The owner can challenge until completion, removing the guardian and keeping listings cancelled. Only the replacement key can accept after 72 real hours. Rotation clears every appointment. Support cannot rotate a signer. A voluntary handover requires both owners. Re-read finalized accounts and the original receipt after uncertain delivery. Never issue a new charge to recover a receipt.

## Deployment boundary

The browser office records local playtest commands. The separate validator prototype uses disposable wallets, the same ID and metadata encoding, and real signed Solana transactions. No automatic migration of earlier trials, custody of user assets or public deployment is approved. A live integration must lock registry edits behind a finalized receipt journal, reconcile all appointments, send independent recovery alerts, and block activation until the new controller is verified on chain. Never treat a local command or HTTP cookie as a token transfer authorization.

The local validator loads a fixed test image. Before funded deployment require an independently audited build, a separate two-of-three upgrade multisig with a public timelock and build hash, and a rehearsed pause and recovery procedure. Keep upgrade, fee sponsorship, moderation and club signer keys separate. A compromised upgrade quorum could replace custody code. Sponsor outage can delay challenges, so funded recovery must include an independent challenge channel before launch.
