import {requireClub as check} from './club-names.js';
import {legalXI} from './squad-cover.js';
import {isDeepStrictEqual as same} from 'node:util';

// Called by the office inside its immediate transaction. The permanent
// catalogue and funded opening order remain intact after a sale.
export function playerMoves(db,{read,save,game,readRoster,clock}){
  db.exec(`CREATE TABLE IF NOT EXISTS transfer_locks(club TEXT PRIMARY KEY,listing TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS club_registrations(
    signature TEXT PRIMARY KEY,listing TEXT UNIQUE NOT NULL,mint TEXT NOT NULL,
    number INTEGER NOT NULL,seller TEXT NOT NULL,buyer TEXT NOT NULL,
    effective INTEGER NOT NULL,registered INTEGER NOT NULL,doc TEXT NOT NULL,UNIQUE(mint,number)) STRICT;
    CREATE INDEX IF NOT EXISTS club_purchases ON club_registrations(buyer,registered);
    CREATE INDEX IF NOT EXISTS club_departures ON club_registrations(seller,registered);
    CREATE TRIGGER IF NOT EXISTS registration_no_update BEFORE UPDATE ON club_registrations
      BEGIN SELECT RAISE(ABORT,'immutable club registration'); END;
    CREATE TRIGGER IF NOT EXISTS registration_no_delete BEFORE DELETE ON club_registrations
      BEGIN SELECT RAISE(ABORT,'immutable club registration'); END;`);
  const latest=mint=>db.prepare('SELECT * FROM club_registrations WHERE mint=? ORDER BY number DESC LIMIT 1').get(mint);
  const locked=id=>db.prepare('SELECT listing FROM transfer_locks WHERE club=?').get(id)?.listing;
  const requireClear=id=>check(!locked(id),'Wait for the pending transfer to be reconciled.');
  function acquired(id,p,group){
    if(!p.arrival)return false;
    const row=latest(p.mint);
    if(row?.buyer!==id || row.signature!==p.arrival || p.fee!==0)return false;
    const info=JSON.parse(row.doc);
    return info.group===group && info.player.id===p.id && info.player.name===p.name &&
      info.player.wage===p.wage && info.player.position===p.position;
  }
  function basis(id,p){
    const row=latest(p.mint);
    check(row?.buyer===id && row.signature===p.arrival);
    return JSON.parse(row.doc).basis;
  }
  function ready(deal){
    const {terms}=deal,seller=read(deal.seller.id),buyer=read(deal.buyer.id);
    check(seller?.active && buyer?.active && seller.id!==buyer.id);
    const player=seller.roster.find(p=>p.id===terms.player && p.mint===terms.mint);
    check(player && player.kind!=='club-bound' && !seller.retiring?.includes(player.id) &&
      !readRoster(seller,clock()).absence[player.id],'Check the player’s availability before settlement.');
    const remaining=seller.roster.filter(p=>p.id!==player.id && !seller.retiring?.includes(p.id));
    check(legalXI(remaining),'The selling club must retain a legal eleven.');
    check(buyer.roster.length<30 && (buyer.bought || buyer.roster.filter(p=>p.arrival).length<12) &&
      !buyer.roster.some(p=>p.id===player.id || p.mint===player.mint),
      'Keep space in the receiving squad for this player and any starter order.');
    const prev=latest(player.mint);
    check(prev?prev.buyer===seller.id && player.arrival===prev.signature:!player.arrival,
      'Reconcile the last registered owner.');
    return {seller,buyer,player,sales:prev?.number??0};
  }
  function preserve(t,effective){
    const fixture=game(t.game);
    if(fixture && !fixture.result && !fixture.league?.neutral && effective>=fixture.deadline &&
        t.lockedSheet?.fixture!==t.game)
      t.lockedSheet={fixture:t.game,roster:t.roster,absence:{...t.absence}};
  }
  function register(job,receipt,now){
    const {deal,plan}=job,{signature}=receipt;
    const {seller,buyer,player,sales}=ready(deal);
    const effective=receipt.effective*1000;
    check(Number.isSafeInteger(effective) && sales===plan.sales && receipt.agreement===plan.agreement &&
      receipt.mint===player.mint && receipt.seller===seller.id && receipt.buyer===buyer.id &&
      receipt.price===plan.price && receipt.grant===player.fee && receipt.effective>=plan.quoted &&
      receipt.effective<plan.expiry && receipt.effective<plan.end && receipt.effective*1000<Number(deal.terms.until) &&
      locked(seller.id)===deal.listing && locked(buyer.id)===deal.listing);
    if(sales)check(same(basis(seller.id,player),deal.basis));
    preserve(seller,effective);preserve(buyer,effective);
    seller.roster=seller.roster.filter(p=>p.id!==player.id);
    delete seller.absence[player.id];
    if(seller.rolePlan?.xi.includes(player.id) || seller.rolePlan?.promises.some(p=>p.id===player.id)){
      delete seller.rolePlan;seller.revisitPlan=true;
    }
    // The receiving club gets the original identity and skills. Live ability
    // and training history continue to resolve by mint, never by display name.
    const incoming={...player,fee:0,arrival:signature,joinedAt:effective};
    buyer.roster=[...buyer.roster,incoming];
    const doc={player:incoming,group:deal.buyer.group,basis:deal.basis,receipt};
    db.prepare('INSERT INTO club_registrations VALUES(?,?,?,?,?,?,?,?,?)').run(signature,deal.listing,
      player.mint,sales+1,seller.id,buyer.id,effective,now,JSON.stringify(doc));
    save(seller);save(buyer);
  }
  return {acquired,basis,ready,register,requireClear,locked};
}
