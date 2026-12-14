// Run outside HTTP. The pilot accepts only an explicitly pinned loopback validator.
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {Keypair,Connection,PublicKey} from '@solana/web3.js';
import {prospectOperator,verifyProspect} from '../src/prospect-chain.js';
import {openStore} from '../src/local-store.js';

const [action,file,id]=process.argv.slice(2);
const config=JSON.parse(readFileSync(file,'utf8'));
if(!/^http:\/\/127\.0\.0\.1:[0-9]{1,5}$/.test(config.rpc) || !config.genesis ||
    !['issue','anchor','verify'].includes(action))throw Error('Supply a pinned local test validator and operation.');
const rpc=new Connection(config.rpc,'finalized');
if(await rpc.getGenesisHash()!==config.genesis)throw Error('Check the local validator genesis.');
const input=()=>JSON.parse(readFileSync(0,'utf8'));
if(action==='verify'){
  console.log(JSON.stringify(await verifyProspect(rpc,input(),new PublicKey(config.authority))));
}else{
  const key=Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(config.keyFile,'utf8'))));
  if(String(key.publicKey)!==config.authority)throw Error('Incorrect test issuer.');
  openStore(config.fixtureDb).close();
  const db=new DatabaseSync(config.fixtureDb);
  try{
    const operator=prospectOperator(db,rpc,key,config.genesis);
    const result=action==='issue'?await operator.issue(id,input()):await operator.anchor(id);
    console.log(JSON.stringify(result));
  }finally{db.close();}
}
