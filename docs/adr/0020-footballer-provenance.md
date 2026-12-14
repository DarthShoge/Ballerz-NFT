# 0020 · Footballer identity and scouting

[S13, #77–81](../studio/backlog.md#s13) implements the [opening report, assignment and retirement decision](../studio/founder-rules.md#scouting-evidence) for isolated validators. The pilot uses the SPL mint address as the permanent player ID. The operator supplies original names, attributes on the 1–20 scale, ability on the 0–1,000 scale, age at the end of the issue year, fee and wage reserve. The issuer draws an integer ceiling uniformly from current ability through 1,000 and generates 32 private random bytes per title. Uniform sampling is a test choice. A commitment can detect a later change. It cannot establish the fairness of generation or prevent selective issuance.

## Publication and play

A single signed transaction creates one zero-decimal title in issuer custody, removes mint authority, leaves freeze authority unset and commits the public profile digest and salted commitment in a Solana Memo. The ledger journals the signed bytes before broadcast. Fresh profiles become visible only after checking the finalized signature, instruction bytes, signer, recipient and title balance. Mint assessment and visibility commit together. The pilot trusts the league issuer, finalized RPC and the private operator register for allocations, ability inputs, match results and retirement. Keep the register, database sidecars and backups private.

The opening report freezes the profile and uses a 200-point band. The top band includes 1,000. Ranked intake uses the committed fields for these mints. Existing pilot assets keep their historic catalogue and cannot receive a retroactive proof. After the published recruitment close, an owner or manager signs one free assignment in Club office. A newer club revision, recovery, replay or other wallet invalidates the order. Stop before switching. Saved observations stay with the club and mint. Count a distinct approved league fixture with positive recorded playing time once, provided the assignment began strictly before sheet lock and remained active through the first recorded result. No friendlies, unused substitutes or replay clicks count. After three matches save a dated 50-point band and free the slot. No agent input or per-club random roll enters either estimate.

## Proof, checkpoints and retention

Version 1 uses SHA-256 over UTF-8 JSON.stringify in the exact field order produced by [prospect.js](../../matchday/src/prospect.js). The commitment hashes the array of version, profile, ceiling and hexadecimal salt. The history starts with the hash of version, profile and commitment as an array. Each subsequent digest hashes the previous hex digest and event as a pair. Training and verified imported readings retain stable source digests, timestamps, before and after values and optional skill changes in thousandths. Automatic weekly copies add no growth. Retirement comes from the settled career year. The proof replays recorded changes and checks continuity. It cannot attest that private training inputs were correct or replace an independent simulation.

For the pilot, run the anchor command once per changed title each game week (one real day) and again at retirement. An issuer-signed Memo pins the mint, event count and digest. Individual chains avoid publishing private club assignments. The verifier checks each supplied checkpoint against finalized RPC, reports the unanchored suffix and requires the original committed reveal at retirement. Compare the latest known checkpoint count with the export to detect omitted suffixes. Pin the expected mint, issuer and genesis independently. Public reports show the original range, dated club estimates to authorized managers, and realized peak separately from the ceiling.

Keep issue receipts, checkpoints, versioned inputs, private assessment material and reports through the career and for the lifetime of the isolated test book. Archive public proofs and the local validator ledger together before retiring a book. Delete disposable private copies at teardown. Public network publication would be permanent. Privacy, retention, key custody, audited generation and external verification require independent review before any funded release.

## Local operator

Run from matchday with the same isolated fixture DB as the server. Keep config and disposable keys outside the checkout and HTTP process. Use absolute paths. Config contains rpc (http://127.0.0.1 and a port), genesis, authority (issuer public key), keyFile (disposable signer) and fixtureDb. Only rpc, genesis and authority are needed for verification. Use a unique lowercase issue reference for each player and supply one profile on stdin.

```json
{"name":"Nico Alder","position":"FW","age":17,"ability":180,"attributes":{"Finishing":15,"Pace":17,"Movement":13},"fee":100000,"wages":30000,"opens":1893456000000}
```

Choose a future UTC millisecond value for opens at or after recruitment closes. Use Handling, Reflexes and Positioning for GK, Tackling, Heading and Positioning for DF, Passing, Technique and Vision for MF.

```sh
node scripts/prospects.mjs issue /private/operator.json intake-1 < /private/profile.json
node scripts/prospects.mjs anchor /private/operator.json MINT
node scripts/prospects.mjs verify /private/verifier.json < /private/export.json
```

After a lost response, repeat the same command with identical inputs. The operator verifies the original transaction or resends the same bytes. A pending checkpoint is recovered before newer work. On a missing expired transaction, stop and reconcile finalized history before retiring the failed record. Avoid issuing another player under a new reference to repair an uncertain result.

[Regression suite](../../matchday/test/scouting.test.mjs) · [Signed title and sale](../../matchday/integration/prospect-runtime.mjs) · [Agave and browser](../../matchday/integration/prospect-validator.mjs)
