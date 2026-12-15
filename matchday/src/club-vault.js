import {PublicKey,TransactionInstruction,SystemProgram} from '@solana/web3.js';
import {TOKEN_PROGRAM_ID,getAssociatedTokenAddressSync as ata,createAssociatedTokenAccountIdempotentInstruction} from '@solana/spl-token';
import {hash} from './paid-term.js';

const pk=k=>new PublicKey(k);
const bytes=k=>pk(k).toBuffer();
const u64=n=>{
  if(!Number.isSafeInteger(n) || n<0)throw Error('Invalid unsigned club amount.');
  const b=Buffer.alloc(8);b.writeBigUInt64LE(BigInt(n));return b;
};
export const starterMarker=(program,mint)=>PublicKey.findProgramAddressSync([Buffer.from('starter'),bytes(mint)],pk(program))[0];
export function decodeStarterMarker(raw){
  const d=Buffer.from(raw);
  if(d.length!==144)throw Error('Unexpected grant marker.');
  const key=i=>String(pk(d.subarray(i,i+32)));
  const grant=Number(d.readBigUInt64LE(96)),sales=Number(d.readBigUInt64LE(104));
  const agreement=key(112)===String(PublicKey.default)?null:key(112);
  if(!Number.isSafeInteger(sales) || (sales===0?![200000,250000,1000000].includes(grant) || agreement:grant!==0 || !agreement))
    throw Error('Invalid grant marker.');
  return {book:key(0),club:key(32),mint:key(64),grant,sales,agreement};
}
export function decodeClub(raw){
  const b=Buffer.from(raw);
  if(b.length!==408)throw Error('Unexpected club state.');
  const r={};
  for(const [i,k] of ['rev','due','price','expiry'].entries()){
    r[k]=Number(b.readBigUInt64LE(i*8));
    if(!Number.isSafeInteger(r[k]))throw Error('Unsafe club value.');
  }
  for(const [i,k] of ['league','id','bb','nameHash','metadata','owner','guardian','next','title','manager','coach'].entries()){
    const key=pk(b.subarray(32+i*32,64+i*32));
    r[k]=key.equals(PublicKey.default)?null:String(key);
  }
  for(const [i,k] of ['reserved','committed','arrears'].entries()){
    r[k]=Number(b.readBigUInt64LE(384+i*8));
    if(!Number.isSafeInteger(r[k]))throw Error('Unsafe club balance.');
  }
  return r;
}
export function clubMetadata({id,name,handle}){
  return hash(JSON.stringify(['ballerz:club:v1',id,name,handle]));
}
export function clubVault({program,league,bb},id){
  const programId=pk(program);
  const derive=(kind,key)=>PublicKey.findProgramAddressSync([Buffer.from(kind),bytes(league),bytes(key)],programId)[0];
  const address=derive('club',id);
  const vault=mint=>ata(pk(mint),address,true);
  const treasury=vault(bb);
  const wage=revision=>PublicKey.findProgramAddressSync([Buffer.from('wage'),address.toBuffer(),u64(revision)],programId)[0];
  const setup=mint=>createAssociatedTokenAccountIdempotentInstruction(pk(league),vault(mint),address,pk(mint));
  function instruction(op,s,actor,p={}){
    const account=(key,isWritable=false,isSigner=false)=>({pubkey:pk(key),isWritable,isSigner});
    const write=key=>account(key,true);
    function ix(code,more,...parts){
      return new TransactionInstruction({programId,keys:[write(address),account(league,true,true),
        account(actor,false,true),account(SystemProgram.programId),account(TOKEN_PROGRAM_ID),...more],
        data:Buffer.concat([Buffer.of(code),u64(s?.rev??0),...parts])});
    }
    if(op==='register'||op==='rename'){
      if(!p.name || !p.handle)throw Error('Registry approval required.');
      const h=hash('ballerz:handle:v1:'+p.handle),meta=clubMetadata({id:String(pk(id)),name:p.name,handle:p.handle});
      const claim=write(derive('name',h));
      return op==='register'?ix(0,[claim,account(bb)],bytes(id),h,meta):ix(1,[claim,write(derive('name',s.nameHash))],h,meta);
    }
    switch(op){
      case 'manager':case 'coach':case 'guardian':
        return ix({guardian:2,manager:9,coach:10}[op],[],bytes(p.wallet??PublicKey.default));
      case 'recover':return ix(3,[],bytes(p.wallet));
      case 'challenge':return ix(4,[]);
      case 'finish':return ix(5,[]);
      case 'handover':return ix(6,[account(p.wallet,false,true)]);
      case 'list':return ix(7,[account(p.mint),write(vault(p.mint)),account(starterMarker(program,p.mint))],u64(p.price),u64(p.expiry));
      case 'buy':{
        const buyer=clubVault({program,league,bb},p.buyer.id);
        return ix(8,[write(buyer.address),write(buyer.treasury),write(treasury),write(vault(s.title)),
          write(buyer.vault(s.title)),write(buyer.wage(p.buyer.rev)),account(starterMarker(program,s.title))],u64(p.buyer.rev),u64(s.price),bytes(s.title),
          u64(p.annualBB),u64(p.end),u64(p.quoted));
      }
      case 'founderTrade':{
        const buyer=clubVault({program,league,bb},p.buyer.id);
        const seat=k=>PublicKey.findProgramAddressSync([Buffer.from('founder'),bytes(p.book),bytes(k)],programId)[0];
        if(s.id!==String(pk(id)) || s.owner===p.buyer.owner || p.buyer.owner!==String(pk(actor)) ||
           s.price || [s,p.buyer].some(c=>c.due || c.league!==String(pk(league)) || c.bb!==String(pk(bb))) ||
           p.buyer.arrears || p.price<=0 || p.price+p.annualBB>Number.MAX_SAFE_INTEGER ||
           p.annualBB<3000 || p.annualBB>40000 || p.expiry<=p.quoted || p.expiry>p.quoted+120 ||
           p.end<=p.quoted || p.end-p.quoted>52*86400 || pk(p.agreement).equals(PublicKey.default))
          throw Error('Review both clubs and current transfer terms.');
        return ix(15,[write(buyer.address),write(buyer.treasury),write(treasury),write(vault(p.mint)),
          write(buyer.vault(p.mint)),write(buyer.wage(p.buyer.rev)),write(starterMarker(program,p.mint)),
          account(s.owner,false,true),write(ata(pk(bb),pk(p.book),true)),account(seat(id)),account(seat(p.buyer.id))],
          u64(p.buyer.rev),u64(p.price),bytes(p.mint),u64(p.annualBB),u64(p.end),u64(p.quoted),
          u64(p.grant),u64(p.expiry),bytes(p.agreement),u64(p.sellerVersion),u64(p.buyerVersion));
      }
      case 'withdraw':return ix(12,[write(treasury),write(ata(pk(bb),pk(s.owner)))],
        u64(p.amount),u64(p.balance),u64(p.expires));
      case 'checkpoint':return ix(13,[],u64(p.committed),u64(p.arrears));
      case 'settle':return ix(14,[write(wage(p.revision)),write(treasury),write(ata(pk(bb),pk(league))),account(vault(p.mint))],
        u64(p.revision),u64(p.earned));
      case 'cancel':return ix(11,[]);
      default:throw Error('Unknown custody operation.');
    }
  }
  return {programId,address,treasury,vault,setup,wage,instruction};
}
