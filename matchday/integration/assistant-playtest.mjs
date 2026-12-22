// #271. Run directly from matchday. No real wallet, network RPC or persistent club.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Keypair} from '@solana/web3.js';
import {ed25519} from '@noble/curves/ed25519';
import {chromium} from 'playwright';
import {walletLogin} from './wallet-login.mjs';
import {serverEnv} from '../test-support/isolated-server.js';
import {demoKey} from '../scripts/devnet-demo-key.mjs';
import {clubMessage} from '../public/club-message.js';
import {weekMessage} from '../public/week-message.js';
import {squadPath} from '../public/squad-links.js';

const dir=mkdtempSync(join(tmpdir(),'coast-assistant-'));
const key=Keypair.generate(),wallet=String(key.publicKey);
const automated=process.argv.includes('--check');
let server,stopped,browser;
try{
  demoKey(dir,'payer');
  server=spawn(process.execPath,['--import','data:text/javascript,globalThis.fetch=async()=>{throw Error("offline")}','server.js'],{
    env:{...serverEnv(),BALLERZ_DIVISION_DIR:dir,BALLERZ_COAST_RECRUITMENT:'1',BALLERZ_DIVISION_MANAGER:wallet,
      BALLERZ_PLAYTEST_CONTROLS:'1'},stdio:['ignore','pipe','inherit']});
  stopped=once(server,'close');
  const [line]=await Promise.race([once(server.stdout,'data'),stopped.then(()=>{throw Error('Startup failed');})]);
  const origin=String(line).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  const login=await walletLogin(origin,key);
  browser=await chromium.launch({headless:automated,channel:process.env.BALLERZ_TEST_BROWSER});
  const page=await login.page(browser,{viewport:automated?{width:360,height:800}:null});
  page.setDefaultTimeout(12000);
  await page.context().route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  let setup=true;
  const actions=[];
  await page.exposeFunction('approveTrial',async bytes=>{
    const message=Buffer.from(bytes),text=message.toString();
    const order=JSON.parse(text.slice(text.indexOf('{')));
    assert.equal(order.origin,origin);
    assert.equal(order.wallet,wallet);
    const allowed=setup?['reserve','confirm','squadDraft']:['squadAssistant','squadPlan','book','stop'];
    assert.ok(allowed.includes(order.action),'Only free assistant, XI and training changes are available in this trial.');
    assert.equal(text,['book','stop'].includes(order.action)?weekMessage(order):clubMessage(order));
    if(!setup){
      const ok=await page.evaluate(prompt=>confirm(prompt),'Local test wallet · No funds will move.\n\n'+text);
      if(!ok)throw Error('Declined');
    }
    actions.push(order.action);
    return [...ed25519.sign(message,key.secretKey.slice(0,32))];
  });
  await page.addInitScript(({origin,wallet})=>{
    if(location.origin!==origin || window!==top)return;
    window.solflare={publicKey:wallet,connect:async()=>({publicKey:wallet}),
      signMessage:async bytes=>Uint8Array.from(await window.approveTrial([...bytes]))};
  },{origin,wallet});
  const button=name=>page.getByRole('button',{name,exact:true});
  await page.goto(origin+'/division.html');
  await page.getByRole('link',{name:'Choose a name'}).click();
  await page.getByLabel('Club name',{exact:true}).fill('Hazel Bay');
  await button('Reserve name').click();
  await button('Register club').click();
  await page.waitForURL('**/recruit.html');
  await page.locator('#remaining').filter({hasText:'1,000,000 BB'}).waitFor();
  await page.locator('#review').click();
  await page.locator('#confirm').click();
  await page.waitForURL('**/division.html');
  assert.deepEqual(actions,['reserve','confirm','squadDraft']);
  setup=false;
  await page.goto(origin);
  const room=page.locator('.staff > summary');
  await room.filter({hasText:'No assistant'}).waitFor();
  if(automated || process.argv.includes('--keeper')){
    const {clubs:[club]}=await (await login.request(origin+'/api/office')).json();
    const keepers=club.squad.players.filter(p=>p.position==='GK');
    const keeper=keepers.find(p=>p.assessment.developing)??keepers[0];
    await page.goto(origin+squadPath(club.id,keeper.id));
    const readiness=page.locator('#profile .form-readiness');
    await readiness.waitFor();
    const scores=await readiness.locator('li').evaluateAll(rows=>rows.map(row=>[
      Number(row.querySelector('strong').textContent),parseFloat(row.querySelector('i').style.width)]));
    assert.deepEqual(scores,['confidence','morale','sharpness','familiarity','trust','chemistry','fatigue','frustration']
      .map(key=>[keeper.readiness[key],keeper.readiness[key]]));
    assert.deepEqual(await readiness.locator('.lower-better span').allTextContents(),['Fatigue','Frustration']);
    assert.equal(await readiness.locator('aside p').textContent(),keeper.trainingAdvice.replace(/^Training suggestion · /,''));
    const group=page.locator('#profile .rating-profile details').filter({hasText:'Goalkeeping'});
    await group.scrollIntoViewIfNeeded();
    const readings=await group.locator('dd span').allTextContents();
    assert.equal(readings.length,7);
    assert.equal(await group.locator('dd .rating-band').count(),7);
    for(const selector of ['#rows .skill-line','#profile .signing','#profile .rating-overview']){
      assert.ok(await page.locator(selector+' .rating-band').count(),selector);
    }
    const bands=await group.locator('dd .rating-band').evaluateAll(nodes=>nodes.map(bar=>{
      const width=bar.getBoundingClientRect().width;
      const percent=part=>Math.round(parseFloat(getComputedStyle(bar,part).width)*100/width);
      return [percent('::after'),percent('::before')];
    }));
    assert.deepEqual(bands,readings.map(text=>text.split('–').map(Number)));
    if(process.env.BALLERZ_DESK_SHOTS){
      for(const width of [360,1280]){
        await page.setViewportSize({width,height:850});
        await readiness.screenshot({path:join(process.env.BALLERZ_DESK_SHOTS,'readiness-'+width+'.png')});
        await group.evaluate(el=>el.scrollIntoView({block:'center'}));
        await page.screenshot({path:join(process.env.BALLERZ_DESK_SHOTS,'keeper-'+width+'.png')});
      }
      await page.setViewportSize({width:360,height:800});
    }
    for(const reading of readings){
      const [lo,hi]=reading.split('–').map(Number);
      assert.ok(hi>lo && hi-lo<=28);
    }
    if(automated)await page.goto(origin);
  }
  if(!automated){
    if(process.argv.includes('--keeper'))await page.locator('#profile .form-readiness').evaluate(el=>el.scrollIntoView({block:'center'}));
    console.log('Hazel Bay ready. Close the test window when finished.');
    await once(page,'close');
  }else{
    const duties=page.getByRole('combobox',{name:'Duties'});
    const fits=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),page.url());
    const focus=async control=>assert.ok(await control.evaluate(e=>e===document.activeElement));
    const home=async()=>{
      await page.goto(origin);
      await room.waitFor();
      await room.press('Enter');
    };
    // Exercise the same test wallet prompt a person sees, including a refusal.
    let decline=true;
    page.on('dialog',async dialog=>{
      assert.equal(dialog.type(),'confirm');
      assert.ok(dialog.message().startsWith('Local test wallet'));
      if(decline)await dialog.dismiss();
      else await dialog.accept();
    });
    await room.press('Enter');
    await page.keyboard.press('Tab');
    await focus(duties);
    await duties.press('End');
    assert.equal(await duties.inputValue(),'both');
    await page.keyboard.press('Tab');
    await focus(button('Hire assistant'));
    await page.keyboard.press('Enter');
    const recover=page.getByRole('link',{name:'Reload club'});
    await recover.waitFor();
    await focus(recover);
    assert.equal(actions.length,3);
    decline=false;
    await Promise.all([page.waitForEvent('load'),recover.press('Enter')]);
    await room.filter({hasText:'No assistant'}).press('Enter');
    await duties.press('End');
    await button('Hire assistant').press('Enter');
    await room.filter({hasText:'Scouting, XI and training'}).waitFor();
    await room.press('Enter');
    await fits();
    await page.getByRole('link',{name:'Review in role planner'}).press('Enter');
    await page.getByRole('button',{name:/Try assistant XI/}).press('Enter');
    await page.locator('#saved').filter({hasText:'Unsaved changes'}).waitFor();
    const reserve=page.locator('#reserves button').first();
    const id=await reserve.getAttribute('data-player');
    await reserve.press('Enter');
    await focus(page.locator('#role-heading'));
    await page.locator('#swap').press('ArrowDown');
    const picked=page.locator('#shirts button[data-player="'+id+'"]');
    await picked.waitFor();
    await fits();
    assert.deepEqual(actions.slice(3),['squadAssistant']);
    await Promise.all([page.waitForEvent('load'),button('Save club plan').press('Enter')]);
    await picked.waitFor();
    await home();
    await page.getByRole('link',{name:'Manage training'}).press('Enter');
    const plans=page.locator('#plans article');
    const automatic=plans.filter({hasText:'Assistant manager'});
    await automatic.nth(5).waitFor({timeout:40000});
    await fits();
    const trainingTeam=async()=> (await (await login.request(origin+'/api/training')).json()).teams[0];
    const {mint,name}=(await trainingTeam()).plans.find(p=>p.assistant).primary;
    await automatic.first().getByRole('button',{name:'Cancel session for '+name}).press('Enter');
    await page.locator('#left').filter({hasText:'1 / 6'}).waitFor();
    await page.locator('#player').selectOption(mint);
    await button('Sign plan with Solflare').press('Enter');
    await page.locator('#status').filter({hasText:'Session reserved'}).waitFor();
    assert.equal(await automatic.count(),5);
    assert.equal(await plans.count(),6);
    const training=page.url();
    await page.setViewportSize({width:1280,height:800});
    await home();
    await duties.press('Home');
    await page.getByRole('status').filter({hasText:'manual training plans stay in place'}).waitFor();
    await button('Dismiss assistant').press('Enter');
    await room.filter({hasText:'No assistant'}).waitFor();
    await room.press('Enter');
    await fits();
    assert.equal(await page.getByText(/Suggested XI/).count(),0);
    await page.goto(training);
    // The server releases holds on its next 15s tick. The page polls every 15s.
    await page.locator('#left').filter({hasText:'5 / 6'}).waitFor({timeout:40000});
    assert.equal(await automatic.count(),0);
    assert.equal(await plans.count(),1);
    assert.ok((await plans.innerText()).includes(name));
    assert.equal((await trainingTeam()).plans[0].primary.mint,mint);
    const {clubs}=await (await login.request(origin+'/api/office')).json();
    assert.ok(clubs[0].squad.rolePlan.xi.includes(id));
    assert.equal(clubs[0].squad.assistant,'off');
    for(const player of clubs[0].squad.players){
      assert.equal(player.profileRatings,undefined);
      assert.equal(player.assessment.ranges.passing.length,2);
    }
    assert.deepEqual(actions.slice(3),['squadAssistant','squadPlan','stop','book','squadAssistant']);
    console.log('Signed hire, reserve swap, manual training, dismissal and saved plan passed.');
  }
}finally{
  await browser?.close();
  if(server){server.kill();await stopped;}
  rmSync(dir,{recursive:true,force:true});
}
