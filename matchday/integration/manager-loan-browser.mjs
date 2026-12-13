import {walletLogin} from './wallet-login.mjs';
import assert from 'node:assert/strict';
import { ed25519 } from '@noble/curves/ed25519';
import { loanMessage } from '../public/loan-message.js';

export async function managerLoanJourney(browser,origin,agreement,managers,checkPendingFixture,finishPassingSession) {
  const parentLogin=await walletLogin(origin,managers.parent),borrowerLogin=await walletLogin(origin,managers.borrower);
  const url=origin+agreement.reviewPath;
  const api=origin+'/api/loans/'+agreement.terms.id;
  assert.equal((await parentLogin.request(api+'/publish-rate',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({mint:agreement.terms.mint,year:1,annualBB:0})})).status,404);
  const withoutSignature=await parentLogin.request(api+'/approve',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({wallet:agreement.terms.ownerWallet,signature:''})});
  assert.equal(withoutSignature.status,403);
  const altered=await parentLogin.request(api+'/approve',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({wallet:agreement.terms.ownerWallet,signature:'',borrowerWageBps:0})});
  assert.equal(altered.status,400);
  async function managerPage(role) {
    const page=await (role==='parent'?parentLogin:borrowerLogin).page(browser);
    const manager=managers[role];
    await page.exposeFunction('signReviewed',base64=>{
      const message=Buffer.from(base64,'base64');
      const signed=message.toString('utf8');
      if (signed.startsWith('View my Ballerz loan agreements\n')) {
        assert.ok(signed.startsWith('View my Ballerz loan agreements\n'+origin+'\nWallet: '+manager.publicKey+'\nRequest: '));
      } else if (signed.startsWith('View my Ballerz club loan wages\n')) {
        assert.ok(signed.startsWith('View my Ballerz club loan wages\n'+origin+'\nWallet: '+manager.publicKey+'\n'));
        assert.ok(signed.includes('Include published annual wages and next-year estimates'));
      } else if (signed.startsWith('View my Ballerz training report\n')) {
        assert.ok(signed.startsWith('View my Ballerz training report\n'+origin+'\nWallet: '+manager.publicKey+'\n'));
      } else if (signed.startsWith('Ballerz focused training v1\n')) {
        assert.equal(role,'parent');
        assert.ok(signed.includes('Manager: '+manager.publicKey+'\nClub: eastport\n'));
        assert.ok(signed.includes('Player mint: '+agreement.terms.mint+'\nSkill: passing\n'));
      } else assert.equal(signed,loanMessage(agreement.terms));
      return Buffer.from(ed25519.sign(message,manager.secretKey.slice(0,32))).toString('base64');
    });
    await page.addInitScript(({address,role})=>{
      const sign=async bytes=>Uint8Array.from(atob(await window.signReviewed(btoa(String.fromCharCode(...bytes)))),c=>c.charCodeAt(0));
      if (role==='parent') {
        const account={address,chains:['solana:devnet']};
        const wallet={name:'Solflare',accounts:[account],features:{
          'standard:connect':{connect:async()=>({accounts:[account]})},
          'solana:signMessage':{signMessage:async({account:selected,message})=>{
            if (selected!==account) throw Error('Wrong wallet account');
            return [{signedMessage:message,signature:await sign(message)}];
          }}
        }};
        window.addEventListener('wallet-standard:app-ready',e=>e.detail.register(wallet));
      } else {
        window.solflare={publicKey:address,connect:async()=>({publicKey:address}),signMessage:sign};
      }
    },{address:String(manager.publicKey),role});
    await page.goto(origin);
    await page.getByRole('link',{name:'Loans',exact:true}).click();
    const inbox=page.waitForResponse(response=>response.url()===origin+'/api/loans/inbox' && response.request().method()==='POST');
    await page.getByRole('button',{name:'Open my inbox'}).click();
    const response=await inbox;
    assert.equal(response.status(),200,'Manager inbox proof failed for '+role);
    const row=(await response.json()).find(row=>row.id===agreement.terms.id && row.status==='Awaiting your approval');
    assert.ok(row);
    if (agreement.terms.developmentPromise) {
      assert.equal(row.developmentPromise?.id,agreement.terms.developmentPromise);
      assert.equal(row.developmentPromise.skill,'passing');
      await page.getByText(new RegExp('Signed development promise '+row.developmentPromise.id)).waitFor();
    }
    await page.getByRole('link',{name:/Awaiting your approval/}).click();
    assert.equal(page.url(),url);
    // Reopening a private invitation must reach the same review directly.
    await page.goto(url);
    await page.getByText('Year 1 annual wage · 5,000 test BB').waitFor();
    await page.getByText('Accrual begins when a confirmed loan starts.').waitFor();
    await page.getByRole('button',{name:'Connect Solflare'}).click();
    await page.getByText('Connected wallet · '+manager.publicKey).waitFor();
    return page;
  }
  const parent=await managerPage('parent'), borrower=await managerPage('borrower');
  const approve=async page=>{
    const received=page.waitForResponse(response=>response.url()===api+'/approve');
    await page.getByRole('button',{name:'Approve loan terms'}).click();
    const response=await received;
    assert.equal(response.status(),200);
    return {view:await response.json(),body:response.request().postDataJSON()};
  };
  try {
    const first=await approve(parent);
    assert.ok(first.view.parentApproved);
    assert.equal(first.view.confirmedAt,null);
    await checkPendingFixture();
    const second=await approve(borrower);
    assert.ok(second.view.confirmedAt);
    assert.equal(second.view.status,'scheduled');
    await parent.getByRole('button',{name:'Refresh agreement'}).click();
    await parent.getByText(/Agreement scheduled · Parent approved · Borrower approved/).waitFor();
    const retry=await borrowerLogin.request(api+'/approve',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(second.body)});
    assert.deepEqual(await retry.json(),second.view);
    assert.deepEqual(await (await parentLogin.request(api)).json(),second.view);
    for (const page of [borrower,parent]) {
      await page.getByRole('link',{name:'Focused training'}).click();
      await page.getByRole('button',{name:'Open training report with Solflare'}).click();
      await page.getByText('Training controlled by Eastport Rovers.').waitFor();
    }
    await parent.getByText('0 of 90 league minutes credited this week.').waitFor();
    assert.equal(await borrower.getByRole('heading',{name:'League experience'}).isVisible(),false);
    assert.equal(await borrower.getByRole('button',{name:'Reserve session'}).isDisabled(),true);
    await parent.getByLabel('Technical skill').selectOption('passing');
    await parent.getByRole('button',{name:'Reserve session'}).click();
    await parent.getByText(/Session reserved\./).waitFor();
    await parent.getByRole('button',{name:'Open training report with Solflare'}).click();
    await parent.getByText('1 of 2 player sessions available.').waitFor();
    await parent.getByRole('button',{name:'Cancel reservation'}).click();
    await parent.getByText(/Session cancelled\./).waitFor();
    await parent.getByRole('button',{name:'Open training report with Solflare'}).click();
    await parent.getByLabel('Technical skill').selectOption('passing');
    await parent.getByRole('button',{name:'Reserve session'}).click();
    await parent.getByText(/Session reserved\./).waitFor();
    await finishPassingSession();
    await parent.getByRole('button',{name:'Open training report with Solflare'}).click();
    await parent.getByText('Overall ability 250 → 250. Passing +0.25 points (15 → 15.25). Displayed rating stays at 15. Fraction carried forward.').waitFor();
    await parent.getByRole('button',{name:'Close report'}).click();
    assert.equal(await parent.locator('#sessions li').count(),0);
    await borrower.getByRole('button',{name:'Open training report with Solflare'}).click();
    await borrower.getByText('Training controlled by Eastport Rovers.').waitFor();
    assert.equal(await borrower.getByText(/Fraction carried forward/).count(),0);
    await borrower.getByRole('link',{name:'My loans'}).click();
    await borrower.getByRole('link',{name:'Club loan wages'}).click();
    await borrower.getByRole('button',{name:'Open statement with Solflare'}).click();
    await borrower.getByText('Northbank Athletic · Wage year 1').waitFor();
    await borrower.getByText('Total accrued · 0 test BB').waitFor();
    await borrower.getByText('This wage year is still open.').waitFor();
    await borrower.getByText('Incoming transfers clear of wage arrears.').waitFor();
    await borrower.getByText(/Jude Kavan.*scheduled/).waitFor();
    assert.equal(await borrower.getByRole('heading',{name:'Purchase reserve funding'}).isVisible(),false);
    assert.equal(await borrower.getByRole('heading',{name:'Annual player wages'}).isVisible(),false);
    await parent.getByRole('link',{name:'My loans'}).click();
    await parent.getByRole('link',{name:'Club loan wages'}).click();
    await parent.getByRole('button',{name:'Open statement with Solflare'}).click();
    await parent.getByText('Jude Kavan · Club funds · Funded 30,000 test BB · Remitted 0 test BB · Refunded 0 test BB').waitFor();
    await parent.getByText('Jude Kavan · Year 1 locked rate: 5,000 test BB · Year 2 locked rate: 5,000 test BB').waitFor();
    await parent.getByText(/Renewal planning.*Year 1 retirement chance: 20%/).waitFor();
    await parent.getByRole('button',{name:'Close statement'}).click();
    assert.equal(await parent.locator('#sources li').count(),0);
    assert.equal(await parent.locator('#estimates li').count(),0);
  } finally {await parent.close();await borrower.close();}
}
