import test from 'node:test';
import assert from 'node:assert/strict';
import {Keypair} from '@solana/web3.js';
import {ed25519} from '@noble/curves/ed25519';
import {chromium} from 'playwright';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {walletLogin} from './wallet-login.mjs';
import {demoKey} from '../scripts/devnet-demo-key.mjs';

for(const draft of [false,true])test('private division from registration through match centre, full time and server restart · draft '+draft,async t=>{
  const dir=mkdtempSync(join(tmpdir(),'division-'));
  const key=Keypair.generate(),wallet=key.publicKey.toString();
  demoKey(dir,'payer');
  let server,origin,stopped,browser;
  async function stop(){
    if(server){server.kill();await stopped;}
  }
  t.after(async()=>{
    await browser?.close();
    await stop();
    rmSync(dir,{recursive:true,force:true});
  });
  async function start(){
    // No public RPC traffic from browser tests. Validator coverage executes the signed memo separately.
    server=spawn(process.execPath,['--import','data:text/javascript,globalThis.fetch=async()=>{throw Error("offline")}','server.js'],{
      env:{...process.env,HOST:'127.0.0.1',PORT:'0',BALLERZ_DIVISION_DIR:dir,
        BALLERZ_COAST_RECRUITMENT:draft?'1':'0',BALLERZ_DIVISION_MANAGER:wallet,BALLERZ_PLAYTEST_CONTROLS:'1'},stdio:['ignore','pipe','inherit']});
    stopped=once(server,'close');
    const [line]=await Promise.race([once(server.stdout,'data'),stopped.then(()=>{throw Error('Startup failed.');})]);
    origin=String(line).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    const login=await walletLogin(origin,key);
    const page=await login.page(browser,{viewport:{width:390,height:844}});
    page.setDefaultTimeout(10000);
    page.on('pageerror',e=>console.error(e.message));
    await page.exposeFunction('approveClub',bytes=>{
      const message=Buffer.from(bytes);
      assert.match(message.toString(),/^Ballerz club office/);
      assert.ok(message.toString().includes(wallet));
      return [...ed25519.sign(message,key.secretKey.slice(0,32))];
    });
    await page.addInitScript(address=>{
      window.solflare={publicKey:address,connect:async()=>({publicKey:address}),
        signMessage:async bytes=>Uint8Array.from(await window.approveClub([...bytes]))};
    },wallet);
    return page;
  }
  browser=await chromium.launch(process.env.BALLERZ_TEST_BROWSER?{channel:process.env.BALLERZ_TEST_BROWSER}:{});
  let page=await start();
  assert.equal((await fetch(origin+'/api/division')).status,401);
  assert.equal((await fetch(origin+'/api/division/draft')).status,401);
  assert.equal((await fetch(origin+'/api/auth/challenge',{headers:{origin,'Content-Type':'application/json'},
    method:'POST',body:JSON.stringify({wallet:Keypair.generate().publicKey})})).status,403);
  const link=name=>page.getByRole('link',{name,exact:true});
  const button=name=>page.getByRole('button',{name,exact:true});
  await page.goto(origin+'/division.html');
  await link('Choose a name').waitFor();
  assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
  await link('Choose a name').click();
  await page.getByLabel('Club name',{exact:true}).fill('Hazel Bay');
  for(const name of ['Reserve name','Register club',...(draft?[]:['Use free squad'])]){
    const response=page.waitForResponse(r=>r.url()===origin+'/api/office' && r.request().method()==='POST');
    await button(name).click();
    assert.equal((await response).status(),200,name);
  }
  if(draft){
    await page.waitForURL('**/recruit.html');
    await page.locator('#remaining').filter({hasText:'1,000,000 BB'}).waitFor();
    assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
    await page.selectOption('#shape','4-2-3-1');
    await page.locator('#shapeName').filter({hasText:'4-2-3-1'}).waitFor();
    await page.selectOption('#preset','finish');
    await page.locator('#remaining').filter({hasText:/^0 BB$/}).waitFor();
    await page.click('#swap');await page.click('#apply');
    await page.locator('#exchange').waitFor({state:'hidden'});
    await page.click('#exhibit');await page.click('#kick');
    await page.locator('#report h3').waitFor();
    await page.reload();
    await button('Exhibition report').waitFor();
    assert.ok(await page.isDisabled('#swap'));
    assert.equal(await page.inputValue('#shape'),'4-2-3-1');
    await page.click('#review');
    const name=await page.locator('#details table tr').nth(10).locator('td').nth(1).innerText();
    await page.click('#confirm');
    await page.waitForURL('**/division.html');
    await link('View squad').click();
    await page.getByText(name.replace(' ★',''),{exact:true}).first().click();
    await page.getByText('Treasury claim',{exact:true}).waitFor();
    await page.getByText('How much would my club keep on resale?').click();
    await page.getByText(/150,000 BB written off/).waitFor();
    await page.goto(origin+'/division.html');
  }else await link('Play my league').click();
  await button('Pick team').click();
  await page.getByRole('button',{name:/Lock team sheet/}).click();
  const id=new URL(page.url()).searchParams.get('fixture');
  await page.locator('[data-action="fast-forward"]').waitFor();
  await page.close();
  await stop();
  page=await start();
  await page.goto(origin);
  await link('Open Devnet league').click();
  await link('Resume match').click();
  assert.equal(new URL(page.url()).searchParams.get('fixture'),id);
  for(let n=0;n<24;n++){
    const response=page.waitForResponse(r=>r.url().includes('/'+id+'/fast-forward'));
    await page.locator('[data-action="fast-forward"]').click();
    if((await (await response).json()).result)break;
  }
  await link('League table').click();
  await page.locator('#stage').filter({hasText:'Round 2 of 18'}).waitFor();
  assert.equal(await page.locator('#table tr').count(),10);
  assert.equal(await page.locator('#table .ours td').nth(2).innerText(),'1');
  assert.equal(await page.locator('#games>div').count(),5);
  assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
});
