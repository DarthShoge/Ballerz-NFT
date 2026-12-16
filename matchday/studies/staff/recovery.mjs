// Disposable #115 / #246 experiment. Names stand for already authenticated
// test principals. The caller supplies an empty study database, never a game DB.
import {isDeepStrictEqual} from 'node:util';
import {jobs,quote,rehearsal} from './rehearsal.mjs';

const club='vale',week=7;
const actors=new Map([
  ['owner-device-one','owner'],['owner-device-two','owner'],
  ['successor','successor'],['manager','manager'],['coach','coach'],
  ['clock','clock'],['registry','registry']
]);
const endings=new Map([
  ['cancel',['owner','Cancelled']],['revoke',['manager','Appointment revoked']],
  ['handover',['registry','Owner changed']],['expire',['clock','Expired']]
]);
function check(ok,reason){
  if(!ok)throw Error(reason);
}
const exact=(a,b)=>check(isDeepStrictEqual(a,b),'Different approved terms or unexpected fields.');

// Only study fixtures are valid. Never resolve an actor from request fields.
export function sampleQuote(){
  return {revision:1,club,week,appointment:'development-coach-1',payer:'club-income',fee:quote,
    items:jobs.map(({id,fee})=>({id,fee})),renew:false};
}

export function seedRecoveryStudy(db){
  db.exec(`
    CREATE TABLE study_club(
      club TEXT PRIMARY KEY, owner TEXT NOT NULL, income INTEGER NOT NULL CHECK(income>=0),
      wages INTEGER NOT NULL, restricted INTEGER NOT NULL, arrears INTEGER NOT NULL, budget INTEGER NOT NULL, ended TEXT
    ) STRICT;
    INSERT INTO study_club VALUES ('vale','owner',2400,1500,9000,0,700,NULL);
    CREATE TABLE study_orders(
      club TEXT NOT NULL,week INTEGER NOT NULL,terms TEXT NOT NULL,opening TEXT NOT NULL,
      PRIMARY KEY(club,week)
    ) STRICT;
    CREATE TABLE study_events(
      seq INTEGER PRIMARY KEY,club TEXT NOT NULL,week INTEGER NOT NULL,
      reference TEXT NOT NULL,kind TEXT NOT NULL,job TEXT,outcome TEXT,
      UNIQUE(club,week,reference),FOREIGN KEY(club,week) REFERENCES study_orders(club,week)
    ) STRICT;
  `);
}

// One week, one appointment and one payer in this experiment. Reconstruct
// decisions from committed evidence. Replay never writes financial mutations.
export function recoveryStudy(db){
  db.exec('PRAGMA busy_timeout=5000');
  const readClub=db.prepare('SELECT * FROM study_club WHERE club=?');
  const readOrder=db.prepare('SELECT * FROM study_orders WHERE club=? AND week=?');
  const history=db.prepare('SELECT * FROM study_events WHERE club=? AND week=? ORDER BY seq');
  const append=db.prepare('INSERT INTO study_events(club,week,reference,kind,job,outcome) VALUES (?,?,?,?,?,?)');
  const create=db.prepare('INSERT INTO study_orders VALUES(?,?,?,?)');
  const adjust=db.prepare('UPDATE study_club SET income=income+? WHERE club=?');
  const close=db.prepare('UPDATE study_club SET ended=coalesce(ended,?) WHERE club=?');
  const transfer=db.prepare("UPDATE study_club SET owner='successor' WHERE club=?");
  function write(fn){
    db.exec('BEGIN IMMEDIATE');
    try{
      const result=fn();
      db.exec('COMMIT');
      return result;
    }catch(err){db.exec('ROLLBACK');throw err}
  }
  function replay(row){
    const terms=JSON.parse(row.terms);
    exact(terms,sampleQuote());
    const opening=JSON.parse(row.opening);
    const order=rehearsal(opening);
    order.approve('owner',terms.fee);
    const events=history.all(club,week);
    for(const e of events){
      if(e.kind==='attempt')order.deliver(e.job,e.outcome,e.reference);
      else order.stop(endings.get(e.kind)?.[1]);
    }
    // No other income or expenditure occurs in this fixture. Stop on a
    // mismatch instead of guessing whether a lost receipt moved money.
    const {held,charged}=order.snapshot();
    check(readClub.get(club).income+held+charged===opening.income,'Reconcile the example balance.');
    return {order,events};
  }
  function receipt(order){
    const {state,held,charged,returned,attempts,delivered}=order.snapshot();
    const {income}=readClub.get(club);
    check(held+charged+returned===quote,'Reservation mismatch.');
    return {state,income,held,charged,returned,attempts,delivered};
  }
  function act(device,request){
    const actor=actors.get(device);
    check(actor,'Unknown sample principal.');
    return write(()=>{
      const current=readClub.get(club);
      const row=readOrder.get(club,week);
      if(request?.kind==='approve'){
        check(actor===current.owner,'Owner required.');
        exact(request,{kind:'approve',terms:sampleQuote()});
        check(!current.ended,'Week closed. No new reservation.');
        if(row){
          const {order}=replay(row);
          check(order.snapshot().state==='Active','Week closed. No new reservation.');
          return receipt(order);
        }
        const {income,wages,restricted:grant,arrears,budget}=current;
        const opening={income,wages,grant,arrears,budget};
        const order=rehearsal(opening);
        order.approve('owner',quote);
        create.run(club,week,JSON.stringify(sampleQuote()),JSON.stringify(opening));
        adjust.run(-quote,club);
        return receipt(order);
      }
      if(request?.kind==='lookup'){
        check(actor===current.owner,'Owner required.');
        exact(request,{kind:'lookup'});
        check(row,'No reservation.');
        return receipt(replay(row).order);
      }
      if(request?.kind==='attempt'){
        check(actor==='coach','Coach required.');
        check(row,'No reservation.');
        check(!current.ended,'Order no longer authorised.');
        const {job,outcome,reference}=request;
        exact(request,{kind:'attempt',job,outcome,reference});
        check(typeof reference==='string' && /^run-[0-9]{1,6}$/.test(reference),'Invalid attempt identity.');
        const {order,events}=replay(row);
        const before=order.snapshot();
        check(['Active','Completed'].includes(before.state),'Order no longer authorised.');
        const found=events.find(e=>e.reference===reference);
        if(found) check(found.job===job && found.outcome===outcome,'Conflicting receipt.');
        const after=order.deliver(job,outcome,reference);
        // Only an identical committed attempt may be replayed. Reject a new
        // identity for an already delivered item without using another slot.
        check(found || after.attempts===before.attempts+1,'Use the original receipt.');
        if(!found)append.run(club,week,reference,'attempt',job,outcome);
        return {state:after.state,attempts:after.attempts,delivered:after.delivered};
      }
      const end=endings.get(request?.kind);
      check(end && actor===(end[0]==='owner'?current.owner:end[0]),'No authority for this action.');
      exact(request,{kind:request.kind});
      close.run(request.kind,club);
      if(request.kind==='handover')transfer.run(club);
      if(!row)return {state:'Closed before reservation'};
      const {order}=replay(row);
      if(order.snapshot().state==='Active'){
        const result=order.stop(end[1]);
        append.run(club,week,'close',request.kind,null,null);
        adjust.run(result.returned,club);
      }
      return {state:order.snapshot().state};
    });
  }
  return {act};
}
