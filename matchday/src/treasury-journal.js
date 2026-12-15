import {includeSales,clubPayments,auditSales} from './club-sale-ledger.js';
import {credit} from './founder-runway.js';
import {Transaction,PublicKey} from '@solana/web3.js';
import {TOKEN_PROGRAM_ID} from '@solana/spl-token';
import {isDeepStrictEqual} from 'node:util';
import {founderState,obligation,poolState,treasury} from './treasury.js';

function ensure(ok){if(!ok)throw Error('Treasury reconciliation failed. Pause settlement.');}
function money(n){ensure(Number.isSafeInteger(n) && n>=0);return n;}
const address=k=>String(new PublicKey(k));
const unrestricted=p=>['appearance','prize'].includes(p.purpose);
function delta(meta,keys,bank,account){
  const index=keys.findIndex(k=>k.equals(account));
  function balance(tokens){
    const rows=tokens.filter(t=>t.accountIndex===index);
    ensure(rows.length===1 && rows[0].mint===String(bank.bb) && rows[0].uiTokenAmount.decimals===0 &&
      rows[0].programId===String(TOKEN_PROGRAM_ID));
    return money(Number(rows[0].uiTokenAmount.amount));
  }
  return balance(meta.postTokenBalances)-balance(meta.preTokenBalances);
}

// One reviewed legacy instruction per transaction, except for idempotent ATA setup on open.
// The trusted operator supplies the reviewed manifest and journal path, never an HTTP caller.
export function verifyPosting(bank,job,signature,result){
  const {action,id,terms,approvals,setup=false}=job;
  const {meta,transaction:tx,slot}=result;
  ensure(meta?.err===null && tx.signatures[0]===signature && (!setup || action==='open'));
  const message=tx.message;
  const reviewed=new Transaction({feePayer:bank.worker,recentBlockhash:message.recentBlockhash});
  if(setup)reviewed.add(bank.setup(id));
  const membership=['activate','freeze','resume'].includes(action);
  if(membership)ensure(address(id)===address(terms.club));
  const instruction=membership?bank.membership(action,terms):bank.instruction(action,id,terms,approvals);
  reviewed.add(instruction);
  ensure(reviewed.serializeMessage().equals(Buffer.from(message.serialize())) &&
    Transaction.populate(message,tx.signatures).verifySignatures());
  const keys=message.accountKeys;
  const fee=money(meta.fee);
  ensure(meta.preBalances.length===keys.length && meta.postBalances.length===keys.length);
  const rent=money(money(meta.preBalances[0])-money(meta.postBalances[0])-fee);
  const pool=bank.address(id),escrow=bank.account(pool);
  const allowed=action==='activate'?[7,10,11].map(i=>instruction.keys[i].pubkey):action==='open'?[pool,escrow,bank.binding]:['reserve','move'].includes(action)?[bank.receipt(terms.reference)]:[];
  if(action==='pay' && terms.delivery && terms.founder)allowed.push(instruction.keys[18].pubkey);
  let locked=0;
  for(let i=1;i<keys.length;i++){
    const increase=money(money(meta.postBalances[i])-money(meta.preBalances[i]));
    ensure(!increase || allowed.some(k=>k.equals(keys[i])));
    locked=money(locked+increase);
  }
  ensure(locked===rent);
  if(membership)return {book:String(bank.book),program:String(bank.programId),mint:String(bank.bb),network:bank.network,
    action,id:address(id),group:address(terms.group),version:money(terms.version),rank:money(terms.rank),signature,slot:money(slot),fee,rent};
  const amount=money(terms.amount);
  const change=action==='open'?amount:['pay','move'].includes(action)?-amount:0;
  if(change){
    const other=action==='open'?terms.funder:action==='move'?bank.address(terms.to):terms.recipient;
    const otherDelta=delta(meta,keys,bank,bank.account(other));
    ensure(otherDelta===-change);
    if(setup && !meta.preTokenBalances.some(t=>keys[t.accountIndex].equals(escrow))){
      const rows=meta.postTokenBalances.filter(t=>keys[t.accountIndex].equals(escrow));
      ensure(rows.length===1 && rows[0].mint===String(bank.bb) && rows[0].owner===String(pool) &&
        rows[0].programId===String(TOKEN_PROGRAM_ID) && rows[0].uiTokenAmount.decimals===0 &&
        rows[0].uiTokenAmount.amount===String(amount));
    }else ensure(delta(meta,keys,bank,escrow)===change);
  }
  const entry={book:String(bank.book),program:String(bank.programId),mint:String(bank.bb),network:bank.network,
    action,id:address(id),reference:address(terms.reference??id),amount,signature,slot:money(slot),fee,rent};
  if(action==='open')Object.assign(entry,{source:terms.source,purpose:terms.purpose,unit:terms.unit,
    club:address(terms.club),recipient:address(terms.recipient),funder:address(terms.funder)});
  if(action==='move')entry.to=address(terms.to);
  if(terms.delivery){
    ensure(action==='pay' && terms.founder);
    const mint=address(terms.delivery);
    const change=owner=>{
      const row=rows=>rows.filter(r=>r.mint===mint && r.owner===owner && r.programId===String(TOKEN_PROGRAM_ID)
        && r.uiTokenAmount.decimals===0);
      const pre=row(meta.preTokenBalances),post=row(meta.postTokenBalances);
      ensure(pre.length===1 && post.length===1 && pre[0].accountIndex===post[0].accountIndex);
      return money(Number(post[0].uiTokenAmount.amount))-money(Number(pre[0].uiTokenAmount.amount));
    };
    ensure(change(address(terms.recipient))===-1 && change(String(bank.clubVault(terms.founder.club)))===1);
    entry.delivery=mint;
  }
  if(action==='pay')entry.recipient=address(terms.recipient);
  return entry;
}

