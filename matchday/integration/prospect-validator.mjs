import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {randomInt} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {chromium} from 'playwright';
import {Connection,PublicKey,Keypair} from '@solana/web3.js';
import {getMint,TOKEN_PROGRAM_ID,ASSOCIATED_TOKEN_PROGRAM_ID} from '@solana/spl-token';
import {ed25519} from '@noble/curves/ed25519';
import {walletLogin} from './wallet-login.mjs';
import {field,match,sample} from './scout-fixtures.mjs';
import {prospectOperator,verifyProspect} from '../src/prospect-chain.js';
import {openStore} from '../src/local-store.js';
import {GAME_YEAR_MS} from '../src/world-clock.js';

test('S13 finalizes one committed title, recovers its journal, scouts three games and proves retirement',{timeout:155000},async t=>{
  const dir=mkdtempSync(join(tmpdir(),'ballerz-scout-')),file=join(dir,'fixtures.sqlite');
  const issuer=Keypair.generate(),key=Keypair.generate();
  // Keep the entire validator range below Linux ephemeral ports and above payouts.
  const port=randomInt(29000,30000),programs=process.env.SOLANA_TEST_PROGRAM_DIR;
  const validator=spawn(process.env.SOLANA_TEST_VALIDATOR,[
    '--ledger',join(dir,'ledger'),'--bind-address','127.0.0.1','--rpc-port',String(port),
    '--gossip-port',String(port+3),'--faucet-port',String(port+2),'--dynamic-port-range',(port+4)+'-'+(port+45),
    '--mint',String(issuer.publicKey),'--quiet',
    '--bpf-program',String(TOKEN_PROGRAM_ID),join(programs,'spl_token.so'),
    '--bpf-program',String(ASSOCIATED_TOKEN_PROGRAM_ID),join(programs,'spl_associated_token_account.so'),
    '--bpf-program','MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr',join(programs,'spl_memo.so')
  ],{stdio:['ignore','ignore','inherit']});
  const stopped=once(validator,'close');
  const rpc=new Connection('http://127.0.0.1:'+port,'finalized');
  let db,server,closed,browser;
  t.after(async()=>{
    db?.close();await browser?.close();
    server?.kill();await closed;
    rpc._rpcWebSocket.setAutoReconnect(false);rpc._rpcWebSocket.close();
    validator.kill();await stopped;rmSync(dir,{recursive:true,force:true});
  });
  for(let i=0;;i++){
    assert.ok(i<100 && validator.exitCode===null,'Agave startup');
    try{if(await rpc.getSlot()>=2)break;}catch{}
    await delay(500);
  }
  const genesis=await rpc.getGenesisHash(),at=Date.now()-100000;
  const store=openStore(file);store.worldStart(at);store.close();
  db=new DatabaseSync(file);
  const input=sample(at+100);
  const connect=()=>prospectOperator(db,rpc,issuer,genesis,()=>at);
  const confirm=rpc.confirmTransaction.bind(rpc);
  rpc.confirmTransaction=async(...args)=>{await confirm(...args);throw Error('lost confirmation');};
  await assert.rejects(connect().issue('intake-1',input),/lost confirmation/);
  assert.equal(db.prepare('SELECT slot FROM prospect_issues').get().slot,null);
  db.close();db=new DatabaseSync(file);rpc.confirmTransaction=confirm;
  const r=await connect().issue('intake-1',input),id=r.profile.id;
  assert.deepEqual(await connect().issue('intake-1',input),r);
  await assert.rejects(connect().issue('intake-1',{...input,fee:1}));
  const mint=await getMint(rpc,new PublicKey(id),'finalized');
  assert.equal(mint.supply,1n);assert.equal(mint.mintAuthority,null);assert.equal(mint.freezeAuthority,null);
  const owner=String(key.publicKey);
  db.prepare('INSERT INTO office_clubs VALUES(?,?,?,?)').run('one',owner,'alder',
    JSON.stringify({id:'one',name:'Alder',owner,handle:'alder',rev:1}));
  field(db,id,at);
  server=spawn(process.execPath,[fileURLToPath(new URL('../server.js',import.meta.url))],{
    env:{...process.env,HOST:'127.0.0.1',PORT:'0',FIXTURE_DB:file},stdio:['ignore','pipe','inherit']});
  closed=once(server,'close');
  const [line]=await Promise.race([once(server.stdout,'data'),closed.then(()=>{throw Error('Server startup failed.');})]);
  const origin=String(line).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  assert.equal((await fetch(origin+'/api/scouting')).status,401);
  const viewer=await walletLogin(origin,key),other=await walletLogin(origin);
  browser=await chromium.launch();
  const page=await viewer.page(browser,{viewport:{width:390,height:844}});
  page.setDefaultTimeout(8000);
  await page.exposeFunction('approveScout',bytes=>{
    const message=Buffer.from(bytes);
    assert.ok(message.toString().startsWith('Ballerz club office'));
    assert.ok(message.toString().includes(id));
    return [...ed25519.sign(message,key.secretKey.slice(0,32))];
  });
  await page.addInitScript(address=>{
    window.solflare={publicKey:address,connect:async()=>({publicKey:address}),
      signMessage:async bytes=>Uint8Array.from(await window.approveScout([...bytes]))};
  },owner);
  await page.goto(origin);
  await page.getByRole('link',{name:'Scouting',exact:true}).click();
  await page.getByText('Nico Alder',{exact:true}).first().waitFor();
  const salt=db.prepare('SELECT salt FROM prospect_issues').get().salt;
  for(const login of [viewer,other]){
    const result=await (await login.request(origin+'/api/scouting')).json();
    assert.deepEqual(result.reports,[r]);assert.ok(!JSON.stringify(result).includes(salt));
  }
  const download=async()=>{
    await page.getByText('Player history and proof').click();
    const saved=page.waitForEvent('download');
    await page.getByRole('button',{name:'Export proof'}).click();
    return JSON.parse(readFileSync(await (await saved).path(),'utf8'));
  };
  const active=await download();
  assert.deepEqual(active,r);
  assert.equal((await verifyProspect(rpc,active,issuer.publicKey)).revealed,false);
  assert.ok(!(await page.content()).includes(salt));
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.getByRole('button',{name:'Follow player'}).click();
  await page.getByText(/0 of 3 appearances · Following/).waitFor();
  for(let i=0;i<3;i++)match(db,'game-'+i,Date.now()+1+i);
  await page.reload();await page.getByText(/Updated estimate/).waitFor();
  assert.deepEqual((await (await other.request(origin+'/api/scouting')).json()).clubs,[]);
  db.prepare('INSERT INTO wage_weekly_ability VALUES(?,?,?,?)').run(id,1,171,at+1000);
  // Advance the isolated game calendar to its first season close.
  db.prepare('UPDATE world_clock SET start_at=?').run(Date.now()-GAME_YEAR_MS);
  db.prepare('INSERT INTO career_year_ends VALUES(?,1,39,100,1,?)').run(id,'{}');
  const operator=prospectOperator(db,rpc,issuer,genesis);
  const retired=await operator.anchor(id);
  assert.deepEqual(await operator.anchor(id),retired);
  await page.reload();await page.getByText(/Career peak 180/).waitFor();
  const proof=await download();
  assert.equal(proof.reveal.salt,salt);
  assert.deepEqual(await verifyProspect(rpc,proof,issuer.publicKey),{id,anchored:2,pending:0,peak:180,revealed:true});
  await assert.rejects(verifyProspect(rpc,proof,key.publicKey));
  for(const change of [p=>p.profile.ability++,p=>p.reveal.salt='0'.repeat(64),p=>p.checkpoints[0].ref=p.ref,
    p=>p.events[0].at++,p=>p.checkpoints[0].hash=p.commitment]){
    const clone=structuredClone(proof);change(clone);
    await assert.rejects(verifyProspect(rpc,clone,issuer.publicKey));
  }
});
