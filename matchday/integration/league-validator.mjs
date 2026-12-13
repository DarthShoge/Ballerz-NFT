import assert from 'node:assert/strict';
import {Keypair,Transaction,sendAndConfirmTransaction} from '@solana/web3.js';
import {treasuryWorld,freshId} from './treasury-world.mjs';
import {fixtures,rewards} from '../src/league.js';
import {obligation} from '../src/treasury.js';
import {verifyPosting} from '../src/treasury-journal.js';

// Run a full division on signed SBF, then import that chain state to Agave
// (the same validator bootstrap used for year-end renewal and founder seats).
export async function leagueJourney(t,validatorFor){
  const world=treasuryWorld(1800000);
  const {bank,league,manifest,ix,create,send}=world;
  const teams=Array.from({length:10},(_,i)=>world.club(Keypair.generate(),'team-'+String.fromCharCode(97+i)));
  const ids=teams.map(c=>c.read().id);
  const fields=[ids,...Array.from({length:7},()=>Array.from({length:10},freshId))];
  const games=fixtures('pilot',0,fields,false).slice(0,90).map(g=>({...g,final:{
    score:ids.indexOf(g.sides[0])<ids.indexOf(g.sides[1])?[2,0]:[0,2],eligible:[0,1]}}));
  const {items,rows}=rewards('pilot',0,ids,games,[],true);
  const pools=new Map();
  const key=e=>[e.club,e.kind==='appearance'?'appearance':'prize',e.amount].join('/');
  for(const e of items){
    if(pools.has(key(e)))continue;
    const id=freshId();
    create(id,{club:e.club,recipient:bank.clubVault(e.club),unit:e.amount,
      purpose:e.kind==='appearance'?'appearance':'prize',amount:items.filter(x=>key(x)===key(e)).length*e.amount});
    pools.set(key(e),id);
  }
  const jobs=items.map(({reference,amount,club},i)=>({action:'pay',id:pools.get(key(items[i])),
    terms:{reference,amount,recipient:bank.clubVault(club)},approvals:[]}));
  const last=jobs.at(-1);
  for(const j of jobs){
    send(ix('reserve',j.id,j.terms));
    send(ix('accrue',j.id,j.terms));
    if(j!==last)send(ix('pay',j.id,j.terms));
  }
  const rpc=await validatorFor(t,world);
  const final=ix('pay',last.id,last.terms);
  const signature=await sendAndConfirmTransaction(rpc,new Transaction().add(final),[league],{commitment:'finalized'});
  const confirmed=await rpc.getTransaction(signature,{commitment:'finalized'});
  assert.equal(verifyPosting(bank,last,signature,confirmed).amount,1000);
  const replay=new Transaction({feePayer:league.publicKey,recentBlockhash:(await rpc.getLatestBlockhash()).blockhash}).add(final);
  replay.sign(league);
  await assert.rejects(rpc.sendRawTransaction(replay.serialize()),/simulation failed/i);
  for(let i=0;i<jobs.length;i+=100){
    const batch=jobs.slice(i,i+100);
    const evidence=await rpc.getMultipleAccountsInfo(batch.map(j=>bank.receipt(j.terms.reference)),'finalized');
    for(const [n,j] of batch.entries()){
      assert.ok(evidence[n].owner.equals(bank.programId));
      assert.deepEqual(obligation(evidence[n].data),{action:'pay',pool:String(bank.address(j.id)),
        reference:j.terms.reference,amount:j.terms.amount,destination:String(j.terms.recipient)});
    }
  }
  const balances=await Promise.all(teams.map(async c=>Number((await rpc.getTokenAccountBalance(c.treasury)).value.amount)));
  assert.deepEqual(balances,rows.map(r=>r.earned));
  assert.equal(balances[9],165000);assert.equal(balances.reduce((a,b)=>a+b),1800000);
}
