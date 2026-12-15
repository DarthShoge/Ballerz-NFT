import {DatabaseSync} from 'node:sqlite';
import {PublicKey,Keypair,Transaction} from '@solana/web3.js';
import {TOKEN_PROGRAM_ID} from '@solana/spl-token';
import bs58 from 'bs58';
import {tradingClubs,day,a,b,addr} from './club-office.mjs';
import {treasury} from '../src/treasury.js';
import {hash} from '../src/paid-term.js';
import {reserveQuote} from '../src/club-payroll.js';

const id=()=>addr(Keypair.generate());
export function sign(key,wire){
  const tx=Transaction.from(Buffer.from(wire,'base64'));
  tx.partialSign(key);
  return tx.serialize({requireAllSignatures:false}).toString('base64');
}

// Deterministic account *layouts*, disposable keys. Independent Agave coverage
// runs the same sale with the actual program and no mocked custody accounts.
export function transferOffice(t,{fixture=false,live=false}={}){
  const league=Keypair.generate(),mint=Keypair.generate();
  const cfg={network:'test',genesis:id(),program:id(),league:addr(league),bb:id(),trustees:[id(),id(),id()],maxTotalLamports:6000000};
  const bank=treasury({...cfg,operator:cfg.league,mint:cfg.bb});
  const network={book:String(bank.book),program:cfg.program,mint:cfg.bb};
  const chain=({db,seller,buyer})=>{
    const seat=c=>{
      const {rank,original}=db.prepare('SELECT rank,original FROM founder_entries WHERE club=?').get(c.id);
      return {rank,group:String(new PublicKey(hash(JSON.stringify(['founder-claim',original]))))};
    };
    return {world:{playerMint:mint.publicKey},network,sellerSeat:seat(seller),buyerSeat:seat(buyer)};
  };
  const trade=tradingClubs(t,{chain,start:live?Date.now()-2*day:undefined}),{ctx,seller,buyer,terms,list,market,command,trial,player}=trade;
  if(fixture){
    const cup=ctx.find(b,buyer.id).squad.sheet;
    ctx.office.starters.admin({action:'play',id:cup.fixture});
    ctx.advance(day+1000);
    terms.until=String(ctx.view(a).now+day);
    const deadline=ctx.view(a).now+30000;
    ctx.office.starters.league.assign({id:'transfer-test',sides:[seller.id,buyer.id],deadline,kickoff:deadline+10000},
      {id:'transfer-season',year:1,exits:[]});
  }
  const listing=list();
  command(b,'marketInterest',{...terms,listing});
  const {interest,buyerHandle}=market().listings[0].interests[0];
  command(a,'marketSelect',{...terms,listing,interest,buyer:buyer.id,buyerHandle});
  const db=new DatabaseSync(ctx.file);
  t.after(()=>db.close());
  const now=()=>ctx.view(a).now;
  db.prepare('INSERT INTO world_clock VALUES(1,?)').run(now()-39*day);
  const program=new PublicKey(cfg.program);
  const account=(size,fields,owner=program)=>{
    const data=Buffer.alloc(size);
    for(const [n,k] of Object.entries(fields)){
      if(typeof k==='number')data.writeBigUInt64LE(BigInt(k),+n);
      else new PublicKey(k).toBuffer().copy(data,+n);
    }
    return {data,owner};
  };
  const state=(club,key)=>account(408,{0:1,32:cfg.league,64:club.id,96:cfg.bb,192:addr(key)});
  const seat=(club,s)=>account(144,{0:bank.book,32:club.id,64:s.group,96:s.rank,120:1,128:1});
  const token=(owner,m,n)=>account(165,{0:m,32:owner,64:n,108:1},TOKEN_PROGRAM_ID);
  const from=bank.clubVault(seller.id),to=bank.clubVault(buyer.id);
  const marker=account(144,{0:bank.book,32:seller.id,64:player.mint,96:player.fee});
  const accounts=[state(seller,a),state(buyer,b),seat(seller,trial.sellerSeat),seat(buyer,trial.buyerSeat),
    token(from,player.mint,1),marker,token(to,cfg.bb,500000),token(from,cfg.bb,0)];
  const sent=[];
  const rpc={
    rpcEndpoint:'http://127.0.0.1:8899',getGenesisHash:async()=>cfg.genesis,
    getMultipleAccountsInfoAndContext:async()=>({context:{slot:3},value:[...accounts,account(40,{32:Math.floor(now()/1000)})]}),
    getLatestBlockhash:async()=>({blockhash:id(),lastValidBlockHeight:85}),getFeeForMessage:async()=>({value:15000}),
    getMinimumBalanceForRentExemption:async()=>1000000,getBalance:async()=>99999999,isBlockhashValid:async()=>({value:true}),
    getTransaction:async()=>null,getBlockHeight:async()=>40,getAccountInfo:async()=>marker,
    getSignatureStatuses:async()=>({value:[null]}),
    sendRawTransaction:async wire=>{sent.push(wire);return bs58.encode(Transaction.from(wire).signature);}
  };
  const exchange=()=>ctx.office.exchange;
  const prepare=()=>exchange().prepare(rpc,cfg,listing);
  const review=(key,signed)=>exchange().review(addr(key),listing,signed);
  const approve=key=>review(key,sign(key,review(key).wire));
  const relay=()=>exchange().relay(rpc,cfg,listing,league);
  function finalize(effective){
    const {job}=db.prepare('SELECT job FROM club_sales WHERE listing=?').get(listing);
    const {plan}=JSON.parse(job);
    const tx=Transaction.from(sent[0]),message=tx.compileMessage();
    const at=key=>message.accountKeys.findIndex(k=>k.equals(key));
    const index=i=>at(tx.instructions[2].keys[i].pubkey);
    const signature=tx.signatures.map(s=>bs58.encode(s.signature));
    const postBalances=message.accountKeys.map(()=>10000000);
    const preBalances=postBalances.slice();
    preBalances[0]+=1015000;preBalances[index(10)]-=1000000;
    const tokens=after=>[
      [6,to,cfg.bb,500000-(after?plan.price:0)],[7,from,cfg.bb,0],
      [8,from,plan.mint,after?0:1],[9,to,plan.mint,after?1:0],[13,bank.book,cfg.bb,after?plan.price:0]
    ].map(([i,owner,mint,n])=>({accountIndex:index(i),owner:String(owner),mint,programId:String(TOKEN_PROGRAM_ID),
      uiTokenAmount:{amount:String(n),decimals:0}}));
    const meta={err:null,fee:15000,preBalances,postBalances,preTokenBalances:tokens(false),postTokenBalances:tokens(true)};
    rpc.getTransaction=async()=>({slot:8,transaction:{message,signatures:signature},meta});
    const record=account(144,{0:bank.book,32:buyer.id,64:player.mint,104:1,112:plan.agreement});
    const hold=account(136,{0:to,32:player.mint,64:reserveQuote(plan).wages,72:effective,
      80:plan.end,88:plan.annualBB,104:from});
    rpc.getMultipleAccountsInfoAndContext=async()=>({context:{slot:9},value:[record,hold]});
  }
  return {...trade,db,accounts,exchange,cfg,rpc,league,prepare,review,approve,relay,listing,interest,sent,finalize};
}
