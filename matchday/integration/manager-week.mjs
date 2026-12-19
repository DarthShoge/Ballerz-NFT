// #235–#238. Real HTTP, browser and SQLite. The test uses a disposable
// key and clock. Production contains no clock override or test login.
import assert from 'node:assert/strict';
import test from 'node:test';
import {constants,copyFileSync,mkdirSync,mkdtempSync,renameSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {Keypair} from '@solana/web3.js';
import {ed25519} from '@noble/curves/ed25519';
import {chromium} from 'playwright';
import {walletLogin} from './wallet-login.mjs';
import {serverEnv} from '../test-support/isolated-server.js';
import {demoKey} from '../scripts/devnet-demo-key.mjs';
import {rounds} from '../public/desk-model.js';

// The regular CI journey stays short. Before a longer playtest run all twelve
// full seasons with BALLERZ_EXTENDED_WEEKS=1. Each has a fresh test wallet,
// recovery directory and season, with public RPC disabled.
const matrix=process.env.BALLERZ_EXTENDED_WEEKS==='1'?
  ['4-4-2','4-3-3','4-2-3-1'].flatMap(shape=>['free','finish','back','spread'].map(kind=>[shape,kind])):
  [['4-3-3','spread']];
for(const [shape,kind] of matrix)test('manager week · '+shape+' · '+kind+' · all 18 rounds and a final return',async t=>{
  const root=mkdtempSync(join(tmpdir(),'manager-week-'));
  let dir=join(root,'original');
  mkdirSync(dir,{mode:0o700});
  const key=Keypair.generate(),wallet=key.publicKey.toString();
  demoKey(dir,'payer');
  let server,stopped,browser,origin,client,page,club,roster,season,spent,trained,signatures=0;
  const start=Date.UTC(2030,0,7,12),issues=[];
  async function stop(){
    if(page){await page.context().close();page=null;}
    if(server){server.kill();await stopped;server=null;}
  }
  t.after(async()=>{await stop();await browser?.close();rmSync(root,{recursive:true,force:true});});
  async function login(day,seconds=0){
    await stop();
    // Step the world across seven real-day boundaries. Each process starts
    // from a private directory. Match simulation still runs normally.
    const delta=start+day*86400000+seconds*1000-Date.now();
    const code='const real=Date.now;Date.now=()=>real()+('+delta+');globalThis.fetch=async()=>{throw Error("offline")}';
    server=spawn(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(code),'server.js'],{
      env:{...serverEnv(),BALLERZ_DIVISION_DIR:dir,BALLERZ_DIVISION_MANAGER:wallet,
        BALLERZ_COAST_RECRUITMENT:'1',BALLERZ_PLAYTEST_CONTROLS:'1'},stdio:['ignore','pipe','inherit']});
    stopped=once(server,'close');
    const [line]=await Promise.race([once(server.stdout,'data'),stopped.then(()=>{throw Error('Startup failed.');})]);
    origin=String(line).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    assert.equal((await fetch(origin+'/api/office')).status,401);
    client=await walletLogin(origin,key);
    page=await client.page(browser,{viewport:day%2?{width:390,height:844}:{width:1280,height:900},
      timezoneId:['Europe/London','Asia/Tokyo','America/Los_Angeles'][day%3]});
    page.setDefaultTimeout(20000);
    page.on('pageerror',e=>issues.push(e.message));
    await page.exposeFunction('approveTest',bytes=>{
      const text=Buffer.from(bytes).toString();
      assert.match(text,/^Ballerz (club office|weekly training)/);
      assert.ok(text.includes(wallet)&&text.includes(origin));
      signatures++;
      return [...ed25519.sign(Uint8Array.from(bytes),key.secretKey.slice(0,32))];
    });
    await page.addInitScript(({wallet,delta})=>{
      const real=Date.now;Date.now=()=>real()+delta;
      window.solflare={publicKey:wallet,connect:async()=>({publicKey:wallet}),
        signMessage:async bytes=>Uint8Array.from(await window.approveTest([...bytes]))};
    },{wallet,delta});
    await page.goto(origin);
    await page.locator('.desk-title').waitFor();
  }
  async function get(path){
    const response=await client.request(origin+'/api/'+path);
    assert.equal(response.status,200,path);
    return response.json();
  }
  const button=name=>page.getByRole('button',{name,exact:true});
  async function interruptedKickoff(day,round){
    // Two separate browser sessions reach the same unopened fixture. Lose
    // the winning reply, attempt a different tactic, then power off mid-game.
    const second=await walletLogin(origin,key);
    const tab=await second.page(browser,{viewport:{width:390,height:844},timezoneId:'Pacific/Auckland'});
    tab.setDefaultTimeout(15000);
    tab.on('pageerror',e=>issues.push(e.message));
    await tab.goto(origin);
    await tab.getByRole('button',{name:'Pick team',exact:true}).waitFor();
    await Promise.all([button('Pick team').click(),tab.getByRole('button',{name:'Pick team',exact:true}).click()]);
    const lock=p=>p.getByRole('button',{name:/Lock team sheet/});
    await Promise.all([lock(page).waitFor(),lock(tab).waitFor()]);
    const fixture=new URL(page.url()).searchParams.get('fixture');
    assert.ok(fixture);
    assert.equal(new URL(tab.url()).searchParams.get('fixture'),fixture);
    const path='/api/fixtures/'+fixture;
    let submitted;
    await page.route(origin+path+'/ready',async route=>{
      submitted=route.request().postDataJSON();
      const reply=await route.fetch();
      assert.equal(reply.status(),200);
      await route.abort('failed');
    });
    const dropped=page.waitForEvent('requestfailed',{predicate:req=>req.url()===origin+path+'/ready'});
    await lock(page).click();
    await dropped;
    const headers={Authorization:'Bearer club','Content-Type':'application/json'};
    const post=(login,url,body)=>login.request(origin+url,{method:'POST',headers,body:JSON.stringify(body)});
    const conflict={...submitted,tactic:submitted.tactic==='wing'?'press':'wing'};
    assert.equal((await post(second,path+'/ready',conflict)).status,409);
    assert.equal((await post(client,path+'/ready',submitted)).status,200);
    const read=await second.request(origin+path,{headers});
    assert.equal(read.status,200);
    const state=await read.json();
    assert.ok(state.live && state.teamSheetLocked);
    assert.equal(state.plans[0].tactic,submitted.tactic);
    assert.equal(state.plans[1],null);
    await tab.context().close();
    const stale=client.cookie;
    await login(day,5400);
    assert.equal((await fetch(origin+path,{headers:{...headers,cookie:stale}})).status,401);
    const after=await get('division');
    assert.equal(after.completed,round);
    assert.equal(after.games.find(g=>g.fixture===fixture).round,round);
    assert.equal((await post(client,'/api/division',{season,round})).status,409);
    const record=await client.request(origin+path,{headers});
    const finished=await record.json();
    assert.ok(finished.result && finished.clubReport && !finished.live);
    assert.equal(finished.plans[0].tactic,submitted.tactic);
    assert.equal(after.receipts.filter(r=>r.round===round).length,1);
    const squad=(await get('office')).clubs.find(c=>c.id===club);
    assert.equal(squad.form.filter(g=>g.fixture===fixture).length,1);
    assert.equal((await get('division')).receipts.length,round+1);
    t.diagnostic('Two sessions, lost kickoff reply, rejected conflicting plan, offline full time and a single league receipt.');
  }
  const checkSeason=async n=>{
    const league=await get('division');
    assert.equal(league.season,season);
    assert.equal(league.club.id,club);
    assert.equal(league.completed,n);
    assert.equal(league.recovery.state,'verified');
    assert.ok(league.recovery.round<=n);
    assert.deepEqual(Object.keys(league.recovery).sort(),['at','round','state']);
    assert.equal(league.games.filter(g=>g.final).length,n*5);
    assert.equal(league.table.length,10);
    assert.ok(league.table.every(row=>row.played===n));
    assert.equal(new Set(league.receipts.map(r=>r.hash)).size,n+1);
    assert.equal(league.receipts.length,n+1);
    const team=(await get('office')).clubs.find(c=>c.id===club).squad;
    assert.deepEqual(team.players.map(p=>p.id),roster);
    assert.equal(team.recruitment.spentBB,spent);
    assert.equal(team.recruitment.expiredBB,1000000-spent);
    assert.equal(team.recruitment.claims.reduce((v,c)=>v+c.fundedBB,0),spent);
    assert.ok(!JSON.stringify(team).includes('"ceiling"'));
  };
  browser=await chromium.launch(process.env.BALLERZ_TEST_BROWSER?{channel:process.env.BALLERZ_TEST_BROWSER}:{});
  await login(0);
  await page.getByRole('link',{name:'Choose a name',exact:true}).first().click();
  await page.getByLabel('Club name',{exact:true}).fill('Windmill Park');
  await button('Reserve name').click();await button('Register club').click();
  await page.waitForURL('**/recruit.html');
  await page.locator('#shapeName').filter({hasText:/^4-/}).waitFor();
  if(await page.inputValue('#shape')!==shape)await page.selectOption('#shape',shape);
  await page.locator('#shapeName').filter({hasText:shape}).waitFor();
  if(await page.inputValue('#preset')!==kind)await page.selectOption('#preset',kind);
  await page.locator('#remaining').filter({hasText:kind==='free'?/^1,000,000 BB$/:/^0 BB$/}).waitFor();
  const picks=(await get('division/draft')).params;
  await login(0,30);
  assert.deepEqual((await get('division/draft')).params,picks);
  await page.locator('.headline a.solid').click();
  await page.click('#review');await page.click('#confirm');
  await page.waitForURL('**/division.html');
  const registered=(await get('office')).clubs.find(c=>c.role==='owner');
  club=registered.id;
  roster=registered.squad.players.map(p=>p.id);
  season=(await get('division')).season;
  spent=registered.squad.recruitment.spentBB;
  assert.equal(spent,kind==='free'?0:1000000);
  assert.equal(registered.squad.rolePlan.formation,shape);
  assert.equal(registered.squad.recruitment.claims.length,kind==='free'?0:kind==='spread'?10:6);
  await page.goto(origin+'/weekly.html');
  await page.check('#repeat');
  trained=await page.inputValue('#player');
  await page.locator('#summary').filter({hasText:/100%.*Repeat each game week.*5 of 6/}).waitFor();
  await page.click('#save');
  await page.locator('#status').filter({hasText:'Session reserved'}).waitFor();
  assert.equal(signatures,4);
  let n=0;
  for(const [day,target] of rounds.entries()){
    if(day>0)await login(day);
    if(day===3){
      // Rehearse day four with only a verified standalone checkpoint and
      // the same disposable signer. Never launch both servers together.
      const prior=await get('division'),cookie=client.cookie;
      await checkSeason(n);
      assert.equal(prior.recovery.round,n);
      const weekday=new Date(prior.recovery.at).getUTCDay();
      const checkpoint=join(dir,'recovery',season+'-'+weekday+'.sqlite');
      await stop();
      const fresh=join(root,'recovered');
      mkdirSync(fresh,{mode:0o700});
      copyFileSync(checkpoint,join(fresh,'recruitment.sqlite'),constants.COPYFILE_EXCL);
      renameSync(join(dir,'payer.json'),join(fresh,'payer.json'));
      dir=fresh;
      await login(day,10);
      assert.equal((await fetch(origin+'/api/office',{headers:{cookie}})).status,401);
      const recovered=await get('division');
      assert.deepEqual(recovered.record,prior.record);
      assert.deepEqual(recovered.table,prior.table);
      assert.deepEqual(recovered.receipts.map(r=>r.hash),prior.receipts.map(r=>r.hash));
      await checkSeason(n);
      t.diagnostic('Resumed round '+(n+1)+' from a standalone checkpoint with the same squad, table, appearances and receipts.');
    }
    await login(day,1800);
    await checkSeason(n);
    const training=await get('training');
    const team=training.teams.find(t=>t.id==='office:'+club);
    assert.equal(team.trained,18);
    assert.equal(team.available,5);
    assert.equal(team.players.find(p=>p.mint===trained).remaining,1);
    const current=team.report.filter(r=>r.week===training.week);
    assert.equal(current.length,1);
    assert.equal(current[0].status,'completed');
    if(day===1){
      await page.goto(origin+'/weekly.html');
      await page.locator('#progress').filter({hasText:'1 completed'}).waitFor();
      const row=page.locator('#report article').first();
      await row.filter({hasText:/Completed.*100%.*0\.600 \/ 100/}).waitFor();
      await row.getByRole('button',{name:'Plan next session'}).press('Enter');
      assert.equal(await page.inputValue('#player'),trained);
      assert.equal(await page.isChecked('#repeat'),false);
      await page.locator('#summary').filter({hasText:/50%.*4 of 6/}).waitFor();
      assert.equal(signatures,4);
      await row.getByRole('link',{name:'Profile'}).click();
      await page.locator('#profile h2').filter({hasText:current[0].name}).waitFor();
      await page.goto(origin);await page.locator('.desk-title').waitFor();
    }
    assert.ok(await page.locator('.coast-bar').innerText().then(txt=>txt.includes('Day '+(day+1)+' ')));
    while(n<target){
      if(n===4){
        await interruptedKickoff(day,n+1);
        await checkSeason(++n);
        continue;
      }
      await button('Pick team').click();
      await page.getByRole('button',{name:/Lock team sheet/}).click();
      for(let i=0;i<24;i++){
        const fast=page.locator('[data-action="fast-forward"]');
        await fast.waitFor();
        const result=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/fast-forward'));
        await fast.click();
        if((await (await result).json()).result)break;
      }
      await page.getByRole('link',{name:'League table',exact:true}).click();
      n++;
      await page.locator('#stage').filter({hasText:n===18?'Final standings':'Round '+(n+1)+' of 18'}).waitFor();
      await page.goto(origin);
      await page.locator('.desk-title').waitFor();
      assert.doesNotMatch(await page.locator('main').innerText(),/undefined|\bNaN\b/);
    }
    await checkSeason(n);
    t.diagnostic('Day '+(day+1)+', '+n+' rounds, '+(n+1)+' distinct pending receipts, 18 trained');
  }
  await login(7);
  await checkSeason(18);
  assert.equal((await get('division')).recovery.round,18);
  await page.getByRole('link',{name:'View final table'}).waitFor();
  await page.locator('.rail a[href="/#week"]').click();
  await page.locator('.week-nav [aria-pressed=true]').filter({hasText:'Day 7'}).waitFor();
  assert.equal(await page.locator('.week-nav button').filter({hasText:'Done'}).count(),7);
  assert.equal(await page.locator('.day-summary .previous-game').count(),2);
  await page.locator('.desk-title a').click();
  await page.locator('.record-link').click();
  const totals=page.getByRole('table',{name:'Coast League player totals'});
  await totals.waitFor();
  assert.equal(await totals.locator('tbody tr').count(),18);
  assert.equal((await totals.locator('tbody td:nth-child(3)').allTextContents()).reduce((s,n)=>s+(Number(n)||0),0),18*11);
  await page.getByRole('link',{name:'Back to desk',exact:true}).click();
  await page.getByRole('link',{name:'View final table'}).waitFor();
  assert.equal(await button('Pick team').count(),0);
  assert.equal(signatures,4);
  assert.deepEqual(issues,[]);
});
