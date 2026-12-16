import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {render} from '../studies/staff/build.mjs';

test('staff design study works offline, rejects wrong authority, and shows a single refund',async t=>{
  const browser=await chromium.launch(process.env.BALLERZ_TEST_BROWSER?{channel:process.env.BALLERZ_TEST_BROWSER}:{});
  t.after(()=>browser.close());
  for(const width of [320,390,1280]){
    const page=await browser.newPage({viewport:{width,height:850}});
    const errors=[];
    page.setDefaultTimeout(4000);
    page.on('pageerror',err=>errors.push(err.message));
    page.on('request',req=>errors.push(req.url()));
    page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text());});
    const fits=async()=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Overflow at '+width);
    const text=id=>page.locator('#'+id).innerText();
    const click=id=>page.locator('#'+id).click();
    await page.setContent(render());
    await page.waitForSelector('#money tr');
    await fits();
    for(const [value,pattern] of [['manager',/owner/],['debt',/arrears/],['restricted',/income/],['cap',/budget/]]){
      await page.selectOption('#scenario',value);
      await click('approve');
      assert.match(await text('status'),pattern);
      assert(await page.isDisabled('#deliver'));
    }
    await page.selectOption('#scenario','ready');
    await page.locator('#approve').press('Enter');
    assert(await page.locator('#deliver').evaluate(e=>document.activeElement===e));
    await click('fail');
    await click('retry');
    assert.match(await text('counts'),/0 of 3 items delivered · 1 of 6/);
    await click('deliver');
    await click('retry');
    await click('revoke');
    assert.match(await text('money'),/Returned to club\s+300 BB/);
    assert.equal(await text('available'),'600 BB');
    assert.equal(await page.locator('#weekly li').count(),4);
    await click('retry');
    assert.match(await text('status'),/No active authority/);
    assert.equal(await text('available'),'600 BB');
    await fits();
    await page.click('[data-page="staff"]');
    assert.equal(await page.locator('.role').count(),7);
    for (const b of await page.locator('.role').all()) {
      await b.click();
      assert.equal(await page.locator('#brief h2').innerText(),await b.innerText());
      await fits();
    }
    assert.match(await text('brief'),/Reed opened/);
    for(const v of ['revoked','club','extra']){
      await page.selectOption('#exception',v);
      assert.match(await text('brief'),/withheld/);
      assert.doesNotMatch(await text('brief'),/Reed opened/);
    }
    await page.click('[data-page="cost"]');
    await page.selectOption('#periods','7');
    assert.match(await text('totals'),/84,000 BB/);
    await page.fill('#calls','7');
    assert.doesNotMatch(await text('totals'),/84,000 BB/);
    await page.fill('#calls','6');
    await page.fill('#clubs','100000');
    await page.fill('#adoption','100');
    await page.selectOption('#periods','52');
    assert.match(await text('totals'),/3,120,000,000 BB/);
    await fits();
    assert.deepEqual(errors,[]);
    await page.close();
  }
});
