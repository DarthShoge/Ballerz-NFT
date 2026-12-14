import {walletLogin} from './wallet-login.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile,spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync,writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { chromium } from 'playwright';
import { rankingFixture,signText } from './ranking-fixture.mjs';

test('manager signs ordered preferences from Match centre and the operator records one allocation',async t=>{
  const f=rankingFixture(t),pool=f.publish();
  const server=spawn(process.execPath,[fileURLToPath(new URL('../server.js',import.meta.url))],{
    env:{...process.env,HOST:'127.0.0.1',PORT:'0',FIXTURE_DB:f.file},stdio:['ignore','pipe','pipe']});
  const stopped=once(server,'close');
  let browser;
  try {
    const [line]=await Promise.race([once(server.stdout,'data'),stopped.then(()=>{throw Error('Matchday startup failed.');})]);
    const origin=String(line).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    const login=await walletLogin(origin,f.keys.northbank);
    browser=await chromium.launch(process.env.BALLERZ_TEST_BROWSER?{channel:process.env.BALLERZ_TEST_BROWSER}:{});
    const page=await login.page(browser);
    await page.exposeFunction('signRanking',bytes=>Array.from(Buffer.from(signText(Buffer.from(bytes),f.keys.northbank),'base64')));
    await page.addInitScript(address=>{
      window.solflare={publicKey:address,connect:async()=>({publicKey:address}),
        signMessage:async bytes=>new Uint8Array(await window.signRanking(Array.from(bytes)))};
    },f.config.managers.northbank);
    await page.goto(origin);
    await page.getByRole('link',{name:'Youth intake'}).click();
    await page.getByRole('heading',{name:'Original succession reserve'}).waitFor();
    await page.getByText(/Three eligible unfunded intakes/).waitFor();
    assert.equal(await page.locator('#reserved li').count(),5);
    assert.equal(await page.locator('#regular li').count(),5);
    await page.getByLabel('Club',{exact:true}).selectOption('northbank');
    await page.getByLabel('Retired player mint').fill(f.claims[0]);
    const choices=pool.reserved.slice(1,3);
    for (const mint of choices) {
      await page.getByLabel('Next preference').selectOption(mint);
      await page.getByRole('button',{name:'Add choice'}).click();
    }
    await page.getByText(/Rehearsal only/).waitFor();
    const max=Math.max(...choices.map(m=>pool.prospects.find(p=>p.mint===m).afterCredit));
    assert.ok((await page.locator('#maximum').textContent()).includes(max.toLocaleString()));
    const downloading=page.waitForEvent('download',{timeout:15000});
    await page.getByRole('button',{name:'Sign and download ranking'}).click();
    const input=join(f.dir,'signed.json');await (await downloading).saveAs(input);
    assert.deepEqual(JSON.parse(readFileSync(input)).choices,choices);
    const operator=join(f.dir,'operator.json');
    writeFileSync(operator,JSON.stringify({ledger:f.ledger,controlGroups:f.config.controlGroups,youthIntake:{...f.config,sporting:f.file}}));
    const script=fileURLToPath(new URL('../scripts/ranked-intake.mjs',import.meta.url));
    const submit=async()=>JSON.parse((await promisify(execFile)(process.execPath,[script,'submit',operator,input])).stdout);
    assert.deepEqual(await Promise.all([submit(),submit()]),[{revision:1},{revision:1}]);
    f.time(f.closesAt);
    const result=f.desk.allocate(f.opensAt,f.config);
    assert.deepEqual(result.picks.map(p=>p.mint),[choices[0]]);
    const evidence=JSON.parse((await promisify(execFile)(process.execPath,[script,'entitlements',operator,input])).stdout);
    const winner=evidence.find(row=>row.claim===f.claims[0]);
    assert.deepEqual(winner.seasons,[{year:1,weeks:26},{year:2,weeks:26}]);
    assert.equal(winner.skipped,false);
    assert.ok(!JSON.stringify(await (await login.request(origin+'/api/intake')).json()).includes(f.claims[0]));
    await page.reload();
    await page.getByRole('heading',{name:'Allocation by pass'}).waitFor();
    assert.match(await page.locator('#picks').textContent(),/Pass 1 · northbank/);
    assert.equal(await page.locator('#regular li').count(),9);
    assert.equal(await page.locator('#rank-form').isVisible(),false);
  } finally {
    try {await browser?.close();} finally {server.kill();await stopped;}
  }
});
