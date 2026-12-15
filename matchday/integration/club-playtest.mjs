import {signInMessage} from '../public/sign-in-message.js';
import {walletLogin} from './wallet-login.mjs';
import {Keypair} from '@solana/web3.js';
import {ed25519} from '@noble/curves/ed25519';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openStore} from '../src/local-store.js';
import {clubMessage} from '../public/club-message.js';

export async function clubPlaytest(t,database,{playtest=false}={}){
  const folder=mkdtempSync(join(tmpdir(),'club-play-')),file=database??join(folder,'fixtures.sqlite');
  const store=openStore(file),errors=[];
  let server,stopped,browser;
  async function launch(port){
    server=spawn(process.execPath,[fileURLToPath(new URL('../server.js',import.meta.url))],{
      env:{PATH:process.env.PATH,HOST:'127.0.0.1',PORT:port,FIXTURE_DB:file,BALLERZ_PLAYTEST_CONTROLS:playtest?'1':'0'},
      stdio:['ignore','pipe','inherit']});
    stopped=once(server,'close');
    const [line]=await Promise.race([once(server.stdout,'data'),stopped.then(()=>{throw Error('Startup failed.');})]);
    return String(line).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  }
  async function restart(){
    server.kill();await stopped;
    assert.equal(await launch(new URL(origin).port),origin);
  }
  t.after(async()=>{
    await browser?.close();
    server.kill();await stopped;store.close();
    rmSync(folder,{recursive:true,force:true});
    assert.deepEqual(errors,[]);
  });
  const origin=await launch('0');
  browser=await chromium.launch(process.env.BALLERZ_TEST_BROWSER?{channel:process.env.BALLERZ_TEST_BROWSER}:{});
  async function manager(name,width=390){
    const key=Keypair.generate(),login=await walletLogin(origin,key),{wallet}=login;
    const page=await login.page(browser,{viewport:{width,height:880},locale:'en-GB',timezoneId:'Europe/London'});
    page.setDefaultTimeout(9000);
    page.on('pageerror',e=>errors.push(e.message));
    const sign=message=>ed25519.sign(message,key.secretKey.slice(0,32));
    const view=()=>store.office.view(wallet);
    const current=()=>view().clubs.find(c=>c.role==='owner');
    function change(action,params,id=''){
      const order={origin,wallet,epoch:view().epoch,action,id,rev:id?view().clubs.find(c=>c.id===id).rev:0,params,
        nonce:randomBytes(24).toString('hex'),expires:Date.now()+90000};
      store.office.submit(wallet,origin,{order,signature:Buffer.from(sign(Buffer.from(clubMessage(order)))).toString('base64')});
    }
    if(name!==null){
      change('reserve',{name});
      const {handle,expires}=view().hold;
      change('confirm',{name,handle,expires});
      const {id,squad}=current();
      change('squadFree',{version:squad.version,offer:squad.free},id);
    }
    const id=current()?.id;
    const signed=[];
    await page.exposeFunction('signClub',bytes=>{
      const message=Buffer.from(bytes),text=message.toString();
      if(playtest && text.startsWith(new URL(origin).host+' wants you to sign in')){
        const [,nonce,start,end]=text.match(/Nonce: ([a-f0-9]{64})\nIssued At: (.+)\nExpiration Time: (.+)$/);
        assert.equal(Date.parse(end)-Date.parse(start),120000);
        assert.equal(text,signInMessage(origin,wallet,nonce,Date.parse(start),Date.parse(end)));
        return [...sign(message)];
      }
      assert.match(text,/^Ballerz club office/);
      const order=JSON.parse(text.slice(text.indexOf('{')));
      assert.equal(order.wallet,wallet);
      assert.equal(order.origin,origin);
      signed.push(order);
      return [...sign(message)];
    });
    await page.addInitScript(address=>{
      window.solflare={publicKey:address,connect:async()=>({publicKey:address}),
        signMessage:async bytes=>Uint8Array.from(await window.signClub([...bytes]))};
    },wallet);
    return {...login,id,change,current,page,signed};
  }
  return {file,origin,store,manager,browser,restart};
}
