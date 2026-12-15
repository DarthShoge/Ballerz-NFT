import {DEVNET_GENESIS} from './devnet-settlement.js';
import {PublicKey,SYSVAR_CLOCK_PUBKEY} from '@solana/web3.js';
import {treasury,founderState} from './treasury.js';
import {clubVault,decodeClub,decodeStarterMarker,starterMarker} from './club-vault.js';
import {tokens} from './club-finance.js';
import {money} from './club-payroll.js';
import {hash} from './paid-term.js';
import {requireClub as check} from './club-names.js';

const pub=k=>String(new PublicKey(k));
export async function validator(rpc,manifest){
  const {network,genesis,program,league,bb,trustees}=manifest;
  const publicNetworks=[DEVNET_GENESIS,'5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2dQ','4uhcVJyU9pJkvQyS88uRDiswHXSCkY3zQawwpjk2NsNY'];
  check(network==='test' && !publicNetworks.includes(genesis) && /^http:\/\/127\.0\.0\.1:[0-9]{1,5}\/?$/.test(rpc.rpcEndpoint) &&
    [program,league,bb,...trustees].every(k=>typeof k==='string' && pub(k)===k) &&
    /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(genesis) && await rpc.getGenesisHash()===genesis,
    'Use the pinned local test validator.');
  const bank=treasury({program,operator:league,mint:bb,network,trustees});
  return {bank,cfg:{network,genesis,program,league,bb,book:String(bank.book)}};
}

export async function transferSnapshot(rpc,manifest,deal,minContextSlot=0){
  const {cfg,bank}=await validator(rpc,manifest);
  const [seller,buyer]=[deal.seller,deal.buyer].map(c=>clubVault(cfg,c.id));
  const mint=deal.terms.mint;
  const {context,value}=await rpc.getMultipleAccountsInfoAndContext([
    seller.address,buyer.address,bank.seat(deal.seller.id),bank.seat(deal.buyer.id),seller.vault(mint),
    starterMarker(cfg.program,mint),buyer.treasury,seller.treasury,SYSVAR_CLOCK_PUBKEY
  ],{commitment:'finalized',minContextSlot});
  const data=i=>{
    check(value[i]?.owner.equals(seller.programId),'Missing custody or membership record.');
    return value[i].data;
  };
  const states=[decodeClub(data(0)),decodeClub(data(1))];
  const seats=[founderState(data(2)),founderState(data(3))];
  const mark=decodeStarterMarker(data(5));
  check(mark.book===cfg.book && mark.mint===mint && mark.club===deal.seller.id &&
    mark.sales===deal.sales && mark.grant===Number(deal.terms.grant) && tokens(value[4],seller.address,new PublicKey(mint))===1,
    'Reconcile current title and grant before settlement.');
  check(seats[0].group!==seats[1].group && deal.seller.group!==deal.buyer.group);
  const keys=c=>[c.owner,c.guardian,c.manager,c.coach].filter(Boolean);
  check(!keys(states[0]).some(k=>keys(states[1]).includes(k)));
  for(const [i,party] of [deal.seller,deal.buyer].entries()){
    const s=states[i];
    check(s.id===party.id && s.owner===party.owner && s.bb===cfg.bb && s.league===cfg.league && !s.due);
  }
  tokens(value[7],seller.address,bank.bb);
  const balance=tokens(value[6],buyer.address,bank.bb);
  const timestamp=Number(value[8].data.readBigInt64LE(32));
  check(money(timestamp) && money(context.slot) && context.slot>=minContextSlot);
  return {cfg,bank,states,seats,mark,balance,timestamp,slot:context.slot};
}

export const transferAgreement=(cfg,deal)=>
  String(new PublicKey(hash(JSON.stringify(['ballerz:founder-sale:v1',cfg,deal]))));

export function transferPlan(fresh,deal,admission,finance,quoted,now){
  const {cfg,bank,states:[seller,buyer],seats:[from,to],mark,balance,timestamp}=fresh;
  const {terms}=deal;
  admission.tradeSeat(bank,seller,from);
  admission.tradeSeat(bank,buyer,to);
  finance.pin(cfg);
  const price=Number(terms.price),mint=terms.mint;
  finance.book.openingRate(deal,cfg,quoted);
  const {annualBB,end}=finance.book.purchase({...seller,title:mint,price},buyer,balance,quoted);
  const expiry=Math.min(quoted+60,Math.floor(Number(terms.until)/1000),end);
  check(annualBB===Number(terms.wage) && timestamp>=quoted && timestamp<expiry &&
    Math.abs(timestamp-now/1000)<45 && now<expiry*1000,'Refresh the wage year or transfer window.');
  const agreement=transferAgreement(cfg,deal);
  return {...cfg,seller,buyer,mint,price,grant:mark.grant,sales:mark.sales,annualBB,quoted,end,expiry,agreement,
    sellerVersion:from.version,buyerVersion:to.version};
}
