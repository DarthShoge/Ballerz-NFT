import {PublicKey} from '@solana/web3.js';
import {createAssociatedTokenAccountIdempotentInstruction as setup,createTransferInstruction} from '@solana/spl-token';
import {hash} from '../src/paid-term.js';
import {starterMarker,decodeStarterMarker} from '../src/club-vault.js';
import {treasuryWorld,freshId} from './treasury-world.mjs';

export function saleWorld(epoch=1700000000,prepare=true,teams={}){
  const w=treasuryWorld(12000000,epoch,teams);
  const {bank,svm,send,create,first,a,b,buyer,seller,ix,caller,mintToken,cfg}=w;
  const vendor=caller.publicKey;
  const mint=mintToken([[caller,1]]);
  send([setup(bank.worker,bank.account(vendor),vendor,bank.bb),seller.setup(mint),
    createTransferInstruction(bank.account(a.publicKey),buyer.treasury,a.publicKey,500000)],[a]);
  const recovery=bank.account(bank.book);
  if(prepare)send([setup(bank.worker,recovery,bank.book,bank.bb),buyer.setup(mint)]);
  create(first,{purpose:'founderStarter',recipient:vendor,amount:250000,unit:250000});
  function activate(team,key,{rank,group=freshId()}){
    const member={club:team.read().id,group,owner:key.publicKey,rank,version:0,revision:team.read().rev};
    send(bank.membership('activate',member),[key]);
    return {...member,version:1};
  }
  const founder=activate(seller,a,teams.seller??{rank:1}),otherFounder=activate(buyer,b,teams.buyer??{rank:2});
  const reference=new PublicKey(hash(JSON.stringify(['founder-product',founder.club,'founderStarter',String(mint)])));
  send(['reserve','accrue','pay'].map(action=>ix(action,first,{reference,amount:250000,recipient:vendor,founder,
    ...(action==='pay'&&{delivery:mint})})),[a,caller]);
  const marker=starterMarker(cfg.program,mint);
  const readMarker=()=>decodeStarterMarker(svm.getAccount(marker).data);
  const terms={...cfg,seller:seller.read(),buyer:buyer.read(),book:bank.book,mint,price:150000,grant:250000,sales:0,
    annualBB:3000,quoted:epoch,end:epoch+13*86400,expiry:epoch+120,agreement:freshId(),sellerVersion:1,buyerVersion:1};
  const trade=patch=>seller.instruction('founderTrade',terms.seller,b.publicKey,{...terms,...patch});
  return {...w,founder,otherFounder,playerMint:mint,recovery,marker,readMarker,terms,trade};
}
