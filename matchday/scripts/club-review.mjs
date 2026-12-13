import {existsSync} from 'node:fs';
import {openStore} from '../src/local-store.js';

const [file,action,ticket,...words]=process.argv.slice(2);
if(!file || !existsSync(file) || !action)throw Error('Specify an existing playtest SQLite file and a decision or list.');
const store=openStore(file);
try{
  if(action==='list')console.log(JSON.stringify(store.office.queue(),null,2));
  else store.office.resolve(ticket,action,words.join(' '));
}finally{store.close();}
