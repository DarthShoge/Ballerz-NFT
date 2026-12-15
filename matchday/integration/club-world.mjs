import {Keypair,PublicKey} from '@solana/web3.js';
import {createTransferInstruction,getAssociatedTokenAddressSync as ata} from '@solana/spl-token';
import {clubVault,decodeClub} from '../src/club-vault.js';
import {termWorld} from './term-world.mjs';

export function clubWorld(epoch=1700000000,initial,teams={}){
  const world=termWorld(epoch,initial,teams),{svm,a,b,bb,league,programs,send}=world;
  const program=Keypair.generate().publicKey;
  programs.push([program,process.env.CLUB_PROGRAM]);
  svm.addProgramFromFile(program,process.env.CLUB_PROGRAM);
  const cfg={program,league:league.publicKey,bb};
  const [guardian,next,coach,manager]=Array.from({length:4},()=>Keypair.generate());
  function club(owner,handle,id=Keypair.generate().publicKey,create=true){
    const api=clubVault(cfg,id);
    const read=()=>decodeClub(svm.getAccount(api.address).data);
    const register=api.instruction('register',null,owner.publicKey,{name:handle,handle});
    const ix=(op,key,p)=>api.instruction(op,read(),key.publicKey,p);
    if(create)send([register,api.setup(bb)],[owner]);
    return {...api,ix,read,register};
  }
  const seller=club(a,'hillside',teams.seller?.id),buyer=club(b,'lakeside',teams.buyer?.id);
  const mint=new PublicKey(world.title(false).market.mint);
  send([seller.setup(mint),buyer.setup(mint),createTransferInstruction(ata(mint,a.publicKey),seller.vault(mint),a.publicKey,1),
    createTransferInstruction(ata(bb,b.publicKey),buyer.treasury,b.publicKey,4000)],[a,b]);
  const list=(key=a,expiry=epoch+432000)=>seller.ix('list',key,{mint,expiry,price:2500});
  const buy=(patch={})=>seller.ix('buy',b,{buyer:buyer.read(),annualBB:3000,quoted:epoch,end:epoch+13*86400,...patch});
  return {...world,epoch,guardian,next,coach,manager,seller,buyer,club,mint,list,buy,cfg};
}
