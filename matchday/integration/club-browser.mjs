import {DatabaseSync} from 'node:sqlite';
import {textContrast} from './text-contrast.mjs';
import {fundedReceipts} from './starter-receipts.mjs';
import {digest} from '../src/starter-stock.js';
import {walletLogin} from './wallet-login.mjs';
import {clubWorld} from './club-world.mjs';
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

test('Solflare playtest from manager home through name review, appointment, friendly, recovery and handover',async()=>{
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
    await page.locator('#condition').getByText(/Ability 200 .*Available for training/).waitFor();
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
    await pitch.getByRole('button',{name:/^ST ·/}).click();
    await page.getByLabel('Player at ST').selectOption(reserve);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await click(page,'Submit competitive sheet');
    await page.getByText(/Sheet received/).waitFor();
    assert.equal(current().squad.sheet.receipt.xi[9],reserve);
    await page.reload();
    await page.getByText(/Review starting XI/).click();
    assert.equal(await page.getByRole('combobox',{name:'Formation',exact:true}).inputValue(),'4-3-3');
    assert.equal(await page.getByRole('combobox',{name:'Playing style',exact:true}).inputValue(),'counter');
    await pitch.getByRole('button',{name:/^ST ·/}).click();
    assert.equal(await page.getByLabel('Player at ST').inputValue(),reserve);
    await page.getByRole('combobox',{name:'Playing style',exact:true}).selectOption('press');
    await click(page,'Revise competitive sheet');
    assert.equal(current().squad.sheet.receipt.xi.length,11);
    assert.equal(current().squad.sheet.receipt.tactic,'press');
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
    store.office.starters.admin({action:'open',id:'intake',year:1,seed:'a'.repeat(64),commit:digest('reveal','synthetic'),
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
    const later=openStore(file,()=>Date.now()+2*86400000);
    try{later.office.starters.admin({action:'publish',id:'intake',secret:'synthetic'});}finally{later.close();}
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
      assert.ok(await rival.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }finally{receipts.close();}
    await page.getByText('Staff and recovery').click();
    await page.getByLabel('New guardian public address').fill(guardian.wallet);
    await click(page,'Invite guardian');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.getByRole('button',{name:'Play club friendly'}).click();
    await page.locator('.team-name').filter({hasText:'Hazel Athletic'}).waitFor();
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

import {leagueWorld} from './league-world.mjs';
import {day,lock} from '../src/league.js';

test('S09 office publishes the draw, signed neutral sheet, league deadlines, table and final references',async()=>{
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
