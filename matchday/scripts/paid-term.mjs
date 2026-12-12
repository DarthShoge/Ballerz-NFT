import {readFileSync} from 'node:fs';
import {Keypair} from '@solana/web3.js';
import {openLoanDesk} from '../src/loan-desk.js';

const [config,action,file,keyfile]=process.argv.slice(2);
if(!config || !['prepare','submit','recover','discard','pool','setup'].includes(action))
  throw Error('Use paid-term.mjs operator.json setup mint league-key.json | prepare request.json | submit id league-key.json | recover id | discard id | pool');
const desk=openLoanDesk(config);
try{
  const input=action==='prepare'?JSON.parse(readFileSync(file,'utf8')):file;
  const signer=['submit','setup'].includes(action)?Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(keyfile,'utf8')))):undefined;
  console.log(JSON.stringify(await desk.paid[action](input,signer)));
}finally{desk.close();}
