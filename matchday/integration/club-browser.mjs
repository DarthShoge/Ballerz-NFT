import {clubPlaytest} from './club-playtest.mjs';
import {DatabaseSync} from 'node:sqlite';
import {textContrast} from './text-contrast.mjs';
import {fundedReceipts} from './starter-receipts.mjs';
import {digest} from '../src/starter-stock.js';
import {walletLogin} from './wallet-login.mjs';
import {PublicKey,Keypair} from '@solana/web3.js';
import {ed25519} from '@noble/curves/ed25519';
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openStore} from '../src/local-store.js';
import {advanceLiveFixture} from '../src/live-fixture.js';

test('Solflare playtest from manager home through name review, appointment, friendly, recovery and handover',async()=>{
  // Only the validator-backed scenarios require the native LiteSVM binding.
  // The full CI invocation still loads both worlds and runs every test.
  const {clubWorld}=await import('./club-world.mjs');
  const dir=mkdtempSync(join(tmpdir(),'club-browser-')),file=join(dir,'fixtures.sqlite');
  const server=spawn(process.execPath,[fileURLToPath(new URL('../server.js',import.meta.url))],{
    env:{...process.env,HOST:'127.0.0.1',PORT:'0',FIXTURE_DB:file},stdio:['ignore','pipe','inherit']});
  const stopped=once(server,'close');
  let browser,store;
  try{
    const [line]=await Promise.race([once(server.stdout,'data'),stopped.then(()=>{throw Error('Startup failed.');})]);
    const origin=String(line).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    store=openStore(file);
    browser=await chromium.launch(process.env.BALLERZ_TEST_BROWSER?{channel:process.env.BALLERZ_TEST_BROWSER}:{});
    async function member(width,key=Keypair.generate()){
      const login=await walletLogin(origin,key);
      const page=await login.page(browser,{viewport:{width,height:850}});
      page.setDefaultTimeout(8000);
      page.on('pageerror',e=>console.error(e.message));
      await page.exposeFunction('approveClub',bytes=>{
        const message=Buffer.from(bytes);
        assert.match(message.toString(),/^Ballerz (club office|weekly training v1)/);
        assert.ok(message.toString().includes(login.wallet));
        return [...ed25519.sign(message,key.secretKey.slice(0,32))];
      });
      await page.addInitScript(address=>{
        window.solflare={publicKey:address,connect:async()=>({publicKey:address}),
          signMessage:async bytes=>Uint8Array.from(await window.approveClub([...bytes]))};
      },login.wallet);
      return {...login,page};
    }
    async function click(page,name){
      const response=page.waitForResponse(r=>r.url()===origin+'/api/office' && r.request().method()==='POST');
      await page.getByRole('button',{name,exact:true}).click();
      const r=await response;
      assert.equal(r.status(),200,name);
      if(name!=='Accept ownership')await page.locator('#status').filter({hasText:/^Club office updated\./}).waitFor();
    }
    // Only the test harness holds the disposable sponsor. The HTTP process never receives its key.
    const a=Keypair.generate(),g=Keypair.generate(),b=Keypair.generate();
    const owner=await member(390,a),guardian=await member(1280,g),next=await member(390,b);
    const page=owner.page,url=origin+'/club.html';
    await page.route('**/api/office',route=>route.abort('internetdisconnected'),{times:1});
    await page.goto(url);
    await page.getByRole('button',{name:'Reload club status'}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Reserve name'}).count(),0);
    await page.getByRole('button',{name:'Reload club status'}).press('Enter');
    await page.getByRole('button',{name:'Reserve name'}).waitFor();
    assert.equal((await fetch(origin+'/api/office')).status,401);
    assert.equal((await owner.request(origin+'/api/office',{method:'POST',body:'{}'})).status,403);
    await page.goto(origin);
    await page.getByRole('heading',{name:'Start your club'}).waitFor();
    assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
    assert.equal(await page.getByText(/Northbank Athletic/).count(),0);
    await page.route('**/api/office',route=>route.fulfill({status:503,body:'Unavailable'}),{times:1});
    await page.getByRole('button',{name:'Refresh',exact:true}).click();
    await page.getByText(/Could not check your club/).waitFor();
    assert.equal(await page.getByRole('link',{name:'Choose a name'}).count(),0);
    await page.getByRole('button',{name:'Refresh',exact:true}).click();
    await page.getByRole('link',{name:'Choose a name'}).click();
    assert.ok(await page.getByLabel('Club name',{exact:true}).inputValue());
    await page.getByLabel('Club name',{exact:true}).fill('Arsenal FC');
    await click(page,'Reserve name');
    await page.getByText(/Under review until/).waitFor();
    await page.goto(origin);
    await page.getByRole('heading',{name:'Arsenal FC'}).waitFor();
    await page.getByRole('link',{name:'View reservation'}).click();
    await page.getByText(/Under review until/).waitFor();
    const [review]=store.office.queue();
    store.office.resolve(review.ticket,'rejected','Protected brand');
    await page.goto(origin);
    await page.getByRole('link',{name:'Name decision · @arsenal-fc'}).click();
    await page.reload();
    await page.getByText('Appeal @arsenal-fc').click();
    await page.getByLabel('Supporting evidence').fill('Test evidence');
    await click(page,'Submit appeal');
    await click(page,'Release name');
    await page.getByLabel('Club name',{exact:true}).fill('Hazel Vale');
    await click(page,'Reserve name');
    const returning=await member(390,a);
    await returning.page.goto(origin);
    await returning.page.getByRole('link',{name:'Finish registration'}).waitFor();
    const viewport=returning.page.viewportSize();
    for(const width of [390,651,768,821,1440]){
      await returning.page.setViewportSize({...viewport,width});
      const ratio=await textContrast(returning.page.locator('#guidance'));
      assert.ok(ratio>=4.5,'Reservation text at '+width+'px has contrast '+ratio);
    }
    await returning.page.setViewportSize(viewport);
    await guardian.page.goto(origin);
    await guardian.page.getByRole('heading',{name:'Start your club'}).waitFor();
    assert.equal(await guardian.page.getByText(/Hazel Vale/).count(),0);
    await page.goto(origin);
    await page.getByRole('link',{name:'Finish registration'}).click();
    await click(page,'Register club');
    await page.getByRole('link',{name:'Go to manager home'}).click();
    await page.getByRole('heading',{name:'Hazel Vale'}).waitFor();
    await returning.page.reload();
    await returning.page.getByRole('heading',{name:'Hazel Vale'}).waitFor();
    await page.getByRole('link',{name:'Choose your squad'}).click();
    assert.equal(await page.getByRole('button',{name:'Register club'}).count(),0);
    const current=()=>store.office.view(owner.wallet).clubs[0];
    const c=current();
    await page.getByText('Rename club',{exact:true}).click();
    await page.getByLabel('Club name',{exact:true}).fill('Hazel Athletic');
    await click(page,'Reserve name');
    await click(page,'Confirm rename');
    const renamed=current();
    await page.getByText('Preview funded recruitment',{exact:true}).click();
    await page.getByText('Compare players',{exact:true}).waitFor();
    await page.getByText(/Full swap pool/).click();
    await page.getByRole('button',{name:/^Compare /}).nth(3).click();
    await click(page,'Use free squad');
    await page.goto(origin);
    await page.getByRole('heading',{name:'Hazel Athletic'}).waitFor();
    await page.getByText(/18 registered · 12 academy/).waitFor();
    const calendar=page.locator('#calendar');
    await calendar.getByText('Opening cup · Home').waitFor();
    await calendar.getByRole('button',{name:'Results (0)'}).click();
    await calendar.getByText('No competitive results yet.').waitFor();
    await calendar.getByRole('button',{name:'Friendlies (0)'}).click();
    await calendar.getByText(/Start a friendly/).waitFor();
    assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
    assert.equal((await fetch(origin+'/api/training')).status,401);
    await page.getByRole('link',{name:'First team',exact:true}).click();
    await page.locator('#workspace').waitFor({state:'visible'});
    const selected=current().squad.players[4];
    assert.ok(await page.locator('#profile').isHidden());
    assert.equal(await page.locator('#rows tr').count(),18);
    await page.getByLabel('Find a player').fill(selected.name);
    await page.locator('#rows').getByRole('button',{name:selected.name}).click();
    await page.getByRole('heading',{name:selected.name}).waitFor();
    assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
    const profileUrl=page.url();
    await guardian.page.goto(profileUrl);
    await guardian.page.getByText(/No available squad/).waitFor();
    assert.equal(await guardian.page.getByText(selected.name).count(),0);
    await page.getByRole('link',{name:'Train this player'}).click();
    await page.getByText('6 / 6',{exact:true}).waitFor();
    const playerUrl=page.url();
    await guardian.page.goto(playerUrl);
    await guardian.page.getByText(/unavailable to this wallet/).waitFor();
    assert.ok(await guardian.page.locator('#workspace').isHidden());
    await page.getByText('6 / 6',{exact:true}).waitFor();
    assert.equal(await page.locator('#player').inputValue(),selected.id);
    await page.getByRole('link',{name:'View player profile'}).click();
    await page.getByRole('heading',{name:selected.name}).waitFor();
    await page.getByRole('button',{name:/All players/}).click();
    await page.locator('#profile').waitFor({state:'hidden'});
    assert.ok(await page.locator('#profile').isHidden());
    await page.locator('#rows').getByRole('button',{name:selected.name}).click();
    await page.getByRole('link',{name:'Train this player'}).click();
    await page.getByText('6 / 6',{exact:true}).waitFor();
    await page.locator('#condition').getByText(/Ability 200–250 \/ 1,000 .*Available for training/).waitFor();
    assert.equal(await page.locator('#teams').inputValue(),'office:'+c.id);
    await page.locator('#backup').selectOption({index:1});
    await page.locator('#alternative').selectOption('passing');
    await page.getByLabel('Repeat every game week').check();
    await page.getByRole('button',{name:'Sign plan with Solflare'}).click();
    await page.getByText('5 / 6',{exact:true}).waitFor();
    await page.reload();
    await page.locator('#plans').getByText(/Backup .*Passing/).waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.getByRole('button',{name:'Stop plan'}).click();
    await page.getByText('6 / 6',{exact:true}).waitFor();
    assert.deepEqual((await (await guardian.request(origin+'/api/training')).json()).teams,[]);
    await page.goto(url);
    await page.getByRole('button',{name:'Submit competitive sheet'}).waitFor();
    await page.getByText('Check the eleven players before signing').press('Enter');
    assert.equal(await page.locator('.starter-fixture ol li').count(),11);
    assert.ok(!current().squad.sheet.receipt);
    await page.getByRole('combobox',{name:'Formation',exact:true}).selectOption('4-3-3');
    await page.getByRole('combobox',{name:'Playing style',exact:true}).selectOption('counter');
    const pitch=page.locator('.team-pitch');
    assert.equal(await pitch.locator('button').count(),11);
    await pitch.getByRole('button',{name:/^LW ·/}).click();
    const player=page.getByLabel('Player at LW');
    const reserve=await player.locator('option').filter({hasText:'Reserve'}).first().getAttribute('value');
    await player.selectOption(reserve);
    const specialist=page.getByRole('combobox',{name:'Penalties',exact:true});
    await specialist.selectOption(reserve);
    await pitch.getByRole('button',{name:/^ST ·/}).click();
    await page.getByLabel('Player at ST').selectOption(reserve);
    assert.equal(await specialist.inputValue(),reserve);
    assert.match(await page.locator('.starter-fixture ol li').nth(9).textContent(),/Penalties/);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await click(page,'Submit competitive sheet');
    await page.getByText(/Sheet received/).waitFor();
    assert.equal(current().squad.sheet.receipt.xi[9],reserve);
    assert.deepEqual(current().squad.sheet.receipt.setPieces,{penalty:reserve});
    await page.reload();
    await page.getByText(/Review starting XI/).click();
    assert.equal(await specialist.inputValue(),reserve);
    await specialist.selectOption('');
    assert.equal(await page.getByRole('combobox',{name:'Formation',exact:true}).inputValue(),'4-3-3');
    assert.equal(await page.getByRole('combobox',{name:'Playing style',exact:true}).inputValue(),'counter');
    await pitch.getByRole('button',{name:/^ST ·/}).click();
    assert.equal(await page.getByLabel('Player at ST').inputValue(),reserve);
    await page.getByRole('combobox',{name:'Playing style',exact:true}).selectOption('press');
    await click(page,'Revise competitive sheet');
    assert.equal(current().squad.sheet.receipt.xi.length,11);
    assert.equal(current().squad.sheet.receipt.tactic,'press');
    assert.equal(current().squad.sheet.receipt.setPieces,undefined);
    await page.goto(origin);
    await calendar.getByRole('link',{name:'Revise team sheet'}).click();
    await page.getByText('4-3-3 · High press').waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    const admin=cmd=>JSON.parse(execFileSync(process.execPath,
      [fileURLToPath(new URL('../scripts/founder-review.mjs',import.meta.url)),file],
      {input:JSON.stringify(cmd),encoding:'utf8'}));
    const queue=()=>admin({action:'queue'})[0];
    const panel=()=>page.getByText('Founder admission',{exact:true}).click();
    await panel();await click(page,'Request human verification');
    assert.equal(queue().route,'manual');
    admin({...queue(),action:'deny',reason:'incomplete'});
    await page.reload();
    await page.getByText('Verification was incomplete.').waitFor();
    await click(page,'Request an appeal');
    assert.equal(queue().state,'appeal');
    admin({...queue(),action:'verify',person:'a'.repeat(64),controller:'b'.repeat(64)});
    await page.reload();await panel();
    await page.getByText('Founder #1',{exact:true}).waitFor();
    await page.getByText(/250,000 test BB/).waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.ok(!(await (await guardian.request(origin+'/api/office')).text()).includes(queue().ticket));
    // Temporary browser fixture only. The Agave journey tests production posting verification.
    const rival=await member(1080);
    await rival.page.goto(url);
    await rival.page.getByLabel('Club name',{exact:true}).fill('Zephyr Meadow');
    await click(rival.page,'Reserve name');await click(rival.page,'Register club');
    await rival.page.getByText('Founder admission',{exact:true}).click();
    await click(rival.page,'Use game credential');
    const peer=admin({action:'queue'})[1];
    admin({...peer,action:'verify',person:'c'.repeat(64),controller:'d'.repeat(64)});
    const seedDB=new DatabaseSync(file);
    try{
      for(const club of [c.id,peer.club]){
        for(const [purpose,unit,amount] of [['founderStarter',250000,5000000],['founderKit',5000,250000],['prize',1000,2700000]]){
          const id=club+purpose;
          const entry={id,club,source:'initial',purpose,unit,amount,action:'open',network:'test',fee:0,rent:0,funder:'pilot'};
          seedDB.prepare("INSERT INTO treasury_postings VALUES('test',?,?)").run(id,JSON.stringify(entry));
        }
      }
    }finally{seedDB.close();}
    const starts=Date.now()+5*86400000;
    for(const [seat,target] of [['home',page],['away',rival.page]]){
      admin({action:'invite',starts,round:'one',seat});
      await target.reload();await click(target,'Accept funded place');
    }
    const round=store.office.starters.admin({action:'open',id:'intake',year:1,seed:'a'.repeat(64),commit:digest('reveal','synthetic'),
      entries:[{club:c.id,tier:'lower'},{club:peer.club,tier:'upper'}]});
    await page.reload();await rival.page.reload();
    await page.getByText('Compare players',{exact:true}).waitFor();
    await page.locator('.recruit-pair').getByText('Prospect',{exact:true}).waitFor();
    // Prepared payroll closings, like the club fixture's synthetic treasury.
    store.worldStart(Date.now()-52*86400000);
    const wages=new DatabaseSync(file);
    try{
      wages.exec(`CREATE TABLE IF NOT EXISTS wage_closings(club TEXT,year INTEGER,due TEXT,paid TEXT,
        arrears TEXT,carry TEXT,slot INTEGER,checkedAt INTEGER,PRIMARY KEY(club,year))`);
      const balance=wages.prepare("INSERT OR REPLACE INTO wage_closings VALUES(?,1,'500',?,?,'0',1,?)");
      for(const debt of [500,1]){
        balance.run(c.id,String(500-debt),String(debt),Date.now());
        await page.goto(origin);
        await page.getByText(debt+' test BB outstanding. Incoming transfers are blocked.').waitFor();
        await page.getByRole('link',{name:'Recruitment · Paused'}).click();
        await page.getByText(/Settle overdue wages to lift/).waitFor();
        assert.equal(await page.getByRole('button',{name:'Choose for draw'}).count(),0);
      }
      balance.run(c.id,'500','0',Date.now());
      await page.goto(origin);
      await page.getByRole('link',{name:'Recruitment · Choose a player'}).press('Enter');
    }finally{wages.close();}
    await page.getByText(/more than the original squad/).waitFor();
    const choose=page.getByRole('button',{name:'Choose for draw',exact:true});
    // Reject in the disposable test wallet before posting anything.
    await page.evaluate(()=>{window.solflare.signMessage=async()=>{throw Error('Wallet declined the choice.');};});
    await choose.press('Enter');
    await page.getByText('Wallet declined the choice.').waitFor();
    assert.equal(current().squad.draw.hold,0);
    await page.reload();
    await click(page,'Choose for draw');await click(rival.page,'Choose for draw');
    assert.equal(current().squad.draw.choice,'option-3');
    await click(page,'Keep original squad');
    assert.equal(current().squad.draw.hold,0);
    // Lose a successful POST reply and recover from a fresh authenticated GET.
    let writes=0;
    await page.route('**/api/office',async route=>{
      if(route.request().method()!=='POST')return route.continue();
      writes++;
      const order=route.request().postDataJSON().order;
      assert.equal(order.action,'squadChoice');
      assert.equal(Number(order.params.total),Number(order.params.fee)+Number(order.params.wages));
      assert.equal((await route.fetch()).status(),200);
      await route.abort('failed');
    });
    await choose.press('Enter');
    const retry=page.getByRole('button',{name:'Reload club status'});
    await retry.waitFor();
    await page.getByText(/A signed change may already be saved/).waitFor();
    assert.equal(await choose.count(),0);
    await retry.press('Enter');
    await page.getByText('This is your saved choice.').waitFor();
    assert.equal(writes,1);
    await page.unroute('**/api/office');
    // Use the actual committed deadline, independent of wall-clock adjustments.
    assert.equal(round.closes-round.opens,2*86400000);
    let at=round.closes-1;
    const later=openStore(file,()=>at);
    try{
      const publish=()=>later.office.starters.admin({action:'publish',id:'intake',secret:'synthetic'});
      assert.throws(publish,/Draw closed, early or wrong reveal/);
      at=round.closes;
      publish();
    }finally{later.close();}
    await page.reload();await rival.page.reload();
    const results=await Promise.all([page,rival.page].map(p=>p.getByText(/Draw published/).textContent()));
    assert.ok(results.some(s=>s.includes('won')) && results.some(s=>s.includes('original retained')));
    const rivalTeam=()=>store.office.starters.view(peer.club);
    const adminTeam=cmd=>store.office.starters.admin(cmd);
    const titles=Object.fromEntries(rivalTeam().offer.map(p=>[p.id,String(Keypair.generate().publicKey)]));
    adminTeam({action:'catalogue',titles});
    await rival.page.reload();
    await click(rival.page,'Approve purchase of 18');
    await rival.page.reload();
    await rival.page.getByText('Player titles 0 / 18 · Wage escrows 0 / 18').waitFor();
    assert.equal(await rival.page.getByRole('button',{name:'Approve purchase of 18'}).count(),0);
    const receipts=new DatabaseSync(file);
    try{
      const post=fundedReceipts(receipts,peer.club);
      const {offer}=rivalTeam();
      for(const p of offer)post(p,false);
      for(const p of offer.slice(1))post(p,true);
      assert.throws(()=>adminTeam({action:'confirm',club:peer.club}));
      await rival.page.reload();
      await rival.page.getByText('Player titles 18 / 18 · Wage escrows 17 / 18').waitFor();
      await rival.page.goto(origin);
      await rival.page.getByRole('link',{name:'Recruitment · Approval received'}).click();
      await rival.page.getByText('Check each payment').press('Enter');
      await rival.page.getByText('Title confirmed · Wage escrow pending',{exact:true}).waitFor();
      assert.equal(rivalTeam().draw.bought,false);
      post(offer[0],true);
      adminTeam({action:'confirm',club:peer.club});
      assert.throws(()=>adminTeam({action:'confirm',club:peer.club}));
      await rival.page.goto(origin);
      await rival.page.getByRole('link',{name:'Recruitment · Squad registered'}).click();
      await rival.page.getByText('Squad registered',{exact:true}).waitFor();
      assert.deepEqual(rivalTeam().players.map(p=>p.id),offer.map(p=>p.id));
      const back=page.url();
      await negotiate({origin,seller:rival.page,buyer:page,db:receipts,club:c.id,player:offer[0]});
      assert.deepEqual(rivalTeam().players.map(p=>p.id),offer.map(p=>p.id));
      await page.goto(back);
      assert.ok(await rival.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }finally{receipts.close();}
    await page.getByText('Staff and recovery').click();
    await page.getByLabel('New guardian public address').fill(guardian.wallet);
    await click(page,'Invite guardian');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.getByRole('button',{name:'Play club friendly'}).click();
    await page.locator('.team-name').filter({hasText:'Hazel Athletic'}).waitFor();
    await page.getByText(/Eastport field a slightly weaker practice team/).waitFor();
    const mobile=page.viewportSize();
    await page.setViewportSize({...mobile,width:1440});
    const shirtRatio=await textContrast(page.locator('.selected-player > .shirt'));
    assert.ok(shirtRatio>=4.5,'Selected shirt number has contrast '+shirtRatio);
    await page.setViewportSize(mobile);
    await page.locator('[data-player="'+selected.id+'"]').first().waitFor();
    assert.equal(await page.locator('[data-player^="northbank-"]').count(),0);
    const fixture=new URL(page.url()).searchParams.get('fixture');
    await guardian.page.goto(url);
    await click(guardian.page,'Accept guardian role');
    await guardian.page.getByLabel('Replacement public address').fill(next.wallet);
    await click(guardian.page,'Start recovery');
    await page.goto(url);
    await click(page,'Challenge and remove guardian');
    await page.getByText('Transfer ownership',{exact:true}).click();
    await page.getByLabel('New owner public address').fill(next.wallet);
    await click(page,'Propose handover');
    await next.page.goto(url);
    await click(next.page,'Accept ownership');
    for(const w of [owner,guardian,next])assert.equal((await w.request(origin+'/api/office')).status,401);
    const record=store.office.view(next.wallet).clubs[0];
    assert.equal(record.founder.reason,'The new controller needs verification.');
    assert.equal(record.role,'owner');assert.equal(record.matches[0].id,fixture);

    // Keep simulation after all random name generation and browser actions.
    const world=clubWorld(),api=world.club(a,c.handle,c.id,false);
    function matchIdentity(expected){
      const chain=api.read();
      assert.equal(chain.id,expected.id);
      assert.equal(new PublicKey(chain.metadata).toBuffer().toString('hex'),expected.metadata);
    }
    world.send(api.instruction('register',null,a.publicKey,c),[a]);
    matchIdentity(c);
    world.send(api.ix('rename',a,renamed),[a]);
    matchIdentity(renamed);
    world.send(api.ix('guardian',a,{wallet:g.publicKey}),[a]);
    world.send(api.ix('recover',g,{wallet:b.publicKey}),[g]);
    assert.equal(api.read().next,next.wallet);
    world.send(api.ix('challenge',a),[a]);
    assert.equal(api.read().guardian,null);
    world.send(api.ix('handover',a,{wallet:b.publicKey}),[a,b]);
    matchIdentity(record);
    assert.equal(api.read().owner,next.wallet);
  }finally{
    await browser?.close();store?.close();server.kill();await stopped;
    rmSync(dir,{recursive:true,force:true});
  }
});

import {day,lock} from '../src/league.js';

test('S09 office publishes the draw, signed neutral sheet, league deadlines, table and final references',async()=>{
  const {leagueWorld}=await import('./league-world.mjs');
  const dir=mkdtempSync(join(tmpdir(),'league-browser-')),file=join(dir,'game.sqlite');
  const starts=Date.now()+60000;
  let now=starts,browser;
  const store=openStore(file,()=>now),{db,key,clubs,pay}=leagueWorld(file,starts);
  const {league,starters}=store.office;
  const op=(action,extra={})=>league.admin({action,round:'open',...extra});
  const server=spawn(process.execPath,[fileURLToPath(new URL('../server.js',import.meta.url))],{
    env:{...process.env,HOST:'127.0.0.1',PORT:'0',FIXTURE_DB:file},stdio:['ignore','pipe','inherit']});
  const stopped=once(server,'close');
  try{
    const [line]=await once(server.stdout,'data'),origin=String(line).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    const login=await walletLogin(origin,key);
    browser=await chromium.launch(process.env.BALLERZ_TEST_BROWSER?{channel:process.env.BALLERZ_TEST_BROWSER}:{});
    const page=await login.page(browser,{viewport:{width:390,height:850}});
    page.setDefaultTimeout(9000);
    await page.exposeFunction('testSign',bytes=>[...ed25519.sign(Buffer.from(bytes),key.secretKey.slice(0,32))]);
    await page.addInitScript(address=>{
      window.solflare={connect:async()=>({publicKey:address}),publicKey:address,
        signMessage:async bytes=>Uint8Array.from(await window.testSign([...bytes]))};
    },login.wallet);
    op('start',{year:1});
    await page.goto(origin+'/club.html');
    const viewer=await walletLogin(origin);
    const visitor=await viewer.page(browser,{viewport:{width:1200,height:850}});
    await visitor.goto(origin+'/club.html');
    await visitor.getByLabel('Follow a club').selectOption(clubs[1]);
    await visitor.getByText(/Qualifying group /).waitFor();
    assert.equal(await visitor.getByLabel('Qualifier tactics').count(),0);
    await visitor.close();
    await page.getByText(/Qualifying group /).waitFor();
    assert.equal(await page.getByRole('combobox',{name:'Formation',exact:true}).count(),0);
    await page.getByLabel('Qualifier tactics').selectOption('counter');
    await page.getByRole('button',{name:'Submit competitive sheet'}).click();
    await page.getByText(/Sheet received/).waitFor();
    assert.equal(starters.view(clubs[0]).sheet.receipt.tactic,'counter');
    await page.getByText('All groups and rules').click();
    assert.equal(await page.locator('.season summary').filter({hasText:/Group \d+ · Pair/}).count(),20);
    const kick=n=>{now=starts+n*day+lock;league.due();};
    for(const n of [1,2,3])kick(n);
    op('recruit',{commit:digest('reveal','trial')});
    now=starts+6*day;op('publish',{secret:'trial'});
    await page.reload();
    await page.getByText(/16 needed for completion/).waitFor();
    await page.getByText('My fixtures',{exact:true}).click();
    await page.getByText(/Reserve deadlines/).waitFor();
    assert.equal(await page.locator('.season tbody tr.own').count(),3);
    await page.getByRole('combobox',{name:'Formation',exact:true}).selectOption('3-5-2');
    await page.getByRole('combobox',{name:'Playing style',exact:true}).selectOption('wing');
    await page.getByRole('button',{name:'Submit competitive sheet'}).click();
    await page.getByText(/Sheet received/).waitFor();
    assert.equal(starters.view(clubs[0]).sheet.receipt.formation,'3-5-2');
    for(let n=8;n<=42;n+=2)kick(n);
    assert.ok(starters.view(clubs[0]).history.some(h=>h.plan?.formation==='3-5-2' && h.plan.tactic==='wing'));
    now=starts+52*day;pay(league);
    const closed=op('close');
    assert.equal(closed.paid,8000);
    await page.goto(origin);
    const calendar=page.locator('#calendar');
    await calendar.getByRole('button',{name:'Results (21)'}).waitFor();
    await calendar.getByText('3-5-2 · Wing play',{exact:true}).waitFor();
    assert.equal(await calendar.locator('article').count(),21);
    const rows=calendar.getByRole('region',{name:'Club fixtures'});
    await calendar.getByRole('button',{name:/Friendlies/}).focus();
    await page.keyboard.press('Tab');
    assert.ok(await rows.evaluate(el=>el===document.activeElement));
    await page.keyboard.press('End');
    await page.waitForFunction(()=>document.querySelector('.calendar-rows').scrollTop>0);
    const finances=page.locator('#finance');
    await finances.getByText('8,000 test BB',{exact:true}).waitFor();
    await finances.getByText('Awaiting a verified test vault.').waitFor();
    await finances.getByText('Finalized payments (1)').press('Enter');
    const search=finances.getByRole('searchbox',{name:'Find payment'});
    await search.fill('unrelated');
    await finances.getByText('No matching payments.').waitFor();
    await search.fill(closed.receipts[0].reference);
    await page.keyboard.press('Tab');
    assert.ok(await finances.getByRole('region',{name:'Payment history'}).evaluate(el=>el===document.activeElement));
    await finances.getByText('Reference · '+closed.receipts[0].reference).waitFor();
    await search.fill('');
    await finances.getByRole('combobox',{name:'Payment type'}).selectOption('withdrawals');
    await finances.getByText('No finalized payments in this category.').waitFor();
    await finances.getByRole('combobox',{name:'Payment type'}).selectOption('income');
    await finances.getByText('Finalized transaction · '+closed.receipts[0].signature).waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.goto(origin+'/club.html');
    await page.reload();
    await page.getByText('Final standings',{exact:true}).waitFor();
    await page.getByText('League payments',{exact:true}).click();
    await page.getByText('Reference '+closed.receipts[0].reference,{exact:true}).waitFor();
    await page.getByText('Next season · full',{exact:true}).click();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }finally{
    await browser?.close();server.kill();await stopped;store.close();db.close();rmSync(dir,{recursive:true,force:true});
  }
});

test('two managers take a saved role plan into the correct squad, team sheet and live friendly',async t=>{
  const {origin,manager,store}=await clubPlaytest(t);
  const a=await manager('Fenwick Stars'),b=await manager('Moor Road',1280);
  const {page}=a,other=b.page;
  const link=(p,name)=>p.getByRole('link',{name,exact:true});
  const button=(p,name)=>p.getByRole('button',{name,exact:true});
  await page.goto(origin);
  await link(page,'First team').click();
  const sub=a.current().squad.players.at(-1);
  await page.locator('#rows').getByRole('button',{name:sub.name,exact:true}).click();
  await link(page,'Plan role').click();
  await page.getByRole('group',{name:'Club starting eleven'}).waitFor();
  const lockedLink=page.url();
  assert.equal(await page.locator('#player').inputValue(),sub.id);
  assert.equal(await page.locator('#age').inputValue(),String(sub.age));
  assert.equal(await page.locator('#age').isDisabled(),true);
  assert.equal(await page.locator('#shirts button').count(),11);
  assert.equal(await page.getByText(/Northbank/).count(),0);
  await other.goto(lockedLink);
  await other.getByText(/This club or player is unavailable/).waitFor();
  assert.equal(await other.locator('#player option').count(),0);
  await page.getByLabel('Formation',{exact:true}).selectOption('4-3-3');
  await page.getByLabel('Playing style',{exact:true}).selectOption('press');
  await page.locator('#swap').selectOption('9');
  await page.getByLabel('Promise starts at fixture').fill('3');
  await button(page,'Add to draft').click();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await button(page,'Save club plan').click();
  await page.locator('#saved').filter({hasText:/^Saved/}).waitFor();
  assert.equal(a.signed[0].action,'squadPlan');
  assert.equal(a.current().squad.rolePlan.xi[9],sub.id);
  assert.equal(await page.locator('#formation').inputValue(),'4-3-3');
  assert.match(await page.locator('#promises').textContent(),/Fixtures 3–8/);
  assert.equal(await page.getByLabel('Promise starts at fixture').inputValue(),'3');
  let writes=0;
  await page.route('**/api/office',async route=>{
    writes++;
    assert.equal((await route.fetch()).status(),200);
    await route.abort('failed');
  },{times:1});
  await page.getByLabel('Promise starts at fixture').fill('12');
  await button(page,'Add to draft').click();
  await button(page,'Save club plan').click();
  await button(page,'Reload club status').waitFor();
  assert.equal(await button(page,'Save club plan').count(),0);
  await button(page,'Reload club status').click();
  await page.locator('#promises').getByText(/Fixtures 12–17/).waitFor();
  assert.equal(writes,1);
  await link(page,'Team sheet').click();
  await page.getByText(/From your saved role plan/).waitFor();
  assert.equal(await page.getByRole('combobox',{name:'Formation'}).inputValue(),'4-3-3');
  assert.equal(await page.getByRole('combobox',{name:'Playing style'}).inputValue(),'press');
  assert.ok(!a.current().squad.sheet.receipt);
  await page.goto(origin);
  await link(page,'Matches').click();
  await page.getByRole('combobox',{name:'Opponent'}).selectOption(b.id);
  await button(page,'Send invitation').click();
  await button(page,'Cancel invitation').waitFor();
  assert.equal(a.current().matches.length,0);
  await other.goto(origin);
  await link(other,'Friendly invitation · Fenwick Stars').click();
  await button(other,'Accept friendly').click();
  await link(other,'Resume last friendly').waitFor();
  assert.equal(a.current().matches[0].id,b.current().matches[0].id);
  await page.reload();
  await link(page,'Resume last friendly').waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await link(page,'Resume last friendly').click();
  await link(other,'Resume last friendly').click();
  for(const p of [page,other]){
    await p.getByText('Fenwick Stars',{exact:true}).first().waitFor();
    await p.getByText(/Both teams use the same match scale/).waitFor();
    await p.getByText(/Wide midfielders support earlier/).waitFor();
    const toggle=p.getByRole('button',{name:'Preview movement'});
    const pending=p.waitForResponse(r=>r.url().endsWith('/'+a.current().matches[0].id+'/preview'));
    await toggle.click();
    const response=await pending;
    assert.equal(response.status(),200);
    const preview=await response.json();
    assert.equal(preview.players.length,11);
    assert.equal(preview.ball.x,52.5);
    await p.locator('#shape-preview .preview-ball').waitFor();
    const markers=await p.locator('#shape-preview [data-pitch-player]').evaluateAll(nodes=>
      nodes.map(el=>({id:el.dataset.pitchPlayer,bottom:parseFloat(el.style.bottom)})));
    assert.equal(markers.length,11);
    const key=p.getByRole('group',{name:'Players in movement preview'});
    const players=key.getByRole('button');
    assert.equal(await players.count(),11);
    assert.equal(await p.locator('#shape-preview .surname:visible').count(),0);
    const entry=players.nth(5);
    const chosen=await entry.getAttribute('data-preview-choice');
    assert.ok(markers.some(m=>m.id===chosen));
    await entry.click();
    assert.equal(await p.locator('#role-player').inputValue(),chosen);
    assert.equal(await entry.getAttribute('aria-pressed'),'true');
    assert.ok(await entry.evaluate(el=>el===document.activeElement));
    assert.equal(await p.locator('#shape-preview [aria-pressed=true]').getAttribute('data-pitch-player'),chosen);
    for(const point of preview.players){
      const marker=markers.find(m=>m.id===point.id);
      assert.ok(Math.abs(marker.bottom-(7+point.x/105*86))<0.001);
    }
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await toggle.click();
    assert.equal(await p.getByText(/Eastport starts/).count(),0);
    await p.getByText('Moor Road',{exact:true}).first().waitFor();
    assert.equal(await p.locator('[data-player^="northbank-"]').count(),0);
  }
  assert.equal(await page.locator('#sheet-formation').inputValue(),'4-3-3');
  assert.ok(await page.locator('[data-player="'+sub.id+'"]').count()>0);
  assert.match(await link(other,'Squad').getAttribute('href'),new RegExp(b.id));
  assert.match(await link(other,'Transfer market').getAttribute('href'),new RegExp(b.id));
  assert.equal(await page.getByText('Awaiting away manager').count(),0);
  const selected=await page.locator('#selection-profile').getAttribute('data-player');
  await page.locator('#selection-profile').click();
  const profile=page.getByRole('navigation',{name:'Manage this player'});
  await profile.waitFor();
  assert.equal(await profile.getByText('Transfer status').getAttribute('href'),'/market.html#club='+a.id+'&player='+selected);
  await page.getByRole('button',{name:'Close',exact:true}).click();
  await page.getByRole('button',{name:/Lock team sheet/}).click();
  await other.getByRole('button',{name:/Lock team sheet/}).click();
  await page.locator('#commentary-stamp').waitFor({state:'attached'});
  await link(other,'Club matches').click();
  await other.locator('#club').filter({hasText:'Moor Road'}).waitFor();
  const fixture=a.current().matches[0].id;
  // Run the real engine on the isolated test database, advancing its clock.
  for(let attempt=0;attempt<5;attempt++){
    const row=store.read(fixture),state=JSON.parse(row.state),now=Date.now();
    for(let i=0;i<100 && state.live;i++)advanceLiveFixture(state,now+i*60000,{fastForward:true});
    assert.ok(state.result);
    if(store.update(fixture,row.version,state))break;
  }
  assert.equal(a.current().form.length,1);
  await page.reload();
  await link(page,'Club player ratings').click();
  await other.reload();
  await other.getByRole('button',{name:/Friendlies \(/}).click();
  await link(other,'Player ratings').click();
  for(const [p,manager] of [[page,a],[other,b]]){
    const report=p.getByRole('region',{name:'Match report'});
    await report.getByText(/Friendlies pay no BB/).waitFor();
    assert.equal(await report.locator('h2 span').first().textContent(),manager.current().name);
    assert.ok(p.url().endsWith('#club='+manager.id+'&kind=friendly&fixture='+fixture));
    assert.equal(manager.current().wallet.unrestricted,0);
  }
});

test('club market compares the selected player, persists a private shortlist and recovers a lost signature response',async t=>{
  const {origin,manager}=await clubPlaytest(t);
  const a=await manager('Maple Albion'),b=await manager('Valley Stars',1280);
  const {page}=a;
  const button=name=>page.getByRole('button',{name,exact:true});
  const link=name=>page.getByRole('link',{name,exact:true});
  const endpoint=origin+'/api/office/market?club='+a.id;
  assert.equal((await fetch(endpoint)).status,401);
  assert.equal((await b.request(endpoint)).status,403);
  assert.equal((await a.request(endpoint+'&club='+b.id)).status,403);
  const state=await a.request(endpoint);
  assert.match(state.headers.get('cache-control'),/no-store/);
  assert.equal((await state.json()).eligible.length,0);
  await page.goto(origin);
  const trial=page.getByRole('link',{name:'Transfer listings'});
  assert.equal(await trial.getAttribute('href'),'/listings.html');
  await trial.click();
  await page.getByRole('heading',{name:'Transfer listings',exact:true}).waitFor();
  assert.equal(await page.getByRole('link',{name:'Review loan and suspension terms'}).getAttribute('href'),'/buyer-review.html');
  await page.getByRole('link',{name:'Manager home'}).click();
  await link('Transfer market').click();
  await page.getByText('Maple Albion · owner').waitFor();
  await page.getByText(/cannot be sold or loaned/).waitFor();
  assert.equal(await button('Review listing').count(),0);
  const sub=a.current().squad.players.at(-1);
  await page.getByLabel('Player or club').fill(sub.name);
  await page.locator('#results button').first().click();
  await link('Player profile').click();
  await link('Transfer status').click();
  await page.locator('#detail h2').filter({hasText:sub.name}).waitFor();
  await button('Compare recruitment options').click();
  assert.equal(await page.getByRole('combobox',{name:'Position',exact:true}).inputValue(),sub.position);
  const prospect=a.current().squad.pool.find(p=>p.position===sub.position);
  await page.locator('#detail h2').filter({hasText:prospect.name}).waitFor();
  assert.equal(await page.getByLabel('Compare with your FW').inputValue(),sub.id);
  await page.getByLabel('Compare with your FW').selectOption(sub.id);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.route('**/api/office',async route=>{
    if(route.request().method()!=='POST')return route.continue();
    const result=await route.fetch();
    assert.equal(result.status(),200);
    await route.abort();
  });
  await button('Add to shortlist').click();
  await page.getByText(/response was lost/).waitFor();
  assert.equal(a.signed.length,1);
  await button('Refresh').click();
  await button('Shortlist (1)').click();
  await page.locator('#detail h2').filter({hasText:prospect.name}).waitFor();
  assert.equal(a.signed.length,1);
  assert.deepEqual((await (await b.request(origin+'/api/office/market?club='+b.id)).json()).tracked,[]);
  await page.unroute('**/api/office');
  await link('Compare in recruitment').click();
  await page.locator('.recruit-pair').getByText('FW · '+prospect.name,{exact:true}).waitFor();
  await page.goto(origin+'/club.html#recruit-'+a.id+'&option=missing');
  await page.getByText(/target is no longer/).waitFor();
  assert.equal(await page.locator('.recruit-pair').count(),0);
  await page.goto(origin+'/market.html#club='+a.id);
  await button('Shortlist (1)').click();
  await button('Remove from shortlist').click();
  await button('Shortlist (0)').waitFor();
  assert.deepEqual(a.signed.map(o=>o.action),['marketFollow','marketForget']);
  await page.goto(origin+'/market.html#club='+b.id+'&player='+sub.id);
  await page.getByText(/club or player is unavailable/).waitFor();
  assert.equal(await page.locator('#results button').count(),0);
});

async function negotiate({origin,seller,buyer,db,club,player}){
  const click=(p,name)=>p.getByRole('button',{name,exact:true}).click();
  const open=async p=>{
    await p.goto(origin);
    await p.getByRole('link',{name:'Transfer market',exact:true}).click();
    await p.locator('#content').waitFor();
  };
  await open(seller);
  await seller.locator('#detail h2').filter({hasText:player.name}).waitFor();
  await seller.getByLabel('Asking price in test BB').fill('150000');
  await click(seller,'Review listing');
  await seller.getByText(player.mint,{exact:true}).waitFor();
  await seller.getByText(/owes no grant shortfall/).waitFor();
  await click(seller,'Sign listing');
  await seller.getByText('Listing published.').waitFor();
  await open(buyer);
  await buyer.locator('#detail h2').filter({hasText:player.name}).waitFor();
  await buyer.getByText('Buyer total').waitFor();
  const writes=[];
  const record=req=>{if(req.method()!=='GET')writes.push(req.method());};
  buyer.on('request',record);
  await buyer.getByText('Compare cover costs').click();
  await buyer.getByLabel('Your wage share').selectOption('0');
  await buyer.getByText(/rounded up · 0 BB/).waitFor();
  await buyer.getByLabel('Example loan length').selectOption('13');
  await buyer.getByLabel('Your wage share').selectOption('75');
  await buyer.getByText(/Permanent · Price and annual reserve/).waitFor();
  buyer.off('request',record);
  assert.deepEqual(writes,[]);
  const debt=db.prepare("UPDATE wage_closings SET arrears=? WHERE club=?");
  debt.run('1',club);
  await click(buyer,'Sign purchase interest');
  await buyer.getByText(/Check independent control/).waitFor();
  debt.run('0',club);
  await click(buyer,'Refresh');
  await click(buyer,'Sign purchase interest');
  await buyer.getByText('Interest sent.',{exact:true}).waitFor();
  await seller.goto(origin);
  await seller.getByRole('link',{name:'Purchase interest · '+player.name}).click();
  await seller.getByText('Hazel Athletic · @hazel-athletic').waitFor();
  await click(seller,'Choose buyer');
  await seller.getByText('Buyer chosen · Settlement pending').waitFor();
  await buyer.goto(origin);
  await buyer.getByRole('link',{name:'Your club was selected · '+player.name}).click();
  await buyer.getByText('Buyer chosen · Settlement pending').waitFor();
  const stale=buyer.url();
  assert.ok(stale.includes('listing='));
  assert.ok(await buyer.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await click(buyer,'Withdraw interest');
  await buyer.getByText('Interest withdrawn.').waitFor();
  await click(seller,'Refresh');
  await click(seller,'Cancel listing');
  await seller.getByText('Listing cancelled.').waitFor();
  await buyer.goto(origin);
  await buyer.goto(stale);
  await buyer.getByText(/listing is no longer available/).waitFor();
  assert.equal(await buyer.getByRole('button',{name:'Sign purchase interest'}).count(),0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM market_approvals').get().n,5);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM market_offers').get().n,0);
}

import {transferOffice,sign as signTransfer} from '../test-support/transfer-office.mjs';
import {a as sellingOwner,b as buyingOwner} from '../test-support/club-office.mjs';

test('two owners review and sign in the transfer market, recover a lost reply and open the registered player',{timeout:75000},async t=>{
  const cleanup=[];
  const fixture=transferOffice({after:fn=>cleanup.unshift(fn)},{live:true});
  const {prepare,ctx,listing,relay,finalize,player,seller,buyer,review}=fixture;
  const {origin,browser}=await clubPlaytest(t,ctx.file);
  t.after(()=>{for(const fn of cleanup)fn();});
  async function open(key,side,width){
    const login=await walletLogin(origin,key);
    const page=await login.page(browser,{viewport:{width,height:900}});
    page.setDefaultTimeout(8500);
    page.on('pageerror',err=>assert.fail(err.message));
    const signed=[];
    await page.exposeFunction('signLocal',wire=>{
      assert.equal(review(key).wire,wire);
      signed.push(wire);return signTransfer(key,wire);
    });
    await page.addInitScript(address=>{
      window.solflare={publicKey:address,connect:async()=>({publicKey:address}),
        async signTransaction(tx){
          if(window.decline)throw Error('Declined');
          const wire=btoa(String.fromCharCode(...tx.serialize({requireAllSignatures:false})));
          const approved=await window.signLocal(wire);
          return solanaWeb3.Transaction.from(Uint8Array.from(atob(approved),c=>c.charCodeAt(0)));
        }};
    },login.wallet);
    const url=origin+'/market.html#club='+side.id+(key===sellingOwner?'&player='+player.id:'&listing='+listing);
    const button=name=>page.getByRole('button',{name,exact:true});
    return {page,signed,url,button,open:async()=>{await page.goto('about:blank');await page.goto(url);}};
  }
  const left=await open(sellingOwner,seller,375),right=await open(buyingOwner,buyer,1200);
  await left.open();
  await left.page.getByText(/Waiting for a fresh quote/).waitFor();
  assert.equal(await left.button('Review transfer').count(),0);
  ctx.advance(Date.now()-ctx.view(sellingOwner).now);
  await prepare();
  await left.open();
  await left.page.route('**/api/office/settlement',async route=>{
    const response=await route.fetch();
    const quote=await response.json();
    await route.fulfill({response,json:{...quote,maximum:1}});
  },{times:1});
  await left.button('Review transfer').click();
  await left.page.getByText(/The quote changed/).waitFor();
  assert.equal(await left.button('Sign sale').count(),0);
  for(const side of [left,right]){
    await side.open();
    await side.page.locator('#wallet-session').getByText('Local test').waitFor();
    const jump=side.page.getByRole('button',{name:'Review · '+player.name});
    await jump.click();
    assert.ok(await jump.evaluate(b=>getComputedStyle(b).color!==getComputedStyle(b).backgroundColor));
    await side.button('Review transfer').click();
    await side.page.getByText(/Treasury write-off/).waitFor();
    await side.page.getByText('Accounts and transaction reference').click();
    assert.ok(await side.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await left.page.evaluate(()=>{window.decline=true;});
  await left.button('Sign sale').click();
  await left.page.getByText(/No approval submitted/).waitFor();
  assert.equal(left.signed.length,0);
  await left.open();await left.button('Review transfer').click();
  await left.page.route('**/api/office/settlement',async route=>{
    if(route.request().postDataJSON().action==='sign'){
      await route.fetch();return route.abort();
    }
    await route.continue();
  });
  await left.button('Sign sale').click();
  await left.page.getByText(/Response unavailable/).waitFor();
  await left.open();
  await left.page.getByText(/Waiting for the other owner/).waitFor();
  assert.equal(await left.button('Sign sale').count(),0);
  await right.button('Sign purchase').click();
  await right.page.getByText(/Waiting for the sponsor/).waitFor();
  assert.equal(left.signed.length,1);assert.deepEqual(left.signed,right.signed);
  const pending=await relay();
  await right.open();await right.page.getByText(/Waiting for finality/).waitFor();
  await right.page.getByText(pending.signature,{exact:true}).waitFor();
  finalize(Math.floor(ctx.view(sellingOwner).now/1000));
  assert.equal((await relay()).state,'registered');
  await right.open();
  await right.page.locator('#transfer-log summary').filter({hasText:'Registered'}).click();
  await right.page.getByRole('link',{name:'Open player'}).click();
  assert.ok(right.page.url().includes(buyer.id) && right.page.url().includes(player.id));
  await left.page.goto(origin+'/market.html#club='+seller.id);
  await left.page.getByText('My squad (17)').waitFor();
  assert.ok(await left.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
});

test('pending manager can keep a review or replace it and resume the same club after a lost reply',{timeout:65000},async t=>{
  const {origin,store,manager}=await clubPlaytest(t);
  const owner=await manager(null,360);
  const {page,signed,wallet,current}=owner;
  const action=name=>page.getByRole('button',{name,exact:true});
  const link=name=>page.getByRole('link',{name,exact:true});
  const fit=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  const saved=()=>store.office.view(wallet);
  owner.change('reserve',{name:'Arsenal FC'});
  const original=saved().hold;
  await page.goto(origin);
  await link('View reservation').click();
  await action('Review name change').waitFor();
  await fit();
  assert.equal(await action('Register club').count(),0);
  await action('Review name change').click();
  await action('Keep my review').click();
  assert.deepEqual(saved().hold,original);
  assert.equal(signed.length,0);
  await action('Another suggestion').click();
  await action('Review name change').click();
  await action('Sign and replace reservation').waitFor();
  await fit();
  await page.evaluate(other=>{window.solflare.publicKey=other;window.solflare.connect=async()=>({publicKey:other});},
    String(Keypair.generate().publicKey));
  await action('Sign and replace reservation').click();
  await page.getByText('Use your signed-in wallet or sign out first.').waitFor();
  assert.equal(signed.length,0);
  assert.deepEqual(saved().hold,original);
  await page.reload();
  await action('Review name change').click();
  const dropReply=()=>page.route('**/api/office',async route=>{
    assert.equal(route.request().method(),'POST');
    const response=await route.fetch();
    assert.equal(response.status(),200);
    await route.abort('connectionclosed');
  },{times:1});
  await dropReply();
  await action('Sign and replace reservation').click();
  await action('Reload club status').click();
  await action('Register club').waitFor();
  assert.equal(saved().hold.name,signed[0].params.name);
  assert.equal(saved().hold.ticket,null);
  assert.equal(current(),undefined);
  assert.equal(store.office.queue().length,0);
  await dropReply();
  await action('Register club').click();
  await action('Reload club status').click();
  await action('Use free squad').waitFor();
  await page.getByText(/is registered$/).first().waitFor();
  const club=current();
  assert.equal(club.name,signed[0].params.name);
  assert.equal(club.squad.active,false);
  assert.equal(await action('Register club').count(),0);
  assert.equal(await link('Open squad and player profiles').count(),0);
  await action('Use free squad').click();
  await link('Open my first team').click();
  assert.ok(page.url().includes(club.id));
  await page.getByRole('link',{name:'Manager home'}).first().click();
  await page.getByRole('heading',{name:club.name}).waitFor();
  for(const name of ['Squad','Role planner','Transfer market','Matches'])
    assert.ok((await link(name).getAttribute('href')).includes(club.id));
  await page.reload();
  await link('First team').waitFor();
  assert.equal(current().id,club.id);
  assert.equal(saved().clubs.filter(c=>c.role==='owner').length,1);
  assert.deepEqual(signed.map(o=>o.action),['replaceReservation','foundClub','squadFree']);
  assert.deepEqual(current().identity,signed[1].params.identity);
  await fit();
});

test('shared navigation keeps the selected appointment through every team tool and drops it on revocation',async t=>{
  const {origin,manager}=await clubPlaytest(t);
  const a=await manager('Birch Farm',375),other=await manager('Moor Lane',1250);
  other.change('appoint',{role:'manager',wallet:a.wallet},other.id);
  a.change('join',{role:'manager'},other.id);
  const {page}=a;
  await page.goto(origin);
  await page.getByRole('combobox',{name:'Current club'}).selectOption(other.id);
  const nav=page.getByRole('navigation',{name:'Moor Lane team management'});
  const follow=async name=>{
    await nav.getByRole('link',{name,exact:true}).click();
    const active=nav.locator('[aria-current="page"]');
    await active.filter({hasText:name}).waitFor();
    assert.equal(await active.textContent(),name);
    await page.locator('#wallet-session').getByText('Local test').waitFor();
    assert.ok(await textContrast(active)>=4.5);
    assert.ok(page.url().includes('club='+other.id));
    for(const item of await nav.getByRole('link').all())
      assert.ok((await item.getAttribute('href')).includes('club='+other.id));
    assert.equal(await page.locator('.club-nav a[href^="/club.html"]').getAttribute('href'),'/club.html#club-'+other.id);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  };
  await nav.waitFor();
  await page.locator('#wallet-session').getByText('Local test').waitFor();
  assert.equal(await page.locator('.club-nav a[href^="/club.html"]').getAttribute('href'),'/club.html#club-'+other.id);
  await follow('First team');
  await follow('Role planner');
  await follow('Transfer market');
  await page.getByText('You can edit the shortlist. Only the owner can approve terms.').waitFor();
  await follow('Matches');
  await page.setViewportSize({width:1250,height:840});
  await page.getByRole('link',{name:'Manager home'}).click();
  await nav.waitFor();
  await follow('Transfer market');
  assert.equal(a.signed.length,0);
  other.change('appoint',{role:'manager',wallet:''},other.id);
  await page.reload();
  await page.getByRole('button',{name:'Connect Solflare'}).waitFor();
  assert.equal(await nav.count(),0);
  assert.equal((await a.request(origin+'/api/office/market?club='+other.id)).status,401);
});

test('a manager opens their played team from the calendar, planner, profile and market',async t=>{
  const {origin,manager,file}=await clubPlaytest(t);
  const first=await manager('Fenland Rovers',375),other=await manager('Slate Row',1280);
  const {page,id,current}=first;
  const {squad}=current(),fixture=squad.sheet.fixture;
  first.change('squadSheet',{version:squad.version,fixture,xi:squad.sheet.xi.map(p=>p.id).join(',')},id);
  const later=openStore(file,()=>squad.sheet.deadline+1000);
  try{later.office.starters.admin({action:'play',id:fixture});}finally{later.close();}
  const link=name=>page.getByRole('link',{name,exact:true});
  const calendar=page.locator('#calendar');
  const report=page.getByRole('region',{name:'Match report'});
  const api=origin+'/api/office/report?club='+id+'&kind=cup&fixture='+fixture;
  assert.equal((await fetch(api)).status,401);
  assert.equal((await other.request(api)).status,403);
  const res=await first.request(api);
  assert.equal(res.status,200);
  assert.match(res.headers.get('cache-control'),/no-store/);
  const {report:record}=await res.json();
  await page.goto(origin+'/matches.html#club='+id);
  const recent=page.getByRole('region',{name:'Recent results'}).getByRole('link');
  await recent.waitFor();
  assert.equal(await recent.getAttribute('href'),'/matches.html#club='+id+'&kind=cup&fixture='+fixture);
  assert.ok((await recent.textContent()).includes(record.score.join(' – ')));
  assert.equal(await link('See result').getAttribute('href'),await recent.getAttribute('href'));
  await calendar.getByRole('link',{name:'Match report'}).click();
  await report.getByRole('heading',{name:'Player ratings'}).waitFor();
  assert.equal(await calendar.isVisible(),false);
  await link('All matches').click();
  await recent.click();
  await report.getByRole('heading',{name:'Player ratings'}).waitFor();
  const line=record.players[0];
  const item=report.locator('details').first();
  await item.locator('summary').click();
  assert.equal(await item.locator('summary strong').textContent(),line.rating.toFixed(1));
  assert.equal(await item.getByRole('link',{name:'Transfer status'}).getAttribute('href'),'/market.html#club='+id+'&player='+line.id);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await item.getByRole('link',{name:'View profile'}).click();
  await page.locator('#profile').getByRole('heading',{name:line.name,exact:true}).waitFor();
  const view=page.getByRole('combobox',{name:'Squad view'});
  await view.selectOption('cup');
  const row=page.locator('#rows tr.current');
  assert.deepEqual((await row.locator('td').allTextContents()).slice(-3),['1',String(line.minutes),line.rating.toFixed(1)]);
  assert.ok(await page.locator('#rows td').getByText('—',{exact:true}).count()>0);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.getByLabel('Find a player').fill(line.name);
  assert.equal(await row.count(),1);
  await view.selectOption('');
  assert.equal(await page.getByRole('columnheader',{name:'Ability'}).count(),1);
  await page.locator('#profile .player-form summary').click();
  await page.locator('#profile .player-form a').click();
  await report.getByRole('heading',{name:'Player ratings'}).waitFor();
  await page.setViewportSize({width:1250,height:840});
  await item.locator('summary').click();
  await item.getByRole('link',{name:'Plan role'}).click();
  await page.locator('#player-form summary').waitFor();
  assert.equal(await page.locator('#player').inputValue(),line.id);
  await link('Transfer status').click();
  await page.locator('#detail .player-form summary').waitFor();
  assert.equal(await page.locator('#detail h2').textContent(),line.name);
  await page.getByRole('button',{name:'Compare recruitment options'}).click();
  await page.getByText('Your player · '+line.name,{exact:true}).waitFor();
  assert.equal(await page.getByLabel('Compare with your '+line.position).inputValue(),line.id);
  assert.equal(await page.locator('#detail .player-form a').getAttribute('href'),'/matches.html#club='+id+'&kind=cup&fixture='+fixture);
  await page.goto(origin+'/matches.html#club='+id+'&kind=cup&fixture='+fixture+'&club='+other.id);
  await page.getByText(/Choose a single club/).waitFor();
  assert.equal(await report.count(),0);
  assert.equal(first.signed.length,0);
});

test('a manager can reuse a played XI as a draft without losing roles, signing automatically or bypassing eligibility',async t=>{
  const {origin,manager,file,store}=await clubPlaytest(t);
  const first=await manager('Lake Road',375),other=await manager('Oak Grove',1250);
  const {id,page,current}=first;
  const {squad}=current(),fixture=squad.sheet.fixture;
  const original=squad.sheet.xi.map(p=>p.id);
  const swapped=[...original];
  [swapped[2],swapped[3]]=[swapped[3],swapped[2]];
  const plan={version:squad.version,formation:'4-4-2',tactic:'balanced',xi:original.join(','),
    promises:[{id:original[0],role:'rotation',start:3}]};
  first.change('squadPlan',plan,id);
  first.change('squadTactics',{fixture,version:current().squad.version,formation:'4-4-2',tactic:'press',xi:swapped.join(',')},id);
  const later=openStore(file,()=>squad.sheet.deadline+1000);
  try{later.office.starters.admin({action:'play',id:fixture});}finally{later.close();}
  const hash='#club='+id+'&kind=cup&fixture='+fixture;
  const planner=origin+'/role-planner.html';
  await page.goto(origin+'/matches.html'+hash);
  await page.getByRole('link',{name:'Review XI in role planner'}).click();
  const button=page.getByRole('button',{name:'Load starting XI'});
  await button.waitFor();
  assert.equal(await page.locator('#tactic').inputValue(),'balanced');
  assert.deepEqual(current().squad.rolePlan.xi,original);
  await button.click();
  assert.equal(await page.locator('#tactic').inputValue(),'press');
  assert.match(await page.locator('#saved').textContent(),/Unsaved/);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.equal(first.signed.length,0);
  assert.deepEqual(current().squad.rolePlan.xi,original);
  await page.getByRole('button',{name:'Save club plan'}).click();
  await page.locator('#saved').filter({hasText:/^Saved/}).waitFor();
  assert.equal(first.signed.length,1);
  assert.deepEqual(current().squad.rolePlan.xi,swapped);
  assert.deepEqual(current().squad.rolePlan.promises,plan.promises);
  assert.equal(current().squad.rolePlan.tactic,'press');
  assert.equal(current().squad.history.length,1);
  await other.page.goto(planner+hash.replace(id,other.id));
  await other.page.getByText(/This match report is unavailable/).waitFor();
  assert.equal(await other.page.locator('#reuse').isVisible(),false);
  await page.goto(planner+hash+'&xi=ignored');
  await page.getByText(/This match report is unavailable/).waitFor();
  store.office.starters.admin({action:'injury',club:id,players:[original[2]]});
  await page.goto(planner+hash);
  await page.getByText(/This XI no longer fits/).waitFor();
  assert.equal(await button.count(),0);
  assert.equal(first.signed.length,1);
});

test('both managers recover the same live club friendly at half-time after going offline and restarting the server',
  {timeout:90000},async t=>{
  const {origin,manager,store,restart}=await clubPlaytest(t,undefined,{playtest:true});
  const home=await manager('Harbour Athletic'),away=await manager('Stanton Rovers',1280);
  const button=(p,name)=>p.getByRole('button',{name,exact:true});
  const link=(p,name)=>p.getByRole('link',{name,exact:true});
  const pages=[home.page,away.page];
  const [host,guest]=pages;
  await host.goto(origin+'/matches.html#club='+home.id);
  await host.getByLabel('Opponent').selectOption(away.id);
  await button(host,'Send invitation').click();
  await button(host,'Cancel invitation').waitFor();
  await guest.goto(origin);
  await link(guest,'Friendly invitation · Harbour Athletic').click();
  await button(guest,'Accept friendly').click();
  await link(guest,'Resume last friendly').click();
  await host.reload();
  await link(host,'Resume last friendly').click();
  const id=home.current().matches[0].id;
  const expected=origin+'/?fixture='+id+'&club=1';
  for(const p of pages){
    await p.locator('#sheet-formation').waitFor();
    assert.equal(p.url(),expected);
    await p.getByRole('button',{name:/Lock team sheet/}).click();
  }
  await host.locator('#commentary-stamp').waitFor({state:'attached'});
  const move=async()=>{
    const response=host.waitForResponse(r=>r.url().includes('/'+id+'/fast-forward'));
    await host.locator('[data-action="fast-forward"]').click();
    const reply=await response;
    assert.equal(reply.status(),200);
    return reply.json();
  };
  let model;
  for(let step=0;step<8 && model?.live?.phase!=='half-time';step++)model=await move();
  assert.equal(model.live.phase,'half-time');
  const halfTime=structuredClone(model.live.score);
  // A newer, unplayed AI match must not displace this one.
  const extra=await home.request(origin+'/api/fixtures',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({clubId:home.id,opponent:'computer'})});
  assert.equal(extra.status,201);
  await host.goto(origin);
  await link(host,'Resume friendly vs Stanton Rovers').click();
  await host.getByText('Half-time',{exact:true}).first().waitFor();
  await link(guest,'Club matches').click();
  await link(guest,'Return to live match').click();
  await guest.locator('#live-clock').filter({hasText:'Half-time'}).waitFor();
  for(const p of pages){
    assert.equal(p.url(),expected);
    await p.context().setOffline(true);
    await p.getByRole('heading',{name:'Reconnecting to your match'}).waitFor();
    assert.equal(await p.locator('#app').isVisible(),false);
    assert.equal(await p.locator('#wallet-session').isVisible(),false);
  }
  await restart();
  assert.equal((await home.request(origin+'/api/office')).status,401);
  for(const p of pages){
    await p.context().setOffline(false);
    await p.getByRole('button',{name:/Connect Solflare/}).click();
    await p.locator('#live-clock').filter({hasText:'Half-time'}).waitFor();
    assert.equal(p.url(),expected);
  }
  const read=()=>JSON.parse(store.read(id).state);
  assert.deepEqual(read().live.checkpoint.score,halfTime);
  assert.equal(await guest.locator('[data-action="fast-forward"]').count(),0);
  for(let step=0;step<10 && !model.result;step++)model=await move();
  assert.ok(model.result);
  const award=model.result.playerOfTheMatch;
  const winner=model.result.performances[award.side].find(player=>player.playerId===award.playerId);
  assert.equal(award.version,1);
  for(const [side,p] of pages.entries()){
    const heading=p.getByRole('heading',{name:'Player of the Match',exact:true});
    await heading.waitFor();
    assert.ok((await p.locator('.report-stats').textContent()).includes(winner.name));
    await link(p,'Club player ratings').click();
    await p.locator('#report h2').waitFor();
    await heading.waitFor();
    const summary=p.locator('#report .match-award p');
    const label=side===award.side?winner.name:model.clubs[award.side].name+' player';
    assert.ok((await summary.textContent()).includes(label));
    await p.reload();
    await heading.waitFor();
    assert.equal(await heading.count(),1);
    assert.ok((await summary.textContent()).includes(label));
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.equal(new URLSearchParams(new URL(p.url()).hash.slice(1)).get('fixture'),id);
  }
  const owner=pages[award.side];
  assert.equal(await pages[1-award.side].locator('.match-award a').count(),0);
  await owner.locator('.match-award a').click();
  await owner.locator('#profile .player-form summary').filter({hasText:'Friendly'}).click();
  await owner.locator('#profile .form-award').waitFor();
  assert.equal(await owner.locator('#profile .form-award').count(),1);
  await owner.locator('#profile .player-form a').first().click();
  await owner.locator('#report .match-award').waitFor();
  assert.equal(new URLSearchParams(new URL(owner.url()).hash.slice(1)).get('fixture'),id);
  assert.deepEqual(home.current().matches.find(m=>m.id===id).score,model.result.score);
  assert.deepEqual(away.current().matches[0].score,[...model.result.score].reverse());
  assert.equal(home.current().form.length,1);
  assert.equal(away.current().form.length,1);
  assert.equal(home.current().matches.length,2);
  assert.equal(away.current().matches.length,1);
});

test('AI practice recovers with a live wallet and never enters the registered club history',async t=>{
  const {manager,origin,store}=await clubPlaytest(t,undefined,{playtest:true});
  const {page,current}=await manager('Tower United');
  await page.goto(origin+'/practice.html');
  await page.getByRole('button',{name:'Play AI',exact:true}).click();
  await page.locator('#live-clock').waitFor();
  const url=page.url(),id=new URL(url).searchParams.get('fixture');
  assert.equal(JSON.parse(store.read(id).state).officeClub,undefined);
  await page.context().setOffline(true);
  await page.getByRole('button',{name:'Retry connection'}).click();
  assert.equal(await page.locator('#app').isVisible(),false);
  await page.context().setOffline(false);
  await page.locator('#live-clock').waitFor();
  assert.equal(page.url(),url);
  for(let i=0;i<14 && !JSON.parse(store.read(id).state).result;i++){
    const response=page.waitForResponse(r=>r.url().includes('/'+id+'/fast-forward'));
    await page.locator('[data-action="fast-forward"]').click();
    assert.equal((await response).status(),200);
  }
  await page.getByText('Full time',{exact:true}).first().waitFor();
  assert.ok(JSON.parse(store.read(id).state).result);
  assert.equal(current().matches.length,0);
  assert.equal(current().form.length,0);
  assert.equal(current().wallet.unrestricted,0);
});

test('a manager losing their appointment cannot recover a private team sheet after disconnect',async t=>{
  const {manager,origin}=await clubPlaytest(t);
  const owner=await manager('Windmill Lane'),staff=await manager(null);
  owner.change('appoint',{role:'manager',wallet:staff.wallet},owner.id);
  staff.change('join',{role:'manager'},owner.id);
  const response=await owner.request(origin+'/api/fixtures',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({clubId:owner.id,opponent:'computer'})});
  const {id}=await response.json();
  const {page}=staff;
  await page.goto(origin+'/?fixture='+id+'&club=1');
  await page.locator('#selection-profile').click();
  await page.getByRole('dialog').waitFor();
  await page.context().setOffline(true);
  await page.getByRole('button',{name:'Retry connection'}).waitFor();
  assert.equal(await page.getByRole('dialog').count(),0);
  owner.change('appoint',{role:'manager',wallet:''},owner.id);
  await page.context().setOffline(false);
  await page.getByRole('heading',{name:'Match centre unavailable'}).or(page.locator('#connect')).first().waitFor();
  assert.equal(await page.locator('#selection-profile').count(),0);
  assert.equal(await page.getByText('Windmill Lane',{exact:true}).count(),0);
  const denied=await staff.request(origin+'/api/fixtures/'+id,{headers:{Authorization:'Bearer club'}});
  assert.ok([401,403].includes(denied.status));
});

test('a lost sign-out response keeps the fixture hidden until a deliberate retry',async t=>{
  const {manager,origin}=await clubPlaytest(t);
  const {page,id}=await manager('Pine United');
  await page.goto(origin+'/matches.html#club='+id);
  await page.getByRole('button',{name:'Play club friendly'}).click();
  await page.locator('#selection-profile').waitFor();
  await page.route('**/api/auth/logout',route=>route.abort('failed'),{times:1});
  await page.getByRole('button',{name:'Sign out'}).click();
  const retry=page.getByRole('button',{name:'Sign-out failed. Retry'});
  await retry.waitFor();
  assert.equal(await page.locator('#app').count(),0);
  await page.context().setOffline(true);
  await page.context().setOffline(false);
  await retry.click();
  await page.locator('#connect').waitFor();
  assert.equal((await page.request.get(origin+'/api/office')).status(),401);
});

test('set-piece takers follow the club XI, reload, live changes and a substitution',async t=>{
  const {origin,manager,store}=await clubPlaytest(t,undefined,{playtest:true});
  const {id,page}=await manager('Elm Borough');
  await page.goto(origin+'/matches.html#club='+id);
  await page.getByRole('button',{name:'Play club friendly'}).click();
  const corner=page.getByLabel('Corners',{exact:true});
  const free=page.getByLabel('Attacking free kicks',{exact:true});
  const penalty=page.getByLabel('Penalties',{exact:true});
  await corner.waitFor();
  const fixture=new URL(page.url()).searchParams.get('fixture');
  const state=()=>JSON.parse(store.read(fixture).state);
  // Anchor the simulation in this disposable store before either clock starts.
  assert.ok(store.update(fixture,store.read(fixture).version,{...state(),matchSeed:20261201}));
  const roster=state().officeHome.squad;
  const ids=await corner.locator('option').evaluateAll(options=>options.map(o=>o.value));
  assert.equal(ids.length,11);
  assert.equal(ids[0],'');
  assert.ok(ids.slice(1).every(id=>roster.some(p=>p.id===id && p.position!=='GK')));
  await corner.selectOption(ids[1]);
  await page.locator('#role-player').selectOption(ids[1]);
  await page.getByRole('button',{name:/^Start .* in place of /}).first().click();
  assert.equal(await corner.inputValue(),'');
  await corner.selectOption(ids[2]);
  await free.selectOption(ids[3]);
  await penalty.selectOption(ids[2]);
  await page.reload();
  assert.equal(await corner.inputValue(),ids[2]);
  assert.equal(await free.inputValue(),ids[3]);
  assert.equal(await penalty.inputValue(),ids[2]);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.getByRole('button',{name:/Lock team sheet/}).click();
  const apply=page.getByRole('button',{name:'Apply tactics'});
  await apply.waitFor();
  assert.equal(await corner.inputValue(),ids[2]);
  assert.equal(await apply.isDisabled(),true);
  await corner.selectOption(ids[3]);
  await penalty.selectOption('');
  const move=async()=>{
    const result=page.waitForResponse(r=>r.url().includes('/'+fixture+'/fast-forward'));
    await page.locator('[data-action="fast-forward"]').click();
    assert.equal((await result).status(),200);
  };
  await page.waitForResponse(r=>r.url().includes('/'+fixture+'?after='));
  assert.equal(await corner.inputValue(),ids[3]);
  const touch=async button=>{
    const result=page.waitForResponse(r=>r.url().includes('/'+fixture+'/touchline'));
    await button.click();
    const response=await result;
    assert.equal(response.status(),200);
    return response.request().postDataJSON();
  };
  const body=await touch(apply);
  assert.deepEqual(body.setPieces,{corner:ids[3],penalty:null});
  await page.reload();
  await apply.waitFor();
  assert.equal(await penalty.inputValue(),'');
  assert.equal(await corner.inputValue(),ids[3]);
  assert.equal(await free.inputValue(),ids[3]);
  assert.equal(await apply.isDisabled(),true);
  await page.locator('#live-outgoing').selectOption(ids[3]);
  const sub=await touch(page.locator('#live-substitution button[type="submit"]'));
  await move();
  await page.locator('#taker-corner option[value="'+ids[3]+'"]').waitFor({state:'detached'});
  assert.equal(await corner.inputValue(),'');
  assert.equal(await free.inputValue(),'');
  assert.equal(await apply.isDisabled(),true);
  const replacements=state().live.checkpoint.timeline.filter(e=>e.type==='substitution' && e.outgoingId===ids[3]);
  assert.deepEqual(replacements.map(e=>e.playerId),[sub.incomingId]);
});

test('abandonment separates official scores from played goals and never credits a draw or an award',async t=>{
  const {stopped,plans}=await import('../test-support/fixture-outcomes.mjs');
  const {clubs}=await import('../src/football.js');
  const {clubReports}=await import('../src/club-reports.js');
  const {file,manager,origin}=await clubPlaytest(t);
  const home=await manager('Willow City',360),away=await manager('Harbour Vale',1280);
  const ids=[home.id,away.id];
  const teams=clubs.map((c,i)=>({...c,id:ids[i],name:['Willow City','Harbour Vale'][i]}));
  const db=new DatabaseSync(file);
  try{
    const reports=clubReports(db);
    reports.record('short','league',Date.now(),teams,plans,stopped(['injury']),ids);
    reports.record('both','league',Date.now()+1,teams,plans,stopped(['discipline','injury']),ids);
    reports.record('practice','friendly',Date.now()+2,teams,plans,stopped(['injury']),ids);
  }finally{db.close();}
  for(const [i,{page,id}] of [home,away].entries()){
    // Hash navigation resolves before the new report replaces the previous score.
    // Wait for this club's exact response, then test the rendered result independently.
    async function openReport(kind,fixture){
      const query=new URLSearchParams({club:id,kind,fixture});
      const loaded=page.waitForResponse(origin+'/api/office/report?'+query);
      await page.goto(origin+'/matches.html#'+query);
      const response=await loaded;
      assert.equal(response.status(),200);
      assert.equal((await response.json()).report.fixture,fixture);
    }
    for(const fixture of ['short','both']){
      await openReport('league',fixture);
      const hero=page.locator('#report .result-hero');
      assert.equal(await hero.locator('h2 strong').textContent(),fixture==='both'?'No official score':i?'3 – 0':'0 – 3');
      assert.ok((await hero.textContent()).includes('Match abandoned · '+(i?'0 – 2':'2 – 0')+' at stoppage'));
      assert.equal(await page.locator('#report .match-award').count(),0);
      await page.getByRole('heading',{name:'Goals before stoppage'}).waitFor();
      assert.equal(await page.locator('#report .result-goals').first().locator('li').count(),2);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    await openReport('friendly','practice');
    const friendly=page.locator('#report .result-hero');
    await friendly.getByText(/No league points are at stake/).waitFor();
    assert.equal(await friendly.locator('h2 strong').textContent(),i?'3 – 0':'0 – 3');
    assert.doesNotMatch(await friendly.textContent(),/determines points/);
    await page.goto(origin+'/matches.html');
    await page.locator('#recent').getByText('Abandoned · No official score').waitFor();
    assert.equal(await page.locator('#recent [data-outcome=Abandoned]').count(),3);
  }
});
