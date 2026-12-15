import {PublicKey,Transaction,sendAndConfirmTransaction,SYSVAR_CLOCK_PUBKEY} from '@solana/web3.js';
import {TOKEN_PROGRAM_ID,getAssociatedTokenAddressSync as ata} from '@solana/spl-token';
import bs58 from 'bs58';
import {clubVault,decodeClub} from './club-vault.js';
import {requireClub as check} from './club-names.js';
import {liquidity,money,payroll} from './club-payroll.js';

export function tokens(account,owner,bb){
  check(account?.owner.equals(TOKEN_PROGRAM_ID));
  const d=account.data;
  check(d.length===165 && d[108]===1 && new PublicKey(d.subarray(0,32)).equals(bb) &&
    new PublicKey(d.subarray(32,64)).equals(owner));
  const amount=Number(d.readBigUInt64LE(64));check(money(amount));return amount;
}

function build(q,amount){
  const api=clubVault(q.cfg,q.state.id);
  const ix=api.instruction('withdraw',q.state,q.state.owner,{amount,balance:q.balance,expires:q.expires});
  return new Transaction({feePayer:new PublicKey(q.cfg.league),recentBlockhash:q.blockhash}).add(ix);
}
const wire=tx=>tx.serialize({requireAllSignatures:false}).toString('base64');

export function verifyWithdrawal(q,amount,signature,result){
  const message=result?.transaction?.message,meta=result?.meta;
  check(message && meta?.err===null && result.transaction.signatures[0]===signature &&
    build(q,amount).serializeMessage().equals(Buffer.from(message.serialize())) &&
    Transaction.populate(message,result.transaction.signatures).verifySignatures());
  const api=clubVault(q.cfg,q.state.id),owner=new PublicKey(q.state.owner);
  function balance(rows,address,who){
    const idx=message.accountKeys.findIndex(k=>k.equals(address));
    const entry=rows.filter(r=>r.accountIndex===idx);
    check(idx>=0 && entry.length===1 && entry[0].mint===q.cfg.bb &&
      entry[0].owner===String(who) && entry[0].programId===String(TOKEN_PROGRAM_ID) && entry[0].uiTokenAmount.decimals===0);
    return BigInt(entry[0].uiTokenAmount.amount);
  }
  const club=rows=>balance(rows,api.treasury,api.address);
  const wallet=rows=>balance(rows,ata(new PublicKey(q.cfg.bb),owner),owner);
  check(club(meta.preTokenBalances)===BigInt(q.balance) &&
    club(meta.postTokenBalances)===BigInt(q.balance-amount) &&
    wallet(meta.postTokenBalances)-wallet(meta.preTokenBalances)===BigInt(amount) &&
    money(meta.fee) && meta.preBalances[0]-meta.postBalances[0]===meta.fee &&
    meta.preBalances.slice(1).every((v,i)=>meta.postBalances[i+1]===v));
  return {signature,club:q.state.id,owner:q.state.owner,source:String(api.address),amount,after:q.balance-amount,
    fee:meta.fee,slot:result.slot,program:q.cfg.program,mint:q.cfg.bb,league:q.cfg.league};
}

