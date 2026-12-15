import {DatabaseSync} from 'node:sqlite';
import {PublicKey,Keypair,Transaction} from '@solana/web3.js';
import {TOKEN_PROGRAM_ID} from '@solana/spl-token';
import bs58 from 'bs58';
import {tradingClubs,day,a,b,addr} from './club-office.mjs';
import {treasury} from '../src/treasury.js';
import {hash} from '../src/paid-term.js';

const id=()=>addr(Keypair.generate());
export function sign(key,wire){
  const tx=Transaction.from(Buffer.from(wire,'base64'));
  tx.partialSign(key);
  return tx.serialize({requireAllSignatures:false}).toString('base64');
}

// Deterministic account *layouts*, disposable keys. Independent Agave coverage
// runs the same sale with the actual program and no mocked custody accounts.
export function transferOffice(t){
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
  const trade=tradingClubs(t,{chain}),{ctx,seller,buyer,terms,list,market,command,trial,player}=trade;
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
  return {...trade,db,accounts,exchange,cfg,rpc,league,prepare,review,approve,relay,listing,interest,sent};
}
