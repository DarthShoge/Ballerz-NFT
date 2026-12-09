import {closeSync,constants,fstatSync,fsyncSync,linkSync,lstatSync,openSync,readFileSync,unlinkSync,writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {Keypair} from '@solana/web3.js';

function filename(dir,name) {
  if (!['payer','northbank','eastport'].includes(name)) throw Error('Unknown rehearsal account.');
  return join(dir,name+'.json');
}
export function readDemoKey(dir,name) {
  const file=filename(dir,name);
  const fd=openSync(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
  try {
    const actual=fstatSync(fd,{bigint:true}),entry=lstatSync(file,{bigint:true});
    if (!actual.isFile() || !entry.isFile() || entry.dev!==actual.dev || entry.ino!==actual.ino || actual.size>8192n)
      throw Error('Expected a regular Devnet key file.');
    try {
      const bytes=JSON.parse(readFileSync(fd,'utf8'));
      if (!Array.isArray(bytes) || bytes.length!==64 || bytes.some(b=>!Number.isInteger(b) || b<0 || b>255)) throw Error();
      return Keypair.fromSecretKey(Uint8Array.from(bytes));
    } catch {throw Error('Invalid Devnet key file. The existing file was preserved.');}
  } finally {closeSync(fd);}
}

export function demoKey(dir,name) {
  try {return readDemoKey(dir,name);} catch (error) {if(error.code!=='ENOENT') throw error;}
  const file=filename(dir,name),temp=file+'.'+randomUUID()+'.tmp';
  const fd=openSync(temp,'wx',0o600);
  try {
    try {
      writeFileSync(fd,JSON.stringify([...Keypair.generate().secretKey]));
      fsyncSync(fd);
    } finally {closeSync(fd);}
    // A reader sees either no key or all of it. A competing publisher cannot replace the winner.
    try {linkSync(temp,file);} catch(error) {if(error.code!=='EEXIST') throw error;}
  } finally {unlinkSync(temp);}
  return readDemoKey(dir,name);
}
