// Trusted operator only. Read opaque tokens via stdin, never command-line arguments or browser input.
import {existsSync,readFileSync} from 'node:fs';
import {openStore} from '../src/local-store.js';
const file=process.argv[2];
if(!file || !existsSync(file))throw Error('Select an existing Matchday SQLite file.');
const store=openStore(file);
try{
  const result=store.office.admission.admin(JSON.parse(readFileSync(0,'utf8')));
  console.log(JSON.stringify(result??{ok:true},null,2));
}finally{store.close();}