export function projectLedger(rows){
  const ranks=new Set(),groups=new Set();
  const seats=new Map(),pools=new Map(),claims=new Map(),changes=new Map(),receipts=[];
  let fees=0,rent=0;
  function adjust(account,value){
    const next=(changes.get(account)??0)+value;
    ensure(Number.isSafeInteger(next));changes.set(account,next);
  }
  for(const e of rows){
    ensure(e.book===rows[0].book && e.program===rows[0].program && e.network===rows[0].network && e.mint===rows[0].mint);
    fees=money(fees+money(e.fee));rent=money(rent+money(e.rent));
    const {action,id,reference}=e;
    if(action==='activate'){
      ensure(!seats.has(id) && e.version===0 && !ranks.has(e.rank) && !groups.has(e.group));
      ranks.add(e.rank);groups.add(e.group);
      seats.set(id,{book:e.book,club:id,group:e.group,rank:e.rank,left:5000000,credit:credit(e.rank),version:1,active:true});
      continue;
    }
    if(action==='freeze' || action==='resume'){
      const s=seats.get(id);
      ensure(s && s.rank===e.rank && s.group===e.group && s.version===e.version && s.active===(action==='freeze'));
      s.active=!s.active;s.version++;
      continue;
    }
    const n=money(e.amount);
    ensure(n>0);
    if(action==='open'){
      ensure(!pools.has(id) && money(e.unit)>0 && n%e.unit===0 && (e.source!=='sponsor'||e.purpose==='presentation'));
      const {book,source,purpose,club,recipient,unit}=e;
      pools.set(id,{book,id,source,purpose,club,recipient,unit,opening:n,inbound:0,outbound:0,
        available:n,reserved:0,accrued:0,paid:0,escrow:n});
      adjust(e.funder,-n);
      continue;
    }
    const p=pools.get(id),prior=claims.get(reference);
    ensure(p && n%p.unit===0);
    if(p.purpose.startsWith('founder')){
      const s=seats.get(p.club);
      ensure(s?.active && action!=='move');
      if(action==='reserve'){
        const k=['founderKit','founderMedia'].includes(p.purpose)?'credit':'left';
        s[k]=money(s[k]-n);
      }
    }
    if(action==='move'){
      const dest=pools.get(e.to);
      ensure(!prior && dest && !dest.purpose.startsWith('founder') && dest!==p && p.source===dest.source && n%dest.unit===0);
      p.available=money(p.available-n);p.escrow=money(p.escrow-n);p.outbound=money(p.outbound+n);
      dest.available=money(dest.available+n);dest.escrow=money(dest.escrow+n);dest.inbound=money(dest.inbound+n);
    }else if(action==='reserve'){
      ensure(!prior && n===p.unit);
      p.available=money(p.available-n);p.reserved=money(p.reserved+n);
    }else{
      ensure(prior && prior.id===id && prior.amount===n);
      if(action==='accrue'){
        ensure(prior.action==='reserve');
        p.reserved=money(p.reserved-n);p.accrued=money(p.accrued+n);
      }else{
        ensure(action==='pay' && prior.action==='accrue' && e.recipient===p.recipient);
        p.accrued=money(p.accrued-n);p.escrow=money(p.escrow-n);p.paid=money(p.paid+n);
        adjust(p.recipient,n);
        receipts.push({...e,club:p.club,purpose:p.purpose,source:p.source,restricted:!unrestricted(p)});
      }
    }
    claims.set(reference,e);
  }
  return {seats,pools,claims,fees,rent,changes,receipts};
}

