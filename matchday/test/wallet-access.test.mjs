import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {readdirSync} from 'node:fs';
import {Keypair} from '@solana/web3.js';
import {ed25519} from '@noble/curves/ed25519';
import {walletAccess} from '../src/wallet-access.js';
import {signInMessage} from '../public/sign-in-message.js';
import {walletLogin} from '../integration/wallet-login.mjs';

const host='127.0.0.1:4173',site='http://'+host;
const pair=Keypair.generate(),wallet=String(pair.publicKey);
const cookie=r=>r.headers.get('set-cookie').split(';')[0];
function setup(version){
  let now=1700000000000;
  const guard=walletAccess(()=>now,version);
  const context=(cookie='',origin=site,method='POST')=>guard.inspect({headers:{host,cookie,origin,'content-type':'application/json'},method},4173);
  const call=(name,data,cookie)=>context(cookie).auth('/api/auth/'+name,JSON.stringify(data));
  async function prepare(){
    const challenge=call('challenge',{wallet});
    const {id,issued,expires}=await challenge.json();
    const text=signInMessage(site,wallet,id,issued,expires);
    const signed=message=>({wallet,signature:Buffer.from(ed25519.sign(Buffer.from(message),pair.secretKey.slice(0,32))).toString('base64')});
    return {handle:cookie(challenge),text,signed,proof:signed(text)};
  }
  return {context,prepare,call,advance:ms=>{now+=ms;}};
}
test('bound to browser, wallet, site, nonce, purpose and exact 120 second cutoff',async()=>{
  const {context,prepare,call,advance}=setup();
  assert.equal(context('','https://elsewhere.test'),null);
  assert.equal(call('challenge',{wallet:'11111111111111111111111111111111'}).status,400);
  const a=await prepare(),b=await prepare();
  assert.notEqual(a.text,b.text);
  assert.equal(call('verify',a.proof,b.handle).status,401);
  assert.equal(call('verify',b.proof,b.handle).status,401);
  assert.equal(call('verify',a.proof).status,401);
  assert.equal(call('verify',{...a.proof,wallet:String(Keypair.generate().publicKey)},a.handle).status,401);
  for(const alter of [s=>s.replace(host,'another.host'),s=>s.replace('devnet','mainnet'),s=>s+' altered']){
    const p=await prepare();
    assert.equal(call('verify',p.signed(alter(p.text)),p.handle).status,401);
    assert.equal(call('verify',p.proof,p.handle).status,401);
  }
  const last=await prepare();advance(120000);
  assert.equal(call('verify',last.proof,last.handle).status,401);
});
test('sessions expire at one hour, rotate, reject duplicate cookies and die on logout',async()=>{
  const {context,prepare,call,advance}=setup();
  const a=await prepare(),signed=call('verify',a.proof,a.handle);
  assert.match(signed.headers.get('set-cookie'),/HttpOnly; SameSite=Strict/);
  const first=cookie(signed);
  assert.equal(call('verify',a.proof,a.handle).status,401);
  assert.equal(context(first).session.wallet,wallet);
  assert.equal(context(first+'; '+first).session,null);
  const b=await prepare(),next=cookie(call('verify',b.proof,b.handle+'; '+first));
  assert.notEqual(next,first);assert.equal(context(first).session,null);
  advance(3599999);assert.equal(context(next).session.wallet,wallet);
  advance(1);assert.equal(context(next).session,null);
  const c=await prepare(),last=cookie(call('verify',c.proof,c.handle));
  call('logout',{},last);
  assert.equal(context(last).session,null);
});

test('the HTTP gate covers every game page, asset and API before dispatch',async t=>{
  const child=spawn(process.execPath,[fileURLToPath(new URL('../server.js',import.meta.url))],
    {env:{...process.env,HOST:'127.0.0.1',PORT:'0',FIXTURE_DB:':memory:'},stdio:['ignore','pipe','inherit']});
  const stopped=once(child,'close');
  t.after(async()=>{child.kill();await stopped;});
  const [output]=await once(child.stdout,'data'),origin=String(output).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  const paths=readdirSync(new URL('../public/',import.meta.url)).filter(f=>f.endsWith('.html') && f!=='sign-in.html');
  const gate=await (await fetch(origin)).text();
  assert.match(gate,/Connect Solflare/);
  assert.doesNotMatch(gate,/Northbank|Eastport|Transfer listings|Team sheet/);
  const login=await walletLogin(origin);
  for(const path of ['/','/index.html','/desk.html']){
    const home=await (await login.request(origin+path)).text();
    assert.match(home,/Manager home/);
    assert.doesNotMatch(home,/matchday\.js|Northbank Athletic/);
    assert.equal(await (await fetch(origin+path+'?fixture=pending')).text(),gate);
    const fixture=await (await login.request(origin+path+'?fixture=pending')).text();
    assert.match(fixture,/matchday\.js/);
  }
  for(const path of ['/home.js','/ground.svg','/manager-context.js','/api/office'])
    assert.equal((await fetch(origin+path)).status,401);
  assert.equal((await fetch(origin+'/api/division')).status,401);
  assert.equal((await login.request(origin+'/api/division')).status,404);
  for(const page of paths){
    assert.equal(await (await fetch(origin+'/'+page)).text(),gate);
    const game=await login.request(origin+'/'+page);
    assert.match(game.headers.get('cache-control'),/no-store/);
    assert.ok((await game.text()).includes('data-wallet="'+login.wallet+'"'),page);
  }
  for(const path of ['/api/fixtures','/api/clubs','/api/careers/northbank-7','/api/intake','/api/listings','/api/loans/free-agents','/api/buyer-reviews','/matchday.js','/role-capacity.js','/api/auth/session']){
    assert.equal((await fetch(origin+path)).status,401,path);
  }
  assert.equal((await fetch(origin+'/api/fixtures',{method:'POST',headers:{origin}})).status,401);
  assert.equal((await fetch(origin+'/api/fixtures',{method:'POST',headers:{cookie:login.cookie,origin:'https://other.test'}})).status,403);
  for(const [route,body] of [['loans/training/challenge',{wallet}],['loans/training/order',{order:{wallet}}],['listings/review',{seller:wallet}],['buyer-reviews/acknowledge',{wallet}]]){
    assert.equal((await login.request(origin+'/api/'+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})).status,403);
  }
  assert.equal((await login.request(origin+'/api/clubs')).status,200);
  assert.equal((await login.request(origin+'/api/listings?seller='+wallet)).status,403);
  assert.equal((await login.request(origin+'/api/auth/logout',{method:'POST'})).status,200);
  assert.equal((await login.request(origin+'/api/clubs')).status,401);
});

test('club authority rotation revokes active sessions and unspent challenges',async()=>{
  let epoch=0;
  const {context,prepare,call}=setup(()=>epoch);
  const a=await prepare(),b=await prepare();
  const first=cookie(call('verify',a.proof,a.handle));
  assert.equal(context(first).session.wallet,wallet);
  epoch++;
  assert.equal(context(first).session,null);
  assert.equal(call('verify',b.proof,b.handle).status,401);
});
