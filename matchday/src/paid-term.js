import {createHash} from 'node:crypto';
import {PublicKey,SystemProgram,TransactionInstruction} from '@solana/web3.js';
import {getAssociatedTokenAddressSync,TOKEN_PROGRAM_ID,createAssociatedTokenAccountIdempotentInstruction} from '@solana/spl-token';

export const DAY=86400,YEAR=52*DAY;
export const hash=data=>createHash('sha256').update(data).digest();
export const identity=(kind,id)=>hash(JSON.stringify(['ballerz:term:v1',kind,id]));
const bytes=k=>new PublicKey(k).toBuffer();
const key=(b,i)=>new PublicKey(b.subarray(i,i+32)).toBase58();
function valid(n){
  if (!Number.isSafeInteger(n) || n<0) throw Error('Unsafe term amount or timestamp.');
  return n;
}
function u64(n){const b=Buffer.alloc(8);b.writeBigUInt64LE(BigInt(valid(n)));return b;}
export function decodeTerm(raw){
  const b=Buffer.from(raw),n=i=>valid(Number(b.readBigUInt64LE(i)));
  if (b.length!==656 || ![1,2,3].includes(n(8))) throw Error('Invalid paid term.');
  return {rev:n(0),mode:['','active','open','waiting'][n(8)],end:n(16),price:n(24),held:n(32),close:n(40),
    lockedUntil:n(48),grant:n(56),excludedUntil:n(64),start:n(72),mint:key(b,80),bb:key(b,112),league:key(b,144),
    payroll:key(b,176),manager:key(b,208),club:key(b,240),group:key(b,272),proof:key(b,304),commit:key(b,336),
    recovery:key(b,624),bids:[368,496].map(i=>key(b,i)===PublicKey.default.toBase58()?null:
      {manager:key(b,i),club:key(b,i+32),group:key(b,i+64),role:key(b,i+96)})};
}
export function claimTerms(end,start,price){
  if(start<end) throw Error('Contract is still active.');
  const next=end+(Math.floor((start-end+4*DAY)/YEAR)+1)*YEAR;
  return {next,amount:valid(Number((BigInt(price)*BigInt(Math.ceil((next-start)/DAY))+51n)/52n))};
}
export function verifyDraw(commit,seed,bids,mask){
  if (seed.length!==32 || !hash(seed).equals(bytes(commit)) || !Number.isInteger(mask) || mask<0 || mask>3 ||
      bids.some((b,i)=>!b && (mask&(1<<i)))) throw Error('Bad draw evidence.');
  const eligible=bids.filter((b,i)=>b && mask&(1<<i)).sort((a,b)=>bytes(a.club).compare(bytes(b.club)));
  return eligible.length?eligible[seed[0]%eligible.length]:null;
}
export function paidTerm({program,mint,bb,league,payroll,recovery}){
  const programId=new PublicKey(program),nft=new PublicKey(mint),currency=new PublicKey(bb);
  const operator=new PublicKey(league),pay=new PublicKey(payroll);
  const derive=(label,...seeds)=>PublicKey.findProgramAddressSync([Buffer.from(label),...seeds],programId)[0];
  const term=derive('term',bytes(nft)),treasury=derive('treasury',bytes(nft));
  const limit=(kind,id)=>derive('limit',bytes(operator),bytes(currency),Buffer.of(kind),bytes(id));
  const ata=(m,w)=>getAssociatedTokenAddressSync(m,new PublicKey(w),true);
  const vault=ata(nft,term),pool=ata(nft,treasury),funds=ata(currency,term),reserve=ata(currency,pay);
  const meta=(k,isWritable=true,isSigner=false)=>({pubkey:new PublicKey(k),isSigner,isWritable});
  const signer=k=>meta(k,false,true);
  const slots=b=>[meta(limit(0,b.club)),meta(limit(1,b.group))];
  function instruction(action,s={},p={}){
    const rev=s.rev??0,manager=p.manager??s.manager;
    const ownerBB=()=>meta(ata(currency,s.manager));
    function ix(op,extra,...args){
      return new TransactionInstruction({programId,keys:[meta(term),meta(operator,true,true),meta(nft,false),meta(TOKEN_PROGRAM_ID,false),
        meta(SystemProgram.programId,false),...extra],data:Buffer.concat([Buffer.of(op),u64(rev),...args])});
    }
    switch(action){
      case 'enrol':return ix(0,[signer(manager),meta(currency,false),meta(ata(nft,manager)),meta(vault),meta(funds),meta(pool)],
        u64(p.end),u64(p.grant),bytes(p.club),bytes(p.group),bytes(pay),bytes(recovery));
      case 'quote':return ix(1,[meta(funds),ownerBB()],u64(p.price),bytes(p.proof),bytes(p.commit));
      case 'approve':return ix(2,[signer(manager),ownerBB(),meta(funds)],u64(p.amount),u64(s.end));
      case 'settle':return ix(3,[meta(funds),meta(reserve),ownerBB(),meta(vault),meta(pool)],Buffer.of(p.refused?1:0));
      case 'claim':return ix(4,[signer(manager),meta(ata(currency,manager)),meta(funds),...slots(p)],
        bytes(p.club),bytes(p.group),bytes(p.role),bytes(p.commit??s.commit),u64(p.amount));
      case 'withdraw':return ix(5,[signer(manager),meta(ata(currency,manager)),meta(funds),
        ...slots(s.bids.find(b=>b?.manager===String(manager)))]);
      case 'draw':return ix(6,[meta(funds),meta(reserve),meta(treasury,false),meta(pool),meta(vault),
        ...s.bids.filter(Boolean).flatMap(b=>[meta(ata(currency,b.manager)),...slots(b)])],bytes(p.seed),Buffer.of(p.mask));
      case 'sale':return ix(7,[signer(s.manager),signer(manager),meta(ata(currency,manager)),meta(ata(currency,recovery)),
        ownerBB(),meta(reserve),meta(vault)],u64(p.sale),u64(p.wages),bytes(p.club),bytes(p.group),bytes(p.review));
      default:throw Error('Unknown term action.');
    }
  }
  function setup(payer,managers=[]){
    return [[nft,term],[nft,treasury],[currency,term],[currency,pay],[currency,new PublicKey(recovery)],...managers.map(m=>[currency,new PublicKey(m)])]
      .map(([m,w])=>createAssociatedTokenAccountIdempotentInstruction(payer,ata(m,w),w,m));
  }
  return {programId,term,treasury,vault,pool,funds,reserve,instruction,setup,limit};
}
