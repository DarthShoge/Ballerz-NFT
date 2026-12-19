import {walletLogin} from './wallet-login.mjs';
import assert from 'node:assert/strict';
import {ed25519} from '@noble/curves/ed25519';
import {loanApi} from '../src/loan-desk.js';

export async function signRolePromise(browser,origin,manager,titleReference,playingDesk) {
  const page=await (await walletLogin(origin,manager)).page(browser),wallet=String(manager.publicKey);let expected;
  try {
    await page.exposeFunction('signDevelopment',bytes=>{
      const message=Buffer.from(bytes),text=message.toString();
      if (!text.startsWith('View my Ballerz training report\n'+origin+'\nWallet: '+wallet+'\n'))
        assert.equal(text,expected);
      return [...ed25519.sign(message,manager.secretKey.slice(0,32))];
    });
    await page.addInitScript(address=>{
      window.solflare={publicKey:address,connect:async()=>({publicKey:address}),
        signMessage:async bytes=>Uint8Array.from(await window.signDevelopment([...bytes]))};
    },wallet);
    if (playingDesk) await page.route('**/api/loans/training**',async route=>{
      const req=route.request();
      const response=await loanApi(new Request(req.url(),{method:req.method(),headers:{...await req.allHeaders(),host:new URL(origin).host},
        body:req.postData()}),{training:playingDesk});
      await route.fulfill({status:response.status,contentType:'application/json',body:await response.text()});
    });
    await page.goto(origin+'/training.html');
    await page.getByRole('button',{name:'Open training report with Solflare'}).click();
    await page.getByText('Review a role promise',{exact:true}).click();
    for (const [role,target] of [['regular',360],['rotation',180]]) {
      await page.getByLabel('Promised role').selectOption(role);
      assert.equal(await page.locator('#skill-choice').isVisible(),false);
      assert.ok((await page.locator('#promise-text').textContent()).includes('Role: '+role+'\nTarget: '+target+' league minutes'));
    }
    const selected=playingDesk?'rotation':'development';
    await page.getByLabel('Promised role').selectOption(selected);
    if (!playingDesk) await page.getByLabel('Promised training skill').selectOption('passing');
    expected=await page.locator('#promise-text').textContent();
    assert.ok(expected.includes('Finalized purchase: '+titleReference+'\n'+
      (playingDesk?'Role: rotation\nTarget: 180 league minutes':'Qualifying focused skill: passing\n')));
    const result=page.waitForResponse(r=>r.url()===origin+'/api/loans/training/promise');
    await page.getByRole('button',{name:'Sign '+selected+' promise with Solflare'}).click();
    const response=await result;assert.equal(response.status(),200);
    const {id}=await response.json();assert.match(id,/^[0-9a-f]{64}$/);
    await page.getByText(playingDesk?/Playing-time promise recorded/:/Development promise recorded/).waitFor();
    await page.getByRole('button',{name:'Open training report with Solflare'}).click();
    await page.getByText(playingDesk?/Rotation · 180 minutes per six eligible fixtures/:/Passing · 0 qualifying weeks recorded towards 4/).waitFor();
    if (playingDesk) await page.getByText(/Review in progress · 0 of 6 fixtures/).waitFor();
    await page.getByText('No open concern',{exact:true}).waitFor();
    const requests=[];
    const log=request=>{if(request.method()==='POST')requests.push(request.url());};
    page.on('request',log);
    await page.getByText('Plan the next review',{exact:true}).click();
    if(playingDesk){
      await page.getByLabel('Minutes planned in the next eligible fixture').fill('55');
      await page.getByText(/Projected shortfall · 125 min/).waitFor();
    }else{
      await page.getByLabel('Complete the agreed skill in this review week').check();
      await page.getByText(/Projected shortfall · 3 weeks/).waitFor();
    }
    await page.getByText('Prepare a private conversation',{exact:true}).click();
    await page.getByLabel('Private preparation notes').fill('Check the next opportunity');
    page.off('request',log);
    assert.deepEqual(requests,[]);
    assert.equal(await page.locator('#promise-editor').isVisible(),false);
    await page.getByRole('button',{name:'Close report'}).click();
    assert.equal(await page.locator('#signed-progress').textContent(),'');
    return id;
  } finally {await page.close();}
}
