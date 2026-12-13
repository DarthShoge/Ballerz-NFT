// Trusted local operator tool. No signing keys, external RPC endpoints or payment submissions.
import {Connection} from '@solana/web3.js';
import {readFileSync,existsSync} from 'node:fs';
import {openStore} from '../src/local-store.js';
import {reconcile} from '../src/treasury-journal.js';

const [file,config]=process.argv.slice(2);
if(!file||!config||!existsSync(file))throw Error('Provide an existing Matchday SQLite file and an audit manifest.');
const {port,manifest,opening}=JSON.parse(readFileSync(config,'utf8'));
if(!Number.isInteger(port)||port<1||port>65535||manifest.network!=='test')throw Error('Local test validator required.');
const rpc=new Connection('http://127.0.0.1:'+port,'finalized');
const store=openStore(file);
try{
  const state=store.treasury.ledger('test');
  const summary=await reconcile(rpc,manifest,state,opening);
  console.log(JSON.stringify({currency:'test BB',solUnit:'lamports',...summary,balances:[...state.pools.values()]},null,2));
}finally{store.close();}
