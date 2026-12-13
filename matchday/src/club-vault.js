import {PublicKey,TransactionInstruction,SystemProgram} from '@solana/web3.js';
import {TOKEN_PROGRAM_ID,getAssociatedTokenAddressSync as ata,createAssociatedTokenAccountIdempotentInstruction} from '@solana/spl-token';
import {hash} from './paid-term.js';

const pk=k=>new PublicKey(k);
const bytes=k=>pk(k).toBuffer();
const u64=n=>{
  if(!Number.isSafeInteger(n) || n<0)throw Error('Invalid unsigned club amount.');
  const b=Buffer.alloc(8);b.writeBigUInt64LE(BigInt(n));return b;
};
export function decodeClub(raw){
  const b=Buffer.from(raw);
  if(b.length!==384)throw Error('Unexpected club state.');
  const r={};
  for(const [i,k] of ['rev','due','price','expiry'].entries()){
    r[k]=Number(b.readBigUInt64LE(i*8));
    if(!Number.isSafeInteger(r[k]))throw Error('Unsafe club value.');
  }
  for(const [i,k] of ['league','id','bb','nameHash','metadata','owner','guardian','next','title','manager','coach'].entries()){
    const key=pk(b.subarray(32+i*32,64+i*32));
    r[k]=key.equals(PublicKey.default)?null:String(key);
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
      case 'list':return ix(7,[account(p.mint),write(vault(p.mint))],u64(p.price),u64(p.expiry));
      case 'buy':{
        const buyer=clubVault({program,league,bb},p.buyer.id);
        return ix(8,[write(buyer.address),write(buyer.treasury),write(treasury),write(vault(s.title)),
          write(buyer.vault(s.title))],u64(p.buyer.rev),u64(s.price),bytes(s.title));
      }
      case 'cancel':return ix(11,[]);
      default:throw Error('Unknown custody operation.');
    }
  }
  return {address,treasury,vault,setup,instruction};
}
