import {contract,activate,held} from './role-register.js';
import {paid} from './paid-records.js';

// Called under the sporting database's IMMEDIATE transaction after finality.
// No forecasts, wallet replies or locally simulated transactions issue rights.
export function recordPaid(db,job,s,receipt,now,refresh){
  const {mint,action}=job,{signature,slot,at}=receipt;
  const {market,params,evidence}=JSON.parse(job.plan);
  const c=contract(db,mint),old=paid(db,mint);
  if(s.rev!==(old?.s.rev??0)+1 || s.mint!==mint || s.bb!==market.bb || s.league!==market.league ||
     s.recovery!==market.recovery || s.payroll!==market.payroll || (old && old.slot>slot))
    throw Error('Reconcile program revision and custody.');
  const snapshot=JSON.stringify(s),request=JSON.parse(job.request);
  const seed=action==='quote'||action==='claim'&&old.s.mode==='waiting'?request.seed:old?.seed??'';
  db.prepare('INSERT INTO paid_history VALUES(?,?,?,?,?,?,?,?)')
    .run(mint,s.rev,signature,at,now,action,snapshot,JSON.stringify(evidence));
  db.prepare(`INSERT INTO paid_titles VALUES(?,?,?,?,?,?,?) ON CONFLICT(mint) DO UPDATE SET
   snapshot=excluded.snapshot,slot=excluded.slot,lastSignature=excluded.lastSignature,seed=excluded.seed`)
    .run(mint,market.program,c.player,snapshot,slot,signature,seed);
  if(action==='quote'){
    const notice={...evidence.notice,at:request.issued,price:s.price};
    db.prepare('UPDATE role_contracts SET expires=?,notice=? WHERE mint=?').run(s.end*1000,JSON.stringify(notice),mint);
    db.prepare("DELETE FROM role_holds WHERE mint=? AND (action='purchase' OR (action='renew' AND ?=0))").run(mint,s.held);
    db.prepare('DELETE FROM role_invitations WHERE reference=?').run(c.reference);
  }
  if(action==='settle' && s.mode==='open'){
    const state=params.refused?'refused':'expired';
    const decision={...evidence.history,at,state};
    db.prepare('UPDATE role_contracts SET state=?,round=?,decision=? WHERE mint=?')
      .run(state,s.start*1000,JSON.stringify(decision),mint);
    db.prepare('UPDATE role_spells SET ended=?,history=? WHERE reference=? AND ended IS NULL')
      .run(c.expires,JSON.stringify(evidence.history),c.reference);
    db.prepare('DELETE FROM role_holds WHERE mint=?').run(mint);
    db.prepare('UPDATE loan_agreements SET superseded=1 WHERE mint=? AND confirmedAt IS NULL').run(mint);
  }
  if(action==='withdraw')db.prepare("DELETE FROM role_holds WHERE mint=? AND club=? AND action='claim'").run(mint,request.club);
  if(action==='claim' && old.s.mode==='waiting'){
    // A parked role may quote an older wage or a different window. Only
    // the actual funding manager's signed claim opened the new round.
    db.prepare("DELETE FROM role_holds WHERE mint=? AND action='claim' AND club<>?").run(mint,request.club);
  }
  if(action==='draw' && s.mode==='waiting'){
    db.prepare('DELETE FROM role_holds WHERE mint=?').run(mint);
    db.prepare('UPDATE role_contracts SET round=? WHERE mint=?').run(at,mint);
  }
  if(['settle','draw','sale'].includes(action) && s.mode==='active'){
    const kind={settle:'renew',draw:'claim',sale:'purchase'}[action];
    const destination=db.prepare('SELECT club FROM role_groups WHERE wallet=?').get(s.manager)?.club;
    const approval=destination && held(db,mint,destination,kind);
    if(!approval || approval.id!==evidence.approval)throw Error('Reconcile the signed destination role.');
    const terms={buyer:s.manager,listing:{...(action!=='draw' && {seller:old.s.manager}),grant:{claim:s.grant}},paid:action};
    db.prepare(`INSERT INTO sporting_sales(reference,player,seller,buyer,terms,status,slot,position,effectiveAt,observedAt)
      VALUES(?,?,?,?,?,'finalized',?,?,?,?)`).run(signature,c.player,action==='draw'?'treasury':c.club,destination,
        JSON.stringify(terms),slot,s.rev,at,now);
    const updated=db.prepare('UPDATE resale.purchase_grants SET owner=?,claim=?,revision=revision+1 WHERE mint=? AND owner=? AND claim=?')
      .run(s.manager,s.grant,mint,old.s.manager,old.s.grant);
    if(updated.changes!==1)throw Error('Reconcile the previous grant owner.');
    if(evidence.history)db.prepare('UPDATE role_spells SET ended=?,history=? WHERE reference=? AND ended IS NULL')
      .run(at,JSON.stringify(evidence.history),c.reference);
    activate(db,c,approval,signature,at);
    db.prepare('UPDATE role_contracts SET expires=?,decision=NULL,draw=NULL,round=NULL WHERE mint=?').run(s.end*1000,mint);
  }
  db.prepare("UPDATE paid_jobs SET state='done',receipt=? WHERE id=?").run(JSON.stringify(receipt),job.id);
  refresh(now);
  return receipt;
}
