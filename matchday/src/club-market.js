import bs58 from 'bs58';
import {ed25519} from '@noble/curves/ed25519';
import {clubMessage} from '../public/club-message.js';
import {randomUUID} from 'node:crypto';
import {marketTerms,termFields} from '../public/market-terms.js';
import {requireClub as check} from './club-names.js';
import {transferTerms,grantSettlement} from './player-transfer.js';

const day=86400000;
const personal=c=>[c.owner,c.manager,c.coach,c.guardian].filter(Boolean);

// All reads and changes run inside the office's immediate transaction. Nothing
// here is a delegation, payment, sporting registration or settlement receipt.
export function clubMarket(db,club,starters,admission){
  db.exec(`CREATE TABLE IF NOT EXISTS market_revisions(club TEXT PRIMARY KEY,version INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS market_offers(
      listing TEXT PRIMARY KEY,seller TEXT NOT NULL,player TEXT NOT NULL,mint TEXT UNIQUE NOT NULL,
      terms TEXT NOT NULL,controller TEXT NOT NULL,expires INTEGER NOT NULL,selected TEXT) STRICT;
    CREATE TABLE IF NOT EXISTS market_interests(
      interest TEXT PRIMARY KEY,listing TEXT NOT NULL,buyer TEXT NOT NULL,controller TEXT NOT NULL,
      UNIQUE(listing,buyer)) STRICT;
    CREATE INDEX IF NOT EXISTS offer_club ON market_offers(seller);
    CREATE INDEX IF NOT EXISTS interest_club ON market_interests(buyer);
    CREATE TABLE IF NOT EXISTS market_shortlist(club TEXT,player TEXT,PRIMARY KEY(club,player)) STRICT;
    CREATE TABLE IF NOT EXISTS market_searches(
      buyer TEXT NOT NULL,listing TEXT NOT NULL,role TEXT NOT NULL,name TEXT NOT NULL,at INTEGER NOT NULL,
      PRIMARY KEY(buyer,listing)) STRICT;
    CREATE TABLE IF NOT EXISTS market_choices(listing TEXT PRIMARY KEY,interest TEXT NOT NULL,selection TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS market_approvals(
      ref TEXT PRIMARY KEY,club TEXT NOT NULL,at INTEGER NOT NULL,proof TEXT NOT NULL) STRICT;`);
  const run=(q,...args)=>db.prepare(q).run(...args);
  const all=(q,...args)=>db.prepare(q).all(...args);
  const version=id=>String(db.prepare('SELECT version FROM market_revisions WHERE club=?').get(id)?.version??0);
  const advance=id=>run('INSERT INTO market_revisions VALUES(?,1) ON CONFLICT(club) DO UPDATE SET version=version+1',id);
  function remove(listing){
    run('DELETE FROM market_interests WHERE listing=?',listing);
    run('DELETE FROM market_offers WHERE listing=?',listing);
  }
  function drop(interest){
    run('UPDATE market_offers SET selected=NULL WHERE selected=?',interest);
    run('DELETE FROM market_interests WHERE interest=?',interest);
  }
  function freeze(id){
    run('DELETE FROM market_searches WHERE buyer=?',id);
    for(const {listing} of all('SELECT listing FROM market_offers WHERE seller=?',id))remove(listing);
    for(const {interest} of all('SELECT interest FROM market_interests WHERE buyer=?',id))drop(interest);
    advance(id);
  }
  function desk(current,now,retry){
    const clubs=new Map();
    function side(id){
      if(clubs.has(id))return clubs.get(id);
      const c=club(id);
      if(!c || c.pending)return {};
      const squad=starters.view(id);
      const group=squad.active && admission.recruitment(id)?.group;
      const blocked=squad.incoming!=='eligible' || c.arrears?'Resolve wage arrears or payroll checks first.':
        !group?'Verified founder admission is required for purchase interest.':null;
      const side={c,squad,group,blocked,players:starters.marketPlayers(id,group,squad)};
      clubs.set(id,side);
      return side;
    }
    function independent(s,b){
      return !!(b.group && !b.blocked && s.group!==b.group &&
        !personal(s.c).some(w=>personal(b.c).includes(w)));
    }
    const me=side(current.id);
    check(me.squad?.active,'Activate your squad first.');
    const eligible=me.players.map(p=>p.id);
    const listings=[];
    for(const row of all('SELECT * FROM market_offers ORDER BY rowid DESC')){
      const {listing,expires,player,seller}=row;
      if(listing!==retry && db.prepare('SELECT 1 FROM transfer_locks WHERE listing=?').get(listing))continue;
      if(expires<=now){remove(listing);continue;}
      const s=side(seller),p=s.players?.find(x=>x.id===player);
      const terms=JSON.parse(row.terms);
      if(!p || s.group!==row.controller || p.mint!==row.mint ||
         row.terms!==JSON.stringify(marketTerms(p,s.c,terms.price,expires))){
        remove(listing);continue;
      }
      const mine=seller===current.id,interests=[];
      let selected=row.selected;
      for(const bid of all('SELECT * FROM market_interests WHERE listing=?',listing)){
        const b=side(bid.buyer);
        if(!independent(s,b) || b.group!==bid.controller){
          drop(bid.interest);
          if(bid.interest===selected)selected=null;
          continue;
        }
        if(mine || bid.buyer===current.id)interests.push({interest:bid.interest,buyer:b.c.id,
          buyerHandle:b.c.handle,name:b.c.name,chosen:bid.interest===selected});
      }
      if(!mine && selected && !interests.length)continue;
      const price=Number(terms.price);
      listings.push({listing,terms,club:s.c.name,position:p.position,age:p.age,ability:p.ability,
        ...transferTerms({price,wages:p.wage}),...(mine && {estimate:grantSettlement(price,p.fee,'independent')}),
        interests,selected:!!selected,canRespond:!mine && !selected && !interests.length && independent(s,me)});
    }
    const pool=me.squad.draw?.published || me.squad.draw?.bought?[]:me.squad.pool;
    const tracked=all('SELECT player FROM market_shortlist WHERE club=? ORDER BY rowid DESC',current.id).map(r=>r.player);
    const data={club:current.id,rev:current.rev,squad:me.squad.version,now,version:version(current.id),
      eligible,listings,tracked,options:pool.map(p=>p.id),blocked:me.blocked};
    return {data,me,pool};
  }
  function act(current,action,p,now,proof){
    check(p.version===version(current.id),'The market changed. Refresh before signing.');
    if(action==='marketList' || action==='marketSelect' || action==='marketInterest')
      check(!db.prepare('SELECT 1 FROM transfer_locks WHERE club=?').get(current.id),'Reconcile the pending transfer.');
    const {data,me,pool}=desk(current,now);
    const ref=randomUUID();
    const offer=data.listings.find(o=>o.listing===p.listing);
    const mine=offer?.terms.seller===current.id;
    if(action==='marketFollow'){
      check(pool.some(x=>x.id===p.player && x.name===p.name) && !data.tracked.includes(p.player) &&
        data.tracked.length<32,'Choose an available recruitment option.');
      run('INSERT INTO market_shortlist VALUES(?,?)',current.id,p.player);
    }else if(action==='marketForget'){
      check(run('DELETE FROM market_shortlist WHERE club=? AND player=?',current.id,p.player).changes);
    }else if(action==='marketList'){
      const player=me.squad.players.find(x=>x.id===p.player);
      check(data.eligible.includes(p.player) && !data.listings.some(o=>o.terms.mint===player.mint),
        'Check title delivery, availability and existing listings.');
      const price=Number(p.price),until=Number(p.until);
      check(Number.isSafeInteger(price+player.wage) && Number.isSafeInteger(price) && price>0 &&
        Number.isSafeInteger(until) && until>now && until<=now+day,'Check the whole-BB price and 24-hour deadline.');
      const terms=marketTerms(player,current,price,until);
      check(termFields.every(k=>p[k]===terms[k]),'Listing terms changed.');
      run('INSERT INTO market_offers VALUES(?,?,?,?,?,?,?,NULL)',ref,current.id,player.id,
        starters.marketTitle(current.id,player.id),JSON.stringify(terms),me.group,until);
    }else{
      check(offer,'The listing has closed or changed.');
      if(action==='marketCancel'){
        check(mine);remove(offer.listing);
      }else if(action==='marketWithdraw'){
        check(!mine && offer.interests.some(b=>b.interest===p.interest && b.buyer===current.id));
        run('DELETE FROM market_searches WHERE buyer=? AND listing=?',current.id,offer.listing);
        drop(p.interest);
      }else{
        check(!offer.selected && termFields.every(k=>p[k]===offer.terms[k]),'Review current transfer terms.');
        if(action==='marketInterest'){
          check(offer.canRespond,'Check independent control and incoming eligibility.');
          run('INSERT INTO market_interests VALUES(?,?,?,?)',ref,offer.listing,current.id,me.group);
          // An aid for the buying club only. Remember the public name and
          // position from the verified offer, never a seller's shortlist or
          // another bid. Bounded independently of the negotiation journal.
          run('INSERT OR REPLACE INTO market_searches VALUES(?,?,?,?,?)',
            current.id,offer.listing,offer.position,offer.terms.name,now);
          run(`DELETE FROM market_searches WHERE buyer=? AND (at<=? OR rowid NOT IN
            (SELECT rowid FROM market_searches WHERE buyer=? ORDER BY rowid DESC LIMIT 8))`,
            current.id,now-7*day,current.id);
        }else{
          check(action==='marketSelect' && mine && offer.interests.some(b=>b.interest===p.interest &&
            b.buyer===p.buyer && b.buyerHandle===p.buyerHandle));
          run('INSERT OR REPLACE INTO market_choices VALUES(?,?,?)',offer.listing,p.interest,ref);
          run('UPDATE market_offers SET selected=? WHERE listing=?',p.interest,offer.listing);
          run('DELETE FROM market_interests WHERE listing=? AND interest<>?',offer.listing,p.interest);
        }
      }
    }
    advance(current.id);
    run('INSERT INTO market_approvals VALUES(?,?,?,?)',ref,current.id,now,JSON.stringify(proof));
  }
  function activity(c,now){
    const open=db.prepare('SELECT 1 FROM market_offers WHERE seller=? UNION ALL SELECT 1 FROM market_interests WHERE buyer=? LIMIT 1');
    if(!open.get(c.id,c.id))return;
    const {listings}=desk(c,now).data;
    return {
      sales:listings.filter(o=>o.terms.seller===c.id).map(o=>({player:o.terms.player,
        responses:o.interests.length,selected:o.selected,until:Number(o.terms.until)})),
      requests:listings.filter(o=>o.terms.seller!==c.id && o.interests.length).map(o=>({
        listing:o.listing,name:o.terms.name,selected:o.selected,until:Number(o.terms.until)}))
    };
  }
  // Revalidate a selected negotiation for the private settlement worker. Legacy
  // choices without a linked selection proof require new approvals.
  function deal(listing,now,retry=false){
    const row=db.prepare(`SELECT o.seller,i.buyer,i.interest,c.selection FROM market_offers o
      JOIN market_interests i ON i.listing=o.listing AND o.selected=i.interest
      JOIN market_choices c ON c.listing=o.listing AND c.interest=i.interest WHERE o.listing=?`).get(listing);
    check(row,'Select an independent buyer before settlement.');
    const seller=club(row.seller),buyer=club(row.buyer);
    const offer=desk(seller,now,retry?listing:undefined).data.listings.find(o=>o.listing===listing);
    check(offer?.selected && offer.interests.some(i=>i.interest===row.interest && i.chosen && i.buyer===buyer.id));
    const terms=offer.terms;
    function proof(ref,c,action,extra){
      const saved=db.prepare('SELECT * FROM market_approvals WHERE ref=? AND club=?').get(ref,c.id);
      check(saved && saved.at<=now);
      const {order,signature}=JSON.parse(saved.proof);
      check(order.action===action && order.wallet===c.owner && order.id===c.id &&
        order.expires>saved.at && Object.entries({...terms,...extra}).every(([k,v])=>order.params[k]===v) &&
        ed25519.verify(Buffer.from(signature,'base64'),Buffer.from(clubMessage(order)),bs58.decode(c.owner),{zip215:false}),
        'Review the signed negotiation again.');
    }
    proof(listing,seller,'marketList',{});
    proof(row.interest,buyer,'marketInterest',{listing});
    proof(row.selection,seller,'marketSelect',{listing,interest:row.interest,buyer:buyer.id,buyerHandle:buyer.handle});
    const side=c=>({id:c.id,owner:c.owner,handle:c.handle,group:admission.recruitment(c.id).group});
    const deal={listing,interest:row.interest,selection:row.selection,seller:side(seller),buyer:side(buyer),terms,
      basis:starters.transferBasis(seller.id,terms.player)};
    return {...deal,sales:starters.moves.ready(deal).sales};
  }
  function register(job,receipt,now){
    starters.moves.register(job,receipt,now);
    const {listing,seller,buyer,terms}=job.deal;
    run('DELETE FROM market_searches WHERE buyer=? AND listing=?',buyer.id,listing);
    remove(listing);
    for(const side of [seller,buyer]){
      advance(side.id);
      const c=club(side.id),other=club(side===seller?buyer.id:seller.id);
      const text=side===seller?' sold to ':' signed from ';
      for(const w of [c.owner,c.manager].filter(Boolean))
        run('INSERT INTO office_notices VALUES(?,?,?)',w,now,terms.name+text+'@'+other.handle+' for '+terms.price+' test BB.');
    }
  }
  function view(c,now){
    const {data}=desk(c,now);
    // Only after desk has reconciled expiry and eligibility. A transfer
    // lock may temporarily hide a listing while the interest remains live.
    const closed=all(`SELECT s.listing,s.name,s.role AS position FROM market_searches s
      WHERE s.buyer=? AND s.at>? AND s.at<=?
      AND NOT EXISTS(SELECT 1 FROM market_interests i WHERE i.buyer=s.buyer AND i.listing=s.listing)
      AND NOT EXISTS(SELECT 1 FROM transfer_locks l WHERE l.club=s.buyer AND l.listing=s.listing)
      ORDER BY s.rowid DESC LIMIT 8`,c.id,now-7*day,now);
    if(closed.length)data.closed=closed.map(({listing,name,position})=>({listing,name,position}));
    return data;
  }
  return {act,freeze,activity,deal,register,view};
}
