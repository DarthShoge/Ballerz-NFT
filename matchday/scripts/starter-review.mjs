// Private league operator only. Never expose these commands through the manager API.
import {readFileSync,existsSync} from 'node:fs';
import {openStore} from '../src/local-store.js';
const file=process.argv[2];
if(!file || !existsSync(file))throw Error('Select an existing Matchday database.');
const store=openStore(file);
try{
  const result=store.office.starters.admin(JSON.parse(readFileSync(0,'utf8')));
  console.log(JSON.stringify(result??{ok:true}));
}finally{store.close();}
