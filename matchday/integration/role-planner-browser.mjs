import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

test('a manager checks proposed keeper promises from Match centre and can revise the draft',async()=>{
  const server=spawn(process.execPath,[fileURLToPath(new URL('../server.js',import.meta.url))],{
    env:{...process.env,HOST:'127.0.0.1',PORT:'0',FIXTURE_DB:':memory:'},stdio:['ignore','pipe','pipe']});
  const stopped=once(server,'close');
  let browser;
  try {
    const [line]=await Promise.race([once(server.stdout,'data'),stopped.then(()=>{throw Error('Matchday startup failed.');})]);
    const origin=String(line).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    browser=await chromium.launch(process.env.BALLERZ_TEST_BROWSER?{channel:process.env.BALLERZ_TEST_BROWSER}:{});
    const page=await browser.newPage({viewport:{width:390,height:844}});
    await page.goto(origin);await page.getByRole('link',{name:'Role planner'}).click();
    const add=page.getByRole('button',{name:'Check and add promise'});
    await page.getByLabel('Player',{exact:true}).selectOption('northbank-1');
    await add.click();
    await page.getByText('Added Leon Farrow to the draft.').waitFor();
    await page.getByLabel('Player',{exact:true}).selectOption('northbank-12');
    await add.click();
    await page.getByText(/540 of 720 league minutes/).waitFor();
    assert.equal(await page.locator('#promises li').count(),1);
    await page.getByLabel('Acceptable role').selectOption('rotation');await add.click();
    assert.match(await page.locator('#summary').textContent(),/540 of 540 league minutes fit/,await page.locator('main').innerText());
    await page.getByLabel('Club',{exact:true}).selectOption('eastport');
    await page.getByText('No promises in this draft.').waitFor();
    await page.getByLabel('Formation for the review period').selectOption('3-5-2');
    await page.getByLabel('Club',{exact:true}).selectOption('northbank');
    assert.equal(await page.getByLabel('Formation for the review period').inputValue(),'4-4-2');
    assert.equal(await page.locator('#promises li').count(),2);
    await page.getByRole('button',{name:'Remove Leon Farrow'}).click();
    await page.getByText(/180 of 180 league minutes fit/).waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  } finally {
    try {await browser?.close();} finally {server.kill();await stopped;}
  }
});
