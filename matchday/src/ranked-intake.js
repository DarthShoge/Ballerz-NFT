import {fundingRule,fundingTransaction,verifiedHold,refundTransaction} from './intake-escrow.js';
import {isDeepStrictEqual} from 'node:util';
import {clubs as pilotClubs} from './football.js';
import { randomBytes } from 'node:crypto';
import { PublicKey } from '@solana/web3.js';
import { ed25519 } from '@noble/curves/ed25519';
import { realpathSync } from 'node:fs';
import { youthDiscount } from './youth-credits.js';
import { clubWallets } from './club-wallets.js';
import { incomingStatus } from './incoming-transfers.js';
import {intakeProfile} from './scouting.js';
import { drawOrder,rankPasses } from './ranked-allocation.js';
import { rankingMessage } from '../public/intake-ranking-message.js';
import { GAME_YEAR_MS } from './world-clock.js';
import { transferTerms } from './player-transfer.js';
import { eliteRule,eliteSuccession } from './elite-succession.js';

class IneligibleRanking extends Error {}
function prospectUnavailable(db,mint,treasury) {
  return db.prepare(`SELECT 1 FROM career_year_ends WHERE mint=? AND retired=1 UNION ALL
    SELECT 1 FROM sales.treasury_youth_places WHERE mint=? UNION ALL
    SELECT 1 FROM sales.grant_sales WHERE mint=? AND receipt IS NULL UNION ALL
    SELECT 1 FROM sales.purchase_grants WHERE mint=? AND owner<>? LIMIT 1`).get(mint,mint,mint,mint,treasury);
}

