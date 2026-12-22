import test from 'node:test';
import assert from 'node:assert/strict';
import {Keypair} from '@solana/web3.js';
import {ed25519} from '@noble/curves/ed25519';
import {chromium} from 'playwright';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {walletLogin} from './wallet-login.mjs';
import {serverEnv} from '../test-support/isolated-server.js';
import {demoKey} from '../scripts/devnet-demo-key.mjs';

for(const draft of [false,true])test('private division from registration through match centre, full time and server restart · draft '+draft,async t=>{
  const dir=mkdtempSync(join(tmpdir(),'division-'));
  const key=Keypair.generate(),wallet=key.publicKey.toString();
  demoKey(dir,'payer');
  let server,origin,stopped,browser,approvals=0;
  const errors=[];
  async function stop(){
    if(server){server.kill();await stopped;}
  }
  t.after(async()=>{
    await browser?.close();
    await stop();
    rmSync(dir,{recursive:true,force:true});
  });
  async function start(){
    // No public RPC traffic from browser tests. Validator coverage executes the signed memo separately.
    server=spawn(process.execPath,['--import','data:text/javascript,globalThis.fetch=async()=>{throw Error("offline")}','server.js'],{
      env:{...serverEnv(),BALLERZ_DIVISION_DIR:dir,
        BALLERZ_COAST_RECRUITMENT:draft?'1':'0',BALLERZ_DIVISION_MANAGER:wallet,BALLERZ_PLAYTEST_CONTROLS:'1'},stdio:['ignore','pipe','inherit']});
    stopped=once(server,'close');
    const [line]=await Promise.race([once(server.stdout,'data'),stopped.then(()=>{throw Error('Startup failed.');})]);
    origin=String(line).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    const login=await walletLogin(origin,key);
    const page=await login.page(browser,{viewport:{width:390,height:844}});
    page.setDefaultTimeout(10000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.exposeFunction('approveClub',bytes=>{
      const message=Buffer.from(bytes);
      assert.match(message.toString(),/^Ballerz club office/);
      assert.ok(message.toString().includes(wallet));
      approvals++;
      return [...ed25519.sign(message,key.secretKey.slice(0,32))];
    });
    await page.addInitScript(address=>{
      window.solflare={publicKey:address,connect:async()=>({publicKey:address}),
        signMessage:async bytes=>Uint8Array.from(await window.approveClub([...bytes]))};
    },wallet);
    return page;
  }
  browser=await chromium.launch(process.env.BALLERZ_TEST_BROWSER?{channel:process.env.BALLERZ_TEST_BROWSER}:{});
  let page=await start();
  assert.equal((await fetch(origin+'/api/division')).status,401);
  assert.equal((await fetch(origin+'/api/division/draft')).status,401);
  assert.equal((await fetch(origin+'/api/selection')).status,401);
  assert.equal((await fetch(origin+'/api/auth/challenge',{headers:{origin,'Content-Type':'application/json'},
    method:'POST',body:JSON.stringify({wallet:Keypair.generate().publicKey})})).status,403);
  const link=name=>page.getByRole('link',{name,exact:true});
  const button=name=>page.getByRole('button',{name,exact:true});
  const screen=async label=>{
    assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth),label);
    if(process.env.BALLERZ_DESK_SHOTS)await page.screenshot({path:join(process.env.BALLERZ_DESK_SHOTS,label+'.png'),fullPage:true});
  };
  if(draft){
    assert.equal((await fetch(origin+'/desk.js')).status,401);
    assert.match(await (await fetch(origin+'/desk.html')).text(),/Manager sign-in/);
    await page.goto(origin);
    await link('Choose a name').first().waitFor();
    await screen('new-club');
  }
  await page.goto(origin+'/division.html');
  await link('Choose a name').waitFor();
  assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
  await link('Choose a name').click();
  await page.getByLabel('Club name',{exact:true}).fill('Hazel Bay');
  for(const name of ['Reserve name','Register club',...(draft?[]:['Use free squad'])]){
    if(draft && name==='Register club'){
      await page.getByLabel('Initials',{exact:true}).fill('HBY');
      await button('Crest').click();
      const emblem=page.getByLabel('Emblem',{exact:true});
      assert.equal(await emblem.locator('option').count(),6);
      await emblem.selectOption({label:'Sails'});
      await screen('badges');
    }
    const response=page.waitForResponse(r=>r.url()===origin+'/api/office' && r.request().method()==='POST');
    await button(name).click();
    assert.equal((await response).status(),200,name);
  }
  if(draft){
    await page.waitForURL('**/recruit.html');
    await page.locator('#remaining').filter({hasText:'1,000,000 BB'}).waitFor();
    // The initial tier follows the selected player. Free players have ranges,
    // so comparing with a paid alternative cannot give an exact difference.
    await page.locator('#incumbent').filter({hasText:'1,000,000 BB left'}).waitFor();
    assert.equal(await page.locator('#tiers button').first().getAttribute('aria-pressed'),'true');
    assert.match(await page.locator('#shortlist .stat b').first().innerText(),/^\d+–\d+$/);
    await page.locator('#tiers button').nth(1).click();
    await page.locator('#incumbent').filter({hasText:'900,000 BB left'}).waitFor();
    assert.equal(await page.locator('#shortlist .player-art').count(),3);
    assert.equal(await page.locator('.stat .up,.stat .down').count(),0);
    const incumbent=await page.locator('#incumbent svg').innerHTML();
    await page.locator('#tiers button').last().click();
    assert.equal(await page.locator('#incumbent svg').innerHTML(),incumbent);
    assert.match(await page.locator('#incumbent').innerText(),/700,000 BB left/);
    await page.locator('#tiers button').nth(1).click();
    assert.ok(await page.locator('#colours').isHidden());
    assert.equal(await page.locator('header [data-club-badge="custom"] text').textContent(),'HBY');
    await screen('draft');
    const directory=page.locator('#directory');
    await button('Browse 162 players').click();
    await directory.getByText(/162 of 162 players/).waitFor();
    await directory.getByLabel('Position group').selectOption('FW');
    await directory.getByLabel('Signing fee').selectOption('300000');
    await directory.getByLabel('Rank by').selectOption('finishing');
    await directory.getByText(/12 of 162 players/).waitFor();
    const found=await directory.locator('.candidate-name b').first().textContent();
    // Drop the reply after the real server commits. Recovery must read back
    // the same saved shortlist and signed squad, with no automatic resubmit.
    const loseReply=async path=>{
      const methods=[];
      await page.route(origin+path,async route=>{
        if(route.request().method()!=='POST')return route.continue();
        const reply=await route.fetch();
        methods.push(reply.status());
        return route.abort('failed');
      });
      return methods;
    };
    const savedPins=await loseReply('/api/division/draft');
    await button('Shortlist '+found).press('Enter');
    await link('Reload saved squad').waitFor();
    assert.deepEqual(savedPins,[200]);
    assert.equal(approvals,2);
    await page.unroute(origin+'/api/division/draft');
    await link('Reload saved squad').press('Enter');
    await button('Browse 162 players').click();
    await directory.getByLabel('Position group').selectOption('FW');
    await directory.getByLabel('Signing fee').selectOption('300000');
    await directory.getByLabel('Rank by').selectOption('finishing');
    await directory.getByText(/1 shortlisted/).waitFor();
    await screen('scouting-mobile');
    await page.reload();
    await button('Browse 162 players').click();
    await directory.getByLabel('Shortlisted only').check();
    await directory.getByText(/1 of 162 players/).waitFor();
    await page.setViewportSize({width:1400,height:960});
    await screen('shortlisted');
    await directory.getByLabel('Shortlisted only').uncheck();
    await screen('scouting');
    await directory.getByLabel('Search pool').fill(found);
    await button('Compare '+found).click();
    await page.locator('#shortlist article:focus').filter({hasText:found}).waitFor();
    assert.equal(await page.locator('#remaining').textContent(),'1,000,000 BB');
    await page.setViewportSize({width:390,height:844});
    assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
    await page.selectOption('#shape','4-2-3-1');
    await page.locator('#shapeName').filter({hasText:'4-2-3-1'}).waitFor();
    await page.selectOption('#preset','finish');
    await page.locator('#remaining').filter({hasText:/^0 BB$/}).waitFor();
    assert.equal(await page.locator('#swap').isVisible(),false);
    assert.equal(await page.locator('#shortlist .scout-stars').count(),6);
    assert.equal(await page.locator('.scout-brief').count(),0);
    await page.locator('#xi .player').last().click();
    assert.ok(await page.locator('#shortlist .stat .up,#shortlist .stat .down').count()>0);
    await page.click('#staff summary');
    await button('Hire assistant').click();
    await page.locator('#swap').waitFor();
    await page.locator('.scout-brief').filter({hasText:'Potential ranges are estimates'}).waitFor();
    assert.equal(await page.inputValue('#shape'),'4-2-3-1');
    await page.click('#swap');await page.click('#apply');
    await page.locator('#exchange').waitFor({state:'hidden'});
    await page.click('#exhibit');await page.click('#kick');
    await page.locator('#report > h3').waitFor();
    const trialRows=page.locator('.exhibition-lines button');
    assert.equal(await trialRows.count(),18);
    assert.ok(await page.locator('#friendly').evaluate(d=>d.scrollWidth<=d.clientWidth));
    const trialName=(await trialRows.first().locator('span b').textContent()).split(' · ')[1];
    await screen('exhibition');
    await trialRows.first().press('Enter');
    await page.locator('#shortlist article:focus').filter({hasText:trialName}).waitFor();
    assert.equal(await page.locator('#remaining').textContent(),'0 BB');
    await page.reload();
    await button('Exhibition report').waitFor();
    await button('Exhibition report').click();
    await trialRows.first().filter({hasText:trialName}).waitFor();
    await page.locator('#friendly').press('Escape');
    await page.locator('header [data-club-badge="custom"] text').filter({hasText:'HBY'}).waitFor({state:'attached'});
    assert.ok(await page.isDisabled('#swap'));
    assert.equal(await page.inputValue('#shape'),'4-2-3-1');
    const portrait=await page.locator('#incumbent svg').innerHTML();
    await page.click('#review');
    const name=await page.locator('#details table tr').nth(10).locator('td').nth(1).innerText();
    const signed=await loseReply('/api/office');
    await page.click('#confirm');
    await page.locator('#warning').filter({hasText:'response was lost'}).waitFor();
    assert.equal(await page.locator('#confirm:visible').count(),0);
    await link('Reload saved squad').press('Enter');
    await page.waitForURL('**/division.html');
    assert.deepEqual(signed,[200]);
    assert.equal(approvals,4);
    await page.unroute(origin+'/api/office');
    await link('View squad').click();
    await page.getByLabel('Find a player').fill('Cornerstone');
    await page.waitForFunction(()=>document.querySelectorAll('#rows tr').length===2);
    const skills=page.locator('#rows .focus-skills span');
    assert.equal(await skills.filter({hasText:/^Technical .*Potential /}).count(),2);
    assert.equal(await skills.filter({hasNotText:/^Technical /}).count(),4);
    await page.getByLabel('Find a player').fill('');
    await page.getByText(name.replace(' ★',''),{exact:true}).first().click();
    await page.locator('#profile .signing').filter({hasText:'Cornerstone'}).waitFor();
    await page.locator('#coast-side [data-club-badge="custom"]').waitFor({state:'attached'});
    assert.equal(await page.locator('#profile .player-art').innerHTML(),portrait);
    await screen('profile-mobile');
    await page.getByText('Treasury claim',{exact:true}).waitFor();
    await page.getByText('How much would my club keep on resale?').click();
    await page.getByText(/150,000 BB written off/).waitFor();
    await page.goto(origin);
    await button('Pick team').waitFor();
    await page.getByText('Team sheet locks when you confirm the XI').waitFor();
    assert.equal(await page.locator('.duel .candidate').count(),2);
    await screen('desk-mobile');
    await page.click('.staff summary');
    await page.selectOption('.staff select','off');
    await button('Dismiss assistant').click();
    await page.locator('.staff summary').filter({hasText:'No assistant'}).waitFor();
    await page.locator('.staff > summary').click();
    await page.getByText(/Browse specialists/).click();
    const staff=page.locator('.staff-directory');
    await staff.getByRole('button',{name:/Amadou Diallo/}).click();
    assert.equal(await staff.getByLabel('Scouting quality').inputValue(),'mid');
    await staff.getByLabel('Duration').selectOption('week');
    await staff.getByLabel('Permission').selectOption('prepare');
    await staff.getByLabel('Position').selectOption('FW');
    await staff.getByLabel('Maximum BB').selectOption('0');
    await staff.getByText('Review in wallet').click();
    await page.getByText(/135 test BB spent · 135 held/).waitFor();
    await page.getByText(/Scouting grade · Mid · Amadou Diallo/).waitFor();
    await page.getByText(/Scout · Amadou Diallo/).click();
    await page.getByText(/Draft for review · Watch list/).waitFor();
    await page.getByText(/Cancel remaining work/).click();
    await page.getByText(/135 test BB spent · 0 held/).waitFor();
    assert.equal(await page.getByText(/Scouting grade · Mid · Amadou Diallo/).count(),0);
    await page.getByText(/Scout · Amadou Diallo · Cancelled/).waitFor();
    await page.getByText(/Browse specialists/).click();
    const career=staff.locator('article').filter({hasText:'Amadou Diallo'}).locator('.coach-career');
    await career.locator('summary').click();
    assert.match(await career.innerText(),/prepare · Cancelled/);
    assert.match(await career.innerText(),/0 verified weeks/);
    await staff.getByText('Close',{exact:true}).click();
    await button('Practice friendly').waitFor();
    await page.locator('.rail a[href="/#week"]').click();
    await page.locator('.week-nav [aria-current="step"]').filter({hasText:'Day 1'}).waitFor();
    await page.locator('.week-nav button').nth(6).press('Enter');
    assert.equal(await page.locator('.day-summary .entry').count(),2);
    assert.equal(await page.locator('.day-summary .entry').first().getAttribute('href'),'/division.html#round-17');
    await screen('week-mobile');
    await page.locator('.desk-title a').click();
    await button('Pick team').waitFor();
    await button('Compare starters').press('Enter');
    await page.locator('.desk-pair').waitFor();
    assert.ok(await page.locator('.desk-pair').evaluate(d=>d.scrollWidth<=d.clientWidth));
    assert.equal(await page.evaluate(()=>fetch('/api/division').then(r=>r.json()).then(d=>!!d.fixture)),false);
    await page.locator('.desk-pair').press('Escape');
    const clubReport=page.locator('.rail a[href^="/division.html#team-"]');
    await clubReport.click();
    await page.locator('#form-guide').filter({hasText:'Club report'}).waitFor();
    assert.equal(await page.locator('#table .coast-badge').count(),10);
    await page.locator('#recovery').filter({hasText:'Last verified copy'}).waitFor();
    assert.equal(await page.locator('#table .coast-badge').evaluateAll(ns=>new Set(ns.map(n=>n.outerHTML)).size),10);
    await screen('league-mobile');
    await page.locator('#season-list summary').click();
    assert.equal(await page.locator('#schedule a').count(),18);
    await page.locator('#schedule a').last().click();
    await page.waitForFunction(()=>document.getElementById('round').value==='18');
    assert.equal(await page.locator('#games strong').allTextContents().then(arr=>arr.join('')),'vvvvv');
    await page.locator('#table a').nth(4).click();
    await page.setViewportSize({width:1400,height:1020});
    await screen('league');
    await page.setViewportSize({width:390,height:844});
    await page.goto(origin);
    await button('Menu').click();
    await link('Finances').click();
    await page.getByText('Treasury claims',{exact:true}).waitFor();
    await page.getByText(/charges no wages for drafted players/).waitFor();
    await page.getByText(/No spendable vault/).waitFor();
    await screen('finance-mobile');
    await link('Back to desk').click();
    await button('Detailed').click();
    await page.setViewportSize({width:1400,height:1020});
    await screen('desk-detail');
    await link('All messages').click();
    await button('Mark all read').click();
    await page.reload();
    await button('Mark all read').waitFor();
    assert.equal(await page.locator('.coast-count').innerText(),'');
    await link('Desk').click();
    await button('Brief').click();
    await screen('desk');
    for(const [department,url] of [['Training','weekly'],['Tactics','role-planner'],['Recruitment','market'],['Squad','squad']]){
      await page.locator('#coast-nav').getByRole('link',{name:department,exact:true}).click();
      await page.waitForURL(u=>u.pathname==='/'+url+'.html');
      await page.locator('#coast-nav a[aria-current]').filter({hasText:department}).waitFor();
      if(url==='role-planner'){
        await page.getByText('Why these roles?',{exact:true}).click();
        await page.locator('#basis').filter({hasText:/\d+–\d+.*Available roles are checked against the full squad/}).waitFor();
      }
      if(url==='weekly')await page.locator('#summary').filter({hasText:'100%'}).waitFor();
      if(url==='market'){
        await page.locator('#detail').filter({hasText:'/ 100'}).waitFor();
        const panel=page.locator('#cover');
        const posts=[];
        const log=r=>{if(r.method()==='POST')posts.push(r.url());};
        page.on('request',log);
        await panel.getByLabel('Position').selectOption('FW');
        assert.equal(await panel.locator('article').count(),4);
        await panel.getByLabel('Speciality').press('End');
        await panel.locator('dt').filter({hasText:'Work rate'}).first().waitFor();
        await panel.getByLabel('Position').selectOption('GK');
        assert.equal(await panel.locator('article').count(),2);
        assert.equal(await page.locator('#outside-market').isVisible(),false);
        await page.locator('#search').fill('nobody has this name');
        await page.getByText('No players found').waitFor();
        assert.equal(await page.locator('#detail button').count(),0);
        await page.locator('#search').fill('');
        await page.setViewportSize({width:390,height:844});
        await screen('cover-mobile');
        await page.setViewportSize({width:1440,height:960});
        page.off('request',log);
        assert.deepEqual(posts,[]);
      }
      await screen(url);
    }
    await link('Desk').click();
  }else await link('Play my league').click();
  let suggested;
  if(draft){
    await button('Compare starters').click();
    suggested=await page.locator('.desk-pair tr:first-child th:not(:first-child)').allTextContents();
    await button('Compare on team sheet').click();
  }else await button('Pick team').click();
  if(draft){
    await page.getByRole('button',{name:/Lock team sheet/}).waitFor();
    await page.getByText('Attributes out of 100').waitFor();
    await page.locator('#technical-fit').filter({hasText:'Estimated outfield averages / 100'}).waitFor();
    assert.equal(await page.locator('.board .coast-badge').count(),2);
    await page.locator('.comparison-stats table').waitFor();
    assert.deepEqual(await page.locator('.comparison-stats tr:first-child th:not(:first-child)').allTextContents(),suggested);
    await page.locator('.comparison-room').press('Escape');
    await screen('match');
    await page.goto(page.url()+'#starter=wrong&bench=expired');
    await page.reload();
    await page.getByText(/suggested pair no longer matches/).waitFor();
    await page.locator('.comparison-room').press('Escape');
    await button('Compare starters').click();
    await page.locator('.comparison-stats table').waitFor();
    assert.equal(await page.locator('.shape-sample').count(),2);
    await page.locator('.comparison-room button').filter({hasText:/^Try /}).click();
    await page.getByLabel('Private reason').fill('Try more pace in behind');
    await screen('compare');
    const saved=page.waitForResponse(r=>r.url().includes('/api/selection?')&&r.request().method()==='POST');
    await page.getByRole('button',{name:/Save decision/}).click();
    assert.equal((await saved).status(),200);
    await page.locator('.comparison-room').waitFor({state:'detached'});
    await page.reload();
    await button('Compare starters').click();
    await page.getByText('Try more pace in behind').waitFor();
    // Close enqueues a separate browser event. A fast keyboard user can move
    // on to the next control before the comparison cleanup runs.
    await page.locator('.comparison-room').evaluate(dialog=>{
      dialog.close();
      document.querySelector('[data-action="review-xi"]').focus();
    });
    await page.locator('.comparison-room').waitFor({state:'detached'});
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.action),'review-xi');
    await page.selectOption('#sheet-preset','wing');
    await button('Review your XI').press('Enter');
    assert.equal(await page.locator('.review-players div').count(),11);
    assert.equal(await button('Copy last starting plan').count(),0);
    await button('Go to kickoff controls').press('Enter');
    assert.equal(await page.locator('[data-action="ready"]').evaluate(el=>el.parentElement===document.activeElement),true);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    assert.equal(await page.locator('[data-action="ready"]').evaluate(el=>el===document.activeElement),true);
  }
  await page.getByRole('button',{name:/Lock team sheet/}).click();
  const id=new URL(page.url()).searchParams.get('fixture');
  await page.locator('[data-action="fast-forward"]').waitFor();
  if(draft)await page.locator('#live-fit').filter({hasText:'Estimated outfield averages'}).waitFor({state:'attached'});
  await page.close();
  await stop();
  page=await start();
  await page.goto(origin);
  if(draft)await page.getByText('Team sheet locked · Match in progress').waitFor();
  if(draft)await page.locator('.ground [data-club-badge="custom"]').waitFor();
  await link('Open Devnet league').click();
  await link('Resume match').click();
  assert.equal(new URL(page.url()).searchParams.get('fixture'),id);
  if(draft){
    await button('Compact view').click();
    await page.locator('#compact-summary').filter({hasText:'in possession'}).waitFor();
    assert.equal(await page.locator('#live-pitch').isVisible(),false);
    assert.equal(await page.locator('#match-moments').count(),0);
    await button('Watch pitch').click();
    await page.locator('#live-pitch').waitFor();
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.clock.install();
    await page.reload();
    await page.locator('#compact-summary').waitFor();
  }
  for(let n=0;n<24;n++){
    const response=page.waitForResponse(r=>r.url().includes('/'+id+'/fast-forward'));
    await page.locator('[data-action="fast-forward"]').click();
    const snapshot=await (await response).json();
    if(snapshot.result)break;
    if(draft&&snapshot.live.phase==='half-time'){
      const brief=page.locator('#touchline-brief');
      await brief.getByText('Half-time report').waitFor();
      await brief.getByText(/On target.*xG/).waitFor();
      const review=brief.getByRole('button',{name:/Review cover for/});
      if(await review.isVisible()){
        const outgoing=await review.getAttribute('data-player');
        await review.click();
        assert.equal(await page.locator('#live-outgoing').inputValue(),outgoing);
        assert.equal(await page.locator('#live-incoming:focus').count(),1);
        assert.doesNotMatch(await page.locator('#live-sub-status').textContent(),/Queued/);
      }
      if(process.env.BALLERZ_DESK_SHOTS)await brief.screenshot({path:join(process.env.BALLERZ_DESK_SHOTS,'half-time.png')});
    }
  }
  if(draft){
    const replay=page.locator('#match-moments');
    await replay.getByRole('heading',{name:'Key moments'}).waitFor();
    const snapshot=await page.locator('.report-stats').innerText();
    const writes=[],polls=[];
    const observe=r=>{
      if(r.method()==='POST')writes.push(r.url());
      if(r.method()==='GET'&&r.url().includes('/'+id+'?after='))polls.push(r.url());
    };
    page.on('request',observe);
    // Cross a complete live polling interval during playback. A late read
    // must not rebuild the report and silently stop the replay.
    await button('Play moments').click();
    await page.clock.runFor(2200);
    assert.deepEqual(polls,[]);
    assert.equal(await button('Pause moments').count(),1);
    await button('Pause moments').click();
    await replay.getByLabel('Replay speed').selectOption({label:'4×'});
    await button('Play moments').click();
    await page.clock.runFor(1050);
    await replay.locator('span').filter({hasText:/^2 \//}).waitFor();
    await button('Pause moments').click();
    await replay.getByRole('button',{name:'Previous'}).press('Enter');
    await replay.getByLabel('Jump to match event').selectOption({index:1});
    assert.equal(await page.locator('.report-stats').innerText(),snapshot);
    assert.deepEqual(writes,[]);
    page.off('request',observe);
    if(process.env.BALLERZ_DESK_SHOTS)await replay.screenshot({path:join(process.env.BALLERZ_DESK_SHOTS,'moments.png')});
    await button('Selection review').click();
    await page.locator('.selection-evidence .evidence').first().waitFor();
    await screen('postmatch');
    await page.locator('.comparison-room').press('Escape');
  }
  await link('League table').click();
  await page.locator('#stage').filter({hasText:'Round 2 of 18'}).waitFor();
  assert.equal(await page.locator('#table tr').count(),10);
  assert.equal(await page.locator('#table .ours td').nth(2).innerText(),'1');
  assert.equal(await page.locator('#games>div').count(),5);
  assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
  if(draft){
    await page.goto(origin);
    await page.locator('.mark-W,.mark-D,.mark-L').first().waitFor();
    await page.getByText('Since your last visit').waitFor();
    assert.ok((await page.locator('.changes a').first().getAttribute('href')).includes(id));
    const markers=await page.evaluate(()=>JSON.stringify(localStorage));
    assert.doesNotMatch(markers,/Hazel Bay|Try more pace/);
    assert.ok(!markers.includes(wallet));
    await page.setViewportSize({width:1400,height:1020});
    await screen('result');
    await page.locator('.record-link').click();
    const stats=page.getByRole('table',{name:'Coast League player totals'});
    await stats.getByRole('button',{name:'Sort by goals'}).press('Enter');
    assert.equal(await stats.locator('tbody tr').count(),18);
    assert.match(await stats.locator('[aria-sort]').innerText(),/^G/);
    const filter=page.locator('.season-filter select');
    await filter.selectOption('bench');
    assert.equal(await stats.locator('tbody tr').count(),7);
    await filter.selectOption('free');
    await page.locator('.season-filter [role=status]').filter({hasText:/· 0 BB spent/}).waitFor();
    await filter.selectOption('paid');
    await page.locator('.season-filter [role=status]').filter({hasText:/1,000,000 BB spent/}).waitFor();
    await filter.selectOption('all');
    const byFee=stats.getByRole('button',{name:'Sort by signing fee'});
    await byFee.press('Enter');
    assert.equal(await stats.locator('[aria-sort]').getAttribute('aria-sort'),'descending');
    assert.notEqual(await stats.locator('tbody tr:first-child td:nth-child(10)').innerText(),'0');
    await byFee.press('Enter');
    assert.equal(await stats.locator('[aria-sort]').getAttribute('aria-sort'),'ascending');
    assert.equal(await stats.locator('tbody tr:first-child td:nth-child(10)').innerText(),'0');
    await page.getByRole('link',{name:'Review budget'}).click();
    await page.locator('.signing-review').waitFor();
    await screen('spending');
    await page.getByRole('link',{name:'Compare fees and league minutes'}).click();
    await stats.waitFor();
    await screen('season');
    await page.setViewportSize({width:390,height:844});
    await stats.locator('summary').first().click();
    await screen('season-mobile');
    await stats.locator('details[open] a').first().click();
    await page.waitForURL('**/matches.html#*');
    assert.ok(page.url().includes(id));
    await page.setViewportSize({width:1400,height:1020});
    await page.goto(origin);
    await button('Pick team').waitFor();
    await page.locator('.rail .entry').filter({hasText:'Match report'}).first().click();
    assert.ok(page.url().includes(id));
    await link('Selection review').click();
    await page.getByText('Try more pace in behind').waitFor();
    await page.locator('.comparison-room').press('Escape');
    await page.goto(origin);
    await button('Practice friendly').click();
    await page.getByText(/Eastport field a slightly weaker practice team/).waitFor();
    await page.setViewportSize({width:390,height:844});
    await button('Compare starters').press('Enter');
    await page.locator('.comparison-stats table').waitFor();
    assert.equal(await page.locator('.shape-sample').count(),1);
    await page.locator('.comparison-room').getByRole('button',{name:'Out of possession'}).press('Enter');
    assert.ok(await page.locator('.comparison-room').evaluate(d=>d.scrollWidth<=d.clientWidth));
    await screen('compare-narrow');
    await page.locator('.prior-note button').filter({hasText:/^Keep /}).press('Enter');
    await page.locator('.comparison-room').waitFor({state:'detached'});
    await button('Compare starters').click();
    await page.getByLabel('Private reason').fill('Friendly selection reminder');
    await page.getByRole('button',{name:/Save decision/}).press('Enter');
    await page.locator('.comparison-room').waitFor({state:'detached'});
    await page.getByRole('button',{name:/Lock team sheet/}).click();
    await page.locator('[data-action="fast-forward"]').waitFor();
    const friendly=page.url();
    for(let n=0;n<24;n++){
      const response=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/fast-forward'));
      await page.locator('[data-action="fast-forward"]').click();
      if((await (await response).json()).result)break;
    }
    await page.goto(origin);
    await page.goto(friendly);
    await button('Selection review').press('Enter');
    await page.getByText('Friendly selection reminder').waitFor();
    await page.locator('.selection-evidence .evidence').first().waitFor();
    await page.goto(origin);
    await button('Pick team').click();
    await button('Compare starters').click();
    await page.getByText('Friendly selection reminder').waitFor();
    await page.locator('.prior-note button').filter({hasText:/^Revert to /}).click();
    await page.getByRole('button',{name:/Lock team sheet/}).waitFor();
    const earlier=await page.inputValue('#sheet-preset');
    assert.notEqual(earlier,'wing');
    await button('Review your XI').press('Enter');
    await button('Copy last starting plan').waitFor();
    assert.ok(await page.locator('.team-review').evaluate(d=>d.scrollWidth<=d.clientWidth));
    await screen('review-xi');
    await button('Copy last starting plan').press('Enter');
    await button('Undo copy').waitFor();
    assert.equal(await page.inputValue('#sheet-preset'),'wing');
    await button('Undo copy').press('Enter');
    assert.equal(await page.inputValue('#sheet-preset'),earlier);
    await button('Review your XI').press('Enter');
    await button('Copy last starting plan').press('Enter');
    await button('Undo copy').waitFor();
    await page.reload();
    await page.getByRole('button',{name:/Lock team sheet/}).waitFor();
    assert.equal(await page.inputValue('#sheet-preset'),'wing');
    await page.goto(origin+'/division.html');
    await page.locator('#stage').filter({hasText:'Round 2 of 18'}).waitFor();
  }
  assert.deepEqual(errors,[]);
});
