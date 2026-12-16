import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {render} from '../studies/staff/build.mjs';

test('capacity comparison separates first plans, completed orders and returned BB',async t=>{
  const browser=await chromium.launch(process.env.BALLERZ_TEST_BROWSER?{channel:process.env.BALLERZ_TEST_BROWSER}:{});
  t.after(()=>browser.close());
  for(const width of [320,390,851,1280]){
    const page=await browser.newPage({viewport:{width,height:920}});
    const issues=[];
    page.on('pageerror',e=>issues.push(e.message));
    page.on('request',r=>issues.push(r.url()));
    page.setDefaultTimeout(3500);
    await page.setContent(render());
    await page.waitForSelector('#money tr');
    await page.locator('[data-page="demand"]').press('Enter');
    const fits=async()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
    const panels=page.locator('#comparison .sheet');
    const plans=()=>page.locator('#comparison progress').evaluateAll(bars=>bars.map(b=>b.value));
    assert.equal(await panels.count(),4);
    assert.deepEqual(await plans(),[0,64,0,72,0,72,0,72]);
    assert.match(await page.innerText('#effect'),/64 in arrival order and 72/);
    await page.getByLabel('Costs and unused attempts · Shared retry limit').press('Enter');
    assert.match(await panels.last().innerText(),/first eight clubs · 14/);
    assert.match(await panels.last().innerText(),/230 attempts · 10 unused · USD 4\.60/);
    assert.match(await panels.last().innerText(),/43,200 BB earned · 4,800 BB returned/);
    await fits();
    await page.selectOption('#pattern','healthy');
    assert.deepEqual(await plans(),[8,72,8,72,6,72,8,72]);
    assert.match(await panels.nth(2).innerText(),/Full orders · 0 in the test group/);
    assert.equal(await page.locator('#comparison details[open]').count(),0);
    await page.selectOption('#capacity','480');
    await page.selectOption('#pattern','interruption');
    assert.deepEqual(await plans(),[8,72,8,72,0,72,6,72]);
    await page.selectOption('#grouping','separate');
    assert.deepEqual(await plans(),[8,72,8,72,8,72,8,72]);
    await page.selectOption('#capacity','0');
    assert.deepEqual(await plans(),Array(8).fill(0));
    await fits();
    await page.locator('[data-page="hire"]').press('Enter');
    assert.equal(await page.locator('#state').innerText(),'Proposed');
    assert.deepEqual(issues,[]);
    await page.close();
  }
});

test('the staff desk clears both the recommendation and its evidence on a handover',async t=>{
  const browser=await chromium.launch(process.env.BALLERZ_TEST_BROWSER?{channel:process.env.BALLERZ_TEST_BROWSER}:{});
  t.after(()=>browser.close());
  for(const width of [320,390,1280]){
    const page=await browser.newPage({viewport:{width,height:900}});
    const errors=[];
    page.on('request',request=>errors.push(request.url()));
    page.on('pageerror',error=>errors.push(error.message));
    page.setDefaultTimeout(3500);
    await page.setContent(render());
    await page.waitForSelector('#money tr');
    await page.locator('[data-page="staff"]').press('Enter');
    const brief=page.locator('#brief');
    const check=async message=>{
      assert.match(await brief.innerText(),/Draft withheld/);
      assert.equal(await brief.locator('small,.report').count(),0);
      assert.doesNotMatch(await brief.textContent(),/Reed|Vale|Friday|Lane|shortlist|wages|Sol|appointed manager/i);
      assert.match(await page.innerText('#trail'),message);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
    };
    for(const button of await page.locator('.role').all()){
      await button.press('Enter');
      const original=await brief.innerText();
      assert.ok(original.includes(await button.innerText()));
      await page.selectOption('#exception','handover');
      await check(/Access failed on reopening/);
      await page.selectOption('#reader','successor');
      await check(/No draft or evidence shared/);
      await page.selectOption('#reader','intended');
      await page.selectOption('#stage','queued');
      await check(/Stopped before/);
      await page.selectOption('#stage','prepared');
      await page.selectOption('#exception','normal');
      assert.equal(await brief.innerText(),original);
    }
    for(const situation of ['sale','replacement','rehired','evidence','club','revoked','expired']){
      await page.selectOption('#exception',situation);
      await check(/Access failed on reopening/);
    }
    await page.selectOption('#exception','last-minute');
    assert.match(await brief.innerText(),/Reed opened/);
    for(const viewer of ['other','supporter','successor']){
      await page.selectOption('#reader',viewer);
      await check(/No draft or evidence shared/);
    }
    await page.selectOption('#reader','intended');
    await page.selectOption('#exception','extra');
    await check(/Unexpected instruction/);
    await page.locator('[data-page="hire"]').press('Enter');
    assert.equal(await page.locator('#state').innerText(),'Proposed');
    assert.deepEqual(errors,[]);
    await page.close();
  }
});