export function treasuryJournal(db){
  db.exec(`
    CREATE TABLE IF NOT EXISTS treasury_postings(network TEXT,signature TEXT PRIMARY KEY,entry TEXT NOT NULL);
    CREATE TRIGGER IF NOT EXISTS treasury_no_update BEFORE UPDATE ON treasury_postings BEGIN SELECT RAISE(ABORT,'immutable posting'); END;
    CREATE TRIGGER IF NOT EXISTS treasury_no_delete BEFORE DELETE ON treasury_postings BEGIN SELECT RAISE(ABORT,'immutable posting'); END;
  `);
  const rows=network=>db.prepare('SELECT entry FROM treasury_postings WHERE network=? ORDER BY rowid').all(network).map(r=>JSON.parse(r.entry));
  function ledger(network){
    const state=projectLedger(rows(network));
    if(network==='test' && db.prepare("SELECT 1 FROM sqlite_schema WHERE name='club_disbursements'").get()){
      state.cashouts=db.prepare('SELECT doc FROM club_disbursements').all().map(r=>JSON.parse(r.doc));
      for(const proof of state.cashouts){
        state.fees=money(state.fees+proof.fee);
        for(const [key,n] of [[proof.source,-proof.amount],[proof.owner,proof.amount]]){
          const delta=(state.changes.get(key)??0)+n;
          ensure(Number.isSafeInteger(delta));state.changes.set(key,delta);
        }
      }
    }
    if(network==='test' && db.prepare("SELECT 1 FROM sqlite_schema WHERE name='club_sales'").get())includeSales(db,state);
    return state;
  }
  async function recover(rpc,manifest,job,signature){
    const result=await rpc.getTransaction(signature,{commitment:'finalized'});
    ensure(result);
    const entry=verifyPosting(treasury(manifest),job,signature,result);
    db.exec('BEGIN IMMEDIATE');
    try{
      const old=db.prepare('SELECT entry FROM treasury_postings WHERE signature=?').get(signature);
      if(old)ensure(isDeepStrictEqual(JSON.parse(old.entry),entry));
      else{
        const previous=rows(entry.network==='test'?'launch':'test');
        ensure(!previous.some(e=>e.mint===entry.mint));
        projectLedger([...rows(entry.network),entry]);
        db.prepare('INSERT INTO treasury_postings VALUES(?,?,?)').run(entry.network,signature,JSON.stringify(entry));
      }
      db.exec('COMMIT');return entry;
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  function wallet(club){
    const state=ledger('test');
    const owned=[...state.pools.values()].filter(p=>p.club===club);
    const totals={unrestricted:0,restricted:0,reserved:0,accrued:0};
    for(const p of owned){
      const k=unrestricted(p)?'unrestricted':'restricted';
      totals[k]=money(totals[k]+p.paid);
      for(const f of ['reserved','accrued'])totals[f]=money(totals[f]+p[f]);
    }
    const transfers=clubPayments(state,club);
    return {currency:'test BB',...totals,...(transfers.length && {transfers}),receipts:state.receipts.filter(r=>r.club===club).reverse()};
  }
  return {recover,wallet,ledger};
}

// Take the opening balances before funding. All values are whole BB or lamports.
// The operator runs this on a quiet ledger, with no other account traffic.
export async function reconcile(rpc,manifest,state,opening){
  const bank=treasury(manifest);
  await auditSales(rpc,bank,state);
  for(const proof of state.cashouts??[])ensure(proof.mint===String(bank.bb) && proof.league===String(bank.worker) &&
    proof.program===String(bank.programId) && proof.source===String(bank.clubVault(proof.club)));
  const pools=[...state.pools.values()];
  const accounts=[bank.worker,...pools.flatMap(p=>[bank.address(p.id),bank.account(bank.address(p.id))]),
    ...[...state.changes.keys()].map(k=>bank.account(k))];
  ensure(pools.length>0);
  for(const ref of state.claims.keys())accounts.push(bank.receipt(ref));
  for(const id of state.seats.keys())accounts.push(bank.seat(id));
  const data=[];
  let minContextSlot=0;
  for(let i=0;i<accounts.length;i+=100){
    const batch=await rpc.getMultipleAccountsInfoAndContext(accounts.slice(i,i+100),{commitment:'finalized',minContextSlot});
    minContextSlot=batch.context.slot;
    data.push(...batch.value);
  }
  let index=0;
  const worker=data[index++];
  ensure(worker && money(money(opening.lamports)-state.fees-state.rent)===worker.lamports);
  function tokens(info,owner){
    ensure(info?.owner.equals(TOKEN_PROGRAM_ID) && info.data.length===165 &&
      info.data.subarray(0,32).equals(bank.bb.toBuffer()) && info.data.subarray(32,64).equals(new PublicKey(owner).toBuffer()));
    return money(Number(info.data.readBigUInt64LE(64)));
  }
  for(const p of pools){
    const account=data[index++];
    ensure(p.book===String(bank.book) && account?.owner.equals(bank.programId) && isDeepStrictEqual(p,poolState(account.data)));
    ensure(tokens(data[index++],bank.address(p.id))===p.escrow);
  }
  for(const [owner,change] of state.changes)ensure(tokens(data[index++],owner)===money(money(opening.bb[owner])+change));
  for(const [reference,e] of state.claims){
    const info=data[index++];
    const destination=e.action==='move'?String(bank.address(e.to)):state.pools.get(e.id).recipient;
    ensure(info?.owner.equals(bank.programId) && isDeepStrictEqual(obligation(info.data),{
      pool:String(bank.address(e.id)),reference,destination,amount:e.amount,action:e.action}));
  }
  for(const expected of state.seats.values()){
    const info=data[index++];
    ensure(info?.owner.equals(bank.programId) && isDeepStrictEqual(founderState(info.data),expected));
  }
  return {fees:state.fees,rent:state.rent,pools:pools.length,settled:state.receipts.length};
}

// This export never copies wallet authority, session details, test claims or spendable tokens.
export function launchIdentity({id,name,handle,aliases,matches}){
  return {id,name,handle,aliases:aliases.map(({name,handle})=>({name,handle})),
    matches:matches.map(({id,finished,score})=>({id,finished,score})),convertedBB:0};
}
