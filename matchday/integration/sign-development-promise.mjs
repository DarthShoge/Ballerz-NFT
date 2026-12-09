import assert from 'node:assert/strict';
import {ed25519} from '@noble/curves/ed25519';

export async function signDevelopmentPromise(browser,origin,manager,titleReference) {
  const page=await browser.newPage(),wallet=String(manager.publicKey);let expected;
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
    await page.goto(origin+'/training.html');
    await page.getByRole('button',{name:'Open training report with Solflare'}).click();
    await page.getByText('Review a development promise',{exact:true}).click();
    await page.getByLabel('Promised training skill').selectOption('passing');
    expected=await page.locator('#promise-text').textContent();
    assert.ok(expected.includes('Finalized purchase: '+titleReference+'\nQualifying focused skill: passing\n'));
    const result=page.waitForResponse(r=>r.url()===origin+'/api/loans/training/promise');
    await page.getByRole('button',{name:'Sign development promise with Solflare'}).click();
    const response=await result;assert.equal(response.status(),200);
    const {id}=await response.json();assert.match(id,/^[0-9a-f]{64}$/);
    await page.getByText(/Development promise recorded/).waitFor();
    await page.getByRole('button',{name:'Open training report with Solflare'}).click();
    await page.getByText(/Passing · 0 qualifying weeks recorded towards 4/).waitFor();
    assert.equal(await page.locator('#promise-editor').isVisible(),false);
    return id;
  } finally {await page.close();}
}
