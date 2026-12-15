import {Keypair} from '@solana/web3.js';
import {clubWorld} from './club-world.mjs';
import {treasury,poolState,obligation} from '../src/treasury.js';

export const freshId=()=>String(Keypair.generate().publicKey);
export function treasuryWorld(initial,epoch,teams){
  const world=clubWorld(epoch,initial,teams);
  const {league,svm,cfg,a,send,seller}=world;
  const board=Array.from({length:3},()=>Keypair.generate());
  const manifest={program:cfg.program,mint:cfg.bb,operator:league.publicKey,trustees:board.map(k=>k.publicKey),network:'test'};
  const bank=treasury(manifest);
  const approvals=manifest.trustees.slice(0,2),signers=board.slice(0,2);
  const first=freshId(),other=freshId();
  const base={source:'initial',purpose:'appearance',unit:8000,amount:24000,recipient:seller.address,club:seller.read().id,funder:a.publicKey};
  const ix=bank.instruction;
  const open=(id=first,patch={})=>ix('open',id,{...base,...patch},approvals);
  const create=(id=first,patch={})=>send([bank.setup(id),open(id,patch)],[a,...signers]);
  const pool=id=>poolState(svm.getAccount(bank.address(id)).data);
  const record=ref=>obligation(svm.getAccount(bank.receipt(ref)).data);
  const balance=id=>world.amount(bank.account(bank.address(id)));
  return {...world,bank,manifest,board,signers,approvals,first,other,base,open,create,ix,pool,record,balance};
}