// The HTTP process only has unsigned snapshots and owner approvals. It has no sponsor key.
export function clubFinance(db,clock){
  const book=payroll(db,clock);
  db.exec(`
    CREATE TABLE IF NOT EXISTS transfer_locks(club TEXT PRIMARY KEY,listing TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS club_network(id INTEGER PRIMARY KEY CHECK(id=1),doc TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS club_quotes(club TEXT PRIMARY KEY,doc TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS club_cashouts(club TEXT PRIMARY KEY,doc TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS club_disbursements(signature TEXT PRIMARY KEY,club TEXT NOT NULL,doc TEXT NOT NULL);
    CREATE TRIGGER IF NOT EXISTS cashout_no_update BEFORE UPDATE ON club_disbursements BEGIN SELECT RAISE(ABORT,'immutable withdrawal'); END;
    CREATE TRIGGER IF NOT EXISTS cashout_no_delete BEFORE DELETE ON club_disbursements BEGIN SELECT RAISE(ABORT,'immutable withdrawal'); END;
  `);
  const read=(sql,id)=>JSON.parse(db.prepare(sql).get(id)?.doc??'null');
  const local=id=>read('SELECT doc FROM office_clubs WHERE id=?',id);
  const quote=id=>read('SELECT doc FROM club_quotes WHERE club=?',id);
  const pending=id=>read('SELECT doc FROM club_cashouts WHERE club=?',id);
  const now=()=>Math.floor(clock()/1000);
  function atomic(fn){
    db.exec('BEGIN IMMEDIATE');
    try{const value=fn();db.exec('COMMIT');return value;}
    catch(e){db.exec('ROLLBACK');throw e;}
  }
  function funds(c,q){
    const status=book.commitments(c.id);
    if(!q || q.state.owner!==c.owner)return {...status,reason:'Awaiting a verified test vault.'};
    const summary=liquidity(q.balance,q.state);
    const reason=db.prepare('SELECT 1 FROM transfer_locks WHERE club=?').get(c.id)?'Reconcile the pending player transfer.':
      c.pending || q.state.due?'Control change in progress.':
      status.status!=='eligible' || q.state.arrears?'Reconcile all overdue wages and completed years.':
      q.state.committed!==status.committed?'Reconcile outstanding commitments.':
      q.expires<=now()?'Refresh the test vault checkpoint.':
      !q.destination?'The registered owner needs a test BB token account.':null;
    return {...summary,...status,expires:q.expires,reason};
  }
  function view(c){
    const rows=db.prepare('SELECT doc FROM club_disbursements WHERE club=? ORDER BY rowid DESC LIMIT 20').all(c.id);
    return {...funds(c,quote(c.id)),pending:!!pending(c.id),receipts:rows.map(r=>JSON.parse(r.doc))};
  }
  function validate(c,q,amount){
    const f=funds(c,q);
    check(!f.reason && money(amount) && amount>0 && amount<=f.available,'Recheck balance, payroll and owner authority.');
  }
  function request(wallet,{id,amount,signed}){
    return atomic(()=>{
      const c=local(id),q=quote(id);
      check(c?.owner===wallet && !pending(id));
      validate(c,q,amount);
      const tx=build(q,amount);
      if(signed===undefined)return {wire:wire(tx),amount,owner:c.owner,after:q.balance-amount,expires:q.expires};
      check(typeof signed==='string' && signed.length<=1700);
      let received;
      try{received=Transaction.from(Buffer.from(signed,'base64'));}catch{check(false);}
      check(received.serializeMessage().equals(tx.serializeMessage()) && received.signatures[0].signature===null &&
        received.signatures[1].signature && received.verifySignatures(false),'The owner must sign this exact withdrawal.');
      db.prepare('INSERT INTO club_cashouts VALUES(?,?)').run(id,JSON.stringify({q,amount,signed:wire(received)}));
      return {pending:true};
    });
  }
  function pin(cfg){
    const {network,genesis,program,league,bb}=cfg;
    const raw=JSON.stringify({network,genesis,program,league,bb});
    db.prepare('INSERT OR IGNORE INTO club_network VALUES(1,?)').run(raw);
    check(db.prepare('SELECT doc FROM club_network WHERE id=1').get().doc===raw);
  }
  async function snapshot(rpc,cfg,id){
    check(cfg.network==='test' && cfg.genesis===await rpc.getGenesisHash());
    const api=clubVault(cfg,id),owner=new PublicKey(local(id).owner),bb=new PublicKey(cfg.bb);
    const accounts=await rpc.getMultipleAccountsInfoAndContext([api.address,api.treasury,ata(bb,owner)],'finalized');
    const [program,vault,destination]=accounts.value;
    check(program?.owner.equals(api.programId));
    const state=decodeClub(program.data);
    check(state.id===id && state.league===cfg.league && state.bb===cfg.bb && state.owner===String(owner));
    const balance=tokens(vault,api.address,bb);
    pin(cfg);
    if(destination)tokens(destination,owner,bb);
    return {state,balance,destination:!!destination,slot:accounts.context.slot};
  }
  async function refresh(rpc,manifest,id){
    const {network,genesis,program,league,bb}=manifest,cfg={network,genesis,program,league,bb};
    const block=await rpc.getLatestBlockhash('finalized');
    const fresh=await snapshot(rpc,cfg,id);
    return atomic(()=>{
      const old=quote(id);
      if(old)check(JSON.stringify(old.cfg)===JSON.stringify(cfg) && old.slot<=fresh.slot);
      if(!pending(id) && (!old || old.expires<now()+25 || old.state.rev!==fresh.state.rev ||
          old.balance!==fresh.balance || old.destination!==fresh.destination)){
        const q={cfg,...fresh,...block,expires:now()+75};
        db.prepare('INSERT OR REPLACE INTO club_quotes VALUES(?,?)').run(id,JSON.stringify(q));
      }
      return view(local(id));
    });
  }
  async function relay(rpc,manifest,id,key){
    const row=pending(id);
    if(!row)return null;
    const {q,amount}=row;
    check(Object.entries(q.cfg).every(([k,v])=>manifest[k]===v) && q.cfg.network==='test' &&
      q.cfg.genesis===await rpc.getGenesisHash() && String(key.publicKey)===q.cfg.league && q.state.id===id);
    pin(manifest);
    const tx=Transaction.from(Buffer.from(row.signed,'base64'));
    check(tx.serializeMessage().equals(build(q,amount).serializeMessage()));
    tx.partialSign(key);check(tx.verifySignatures());
    const signature=bs58.encode(tx.signature);
    const get=()=>rpc.getTransaction(signature,{commitment:'finalized'});
    let result=await get();
    if(!result){
      if(await rpc.getBlockHeight('finalized')>q.lastValidBlockHeight){
        result=await get();
        if(!result){
          const status=(await rpc.getSignatureStatuses([signature],{searchTransactionHistory:true})).value[0];
          check(!status,'Reconcile the transaction history.');
          discard(id,row);return {expired:true};
        }
      }
      if(!result){
        const fresh=await snapshot(rpc,q.cfg,id);
        if(fresh.slot<q.slot || fresh.state.rev!==q.state.rev || fresh.balance!==q.balance ||
          !fresh.destination || funds(local(id),q).reason)return {awaitingExpiry:true};
        validate(local(id),q,amount);
        const sent=await rpc.sendRawTransaction(tx.serialize());
        check(sent===signature);
        await rpc.confirmTransaction({signature,blockhash:q.blockhash,lastValidBlockHeight:q.lastValidBlockHeight},'finalized');
        result=await get();
      }
    }
    if(result?.meta?.err){discard(id,row);return {failed:signature};}
    const proof=verifyWithdrawal(q,amount,signature,result);
    return atomic(()=>{
      if(!db.prepare('SELECT 1 FROM club_disbursements WHERE signature=?').get(signature)){
        check(pending(id)?.signed===row.signed);
        db.prepare('INSERT INTO club_disbursements VALUES(?,?,?)').run(signature,id,JSON.stringify(proof));
        clear(id);
      }
      return proof;
    });
  }
  function clear(id){
    db.prepare('DELETE FROM club_cashouts WHERE club=?').run(id);
    db.prepare('DELETE FROM club_quotes WHERE club=?').run(id);
  }
  function discard(id,row){atomic(()=>{check(pending(id)?.signed===row.signed);clear(id);});}
  async function reconcile(rpc,cfg,id,key){
    check(String(key.publicKey)===cfg.league);
    const pendingPayment=await relay(rpc,cfg,id,key);
    const fresh=await snapshot(rpc,cfg,id);
    const c=local(id),p=book.commitments(id);
    check(!c.pending && !fresh.state.due && p.status!=='awaiting reconciliation');
    if(fresh.state.committed!==p.committed || fresh.state.arrears!==p.arrears){
      const api=clubVault(cfg,id);
      const ix=api.instruction('checkpoint',fresh.state,key.publicKey,p);
      await sendAndConfirmTransaction(rpc,new Transaction().add(ix),[key],{commitment:'finalized'});
    }
    return {pendingPayment,position:await refresh(rpc,cfg,id)};
  }
  async function transfer(rpc,cfg,id,sellerId){
    const seller=await snapshot(rpc,cfg,sellerId),buyer=await snapshot(rpc,cfg,id);
    check(!local(id).pending && !local(sellerId).pending && !pending(id));
    const time=await rpc.getAccountInfo(SYSVAR_CLOCK_PUBKEY,{commitment:'finalized',minContextSlot:buyer.slot});
    const terms=book.purchase(seller.state,buyer.state,buyer.balance,Number(time.data.readBigInt64LE(32)));
    const ix=clubVault(cfg,sellerId).instruction('buy',seller.state,buyer.state.owner,{...terms,buyer:buyer.state});
    return {terms,ix};
  }
  async function settlement(rpc,cfg,id,revision,resale){
    const {state}=await snapshot(rpc,cfg,id);
    check(!local(id).pending);
    return book.settlement(rpc,cfg,state,revision,resale);
  }
  return {pin,book,view,request,refresh,relay,reconcile,transfer,settlement};
}