export function rankedIntake(db,clock=Date.now) {
  db.exec(`CREATE TABLE IF NOT EXISTS intake_draws(opensAt INTEGER PRIMARY KEY,manifest TEXT NOT NULL,pool TEXT NOT NULL,result TEXT) STRICT;
    CREATE TABLE IF NOT EXISTS intake_draw_prospects(mint TEXT PRIMARY KEY,opensAt INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS intake_rankings(opensAt INTEGER NOT NULL,claim TEXT NOT NULL,club TEXT NOT NULL,
      wallet TEXT NOT NULL,earnedIntake INTEGER NOT NULL,revision INTEGER NOT NULL,choices TEXT NOT NULL,
      booking TEXT NOT NULL,bb INTEGER NOT NULL,signature TEXT NOT NULL,PRIMARY KEY(opensAt,claim),UNIQUE(opensAt,booking)) STRICT;
    CREATE TABLE IF NOT EXISTS intake_draw_awards(claim TEXT PRIMARY KEY,mint TEXT UNIQUE NOT NULL,opensAt INTEGER NOT NULL) STRICT;`);
  const draw=db.prepare('SELECT * FROM intake_draws WHERE opensAt=?');
  const wallets=clubWallets(db);
  const elite=eliteSuccession(db);
  function managerWallet(config,club,treasury) {
    const wallet=Object.hasOwn(config.managers,club) && config.managers[club];
    return wallet && wallet!==treasury && wallets.matches(wallet,club) &&
      Object.values(config.managers).filter(w=>w===wallet).length===1 ? wallet : null;
  }
  function independent(config,wallet,treasury) {
    const from=config.controlGroups?.[treasury],to=config.controlGroups?.[wallet];
    return typeof from==='string' && from.trim() && typeof to==='string' && to.trim() && from!==to &&
      !config.reviewHolds?.some(h=>h.clubs.includes(wallet) && h.clubs.includes(treasury));
  }
  function eligibleWallet(config,club,treasury,at) {
    const wallet=managerWallet(config,club,treasury);
    return wallet && independent(config,wallet,treasury) && incomingStatus(db,club,at).status==='eligible' ? wallet : null;
  }
  function write(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result=fn();
      db.exec('COMMIT');
      return result;
    } catch(error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  function checkMarket(config) {
    const market=db.prepare('SELECT * FROM intake_supply_market WHERE id=1').get();
    const attached=db.prepare("SELECT file FROM pragma_database_list WHERE name='sales'").get();
    const register=realpathSync(db.prepare("SELECT file FROM pragma_database_list WHERE name='main'").get().file);
    if (!market || !attached || realpathSync(attached.file)!==market.ledger || config.treasuryWallet!==market.treasury ||
        !db.prepare('SELECT 1 FROM sales.intake_supply_register WHERE register=? AND treasury=?').get(register,market.treasury) ||
        db.prepare('SELECT genesis FROM sales.grant_market WHERE id=1').get()?.genesis!==market.genesis)
      throw Error('Select the published intake treasury and sale journal.');
    return market;
  }
  function publish({opensAt,closesAt,wonderkids},catalogue,config) {
    return write(()=>{
      const market=checkMarket(config);
      const supply=db.prepare('SELECT report FROM intake_supply_reports WHERE opensAt=?').get(opensAt);
      if (!supply || !Number.isSafeInteger(closesAt) || closesAt<=opensAt || !Number.isFinite(new Date(closesAt).getTime()))
        throw Error('Select a published intake and a valid ranking deadline.');
      if (!Array.isArray(wonderkids) || wonderkids.length!==10 || new Set(wonderkids).size!==10)
        throw Error('The pilot draw needs ten distinct wonderkids.');
      const titles=new Map(catalogue.map(p=>[p.mint,p]));
      if (titles.size!==catalogue.length) throw Error('Duplicate title in the operator catalogue.');
      const prospects=[...wonderkids].sort().map(mint=>{
        const p=titles.get(mint);
        if (typeof mint!=='string' || String(new PublicKey(mint))!==mint || !p || p.kind!=='tradeable' || p.wonderkid!==true ||
            typeof p.name!=='string' || !p.name.trim() || p.name.length>100 || !['GK','DF','MF','FW'].includes(p.position))
          throw Error('Expected a catalogued tradeable wonderkid.');
        const official=intakeProfile(db,mint,market,opensAt,closesAt);
        if(official){
          if(p.position!==official.position)throw Error('Intake position differs from the committed profile.');
          return {...official,afterCredit:official.fee-youthDiscount(official.fee)};
        }
        transferTerms({price:p.fee,wages:p.wages});
        if (!Number.isInteger(p.ability) || p.ability<0 || p.ability>1000 ||
            typeof p.scoutingReport!=='string' || !p.scoutingReport.trim() || p.scoutingReport.length>250)
          throw Error('Supply the current ability and public scouting assessment.');
        return {mint,name:p.name,position:p.position,ability:p.ability,scoutingReport:p.scoutingReport,
          fee:p.fee,afterCredit:p.fee-youthDiscount(p.fee),wages:p.wages};
      });
      const clubs=Object.keys(config.managers).sort();
      if (!clubs.length || clubs.some(c=>!/^[a-z][a-z0-9-]{0,63}$/.test(c))) throw Error('Invalid participating club IDs.');
      const funding=config.rehearsal===true?undefined:fundingRule;
      const manifest=JSON.stringify({opensAt,closesAt,prospects,clubs,funding});
      const old=draw.get(opensAt);
      if (old) {
        if (old.manifest!==manifest) throw Error('The published draw is immutable.');
        return JSON.parse(old.pool);
      }
      const now=clock();
      if (now>=opensAt) throw Error('Publish the draw before rankings open.');
      if (db.prepare("SELECT 1 FROM intake_draws WHERE opensAt<? AND json_extract(pool,'$.closesAt')>? LIMIT 1").get(closesAt,opensAt))
        throw Error('Ranking windows cannot overlap.');
      const {rows,throughYear}=JSON.parse(supply.report);
      const remaining=new Map(rows.map(r=>[r.position,{stock:r.fromStock+r.expansionStock,fresh:r.newReplacements+r.newExpansion}]));
      for (const p of prospects) {
        const earmark=db.prepare('SELECT opensAt FROM intake_stock_places WHERE mint=?').get(p.mint);
        if ((earmark && earmark.opensAt!==opensAt) ||
            prospectUnavailable(db,p.mint,market.treasury) ||
            (!earmark && db.prepare('SELECT 1 FROM sporting_players WHERE mint=?').get(p.mint)))
          throw Error('Prospect is unavailable for this intake.');
        const counts=remaining.get(p.position);
        const source=earmark?'stock':'fresh';
        if (counts[source]<1) throw Error('The draw exceeds the published positional supply.');
        counts[source]--;
        db.prepare('INSERT INTO intake_draw_prospects VALUES(?,?)').run(p.mint,opensAt);
      }
      const seed=randomBytes(32).toString('hex');
      const order=drawOrder(seed,'reserve',prospects.map(p=>p.mint));
      const pool={opensAt,closesAt,...(funding && {funding}),genesis:market.genesis,treasury:market.treasury,eliteRule,seed,prospects,
        reserved:order.slice(0,5),regular:order.slice(5),clubOrder:drawOrder(seed,'clubs',clubs)};
      db.prepare('INSERT INTO intake_draws VALUES(?,?,?,NULL)').run(opensAt,manifest,JSON.stringify(pool));
      elite.snapshot(pool,throughYear,now,club=>eligibleWallet(config,club,pool.treasury,now));
      return pool;
    });
  }
  function terms(request,config,market) {
    const row=draw.get(request.opensAt);
    if (!row) throw Error('Unknown intake draw.');
    const pool=JSON.parse(row.pool),{claim,club,choices,revision}=request;
    const wallet=managerWallet(config,club,market.treasury);
    if (!wallet || !pool.clubOrder.includes(club)) throw new IneligibleRanking('Unverified club manager.');
    if (!Number.isSafeInteger(revision) || revision<1 || !Array.isArray(choices) || choices.length>5 ||
        new Set(choices).size!==choices.length || choices.some(m=>!pool.reserved.includes(m))) throw Error('Invalid ranked choices.');
    const message=rankingMessage(pool,request,wallet);
    if (!choices.length) {
      const prior=db.prepare('SELECT * FROM intake_rankings WHERE opensAt=? AND claim=? AND club=?').get(pool.opensAt,claim,club);
      if (!prior || (pool.funding && prior.wallet!==wallet)) throw new IneligibleRanking('There is no submitted ranking to withdraw.');
      return {pool,wallet,message,earnedIntake:prior.earnedIntake,hold:{reference:prior.booking,bb:prior.bb}};
    }
    if (incomingStatus(db,club,clock()).status!=='eligible') throw new IneligibleRanking('The club is ineligible for an incoming signing.');
    if (!independent(config,wallet,market.treasury))
      throw new IneligibleRanking('Independent club control must be verified.');
    const credit=db.prepare(`SELECT MIN(i.opensAt) AS earnedIntake FROM regular_youth_credits c JOIN world_clock w ON w.id=1
      JOIN intake_supply_reports i ON i.opensAt>=w.start_at+c.earnedYear*? AND i.opensAt<=?
      WHERE c.mint=? AND c.club=? AND c.genesis=?`).get(GAME_YEAR_MS,pool.opensAt,claim,club,market.genesis);
    if (credit.earnedIntake===null || db.prepare('SELECT 1 FROM sales.youth_credit_uses WHERE retiredMint=?').get(claim) ||
        db.prepare('SELECT 1 FROM intake_draw_awards WHERE claim=?').get(claim)) throw new IneligibleRanking('Unavailable retirement claim.');
    if (pool.eliteRule && !elite.available(pool.opensAt,claim,club))
      throw new IneligibleRanking('No active elite succession entitlement for this draw.');
    if(pool.funding){
      // Revisions can narrow the list. Keep the whole verified deposit in the
      // signed settlement so surplus returns to the funding wallet's BB account.
      const prior=db.prepare('SELECT bb FROM intake_rankings WHERE opensAt=? AND claim=? AND wallet=?')
        .get(pool.opensAt,claim,wallet);
      const bb=Math.max(prior?.bb??0,...choices.map(m=>pool.prospects.find(p=>p.mint===m).afterCredit));
      const funding=fundingTerms(pool,claim,club,wallet,bb);
      return {pool,wallet,earnedIntake:credit.earnedIntake,message,funding};
    }
    // Historical, non-settling rehearsals use operator-certified bookings.
    const holds=config.successionHolds ?? [];
    const matches=holds.filter(h=>h.opensAt===pool.opensAt && h.claim===claim);
    const hold=matches[0];
    if (matches.length!==1 || hold.club!==club || hold.wallet!==wallet || typeof hold.reference!=='string' || !hold.reference.trim() ||
        holds.filter(h=>h.reference===hold.reference).length!==1 || !Number.isSafeInteger(hold.bb) || hold.bb<0 ||
        choices.some(m=>pool.prospects.find(p=>p.mint===m).afterCredit>hold.bb)) throw new IneligibleRanking('Missing or insufficient dedicated succession hold.');
    if (hold.reference!==hold.reference.trim() || db.prepare(`SELECT 1 FROM intake_rankings r
      JOIN intake_draw_awards a USING(opensAt,claim) WHERE r.booking=? LIMIT 1`).get(hold.reference))
      throw new IneligibleRanking('The booking must be dedicated to one award.');
    return {pool,wallet,hold,earnedIntake:credit.earnedIntake,message};
  }
  function fundingTerms(pool,claim,club,wallet,bb){
    const credit=db.prepare('SELECT bb,sponsor FROM regular_youth_credits WHERE mint=? AND club=? AND genesis=?')
      .get(claim,club,pool.genesis);
    if(!credit || !pilotClubs.some(c=>c.id===club) || pool.funding!==fundingRule)throw Error('This draw cannot fund the selected claim.');
    return {genesis:pool.genesis,treasury:pool.treasury,opensAt:pool.opensAt,seed:pool.seed,
      claim,club,wallet,bbMint:credit.bb,sponsor:credit.sponsor,bb};
  }
  function plan(request,config){
    const {pool,wallet,funding,message}=terms(request,config,checkMarket(config));
    const prior=db.prepare('SELECT revision FROM intake_rankings WHERE opensAt=? AND claim=?').get(request.opensAt,request.claim);
    if(request.revision!==(prior?.revision??0)+1)throw Error('The ranking revision changed.');
    if(!funding || clock()<pool.opensAt || clock()>=pool.closesAt)throw Error('Select an open funded draw and nonempty ranking.');
    verifyRanking(request.signature,message,wallet);
    return funding;
  }
  async function submitFunded(request,config,rpc){
    const row=draw.get(request.opensAt);
    if(!row || !JSON.parse(row.pool).funding || !request.choices?.length)return submit(request,config);
    const old=db.prepare('SELECT * FROM intake_rankings WHERE opensAt=? AND claim=?').get(request.opensAt,request.claim);
    if(old && old.signature===request.signature)return submit(request,config);
    const funding=plan(request,config);
    const proof=await verifiedHold(rpc,funding);
    return submit(request,config,{funding,proof});
  }
  async function refund({opensAt,claim,club,wallet},config,rpc){
    checkMarket(config);
    const row=draw.get(opensAt);
    if(!row?.result)throw Error('Wait until allocation is final before returning funds.');
    const pool=JSON.parse(row.pool);
    const funding=fundingTerms(pool,claim,club,wallet,1);
    const winning=db.prepare(`SELECT r.wallet FROM intake_rankings r JOIN intake_draw_awards a USING(opensAt,claim)
      WHERE r.opensAt=? AND r.claim=?`).get(opensAt,claim);
    if(winning?.wallet===wallet){
      const expired=db.prepare(`SELECT 1 FROM intake_draw_awards a JOIN sales.treasury_youth_places p USING(mint)
        WHERE a.opensAt=? AND a.claim=? AND p.closesAt<=?
        AND NOT EXISTS(SELECT 1 FROM sales.grant_sales s WHERE s.mint=a.mint AND s.revision=0)`)
        .get(opensAt,claim,clock());
      if(!expired)throw Error('The winning fee can only be released in the approved signing.');
    }
    return refundTransaction(rpc,funding);
  }
  function verifyRanking(signature,message,wallet){
    if(typeof signature!=='string' || !/^[A-Za-z0-9+/]{86}==$/.test(signature) ||
        !ed25519.verify(Buffer.from(signature,'base64'),Buffer.from(message),new PublicKey(wallet).toBytes(),{zip215:false}))
      throw Error('The designated manager must sign the exact ranking.');
  }
  function submit(request,config,verified){
    return write(()=>{
      const {claim,club,revision,choices,signature}=request;
      const market=checkMarket(config);
      const old=db.prepare('SELECT * FROM intake_rankings WHERE opensAt=? AND claim=?').get(request.opensAt,claim);
      if (old && old.signature===signature && old.club===club && old.revision===revision && old.choices===JSON.stringify(choices))
        return {revision};
      const checked=terms(request,config,market);
      const {pool,wallet,earnedIntake,message}=checked;
      verifyRanking(signature,message,wallet);
      if(checked.funding && !isDeepStrictEqual(verified?.funding,checked.funding))
        throw Error('A verified joint fee account is required for this ranking.');
      const hold=checked.funding?verified.proof:checked.hold;
      const now=clock();
      if (now<pool.opensAt || now>=pool.closesAt || revision!==(old?.revision ?? 0)+1) throw Error('The ranking window or revision changed.');
      if (choices.length && db.prepare(`SELECT 1 FROM intake_rankings r JOIN intake_draws d USING(opensAt)
        WHERE r.opensAt<>? AND d.result IS NULL AND r.choices<>'[]' AND (r.claim=? OR r.booking=?)`).get(pool.opensAt,claim,hold.reference))
        throw Error('The claim or booking already has an open ranking.');
      db.prepare(`INSERT INTO intake_rankings VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(opensAt,claim) DO UPDATE SET
        wallet=excluded.wallet,revision=excluded.revision,choices=excluded.choices,booking=excluded.booking,bb=excluded.bb,signature=excluded.signature`)
        .run(pool.opensAt,claim,club,wallet,earnedIntake,revision,JSON.stringify(choices),hold.reference,hold.bb,signature);
      return {revision};
    });
  }
  function allocate(opensAt,config) {
    return write(()=>{
      const market=checkMarket(config);
      const row=draw.get(opensAt);
      if (!row) throw Error('Unknown intake draw.');
      if (row.result) return JSON.parse(row.result);
      const pool=JSON.parse(row.pool);
      const now=clock();
      if (now<pool.closesAt) throw Error('Wait for the published ranking deadline.');
      if (pool.eliteRule && db.prepare("SELECT 1 FROM intake_draws WHERE opensAt<? AND result IS NULL AND json_extract(pool,'$.eliteRule') IS NOT NULL").get(opensAt))
        throw Error('Allocate earlier elite intakes first so claim priority is current.');
      const active=[],withdrawn=[];
      for (const r of db.prepare('SELECT * FROM intake_rankings WHERE opensAt=? ORDER BY claim').all(opensAt)) {
        const request={...r,choices:JSON.parse(r.choices)};
        try {
          const checked=terms(request,config,market);
          if(checked.funding){
            if(checked.wallet!==r.wallet)throw new IneligibleRanking('Funding manager changed.');
            verifyRanking(r.signature,checked.message,r.wallet);
            // Only submitFunded can write these verified, locked accounts.
            checked.hold={reference:r.booking,bb:checked.funding.bb};
          }
          if (checked.wallet===r.wallet && checked.earnedIntake===r.earnedIntake && checked.hold.reference===r.booking &&
              checked.hold.bb===r.bb && request.choices.length) {
            active.push(request);
            continue;
          }
        } catch (error) {if (!(error instanceof IneligibleRanking)) throw error;}
        withdrawn.push(r.claim);
      }
      const unavailable=pool.prospects.filter(p=>prospectUnavailable(db,p.mint,pool.treasury)).map(p=>p.mint);
      const available=m=>!unavailable.includes(m);
      const result={...rankPasses({...pool,reserved:pool.reserved.filter(available),regular:pool.regular.filter(available)},active),withdrawn,unavailable,allocatedAt:now};
      for (const p of result.picks) db.prepare('INSERT INTO intake_draw_awards VALUES(?,?,?)').run(p.claim,p.mint,opensAt);
      if (pool.eliteRule) elite.close(pool,club=>eligibleWallet(config,club,pool.treasury,now),pool.reserved.some(available));
      db.prepare('UPDATE intake_draws SET result=? WHERE opensAt=?').run(JSON.stringify(result),opensAt);
      return result;
    });
  }
  function publicView(opensAt,wallet) {
    const row=draw.get(opensAt);
    if (!row) return null;
    const pool=JSON.parse(row.pool),result=JSON.parse(row.result);
    const mine=[];
    if(wallet && pool.funding===fundingRule){
      const records=db.prepare('SELECT * FROM intake_rankings WHERE opensAt=? AND wallet=? ORDER BY rowid').all(opensAt,wallet);
      for(const r of records){
        const pick=result?.picks.find(p=>p.claim===r.claim);
        const registered=pick && db.prepare(`SELECT 1 FROM sporting_sales s JOIN sporting_players p USING(player)
          WHERE p.mint=? AND s.status='finalized' AND s.buyer=? AND json_extract(terms,'$.buyer')=?
          AND json_extract(terms,'$.listing.grant.intakeHold.reference')=?`).get(pick.mint,r.club,wallet,r.booking);
        const status=registered?'registered':pick?'awarded':result?'refund eligible':
          r.choices==='[]'?'withdrawn':'ranked';
        mine.push({club:r.club,revision:r.revision,bb:r.bb,status,...(pick && {mint:pick.mint})});
      }
    }
    return {...pool,...(mine.length && {mine}),result:result && {picks:result.picks.map(({pass,club,mint})=>({pass,club,mint})),regular:result.regular}};
  }
  function entitlements(opensAt,config) {
    checkMarket(config);
    if (!draw.get(opensAt)) throw Error('Unknown intake draw.');
    return elite.offers(opensAt);
  }
  return {publish,review:(request,config)=>terms(request,config,checkMarket(config)).message,
    submit:(request,config)=>submit(request,config),submitFunded,refund,
    fund:(request,config,rpc)=>fundingTransaction(rpc,plan(request,config)),allocate,publicView,entitlements};
}
