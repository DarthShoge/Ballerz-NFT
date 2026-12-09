import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readdirSync,readFileSync,rmSync,statSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {demoKey,readDemoKey} from '../scripts/devnet-demo-key.mjs';

const dir=t=>{const d=mkdtempSync(join(tmpdir(),'ballerz-disposable-'));t.after(()=>rmSync(d,{recursive:true,force:true}));return d;};
test('competing rehearsal processes return one persistent public identity',async t=>{
  const d=dir(t),module=new URL('../scripts/devnet-demo-key.mjs',import.meta.url).href;
  const script='import {demoKey} from '+JSON.stringify(module)+'; console.log(demoKey(process.argv[1],"payer").publicKey.toBase58())';
  const results=await Promise.all(Array.from({length:4},()=>promisify(execFile)(process.execPath,['--input-type=module','-e',script,d])));
  const expected=readDemoKey(d,'payer').publicKey.toBase58();
  assert.ok(results.every(r=>r.stdout.trim()===expected));
  assert.deepEqual(readdirSync(d),['payer.json']);
  if (process.platform!=='win32') assert.equal(statSync(join(d,'payer.json')).mode&0o077,0);
});
test('a missing read-only key and a malformed existing key never cause replacement',t=>{
  const d=dir(t),file=join(d,'eastport.json');
  assert.throws(()=>readDemoKey(d,'eastport'),{code:'ENOENT'});
  writeFileSync(file,'invalid-rehearsal-data');
  assert.throws(()=>demoKey(d,'eastport'),{message:'Invalid Devnet key file. The existing file was preserved.'});
  assert.equal(readFileSync(file,'utf8'),'invalid-rehearsal-data');
  assert.throws(()=>demoKey(d,'other'),/Unknown rehearsal account/);
  if (process.platform!=='win32') {
    symlinkSync(file,join(d,'northbank.json'));
    assert.throws(()=>demoKey(d,'northbank'));
  }
});