test('hire calendar separates manual days, club fees, failed work and provider limits',async t=>{
  const browser=await chromium.launch(process.env.BALLERZ_TEST_BROWSER?{channel:process.env.BALLERZ_TEST_BROWSER}:{});
  t.after(()=>browser.close());
  for(const width of [320,390,1280]){
    const page=await browser.newPage({viewport:{width,height:900}});
    const issues=[];
    page.on('pageerror',err=>issues.push(err.message));
    page.on('request',req=>issues.push(req.url()));
    page.setDefaultTimeout(3500);
    await page.setContent(render());
    await page.waitForSelector('#money tr');
    await page.locator('[data-page="calendar"]').press('Enter');
    const read=()=>page.locator('#forecast').innerText();
    const pick=(i,value)=>page.getByRole('combobox',{name:'Day '+i,exact:true}).selectOption(value);
    const checkWidth=async()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
    await checkWidth();
    assert.match(await read(),/0 BB charged to club · 0 BB returned · 0 attempts · USD 0.00/);
    await pick(1,'complete');
    await pick(2,'revoked');
    await pick(3,'complete');
    assert.match(await read(),/900 BB charged to club · 300 BB returned · 5 attempts · USD 0.10/);
    const daily=page.locator('#breakdown summary');
    assert.match(await daily.nth(2).innerText(),/BB limit/);
    await daily.nth(2).press('Enter');
    assert.match(await page.locator('#breakdown').innerText(),/Manager budget too low/);
    await page.locator('#managerCap').fill('4200');
    assert.match(await daily.nth(2).innerText(),/Completed/);
    await page.locator('#computeCents').fill('10');
    assert.match(await daily.nth(2).innerText(),/Compute limit/);
    await pick(1,'outage');
    assert.match(await read(),/0 BB charged to club · 600 BB returned · 5 attempts · USD 0.10/);
    await daily.first().press('Enter');
    assert.match(await page.locator('#breakdown').innerText(),/Provider budget too low/);
    assert.match(await page.locator('#breakdown').innerText(),/Ends 2026-01-02 at 00:00 GMT/);
    await checkWidth();
    for(const bad of ['','-1','2.5','43']){
      await page.locator('#attemptCap').fill(bad);
      assert.match(await read(),/Check the limits/);
      assert.equal(await daily.count(),0);
    }
    await page.locator('#attemptCap').fill('0');
    assert.match(await read(),/0 BB charged to club · 0 BB returned · 0 attempts/);
    await page.locator('[data-page="hire"]').press('Enter');
    assert.equal(await page.locator('#state').innerText(),'Proposed');
    assert.deepEqual(issues,[]);
    await page.close();
  }
});

test('weekly briefing reflects the same receipts and clears stale evidence on every preview change',async t=>{
  const browser=await chromium.launch(process.env.BALLERZ_TEST_BROWSER?{channel:process.env.BALLERZ_TEST_BROWSER}:{});
  t.after(()=>browser.close());
  for(const width of [320,390,1280]){
    const page=await browser.newPage({viewport:{width,height:900}});
    page.setDefaultTimeout(3500);
    const issues=[];
    page.on('pageerror',e=>issues.push(e.message));
    page.on('request',request=>issues.push(request.url()));
    const read=()=>page.locator('#briefing').innerText();
    const chapter=key=>page.locator('[data-page="'+key+'"]').press('Enter');
    const checkWidth=async()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
    await page.setContent(render());
    await page.waitForSelector('#money tr');
    await chapter('briefing');
    assert.match(await read(),/Awaiting owner decision/);
    await chapter('hire');
    await page.click('#approve');
    await page.click('#deliver');
    const receipt=await page.locator('#receipt').innerText();
    await chapter('briefing');
    assert.match(await read(),/1 of 3 delivered · 1 attempts?/);
    assert.match(await read(),/50% weight/);
    await page.locator('#sources summary').first().press('Enter');
    assert.match(await read(),/Sol Vale · Training log/);
    await page.selectOption('#minute','1019');
    assert.match(await read(),/1 minute to/);
    await page.selectOption('#minute','1020');
    assert.match(await read(),/Team sheet locked/);
    for(const [situation,reason] of [['coach','Coach changed'],['rest','Protected rest'],['transfer','Player no longer'],
      ['club','Club allowance full'],['player','Player allowance full'],['manager','Access changed'],['wallet','Access changed']]){
      await page.selectOption('#situation',situation);
      assert.ok((await read()).includes(reason));
      assert.doesNotMatch(await read(),/Keep Sol fresh/);
      if(reason==='Access changed') assert.equal(await page.locator('#sources').textContent(),'');
      if(situation==='transfer') assert.doesNotMatch(await page.locator('#briefing').textContent(),/Sol Vale|Training log/);
      await checkWidth();
    }
    await page.selectOption('#situation','ready');
    await chapter('hire');
    assert.equal(await page.locator('#receipt').innerText(),receipt);
    await page.click('#revoke');
    await chapter('briefing');
    assert.match(await read(),/Appointment revoked/);
    assert.doesNotMatch(await read(),/Keep Sol fresh/);
    await checkWidth();
    assert.deepEqual(issues,[]);
    await page.close();
  }
});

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
    assert.match(await text('order-totals'),/2 attempted · 1 failed/);
    assert.match(await text('order-totals'),/\$0\.04 estimated compute/);
    assert.match(await text('order-totals'),/300 BB earned · 300 BB returned/);
    await page.fill('#costMillis','');
    assert.doesNotMatch(await text('order-totals'),/estimated compute/);
    await page.fill('#costMillis','25');
    assert.match(await text('order-totals'),/\$0\.05 estimated compute/);
    await page.fill('#costMillis','20');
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
