// Separate local test operator. The Matchday web server never reads this key.
import {Connection,Keypair} from '@solana/web3.js';
import {readFileSync,existsSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {openStore} from '../src/local-store.js';

const [file,manifest,id,action,keyFile]=process.argv.slice(2);
if(!file || !existsSync(file) || !manifest || !id)throw Error('Use an existing Matchday database, test manifest, club ID and action.');
const cfg=JSON.parse(readFileSync(manifest,'utf8'));
if(!Number.isInteger(cfg.port) || cfg.port<1 || cfg.port>65535 || cfg.network!=='test')
  throw Error('Select a local test validator.');
const rpc=new Connection('http://127.0.0.1:'+cfg.port,'finalized');
const store=openStore(file);
try{
  const {finance}=store.office;
  if(action==='bind')finance.book.bind(id);
  else if(action==='hold' || action==='release'){
    const {ref,amount}=JSON.parse(readFileSync(0,'utf8'));
    finance.book[action](id,ref,amount);
  }else if(action==='refresh')console.log(await finance.refresh(rpc,cfg,id));
  else if(action==='purchase' || action==='payroll'){
    const input=JSON.parse(readFileSync(0,'utf8'));
    const job=action==='purchase'?await finance.transfer(rpc,cfg,id,input.seller):
      await finance.settlement(rpc,cfg,id,input.revision,input.resale);
    console.log(JSON.stringify({...job,ix:{...job.ix,data:job.ix.data.toString('base64')}}));
  }else if(['settle','watch'].includes(action)){
    const key=Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(keyFile,'utf8'))));
    do{
      const {pendingPayment,position}=await finance.reconcile(rpc,cfg,id,key);
      if(pendingPayment || action==='settle')console.log({pendingPayment,position});
      if(action==='watch')await delay(15000);
    }while(action==='watch');
  }else throw Error('Choose bind, hold, release, refresh, purchase, payroll, settle or watch.');
}finally{store.close();}
