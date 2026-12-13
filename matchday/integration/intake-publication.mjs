import {walletLogin} from './wallet-login.mjs';
import assert from 'node:assert/strict';
import { execFile,spawn } from 'node:child_process';
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { chromium } from 'playwright';

export async function intakePublication(rpc,world,config,ledger,sporting,creditMint,prospect) {
  const script=fileURLToPath(new URL('../scripts/publish-intake.mjs',import.meta.url));
  const manifest=join(world,'intake.json'), operator=join(world,'intake-operator.json'), catalogue=join(world,'titles.json');
  writeFileSync(catalogue,JSON.stringify([creditMint,String(prospect)].map(mint=>({mint,position:'FW',kind:'tradeable'}))));
  writeFileSync(operator,JSON.stringify({ledger,validatorGenesis:config.genesis,youthIntake:{...config.youthIntake,catalogue}}));
  writeFileSync(manifest,JSON.stringify({opensAt:Date.now()+600000,throughYear:5}));
  const publish=async()=>JSON.parse((await promisify(execFile)(process.execPath,[script,operator,manifest],{
    env:{...process.env,BALLERZ_DEVNET_RPC:rpc.rpcEndpoint}})).stdout);
  const [report,concurrent]=await Promise.all([publish(),publish()]);
  assert.deepEqual([report.retirements,report.availableStock,report.newReplacements],[1,1,0]);
  assert.deepEqual(concurrent,report);
  assert.deepEqual(await publish(),report);
  const server=spawn(process.execPath,[fileURLToPath(new URL('../server.js',import.meta.url))],{
    env:{...process.env,HOST:'127.0.0.1',PORT:'0',FIXTURE_DB:sporting},stdio:['ignore','pipe','pipe']});
  const stopped=once(server,'close');
  let browser;
  try {
    const [line]=await Promise.race([once(server.stdout,'data'),stopped.then(()=>{throw Error('Matchday startup failed.');})]);
    const origin=String(line).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    const login=await walletLogin(origin);
    browser=await chromium.launch();
    const page=await login.page(browser);
    await page.goto(origin);
    await page.getByRole('link',{name:'Youth intake'}).click();
    await page.getByRole('heading',{name:'Places by position'}).waitFor();
    assert.deepEqual(await page.getByRole('row',{name:/Forwards/}).getByRole('cell').allTextContents(),['1','0','1']);
    assert.equal((await login.request(origin+'/api/intake',{method:'POST'})).status,405);
    assert.deepEqual(await (await login.request(origin+'/api/intake')).json(),report);
    assert.ok(!JSON.stringify(report).includes(creditMint));
  } finally {
    try {await browser?.close();} finally {server.kill();await stopped;}
  }
}
