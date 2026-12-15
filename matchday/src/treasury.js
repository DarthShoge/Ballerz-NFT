import {PublicKey,SystemProgram,TransactionInstruction} from '@solana/web3.js';
import {TOKEN_PROGRAM_ID,getAssociatedTokenAddressSync as ata,createAssociatedTokenAccountIdempotentInstruction} from '@solana/spl-token';
import {starterMarker} from './club-vault.js';
import {hash} from './paid-term.js';
import {appearanceSides,APPEARANCE_BB} from './appearance-rewards.js';

export const sources=['initial','recycled','sponsor'];
export const purposes=['appearance','wage','starter','presentation','prize','founderStarter','founderWage','founderKit','founderMedia'];
const actions=['open','move','reserve','accrue','pay'];
const key=k=>new PublicKey(k);
const readKey=(b,i)=>String(key(b.subarray(i,i+32)));
function check(ok){if(!ok)throw Error('Invalid treasury terms.');}
function valid(n){check(Number.isSafeInteger(n)&&n>=0);return n;}
function u64(n){const b=Buffer.alloc(8);b.writeBigUInt64LE(BigInt(valid(n)));return b;}
const read=(b,i)=>valid(Number(b.readBigUInt64LE(i)));
export function poolState(raw){
  const d=Buffer.from(raw);
  check(d.length===192);
  const pool={book:readKey(d,0),id:readKey(d,32),recipient:readKey(d,64),club:readKey(d,96),
    source:sources[d[184]],purpose:purposes[d[185]]};
  for(const [i,k] of ['opening','inbound','outbound','reserved','accrued','paid','unit'].entries())pool[k]=read(d,128+i*8);
  check(pool.source && pool.purpose && pool.unit>0);
  const total=valid(pool.opening+pool.inbound);
  pool.escrow=valid(total-pool.outbound-pool.paid);
  pool.available=valid(pool.escrow-pool.reserved-pool.accrued);
  return pool;
}
export function obligation(raw){
  const d=Buffer.from(raw);
  check(d.length===112 && d[104]>=129 && d[104]<=132);
  return {pool:readKey(d,0),reference:readKey(d,32),destination:readKey(d,64),amount:read(d,96),action:actions[d[104]-128]};
}
// Match service only. Do not mix the legacy appearance approval with a funded fixture.
export function appearanceOrder(state,fixture,pool,side){
  const approval=state.budgetApproval,club=pool.club;
  check(typeof fixture==='string' && fixture.length>0 && appearanceSides(state).includes(side));
  check(!state.appearanceReceipt && !state.appearanceApproval && !state.schedule.playtestKickoffAt &&
    pool.purpose==='appearance' && pool.unit===APPEARANCE_BB && approval?.fixture===fixture &&
    pool.book===approval.book && approval.sides?.length===2 && approval.sides[side].club===club &&
    approval.sides[side].pool===pool.id && approval.sides[0].club!==approval.sides[1].club &&
    approval.sides.every(s=>typeof s.group==='string' && s.group.length>0) && approval.sides[0].group!==approval.sides[1].group);
  return {reference:String(key(hash(JSON.stringify(['appearance:v1',fixture,String(key(club))])))),amount:APPEARANCE_BB};
}
export function founderState(raw){
  const d=Buffer.from(raw);check(d.length===144 && d[128]<=1);
  return {book:readKey(d,0),club:readKey(d,32),group:readKey(d,64),rank:read(d,96),left:read(d,104),
    credit:read(d,112),version:read(d,120),active:Boolean(d[128])};
}
export function treasury({program,operator,trustees,mint,network}){
  const programId=key(program),worker=key(operator),bb=key(mint),board=trustees.map(key).sort((a,b)=>a.toBuffer().compare(b.toBuffer()));
  const env=['test','launch'].indexOf(network);
  check(env>=0 && board.length===3 && new Set([...board,worker].map(String)).size===4);
  const derive=(kind,...args)=>PublicKey.findProgramAddressSync([Buffer.from(kind),...args],programId)[0];
  const book=derive('book',Buffer.of(env),worker.toBuffer(),...board.map(k=>k.toBuffer()),bb.toBuffer());
  const binding=derive('currency',...board.map(k=>k.toBuffer()),bb.toBuffer());
  const address=id=>derive('budget',book.toBuffer(),key(id).toBuffer());
  const account=k=>ata(bb,key(k),true);
  const receipt=ref=>derive('obligation',book.toBuffer(),key(ref).toBuffer());
  const clubVault=id=>derive('club',worker.toBuffer(),key(id).toBuffer());
  const setup=id=>createAssociatedTokenAccountIdempotentInstruction(worker,account(address(id)),address(id),bb);
  const seat=id=>derive('founder',book.toBuffer(),key(id).toBuffer());
  const meta=(pubkey,isWritable=false,isSigner=false)=>({pubkey:key(pubkey),isWritable,isSigner});
  function membership(action,{club,owner,group,rank,version,revision}){
    const op=['activate','freeze','resume'].indexOf(action);
    check(op>=0 && Number.isInteger(rank) && rank>=1 && rank<=100000 && (op!==0||version===0));
    const keys=[meta(worker,true,true),...board.map(k=>meta(k)),meta(bb),meta(SystemProgram.programId),
      meta(TOKEN_PROGRAM_ID),meta(seat(club),true),meta(clubVault(club)),meta(owner,false,op!==1)];
    if(op===0)keys.push(meta(derive('claim',book.toBuffer(),key(group).toBuffer()),true),
      meta(derive('rank',book.toBuffer(),u64(rank)),true));
    return new TransactionInstruction({programId,keys,data:Buffer.concat([Buffer.of(133+op,env),
      key(club).toBuffer(),key(group).toBuffer(),u64(rank),u64(version),u64(revision)])});
  }
  function instruction(action,id,terms,approvals=[]){
    const code=actions.indexOf(action);
    const {reference,amount}=terms;
    check(code>=0 && amount>0 && (code===0?reference===undefined:key(reference).equals(PublicKey.default)===false));
    const sign=new Set(approvals.map(k=>String(key(k))));
    check((code<2?sign.size>=2:!sign.size) && [...sign].every(k=>board.some(b=>String(b)===k)));
    const pool=address(id);
    const keys=[meta(worker,true,true),...board.map(k=>meta(k,false,sign.has(String(k)))),
      meta(bb),meta(SystemProgram.programId),meta(TOKEN_PROGRAM_ID),meta(pool,true),meta(account(pool),true)];
    const parts=[Buffer.of(128+code,env),key(id).toBuffer(),key(reference??PublicKey.default).toBuffer(),u64(amount)];
    if(code===0){
      const {source,purpose,club,recipient,unit,funder}=terms;
      check(sources.includes(source) && purposes.includes(purpose) && (source!=='sponsor'||purpose==='presentation'));
      check(unit>0 && amount%unit===0 && (purpose!=='appearance'||unit===APPEARANCE_BB));
      if(['appearance','prize'].includes(purpose))check(clubVault(club).equals(key(recipient)));
      keys.push(meta(funder,false,true),meta(account(funder),true),meta(binding,true));
      parts.push(Buffer.of(sources.indexOf(source),purposes.indexOf(purpose)),u64(unit),key(recipient).toBuffer(),key(club).toBuffer());
    }else{
      keys.push(meta(receipt(reference),true));
      if(code===1){
        const dest=address(terms.to);
        keys.push(meta(dest,true),meta(account(dest),true));
      }
      if(code===4)keys.push(meta(account(terms.recipient),true));
      if(terms.founder){
        check(code>=2);
        const {club,owner,version,revision}=terms.founder;
        keys.push(meta(seat(club),true),meta(clubVault(club)),meta(owner,false,true));
        parts.push(u64(version),u64(revision));
        if(terms.delivery){
          check(code===4);
          const title=key(terms.delivery),vendor=key(terms.recipient);
          keys.push(meta(vendor,false,true),meta(title),meta(ata(title,vendor),true),
            meta(ata(title,clubVault(club),true),true),meta(starterMarker(programId,title),true));
        }
      }
    }
    return new TransactionInstruction({programId,keys,data:Buffer.concat(parts)});
  }
  return {programId,seat,membership,binding,worker,bb,book,network,account,address,receipt,clubVault,setup,instruction};
}
