import {randomUUID,randomBytes} from 'node:crypto';
import {PublicKey,Transaction,sendAndConfirmTransaction} from '@solana/web3.js';
import bs58 from 'bs58';
import {ed25519} from '@noble/curves/ed25519';
import {paidTerm,decodeTerm} from './paid-term.js';
import {financialPlan} from './paid-policy.js';
import {initPaid,paid,poolList,pending} from './paid-records.js';
import {recordPaid} from './paid-register.js';
import {players} from './role-policy.js';
import {retirementView} from './retirement.js';

const decode=s=>Transaction.from(Buffer.from(s,'base64'));
function managerSignature(tx,wallet,signature){
  const key=new PublicKey(wallet),sig=Buffer.from(signature,'base64');
  if(sig.length!==64 || sig.toString('base64')!==signature ||
     !ed25519.verify(sig,tx.serializeMessage(),key.toBytes(),{zip215:false}))throw Error('Invalid manager approval.');
  tx.addSignature(key,sig);
}
export function paidDesk(db,load,clock,rpc,roles,write,bind,refresh){
  initPaid(db);
  function job(id){
    const row=db.prepare('SELECT * FROM paid_jobs WHERE id=?').get(id);
    if(!row)throw Error('Unknown payment.');
    return row;
  }
  async function network(){
    const cfg=load();
    if(!cfg.paidProgram || await rpc.getGenesisHash()!==cfg.genesis)throw Error('Check paid program and network.');
    return cfg;
  }
  function build(request,blockhash){
    const cfg=load(),plan=financialPlan(db,cfg,roles,bind,request,clock()),api=paidTerm(plan.market);
    const state=paid(db,request.mint)?.s;
    const tx=new Transaction({feePayer:new PublicKey(cfg.sponsor),recentBlockhash:blockhash});
    tx.add(api.instruction(request.action,state,plan.params));
    return {plan,tx};
  }
  async function prepare(input){
    await network();
    const {blockhash,lastValidBlockHeight}=await rpc.getLatestBlockhash('finalized');
    return write(()=>{
      const {mint,action,club,amount,sale}=input;
      if(pending(db,mint))throw Error('Finish the outstanding payment before preparing another.');
      const id=randomUUID(),request={mint,action,club,amount,sale,seed:randomBytes(32).toString('hex'),issued:clock()};
      const {plan,tx}=build(request,blockhash);
      const template=tx.serialize({requireAllSignatures:false}).toString('base64');
      db.prepare("INSERT INTO paid_jobs VALUES(?,?,?,?,?,?,?,'{}',NULL,'review',NULL)")
        .run(id,mint,action,JSON.stringify(request),JSON.stringify(plan),template,lastValidBlockHeight);
      return {id,review:plan.review,managers:plan.managers,until:lastValidBlockHeight};
    });
  }
  function approve({id,wallet,signature}){
    return write(()=>{
      const row=job(id),{managers}=JSON.parse(row.plan);
      if(row.state!=='review' || !managers.includes(wallet))throw Error('No payment for this manager.');
      const tx=decode(row.template);
      managerSignature(tx,wallet,signature);
      const saved=JSON.parse(row.signatures);
      saved[wallet]=signature;
      db.prepare('UPDATE paid_jobs SET signatures=? WHERE id=?').run(JSON.stringify(saved),id);
      return {approved:true};
    });
  }
  async function submit(id,signer){
    const cfg=await network();
    if(String(signer.publicKey)!==cfg.sponsor)throw Error('Wrong league signer.');
    const height=await rpc.getBlockHeight('finalized');
    const row=write(()=>{
      const row=job(id);
      if(row.state!=='review')return row;
      if(height>row.until)throw Error('Discard this expired review and request fresh signatures.');
      const {plan,tx}=build(JSON.parse(row.request),decode(row.template).recentBlockhash);
      if(JSON.stringify(plan)!==row.plan || !tx.serializeMessage().equals(decode(row.template).serializeMessage()))
        throw Error('The approved terms changed. Prepare fresh terms.');
      const sigs=JSON.parse(row.signatures);
      for(const wallet of plan.managers)managerSignature(tx,wallet,sigs[wallet]??'');
      tx.partialSign(signer);
      db.prepare("UPDATE paid_jobs SET state='sent',wire=? WHERE id=?").run(tx.serialize().toString('base64'),id);
      return job(id);
    });
    return recover(row.id);
  }
  async function recover(id){
    const cfg=await network(),row=job(id);
    if(row.state==='done')return JSON.parse(row.receipt);
    if(row.state!=='sent')throw Error('No signed transaction to recover.');
    const tx=decode(row.wire),signature=bs58.encode(tx.signature);
    const {market}=JSON.parse(row.plan),api=paidTerm(market);
    if(cfg.paidProgram!==market.program || cfg.bbMint!==market.bb || cfg.sponsor!==market.league ||
       !tx.verifySignatures() || !tx.serializeMessage().equals(decode(row.template).serializeMessage()))
      throw Error('Reconcile the original signed transaction.');
    const status=async()=> (await rpc.getSignatureStatuses([signature],{searchTransactionHistory:true})).value[0];
    let result=await status();
    if(!result){
      if(await rpc.getBlockHeight('finalized')>row.until){
        result=await status();
        if(!result){
          const account=await rpc.getAccountInfo(api.term,'finalized');
          const rev=account?decodeTerm(account.data).rev:0;
          if(rev!==(paid(db,row.mint)?.s.rev??0))throw Error('Unknown receipt. Reconcile finalized history.');
          return fail(id);
        }
      }else {
        const sent=await rpc.sendRawTransaction(Buffer.from(row.wire,'base64'),{preflightCommitment:'confirmed'});
        if(sent!==signature)throw Error('Check the submitted payment signature.');
        await rpc.confirmTransaction({signature,blockhash:tx.recentBlockhash,lastValidBlockHeight:row.until},'finalized');
        result=await status();
      }
    }
    if(result?.confirmationStatus!=='finalized')throw Error('Wait for finality and recover the original reference.');
    if(result.err)return fail(id);
    const response=await rpc.getAccountInfoAndContext(api.term,{commitment:'finalized',minContextSlot:result.slot});
    const when=await rpc.getBlockTime(result.slot);
    if(!response.value?.owner.equals(api.programId) || response.context.slot<result.slot || !Number.isSafeInteger(when))
      throw Error('The finalized custody record is unavailable.');
    const state=decodeTerm(response.value.data);
    return write(()=>{
      const current=job(id);
      if(current.state==='done')return JSON.parse(current.receipt);
      if(current.state!=='sent' || current.wire!==row.wire)throw Error('Reconcile the original journal.');
      return recordPaid(db,row,state,{signature,slot:result.slot,at:when*1000,action:row.action,revision:state.rev},clock(),refresh);
    });
  }
  function fail(id){
    return write(()=>{
      db.prepare("UPDATE paid_jobs SET state='failed' WHERE id=? AND state='sent'").run(id);
      return {failed:true};
    });
  }
  return {prepare,approve,submit,recover,
    async setup(mint,signer){
      const cfg=await network();
      if(String(signer.publicKey)!==cfg.sponsor || !cfg.players[mint])throw Error('Wrong league signer or player.');
      const recovery=db.prepare('SELECT treasury FROM resale.grant_market WHERE genesis=?').get(cfg.genesis)?.treasury;
      const api=paidTerm({program:cfg.paidProgram,league:cfg.sponsor,bb:cfg.bbMint,payroll:cfg.paidPayroll,recovery,mint});
      const accounts=api.setup(signer.publicKey,Object.values(cfg.loanManagers));
      const existing=await rpc.getMultipleAccountsInfo(accounts.map(ix=>ix.keys[1].pubkey),'finalized');
      const missing=accounts.filter((_,i)=>!existing[i]);
      if(!missing.length)return {ready:true};
      return {signature:await sendAndConfirmTransaction(rpc,new Transaction().add(...missing),[signer],{commitment:'finalized'})};
    },
    discard:id=>write(()=>{
      if(!db.prepare("UPDATE paid_jobs SET state='cancelled' WHERE id=? AND state='review'").run(id).changes)
        throw Error('Recover a signed payment. Only unsigned reviews may be discarded.');
      return {cancelled:true};
    }),
    pool:()=>({players:poolList(db,clock()).filter(p=>retirementView(db,p.mint,clock())?.status==='active')
      .map(p=>({...p,name:players.get(p.player).name})),draws:db.prepare(`SELECT mint,signature,json_extract(evidence,'$.draw') AS proof
      FROM paid_history WHERE action='draw' ORDER BY observedAt DESC LIMIT 50`).all().map(r=>({...r,proof:JSON.parse(r.proof)}))})};
}
