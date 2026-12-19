import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Keypair} from '@solana/web3.js';
import {ed25519} from '@noble/curves/ed25519';
import {chromium} from 'playwright';
import {serverEnv} from '../test-support/isolated-server.js';
import {join} from 'node:path';

test('Solflare gate handles absent and declined wallets, deep links, account change, sign-out and history',async t=>{
  const child=spawn(process.execPath,[fileURLToPath(new URL('../server.js',import.meta.url))],
    {env:{...serverEnv(),FIXTURE_DB:':memory:'},stdio:['ignore','pipe','inherit']});
  const stopped=once(child,'close');
  t.after(async()=>{child.kill();await stopped;});
  const [line]=await once(child.stdout,'data'),origin=String(line).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  const browser=await chromium.launch(process.env.BALLERZ_TEST_BROWSER?{channel:process.env.BALLERZ_TEST_BROWSER}:{});
  t.after(()=>browser.close());
  const context=await browser.newContext({viewport:{width:390,height:844}});
  const page=await context.newPage();
  page.setDefaultTimeout(8000);
  const key=Keypair.generate(),wallet=String(key.publicKey);
  const url=origin+'/free-agents.html?test=1#invitation';
  const connect=page.getByRole('button',{name:/Connect Solflare/});
  await page.goto(url);
  for(const [width,height] of [[1400,900],[320,720],[390,844]]){
    await page.setViewportSize({width,height});
    assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
    assert.ok(await connect.isVisible());
    assert.equal(await page.locator('[data-wallet],#desk,#coast-side').count(),0);
    if(process.env.BALLERZ_DESK_SHOTS)await page.screenshot({path:join(process.env.BALLERZ_DESK_SHOTS,'signin-'+width+'.png'),fullPage:true});
  }
  await connect.click();
  await page.getByRole('button',{name:'Copy link for Chrome'}).waitFor();
  assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
  let cancel=true;
  await page.exposeFunction('testLogin',bytes=>{
    const message=Buffer.from(bytes).toString();
    assert.ok(message.startsWith(new URL(origin).host+' wants you to sign in with your Solana account:\n'+wallet));
    assert.match(message,/Chain ID: solana:devnet\nNonce: [0-9a-f]{64}/);
    if(cancel)throw Error('Declined');
    return [...ed25519.sign(Buffer.from(bytes),key.secretKey.slice(0,32))];
  });
  await page.addInitScript(address=>{
    const listeners={};
    window.solflare={publicKey:address,connect:async()=>({publicKey:address}),
      on:(event,handler)=>{listeners[event]=handler;},
      signMessage:async bytes=>new Uint8Array(await window.testLogin([...bytes]))};
    window.changeAccount=()=>listeners.accountChanged('other');
  },wallet);
  await page.reload();
  await connect.click();
  await page.getByText(/Sign-in was cancelled/).waitFor();
  assert.equal((await page.request.get(origin+'/api/clubs')).status(),401);
  cancel=false;
  await connect.click();
  await page.getByRole('heading',{name:'Free agents',exact:true}).waitFor();
  assert.equal(page.url(),url);
  assert.equal((await page.request.get(origin+'/api/clubs')).status(),200);
  await page.evaluate(()=>window.changeAccount());
  await connect.waitFor();
  assert.equal((await page.request.get(origin+'/api/clubs')).status(),401);
  await connect.click();
  await page.getByRole('link',{name:'Manager home'}).click();
  await page.getByRole('heading',{name:'Start your club'}).waitFor();
  await page.getByRole('link',{name:'Practice match'}).click();
  await page.getByRole('button',{name:'Play AI'}).waitFor();
  const other=await page.context().newPage();
  await other.goto(origin+'/role-planner.html');
  await other.getByRole('button',{name:'Sign out'}).click();
  await connect.waitFor();
  await page.goBack();
  await connect.waitFor();
  assert.equal((await page.request.get(origin+'/api/clubs')).status(),401);

  // Use the extension's Wallet Standard interface, including the Devnet check.
  await page.goto(origin);
  await page.evaluate(address=>{
    const account={address,chains:['solana:mainnet']};
    const provider={name:'Solflare',accounts:[account],features:{
      'standard:connect':{connect:async()=>({accounts:[account]})},
      'standard:events':{on:()=>()=>{}},
      'solana:signMessage':{signMessage:async({message})=>[
        {signedMessage:message,signature:Uint8Array.from(await window.testLogin([...message]))}
      ]}
    }};
    window.selectDevnet=()=>{account.chains=['solana:devnet'];};
    window.dispatchEvent(new CustomEvent('wallet-standard:register-wallet',{detail:api=>api.register(provider)}));
    localStorage.setItem('ballerz.last','legacy');
    localStorage.setItem('ballerz.other.last','other-manager');
  },wallet);
  await connect.click();
  await page.getByRole('button',{name:'Copy link for Chrome'}).waitFor();
  assert.equal((await page.request.get(origin+'/api/auth/session')).status(),401);
  await page.evaluate(()=>window.selectDevnet());
  await connect.click();
  await page.getByRole('heading',{name:'Start your club'}).waitFor();
  await page.getByRole('link',{name:'Practice match'}).click();
  await page.getByRole('button',{name:'Play AI'}).waitFor();
  assert.equal(await page.getByRole('link',{name:'Reopen last fixture'}).count(),0);
});
