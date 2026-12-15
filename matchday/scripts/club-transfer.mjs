// Separate, bounded local operator. Never import this module from the server.
import {Connection,Keypair} from '@solana/web3.js';
import {readFileSync,realpathSync,statSync} from 'node:fs';
import {relative,isAbsolute,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {openStore} from '../src/local-store.js';
import {validator} from '../src/club-transfer-snapshot.js';

const requireValid=ok=>{if(!ok)throw Error('Check the local test manifest, command and sponsor.');};
export function localOperator(cfg,keyFile){
  requireValid(cfg.network==='test' && Number.isInteger(cfg.port) && cfg.port>0 && cfg.port<=65535 &&
    Number.isSafeInteger(cfg.maxTotalLamports) && cfg.maxTotalLamports>0);
  const rpc=new Connection('http://127.0.0.1:'+cfg.port,{commitment:'finalized',
    fetch:(url,options)=>fetch(url,{...options,redirect:'error',signal:AbortSignal.timeout(8000)}),
    disableRetryOnRateLimit:true});
  if(!keyFile)return {rpc};
  const file=realpathSync(keyFile);
  const path=relative(realpathSync(new URL('../public/',import.meta.url)),file);
  requireValid((isAbsolute(path) || path.startsWith('..'+sep)) && statSync(file).isFile() && statSync(file).size<=4096);
  const bytes=JSON.parse(readFileSync(file,'utf8'));
  requireValid(Array.isArray(bytes) && bytes.length===64 && bytes.every(b=>Number.isInteger(b) && b>=0 && b<256));
  const key=Keypair.fromSecretKey(Uint8Array.from(bytes));
  requireValid(String(key.publicKey)===cfg.league);
  return {rpc,key};
}

export async function operate(exchange,{rpc,cfg,listing,key,action},report=console.log,pause=delay){
  requireValid(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(listing));
  requireValid(['prepare','status','relay','watch','reconcile'].includes(action));
  requireValid(['relay','watch'].includes(action)?String(key?.publicKey)===cfg.league:!key);
  await validator(rpc,cfg);
  if(action==='reconcile')return exchange.reconcile(rpc,cfg,listing);
  if(action==='relay')return exchange.relay(rpc,cfg,listing,key);
  if(action==='status')return exchange.progress(listing);
  const agreement=await exchange.prepare(rpc,cfg,listing);
  const first=exchange.progress(listing);
  requireValid(first.agreement===agreement);
  if(action==='prepare')return first;
  // Follow one exact blockhash. Never roll to another quote, buyer or listing.
  report(first);
  for(let i=0;i<75;i++){
    const current=exchange.progress(listing);
    requireValid(current.agreement===agreement && current.blockhash===first.blockhash);
    if(current.state==='ready'){
      const sent=await exchange.relay(rpc,cfg,listing,key,first);
      report({signature:sent.signature,state:sent.state});
      for(let j=0;j<35 && sent.state==='pending';j++){
        await pause(1000);
        const result=await exchange.reconcile(rpc,cfg,listing);
        requireValid(result?.signature===sent.signature);
        if(result.state!=='pending')return result;
      }
      return sent;
    }
    await pause(1000);
  }
  throw Error('Watch ended without both approvals.');
}

async function main([file,manifest,listing,action,keyFile,...rest]){
  requireValid(!rest.length && statSync(file).isFile() && statSync(manifest).isFile());
  const cfg=JSON.parse(readFileSync(manifest,'utf8'));
  const {rpc,key}=localOperator(cfg,keyFile);
  const store=openStore(file);
  try{
    const result=await operate(store.office.exchange,{rpc,cfg,listing,action,key});
    if(result?.signature)console.log({state:result.state,signature:result.signature});
    else console.log(result??'No pending transaction.');
  }finally{store.close();}
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  main(process.argv.slice(2)).catch(()=>{
    console.error('Local transfer stopped. Check status or reconcile the same listing before retrying. Use an existing test database, manifest, listing, action and only for watch or relay a disposable sponsor key file.');
    process.exitCode=1;
  });
}
